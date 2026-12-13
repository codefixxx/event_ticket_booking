import { Pencil, Plus, Trash2 } from 'lucide-react';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { ApiError } from '@/api/client';
import {
  addSeatsRequest,
  createEventRequest,
  deleteEventRequest,
  listEventsRequest,
  updateEventRequest,
} from '@/api/events';
import { useAuth } from '@/auth/AuthContext';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import {
  formatEventDateTime,
  formatPaiseToRupees,
  parseRupeesToPaise,
} from '@/lib/format';
import {
  EVENT_CATEGORIES,
  type EventCategory,
  type EventItem,
} from '@/types/api';

const MAX_EVENT_PRICE_PAISE = 10_000_000;
const MAX_TOTAL_SEATS = 100_000;

interface EventFormState {
  eventCode: string;
  name: string;
  venue: string;
  category: EventCategory;
  dateTime: string;
  priceRupees: string;
  totalSeats: string;
}

const emptyFormState = (): EventFormState => ({
  eventCode: '',
  name: '',
  venue: '',
  category: 'CONCERT',
  dateTime: '',
  priceRupees: '',
  totalSeats: '',
});

function toDateTimeLocalValue(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function AdminEventsPage() {
  const { accessToken, logout } = useAuth();

  const [events, setEvents] = useState<EventItem[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // Create / Edit dialog state
  const [formOpen, setFormOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventItem | null>(null);
  const [formState, setFormState] = useState<EventFormState>(emptyFormState);
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  // Add seats per-event state
  const [seatInputs, setSeatInputs] = useState<Record<string, string>>({});
  const [addingSeatsId, setAddingSeatsId] = useState<string | null>(null);

  // Delete confirmation dialog state
  const [deletingEvent, setDeletingEvent] = useState<EventItem | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (!accessToken) return;
    const controller = new AbortController();

    listEventsRequest(accessToken, {
      includePast: true,
      signal: controller.signal,
      onUnauthorized: logout,
    })
      .then((data) => {
        setEvents(data);
        setError(null);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setError(
          err instanceof ApiError ? err.message : 'Failed to load events',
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

  const openCreateDialog = () => {
    setEditingEvent(null);
    setFormState(emptyFormState());
    setFormError(null);
    setFormOpen(true);
  };

  const openEditDialog = (event: EventItem) => {
    setEditingEvent(event);
    setFormState({
      eventCode: event.eventCode,
      name: event.name,
      venue: event.venue,
      category: event.category,
      dateTime: toDateTimeLocalValue(event.dateTime),
      priceRupees: (event.ticketPricePaise / 100).toFixed(2),
      totalSeats: String(event.totalSeats),
    });
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveEvent = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!accessToken) return;
    setFormError(null);

    const eventCode = formState.eventCode.trim();
    const name = formState.name.trim();
    const venue = formState.venue.trim();
    if (!eventCode || !name || !venue) {
      setFormError('Event code, name, and venue are required.');
      return;
    }

    const parsedDate = new Date(formState.dateTime);
    if (!formState.dateTime || Number.isNaN(parsedDate.getTime())) {
      setFormError('Please enter a valid event date and time.');
      return;
    }

    const paise = parseRupeesToPaise(formState.priceRupees);
    if (paise === null || paise > MAX_EVENT_PRICE_PAISE) {
      setFormError(
        'Please enter a valid Rupee price (0 to 100000.00, up to 2 decimals).',
      );
      return;
    }

    setIsSaving(true);
    try {
      if (editingEvent) {
        const updated = await updateEventRequest(
          accessToken,
          editingEvent.id,
          {
            eventCode,
            name,
            venue,
            category: formState.category,
            dateTime: parsedDate.toISOString(),
            ticketPricePaise: paise,
          },
          logout,
        );
        setEvents((prev) =>
          prev.map((item) => (item.id === updated.id ? updated : item)),
        );
        setStatusMessage(`Event updated: ${updated.name}`);
      } else {
        const totalSeats = Number(formState.totalSeats);
        if (
          !formState.totalSeats.trim() ||
          !Number.isInteger(totalSeats) ||
          totalSeats < 0 ||
          totalSeats > MAX_TOTAL_SEATS
        ) {
          setFormError('Total seats must be a whole number from 0 to 100000.');
          setIsSaving(false);
          return;
        }
        const created = await createEventRequest(
          accessToken,
          {
            eventCode,
            name,
            venue,
            category: formState.category,
            dateTime: parsedDate.toISOString(),
            ticketPricePaise: paise,
            totalSeats,
          },
          logout,
        );
        setEvents((prev) => [...prev, created]);
        setStatusMessage(`Event created: ${created.name}`);
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(
        err instanceof ApiError ? err.message : 'Unable to save event.',
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddSeats = async (event: EventItem) => {
    if (!accessToken) return;
    setError(null);
    setStatusMessage(null);

    const raw = (seatInputs[event.id] ?? '').trim();
    const seats = Number(raw);
    if (!raw || !Number.isInteger(seats) || seats < 1 || seats > MAX_TOTAL_SEATS) {
      setError('Please enter at least 1 seat (whole number up to 100000).');
      return;
    }

    setAddingSeatsId(event.id);
    try {
      const updated = await addSeatsRequest(
        accessToken,
        event.id,
        seats,
        logout,
      );
      setEvents((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item)),
      );
      setSeatInputs((prev) => ({ ...prev, [event.id]: '' }));
      setStatusMessage(`Added ${seats} seats to ${event.name}.`);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to add seats.',
      );
    } finally {
      setAddingSeatsId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!accessToken || !deletingEvent) return;
    setIsDeleting(true);
    setError(null);
    setStatusMessage(null);

    try {
      await deleteEventRequest(accessToken, deletingEvent.id, logout);
      setEvents((prev) => prev.filter((item) => item.id !== deletingEvent.id));
      setStatusMessage(`Event removed: ${deletingEvent.name}`);
      setDeletingEvent(null);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Failed to delete event.',
      );
      setDeletingEvent(null);
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <section aria-labelledby="page-heading" className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 id="page-heading" className="text-2xl font-bold tracking-tight">
            Admin Event Management
          </h1>
          <p className="text-sm text-muted-foreground">
            Create, edit, add seats, or delete/cancel active events.
          </p>
        </div>
        <Button type="button" onClick={openCreateDialog}>
          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Create Event
        </Button>
      </div>

      {statusMessage ? (
        <Alert role="status">
          <AlertTitle>Success</AlertTitle>
          <AlertDescription>{statusMessage}</AlertDescription>
        </Alert>
      ) : null}

      {error ? (
        <Alert variant="destructive" role="alert">
          <AlertTitle>Action failed</AlertTitle>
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
          data-testid="admin-events-loading"
          aria-busy="true"
          className="space-y-3"
        >
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : events.length === 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>No events found</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              Create your first event to start accepting bookings.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="pt-4">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Code</TableHead>
                  <TableHead>Event</TableHead>
                  <TableHead>Venue</TableHead>
                  <TableHead>Date &amp; Time</TableHead>
                  <TableHead>Price</TableHead>
                  <TableHead>Seats</TableHead>
                  <TableHead>Add Seats</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((event) => (
                  <TableRow key={event.id}>
                    <TableCell className="font-mono text-xs">
                      {event.eventCode}
                    </TableCell>
                    <TableCell>
                      <div className="font-medium">{event.name}</div>
                      <Badge variant="secondary" className="mt-1 text-xs">
                        {event.category}
                      </Badge>
                    </TableCell>
                    <TableCell>{event.venue}</TableCell>
                    <TableCell className="whitespace-nowrap text-xs">
                      {formatEventDateTime(event.dateTime)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap">
                      {formatPaiseToRupees(event.ticketPricePaise)}
                    </TableCell>
                    <TableCell className="whitespace-nowrap font-mono text-xs">
                      {event.seatsAvailable} / {event.totalSeats}
                    </TableCell>
                    <TableCell>
                      <div className="flex items-center gap-1.5">
                        <Input
                          type="number"
                          min={1}
                          step={1}
                          aria-label={`Add seats for ${event.name}`}
                          placeholder="+Seats"
                          className="h-8 w-20"
                          value={seatInputs[event.id] ?? ''}
                          onChange={(e) =>
                            setSeatInputs((prev) => ({
                              ...prev,
                              [event.id]: e.target.value,
                            }))
                          }
                        />
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={addingSeatsId === event.id}
                          onClick={() => handleAddSeats(event)}
                        >
                          Add Seats
                        </Button>
                      </div>
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => openEditDialog(event)}
                        >
                          <Pencil className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() => setDeletingEvent(event)}
                        >
                          <Trash2 className="mr-1 h-3.5 w-3.5" aria-hidden="true" />
                          Delete
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editingEvent ? 'Edit Event' : 'Create Event'}
            </DialogTitle>
            <DialogDescription>
              {editingEvent
                ? 'Update event details. Use Add Seats in the table to increase capacity.'
                : 'Fill in the event details. Enter ticket price in Rupees (₹).'}
            </DialogDescription>
          </DialogHeader>

          <form
            onSubmit={handleSaveEvent}
            noValidate
            className="flex flex-col gap-4"
          >
            {formError ? (
              <Alert variant="destructive" role="alert">
                <AlertDescription>{formError}</AlertDescription>
              </Alert>
            ) : null}

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="admin-event-code">Event Code</Label>
                <Input
                  id="admin-event-code"
                  value={formState.eventCode}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, eventCode: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="admin-event-category">Category</Label>
                <Select
                  value={formState.category}
                  onValueChange={(value) => {
                    if (value) {
                      setFormState((s) => ({
                        ...s,
                        category: value as EventCategory,
                      }));
                    }
                  }}
                >
                  <SelectTrigger id="admin-event-category" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {EVENT_CATEGORIES.map((cat) => (
                      <SelectItem key={cat} value={cat}>
                        {cat}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-2">
              <Label htmlFor="admin-event-name">Name</Label>
              <Input
                id="admin-event-name"
                value={formState.name}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, name: e.target.value }))
                }
                required
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="admin-event-venue">Venue</Label>
              <Input
                id="admin-event-venue"
                value={formState.venue}
                onChange={(e) =>
                  setFormState((s) => ({ ...s, venue: e.target.value }))
                }
                required
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="admin-event-datetime">Date &amp; Time</Label>
                <Input
                  id="admin-event-datetime"
                  type="datetime-local"
                  value={formState.dateTime}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, dateTime: e.target.value }))
                  }
                  required
                />
              </div>

              <div className="space-y-2">
                <Label htmlFor="admin-event-price">Price (₹)</Label>
                <Input
                  id="admin-event-price"
                  type="text"
                  inputMode="decimal"
                  placeholder="0.00"
                  value={formState.priceRupees}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, priceRupees: e.target.value }))
                  }
                  required
                />
              </div>
            </div>

            {!editingEvent ? (
              <div className="space-y-2">
                <Label htmlFor="admin-event-seats">Total Seats</Label>
                <Input
                  id="admin-event-seats"
                  type="number"
                  min={0}
                  max={MAX_TOTAL_SEATS}
                  step={1}
                  value={formState.totalSeats}
                  onChange={(e) =>
                    setFormState((s) => ({ ...s, totalSeats: e.target.value }))
                  }
                  required
                />
              </div>
            ) : null}

            <DialogFooter>
              <Button type="submit" disabled={isSaving}>
                {editingEvent
                  ? isSaving
                    ? 'Saving...'
                    : 'Save Changes'
                  : isSaving
                    ? 'Saving...'
                    : 'Save Event'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={deletingEvent !== null}
        onOpenChange={(open) => {
          if (!open) setDeletingEvent(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete or cancel event?</AlertDialogTitle>
            <AlertDialogDescription>
              {deletingEvent
                ? `This will delete "${deletingEvent.name}" (or mark it cancelled if bookings already exist).`
                : ''}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isDeleting}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={isDeleting}
              onClick={handleConfirmDelete}
            >
              {isDeleting ? 'Deleting...' : 'Confirm Delete'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
