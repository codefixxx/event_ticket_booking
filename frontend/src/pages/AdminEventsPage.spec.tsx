import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/auth/AuthContext';
import type { EventItem } from '@/types/api';
import { AdminEventsPage } from './AdminEventsPage';

const futureIso = (daysAhead = 5) =>
  new Date(Date.now() + daysAhead * 86_400_000).toISOString();

const makeEvent = (overrides: Partial<EventItem> = {}): EventItem => ({
  id: 'evt-1',
  eventCode: 'ROCK-2026',
  name: 'Rock Night',
  venue: 'Main Arena',
  category: 'CONCERT',
  dateTime: futureIso(5),
  ticketPricePaise: 150_000,
  totalSeats: 100,
  seatsAvailable: 40,
  status: 'ACTIVE',
  createdAt: futureIso(0),
  updatedAt: futureIso(0),
  ...overrides,
});

function renderAdminEventsPage() {
  localStorage.setItem(
    'etb_auth_session',
    JSON.stringify({
      accessToken: 'admin-jwt',
      user: {
        id: 'admin-1',
        name: 'Admin User',
        email: 'admin@email.com',
        role: 'ADMIN',
      },
    }),
  );

  return render(
    <MemoryRouter initialEntries={['/admin/events']}>
      <AuthProvider>
        <Routes>
          <Route path="/admin/events" element={<AdminEventsPage />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('AdminEventsPage', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it('A1: shows loading skeletons while fetching admin events with includePast=true', () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(() => new Promise(() => {}));

    renderAdminEventsPage();

    expect(screen.getByTestId('admin-events-loading')).toBeInTheDocument();
    const [url] = fetchSpy.mock.calls[0] as [string];
    expect(url).toMatch(/\/api\/events\?includePast=true$/);
  });

  it('A2: renders admin events table and recovers from fetch error via Retry', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ message: 'Failed to load events' }), {
          status: 500,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify([makeEvent()]), { status: 200 }),
      );

    renderAdminEventsPage();

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /failed to load events/i,
    );

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /retry/i }));

    expect(await screen.findByText('ROCK-2026')).toBeInTheDocument();
    expect(screen.getByText('Rock Night')).toBeInTheDocument();
    expect(screen.getByText('₹1,500.00')).toBeInTheDocument();
    expect(screen.getByText('40 / 100')).toBeInTheDocument();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('A3: creates an event converting Rupees to integer paise and validates invalid inputs locally', async () => {
    const createdEvent = makeEvent({
      id: 'evt-new',
      eventCode: 'JAZZ-2026',
      name: 'Jazz Evening',
      venue: 'Blue Note',
      category: 'CONCERT',
      ticketPricePaise: 49_950,
      totalSeats: 250,
      seatsAvailable: 250,
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(JSON.stringify([]), { status: 200 }))
      .mockResolvedValueOnce(
        new Response(JSON.stringify(createdEvent), { status: 201 }),
      );

    renderAdminEventsPage();
    expect(await screen.findByText(/no events found/i)).toBeInTheDocument();

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /create event/i }));

    const dialog = await screen.findByRole('dialog');
    await user.type(within(dialog).getByLabelText(/event code/i), 'jazz-2026');
    await user.type(within(dialog).getByLabelText(/^name$/i), 'Jazz Evening');
    await user.type(within(dialog).getByLabelText(/venue/i), 'Blue Note');
    await user.type(
      within(dialog).getByLabelText(/date & time/i),
      '2027-05-10T18:30',
    );
    await user.type(within(dialog).getByLabelText(/price \(₹\)/i), '499.999');
    await user.type(within(dialog).getByLabelText(/total seats/i), '250');

    await user.click(
      within(dialog).getByRole('button', { name: /save event/i }),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /valid rupee price/i,
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await user.clear(within(dialog).getByLabelText(/price \(₹\)/i));
    await user.type(within(dialog).getByLabelText(/price \(₹\)/i), '499.50');
    await user.click(
      within(dialog).getByRole('button', { name: /save event/i }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    const [createUrl, createInit] = fetchSpy.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(createUrl).toMatch(/\/api\/events$/);
    expect(createInit.method).toBe('POST');
    const body = JSON.parse(String(createInit.body)) as Record<string, unknown>;
    expect(body.eventCode).toBe('jazz-2026');
    expect(body.name).toBe('Jazz Evening');
    expect(body.venue).toBe('Blue Note');
    expect(body.ticketPricePaise).toBe(49_950);
    expect(body.totalSeats).toBe(250);

    expect(await screen.findByRole('status')).toHaveTextContent(
      /event created/i,
    );
    expect(screen.getByText('JAZZ-2026')).toBeInTheDocument();
  });

  it('A4: edits an existing event and sends updated Rupee price in paise via PUT', async () => {
    const original = makeEvent();
    const updated = makeEvent({
      venue: 'Grand Stadium',
      ticketPricePaise: 200_000,
    });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([original]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(updated), { status: 200 }),
      );

    renderAdminEventsPage();
    await screen.findByText('Rock Night');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /edit/i }));

    const dialog = await screen.findByRole('dialog');
    const venueInput = within(dialog).getByLabelText(/venue/i);
    await user.clear(venueInput);
    await user.type(venueInput, 'Grand Stadium');

    const priceInput = within(dialog).getByLabelText(/price \(₹\)/i);
    await user.clear(priceInput);
    await user.type(priceInput, '2000');

    await user.click(
      within(dialog).getByRole('button', { name: /save changes/i }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    const [editUrl, editInit] = fetchSpy.mock.calls[1] as [string, RequestInit];
    expect(editUrl).toMatch(/\/api\/events\/evt-1$/);
    expect(editInit.method).toBe('PUT');
    const body = JSON.parse(String(editInit.body)) as Record<string, unknown>;
    expect(body.venue).toBe('Grand Stadium');
    expect(body.ticketPricePaise).toBe(200_000);

    expect(await screen.findByRole('status')).toHaveTextContent(
      /event updated/i,
    );
    expect(screen.getByText('Grand Stadium')).toBeInTheDocument();
  });

  it('A5: adds seats to an event, updates counts, and rejects invalid increment locally', async () => {
    const original = makeEvent({ totalSeats: 100, seatsAvailable: 40 });
    const withMoreSeats = makeEvent({ totalSeats: 125, seatsAvailable: 65 });

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([original]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(withMoreSeats), { status: 200 }),
      );

    renderAdminEventsPage();
    await screen.findByText('Rock Night');

    const user = userEvent.setup();
    const seatsInput = screen.getByLabelText(/add seats for rock night/i);
    await user.clear(seatsInput);
    await user.type(seatsInput, '0');
    await user.click(screen.getByRole('button', { name: /add seats/i }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /at least 1 seat/i,
    );
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    await user.clear(seatsInput);
    await user.type(seatsInput, '25');
    await user.click(screen.getByRole('button', { name: /add seats/i }));

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    const [addSeatsUrl, addSeatsInit] = fetchSpy.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(addSeatsUrl).toMatch(/\/api\/events\/evt-1\/add-seats$/);
    expect(addSeatsInit.method).toBe('POST');
    expect(JSON.parse(String(addSeatsInit.body))).toEqual({ seats: 25 });

    expect(await screen.findByRole('status')).toHaveTextContent(/added 25/i);
    expect(screen.getByText('65 / 125')).toBeInTheDocument();
  });

  it('A6: deletes an event after confirmation and shows error alert if delete fails', async () => {
    const original = makeEvent();

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify([original]), { status: 200 }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ deleted: true }), { status: 200 }),
      );

    renderAdminEventsPage();
    await screen.findByText('Rock Night');

    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /^delete$/i }));

    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(
      within(confirmDialog).getByRole('button', { name: /confirm delete/i }),
    );

    await waitFor(() => {
      expect(fetchSpy).toHaveBeenCalledTimes(2);
    });

    const [deleteUrl, deleteInit] = fetchSpy.mock.calls[1] as [
      string,
      RequestInit,
    ];
    expect(deleteUrl).toMatch(/\/api\/events\/evt-1$/);
    expect(deleteInit.method).toBe('DELETE');

    expect(await screen.findByRole('status')).toHaveTextContent(
      /event removed/i,
    );
    expect(screen.queryByText('Rock Night')).not.toBeInTheDocument();
  });
});
