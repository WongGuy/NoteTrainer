import { test, expect } from '@playwright/test';
import { chordStats, register, tile, userMenu } from './fixtures';

test('user menu: stats, update password, sign out and back in, reset account', async ({ page }) => {
  const u = await register(page);

  // Stats sit behind the username, not in the nav.
  await expect(page.locator('nav').getByRole('link', { name: 'Stats' })).toHaveCount(0);
  await userMenu(page, 'User Stats');
  await expect(page).toHaveURL(/#\/account$/);
  await chordStats(page);
  await expect(tile(page, 'Answered')).toHaveText('0');

  // Update the password: a wrong current one is refused.
  await userMenu(page, 'Account Settings');
  await expect(page).toHaveURL(/#\/account-settings$/);
  await page.getByRole('button', { name: 'Update Password' }).click();
  const pw = page.getByRole('dialog', { name: 'Update Password' });
  await pw.getByLabel('Current password').fill('not-the-password');
  await pw.getByLabel('New password', { exact: true }).fill('new-e2e-pass');
  await pw.getByLabel('Confirm new password').fill('new-e2e-pass');
  await pw.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(pw.getByRole('alert')).toHaveText('Wrong password');
  await pw.getByLabel('Current password').fill(u.password);
  await pw.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(pw).toBeHidden();
  await expect(page.getByText('Password updated.')).toBeVisible();

  // Sign out from the menu; the old password no longer works, the new one does.
  await userMenu(page, 'Sign Out');
  await expect(page.locator('header').getByRole('link', { name: 'Sign in', exact: true })).toBeVisible();
  await page.goto('/#/login');
  const login = page.getByRole('form', { name: 'Sign in' });
  await login.getByLabel('Username').fill(u.username);
  await login.getByLabel('Password', { exact: true }).fill(u.password);
  await login.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(login.getByRole('alert')).toHaveText('Wrong username or password');
  await login.getByLabel('Password', { exact: true }).fill('new-e2e-pass');
  await login.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.locator('header .username')).toHaveText(u.username);

  // Registering saved the settings in use to the account.
  expect((await (await page.request.get('/api/settings')).json()).settings).not.toBeNull();

  // Reset: the account stays signed in, its settings are gone.
  await userMenu(page, 'Account Settings');
  await page.getByRole('button', { name: 'Reset Account' }).click();
  const reset = page.getByRole('dialog', { name: 'Reset Account' });
  await reset.getByLabel('Password', { exact: true }).fill('new-e2e-pass');
  await reset.getByRole('button', { name: 'Reset', exact: true }).click();
  await page.waitForLoadState('load');
  await expect(page.locator('header .username')).toHaveText(u.username);
  expect((await (await page.request.get('/api/settings')).json()).settings).toBeNull();
});

test('stats open on the drill last used, or the fretboard', async ({ page }) => {
  const shows = (name: string) =>
    expect(page.getByRole('group', { name: 'Stats for' }).getByRole('button', { name })).toHaveAttribute('aria-pressed', 'true');

  // No drill opened yet: the fretboard's heatmap.
  await page.goto('/#/account');
  await shows('Fretboard');
  await expect(page.getByRole('region', { name: 'Fretboard' })).toBeVisible();

  await register(page);
  for (const drill of ['Intervals', 'Chord Tones', 'Fretboard', 'Intervals']) {
    await page.locator('nav').getByRole('link', { name: drill }).click();
    await userMenu(page, 'User Stats');
    await shows(drill);
  }

  // Settings is no drill, and a reload keeps it.
  await page.locator('header').getByRole('link', { name: 'Settings', exact: true }).click();
  await userMenu(page, 'User Stats');
  await shows('Intervals');
  await page.reload();
  await shows('Intervals');
});
