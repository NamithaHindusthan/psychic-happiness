import {
  base64url,
  buildMessage,
  isDeadToken,
  jwtClaims,
  parseServiceAccount,
  pemToBytes,
} from '../supabase/functions/push/fcm';

describe('push helpers (FCM)', () => {
  it('base64url has no padding or unsafe characters', () => {
    expect(base64url('hello?>>')).toBe('aGVsbG8_Pj4');
    expect(base64url(new Uint8Array([251, 255, 254]))).toBe('-__-');
  });
  it('builds the sign-in claims for one hour', () => {
    expect(jwtClaims({ client_email: 'a@b.iam.gserviceaccount.com' }, 1000)).toEqual({
      iss: 'a@b.iam.gserviceaccount.com',
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: 1000,
      exp: 4600,
    });
  });
  it('reads a PEM key into bytes', () => {
    const pem = '-----BEGIN PRIVATE KEY-----\nAAEC\nAw==\n-----END PRIVATE KEY-----\n';
    expect(Array.from(pemToBytes(pem))).toEqual([0, 1, 2, 3]);
  });
  it('builds a message that opens the task and trims long text', () => {
    const m = buildMessage('tok', { user_id: 'u', task_id: 't-1', kind: 'assigned', title: 'x'.repeat(300), body: 'y'.repeat(500) });
    expect(m.message.token).toBe('tok');
    expect(m.message.notification.title).toHaveLength(100);
    expect(m.message.notification.body).toHaveLength(240);
    expect(m.message.data).toEqual({ taskId: 't-1', kind: 'assigned' });
    expect(m.message.android.notification.channel_id).toBe('default');
  });
  it('knows when a phone address is dead', () => {
    expect(isDeadToken(404, '')).toBe(true);
    expect(isDeadToken(400, '{"error":{"status":"INVALID_ARGUMENT","message":"The registration token is not a valid FCM registration token"}}')).toBe(true);
    expect(isDeadToken(400, 'UNREGISTERED')).toBe(true);
    expect(isDeadToken(500, 'oops')).toBe(false);
    expect(isDeadToken(401, '')).toBe(false);
  });
  it('parses the service account only when it is complete', () => {
    const ok = JSON.stringify({ project_id: 'p', client_email: 'e', private_key: 'k', extra: 1 });
    expect(parseServiceAccount(ok)).toEqual({ project_id: 'p', client_email: 'e', private_key: 'k' });
    expect(parseServiceAccount('{"project_id":"p"}')).toBeNull();
    expect(parseServiceAccount('not json')).toBeNull();
    expect(parseServiceAccount(undefined)).toBeNull();
  });
});
