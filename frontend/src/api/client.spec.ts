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
        credentials: 'omit',
        headers: {
          Accept: 'application/json',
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

  it('rejects cross-origin or protocol-relative paths without calling fetch', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch');

    await expect(
      apiRequest('https://evil.example/steal', { token: 'jwt-token' }),
    ).rejects.toThrow();
    await expect(
      apiRequest('//evil.example/steal', { token: 'jwt-token' }),
    ).rejects.toThrow();

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sanitizes 5xx server errors and rejects malformed JSON on 200 responses', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ message: 'PrismaClientKnownRequestError: secret' }),
          { status: 500 },
        ),
      )
      .mockResolvedValueOnce(new Response('<html>not-json</html>', { status: 200 }));

    await expect(apiRequest('/api/events')).rejects.toMatchObject({
      status: 500,
      messages: ['Server error. Please try again later.'],
    });

    await expect(apiRequest('/api/events')).rejects.toMatchObject({
      status: 200,
      messages: ['Invalid response from server'],
    });
  });
});
