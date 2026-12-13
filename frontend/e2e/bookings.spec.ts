import { expect, test } from '@playwright/test';
import {
  API_URL,
  futureDate,
  getAccessTokenFromStorage,
  loginViaModal,
} from './helpers/auth';
import {
  closeDbPool,
  queryRows,
  resetTestDatabase,
  seedAdminUser,
  seedEvent,
  seedUser,
} from './helpers/db';

test.describe('My Bookings, Cancellation & Price Snapshot Flows', () => {
  test.beforeEach(async () => {
    await resetTestDatabase();
  });

  test.afterAll(async () => {
    await closeDbPool();
  });

  test('E2E-5 & E2E-6: User views own booking and cancels before event starts, restoring seats', async ({
    browser,
  }) => {
    const userA = await seedUser({ email: 'ownera@test.local' });
    const userB = await seedUser({ email: 'otherb@test.local' });
    await seedEvent({
      eventCode: 'OWN-1',
      name: 'Acoustic Evening',
      venue: 'Auditorium',
      category: 'CONCERT',
      dateTime: futureDate(6),
      ticketPricePaise: 40_000,
      totalSeats: 20,
    });

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await loginViaModal(pageA, { email: userA.email, password: userA.password });
      await pageA.getByLabel('Tickets').fill('3');
      await pageA.getByRole('button', { name: 'Book Tickets' }).click();
      await expect(pageA.getByRole('status')).toBeVisible();

      // User A views own booking
      await pageA
        .getByRole('link', { name: 'My Bookings', exact: true })
        .click();
      await expect(pageA.getByText('Acoustic Evening')).toBeVisible();
      await expect(pageA.getByText('3 tickets')).toBeVisible();
      await expect(pageA.getByText('₹1,200.00')).toBeVisible();
      await expect(
        pageA.getByText('CONFIRMED', { exact: true }),
      ).toBeVisible();

      // User B does not see User A's booking
      await loginViaModal(pageB, { email: userB.email, password: userB.password });
      await pageB.getByRole('link', { name: 'My Bookings' }).click();
      await expect(pageB.getByText(/you have no bookings yet/i)).toBeVisible();

      // User A cancels booking
      await pageA.getByRole('button', { name: 'Cancel Booking' }).click();
      await expect(pageA.getByRole('status')).toContainText(/booking cancelled/i);
      await expect(
        pageA.getByText('CANCELLED', { exact: true }),
      ).toBeVisible();
      await expect(pageA.getByText(/USER_REQUEST/)).toBeVisible();
      await expect(
        pageA.getByRole('button', { name: 'Cancel Booking' }),
      ).toBeDisabled();

      // Seats restored on Events page
      await pageA.getByRole('link', { name: 'Events', exact: true }).click();
      await expect(pageA.getByText('20 / 20 seats left')).toBeVisible();
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('E2E-7: Another user cannot cancel someone else’s booking', async ({
    browser,
  }) => {
    const userA = await seedUser({ email: 'a7@test.local' });
    const userB = await seedUser({ email: 'b7@test.local' });
    await seedEvent({
      eventCode: 'ISO-7',
      name: 'Protected Booking Show',
      venue: 'Hall',
      category: 'THEATRE',
      dateTime: futureDate(5),
      ticketPricePaise: 30_000,
      totalSeats: 15,
    });

    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const pageA = await ctxA.newPage();
    const pageB = await ctxB.newPage();

    try {
      await loginViaModal(pageA, { email: userA.email, password: userA.password });
      const [bookResp] = await Promise.all([
        pageA.waitForResponse(
          (r) => r.url().includes('/book') && r.request().method() === 'POST',
        ),
        pageA.getByRole('button', { name: 'Book Tickets' }).click(),
      ]);
      const createdBooking = (await bookResp.json()) as { id: string };

      await loginViaModal(pageB, { email: userB.email, password: userB.password });
      const tokenB = await getAccessTokenFromStorage(pageB);

      const cancelResp = await pageB.request.post(
        `${API_URL}/api/bookings/${createdBooking.id}/cancel`,
        { headers: { Authorization: `Bearer ${tokenB}` } },
      );
      expect(cancelResp.status()).toBe(403);

      const rows = await queryRows<{ status: string }>(
        'SELECT "status" FROM "Booking" WHERE "id" = $1::uuid',
        [createdBooking.id],
      );
      expect(rows[0].status).toBe('CONFIRMED');
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });

  test('E2E-15: Existing bookings preserve price snapshot after admin price update', async ({
    browser,
  }) => {
    const admin = await seedAdminUser();
    const user = await seedUser({ email: 'snap@test.local' });

    const ctxAdmin = await browser.newContext();
    const ctxUser = await browser.newContext();
    const pageAdmin = await ctxAdmin.newPage();
    const pageUser = await ctxUser.newPage();

    try {
      await loginViaModal(pageAdmin, {
        email: admin.email,
        password: admin.password,
      });
      await pageAdmin.getByRole('link', { name: 'Admin' }).click();
      await pageAdmin.getByRole('button', { name: 'Create Event' }).click();

      const createDlg = pageAdmin.getByRole('dialog');
      await createDlg.getByLabel('Event Code').fill('SNAP-2026');
      await createDlg.getByLabel('Name').fill('Snapshot Gala');
      await createDlg.getByLabel('Venue').fill('Grand Hall');
      await createDlg.getByLabel('Date & Time').fill('2027-08-15T19:00');
      await createDlg.getByLabel('Price (₹)').fill('500');
      await createDlg.getByLabel('Total Seats').fill('40');
      await createDlg.getByRole('button', { name: 'Save Event' }).click();
      await expect(pageAdmin.getByRole('status')).toContainText(/event created/i);

      // User books 2 tickets at ₹500 -> ₹1,000
      await loginViaModal(pageUser, { email: user.email, password: user.password });
      await pageUser.getByLabel('Tickets').fill('2');
      await pageUser.getByRole('button', { name: 'Book Tickets' }).click();
      await expect(pageUser.getByRole('status')).toContainText('₹1,000.00');

      // Admin updates event price to ₹750
      await pageAdmin.getByRole('button', { name: 'Edit' }).click();
      const editDlg = pageAdmin.getByRole('dialog');
      await editDlg.getByLabel('Price (₹)').fill('750');
      await editDlg.getByRole('button', { name: 'Save Changes' }).click();
      await expect(pageAdmin.getByRole('status')).toContainText(/event updated/i);

      // Existing booking still displays ₹1,000.00
      await pageUser
        .getByRole('link', { name: 'My Bookings', exact: true })
        .click();
      await expect(pageUser.getByText('₹1,000.00')).toBeVisible();

      // New booking uses ₹750 per ticket
      await pageUser.getByRole('link', { name: 'Events' }).click();
      await expect(pageUser.getByText('₹750.00')).toBeVisible();
      await pageUser.getByLabel('Tickets').fill('1');
      await pageUser.getByRole('button', { name: 'Book Tickets' }).click();
      await expect(pageUser.getByRole('status')).toContainText('₹750.00');
    } finally {
      await ctxAdmin.close();
      await ctxUser.close();
    }
  });
});
