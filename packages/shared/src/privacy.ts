const SENSITIVE_QUERY_PARAMETERS = new Set([
  'token',
  'access_token',
  'auth',
  'authorization',
  'password',
  'passwd',
  'secret',
  'api_key',
  'apikey',
  'key',
  'session',
  'sessionid',
  'code',
  'jwt',
  'signature',
  'sig',
]);

export function isSensitiveQueryParameter(name: string): boolean {
  return SENSITIVE_QUERY_PARAMETERS.has(name.trim().toLowerCase().replaceAll('-', '_'));
}

export function redactUrlForDisplay(input: string): string {
  try {
    const url = new URL(input);
    url.username = '';
    url.password = '';
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) {
      if (isSensitiveQueryParameter(key)) url.searchParams.set(key, '[redacted]');
    }
    return url.href;
  } catch {
    return '[invalid-url]';
  }
}

export function safeLogUrl(input: string): string {
  const redacted = redactUrlForDisplay(input);
  if (redacted === '[invalid-url]') return redacted;
  const url = new URL(redacted);
  return `${url.origin}${url.pathname}${url.search}`.slice(0, 2_048);
}
