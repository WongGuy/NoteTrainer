<script lang="ts">
  import { onMount } from 'svelte';
  import { api, ApiError } from './lib/api';
  import { account } from './lib/account.svelte';
  import { clearSyncedCache, loadSynced } from './lib/settings.svelte';
  import { startSync, stopSync, flush, clearGuestAttempts } from './lib/sync';
  import { accountChanged } from './lib/practice.svelte';
  import { fretboardAccountChanged } from './lib/fretboard.svelte';
  import Login from './pages/Login.svelte';
  import FretboardPage from './pages/FretboardPage.svelte';
  import ChordTones from './pages/ChordTones.svelte';
  import Tuner from './pages/Tuner.svelte';
  import Stats from './pages/Stats.svelte';
  import Settings from './pages/Settings.svelte';
  import AudioStatus from './components/AudioStatus.svelte';

  const ROUTES = ['fretboard', 'chord-tones', 'tuner', 'stats', 'settings'] as const;
  type Route = (typeof ROUTES)[number] | 'login';
  const LABELS: Record<(typeof ROUTES)[number], string> = {
    fretboard: 'Fretboard',
    'chord-tones': 'Chord Tones',
    tuner: 'Tuner',
    stats: 'Stats',
    settings: 'Settings',
  };
  /** Old addresses that still work. */
  const ALIASES: Record<string, Route> = { practice: 'chord-tones' };

  let route = $state<Route>(readRoute());
  /** Where to go back to after signing in or cancelling. */
  let returnTo = $state<Route>('fretboard');

  function readRoute(): Route {
    const raw = location.hash.replace(/^#\/?/, '');
    const r = (ALIASES[raw] ?? raw) as Route;
    return r === 'login' || (ROUTES as readonly string[]).includes(r) ? r : 'fretboard';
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
      if (r === 'login' && route !== 'login') returnTo = route;
      // Signed in already: the login page has nothing to offer.
      route = r === 'login' && account.user ? returnTo : r;
    };
    addEventListener('hashchange', onHash);
    api<{ username: string }>('GET', '/api/me')
      .then((r) => signedIn(r.username))
      .catch((e) => {
        if (!(e instanceof ApiError) || e.status !== 401) console.warn(e);
      })
      .finally(() => {
        account.checking = false;
        if (route === 'login' && account.user) go('fretboard');
      });
    return () => removeEventListener('hashchange', onHash);
  });
</script>

{#if route === 'login'}
  <Login onSignedIn={loginDone} onCancel={() => go(returnTo)} />
{:else}
  <header>
    <div class="brand">Note<span>Trainer</span></div>
    <nav>
      {#each ROUTES as r}
        <a href={`#/${r}`} class:active={route === r}>{LABELS[r]}</a>
      {/each}
    </nav>
    <AudioStatus />
    <div class="user">
      {#if account.user}
        <span class="muted">{account.user}</span>
        <button class="ghost" onclick={logout}>Sign out</button>
      {:else if !account.checking}
        <span class="muted" title="Stats last until you close this tab; sign in to keep them">Guest</span>
        <a class="signin" href="#/login">Sign in</a>
      {/if}
    </div>
  </header>
  <main>
    {#if route === 'fretboard'}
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
  </main>
{/if}

<style>
  .signin {
    background: var(--accent);
    color: #fff;
    font-weight: 600;
    text-decoration: none;
    padding: 0.45rem 0.9rem;
    border-radius: 8px;
  }
  .signin:hover {
    background: #4b9bf0;
  }
  header {
    display: flex;
    align-items: center;
    gap: 1.5rem;
    padding: 0.6rem 1.2rem;
    border-bottom: 1px solid var(--border);
    background: var(--surface);
    white-space: nowrap;
  }
  .brand {
    font-weight: 700;
    font-size: 1.1rem;
    letter-spacing: -0.02em;
  }
  .brand span {
    color: var(--accent);
  }
  nav {
    display: flex;
    gap: 0.25rem;
  }
  nav a {
    color: var(--ink-2);
    text-decoration: none;
    padding: 0.35rem 0.75rem;
    border-radius: 8px;
  }
  nav a:hover {
    color: var(--ink);
  }
  nav a.active {
    color: var(--ink);
    background: var(--surface-3);
  }
  .user {
    margin-left: auto;
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }
  main {
    max-width: 1200px;
    margin: 0 auto;
    padding: 1.2rem;
  }
</style>
