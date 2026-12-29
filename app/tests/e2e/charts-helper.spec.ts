import { test, expect, type Page } from '@playwright/test';
import { targetPc } from '../../shared/theory';
import { guitar, noteCounts, register, stat, useHelper } from './fixtures';

/** Two made-up songs as a forum post holds them: links, in the older plain form. */
const song = (title: string, chords: string) =>
  `<a href="irealbook://${encodeURIComponent(`${title}=Doe Jane=Swing=C=n=${chords}`)}">${title}</a>`;
const POST = `<p>Here you go: ${song('Test Blues', '[*AT44C7/E   |F#h7 B7b9 ][*BE-^7   | x  Z')} and ${song('Test Vamp', '{D-7   |G7   }')}</p>`;

/** Paste as copied from a page: the links are only in the HTML. */
async function paste(page: Page, html: string, text = html.replace(/<[^>]*>/g, '')) {
  await page.getByRole('textbox', { name: 'Paste iReal Pro chart' }).evaluate(
    (el, [html, text]) => {
      const data = new DataTransfer();
      data.setData('text/html', html);
      data.setData('text/plain', text);
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
    },
    [html, text],
  );
}

async function target(page: Page) {
  const now = page.locator('.item.current');
  const root = (await now.locator('.root').evaluate((el) => el.firstChild!.textContent!)).trim();
  const quality = (await now.locator('.quality').textContent())!;
  const tone = (await now.locator('.now').evaluate((el) => el.firstChild!.textContent!)).trim();
  return { chord: root + quality, tone, pc: targetPc(root, tone) };
}

test('a chart with the ASIO helper (fake device): paste, play in order, results, delete', async ({ page }) => {
  await register(page);
  await useHelper(page);
  await page.locator('nav').getByRole('link', { name: 'Chord Tones' }).click();
  await page.getByRole('button', { name: 'Chart', exact: true }).click();
  await expect(page.getByRole('button', { name: /^Start/ })).toBeDisabled();

  await paste(page, '<p>no links</p>');
  await expect(page.getByRole('alert')).toHaveText('No iReal Pro chart found.');
  await paste(page, POST);
  await expect(page.getByRole('alert')).toHaveCount(0);
  const songs = page.getByRole('combobox', { name: 'Chart' });
  await expect(songs.locator('option')).toHaveText(['Test Blues', 'Test Vamp']);
  await expect(page.locator('.sheet .chord')).toHaveText(['C7/E', 'F#m7b5', 'B7b9', 'Em(maj7)']);
  // The same charts again are not added twice.
  await paste(page, POST);
  await expect(songs.locator('option')).toHaveCount(2);

  // Only 3 and 7.
  const tones = page.getByRole('group', { name: 'Tones' });
  for (const t of ['1', '5']) await tones.getByRole('button', { name: t, exact: true }).click();
  await page.getByRole('button', { name: 'Endless' }).click();

  const g = await guitar();
  try {
    await page.getByRole('button', { name: /^Start/ }).click();
    const asked: string[] = [];
    // Once through, and on to the top again: the last chord, held for two bars, is asked once.
    for (let i = 0; i < 9; i++) {
      const t = await target(page);
      asked.push(`${t.chord} ${t.tone}`);
      await expect(page.locator('.sheet .chord.lit')).toContainText(t.chord);
      if (i === 3) {
        await g.pluck(48 + ((t.pc + 1) % 12));
        await expect(page.locator('.fb.bad')).toBeVisible();
        await expect(page.locator('.now .answer')).toHaveText('E'); // the 7th of F#m7b5
        expect(await target(page)).toEqual(t);
      }
      await g.pluck(48 + t.pc);
      await expect(page.locator('.count .ok')).toHaveText(`${i + 1} ✓`);
    }
    expect(asked).toEqual(['C7 3', 'C7 b7', 'F#m7b5 b3', 'F#m7b5 b7', 'B7b9 3', 'B7b9 b7', 'Em(maj7) b3', 'Em(maj7) 7', 'C7 3']);
    await expect(songs).toBeDisabled();

    await page.keyboard.press('Space');
    await page.getByRole('button', { name: 'End session' }).click();
    await expect(stat(page, 'notes')).toHaveText('9/1');
    expect(await noteCounts(page)).toMatchObject({ right: 9, wrong: 1 });
  } finally {
    g.close();
  }

  // Charts stay on this computer; the answers go to the account.
  await page.reload();
  await expect(songs.locator('option')).toHaveCount(2);
  await page.getByRole('button', { name: 'Delete Chart' }).click();
  await page.getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(songs.locator('option')).toHaveText(['Test Vamp']);
});
