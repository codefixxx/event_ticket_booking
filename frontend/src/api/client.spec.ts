import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiRequest } from './client';

describe('apiRequest', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('attaches Authorization and Content-Type headers and returns parsed JSON', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const result = await apiRequest<{ ok: boolean }>('/api/events', {
      method: 'POST',
      body: { name: 'Concert' },
      token: 'jwt-token',
    });

    expect(result).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      'http://localhost:3000/api/events',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer jwt-token',
        },
        body: JSON.stringify({ name: 'Concert' }),
      }),
    );
  });

  it('invokes onUnauthorized on 401 and throws ApiError with backend messages', async () => {
    const onUnauthorized = vi.fn();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({ statusCode: 401, message: 'Unauthorized' }),
        { status: 401 },
      ),
    );

    await expect(
      apiRequest('/api/bookings/me', {
        token: 'expired',
        onUnauthorized,
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      messages: ['Unauthorized'],
    } satisfies Partial<ApiError>);

    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });
});
