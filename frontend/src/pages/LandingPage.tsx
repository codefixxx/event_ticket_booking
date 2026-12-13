import { CalendarCheck, Search, ShieldCheck, Ticket } from 'lucide-react';
import { useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
    <section aria-labelledby="landing-heading" className="space-y-12 py-8">
      <div className="mx-auto max-w-3xl space-y-6 text-center">
        <div className="mx-auto inline-flex items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs font-medium text-muted-foreground">
          <Ticket className="h-3.5 w-3.5 text-primary" aria-hidden="true" />
          <span>Event Ticket Booking</span>
        </div>

        <h1
          id="landing-heading"
          className="text-4xl font-bold tracking-tight sm:text-5xl"
        >
          Book Event Tickets in Seconds
        </h1>

        <p className="mx-auto max-w-xl text-base text-muted-foreground sm:text-lg">
          Discover upcoming concerts, conferences, sports, and theatre shows.
          Reserve seats in real time and manage your bookings from one place.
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

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <Search className="mb-2 h-5 w-5 text-primary" aria-hidden="true" />
            <CardTitle className="text-base">Smart Search & Filters</CardTitle>
            <CardDescription>
              Filter upcoming events by name, venue, category, date range, and
              ticket price in Rupees.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <CalendarCheck
              className="mb-2 h-5 w-5 text-primary"
              aria-hidden="true"
            />
            <CardTitle className="text-base">Instant Reservations</CardTitle>
            <CardDescription>
              Pick your ticket quantity with live seat availability and instant
              booking confirmation.
            </CardDescription>
          </CardHeader>
        </Card>

        <Card>
          <CardHeader>
            <ShieldCheck
              className="mb-2 h-5 w-5 text-primary"
              aria-hidden="true"
            />
            <CardTitle className="text-base">Manage Bookings</CardTitle>
            <CardDescription>
              View your booking history, price snapshots, and cancel eligible
              upcoming reservations anytime.
            </CardDescription>
          </CardHeader>
        </Card>
      </div>

      <Dialog open={authMode !== null} onOpenChange={handleOpenChange}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold tracking-tight">
              {authMode === 'register' ? 'Register' : 'Login'}
            </DialogTitle>
            <DialogDescription>
              {authMode === 'register'
                ? 'Create an account to book tickets for upcoming events.'
                : 'Sign in to browse upcoming events and manage your bookings.'}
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
