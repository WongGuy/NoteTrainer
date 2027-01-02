import { expect, type Page } from '@playwright/test';
import { HELPER_PORT } from '../../playwright.config';
import { readAnswers, type AnswerMode } from '../../shared/answers';

// Test-only account for the local dev server (local D1 database only).
export const DEV_USER = { username: 'local_dev', password: 'local-dev-pass' };

/** A unique throwaway account per test. */
export function freshUser() {
  return {
    username: `e2e_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    password: 'e2e-test-pass',
  };
}

export async function register(page: Page) {
  const u = freshUser();
  await page.goto('/');
  await page.locator('header').getByRole('link', { name: 'Sign in', exact: true }).click();
  const form = page.getByRole('form', { name: 'Register' });
  await form.getByLabel('Username').fill(u.username);
  await form.getByLabel('Password', { exact: true }).fill(u.password);
  await form.getByLabel('Verify password').fill(u.password);
  await form.getByRole('button', { name: 'Create account' }).click();
  // Signing in ends by going back to the page it came from: wait for that, or
  // the test's next click can land first and be undone.
  await expect(page).toHaveURL(/#\/fretboard$/);
  return u;
}

/** Signed in: hover the username, then pick from its menu ("User Stats", "Account Settings", "Sign Out"). */
export async function userMenu(page: Page, item: string) {
  await page.locator('header .user').hover();
  await page.locator('header .menu').getByText(item, { exact: true }).click();
}

/** Settings, Practice: turn on the Custom box shape. */
export async function enableCustomBoxes(page: Page) {
  await page.locator('header').getByRole('link', { name: 'Settings', exact: true }).click();
  await page
    .locator('.setting')
    .filter({ has: page.getByRole('heading', { name: 'Enable Custom Fretboard Box' }) })
    .getByRole('button', { name: 'On', exact: true })
    .click();
}

/** A stat on the Fretboard round results, by its caption (e.g. "notes/min", "notes"). */
export function stat(page: Page, caption: string) {
  return page
    .locator('.results')
    .locator('.stat, .big-stat')
    .filter({ has: page.locator('.k').getByText(caption, { exact: true }) })
    .locator('.v');
}

/** The right / wrong / outside-the-box counts of the Fretboard round results. */
export async function noteCounts(page: Page) {
  const [right, wrong, outside] = (await stat(page, 'notes').textContent())!.trim().split('/').map(Number);
  return { right, wrong, outside };
}

/** How often a pluck is tried, and how long each try has to be heard (see guitar). */
const PLUCK_TRIES = 3;
const HEARD_MS = 2000;
/** Waits, at most the time it is given, for what a pluck should do. */
export type Heard = (timeout: number) => Promise<unknown>;

/** Play, and play again if it goes unheard. */
export async function untilHeard(what: string, play: () => Promise<unknown>, heard: Heard) {
  for (let i = 1; ; i++) {
    await play();
    try {
      await heard(HEARD_MS);
      return;
    } catch (e) {
      if (i === PLUCK_TRIES) throw new Error(`${what} plucked ${i} times without effect: ${(e as Error).message}`, { cause: e });
      console.log(`${what} not heard, plucking again`);
    }
  }
}

export type Guitar = Awaited<ReturnType<typeof guitar>>;

/**
 * The test's hand on the fake guitar: its own connection to the helper. Every
 * note is played on one string, so each pluck stops the previous note, as when
 * fretting single notes. (Many strings ringing at once is covered by the
 * detector's own tests in crates/dsp/tests.)
 *
 * The detector misses a pluck now and then (about 1 in 500 of a note right after the
 * same one an octave or two lower). `heard` waits, at most the time it is given, for
 * what the pluck should do: if that doesn't come, the note is picked again, as a
 * player would, and after PLUCK_TRIES the test fails.
 */
export async function guitar() {
  const ws = new WebSocket(`ws://127.0.0.1:${HELPER_PORT}`);
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('helper not reachable'));
  });
  // A brisk but human pace (about 3 notes a second). Faster, equally loud
  // re-picks are the detector's hardest case and are measured in its own tests.
  let last = 0;
  const send = async (midi: number) => {
    const wait = last + 300 - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    if (ws.readyState !== WebSocket.OPEN) throw new Error('lost connection to the helper');
    last = Date.now();
    ws.send(JSON.stringify({ type: 'fake_pluck', midi, amp: 0.3, voice: 0 }));
  };
  return {
    async pluck(midi: number, heard?: Heard) {
      if (heard) await untilHeard(`MIDI ${midi}`, () => send(midi), heard);
      else await send(midi);
    },
    close: () => ws.close(),
  };
}

/**
 * Pluck the right note for the note on screen, then wait until the lane has
 * moved on. The lane marks its current note on its next animation frame, a
 * moment after the answer lands, so reading the next note any sooner can see
 * the one just answered.
 */
export async function answerLane(page: Page, g: Guitar, midi: number) {
  // (No current note: the round has just ended, so there is nothing to wait for.)
  const current = await page.locator('.item.current').elementHandle({ timeout: 1000 }).catch(() => null);
  await g.pluck(
    midi,
    current ? (timeout) => page.waitForFunction((el) => !el.isConnected || !el.classList.contains('current'), current, { timeout }) : undefined,
  );
}

/** A name as shown (B♭, ♯5), written as the code has it. */
export const typed = (shown: string) => shown.trim().replace(/♯/g, '#').replace(/♭/g, 'b');

/** The name of the note on the lane, or null if the round has just ended. Fails if there is neither (paused, or audio lost). */
export async function laneNote(page: Page): Promise<string | null> {
  await expect(page.locator('.item.current, .results').first()).toBeVisible();
  const t = await page.locator('.item.current .root').textContent({ timeout: 1000 }).catch(() => null);
  return t?.trim() || null;
}

/** Connect the helper's fake device and choose it as the input. */
export async function useHelper(page: Page) {
  await page.locator('header').getByRole('link', { name: 'Settings', exact: true }).click();
  await page.getByRole('button', { name: /ASIO helper/ }).click();
  await page.getByLabel('Helper port').fill(String(HELPER_PORT));
  await page.getByRole('button', { name: /^(Connect|Reconnect)$/ }).click();
  await expect(page.getByText('Connected (fake test device)')).toBeVisible();
  await page.getByRole('button', { name: 'Use this input' }).click();
  await expect(page.locator('header').getByRole('button', { name: 'Release input device' })).toBeVisible();
}

/** The account's guitar answers saved on the server. */
export async function savedAnswers(page: Page, mode: AnswerMode) {
  const res = await page.request.get(`/api/answers?mode=${mode}&instrument=guitar`);
  expect(res.ok()).toBe(true);
  return readAnswers(await res.json(), mode, 'guitar');
}

/**
 * A guitar whose strings ring on under each other. About 1 in 100 of its notes goes
 * unheard (crates/dsp/tests/ringing.rs), and is then picked again.
 */
export async function ringing() {
  const ws = new WebSocket(`ws://127.0.0.1:${HELPER_PORT}`);
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('helper not reachable'));
  });
  return {
    async pluck({ midi, string }: { midi: number; string: number }, heard: Heard) {
      const play = async () => {
        ws.send(JSON.stringify({ type: 'fake_pluck', midi, amp: 0.3, voice: string }));
        await new Promise((r) => setTimeout(r, 450));
      };
      await untilHeard(`MIDI ${midi}`, play, heard);
    },
    /** Every string of a chord in one stroke. */
    async strum(notes: { midi: number; string: number }[], heard: Heard) {
      const play = async () => {
        for (const { midi, string } of notes) {
          ws.send(JSON.stringify({ type: 'fake_pluck', midi, amp: 0.3, voice: string }));
          await new Promise((r) => setTimeout(r, 8));
        }
        await new Promise((r) => setTimeout(r, 450));
      };
      await untilHeard('strum', play, heard);
    },
    close: () => ws.close(),
  };
}
