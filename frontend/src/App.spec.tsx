import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthProvider } from '@/auth/AuthContext';
import { AppRoutes } from '@/App';

describe('App routing & role protection foundation', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
  });

  it('redirects unauthenticated users from /events to /login', () => {
    render(
      <MemoryRouter initialEntries={['/events']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Login' }),
    ).toBeInTheDocument();
  });

  it('renders 403 Access Denied when a USER visits /admin/events', () => {
    localStorage.setItem(
      'etb_auth_session',
      JSON.stringify({
        accessToken: 'user-token',
        user: {
          id: 'u1',
          name: 'Regular User',
          email: 'user@example.com',
          role: 'USER',
        },
      }),
    );

    render(
      <MemoryRouter initialEntries={['/admin/events']}>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole('alert')).toHaveTextContent('Access Denied (403)');
    expect(screen.queryByRole('link', { name: 'Admin' })).not.toBeInTheDocument();
  });
});
