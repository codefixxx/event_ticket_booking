import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Calendar, MapPin, Ticket } from 'lucide-react';
import { cancelBookingRequest, getMyBookingsRequest } from '@/api/bookings';
import { ApiError } from '@/api/client';
import { useAuth } from '@/auth/AuthContext';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, buttonVariants } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { formatEventDateTime, formatPaiseToRupees } from '@/lib/format';
import type { BookingWithEvent } from '@/types/api';

export function BookingsPage() {
  const { accessToken, logout } = useAuth();

  const [bookings, setBookings] = useState<BookingWithEvent[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cancelSuccess, setCancelSuccess] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();

    getMyBookingsRequest(accessToken, {
      signal: controller.signal,
      onUnauthorized: logout,
    })
      .then((data) => {
        setBookings(data);
        setNowMs(Date.now());
        setError(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof ApiError ? err.message : 'Failed to load bookings',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [accessToken, logout, reloadKey]);

  const handleRetry = useCallback(() => {
    setIsLoading(true);
    setError(null);
    setReloadKey((k) => k + 1);
  }, []);

  const handleCancel = useCallback(
    async (booking: BookingWithEvent) => {
      if (!accessToken) return;
      setCancellingId(booking.id);
      setError(null);
      setCancelSuccess(null);

      try {
        const updated = await cancelBookingRequest(
          accessToken,
          booking.id,
          logout,
        );
        setBookings((prev) =>
          prev.map((item) =>
            item.id === booking.id
              ? {
                  ...item,
                  status: updated.status,
                  cancelledAt: updated.cancelledAt,
                  cancellationReason: updated.cancellationReason,
                  cancelledById: updated.cancelledById,
                }
              : item,
          ),
        );
        setNowMs(Date.now());
        setCancelSuccess(
          `Booking cancelled for ${booking.event.name} (${booking.tickets} ${booking.tickets === 1 ? 'ticket' : 'tickets'}).`,
        );
      } catch (err) {
        setError(
          err instanceof ApiError ? err.message : 'Failed to cancel booking',
        );
      } finally {
        setCancellingId(null);
      }
    },
    [accessToken, logout],
  );

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
            My Bookings
          </h1>
          <p className="text-sm text-muted-foreground">
            Your ticket orders. Cancel any confirmed booking before the event
            starts.
          </p>
        </div>
        {!isLoading && bookings.length > 0 ? (
          <Link
            to="/events"
            className={buttonVariants({ variant: 'outline', size: 'sm' })}
          >
            Browse events
          </Link>
        ) : null}
      </div>

      {cancelSuccess ? (
        <Alert role="status">
          <AlertTitle>Booking cancelled</AlertTitle>
          <AlertDescription>{cancelSuccess}</AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>Unable to complete request</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{error}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleRetry}
            >
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {isLoading ? (
        <div
          data-testid="bookings-loading"
          aria-busy="true"
          className="grid gap-4 md:grid-cols-2"
        >
          {[0, 1].map((idx) => (
            <Card key={idx}>
              <CardHeader>
                <Skeleton className="h-6 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </CardHeader>
              <CardContent className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
              </CardContent>
              <CardFooter>
                <Skeleton className="h-9 w-32" />
              </CardFooter>
            </Card>
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>You have no bookings yet</CardTitle>
            <CardDescription>
              Pick an upcoming event to book seats.
            </CardDescription>
          </CardHeader>
          <CardFooter>
            <Link to="/events" className={buttonVariants()}>
              Browse events
            </Link>
          </CardFooter>
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {bookings.map((booking) => {
            const eventStarted =
              new Date(booking.event.dateTime).getTime() <= nowMs;
            const isEventCancelled = booking.event.status === 'CANCELLED';
            const isBookingCancelled = booking.status === 'CANCELLED';
            const canCancel =
              !isBookingCancelled && !isEventCancelled && !eventStarted;

            return (
              <Card key={booking.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <CardTitle className="text-lg">
                        {booking.event.name}
                      </CardTitle>
                      <CardDescription className="font-mono text-xs">
                        {booking.event.eventCode} · {booking.event.category}
                      </CardDescription>
                    </div>
                    <Badge
                      variant={isBookingCancelled ? 'secondary' : 'default'}
                    >
                      {booking.status}
                    </Badge>
                  </div>
                </CardHeader>

                <CardContent className="space-y-2 text-sm">
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{booking.event.venue}</span>
                  </div>
                  <div className="flex items-center gap-2 text-muted-foreground">
                    <Calendar className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{formatEventDateTime(booking.event.dateTime)}</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Ticket
                      className="h-4 w-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <span>
                      {booking.tickets}{' '}
                      {booking.tickets === 1 ? 'ticket' : 'tickets'} · Total:{' '}
                      <strong>
                        {formatPaiseToRupees(booking.totalPricePaise)}
                      </strong>{' '}
                      <span className="text-muted-foreground">
                        ({formatPaiseToRupees(booking.unitPricePaise)} each)
                      </span>
                    </span>
                  </div>

                  {isEventCancelled ? (
                    <p className="text-xs font-medium text-destructive">
                      Event cancelled
                    </p>
                  ) : eventStarted && !isBookingCancelled ? (
                    <p className="text-xs text-muted-foreground">
                      Event has already started
                    </p>
                  ) : null}

                  {isBookingCancelled && booking.cancellationReason ? (
                    <p className="text-xs text-muted-foreground">
                      Reason: {booking.cancellationReason}
                    </p>
                  ) : null}
                </CardContent>

                <CardFooter>
                  <Button
                    type="button"
                    variant={canCancel ? 'destructive' : 'outline'}
                    size="sm"
                    disabled={!canCancel || cancellingId === booking.id}
                    onClick={() => handleCancel(booking)}
                  >
                    {cancellingId === booking.id
                      ? 'Cancelling...'
                      : 'Cancel Booking'}
                  </Button>
                </CardFooter>
              </Card>
            );
          })}
        </div>
      )}
    </section>
  );
}
