import type { ApiErrorPayload } from '@/types/api';

export class ApiError extends Error {
  readonly status: number;
  readonly messages: string[];

  constructor(status: number, messages: string[]) {
    super(messages.join(', ') || `Request failed with status ${status}`);
    this.name = 'ApiError';
    this.status = status;
    this.messages = messages;
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
  body?: unknown;
  token?: string | null;
  signal?: AbortSignal;
  onUnauthorized?: () => void;
}

const DEFAULT_BASE_URL = 'http://localhost:3000';

export function getApiBaseUrl(): string {
  return (import.meta.env.VITE_API_BASE_URL as string | undefined) || DEFAULT_BASE_URL;
}

function extractMessages(payload: ApiErrorPayload | null, status: number): string[] {
  if (!payload?.message) {
    return [payload?.error || `Request failed (${status})`];
  }
  return Array.isArray(payload.message)
    ? payload.message
    : [payload.message];
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const { method = 'GET', body, token, signal, onUnauthorized } = options;

  const headers: Record<string, string> = {};
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    signal,
  });

  if (response.status === 401 && onUnauthorized) {
    onUnauthorized();
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
    }
  }

  if (!response.ok) {
    const payload =
      parsed && typeof parsed === 'object' ? (parsed as ApiErrorPayload) : null;
    throw new ApiError(
      response.status,
      extractMessages(payload, response.status),
    );
  }

  return parsed as T;
}
