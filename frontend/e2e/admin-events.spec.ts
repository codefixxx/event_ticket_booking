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

test.describe('Admin Event Management & RBAC Flows', () => {
  test.beforeEach(async () => {
    await resetTestDatabase();
  });

  test.afterAll(async () => {
    await closeDbPool();
  });

  test('E2E-3: Admin creates and updates an event', async ({ page }) => {
    const admin = await seedAdminUser();
    await loginViaModal(page, { email: admin.email, password: admin.password });

    await page.getByRole('link', { name: 'Admin' }).click();
    await expect(page).toHaveURL(/\/admin\/events$/);

    await page.getByRole('button', { name: 'Create Event' }).click();
    const createDlg = page.getByRole('dialog');
    await createDlg.getByLabel('Event Code').fill('ADMIN-1');
    await createDlg.getByLabel('Name').fill('Symphony Night');
    await createDlg.getByLabel('Venue').fill('Opera House');
    await createDlg.getByLabel('Date & Time').fill('2027-06-20T18:00');
    await createDlg.getByLabel('Price (₹)').fill('499.50');
    await createDlg.getByLabel('Total Seats').fill('50');
    await createDlg.getByRole('button', { name: 'Save Event' }).click();

    await expect(page.getByRole('status')).toContainText(/event created/i);
    await expect(page.getByText('ADMIN-1')).toBeVisible();
    await expect(page.getByText('₹499.50')).toBeVisible();
    await expect(page.getByText('50 / 50')).toBeVisible();

    await page.getByRole('button', { name: 'Edit' }).click();
    const editDlg = page.getByRole('dialog');
    await editDlg.getByLabel('Venue').fill('Royal Hall');
    await editDlg.getByLabel('Price (₹)').fill('750');
    await editDlg.getByRole('button', { name: 'Save Changes' }).click();

    await expect(page.getByRole('status')).toContainText(/event updated/i);
    await page.reload();
    await expect(page.getByText('Royal Hall')).toBeVisible();
    await expect(page.getByText('₹750.00')).toBeVisible();
  });

  test('E2E-8: USER cannot access admin UI or perform admin API actions', async ({
    page,
    request,
  }) => {
    const user = await seedUser();
    const evt = await seedEvent({
      eventCode: 'RBAC-1',
      name: 'Public Show',
      venue: 'Stage',
      dateTime: futureDate(5),
      ticketPricePaise: 10_000,
      totalSeats: 20,
    });

    await loginViaModal(page, { email: user.email, password: user.password });

    await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);

    await page.goto('/admin/events');
    await expect(page.getByRole('alert')).toContainText('Access Denied (403)');

    const token = await getAccessTokenFromStorage(page);
    const headers = { Authorization: `Bearer ${token}` };

    const createResp = await request.post(`${API_URL}/api/events`, {
      headers,
      data: {
        eventCode: 'HACK-1',
        name: 'Hack',
        venue: 'X',
        category: 'OTHER',
        dateTime: futureDate(5).toISOString(),
        ticketPricePaise: 0,
        totalSeats: 10,
      },
    });
    expect(createResp.status()).toBe(403);

    const addSeatsResp = await request.post(
      `${API_URL}/api/events/${evt.id}/add-seats`,
      { headers, data: { seats: 5 } },
    );
    expect(addSeatsResp.status()).toBe(403);

    const deleteResp = await request.delete(`${API_URL}/api/events/${evt.id}`, {
      headers,
    });
    expect(deleteResp.status()).toBe(403);
  });

  test('E2E-17: Admin cancels event with confirmed bookings, restoring seats and preserving snapshots', async ({
    browser,
  }) => {
    const admin = await seedAdminUser();
    const user = await seedUser({ email: 'evtcanc@test.local' });
    const evt = await seedEvent({
      eventCode: 'HYB-1',
      name: 'Hybrid Cancel Show',
      venue: 'Dome',
      category: 'CONCERT',
      dateTime: futureDate(7),
      ticketPricePaise: 50_000,
      totalSeats: 20,
    });

    const ctxUser = await browser.newContext();
    const ctxAdmin = await browser.newContext();
    const pageUser = await ctxUser.newPage();
    const pageAdmin = await ctxAdmin.newPage();

    try {
      await loginViaModal(pageUser, { email: user.email, password: user.password });
      await pageUser.getByLabel('Tickets').fill('4');
      await pageUser.getByRole('button', { name: 'Book Tickets' }).click();
      await expect(pageUser.getByRole('status')).toContainText('₹2,000.00');

      await loginViaModal(pageAdmin, {
        email: admin.email,
        password: admin.password,
      });
      await pageAdmin.getByRole('link', { name: 'Admin' }).click();
      await pageAdmin.getByRole('button', { name: 'Delete' }).click();
      const alertDialog = pageAdmin.getByRole('alertdialog');
      await alertDialog.getByRole('button', { name: 'Confirm Delete' }).click();

      await expect(pageAdmin.getByRole('status')).toContainText(/event removed/i);

      // Verify DB state: Event CANCELLED, seatsAvailable restored to 20, Booking CANCELLED with EVENT_CANCELLED & ₹2,000 snapshot
      const eventRows = await queryRows<{
        status: string;
        seatsAvailable: number;
      }>('SELECT "status", "seatsAvailable" FROM "Event" WHERE "id" = $1::uuid', [
        evt.id,
      ]);
      expect(eventRows[0]).toEqual({ status: 'CANCELLED', seatsAvailable: 20 });

      const bookingRows = await queryRows<{
        status: string;
        cancellationReason: string;
        totalPricePaise: number;
      }>(
        'SELECT "status", "cancellationReason", "totalPricePaise" FROM "Booking" WHERE "eventId" = $1::uuid',
        [evt.id],
      );
      expect(bookingRows[0]).toEqual({
        status: 'CANCELLED',
        cancellationReason: 'EVENT_CANCELLED',
        totalPricePaise: 200_000,
      });

      // User sees CANCELLED + EVENT_CANCELLED + ₹2,000.00 on My Bookings
      await pageUser
        .getByRole('link', { name: 'My Bookings', exact: true })
        .click();
      await expect(
        pageUser.getByText('CANCELLED', { exact: true }),
      ).toBeVisible();
      await expect(pageUser.getByText(/EVENT_CANCELLED/)).toBeVisible();
      await expect(pageUser.getByText('₹2,000.00')).toBeVisible();
    } finally {
      await ctxUser.close();
      await ctxAdmin.close();
    }
  });

  test('E2E-18: Admin deletes event without bookings and removes it completely', async ({
    page,
  }) => {
    const admin = await seedAdminUser();
    const evt = await seedEvent({
      eventCode: 'DEL-0',
      name: 'Empty Event',
      venue: 'Small Room',
      dateTime: futureDate(4),
      ticketPricePaise: 15_000,
      totalSeats: 10,
    });

    await loginViaModal(page, { email: admin.email, password: admin.password });
    await page.getByRole('link', { name: 'Admin' }).click();
    await expect(page.getByText('Empty Event')).toBeVisible();

    await page.getByRole('button', { name: 'Delete' }).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', { name: 'Confirm Delete' })
      .click();

    await expect(page.getByRole('status')).toContainText(/event removed/i);
    await expect(page.getByText('No events found')).toBeVisible();

    const rows = await queryRows<{ id: string }>(
      'SELECT "id" FROM "Event" WHERE "id" = $1::uuid',
      [evt.id],
    );
    expect(rows).toHaveLength(0);
  });

  test('E2E-19: Duplicate event code (exact and different casing) returns 409', async ({
    page,
  }) => {
    const admin = await seedAdminUser();
    await seedEvent({
      eventCode: 'UNIQUE-2026',
      name: 'Existing Event',
      venue: 'Venue 1',
      dateTime: futureDate(5),
      ticketPricePaise: 10_000,
      totalSeats: 20,
    });

    await loginViaModal(page, { email: admin.email, password: admin.password });
    await page.getByRole('link', { name: 'Admin' }).click();

    for (const dupCode of ['UNIQUE-2026', 'unique-2026']) {
      await page.getByRole('button', { name: 'Create Event' }).click();
      const dlg = page.getByRole('dialog');
      await dlg.getByLabel('Event Code').fill(dupCode);
      await dlg.getByLabel('Name').fill('Duplicate Attempt');
      await dlg.getByLabel('Venue').fill('Venue 2');
      await dlg.getByLabel('Date & Time').fill('2027-07-01T18:00');
      await dlg.getByLabel('Price (₹)').fill('100');
      await dlg.getByLabel('Total Seats').fill('10');

      const [resp] = await Promise.all([
        page.waitForResponse(
          (r) => r.url().endsWith('/api/events') && r.request().method() === 'POST',
        ),
        dlg.getByRole('button', { name: 'Save Event' }).click(),
      ]);
      expect(resp.status()).toBe(409);
      await expect(dlg.getByRole('alert')).toBeVisible();
      await dlg.getByRole('button', { name: 'Close' }).click();
    }

    const rows = await queryRows<{ id: string }>('SELECT "id" FROM "Event"');
    expect(rows).toHaveLength(1);
  });
});
