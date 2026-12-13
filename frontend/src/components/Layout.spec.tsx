import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AuthProvider } from '@/auth/AuthContext';
import { Layout } from './Layout';

function renderLayout() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <AuthProvider>
        <Layout>
          <div>Content</div>
        </Layout>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('Layout theme toggle', () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  afterEach(() => {
    cleanup();
    localStorage.clear();
    document.documentElement.classList.remove('dark');
  });

  it('toggles dark class on documentElement and persists theme in localStorage', async () => {
    renderLayout();

    const toggle = screen.getByRole('button', { name: /switch to dark mode/i });
    expect(document.documentElement.classList.contains('dark')).toBe(false);

    const user = userEvent.setup();
    await user.click(toggle);

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(localStorage.getItem('etb_theme')).toBe('dark');
    expect(
      screen.getByRole('button', { name: /switch to light mode/i }),
    ).toBeInTheDocument();

    await user.click(
      screen.getByRole('button', { name: /switch to light mode/i }),
    );
    expect(document.documentElement.classList.contains('dark')).toBe(false);
    expect(localStorage.getItem('etb_theme')).toBe('light');
  });

  it('restores saved dark theme from localStorage on mount', () => {
    localStorage.setItem('etb_theme', 'dark');

    renderLayout();

    expect(document.documentElement.classList.contains('dark')).toBe(true);
    expect(
      screen.getByRole('button', { name: /switch to light mode/i }),
    ).toBeInTheDocument();
  });
});
