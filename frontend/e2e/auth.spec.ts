import { expect, test } from '@playwright/test';
import { loginViaModal, registerViaModal } from './helpers/auth';
import { closeDbPool, resetTestDatabase, seedUser } from './helpers/db';

test.describe('Authentication & Session Flows', () => {
  test.beforeEach(async () => {
    await resetTestDatabase();
  });

  test.afterAll(async () => {
    await closeDbPool();
  });

  test('E2E-1: Register and login via centered modal', async ({ page }) => {
    await registerViaModal(page, {
      name: 'Alice Tester',
      email: 'alice@test.local',
      password: 'Password123!',
    });

    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Email').fill('alice@test.local');
    await dialog.getByLabel('Password').fill('Password123!');
    await dialog.getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/events$/);
    await expect(page.getByText('Alice Tester')).toBeVisible();
    await expect(page.getByText('USER', { exact: true })).toBeVisible();
  });

  test('E2E-10: Invalid authentication errors without exposing internal details', async ({
    page,
  }) => {
    await seedUser({
      name: 'Existing User',
      email: 'existing@test.local',
      password: 'ValidPassword123!',
    });

    // 1. Incorrect password -> 401
    await page.goto('/login');
    const loginDialog = page.getByRole('dialog');
    await loginDialog.getByLabel('Email').fill('existing@test.local');
    await loginDialog.getByLabel('Password').fill('WrongPassword!');
    const [loginResp] = await Promise.all([
      page.waitForResponse(
        (r) => r.url().includes('/api/auth/login') && r.request().method() === 'POST',
      ),
      loginDialog.getByRole('button', { name: 'Sign in' }).click(),
    ]);
    expect(loginResp.status()).toBe(401);
    const loginAlert = loginDialog.getByRole('alert');
    await expect(loginAlert).toBeVisible();
    await expect(loginAlert).not.toContainText(/prisma|stack|sql|bcrypt/i);

    // 2. Register with existing email -> 409
    await loginDialog.getByRole('button', { name: 'Register' }).click();
    const regDialog = page.getByRole('dialog');
    await regDialog.getByLabel('Name').fill('Dup User');
    await regDialog.getByLabel('Email').fill('existing@test.local');
    await regDialog.getByLabel('Password').fill('ValidPassword123!');
    const [regResp] = await Promise.all([
      page.waitForResponse(
        (r) =>
          r.url().includes('/api/auth/register') && r.request().method() === 'POST',
      ),
      regDialog.getByRole('button', { name: 'Create account' }).click(),
    ]);
    expect(regResp.status()).toBe(409);
    await expect(regDialog.getByRole('alert')).toBeVisible();

    // 3. Invalid email/password -> local validation or 400
    await regDialog.getByLabel('Email').fill('not-an-email');
    await regDialog.getByLabel('Password').fill('short');
    await regDialog.getByRole('button', { name: 'Create account' }).click();
    await expect(regDialog.getByRole('alert')).toBeVisible();
  });

  test('E2E-11: Session expiration clears session and redirects to /login', async ({
    page,
  }) => {
    const user = await seedUser({
      email: 'session@test.local',
      password: 'Password123!',
    });

    await loginViaModal(page, {
      email: user.email,
      password: user.password,
    });

    // Replace JWT in localStorage with an invalid/tampered token that passes shape check
    await page.evaluate(() => {
      const raw = localStorage.getItem('etb_auth_session');
      if (!raw) throw new Error('Missing session');
      const parsed = JSON.parse(raw) as { accessToken: string; user: unknown };
      const futureExp = Math.floor(Date.now() / 1000) + 3600;
      const hdr = btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
      const payload = btoa(JSON.stringify({ sub: 'fake', exp: futureExp }));
      parsed.accessToken = `${hdr}.${payload}.invalid-signature`;
      localStorage.setItem('etb_auth_session', JSON.stringify(parsed));
    });

    // Reload so AuthProvider initializes with the tampered token, then navigate to trigger 401
    await page.reload();
    await page.getByRole('link', { name: 'My Bookings', exact: true }).click();

    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('dialog')).toBeVisible();
    const stored = await page.evaluate(() =>
      localStorage.getItem('etb_auth_session'),
    );
    expect(stored).toBeNull();
  });

  test('E2E-20: Refresh and navigation preserve session and page state', async ({
    page,
  }) => {
    const user = await seedUser({
      name: 'Nav User',
      email: 'nav@test.local',
      password: 'Password123!',
    });

    await loginViaModal(page, {
      email: user.email,
      password: user.password,
    });

    await page.reload();
    await expect(page).toHaveURL(/\/events$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Upcoming Events' }),
    ).toBeVisible();

    await page.getByRole('link', { name: 'My Bookings' }).click();
    await expect(page).toHaveURL(/\/bookings$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'My Bookings' }),
    ).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL(/\/bookings$/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'My Bookings' }),
    ).toBeVisible();
    await expect(page.getByText('Nav User')).toBeVisible();
  });
});
