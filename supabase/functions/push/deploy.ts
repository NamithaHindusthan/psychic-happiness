// Supabase Edge Function "push": called by a Database Webhook whenever a row is added to
// `notifications`. It sends that notification to every phone the person has signed in on.
//
// Secrets (Supabase -> Edge Functions -> Secrets):
//   FIREBASE_SERVICE_ACCOUNT  the whole JSON file from Firebase (service account key)
//   PUSH_SECRET               any long random text; the webhook sends it in the x-push-secret header
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided automatically.
// (Single-file build of fcm.ts + index.ts. Do not edit; run scripts/bundle-push.mjs.)
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.4';

// Pure helpers for sending a push through Firebase Cloud Messaging (HTTP v1).
// No Deno-only APIs here so the logic can be unit tested with Jest.

type ServiceAccount = { project_id: string; client_email: string; private_key: string };

type NotificationRow = {
  id?: string;
  user_id: string;
  task_id?: string | null;
  kind?: string;
  title: string;
  body?: string;
};

function base64url(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jwtClaims(sa: Pick<ServiceAccount, 'client_email'>, nowSeconds: number) {
  return {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
}

/** Turns the PEM private key from the service-account file into raw bytes for signing. */
function pemToBytes(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function buildMessage(token: string, n: NotificationRow) {
  return {
    message: {
      token,
      notification: { title: n.title.slice(0, 100), body: (n.body ?? '').slice(0, 240) },
      data: { taskId: n.task_id ?? '', kind: n.kind ?? '' },
      android: { priority: 'HIGH', notification: { channel_id: 'default' } },
    },
  };
}

/** FCM says a token is dead with 404 / UNREGISTERED / INVALID_ARGUMENT on the token. */
function isDeadToken(status: number, body: string): boolean {
  if (status === 404) return true;
  return status === 400 && /UNREGISTERED|registration token is not a valid/i.test(body);
}

function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
  if (!raw) return null;
  try {
    const sa = JSON.parse(raw) as Partial<ServiceAccount>;
    return sa.project_id && sa.client_email && sa.private_key
      ? { project_id: sa.project_id, client_email: sa.client_email, private_key: sa.private_key }
      : null;
  } catch {
    return null;
  }
}



declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): void;
};

async function accessToken(sa: ServiceAccount): Promise<string> {
  const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64url(JSON.stringify(jwtClaims(sa, Math.floor(Date.now() / 1000))));
  const key = await crypto.subtle.importKey(
    'pkcs8',
    pemToBytes(sa.private_key),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(`${header}.${claims}`)));
  const assertion = `${header}.${claims}.${base64url(sig)}`;
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  if (!res.ok) throw new Error(`token request failed: ${res.status}`);
  return (await res.json()).access_token as string;
}

Deno.serve(async (req) => {
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
  const secret = Deno.env.get('PUSH_SECRET') ?? '';
  // Only the database webhook (which knows the shared secret) may call this.
  if (secret.length < 16 || req.headers.get('x-push-secret') !== secret) {
    return new Response('forbidden', { status: 403 });
  }

  const sa = parseServiceAccount(Deno.env.get('FIREBASE_SERVICE_ACCOUNT'));
  if (!sa) return new Response('push is not configured', { status: 200 });

  let row: NotificationRow | undefined;
  try {
    row = (await req.json())?.record;
  } catch {
    return new Response('bad request', { status: 400 });
  }
  if (!row?.user_id || !row.title) return new Response('nothing to send', { status: 200 });

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', serviceKey, { auth: { persistSession: false } });
  const { data: tokens, error } = await db.from('device_tokens').select('token').eq('user_id', row.user_id);
  if (error) return new Response('could not read tokens', { status: 500 });
  if (!tokens?.length) return new Response('no devices', { status: 200 });

  const bearer = await accessToken(sa);
  let sent = 0;
  for (const { token } of tokens as { token: string }[]) {
    const res = await fetch(`https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(buildMessage(token, row)),
    });
    if (res.ok) {
      sent += 1;
    } else if (isDeadToken(res.status, await res.text())) {
      await db.from('device_tokens').delete().eq('token', token);
    }
  }
  return new Response(JSON.stringify({ sent }), { status: 200, headers: { 'Content-Type': 'application/json' } });
});
