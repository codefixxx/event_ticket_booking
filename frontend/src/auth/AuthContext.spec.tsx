import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from '@/api/client';
import { AuthProvider, useAuth } from './AuthContext';

function makeJwtWithExp(expSeconds: number): string {
  const header = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = btoa(JSON.stringify({ sub: 'u1', exp: expSeconds }));
  return `${header}.${payload}.signature`;
}

function AuthStatusProbe() {
  const { isAuthenticated, user } = useAuth();
  return (
    <div>
      <span data-testid="auth-state">
        {isAuthenticated ? `authed:${user?.email}` : 'anon'}
      </span>
    </div>
  );
}

describe('AuthContext security', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('rejects expired JWT from localStorage on init and clears storage', () => {
    const expiredToken = makeJwtWithExp(Math.floor(Date.now() / 1000) - 60);
    localStorage.setItem(
      'etb_auth_session',
      JSON.stringify({
        accessToken: expiredToken,
        user: { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER' },
      }),
    );

    render(
      <AuthProvider>
        <AuthStatusProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('auth-state')).toHaveTextContent('anon');
    expect(localStorage.getItem('etb_auth_session')).toBeNull();
  });

  it('rejects malformed 3-part JWT from localStorage on init and clears storage', () => {
    localStorage.setItem(
      'etb_auth_session',
      JSON.stringify({
        accessToken: 'hdr.!!!not-base64!!!.sig',
        user: { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER' },
      }),
    );

    render(
      <AuthProvider>
        <AuthStatusProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('auth-state')).toHaveTextContent('anon');
    expect(localStorage.getItem('etb_auth_session')).toBeNull();
  });

  it('clears session via centralized 401 handler even without per-call onUnauthorized', async () => {
    const validToken = makeJwtWithExp(Math.floor(Date.now() / 1000) + 3600);
    localStorage.setItem(
      'etb_auth_session',
      JSON.stringify({
        accessToken: validToken,
        user: { id: 'u1', name: 'Alice', email: 'alice@example.com', role: 'USER' },
      }),
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ message: 'Unauthorized' }), { status: 401 }),
    );

    render(
      <AuthProvider>
        <AuthStatusProbe />
      </AuthProvider>,
    );

    expect(screen.getByTestId('auth-state')).toHaveTextContent(
      'authed:alice@example.com',
    );

    await expect(
      apiRequest('/api/bookings/me', { token: validToken }),
    ).rejects.toMatchObject({ status: 401 });

    await waitFor(() => {
      expect(screen.getByTestId('auth-state')).toHaveTextContent('anon');
    });
    expect(localStorage.getItem('etb_auth_session')).toBeNull();
  });
});
