import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { bookTicketsRequest } from '@/api/bookings';
import { ApiError } from '@/api/client';
import {
  listEventsRequest,
  searchEventsRequest,
  type SearchEventsParams,
} from '@/api/events';
import { useAuth } from '@/auth/AuthContext';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import {
  formatEventDateTime,
  formatPaiseToRupees,
  parseRupeesToPaise,
} from '@/lib/format';
import {
  EVENT_CATEGORIES,
  type BookingItem,
  type EventCategory,
  type EventItem,
} from '@/types/api';

const ALL_CATEGORIES = 'ALL';

export function EventsPage() {
  const { accessToken, logout } = useAuth();

  const [events, setEvents] = useState<EventItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [bookingSuccess, setBookingSuccess] = useState<BookingItem | null>(
    null,
  );
  const [bookingEventId, setBookingEventId] = useState<string | null>(null);
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Search/filter state
  const [nameFilter, setNameFilter] = useState('');
  const [venueFilter, setVenueFilter] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>(ALL_CATEGORIES);
  const [fromFilter, setFromFilter] = useState('');
  const [toFilter, setToFilter] = useState('');
  const [minPriceFilter, setMinPriceFilter] = useState('');
  const [maxPriceFilter, setMaxPriceFilter] = useState('');
  const [activeSearch, setActiveSearch] = useState<SearchEventsParams | null>(
    null,
  );

  const fetchEvents = useCallback(
    async (
      searchParams: SearchEventsParams | null,
      signal?: AbortSignal,
    ) => {
      if (!accessToken) return;
      setIsLoading(true);
      setError(null);
      try {
        const data = searchParams
          ? await searchEventsRequest(accessToken, searchParams, {
              signal,
              onUnauthorized: logout,
            })
          : await listEventsRequest(accessToken, {
              signal,
              onUnauthorized: logout,
            });
        if (!signal?.aborted) {
          setEvents(data);
          setNowMs(Date.now());
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!signal?.aborted) {
          setError(
            err instanceof ApiError
              ? err.messages.join(', ')
              : 'Failed to load events.',
          );
        }
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [accessToken, logout],
  );

  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();

    const request = activeSearch
      ? searchEventsRequest(accessToken, activeSearch, {
          signal: controller.signal,
          onUnauthorized: logout,
        })
      : listEventsRequest(accessToken, {
          signal: controller.signal,
          onUnauthorized: logout,
        });

    request
      .then((data) => {
        setEvents(data);
        setNowMs(Date.now());
        setError(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof ApiError
            ? err.messages.join(', ')
            : 'Failed to load events.',
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [accessToken, logout, activeSearch]);

  const handleSearch = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setBookingSuccess(null);

    let minPrice: number | undefined;
    if (minPriceFilter.trim()) {
      const parsed = parseRupeesToPaise(minPriceFilter);
      if (parsed === null) {
        setError(
          'Min price must be a non-negative Rupee amount with up to two decimal places.',
        );
        return;
      }
      minPrice = parsed;
    }

    let maxPrice: number | undefined;
    if (maxPriceFilter.trim()) {
      const parsed = parseRupeesToPaise(maxPriceFilter);
      if (parsed === null) {
        setError(
          'Max price must be a non-negative Rupee amount with up to two decimal places.',
        );
        return;
      }
      maxPrice = parsed;
    }

    if (
      minPrice !== undefined &&
      maxPrice !== undefined &&
      minPrice > maxPrice
    ) {
      setError('Min price cannot be greater than max price.');
      return;
    }

    const fromIso = fromFilter ? new Date(fromFilter).toISOString() : undefined;
    const toIso = toFilter ? new Date(toFilter).toISOString() : undefined;
    if (
      fromIso &&
      toIso &&
      new Date(fromIso).getTime() > new Date(toIso).getTime()
    ) {
      setError('From date cannot be later than To date.');
      return;
    }

    const params: SearchEventsParams = {
      ...(nameFilter.trim() ? { name: nameFilter.trim() } : {}),
      ...(venueFilter.trim() ? { venue: venueFilter.trim() } : {}),
      ...(categoryFilter !== ALL_CATEGORIES
        ? { category: categoryFilter as EventCategory }
        : {}),
      ...(fromIso ? { from: fromIso } : {}),
      ...(toIso ? { to: toIso } : {}),
      ...(minPrice !== undefined ? { minPrice } : {}),
      ...(maxPrice !== undefined ? { maxPrice } : {}),
    };

    const hasAnyFilter = Object.keys(params).length > 0;
    const nextSearch = hasAnyFilter ? params : null;
    if (nextSearch !== null || activeSearch !== null) {
      setIsLoading(true);
      setActiveSearch(nextSearch);
    }
  };

  const handleReset = () => {
    setNameFilter('');
    setVenueFilter('');
    setCategoryFilter(ALL_CATEGORIES);
    setFromFilter('');
    setToFilter('');
    setMinPriceFilter('');
    setMaxPriceFilter('');
    setError(null);
    setBookingSuccess(null);
    if (activeSearch !== null) {
      setIsLoading(true);
      setActiveSearch(null);
    }
  };

  const handleBook = async (evt: EventItem) => {
    if (!accessToken) return;
    setError(null);
    setBookingSuccess(null);

    const rawQty = quantities[evt.id] ?? '1';
    const qty = Number(rawQty);
    if (!Number.isInteger(qty) || qty < 1 || qty > 200) {
      setError('Ticket quantity must be a whole number between 1 and 200.');
      return;
    }
    if (qty > evt.seatsAvailable) {
      setError(
        `Only ${evt.seatsAvailable} ${evt.seatsAvailable === 1 ? 'seat' : 'seats'} available.`,
      );
      return;
    }

    setBookingEventId(evt.id);
    try {
      const booking = await bookTicketsRequest(
        accessToken,
        evt.id,
        qty,
        logout,
      );
      setBookingSuccess(booking);
      await fetchEvents(activeSearch);
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.messages.join(', ')
          : 'Failed to book tickets.',
      );
      await fetchEvents(activeSearch);
    } finally {
      setBookingEventId(null);
    }
  };

  return (
    <section aria-labelledby="events-heading" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 id="events-heading" className="text-2xl font-bold tracking-tight">
          Upcoming Events
        </h1>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Search &amp; Filter</CardTitle>
        </CardHeader>
        <form onSubmit={handleSearch} noValidate>
          <CardContent className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="filter-name">Event Name</Label>
              <Input
                id="filter-name"
                value={nameFilter}
                onChange={(e) => setNameFilter(e.target.value)}
                placeholder="e.g. Rock Night"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-venue">Venue</Label>
              <Input
                id="filter-venue"
                value={venueFilter}
                onChange={(e) => setVenueFilter(e.target.value)}
                placeholder="e.g. Main Arena"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-category">Category</Label>
              <Select
                value={categoryFilter}
                onValueChange={(val) =>
                  setCategoryFilter(val ?? ALL_CATEGORIES)
                }
              >
                <SelectTrigger id="filter-category">
                  <SelectValue placeholder="All categories" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_CATEGORIES}>All Categories</SelectItem>
                  {EVENT_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {cat}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1.5">
                <Label htmlFor="filter-min-price">Min Price (₹)</Label>
                <Input
                  id="filter-min-price"
                  type="text"
                  inputMode="decimal"
                  value={minPriceFilter}
                  onChange={(e) => setMinPriceFilter(e.target.value)}
                  placeholder="0"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="filter-max-price">Max Price (₹)</Label>
                <Input
                  id="filter-max-price"
                  type="text"
                  inputMode="decimal"
                  value={maxPriceFilter}
                  onChange={(e) => setMaxPriceFilter(e.target.value)}
                  placeholder="5000"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-from">From Date</Label>
              <Input
                id="filter-from"
                type="datetime-local"
                value={fromFilter}
                onChange={(e) => setFromFilter(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="filter-to">To Date</Label>
              <Input
                id="filter-to"
                type="datetime-local"
                value={toFilter}
                onChange={(e) => setToFilter(e.target.value)}
              />
            </div>

            <div className="flex items-end gap-2 sm:col-span-2">
              <Button type="submit">Search</Button>
              <Button type="button" variant="outline" onClick={handleReset}>
                Reset
              </Button>
            </div>
          </CardContent>
        </form>
      </Card>

      {error && (
        <Alert variant="destructive" role="alert">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {bookingSuccess && (
        <Alert role="status">
          <AlertTitle>Booking Confirmed</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>
              Booked {bookingSuccess.tickets} ticket(s) for{' '}
              {formatPaiseToRupees(bookingSuccess.totalPricePaise)}.
            </span>
            <Link to="/bookings" className="text-primary underline">
              View My Bookings
            </Link>
          </AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <div
          data-testid="events-loading"
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          {[1, 2, 3].map((idx) => (
            <Card key={idx}>
              <CardHeader>
                <Skeleton className="h-5 w-2/3" />
                <Skeleton className="h-4 w-1/2" />
              </CardHeader>
              <CardContent className="space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
              </CardContent>
            </Card>
          ))}
        </div>
      ) : events.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-3 py-10 text-center">
            <p className="text-muted-foreground">No upcoming events found.</p>
            {activeSearch && (
              <Button type="button" variant="outline" onClick={handleReset}>
                Clear filters
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {events.map((evt) => {
            const isSoldOut = evt.seatsAvailable === 0;
            const isStarted = new Date(evt.dateTime).getTime() <= nowMs;
            const isDisabled =
              isSoldOut || isStarted || bookingEventId === evt.id;
            const maxTickets = Math.min(200, Math.max(1, evt.seatsAvailable));
            const qtyInputId = `tickets-${evt.id}`;

            return (
              <Card key={evt.id} className="flex flex-col justify-between">
                <CardHeader>
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-lg">{evt.name}</CardTitle>
                    <Badge variant="secondary">{evt.category}</Badge>
                  </div>
                  <CardDescription>
                    {evt.eventCode} · {evt.venue}
                  </CardDescription>
                </CardHeader>

                <CardContent className="space-y-2 text-sm">
                  <p>{formatEventDateTime(evt.dateTime)}</p>
                  <p className="text-base font-semibold">
                    {formatPaiseToRupees(evt.ticketPricePaise)}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-muted-foreground">
                      {evt.seatsAvailable} / {evt.totalSeats} seats left
                    </span>
                    {isSoldOut && <Badge variant="destructive">Sold Out</Badge>}
                    {isStarted && (
                      <Badge variant="outline">Event Started</Badge>
                    )}
                  </div>
                </CardContent>

                <CardFooter className="flex items-end gap-2 pt-2">
                  <div className="w-24 space-y-1">
                    <Label htmlFor={qtyInputId}>Tickets</Label>
                    <Input
                      id={qtyInputId}
                      type="number"
                      min={1}
                      max={maxTickets}
                      value={quantities[evt.id] ?? '1'}
                      onChange={(e) =>
                        setQuantities((prev) => ({
                          ...prev,
                          [evt.id]: e.target.value,
                        }))
                      }
                      disabled={isDisabled}
                    />
                  </div>
                  <Button
                    type="button"
                    className="flex-1"
                    disabled={isDisabled}
                    onClick={() => void handleBook(evt)}
                  >
                    {bookingEventId === evt.id
                      ? 'Booking...'
                      : 'Book Tickets'}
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
