import { LogOut, Ticket } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';

export function Layout({ children }: { children: ReactNode }) {
  const { isAuthenticated, isAdmin, user, logout } = useAuth();
  const location = useLocation();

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
