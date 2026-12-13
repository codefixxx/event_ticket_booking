import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { registerRequest } from '@/api/auth';
import { ApiError } from '@/api/client';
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

const utf8Encoder = new TextEncoder();

export interface RegisterFormProps {
  onSuccess?: () => void;
  onSwitchToLogin?: () => void;
  inDialog?: boolean;
}

export function RegisterForm({
  onSuccess,
  onSwitchToLogin,
  inDialog = false,
}: RegisterFormProps) {
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);

    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      setError('Name is required');
      return;
    }
    if (!trimmedEmail || !trimmedEmail.includes('@')) {
      setError('Please enter a valid email address');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters');
      return;
    }
    if (utf8Encoder.encode(password).length > 72) {
      setError('Password must not exceed 72 UTF-8 bytes');
      return;
    }

    setIsSubmitting(true);
    try {
      await registerRequest({
        name: trimmedName,
        email: trimmedEmail,
        password,
      });
      if (onSuccess) {
        onSuccess();
      } else {
        navigate('/login', {
          replace: true,
          state: {
            registeredMessage: 'Account created successfully. Please sign in.',
          },
        });
      }
    } catch (err) {
      if (err instanceof ApiError) {
        setError(err.messages.join(', '));
      } else {
        setError('Unable to create account. Please try again.');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const fields = (
    <>
      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="space-y-2">
        <Label htmlFor="register-name">Name</Label>
        <Input
          id="register-name"
          type="text"
          autoComplete="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="register-email">Email</Label>
        <Input
          id="register-email"
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="register-password">Password</Label>
        <Input
          id="register-password"
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
        />
        <p className="text-xs text-muted-foreground">
          8 characters minimum, up to 72 UTF-8 bytes.
        </p>
      </div>
    </>
  );

  const actions = (
    <>
      <Button type="submit" className="w-full" disabled={isSubmitting}>
        {isSubmitting ? 'Creating account...' : 'Create account'}
      </Button>
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        {onSwitchToLogin ? (
          <button
            type="button"
            onClick={onSwitchToLogin}
            className="text-primary underline"
          >
            Login
          </button>
        ) : (
          <Link to="/login" className="text-primary underline">
            Login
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

export function RegisterPage() {
  return (
    <section
      aria-labelledby="register-heading"
      className="mx-auto max-w-md py-8"
    >
      <Card>
        <CardHeader>
          <CardTitle>
            <h1
              id="register-heading"
              className="text-2xl font-bold tracking-tight"
            >
              Register
            </h1>
          </CardTitle>
          <CardDescription>
            Create an account to book tickets for upcoming events.
          </CardDescription>
        </CardHeader>

        <RegisterForm />
      </Card>
    </section>
  );
}
