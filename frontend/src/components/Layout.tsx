import { LogOut, Moon, Sun, Ticket } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';

const THEME_STORAGE_KEY = 'etb_theme';
type Theme = 'light' | 'dark';

function getInitialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  const saved = localStorage.getItem(THEME_STORAGE_KEY);
  if (saved === 'light' || saved === 'dark') {
    return saved;
  }
  if (
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-color-scheme: dark)').matches
  ) {
    return 'dark';
  }
  return 'light';
}

export function Layout({ children }: { children: ReactNode }) {
  const { isAuthenticated, isAdmin, user, logout } = useAuth();
  const location = useLocation();
  const [theme, setTheme] = useState<Theme>(getInitialTheme);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [theme]);

  const toggleTheme = () => {
    setTheme((prev) => {
      const next: Theme = prev === 'dark' ? 'light' : 'dark';
      localStorage.setItem(THEME_STORAGE_KEY, next);
      return next;
    });
  };

  const themeToggleButton = (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      onClick={toggleTheme}
      aria-label={
        theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
      }
    >
      {theme === 'dark' ? (
        <Sun className="h-4 w-4" aria-hidden="true" />
      ) : (
        <Moon className="h-4 w-4" aria-hidden="true" />
      )}
    </Button>
  );

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col">
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-3">
          <Link
            to={isAuthenticated ? '/events' : '/login'}
            className="flex items-center gap-2 font-semibold tracking-tight"
          >
            <Ticket className="h-5 w-5" aria-hidden="true" />
            <span>Event Tickets</span>
          </Link>

          {isAuthenticated && user ? (
            <nav
              aria-label="Main navigation"
              className="flex flex-wrap items-center gap-2 sm:gap-4"
            >
              <Link
                to="/events"
                className={buttonVariants({
                  variant: location.pathname === '/events' ? 'default' : 'ghost',
                  size: 'sm',
                })}
              >
                Events
              </Link>
              <Link
                to="/bookings"
                className={buttonVariants({
                  variant:
                    location.pathname === '/bookings' ? 'default' : 'ghost',
                  size: 'sm',
                })}
              >
                My Bookings
              </Link>
              {isAdmin && (
                <Link
                  to="/admin/events"
                  className={buttonVariants({
                    variant:
                      location.pathname === '/admin/events'
                        ? 'default'
                        : 'ghost',
                    size: 'sm',
                  })}
                >
                  Admin
                </Link>
              )}
              <div className="flex items-center gap-2 border-l pl-3">
                <span className="hidden text-sm text-muted-foreground sm:inline">
                  {user.name}
                </span>
                <Badge variant="secondary">{user.role}</Badge>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={logout}
                >
                  <LogOut className="mr-1 h-4 w-4" aria-hidden="true" />
                  Logout
                </Button>
                {themeToggleButton}
              </div>
            </nav>
          ) : (
            <nav
              aria-label="Authentication navigation"
              className="flex items-center gap-2"
            >
              <Link
                to="/login"
                className={buttonVariants({
                  variant: location.pathname === '/login' ? 'default' : 'ghost',
                  size: 'sm',
                })}
              >
                Login
              </Link>
              <Link
                to="/register"
                className={buttonVariants({
                  variant:
                    location.pathname === '/register' ? 'default' : 'ghost',
                  size: 'sm',
                })}
              >
                Register
              </Link>
              {themeToggleButton}
            </nav>
          )}
        </div>
      </header>

      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6">
        {children}
      </main>
    </div>
  );
}
