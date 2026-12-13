import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/auth/AuthContext';
import { LandingPage } from './LandingPage';

function renderLanding(initialPath = '/', initialAuthMode: 'login' | 'register' | null = null) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <AuthProvider>
        <Routes>
          <Route
            path="/"
            element={<LandingPage initialAuthMode={initialAuthMode} />}
          />
          <Route
            path="/login"
            element={<LandingPage initialAuthMode="login" />}
          />
          <Route
            path="/register"
            element={<LandingPage initialAuthMode="register" />}
          />
          <Route path="/events" element={<h1>Upcoming Events</h1>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('LandingPage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('LP1: renders landing hero with Sign in and Create account triggers and no open dialog initially', () => {
    renderLanding('/');

    expect(
      screen.getByRole('heading', { level: 1, name: /book event tickets/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /sign in/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /create account/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('LP2: opens centered Login dialog on Sign in click, authenticates, and navigates to /events', async () => {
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

    renderLanding('/');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /sign in/i }));

    const dialog = await screen.findByRole('dialog');
    expect(dialog).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /login/i }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'password123');
    await user.click(
      screen.getByRole('button', { name: /^sign in$/i }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: 'Upcoming Events' }),
      ).toBeInTheDocument();
    });
  });

  it('LP3: opens Register dialog, submits registration, and switches to Login dialog with confirmation', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          id: 'u1',
          name: 'Alice',
          email: 'alice@example.com',
          role: 'USER',
          createdAt: new Date().toISOString(),
        }),
        { status: 201 },
      ),
    );

    renderLanding('/');
    const user = userEvent.setup();

    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /register/i }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText(/^name$/i), 'Alice');
    await user.type(screen.getByLabelText(/^email$/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/^password$/i), 'password123');
    await user.click(
      screen.getByRole('button', { name: /^create account$/i }),
    );

    expect(
      await screen.findByText(/account created\. please sign in\./i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /login/i }),
    ).toBeInTheDocument();
  });

  it('LP4: opens Login dialog when visiting /login and closes it on Close click', async () => {
    renderLanding('/login', 'login');

    expect(await screen.findByRole('dialog')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /login/i }),
    ).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /close/i }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    });
  });
});
