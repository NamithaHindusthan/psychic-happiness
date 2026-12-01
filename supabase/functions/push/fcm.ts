// Pure helpers for sending a push through Firebase Cloud Messaging (HTTP v1).
// No Deno-only APIs here so the logic can be unit tested with Jest.

export type ServiceAccount = { project_id: string; client_email: string; private_key: string };

export type NotificationRow = {
  id?: string;
  user_id: string;
  task_id?: string | null;
  kind?: string;
  title: string;
  body?: string;
};

export function base64url(input: string | Uint8Array): string {
  const bytes = typeof input === 'string' ? new TextEncoder().encode(input) : input;
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function jwtClaims(sa: Pick<ServiceAccount, 'client_email'>, nowSeconds: number) {
  return {
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/firebase.messaging',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  };
}

/** Turns the PEM private key from the service-account file into raw bytes for signing. */
export function pemToBytes(pem: string): Uint8Array<ArrayBuffer> {
  const body = pem.replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const bin = atob(body);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function buildMessage(token: string, n: NotificationRow) {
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
export function isDeadToken(status: number, body: string): boolean {
  if (status === 404) return true;
  return status === 400 && /UNREGISTERED|registration token is not a valid/i.test(body);
}

export function parseServiceAccount(raw: string | undefined): ServiceAccount | null {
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
