import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { LoginForm } from '@/pages/LoginPage';
import { RegisterForm } from '@/pages/RegisterPage';

export interface LandingPageProps {
  initialAuthMode?: 'login' | 'register' | null;
}

export function LandingPage({ initialAuthMode = null }: LandingPageProps) {
  const navigate = useNavigate();
  const location = useLocation();
  const [authMode, setAuthMode] = useState<'login' | 'register' | null>(
    initialAuthMode,
  );
  const [registeredMessage, setRegisteredMessage] = useState<string | null>(
    null,
  );

  const handleOpenChange = (open: boolean) => {
    if (!open) {
      setAuthMode(null);
      if (location.pathname === '/login' || location.pathname === '/register') {
        navigate('/', { replace: true });
      }
    }
  };

  return (
    <section aria-labelledby="landing-heading" className="space-y-12 py-12">
      <div className="mx-auto max-w-2xl space-y-5 text-center">
        <h1
          id="landing-heading"
          className="text-4xl font-bold tracking-tight sm:text-5xl"
        >
          Book event tickets
        </h1>

        <p className="mx-auto max-w-xl text-base text-muted-foreground sm:text-lg">
          Check upcoming concerts, conferences, sports, and theatre shows, pick
          your seats, and cancel before an event starts if plans change.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
          <Button
            type="button"
            size="lg"
            onClick={() => {
              setRegisteredMessage(null);
              setAuthMode('login');
            }}
          >
            Sign in
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => {
              setRegisteredMessage(null);
              setAuthMode('register');
            }}
          >
            Create account
          </Button>
        </div>
      </div>

      <div className="mx-auto grid max-w-2xl gap-6 border-t pt-8 text-sm sm:grid-cols-2">
        <div className="space-y-1">
          <h2 className="font-medium">Search by what matters</h2>
          <p className="text-muted-foreground">
            Filter upcoming events by name, venue, category, date range, or
            Rupee price.
          </p>
        </div>
        <div className="space-y-1">
          <h2 className="font-medium">Live seat counts</h2>
          <p className="text-muted-foreground">
            Reserve up to 200 tickets per order. Cancelling before start time
            returns those seats.
          </p>
        </div>
      </div>

      <Dialog open={authMode !== null} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold tracking-tight">
              {authMode === 'register' ? 'Register' : 'Login'}
            </DialogTitle>
            <DialogDescription>
              {authMode === 'register'
                ? 'Create an account to book tickets.'
                : 'Sign in to view events and your bookings.'}
            </DialogDescription>
          </DialogHeader>

          {authMode === 'register' ? (
            <RegisterForm
              inDialog
              onSuccess={() => {
                setRegisteredMessage('Account created. Please sign in.');
                setAuthMode('login');
              }}
              onSwitchToLogin={() => {
                setRegisteredMessage(null);
                setAuthMode('login');
              }}
            />
          ) : (
            <LoginForm
              inDialog
              registeredMessage={registeredMessage}
              onSwitchToRegister={() => {
                setRegisteredMessage(null);
                setAuthMode('register');
              }}
            />
          )}
        </DialogContent>
      </Dialog>
    </section>
  );
}
