import { parseAuthRedirect } from '@/lib/oauth';

describe('parseAuthRedirect', () => {
  it('reads a code from the query', () => {
    expect(parseAuthRedirect('tasknest://auth-callback?code=abc123')).toEqual({ code: 'abc123', error: null });
  });
  it('reads an error (e.g. not invited) from the query or the fragment', () => {
    expect(parseAuthRedirect('tasknest://auth-callback?error=server_error&error_description=Database+error+saving+new+user').error).toBe(
      'Database error saving new user',
    );
    expect(parseAuthRedirect('tasknest://auth-callback#error=access_denied&error_description=Denied').error).toBe('Denied');
  });
  it('returns nothing useful for a bare url', () => {
    expect(parseAuthRedirect('tasknest://auth-callback')).toEqual({ code: null, error: null });
  });
});
