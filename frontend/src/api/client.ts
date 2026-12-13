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
  timeoutMs?: number;
  onUnauthorized?: () => void;
}

const DEFAULT_BASE_URL = 'http://localhost:3000';
const DEFAULT_TIMEOUT_MS = 15_000;

let unauthorizedHandler: (() => void) | null = null;

export function registerUnauthorizedHandler(
  handler: (() => void) | null,
): void {
  unauthorizedHandler = handler;
}

export function getApiBaseUrl(): string {
  const configured =
    (import.meta.env.VITE_API_BASE_URL as string | undefined)?.trim() ||
    DEFAULT_BASE_URL;
  return configured.replace(/\/+$/, '');
}

function buildTrustedUrl(path: string): string {
  if (!path.startsWith('/') || path.startsWith('//') || path.startsWith('/\\')) {
    throw new ApiError(0, ['Invalid API request path']);
  }

  const base = new URL(getApiBaseUrl());
  if (base.protocol !== 'http:' && base.protocol !== 'https:') {
    throw new ApiError(0, ['Invalid API base protocol']);
  }

  const resolved = new URL(path, base);
  if (resolved.origin !== base.origin) {
    throw new ApiError(0, ['Cross-origin API request blocked']);
  }

  return resolved.toString();
}

function extractMessages(
  payload: ApiErrorPayload | null,
  status: number,
): string[] {
  if (status >= 500) {
    return ['Server error. Please try again later.'];
  }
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
  const {
    method = 'GET',
    body,
    token,
    signal,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    onUnauthorized,
  } = options;

  const targetUrl = buildTrustedUrl(path);

  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
  }
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }

  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), timeoutMs);
  const onCallerAbort = () => timeoutController.abort();

  if (signal) {
    if (signal.aborted) {
      timeoutController.abort();
    } else {
      signal.addEventListener('abort', onCallerAbort, { once: true });
    }
  }

  let response: Response;
  try {
    response = await fetch(targetUrl, {
      method,
      headers,
      credentials: 'omit',
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: timeoutController.signal,
    });
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onCallerAbort);
  }

  if (response.status === 401) {
    unauthorizedHandler?.();
    onUnauthorized?.();
  }

  const text = await response.text();
  let parsed: unknown = null;
  let parseFailed = false;
  if (text) {
    try {
      parsed = JSON.parse(text) as unknown;
    } catch {
      parsed = null;
      parseFailed = true;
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

  if (parseFailed) {
    throw new ApiError(response.status, ['Invalid response from server']);
  }

  return parsed as T;
}
