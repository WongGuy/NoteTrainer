<script lang="ts">
  import { ai } from '../../../shared/ai';
  // Register and sign in side by side, so either takes one form and one click
  // (as on Monkeytype's login page). Signed in, the page shows who and a sign out.
  import { api } from '../lib/api';
  import { account } from '../lib/account.svelte';

  let { onSignedIn, onSignOut }: { onSignedIn: (username: string) => void; onSignOut: () => Promise<void> } = $props();

  let reg = $state({ username: '', password: '', verify: '', busy: false, error: '' });
  let login = $state({ username: '', password: '', busy: false, error: '' });
  let signingOut = $state(false);

  async function send(form: typeof reg | typeof login, path: string) {
    form.busy = true;
    form.error = '';
    try {
      const r = await api<{ username: string }>('POST', path, { username: form.username, password: form.password });
      onSignedIn(r.username);
    } catch (err) {
      form.error = (err as Error).message;
    } finally {
      form.busy = false;
    }
  }

  function register(e: SubmitEvent) {
    e.preventDefault();
    if (reg.password !== reg.verify) {
      reg.error = ai("Passwords don't match.");
      return;
    }
    void send(reg, '/api/register');
  }

  function signIn(e: SubmitEvent) {
    e.preventDefault();
    void send(login, '/api/login');
  }

  async function signOut() {
    signingOut = true;
    try {
      await onSignOut();
    } finally {
      signingOut = false;
    }
  }
</script>

{#if account.user}
  <section class="signed-in">
    <h2>{ai('account')}</h2>
    <p>{ai('Signed in as')} <span class="who">{account.user}</span></p>
    <p class="muted">{ai('Your answers, stats and settings are saved to this account.')}</p>
    <button onclick={signOut} disabled={signingOut}>{ai('Sign out')}</button>
  </section>
{:else}
  <div class="forms">
    <form aria-label={ai('Register')} onsubmit={register}>
      <h2>
        <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="9" cy="7.5" r="4.5" /><path d="M0 21a9 7 0 0 1 18 0z" /><path d="M19 7h2v3h3v2h-3v3h-2v-3h-3v-2h3z" /></svg>
        {ai('register')}
      </h2>
      <input
        aria-label={ai('Username')}
        placeholder={ai('username')}
        autocomplete="username"
        bind:value={reg.username}
        required
        minlength="3"
        maxlength="32"
        pattern="[A-Za-z0-9_]+"
        title={ai('3–32 letters, numbers or underscores')}
      />
      <input
        aria-label={ai('Password')}
        placeholder={ai('password')}
        type="password"
        autocomplete="new-password"
        bind:value={reg.password}
        required
        minlength="8"
      />
      <input
        aria-label={ai('Verify password')}
        placeholder={ai('verify password')}
        type="password"
        autocomplete="new-password"
        bind:value={reg.verify}
        required
        minlength="8"
      />
      <p class="muted small">
        {ai(
          'Usernames are 3–32 letters, numbers or underscores; passwords 8+ characters. There is no password reset, so keep it somewhere safe.',
        )}
      </p>
      {#if reg.error}<p class="error" role="alert">{reg.error}</p>{/if}
      <button disabled={reg.busy}>{ai('Create account')}</button>
    </form>

    <form aria-label={ai('Sign in')} onsubmit={signIn}>
      <h2>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M10 3h9a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-9v-2h9V5h-9z" /><path d="M11 7l5 5-5 5v-3.5H3v-3h8z" /></svg>
        {ai('login')}
      </h2>
      <input
        aria-label={ai('Username')}
        placeholder={ai('username')}
        autocomplete="username"
        bind:value={login.username}
        required
      />
      <input
        aria-label={ai('Password')}
        placeholder={ai('password')}
        type="password"
        autocomplete="current-password"
        bind:value={login.password}
        required
      />
      {#if login.error}<p class="error" role="alert">{login.error}</p>{/if}
      <button disabled={login.busy}>{ai('Sign in')}</button>
    </form>
  </div>
  <p class="muted guest">
    {ai('Without an account everything works, but stats last only until you close the tab.')}
  </p>
{/if}

<style>
  .forms {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 20rem));
    justify-content: center;
    gap: 2rem 6rem;
    margin-top: 4rem;
  }
  @media (max-width: 760px) {
    .forms {
      grid-template-columns: minmax(0, 22rem);
      margin-top: 1rem;
    }
  }
  form {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  h2 {
    display: flex;
    align-items: center;
    gap: 0.5em;
    margin-bottom: 0.25rem;
  }
  h2 svg {
    width: 1em;
    height: 1em;
    fill: currentColor;
  }
  p {
    margin: 0;
  }
  .small {
    font-size: 0.75rem;
  }
  form button {
    margin-top: 0.25rem;
  }
  .guest {
    text-align: center;
    font-size: 0.75rem;
    margin-top: 3rem;
  }
  .signed-in {
    max-width: 30rem;
    margin: 4rem auto 0;
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    align-items: flex-start;
  }
  .who {
    color: var(--main-color);
  }
</style>
