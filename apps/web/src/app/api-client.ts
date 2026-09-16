const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

interface ProblemDetails {
  detail?: string;
  code?: string;
  correlationId?: string;
}

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code?: string,
    readonly correlationId?: string,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

export async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body) headers.set('Content-Type', 'application/json');
  let response: Response;
  try {
    response = await fetch(`${API_URL}${path}`, {
      ...init,
      cache: init?.cache ?? 'no-store',
      credentials: 'include',
      headers,
    });
  } catch {
    throw new Error('AccessPulse is temporarily unavailable. Check your connection and try again.');
  }
  if (!response.ok) {
    const problem = (await response.json().catch(() => ({}))) as ProblemDetails;
    throw new ApiRequestError(
      problem.detail ?? 'The request could not be completed.',
      response.status,
      problem.code,
      problem.correlationId ?? response.headers.get('X-Correlation-Id') ?? undefined,
    );
  }
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
