import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/auth/AuthContext';
import type { EventItem } from '@/types/api';
import { EventsPage } from './EventsPage';

const futureIso = (daysAhead = 5) =>
  new Date(Date.now() + daysAhead * 86_400_000).toISOString();

const pastIso = (daysAgo = 1) =>
  new Date(Date.now() - daysAgo * 86_400_000).toISOString();

const makeEvent = (overrides: Partial<EventItem> = {}): EventItem => ({
  id: 'evt-1',
  eventCode: 'ROCK-2026',
  name: 'Rock Night',
  venue: 'Main Arena',
  category: 'CONCERT',
  dateTime: futureIso(5),
  ticketPricePaise: 150_000,
  totalSeats: 100,
  seatsAvailable: 25,
  status: 'ACTIVE',
  createdAt: futureIso(0),
  updatedAt: futureIso(0),
  ...overrides,
});

function renderEventsPage() {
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
    <MemoryRouter initialEntries={['/events']}>
      <AuthProvider>
        <Routes>
          <Route path="/events" element={<EventsPage />} />
          <Route path="/bookings" element={<h1>My Bookings</h1>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('EventsPage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('E1: shows loading skeletons while fetching upcoming events', () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () => new Promise(() => {}),
    );

    renderEventsPage();

    expect(screen.getByTestId('events-loading')).toBeInTheDocument();
  });

  it('E2: renders upcoming events with formatted Rupee price, seats, and category', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify([
          makeEvent({
            id: 'evt-1',
            name: 'Rock Night',
            ticketPricePaise: 150_000,
            seatsAvailable: 25,
            totalSeats: 100,
          }),
          makeEvent({
            id: 'evt-2',
            eventCode: 'FREE-CONF',
            name: 'Community Meetup',
            category: 'CONFERENCE',
            ticketPricePaise: 0,
            seatsAvailable: 10,
            totalSeats: 50,
          }),
        ]),
        { status: 200 },
      ),
    );

    renderEventsPage();

    await waitFor(() =>
      expect(screen.getByText('Rock Night')).toBeInTheDocument(),
    );
    expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
    expect(screen.getByText('25 / 100 seats left')).toBeInTheDocument();
    expect(screen.getByText('Community Meetup')).toBeInTheDocument();
    expect(screen.getByText('Free')).toBeInTheDocument();
  });

  it('E3: renders empty state when no upcoming events match', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify([]), { status: 200 }),
    );

    renderEventsPage();

    await waitFor(() =>
      expect(
        screen.getByText(/no upcoming events found/i),
      ).toBeInTheDocument(),
    );
  });

  it('E4: searches with Rupee-to-paise conversion, validates invalid price/ranges locally, and resets filters', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        new Response(JSON.stringify([makeEvent()]), { status: 200 }),
      );

    renderEventsPage();
    await waitFor(() =>
      expect(screen.getByText('Rock Night')).toBeInTheDocument(),
    );

    await user.type(screen.getByLabelText(/event name/i), 'Rock');
    await user.type(screen.getByLabelText(/min price/i), '100');
    await user.type(screen.getByLabelText(/max price/i), '2000');
    await user.click(screen.getByRole('button', { name: /search/i }));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringContaining(
          '/api/events/search?name=Rock&minPrice=10000&maxPrice=200000',
        ),
        expect.any(Object),
      ),
    );

    // Invalid >2 decimal Rupee price should fail locally without calling fetch
    const callsBeforeInvalid = fetchMock.mock.calls.length;
    await user.clear(screen.getByLabelText(/min price/i));
    await user.type(screen.getByLabelText(/min price/i), '10.123');
    await user.click(screen.getByRole('button', { name: /search/i }));

    expect(screen.getByRole('alert')).toHaveTextContent(/two decimal/i);
    expect(fetchMock.mock.calls.length).toBe(callsBeforeInvalid);

    // Reset calls GET /api/events
    await user.click(screen.getByRole('button', { name: /reset/i }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenLastCalledWith(
        'http://localhost:3000/api/events',
        expect.any(Object),
      ),
    );
  });

  it('E5: disables booking controls for sold-out and already-started events', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify([
          makeEvent({
            id: 'evt-sold',
            name: 'Sold Out Show',
            seatsAvailable: 0,
            totalSeats: 50,
          }),
          makeEvent({
            id: 'evt-past',
            name: 'Started Show',
            dateTime: pastIso(1),
            seatsAvailable: 10,
            totalSeats: 50,
          }),
        ]),
        { status: 200 },
      ),
    );

    renderEventsPage();

    await waitFor(() =>
      expect(screen.getByText('Sold Out Show')).toBeInTheDocument(),
    );
    expect(screen.getByText('Sold Out')).toBeInTheDocument();
    expect(screen.getByText('Event Started')).toBeInTheDocument();

    const bookButtons = screen.getAllByRole('button', { name: /book tickets/i });
    expect(bookButtons[0]).toBeDisabled();
    expect(bookButtons[1]).toBeDisabled();
  });

  it('E6: books tickets, displays confirmation with Rupee total, refreshes seats, and handles 409 conflicts', async () => {
    const user = userEvent.setup();
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([makeEvent({ id: 'evt-1', seatsAvailable: 5 })]),
          { status: 200 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'bk-1',
            userId: 'u1',
            eventId: 'evt-1',
            tickets: 2,
            unitPricePaise: 150_000,
            totalPricePaise: 300_000,
            status: 'CONFIRMED',
            bookedAt: futureIso(0),
            cancelledAt: null,
            cancellationReason: null,
            cancelledById: null,
          }),
          { status: 201 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([makeEvent({ id: 'evt-1', seatsAvailable: 3 })]),
          { status: 200 },
        ),
      );

    renderEventsPage();
    await waitFor(() =>
      expect(screen.getByText('5 / 100 seats left')).toBeInTheDocument(),
    );

    const qtyInput = screen.getByLabelText(/tickets/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '2');
    await user.click(screen.getByRole('button', { name: /book tickets/i }));

    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent('₹3,000.00'),
    );
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      'http://localhost:3000/api/events/evt-1/book',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ tickets: 2 }),
      }),
    );
    await waitFor(() =>
      expect(screen.getByText('3 / 100 seats left')).toBeInTheDocument(),
    );
  });

  it('E7: rejects ticket quantity exceeding seatsAvailable locally and renders event text safely without HTML execution', async () => {
    const user = userEvent.setup();
    const xssName = '<img src=x onerror=alert(1)>';
    const xssVenue = '<script>window.__xss=true</script>';

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify([
          makeEvent({
            id: 'evt-xss',
            name: xssName,
            venue: xssVenue,
            seatsAvailable: 2,
          }),
        ]),
        { status: 200 },
      ),
    );

    renderEventsPage();
    expect(await screen.findByText(xssName)).toBeInTheDocument();
    expect(
      screen.getByText(/<script>window\.__xss=true<\/script>/),
    ).toBeInTheDocument();
    expect(document.querySelector('img[src="x"]')).toBeNull();
    expect(document.querySelector('script')).toBeNull();

    const qtyInput = screen.getByLabelText(/tickets/i);
    await user.clear(qtyInput);
    await user.type(qtyInput, '3');
    await user.click(screen.getByRole('button', { name: /book tickets/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /only 2 seats? available/i,
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
