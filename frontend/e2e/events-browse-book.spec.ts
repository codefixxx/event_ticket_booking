import { expect, test } from '@playwright/test';
import {
  API_URL,
  futureDate,
  getAccessTokenFromStorage,
  loginViaModal,
  pastDate,
} from './helpers/auth';
import {
  closeDbPool,
  queryRows,
  resetTestDatabase,
  seedEvent,
  seedUser,
} from './helpers/db';

test.describe('Browse, Search & Ticket Booking Flows', () => {
  test.beforeEach(async () => {
    await resetTestDatabase();
  });

  test.afterAll(async () => {
    await closeDbPool();
  });

  test('E2E-2: Browse and search events by name, category, and Rupee price range', async ({
    page,
  }) => {
    const user = await seedUser();
    await seedEvent({
      eventCode: 'ROCK-1',
      name: 'Rock Night Live',
      venue: 'Main Arena',
      category: 'CONCERT',
      dateTime: futureDate(5),
      ticketPricePaise: 30_000, // ₹300
      totalSeats: 100,
    });
    await seedEvent({
      eventCode: 'TECH-1',
      name: 'Tech Summit',
      venue: 'Convention Center',
      category: 'CONFERENCE',
      dateTime: futureDate(6),
      ticketPricePaise: 150_000, // ₹1500
      totalSeats: 200,
    });

    await loginViaModal(page, { email: user.email, password: user.password });

    await expect(page.getByText('Rock Night Live')).toBeVisible();
    await expect(page.getByText('Tech Summit')).toBeVisible();

    await page.getByLabel('Event Name').fill('Rock');
    await page.getByLabel('Min Price (₹)').fill('100');
    await page.getByLabel('Max Price (₹)').fill('500');
    await page.getByRole('button', { name: 'Search' }).click();

    await expect(page.getByText('Rock Night Live')).toBeVisible();
    await expect(page.getByText('Tech Summit')).toHaveCount(0);

    await page.getByRole('button', { name: 'Reset' }).click();
    await expect(page.getByText('Rock Night Live')).toBeVisible();
    await expect(page.getByText('Tech Summit')).toBeVisible();
  });

  test('E2E-4: User books tickets and seat count persists across reload', async ({
    page,
  }) => {
    const user = await seedUser();
    await seedEvent({
      eventCode: 'BOOK-1',
      name: 'Indie Show',
      venue: 'Club Stage',
      category: 'CONCERT',
      dateTime: futureDate(5),
      ticketPricePaise: 50_000, // ₹500
      totalSeats: 50,
    });

    await loginViaModal(page, { email: user.email, password: user.password });

    const qtyInput = page.getByLabel('Tickets');
    await qtyInput.fill('2');
    await page.getByRole('button', { name: 'Book Tickets' }).click();

    await expect(page.getByRole('status')).toContainText('₹1,000.00');
    await expect(page.getByText('48 / 50 seats left')).toBeVisible();

    await page.reload();
    await expect(page.getByText('48 / 50 seats left')).toBeVisible();
  });

  test('E2E-9: Sold-out and past events cannot be booked', async ({
    page,
    request,
  }) => {
    const user = await seedUser();
    await seedEvent({
      eventCode: 'SOLD-1',
      name: 'Sold Out Concert',
      venue: 'Arena',
      category: 'CONCERT',
      dateTime: futureDate(4),
      ticketPricePaise: 20_000,
      totalSeats: 10,
      seatsAvailable: 0,
    });
    const pastEvt = await seedEvent({
      eventCode: 'PAST-1',
      name: 'Past Show',
      venue: 'Old Hall',
      category: 'THEATRE',
      dateTime: pastDate(2),
      ticketPricePaise: 20_000,
      totalSeats: 10,
      seatsAvailable: 10,
    });

    await loginViaModal(page, { email: user.email, password: user.password });

    await expect(page.getByText('Sold Out Concert')).toBeVisible();
    await expect(page.getByText('Past Show')).toHaveCount(0);
    await expect(page.getByText('Sold Out', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Book Tickets' }),
    ).toBeDisabled();

    const token = await getAccessTokenFromStorage(page);
    const pastBookResp = await request.post(
      `${API_URL}/api/events/${pastEvt.id}/book`,
      {
        headers: { Authorization: `Bearer ${token}` },
        data: { tickets: 1 },
      },
    );
    expect(pastBookResp.status()).toBe(409);
  });

  test('E2E-12: Insufficient seats returns 409 and leaves seats unchanged', async ({
    page,
    request,
  }) => {
    const user = await seedUser();
    const evt = await seedEvent({
      eventCode: 'LOW-SEATS',
      name: 'Intimate Gig',
      venue: 'Basement',
      category: 'CONCERT',
      dateTime: futureDate(3),
      ticketPricePaise: 40_000,
      totalSeats: 10,
      seatsAvailable: 3,
    });

    await loginViaModal(page, { email: user.email, password: user.password });
    const token = await getAccessTokenFromStorage(page);

    // Direct API check for 409 when requesting 4 seats with 3 remaining
    const resp = await request.post(`${API_URL}/api/events/${evt.id}/book`, {
      headers: { Authorization: `Bearer ${token}` },
      data: { tickets: 4 },
    });
    expect(resp.status()).toBe(409);

    const rows = await queryRows<{ seatsAvailable: number }>(
      'SELECT "seatsAvailable" FROM "Event" WHERE "id" = $1::uuid',
      [evt.id],
    );
    expect(rows[0].seatsAvailable).toBe(3);

    const bookings = await queryRows<{ id: string }>(
      'SELECT "id" FROM "Booking" WHERE "eventId" = $1::uuid',
      [evt.id],
    );
    expect(bookings).toHaveLength(0);
  });

  test('E2E-13: Concurrent booking by two users allows only one winner without overselling', async ({
    browser,
  }) => {
    const userA = await seedUser({ email: 'conca@test.local' });
    const userB = await seedUser({ email: 'concb@test.local' });
    const evt = await seedEvent({
      eventCode: 'CONC-1',
      name: 'Hot Finale',
      venue: 'Stadium',
      category: 'SPORTS',
      dateTime: futureDate(5),
      ticketPricePaise: 60_000,
      totalSeats: 5,
      seatsAvailable: 5,
    });

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await loginViaModal(pageA, { email: userA.email, password: userA.password });
      await loginViaModal(pageB, { email: userB.email, password: userB.password });

      await pageA.getByLabel('Tickets').fill('3');
      await pageB.getByLabel('Tickets').fill('3');

      const [respA, respB] = await Promise.all([
        Promise.all([
          pageA.waitForResponse(
            (r) =>
              r.url().includes(`/api/events/${evt.id}/book`) &&
              r.request().method() === 'POST',
          ),
          pageA.getByRole('button', { name: 'Book Tickets' }).click(),
        ]).then(([r]) => r.status()),
        Promise.all([
          pageB.waitForResponse(
            (r) =>
              r.url().includes(`/api/events/${evt.id}/book`) &&
              r.request().method() === 'POST',
          ),
          pageB.getByRole('button', { name: 'Book Tickets' }).click(),
        ]).then(([r]) => r.status()),
      ]);

      expect([respA, respB].sort()).toEqual([201, 409]);

      const rows = await queryRows<{ seatsAvailable: number }>(
        'SELECT "seatsAvailable" FROM "Event" WHERE "id" = $1::uuid',
        [evt.id],
      );
      expect(rows[0].seatsAvailable).toBe(2);
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('E2E-14: Ticket quantity boundaries reject 0, -1, decimal, 201, and > seatsAvailable', async ({
    page,
  }) => {
    const user = await seedUser();
    await seedEvent({
      eventCode: 'QTY-1',
      name: 'Boundary Show',
      venue: 'Hall',
      category: 'THEATRE',
      dateTime: futureDate(4),
      ticketPricePaise: 10_000,
      totalSeats: 10,
      seatsAvailable: 4,
    });

    await loginViaModal(page, { email: user.email, password: user.password });

    let bookCalls = 0;
    page.on('request', (req) => {
      if (req.url().includes('/book') && req.method() === 'POST') {
        bookCalls += 1;
      }
    });

    const qtyInput = page.getByLabel('Tickets');
    const bookBtn = page.getByRole('button', { name: 'Book Tickets' });

    for (const invalid of ['0', '-1', '1.5', '201', '5']) {
      await qtyInput.fill(invalid);
      await bookBtn.click();
      await expect(page.getByRole('alert')).toBeVisible();
    }

    expect(bookCalls).toBe(0);
  });

  test('E2E-16: Free event booking displays Free and ₹0 total', async ({
    page,
  }) => {
    const user = await seedUser();
    await seedEvent({
      eventCode: 'FREE-1',
      name: 'Community Meetup',
      venue: 'Library',
      category: 'CONFERENCE',
      dateTime: futureDate(3),
      ticketPricePaise: 0,
      totalSeats: 30,
    });

    await loginViaModal(page, { email: user.email, password: user.password });

    await expect(page.getByText('Free', { exact: true })).toBeVisible();
    await page.getByLabel('Tickets').fill('2');
    await page.getByRole('button', { name: 'Book Tickets' }).click();

    await expect(page.getByRole('status')).toContainText('for Free.');
  });

  test('E2E-21: Rapid clicks on Book Tickets submit only one request while pending', async ({
    page,
  }) => {
    const user = await seedUser();
    const evt = await seedEvent({
      eventCode: 'DUP-SUBMIT',
      name: 'Single Submit Show',
      venue: 'Hall A',
      category: 'CONCERT',
      dateTime: futureDate(5),
      ticketPricePaise: 25_000,
      totalSeats: 20,
    });

    await loginViaModal(page, { email: user.email, password: user.password });

    let postCount = 0;
    await page.route(`**/api/events/${evt.id}/book`, async (route) => {
      postCount += 1;
      await new Promise((r) => setTimeout(r, 300));
      await route.continue();
    });

    const bookBtn = page.getByRole('button', { name: 'Book Tickets' });
    await bookBtn.click();
    const pendingBtn = page.getByRole('button', { name: 'Booking...' });
    await expect(pendingBtn).toBeDisabled();
    // Attempt a forced click while disabled
    await pendingBtn.click({ force: true });

    await expect(page.getByRole('status')).toBeVisible();
    expect(postCount).toBe(1);
  });
});
