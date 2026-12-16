import { ai } from '../../../shared/ai';

// Who is using the app. With no account the app runs as a guest: everything
// works, but answers are not saved and stats are not kept.

export const account = $state({
  /** Signed-in username, or null for a guest. */
  user: null as string | null,
  /** True until the first check for an existing session has finished. */
  checking: true,
});

export const isGuest = () => account.user === null;

/** New password and its repeat differ (register, update password). */
export const PASSWORDS_DIFFER = ai("Passwords don't match.");
