import { expect, type Page } from '@playwright/test';

export const API_URL = 'http://localhost:3001';

export async function registerViaModal(
  page: Page,
  user: { name: string; email: string; password: string },
): Promise<void> {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create account' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Name').fill(user.name);
  await dialog.getByLabel('Email').fill(user.email);
  await dialog.getByLabel('Password').fill(user.password);
  await dialog.getByRole('button', { name: 'Create account' }).click();

  await expect(
    dialog.getByText(/account created\. please sign in\./i),
  ).toBeVisible();
}

export async function loginViaModal(
  page: Page,
  creds: { email: string; password: string },
): Promise<void> {
  await page.goto('/login');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Email').fill(creds.email);
  await dialog.getByLabel('Password').fill(creds.password);
  await dialog.getByRole('button', { name: 'Sign in' }).click();

  await expect(page).toHaveURL(/\/events$/);
  await expect(
    page.getByRole('heading', { level: 1, name: 'Upcoming Events' }),
  ).toBeVisible();
}

export async function getAccessTokenFromStorage(page: Page): Promise<string> {
  const token = await page.evaluate(() => {
    const raw = localStorage.getItem('etb_auth_session');
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { accessToken?: string };
    return parsed.accessToken ?? null;
  });
  if (!token) {
    throw new Error('No accessToken found in localStorage');
  }
  return token;
}

export function futureDate(daysAhead = 5): Date {
  return new Date(Date.now() + daysAhead * 86_400_000);
}

export function pastDate(daysAgo = 2): Date {
  return new Date(Date.now() - daysAgo * 86_400_000);
}
