import { test, expect } from '@playwright/test';

// Chrome's fake microphone picks the open strings from the lowest, then is quiet for
// 10 s, on a loop (see global-setup.ts): one round per step that wants them.
test('calibrate: from settings that hear nothing to ones that hear every string', async ({ page }) => {
  await page.goto('/#/settings');
  const calibrate = page.getByRole('button', { name: 'Calibrate' });
  await expect(calibrate).toBeDisabled(); // no input yet
  await page.getByRole('button', { name: 'Use this input' }).click();
  await expect(calibrate).toBeEnabled();

  // Start as the quiet begins, with a gate far above the notes.
  await expect(page.locator('dd').first()).toContainText('E4', { timeout: 25_000 });
  const gate = page.getByLabel('Noise gate value');
  await gate.fill('-2');
  await gate.press('Enter');
  await calibrate.click();
  const popup = page.getByRole('dialog', { name: 'Calibrate' });
  const start = popup.getByRole('button', { name: 'Start' });
  await expect(popup).toContainText('1 / 4');
  await start.click();
  await expect(start).toBeHidden();
  // Each step waits for its own Start, which has the focus.
  await expect(popup).toContainText('2 / 4', { timeout: 10_000 });
  await expect(start).toBeFocused();
  await page.waitForTimeout(7000); // the strings are picked meanwhile: not heard yet
  await expect(popup.locator('.strings .heard')).toHaveCount(0);
  await page.keyboard.press('Space');
  await expect(popup.locator('.strings .heard')).toHaveCount(3, { timeout: 25_000 });
  await expect(popup).toContainText('3 / 4', { timeout: 20_000 });
  await start.click();
  await expect(popup).toContainText('4 / 4', { timeout: 25_000 });
  await start.click();
  await expect(popup).toContainText(/Notes heard\s*0 \/ 12 →\s*12 \/ 12/, { timeout: 40_000 });
  await expect(popup).toContainText(/Noise gate\s*-2 dBFS →/);

  await popup.getByRole('button', { name: 'Apply' }).click();
  await expect(popup).toBeHidden();
  await expect(gate).not.toHaveValue('-2');
  expect(Number(await gate.inputValue())).toBeLessThan(-20);
});

test('closing it early changes nothing', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByRole('button', { name: 'Use this input' }).click();
  const before = await page.evaluate(() => localStorage.getItem('nt.params'));
  await page.getByRole('button', { name: 'Calibrate' }).click();
  const popup = page.getByRole('dialog', { name: 'Calibrate' });
  await popup.getByRole('button', { name: 'Start' }).click();
  await expect(popup).toContainText('2 / 4', { timeout: 10_000 });
  await page.keyboard.press('Escape');
  await expect(popup).toBeHidden();
  expect(await page.evaluate(() => localStorage.getItem('nt.params'))).toBe(before);
  // Opening it again starts over.
  await page.getByRole('button', { name: 'Calibrate' }).click();
  await expect(popup).toContainText('1 / 4');
  await expect(popup.getByRole('button', { name: 'Start' })).toBeVisible();
});
