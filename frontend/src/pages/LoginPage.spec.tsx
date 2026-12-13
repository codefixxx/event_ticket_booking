import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/auth/AuthContext';
import { LoginPage } from './LoginPage';

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/register" element={<h1>Register</h1>} />
          <Route path="/events" element={<h1>Upcoming Events</h1>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('LoginPage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('L1: renders accessible email/password inputs, submit button, and link to /register', () => {
    renderLogin();

    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /sign in/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /register/i })).toHaveAttribute(
      'href',
      '/register',
    );
  });

  it('L2: shows validation alert for empty fields without calling fetch', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    renderLogin();

    await user.click(screen.getByRole('button', { name: /sign in/i }));

    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('L3: disables submit button while login request is pending', async () => {
    const user = userEvent.setup();
    let resolveFetch!: (res: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    renderLogin();
    await user.type(screen.getByLabelText(/email/i), 'user@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    const button = screen.getByRole('button', { name: /signing in/i });
    expect(button).toBeDisabled();

    resolveFetch(
      new Response(
        JSON.stringify({
          accessToken: 'tok',
          user: {
            id: 'u1',
            name: 'User',
            email: 'user@example.com',
            role: 'USER',
          },
        }),
        { status: 200 },
      ),
    );
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Upcoming Events' }),
      ).toBeInTheDocument(),
    );
  });

  it('L4: displays API error alert on 401 without storing session', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          statusCode: 401,
          message: 'Invalid email or password',
        }),
        { status: 401 },
      ),
    );

    renderLogin();
    await user.type(screen.getByLabelText(/email/i), 'user@example.com');
    await user.type(screen.getByLabelText(/password/i), 'WrongPass');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Invalid email or password',
      ),
    );
    expect(localStorage.getItem('etb_auth_session')).toBeNull();
  });

  it('L5: stores session and redirects to /events on 200 login', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          accessToken: 'jwt-123',
          user: {
            id: 'u1',
            name: 'Alice',
            email: 'alice@example.com',
            role: 'USER',
          },
        }),
        { status: 200 },
      ),
    );

    renderLogin();
    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Upcoming Events' }),
      ).toBeInTheDocument(),
    );
    expect(localStorage.getItem('etb_auth_session')).toContain('jwt-123');
  });

  it('L6: prevents open redirect when location state from.pathname is external or protocol-relative', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          accessToken: 'jwt-123',
          user: {
            id: 'u1',
            name: 'Alice',
            email: 'alice@example.com',
            role: 'USER',
          },
        }),
        { status: 200 },
      ),
    );

    render(
      <MemoryRouter
        initialEntries={[
          { pathname: '/login', state: { from: { pathname: '//evil.example' } } },
        ]}
      >
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/events" element={<h1>Upcoming Events</h1>} />
            <Route path="//evil.example" element={<h1>Evil Target</h1>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>,
    );

    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123!');
    await user.click(screen.getByRole('button', { name: /sign in/i }));

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Upcoming Events' }),
      ).toBeInTheDocument(),
    );
    expect(
      screen.queryByRole('heading', { name: 'Evil Target' }),
    ).not.toBeInTheDocument();
  });
});
