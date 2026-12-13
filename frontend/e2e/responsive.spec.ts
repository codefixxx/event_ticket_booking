import { expect, test } from '@playwright/test';
import { futureDate, loginViaModal } from './helpers/auth';
import {
  closeDbPool,
  resetTestDatabase,
  seedAdminUser,
  seedEvent,
} from './helpers/db';

test.describe('Mobile Responsiveness (375px)', () => {
  test.use({ viewport: { width: 375, height: 812 } });

  test.beforeEach(async () => {
    await resetTestDatabase();
  });

  test.afterAll(async () => {
    await closeDbPool();
  });

  test('E2E-22: Navigation, event cards, bookings, dialogs, and admin tables work at 375px without page horizontal overflow', async ({
    page,
  }) => {
    const admin = await seedAdminUser();
    await seedEvent({
      eventCode: 'MOBILE-2026',
      name: 'Mobile Jazz Night',
      venue: 'Downtown Hall',
      category: 'CONCERT',
      dateTime: futureDate(7),
      ticketPricePaise: 50_000,
      totalSeats: 30,
    });

    const assertNoPageOverflow = async () => {
      const overflow = await page.evaluate(
        () =>
          document.documentElement.scrollWidth >
          document.documentElement.clientWidth,
      );
      expect(overflow).toBe(false);
    };

    // Landing + Login dialog at 375px
    await page.goto('/');
    await assertNoPageOverflow();
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertNoPageOverflow();

    await loginViaModal(page, { email: admin.email, password: admin.password });
    await expect(page.getByText('Mobile Jazz Night')).toBeVisible();
    await assertNoPageOverflow();

    // Book 1 ticket on mobile
    await page.getByRole('button', { name: 'Book Tickets' }).click();
    await expect(page.getByRole('status')).toBeVisible();
    await assertNoPageOverflow();

    // My Bookings at 375px
    await page.getByRole('link', { name: 'My Bookings', exact: true }).click();
    await expect(page.getByText('Mobile Jazz Night')).toBeVisible();
    await assertNoPageOverflow();

    // Admin Events table + Create dialog at 375px
    await page.getByRole('link', { name: 'Admin' }).click();
    await expect(page.getByText('MOBILE-2026')).toBeVisible();
    await assertNoPageOverflow();

    await page.getByRole('button', { name: 'Create Event' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await assertNoPageOverflow();
  });
});
