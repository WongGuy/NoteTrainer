<script lang="ts">
  import { api } from '../lib/api';

  let { onSignedIn, onCancel }: { onSignedIn: (username: string) => void; onCancel: () => void } = $props();

  let mode = $state<'login' | 'register'>('login');
  let username = $state('');
  let password = $state('');
  let busy = $state(false);
  let error = $state('');

  async function submit(e: SubmitEvent) {
    e.preventDefault();
    busy = true;
    error = '';
    try {
      const r = await api<{ username: string }>('POST', mode === 'login' ? '/api/login' : '/api/register', {
        username,
        password,
      });
      onSignedIn(r.username);
    } catch (err) {
      error = (err as Error).message;
    } finally {
      busy = false;
    }
  }
</script>

<div class="wrap">
  <form class="panel" onsubmit={submit}>
    <div class="brand">Note<span>Trainer</span></div>
    <p class="muted">Sign in to save your answers and see your stats on any computer.</p>
    <label>
      Username
      <input autocomplete="username" bind:value={username} required minlength="3" maxlength="32" />
    </label>
    <label>
      Password
      <input
        type="password"
        autocomplete={mode === 'login' ? 'current-password' : 'new-password'}
        bind:value={password}
        required
        minlength={mode === 'register' ? 8 : 1}
      />
    </label>
    {#if mode === 'register'}
      <p class="muted small">
        Usernames are 3–32 letters, numbers or underscores. Passwords need 8+ characters. There is no
        password reset, so keep it somewhere safe.
      </p>
    {/if}
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    <button class="primary" disabled={busy}>{mode === 'login' ? 'Sign in' : 'Create account'}</button>
    <button
      type="button"
      class="ghost"
      onclick={() => {
        mode = mode === 'login' ? 'register' : 'login';
        error = '';
      }}
    >
      {mode === 'login' ? 'New here? Create an account' : 'Have an account? Sign in'}
    </button>
    <button type="button" class="ghost" onclick={onCancel}>Continue as guest</button>
  </form>
</div>

<style>
  .wrap {
    min-height: 100vh;
    display: grid;
    place-items: center;
    padding: 1rem;
  }
  form {
    width: min(360px, 100%);
    display: flex;
    flex-direction: column;
    gap: 0.8rem;
    padding: 1.6rem;
  }
  .brand {
    font-weight: 700;
    font-size: 1.6rem;
    letter-spacing: -0.03em;
  }
  .brand span {
    color: var(--accent);
  }
  p {
    margin: 0;
  }
  .small {
    font-size: 0.85rem;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
    font-size: 0.9rem;
    color: var(--ink-2);
  }
</style>
