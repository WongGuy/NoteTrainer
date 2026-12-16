<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError } from './lib/api';
  import { account } from './lib/account.svelte';
  import { clearSyncedCache, loadSynced, synced } from './lib/settings.svelte';
  import { activeTheme, applyTheme } from './lib/themes';
  import { startSync, stopSync, flush, clearGuestAttempts } from './lib/sync';
  import { accountChanged } from './lib/practice.svelte';
  import { fretboardAccountChanged } from './lib/fretboard.svelte';
  import Account from './pages/Account.svelte';
  import FretboardPage from './pages/FretboardPage.svelte';
  import ChordTones from './pages/ChordTones.svelte';
  import Tuner from './pages/Tuner.svelte';
  import Stats from './pages/Stats.svelte';
  import Settings from './pages/Settings.svelte';
  import AudioStatus from './components/AudioStatus.svelte';

  const ROUTES = ['fretboard', 'chord-tones', 'tuner', 'stats', 'settings'] as const;
  type Route = (typeof ROUTES)[number] | 'account';
  const LABELS: Record<(typeof ROUTES)[number], string> = {
    fretboard: 'Fretboard',
    'chord-tones': 'Chord Tones',
    tuner: 'Tuner',
    stats: 'Stats',
    settings: 'Settings',
  };
  /** Old addresses that still work. */
  const ALIASES: Record<string, Route> = { practice: 'chord-tones', login: 'account' };

  let route = $state<Route>(readRoute());
  /** Where to go back to after signing in. */
  let returnTo = $state<Route>('fretboard');

  $effect(() => applyTheme(activeTheme(synced.settings)));

  function readRoute(): Route {
    const raw = location.hash.replace(/^#\/?/, '');
    const r = (ALIASES[raw] ?? raw) as Route;
    return r === 'account' || (ROUTES as readonly string[]).includes(r) ? r : 'fretboard';
  }

  function go(r: Route) {
    location.hash = `#/${r}`;
  }

  /**
   * `fromGuest`: the user just signed in from guest mode, so the settings cached
   * here are the guest's; the account's own saved settings take precedence.
   */
  async function signedIn(username: string, fromGuest = false) {
    account.user = username;
    clearGuestAttempts(); // a guest's answers never carry into an account
    startSync(username);
    try {
      await loadSynced(fromGuest);
    } catch {
      // keep cached settings
    }
    accountChanged();
    fretboardAccountChanged();
  }

  async function loginDone(username: string) {
    await signedIn(username, true);
    go(returnTo);
  }

  async function logout() {
    await flush();
    await api('POST', '/api/logout').catch(() => {});
    stopSync();
    clearSyncedCache();
    account.user = null;
    accountChanged();
    fretboardAccountChanged();
  }

  onMount(() => {
    const onHash = () => {
      const r = readRoute();
      if (r === 'account' && route !== 'account') returnTo = route;
      route = r;
    };
    addEventListener('hashchange', onHash);
    api<{ username: string }>('GET', '/api/me')
      .then((r) => signedIn(r.username))
      .catch((e) => {
        if (!(e instanceof ApiError) || e.status !== 401) console.warn(e);
      })
      .finally(() => {
        account.checking = false;
      });
    return () => removeEventListener('hashchange', onHash);
  });
</script>

<div class="app content-grid">
  <header>
    <a class="logo" href="#/fretboard" aria-label="NoteTrainer home">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M19 3v11.5a3.5 3.5 0 1 1-2-3.163V7.3l-8 1.6v7.6A3.5 3.5 0 1 1 7 13.337V5.5a1 1 0 0 1 .804-.98l10-2A1 1 0 0 1 19 3z"
        />
      </svg>
      <span class="logo-text">notetrainer</span>
    </a>
    <nav>
      {#each ROUTES as r}
        <a href={`#/${r}`} class:active={route === r} aria-current={route === r ? 'page' : undefined}>{LABELS[r]}</a>
      {/each}
    </nav>
    <AudioStatus />
    {#if !account.checking}
      <a
        class="user"
        class:active={route === 'account'}
        href="#/account"
        aria-label={account.user ? `Account: ${account.user}` : 'Sign in'}
        title={account.user ?? undefined}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <circle cx="12" cy="7.5" r="4.5" />
          <path d="M3 21a9 7 0 0 1 18 0z" />
        </svg>
        {#if account.user}<span class="username">{account.user}</span>{/if}
      </a>
    {/if}
  </header>
  <main>
    {#key route}
      <div class="page-fade">
        {#if route === 'account'}
          <Account onSignedIn={loginDone} onSignOut={logout} />
        {:else if route === 'fretboard'}
          <FretboardPage />
        {:else if route === 'chord-tones'}
          <ChordTones />
        {:else if route === 'tuner'}
          <Tuner />
        {:else if route === 'stats'}
          <Stats />
        {:else}
          <Settings />
        {/if}
      </div>
    {/key}
  </main>
</div>

<style>
  .app {
    min-height: 100vh;
    grid-template-rows: auto 1fr;
    row-gap: 2rem;
    padding-block: 2rem;
  }
  header {
    display: flex;
    align-items: center;
    gap: 0.5rem 1.5rem;
    white-space: nowrap;
    min-width: 0;
  }
  .logo {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    color: var(--text-color);
    margin-right: 0.5rem;
  }
  .logo svg {
    height: 1.75rem;
    fill: var(--main-color);
    flex: none;
  }
  .logo-text {
    font-family: var(--logo-font);
    font-size: 2rem;
    line-height: 1;
    margin-top: -0.11em;
    transition: color 0.25s;
  }
  .logo:hover .logo-text {
    color: var(--text-color);
  }
  nav {
    display: flex;
    gap: 0.25rem;
    margin-right: auto;
  }
  nav a,
  .user {
    color: var(--sub-color);
    padding: 0.5rem;
    border-radius: var(--roundness);
    transition: color 0.125s;
  }
  nav a:hover,
  .user:hover {
    color: var(--text-color);
  }
  nav a.active,
  .user.active {
    color: var(--main-color);
  }
  .user {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  .user svg {
    width: 1.1rem;
    height: 1.1rem;
    fill: currentColor;
    flex: none;
  }
  .username {
    max-width: 10rem;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  main {
    min-width: 0;
  }
  @media (max-width: 900px) {
    header {
      flex-wrap: wrap;
    }
    .logo-text {
      display: none;
    }
  }
</style>
