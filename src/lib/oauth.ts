/** Reads the result of a browser sign-in (Google) from the address the browser sent us back to. */
export type AuthRedirect = { code: string | null; error: string | null };

export function parseAuthRedirect(url: string): AuthRedirect {
  const params = new URLSearchParams();
  const query = url.includes('?') ? url.slice(url.indexOf('?') + 1).split('#')[0] : '';
  const fragment = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
  for (const part of [query, fragment]) {
    new URLSearchParams(part).forEach((v, k) => {
      if (!params.has(k)) params.set(k, v);
    });
  }
  const error = params.get('error_description') ?? params.get('error');
  return { code: params.get('code'), error: error ? error.replace(/\+/g, ' ') : null };
}
