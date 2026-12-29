<script lang="ts">
  import { onMount, untrack } from 'svelte';
  import { api, ApiError } from './lib/api';
  import { account, lastUser, OFFLINE, rememberUser } from './lib/account.svelte';
  import { clearSyncedCache, DRILLS, instrument, loadSynced, playable, setStatsDrill, STATS_DRILLS, synced } from './lib/settings.svelte';
  import { instrumentChanged } from './lib/audio/engine.svelte';
  import { activeTheme, applyTheme } from './lib/themes';
  import { startSync, stopSync, flush, clearGuestAttempts } from './lib/sync';
  import { fretboardAccountChanged, fretboardInstrumentChanged } from './lib/fretboard.svelte';
  import { chartsReset } from './lib/charts.svelte';
  import { chordsAccountChanged, chordsInstrumentChanged } from './lib/chords.svelte';
  import { intervalsAccountChanged, intervalsInstrumentChanged } from './lib/intervals.svelte';
  import { instrumentLock } from './lib/lock';
  import Login from './pages/Login.svelte';
  import AccountSettings from './pages/AccountSettings.svelte';
  import FretboardPage from './pages/FretboardPage.svelte';
  import Intervals from './pages/Intervals.svelte';
  import Chords from './pages/Chords.svelte';
  import ChartPage from './pages/ChartPage.svelte';
  import Stats from './pages/Stats.svelte';
  import Settings from './pages/Settings.svelte';
  import AudioStatus from './components/AudioStatus.svelte';
  import InstrumentSwitch from './components/InstrumentSwitch.svelte';
  import TunerToggle from './components/TunerToggle.svelte';
  import { PAGE_LABEL } from './lib/labels';

  /** The header lists the drills; settings has its own icon there. */
  const ROUTES = [...DRILLS, 'settings'] as const;
  /** Pages reached from the user menu: stats, account settings, and sign in. */
  const USER_ROUTES = ['account', 'account-settings', 'login'] as const;
  type Route = (typeof ROUTES)[number] | (typeof USER_ROUTES)[number];
  /** Old addresses that still work. */
  const ALIASES: Record<string, Route> = { practice: 'intervals', 'chord-tones': 'intervals', stats: 'account' };
  const isUserRoute = (r: Route) => (USER_ROUTES as readonly string[]).includes(r);

  const GEAR =
    'M13.9 3.1l.5 2.6a8 8 0 0 1 1.9 1.1l2.5-.9 1.9 3.3-2 1.7a8 8 0 0 1 0 2.2l2 1.7-1.9 3.3-2.5-.9a8 8 0 0 1-1.9 1.1l-.5 2.6h-3.8l-.5-2.6a8 8 0 0 1-1.9-1.1l-2.5.9-1.9-3.3 2-1.7a8 8 0 0 1 0-2.2l-2-1.7 1.9-3.3 2.5.9a8 8 0 0 1 1.9-1.1l.5-2.6zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z';

  let route = $state<Route>(readRoute());
  /** The page shown. On an instrument without the drill in the address: the first drill, until it is back. */
  let page = $derived<Route>(DRILLS.some((d) => d === route && !playable(d)) ? 'fretboard' : route);
  /** Where to go back to after signing in. */
  let returnTo = $state<Route>('fretboard');

  $effect(() => applyTheme(activeTheme(synced.settings)));

  // Stats opens on the drill last used.
  $effect(() => {
    const drill = STATS_DRILLS.find((d) => d === page);
    if (drill) setStatsDrill(drill);
  });

  // Switching instrument (here, on another device, or by turning one off) moves
  // the drills and the audio input over to it.
  let shownInstrument = instrument();
  $effect(() => {
    const inst = instrument();
    if (inst === shownInstrument) return;
    shownInstrument = inst;
    untrack(() => {
      fretboardInstrumentChanged();
      intervalsInstrumentChanged();
      chordsInstrumentChanged();
      chartsReset();
      void instrumentChanged();
    });
  });

  function readRoute(): Route {
    const raw = location.hash.replace(/^#\/?/, '');
    const r = (ALIASES[raw] ?? raw) as Route;
    return isUserRoute(r) || (ROUTES as readonly string[]).includes(r) ? r : 'fretboard';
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
    account.offline = false;
    rememberUser(username);
    clearGuestAttempts(); // a guest's answers never carry into an account
    startSync(username);
    try {
      await loadSynced(fromGuest);
    } catch {
      // keep cached settings
    }
    drillsAccountChanged();
  }

  function drillsAccountChanged() {
    fretboardAccountChanged();
    intervalsAccountChanged();
    chordsAccountChanged();
    chartsReset();
  }

  function signedOut() {
    stopSync();
    rememberUser(null);
    account.user = null;
    account.offline = false;
    drillsAccountChanged();
  }

  /** Who is signed in, or null for no one. Throws if the server can't say. */
  async function whoAmI(): Promise<string | null> {
    try {
      return (await api<{ username: string }>('GET', '/api/me')).username;
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) return null;
      throw e;
    }
  }

  async function firstCheck() {
    try {
      const username = await whoAmI();
      if (username) await signedIn(username);
      else rememberUser(null);
    } catch (e) {
      console.warn(e);
      // Not known to be signed out: carry on as whoever was here last.
      const username = lastUser();
      if (username) {
        account.user = username;
        account.offline = true;
        startSync(username);
        drillsAccountChanged();
      }
    } finally {
      account.checking = false;
      leaveLogin();
    }
  }

  /** Offline: ask again, and once the server answers send what was kept. A session being played is never cut short. */
  async function reconnect() {
    let username: string | null;
    try {
      username = await whoAmI();
    } catch {
      return;
    }
    if (!account.offline) return; // signed out meanwhile
    if (username === account.user) {
      await flush({ retry: true });
      if (!account.offline && !instrumentLock()) await loadSynced().catch(() => {});
    } else if (!instrumentLock()) {
      // Signed out, or in as someone else. What was kept waits for its own account.
      if (username) {
        account.checking = true;
        await signedIn(username);
        account.checking = false;
      } else signedOut();
    }
  }

  /** Between tries to reach the server: longer each time, up to a minute. */
  const RETRY_MS = [5_000, 10_000, 20_000, 40_000, 60_000];
  $effect(() => {
    if (!account.offline) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout>;
    let tries = 0;
    const wait = () => {
      timer = setTimeout(async () => {
        await reconnect();
        if (live) wait();
      }, RETRY_MS[Math.min(tries++, RETRY_MS.length - 1)]);
    };
    const now = () => void reconnect();
    wait();
    addEventListener('online', now);
    return () => {
      live = false;
      clearTimeout(timer);
      removeEventListener('online', now);
    };
  });

  async function loginDone(username: string) {
    await signedIn(username, true);
    // From the sign-in page, back where they were; a page that asked for an
    // account (account settings) just shows itself.
    if (route === 'login') go(returnTo);
  }

  /** Signed in, the sign-in page leads to the user's stats. */
  function leaveLogin() {
    if (route === 'login' && account.user) go('account');
  }

  /** Touch screens have no hover: a tap on the username opens and closes the menu. */
  let menuOpen = $state(false);
  let menuEl = $state<HTMLElement>();

  function userClick(e: MouseEvent) {
    if (account.user && matchMedia('(pointer: coarse)').matches) {
      e.preventDefault();
      menuOpen = !menuOpen;
    }
  }

  async function logout() {
    menuOpen = false;
    if (route === 'account' || route === 'account-settings') go('fretboard');
    await flush();
    await api('POST', '/api/logout').catch(() => {});
    clearSyncedCache();
    signedOut();
  }

  onMount(() => {
    const onHash = () => {
      const r = readRoute();
      if (r === 'login' && route !== 'login') returnTo = route;
      route = r;
      menuOpen = false;
      leaveLogin();
    };
    const onPointer = (e: PointerEvent) => {
      if (menuOpen && !menuEl?.contains(e.target as Node)) menuOpen = false;
    };
    addEventListener('hashchange', onHash);
    addEventListener('pointerdown', onPointer);
    void firstCheck();
    return () => {
      removeEventListener('hashchange', onHash);
      removeEventListener('pointerdown', onPointer);
    };
  });
</script>

<div class="app content-grid">
  <header>
    <a class="logo" href="#/fretboard" aria-label="Turtlepick home">
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path
          d="M19 3v11.5a3.5 3.5 0 1 1-2-3.163V7.3l-8 1.6v7.6A3.5 3.5 0 1 1 7 13.337V5.5a1 1 0 0 1 .804-.98l10-2A1 1 0 0 1 19 3z"
        />
      </svg>
      <span class="logo-text">turtlepick</span>
    </a>
    <nav>
      {#each DRILLS.filter(playable) as r}
        <a href={`#/${r}`} class:active={page === r} aria-current={page === r ? 'page' : undefined}>{PAGE_LABEL[r]}</a>
      {/each}
    </nav>
    <AudioStatus />
    <InstrumentSwitch />
    <a
      class="icon-button"
      class:active={route === 'settings'}
      href="#/settings"
      title={PAGE_LABEL.settings}
      aria-label={PAGE_LABEL.settings}
      aria-current={route === 'settings' ? 'page' : undefined}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={GEAR} /></svg>
    </a>
    <!-- Out here its window leaves the Start and Resume buttons in view. -->
    <TunerToggle />
    {#if !account.checking}
      <div class="user-wrap" class:open={menuOpen} bind:this={menuEl}>
        <a
          class="user"
          class:active={isUserRoute(route)}
          href={account.user ? '#/account' : '#/login'}
          aria-label={account.user ? `Account: ${account.user}` : 'Sign in'}
          title={account.user ?? undefined}
          onclick={userClick}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <circle cx="12" cy="7.5" r="4.5" />
            <path d="M3 21a9 7 0 0 1 18 0z" />
          </svg>
          {#if account.user}<span class="username">{account.user}</span>{/if}
        </a>
        {#if account.user}
          <div class="menu">
            <div class="menu-panel">
              <a class="menu-item" href="#/account" class:active={route === 'account'}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3h2v16h16v2H3zm17.3 3.3 1.4 1.4-6.2 6.2-3.5-3.5-3.8 3.8-1.4-1.4 5.2-5.2 3.5 3.5z" /></svg>
                User Stats
              </a>
              <a class="menu-item" href="#/account-settings" class:active={route === 'account-settings'}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d={GEAR} /></svg>
                Account Settings
              </a>
              <button class="menu-item" onclick={logout}>
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h9v-2H5V5h9z" /><path d="M16 7l5 5-5 5v-3.5H9v-3h7z" /></svg>
                Sign Out
              </button>
            </div>
          </div>
        {/if}
      </div>
    {/if}
  </header>
  <main>
    {#if account.offline}<p class="offline error" role="status">{OFFLINE}</p>{/if}
    {#key page}
      <div class="page-fade">
        {#if page === 'login'}
          {#if !account.user}<Login onSignedIn={loginDone} />{/if}
        {:else if page === 'account'}
          <Stats />
        {:else if page === 'account-settings'}
          {#if account.user}
            <AccountSettings />
          {:else if !account.checking}
            <Login onSignedIn={loginDone} />
          {/if}
        {:else if page === 'fretboard'}
          <FretboardPage />
        {:else if page === 'intervals'}
          <Intervals />
        {:else if page === 'chords'}
          <Chords />
        {:else if page === 'chart'}
          <ChartPage />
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
    gap: 0.5rem 0.75rem;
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
    /* The tools and the user button sit at the right. */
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
  /* The user menu: opens below the username on hover or keyboard focus, as on
     Monkeytype. The padding on top bridges the gap so the pointer can reach it. */
  .user-wrap {
    position: relative;
  }
  .menu {
    position: absolute;
    right: 0;
    top: 100%;
    z-index: 1000;
    padding-top: 0.75rem;
    font-size: 0.75rem;
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.125s;
  }
  .user-wrap:hover .menu,
  .user-wrap:has(:focus-visible) .menu,
  .user-wrap.open .menu {
    opacity: 1;
    pointer-events: auto;
  }
  .menu-panel {
    display: grid;
    background: var(--sub-alt-color);
    border-radius: var(--roundness);
    box-shadow: 0 0 0 6px var(--bg-color);
    overflow: hidden;
  }
  .menu-item {
    display: flex;
    align-items: center;
    justify-content: flex-start;
    gap: 0.5rem;
    padding: 0.5rem 0.75rem;
    white-space: nowrap;
    font-size: inherit;
    color: var(--text-color);
    background: transparent;
    border-radius: 0;
    line-height: 1.25;
  }
  .menu-item:hover {
    color: var(--bg-color);
    background: var(--text-color);
  }
  .menu-item.active {
    color: var(--main-color);
  }
  .menu-item.active:hover {
    color: var(--bg-color);
  }
  .menu-item svg {
    width: 1.25em;
    height: 1.25em;
    fill: currentColor;
    flex: none;
  }
  .username {
    max-width: 10rem;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  main {
    position: relative;
    min-width: 0;
  }
  /* In the gap under the header, so the page doesn't move. */
  .offline {
    position: absolute;
    inset: -1.6rem 0 auto;
    margin: 0;
    text-align: center;
    font-size: 0.85rem;
  }
  /* Room in the header for the audio bar and the Guitar | Bass switch. */
  @media (max-width: 1100px) {
    .logo-text {
      display: none;
    }
  }
  @media (max-width: 900px) {
    header {
      position: relative; /* the tuner's window hangs from it */
      flex-wrap: wrap;
    }
  }
</style>
