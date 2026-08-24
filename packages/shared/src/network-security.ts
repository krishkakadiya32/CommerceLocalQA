import { promises as dns } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { isIP } from 'node:net';

import ipaddr from 'ipaddr.js';

export type NetworkSecurityErrorCode =
  | 'INVALID_URL'
  | 'UNSUPPORTED_PROTOCOL'
  | 'EMBEDDED_CREDENTIALS'
  | 'UNSAFE_DESTINATION'
  | 'DNS_LOOKUP_FAILED'
  | 'REDIRECT_LIMIT_EXCEEDED'
  | 'UNSAFE_REDIRECT'
  | 'REQUEST_TIMEOUT'
  | 'SITE_UNREACHABLE'
  | 'RESPONSE_TOO_LARGE'
  | 'INVALID_CONTENT_TYPE'
  | 'INVALID_RESPONSE';

export class NetworkSecurityError extends Error {
  constructor(
    readonly code: NetworkSecurityErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'NetworkSecurityError';
  }
}

export interface ResolvedAddress {
  address: string;
  family: 4 | 6;
}

export interface DnsResolver {
  resolve(hostname: string): Promise<ResolvedAddress[]>;
}

export interface HttpTransportResponse {
  statusCode: number;
  headers: Record<string, string | undefined>;
  body: Uint8Array;
}

export interface HttpTransport {
  request(
    url: URL,
    address: ResolvedAddress,
    timeoutMs: number,
    maximumBytes: number,
  ): Promise<HttpTransportResponse>;
}

export interface SafeHttpRequestOptions {
  maximumRedirects?: number;
  timeoutMs?: number;
  maximumBytes?: number;
  allowedContentTypes?: readonly string[];
  redirectPolicy?: (from: URL, to: URL) => boolean;
}

export interface SafeHttpResponse extends HttpTransportResponse {
  finalUrl: string;
}

export interface ValidatedDestination {
  url: string;
  addresses: ResolvedAddress[];
}

export interface BrowserNetworkSecurityPolicy {
  validateInitialNavigation(input: string): Promise<ValidatedDestination>;
  validateDocumentNavigation(input: string): Promise<ValidatedDestination>;
  validateSubresource(input: string): Promise<ValidatedDestination>;
  normalizeDiscoveredUrl(input: string): string;
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'metadata',
  'metadata.google.internal',
  'metadata.google.internal.',
  'metadata.azure.internal',
  'instance-data.ec2.internal',
]);

const BLOCKED_PUBLIC_METADATA_ADDRESSES = new Set(['168.63.129.16']);

export function normalizeSecurityUrl(input: string): string {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    throw new NetworkSecurityError('INVALID_URL', 'The website URL is malformed.');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new NetworkSecurityError(
      'UNSUPPORTED_PROTOCOL',
      'Only HTTP and HTTPS website URLs are supported.',
    );
  }
  if (url.username || url.password) {
    throw new NetworkSecurityError(
      'EMBEDDED_CREDENTIALS',
      'Website URLs must not contain credentials.',
    );
  }
  let hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (hostname.endsWith('.')) {
    hostname = hostname.slice(0, -1);
    url.hostname = hostname;
  }
  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.lan') ||
    (isIP(hostname) === 0 && !hostname.includes('.'))
  ) {
    throw new NetworkSecurityError('UNSAFE_DESTINATION', 'The website destination is not public.');
  }
  if (isIP(hostname) > 0) assertPublicAddress(hostname);
  url.hash = '';
  return url.href;
}

export function normalizePublicWebsiteOrigin(input: string): string {
  return new URL(normalizeSecurityUrl(input)).origin;
}

export function isSameOrigin(left: string, right: string): boolean {
  const a = new URL(normalizeSecurityUrl(left));
  const b = new URL(normalizeSecurityUrl(right));
  return a.protocol === b.protocol && a.hostname === b.hostname && a.port === b.port;
}

const TRACKING_QUERY_KEYS = new Set(['fbclid', 'gclid', 'dclid', 'msclkid']);

export function normalizeCrawlUrl(input: string): string {
  const url = new URL(normalizeSecurityUrl(input));
  for (const key of [...url.searchParams.keys()]) {
    const normalized = key.toLowerCase();
    if (normalized.startsWith('utm_') || TRACKING_QUERY_KEYS.has(normalized)) {
      url.searchParams.delete(key);
    }
  }
  return url.href;
}

export function assertPublicAddress(address: string): void {
  let parsed: ipaddr.IPv4 | ipaddr.IPv6;
  try {
    parsed = ipaddr.parse(address);
  } catch {
    throw new NetworkSecurityError('UNSAFE_DESTINATION', 'The destination address is invalid.');
  }
  if (BLOCKED_PUBLIC_METADATA_ADDRESSES.has(parsed.toString())) {
    throw new NetworkSecurityError('UNSAFE_DESTINATION', 'The website destination is not public.');
  }
  if (parsed.kind() === 'ipv6') {
    const ipv6 = parsed as ipaddr.IPv6;
    if (ipv6.isIPv4MappedAddress()) parsed = ipv6.toIPv4Address();
  }
  const range = parsed.range();
  if (range !== 'unicast') {
    throw new NetworkSecurityError('UNSAFE_DESTINATION', 'The website destination is not public.');
  }
}

export class SystemDnsResolver implements DnsResolver {
  async resolve(hostname: string): Promise<ResolvedAddress[]> {
    try {
      const results = await dns.lookup(hostname, { all: true, verbatim: true });
      if (results.length === 0) throw new Error('No addresses returned');
      return results.map(({ address, family }) => ({ address, family: family === 6 ? 6 : 4 }));
    } catch {
      throw new NetworkSecurityError(
        'DNS_LOOKUP_FAILED',
        'The website address could not be resolved.',
      );
    }
  }
}

export async function validatePublicDestination(
  input: string,
  resolver: DnsResolver = new SystemDnsResolver(),
): Promise<ValidatedDestination> {
  const url = new URL(normalizeSecurityUrl(input));
  const addresses = await resolver.resolve(url.hostname.replace(/^\[|\]$/g, ''));
  if (addresses.length === 0) {
    throw new NetworkSecurityError(
      'DNS_LOOKUP_FAILED',
      'The website address could not be resolved.',
    );
  }
  for (const resolved of addresses) {
    if (isIP(resolved.address) !== resolved.family) {
      throw new NetworkSecurityError('UNSAFE_DESTINATION', 'The destination address is invalid.');
    }
    assertPublicAddress(resolved.address);
  }
  return { url: url.href, addresses };
}

export class SameOriginBrowserNetworkPolicy implements BrowserNetworkSecurityPolicy {
  private readonly origin: string;

  constructor(
    siteOrigin: string,
    private readonly resolver: DnsResolver = new SystemDnsResolver(),
  ) {
    this.origin = normalizePublicWebsiteOrigin(siteOrigin);
  }

  validateInitialNavigation(input: string): Promise<ValidatedDestination> {
    return this.validateSameOrigin(input);
  }

  validateDocumentNavigation(input: string): Promise<ValidatedDestination> {
    return this.validateSameOrigin(input);
  }

  validateSubresource(input: string): Promise<ValidatedDestination> {
    return this.validateSameOrigin(input);
  }

  normalizeDiscoveredUrl(input: string): string {
    const normalized = normalizeCrawlUrl(input);
    if (!isSameOrigin(this.origin, normalized)) {
      throw new NetworkSecurityError('UNSAFE_DESTINATION', 'Cross-origin crawling is not allowed.');
    }
    return normalized;
  }

  private async validateSameOrigin(input: string): Promise<ValidatedDestination> {
    const normalized = normalizeSecurityUrl(input);
    if (!isSameOrigin(this.origin, normalized)) {
      throw new NetworkSecurityError(
        'UNSAFE_DESTINATION',
        'Cross-origin requests are not allowed.',
      );
    }
    return await validatePublicDestination(normalized, this.resolver);
  }
}

export class PinnedHttpTransport implements HttpTransport {
  request(
    url: URL,
    resolved: ResolvedAddress,
    timeoutMs: number,
    maximumBytes: number,
  ): Promise<HttpTransportResponse> {
    return new Promise((resolve, reject) => {
      let enforcedError: NetworkSecurityError | undefined;
      const client = url.protocol === 'https:' ? https : http;
      const request = client.request(
        {
          protocol: url.protocol,
          hostname: url.hostname,
          port: url.port || undefined,
          family: resolved.family,
          path: `${url.pathname}${url.search}`,
          method: 'GET',
          headers: {
            Accept: 'text/html,application/xhtml+xml;q=0.9',
            'User-Agent': 'AccessPulse-Ownership-Verification/1.0',
          },
          lookup: (_hostname, _options, callback) => {
            callback(null, resolved.address, resolved.family);
          },
          servername: url.hostname,
        },
        (response) => {
          const chunks: Buffer[] = [];
          let received = 0;
          response.on('data', (chunk: Buffer) => {
            received += chunk.length;
            if (received > maximumBytes) {
              enforcedError = new NetworkSecurityError(
                'RESPONSE_TOO_LARGE',
                'The response exceeded the size limit.',
              );
              response.destroy(enforcedError);
              request.destroy(enforcedError);
              return;
            }
            chunks.push(chunk);
          });
          response.on('end', () => {
            const headers: Record<string, string | undefined> = {};
            for (const [key, value] of Object.entries(response.headers)) {
              headers[key] = Array.isArray(value) ? value.join(', ') : value;
            }
            resolve({
              statusCode: response.statusCode ?? 0,
              headers,
              body: Buffer.concat(chunks),
            });
          });
          response.on('error', (error) => reject(enforcedError ?? error));
        },
      );
      request.setTimeout(timeoutMs, () => {
        enforcedError = new NetworkSecurityError(
          'REQUEST_TIMEOUT',
          'The website request timed out.',
        );
        request.destroy(enforcedError);
      });
      request.on('error', (error) => {
        if (enforcedError) reject(enforcedError);
        else if (error instanceof NetworkSecurityError) reject(error);
        else
          reject(new NetworkSecurityError('SITE_UNREACHABLE', 'The website could not be reached.'));
      });
      request.end();
    });
  }
}

export class SafePublicHttpClient {
  constructor(
    private readonly resolver: DnsResolver = new SystemDnsResolver(),
    private readonly transport: HttpTransport = new PinnedHttpTransport(),
  ) {}

  async get(input: string, options: SafeHttpRequestOptions = {}): Promise<SafeHttpResponse> {
    const maximumRedirects = options.maximumRedirects ?? 3;
    const timeoutMs = options.timeoutMs ?? 8_000;
    const maximumBytes = options.maximumBytes ?? 512 * 1_024;
    let current = new URL(normalizeSecurityUrl(input));

    for (let redirects = 0; ; redirects += 1) {
      const { addresses } = await validatePublicDestination(current.href, this.resolver);
      const response = await this.transport.request(
        current,
        addresses[0]!,
        timeoutMs,
        maximumBytes,
      );
      if (response.statusCode >= 300 && response.statusCode < 400) {
        const location = response.headers.location;
        if (!location) {
          throw new NetworkSecurityError(
            'INVALID_RESPONSE',
            'The website returned an invalid redirect.',
          );
        }
        if (redirects >= maximumRedirects) {
          throw new NetworkSecurityError(
            'REDIRECT_LIMIT_EXCEEDED',
            'The website returned too many redirects.',
          );
        }
        let next: URL;
        try {
          next = new URL(location, current);
          normalizeSecurityUrl(next.href);
        } catch (error) {
          if (error instanceof NetworkSecurityError) throw error;
          throw new NetworkSecurityError('UNSAFE_REDIRECT', 'The website redirect was rejected.');
        }
        if (options.redirectPolicy && !options.redirectPolicy(current, next)) {
          throw new NetworkSecurityError('UNSAFE_REDIRECT', 'The website redirect was rejected.');
        }
        current = next;
        continue;
      }
      const contentType = response.headers['content-type']?.split(';', 1)[0]?.trim().toLowerCase();
      if (
        options.allowedContentTypes &&
        (!contentType || !options.allowedContentTypes.includes(contentType))
      ) {
        throw new NetworkSecurityError(
          'INVALID_CONTENT_TYPE',
          'The website did not return an expected content type.',
        );
      }
      return { ...response, finalUrl: current.href };
    }
  }
}
