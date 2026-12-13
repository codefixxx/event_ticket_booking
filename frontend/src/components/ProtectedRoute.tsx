import { ShieldAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '@/auth/AuthContext';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import type { Role } from '@/types/api';

interface ProtectedRouteProps {
  children: ReactNode;
  requiredRole?: Role;
}

export function ProtectedRoute({
  children,
  requiredRole,
}: ProtectedRouteProps) {
  const { isAuthenticated, user } = useAuth();
  const location = useLocation();

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace state={{ from: location }} />;
  }

  if (requiredRole && user.role !== requiredRole) {
    return (
      <div className="mx-auto max-w-lg py-12">
        <Alert variant="destructive" role="alert">
          <ShieldAlert className="h-4 w-4" aria-hidden="true" />
          <AlertTitle>Access Denied (403)</AlertTitle>
          <AlertDescription className="mt-2 space-y-4">
            <p>You do not have permission to view this page.</p>
            <Link
              to="/events"
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              Back to Upcoming Events
            </Link>
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  return <>{children}</>;
}
