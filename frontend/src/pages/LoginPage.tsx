import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { loginRequest } from '@/api/auth';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface LoginLocationState {
  from?: { pathname?: string };
  registeredMessage?: string;
}

function sanitizeRedirectPath(pathname?: string): string {
  if (
    !pathname ||
    !pathname.startsWith('/') ||
    pathname.startsWith('//') ||
    pathname.startsWith('/\\') ||
    pathname === '/login' ||
    pathname === '/register'
  ) {
    return '/events';
  }
  return pathname;
}

export interface LoginFormProps {
  registeredMessage?: string | null;
  onSwitchToRegister?: () => void;
  inDialog?: boolean;
}

export function LoginForm({
  registeredMessage,
  onSwitchToRegister,
  inDialog = false,
}: LoginFormProps) {
  const { setSession } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state as LoginLocationState | null) ?? null;
  const successBanner = registeredMessage ?? state?.registeredMessage ?? null;

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setError('Email and password are required');
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await loginRequest({ email: trimmedEmail, password });
      setSession(response);
      const target = sanitizeRedirectPath(state?.from?.pathname);
      navigate(target, { replace: true });
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.messages.join(', '));
      } else {
        setError('Unable to sign in. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const fields = (
    <>
      {successBanner && !error && (
        <Alert>
          <AlertDescription>{successBanner}</AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <Label htmlFor="login-email">Email</Label>
        <Input
          id="login-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="login-password">Password</Label>
        <Input
          id="login-password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
      </div>
    </>
  );

  const actions = (
    <>
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? 'Signing in...' : 'Sign in'}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Don&apos;t have an account?{' '}
        {onSwitchToRegister ? (
          <button
            type="button"
            onClick={onSwitchToRegister}
            className="text-primary underline"
          >
            Register
          </button>
        ) : (
          <Link to="/register" className="text-primary underline">
            Register
          </Link>
        )}
      </p>
    </>
  );

  if (inDialog) {
    return (
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        <div className="space-y-4">{fields}</div>
        <div className="flex flex-col gap-3">{actions}</div>
      </form>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      <CardContent className="space-y-4">{fields}</CardContent>
      <CardFooter className="flex flex-col gap-3 pt-4">{actions}</CardFooter>
    </form>
  );
}

export function LoginPage() {
  return (
    <section
      aria-labelledby="login-heading"
      className="mx-auto max-w-md py-8"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h1 id="login-heading" className="text-2xl font-bold tracking-tight">
              Login
            </h1>
          </CardTitle>
          <CardDescription>
            Sign in to view events and your bookings.
          </CardDescription>
        </CardHeader>

        <LoginForm />
      </Card>
    </section>
  );
}
