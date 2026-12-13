import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/auth/AuthContext';
import type { BookingItem, BookingWithEvent } from '@/types/api';
import { BookingsPage } from './BookingsPage';

const futureIso = (daysAhead = 5) =>
  new Date(Date.now() + daysAhead * 86_400_000).toISOString();

const pastIso = (daysAgo = 2) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString();

const makeBooking = (
  overrides: Partial<BookingWithEvent> = {},
): BookingWithEvent => ({
  id: 'bkg-1',
  userId: 'u1',
  eventId: 'evt-1',
  tickets: 2,
  unitPricePaise: 150_000,
  totalPricePaise: 300_000,
  status: 'CONFIRMED',
  bookedAt: pastIso(1),
  cancelledAt: null,
  cancellationReason: null,
  cancelledById: null,
  event: {
    id: 'evt-1',
    eventCode: 'ROCK-2026',
    name: 'Rock Night',
    venue: 'Main Arena',
    category: 'CONCERT',
    dateTime: futureIso(5),
    status: 'ACTIVE',
  },
  ...overrides,
});

function renderBookingsPage() {
  localStorage.setItem(
    'etb_auth_session',
    JSON.stringify({
      accessToken: 'user-jwt',
      user: {
        id: 'u1',
        name: 'Alice',
        email: 'alice@example.com',
        role: 'USER',
      },
    }),
  );

  return render(
    <MemoryRouter initialEntries={['/bookings']}>
      <AuthProvider>
        <Routes>
          <Route path="/bookings" element={<BookingsPage />} />
          <Route path="/events" element={<h1>Upcoming Events</h1>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('BookingsPage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('B1: shows loading skeletons while fetching bookings', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise(() => {}),
    );

    renderBookingsPage();

    expect(screen.getByTestId('bookings-loading')).toBeInTheDocument();
  });

  it('B2: renders bookings with event summary, ticket count, Rupee prices, and status', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify([
          makeBooking({
            id: 'bkg-1',
            tickets: 2,
            unitPricePaise: 150_000,
            totalPricePaise: 300_000,
            status: 'CONFIRMED',
          }),
          makeBooking({
            id: 'bkg-2',
            tickets: 1,
            unitPricePaise: 0,
            totalPricePaise: 0,
            status: 'CANCELLED',
            cancelledAt: pastIso(0),
            cancellationReason: 'USER_REQUEST',
            cancelledById: 'u1',
            event: {
              id: 'evt-2',
              eventCode: 'FREE-CONF',
              name: 'Community Meetup',
              venue: 'Town Hall',
              category: 'CONFERENCE',
              dateTime: futureIso(10),
              status: 'ACTIVE',
            },
          }),
        ]),
        { status: 200 },
      ),
    );

    renderBookingsPage();

    expect(await screen.findByText('Rock Night')).toBeInTheDocument();
    expect(screen.getByText(/Main Arena/)).toBeInTheDocument();
    expect(screen.getByText(/2 tickets/i)).toBeInTheDocument();
    expect(screen.getByText(/₹3,000\.00/)).toBeInTheDocument();
    expect(screen.getByText('CONFIRMED')).toBeInTheDocument();

    expect(screen.getByText('Community Meetup')).toBeInTheDocument();
    expect(screen.getByText('CANCELLED')).toBeInTheDocument();
    expect(screen.getByText(/USER_REQUEST/i)).toBeInTheDocument();
  });

  it('B3: shows empty state with link to browse events when no bookings exist', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([]), { status: 200 }),
    );

    renderBookingsPage();

    expect(
      await screen.findByText(/you have no bookings yet/i),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /browse events/i }),
    ).toHaveAttribute('href', '/events');
  });

  it('B4: shows error alert with Retry button on fetch failure and recovers on retry', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Server error' }), {
          status: 500,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([makeBooking()]), { status: 200 }),
      );

    renderBookingsPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(/server error/i);

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByText('Rock Night')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('B5: disables cancel for already-cancelled bookings, cancelled events, and past events', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify([
          makeBooking({
            id: 'bkg-active',
            status: 'CONFIRMED',
            event: {
              id: 'evt-1',
              eventCode: 'UPCOMING-1',
              name: 'Upcoming Show',
              venue: 'Hall A',
              category: 'CONCERT',
              dateTime: futureIso(5),
              status: 'ACTIVE',
            },
          }),
          makeBooking({
            id: 'bkg-cancelled',
            status: 'CANCELLED',
            cancellationReason: 'USER_REQUEST',
            event: {
              id: 'evt-2',
              eventCode: 'UPCOMING-2',
              name: 'Already Cancelled Booking',
              venue: 'Hall B',
              category: 'THEATRE',
              dateTime: futureIso(6),
              status: 'ACTIVE',
            },
          }),
          makeBooking({
            id: 'bkg-past',
            status: 'CONFIRMED',
            event: {
              id: 'evt-3',
              eventCode: 'PAST-1',
              name: 'Past Event Booking',
              venue: 'Hall C',
              category: 'SPORTS',
              dateTime: pastIso(1),
              status: 'ACTIVE',
            },
          }),
          makeBooking({
            id: 'bkg-evt-cancelled',
            status: 'CONFIRMED',
            event: {
              id: 'evt-4',
              eventCode: 'CANC-1',
              name: 'Cancelled Event Booking',
              venue: 'Hall D',
              category: 'OTHER',
              dateTime: futureIso(7),
              status: 'CANCELLED',
            },
          }),
        ]),
        { status: 200 },
      ),
    );

    renderBookingsPage();

    await screen.findByText('Upcoming Show');

    const cancelButtons = screen.getAllByRole('button', {
      name: /cancel booking/i,
    });
    expect(cancelButtons).toHaveLength(4);
    expect(cancelButtons[0]).toBeEnabled();
    expect(cancelButtons[1]).toBeDisabled();
    expect(cancelButtons[2]).toBeDisabled();
    expect(cancelButtons[3]).toBeDisabled();
  });

  it('B6: cancels an eligible booking, updates UI status, and shows error alert on failure', async () => {
    const updatedBooking: BookingItem = {
      id: 'bkg-1',
      userId: 'u1',
      eventId: 'evt-1',
      tickets: 2,
      unitPricePaise: 150_000,
      totalPricePaise: 300_000,
      status: 'CANCELLED',
      bookedAt: pastIso(1),
      cancelledAt: new Date().toISOString(),
      cancellationReason: 'USER_REQUEST',
      cancelledById: 'u1',
    };

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([makeBooking()]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(updatedBooking), { status: 200 }),
      );

    renderBookingsPage();
    await screen.findByText('Rock Night');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /cancel booking/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    const [cancelUrl, cancelInit] = fetchSpy.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(cancelUrl).toMatch(/\/api\/bookings\/bkg-1\/cancel$/);
    expect(cancelInit.method).toBe('POST');

    expect(await screen.findByRole('status')).toHaveTextContent(
      /booking cancelled/i,
    );
    expect(screen.getByText('CANCELLED')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /cancel booking/i }),
    ).toBeDisabled();
  });

  it('B7: shows error alert if cancellation request fails', async () => {
    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([makeBooking()]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ message: 'Event has already started' }),
          { status: 409 },
        ),
      );

    renderBookingsPage();
    await screen.findByText('Rock Night');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /cancel booking/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /event has already started/i,
    );
    expect(screen.getByText('CONFIRMED')).toBeInTheDocument();
  });
});
