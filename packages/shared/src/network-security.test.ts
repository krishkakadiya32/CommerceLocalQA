import { createServer } from 'node:http';

import { describe, expect, it } from 'vitest';

import {
  NetworkSecurityError,
  PinnedHttpTransport,
  SameOriginBrowserNetworkPolicy,
  SafePublicHttpClient,
  assertPublicAddress,
  isSameOrigin,
  normalizeCrawlUrl,
  normalizePublicWebsiteOrigin,
  normalizeSecurityUrl,
  validatePublicDestination,
  type DnsResolver,
  type HttpTransport,
  type HttpTransportResponse,
} from './network-security.js';

describe('public website URL policy', () => {
  it('normalizes website URLs to canonical origins', () => {
    expect(normalizePublicWebsiteOrigin('HTTPS://Example.COM:443/a?b=1#c')).toBe(
      'https://example.com',
    );
    expect(normalizePublicWebsiteOrigin('http://Example.COM:8080/a')).toBe(
      'http://example.com:8080',
    );
  });

  it('separates security normalization from conservative crawl deduplication', () => {
    expect(normalizeSecurityUrl('HTTPS://Example.COM:443/a/../b//c?item=1&utm_source=x#part')).toBe(
      'https://example.com/b//c?item=1&utm_source=x',
    );
    expect(normalizeCrawlUrl('https://example.com/b//c?item=1&utm_source=x&fbclid=y#part')).toBe(
      'https://example.com/b//c?item=1',
    );
  });

  it('compares scheme, canonical hostname, and effective port for same-origin policy', () => {
    expect(isSameOrigin('https://EXAMPLE.com:443/a', 'https://example.com/b')).toBe(true);
    expect(isSameOrigin('http://example.com', 'https://example.com')).toBe(false);
    expect(isSameOrigin('https://example.com', 'https://example.com:8443')).toBe(false);
    expect(isSameOrigin('https://example.com', 'https://example.org')).toBe(false);
  });

  it.each([
    'http://localhost',
    'http://sub.localhost',
    'http://intranet',
    'http://metadata.google.internal',
    'http://127.0.0.1',
    'http://[::1]',
    'http://10.1.2.3',
    'http://172.16.0.1',
    'http://192.168.1.1',
    'http://169.254.169.254/latest/meta-data',
    'ftp://example.com',
    'file:///etc/passwd',
    'javascript:alert(1)',
    'https://user:password@example.com',
    'not a url',
  ])('rejects hostile or invalid URL %s', (url) => {
    expect(() => normalizePublicWebsiteOrigin(url)).toThrow(NetworkSecurityError);
  });

  it.each([
    '0.0.0.0',
    '127.0.0.1',
    '10.0.0.1',
    '100.64.0.1',
    '169.254.1.1',
    '168.63.129.16',
    '172.31.255.255',
    '192.168.1.1',
    '224.0.0.1',
    '::',
    '::1',
    '::ffff:127.0.0.1',
    'fc00::1',
    'fe80::1',
  ])('rejects non-public resolved address %s', (address) => {
    expect(() => assertPublicAddress(address)).toThrowError(
      expect.objectContaining({ code: 'UNSAFE_DESTINATION' }),
    );
  });
});

describe('pinned transport resource ceilings', () => {
  it('aborts an oversized controlled response without changing public URL policy', async () => {
    const server = createServer((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html' });
      response.end('x'.repeat(100));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Fixture did not bind');
      await expect(
        new PinnedHttpTransport().request(
          new URL(`http://fixture.test:${address.port}/`),
          { address: '127.0.0.1', family: 4 },
          1_000,
          10,
        ),
      ).rejects.toMatchObject({ code: 'RESPONSE_TOO_LARGE' });
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });

  it('aborts a controlled request at the transport timeout', async () => {
    const server = createServer(() => undefined);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Fixture did not bind');
      await expect(
        new PinnedHttpTransport().request(
          new URL(`http://fixture.test:${address.port}/`),
          { address: '127.0.0.1', family: 4 },
          20,
          100,
        ),
      ).rejects.toMatchObject({ code: 'REQUEST_TIMEOUT' });
    } finally {
      await new Promise<void>((resolve, reject) =>
        server.close((error) => (error ? reject(error) : resolve())),
      );
    }
  });
});

describe('DNS validation and future browser policy', () => {
  it('rejects a hostname when any DNS answer is unsafe', async () => {
    const mixedResolver: DnsResolver = {
      resolve: () =>
        Promise.resolve([
          { address: '93.184.216.34', family: 4 },
          { address: '10.0.0.5', family: 4 },
        ]),
    };
    await expect(
      validatePublicDestination('https://mixed.test', mixedResolver),
    ).rejects.toMatchObject({ code: 'UNSAFE_DESTINATION' });
  });

  it('defines same-origin document and subresource hooks for M4', async () => {
    const resolver: DnsResolver = {
      resolve: () => Promise.resolve([{ address: '93.184.216.34', family: 4 }]),
    };
    const policy = new SameOriginBrowserNetworkPolicy('https://example.test', resolver);
    await expect(
      policy.validateInitialNavigation('https://example.test/start'),
    ).resolves.toMatchObject({ url: 'https://example.test/start' });
    await expect(policy.validateDocumentNavigation('https://other.test')).rejects.toMatchObject({
      code: 'UNSAFE_DESTINATION',
    });
    await expect(policy.validateSubresource('data:text/plain,blocked')).rejects.toMatchObject({
      code: 'UNSUPPORTED_PROTOCOL',
    });
  });
});

describe('safe public HTTP redirects', () => {
  const resolver: DnsResolver = {
    resolve: (hostname) =>
      Promise.resolve(
        hostname === 'internal.test'
          ? [{ address: '127.0.0.1', family: 4 }]
          : [{ address: '93.184.216.34', family: 4 }],
      ),
  };

  it('revalidates and rejects a redirect to a private destination before transport', async () => {
    const requested: string[] = [];
    const transport: HttpTransport = {
      request: (url): Promise<HttpTransportResponse> => {
        requested.push(url.href);
        return Promise.resolve({
          statusCode: 302,
          headers: { location: 'http://internal.test/private' },
          body: new Uint8Array(),
        });
      },
    };
    const client = new SafePublicHttpClient(resolver, transport);

    await expect(client.get('https://public.test')).rejects.toMatchObject({
      code: 'UNSAFE_DESTINATION',
    });
    expect(requested).toEqual(['https://public.test/']);
  });

  it('pins each accepted hop to a previously validated address', async () => {
    const addresses: string[] = [];
    const transport: HttpTransport = {
      request: (url, address) => {
        addresses.push(address.address);
        if (url.protocol === 'http:') {
          return Promise.resolve({
            statusCode: 301,
            headers: { location: 'https://public.test/' },
            body: new Uint8Array(),
          });
        }
        return Promise.resolve({
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: new TextEncoder().encode('<html></html>'),
        });
      },
    };
    const client = new SafePublicHttpClient(resolver, transport);
    const response = await client.get('http://public.test', {
      allowedContentTypes: ['text/html'],
    });

    expect(response.finalUrl).toBe('https://public.test/');
    expect(addresses).toEqual(['93.184.216.34', '93.184.216.34']);
  });

  it('detects a same-host DNS rebinding attempt before the redirected request', async () => {
    let resolution = 0;
    const rebindingResolver: DnsResolver = {
      resolve: () =>
        Promise.resolve([
          {
            address: resolution++ === 0 ? '93.184.216.34' : '127.0.0.1',
            family: 4,
          },
        ]),
    };
    const transport: HttpTransport = {
      request: () =>
        Promise.resolve({
          statusCode: 302,
          headers: { location: '/second-hop' },
          body: new Uint8Array(),
        }),
    };
    await expect(
      new SafePublicHttpClient(rebindingResolver, transport).get('https://rebind.test'),
    ).rejects.toMatchObject({ code: 'UNSAFE_DESTINATION' });
  });

  it('enforces redirect, timeout, and response-size failure contracts', async () => {
    const redirecting: HttpTransport = {
      request: () =>
        Promise.resolve({
          statusCode: 302,
          headers: { location: '/again' },
          body: new Uint8Array(),
        }),
    };
    await expect(
      new SafePublicHttpClient(resolver, redirecting).get('https://public.test', {
        maximumRedirects: 1,
      }),
    ).rejects.toMatchObject({ code: 'REDIRECT_LIMIT_EXCEEDED' });

    for (const code of ['REQUEST_TIMEOUT', 'RESPONSE_TOO_LARGE'] as const) {
      const failing: HttpTransport = {
        request: () => Promise.reject(new NetworkSecurityError(code, 'bounded failure')),
      };
      await expect(
        new SafePublicHttpClient(resolver, failing).get('https://public.test'),
      ).rejects.toMatchObject({ code });
    }
  });
});
