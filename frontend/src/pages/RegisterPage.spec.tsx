import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/auth/AuthContext';
import { RegisterPage } from './RegisterPage';

function renderRegister() {
  return render(
    <MemoryRouter initialEntries={['/register']}>
      <AuthProvider>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/login" element={<h1>Login</h1>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('RegisterPage', () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('R1: renders accessible name/email/password inputs, submit button, and link to /login', () => {
    renderRegister();

    expect(screen.getByLabelText(/name/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /create account/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /login/i })).toHaveAttribute(
      'href',
      '/login',
    );
  });

  it('R2: rejects password shorter than 8 characters or exceeding 72 UTF-8 bytes without calling fetch', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    renderRegister();

    await user.type(screen.getByLabelText(/name/i), 'Alice');
    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'short7');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/8 characters/i);
    expect(fetchMock).not.toHaveBeenCalled();

    // 25 four-byte emojis = 100 UTF-8 bytes (> 72 bytes)
    await user.clear(screen.getByLabelText(/password/i));
    await user.type(
      screen.getByLabelText(/password/i),
      '😀'.repeat(20),
    );
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/72/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('R3: disables submit button while registration request is pending', async () => {
    const user = userEvent.setup();
    let resolveFetch!: (res: Response) => void;
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );

    renderRegister();
    await user.type(screen.getByLabelText(/name/i), 'Alice');
    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    expect(
      screen.getByRole('button', { name: /creating account/i }),
    ).toBeDisabled();

    resolveFetch(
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
    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Login' }),
      ).toBeInTheDocument(),
    );
  });

  it('R4: displays API error alert on 409 duplicate email', async () => {
    const user = userEvent.setup();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          statusCode: 409,
          message: 'Email is already registered',
        }),
        { status: 409 },
      ),
    );

    renderRegister();
    await user.type(screen.getByLabelText(/name/i), 'Alice');
    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Email is already registered',
      ),
    );
  });

  it('R5: navigates to /login on 201 registration success', async () => {
    const user = userEvent.setup();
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

    renderRegister();
    await user.type(screen.getByLabelText(/name/i), 'Alice');
    await user.type(screen.getByLabelText(/email/i), 'alice@example.com');
    await user.type(screen.getByLabelText(/password/i), 'Password123!');
    await user.click(screen.getByRole('button', { name: /create account/i }));

    await waitFor(() =>
      expect(
        screen.getByRole('heading', { name: 'Login' }),
      ).toBeInTheDocument(),
    );
  });
});
