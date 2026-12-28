
// Who is using the app. With no account the app runs as a guest: everything
// works, but answers are not saved and stats are not kept.

import { ai } from '../../../shared/ai';

export const account = $state({
  /** Signed-in username, or null for a guest. */
  user: null as string | null,
  /** True until the first check for an existing session has finished. */
  checking: true,
  /**
   * The server isn't answering for an account: who is signed in can't be checked
   * and nothing can be sent, so answers wait on this device (see App.svelte).
   */
  offline: false,
});

export const isGuest = () => account.user === null;

export const OFFLINE = ai("Can't reach server. Answers saved on this device.");

/** Who was signed in here last, for when the server can't be asked. */
const LAST_USER = 'nt.user';
export const lastUser = (): string | null => JSON.parse(localStorage.getItem(LAST_USER) ?? 'null');
export function rememberUser(username: string | null) {
  if (username) localStorage.setItem(LAST_USER, JSON.stringify(username));
  else localStorage.removeItem(LAST_USER);
}

/** New password and its repeat differ (register, update password). */
export const PASSWORDS_DIFFER = "Passwords don't match.";
