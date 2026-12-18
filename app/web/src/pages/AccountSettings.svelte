<script lang="ts">
  import { ai } from '../../../shared/ai';
  // Account settings, after Monkeytype's: each change re-asks for the password
  // in a popup.
  import { api } from '../lib/api';
  import { account, PASSWORDS_DIFFER } from '../lib/account.svelte';
  import { discardOutbox, startSync, stopSync } from '../lib/sync';
  import { forgetSyncedSettings, played, setPlayed } from '../lib/settings.svelte';
  import { fret } from '../lib/fretboard.svelte';
  import { INSTRUMENT_LABEL } from '../lib/instruments';
  import { INSTRUMENT_IDS, type InstrumentId } from '../../../shared/instruments';
  import SettingRow from '../components/SettingRow.svelte';
  import Modal from '../components/Modal.svelte';

  let pw = $state({ open: false, current: '', password: '', verify: '', busy: false, error: '', done: false });
  let reset = $state({ open: false, password: '', busy: false, error: '' });

  let locked = $derived(fret.phase === 'running');
  function toggleInstrument(id: InstrumentId) {
    const now = played();
    setPlayed(now.includes(id) ? now.filter((x) => x !== id) : INSTRUMENT_IDS.filter((x) => x === id || now.includes(x)));
  }

  function openPassword() {
    Object.assign(pw, { open: true, current: '', password: '', verify: '', error: '', done: false });
  }

  async function updatePassword(e: SubmitEvent) {
    e.preventDefault();
    if (pw.password !== pw.verify) {
      pw.error = PASSWORDS_DIFFER;
      return;
    }
    pw.busy = true;
    pw.error = '';
    try {
      await api('POST', '/api/account/password', { current: pw.current, password: pw.password });
      pw.open = false;
      pw.done = true;
    } catch (err) {
      pw.error = (err as Error).message;
    } finally {
      pw.busy = false;
    }
  }

  function openReset() {
    Object.assign(reset, { open: true, password: '', error: '' });
  }

  async function resetAccount(e: SubmitEvent) {
    e.preventDefault();
    const user = account.user;
    if (!user) return;
    reset.busy = true;
    reset.error = '';
    // Hold back unsent answers: they are about to be dropped.
    stopSync();
    try {
      await api('POST', '/api/account/reset', { password: reset.password });
    } catch (err) {
      startSync(user);
      reset.error = (err as Error).message;
      reset.busy = false;
      return;
    }
    discardOutbox(user);
    forgetSyncedSettings();
    location.reload();
  }
</script>

<div class="account-settings">
  <SettingRow title={ai('Instruments')}>
    {#snippet inputs()}
      <div class="opts" role="group" aria-label={ai('Instruments')} title={locked ? ai('Locked until fretboard session is ended') : undefined}>
        {#each INSTRUMENT_IDS as id}
          {@const on = played().includes(id)}
          {@const last = on && played().length === 1}
          <button aria-pressed={on} disabled={locked || last} title={last ? ai('At least one instrument') : undefined} onclick={() => toggleInstrument(id)}
            >{INSTRUMENT_LABEL[id]}</button
          >
        {/each}
      </div>
    {/snippet}
  </SettingRow>

  <SettingRow title={ai('Update Password')}>
    {#snippet description()}
      {#if pw.done}<span class="done">{ai('Password updated.')}</span>{/if}
    {/snippet}
    {#snippet inputs()}
      <button onclick={openPassword}>{ai('Update Password')}</button>
    {/snippet}
  </SettingRow>

  <SettingRow title={ai('Reset Account')}>
    {#snippet description()}
      {ai('Deletes all stats and settings.')}
      <span class="error">{ai("Can't be undone.")}</span>
    {/snippet}
    {#snippet inputs()}
      <button class="danger-fill" onclick={openReset}>{ai('Reset Account')}</button>
    {/snippet}
  </SettingRow>
</div>

<Modal bind:open={pw.open} title={ai('Update Password')}>
  <form onsubmit={updatePassword}>
    <input type="text" autocomplete="username" value={account.user} hidden readonly />
    <input
      aria-label={ai('Current password')}
      placeholder={ai('current password')}
      type="password"
      autocomplete="current-password"
      bind:value={pw.current}
      required
    />
    <input
      aria-label={ai('New password')}
      placeholder={ai('new password')}
      type="password"
      autocomplete="new-password"
      bind:value={pw.password}
      required
      minlength="8"
    />
    <input
      aria-label={ai('Confirm new password')}
      placeholder={ai('confirm new password')}
      type="password"
      autocomplete="new-password"
      bind:value={pw.verify}
      required
      minlength="8"
    />
    {#if pw.error}<p class="error" role="alert">{pw.error}</p>{/if}
    <button disabled={pw.busy}>{ai('Update')}</button>
  </form>
</Modal>

<Modal bind:open={reset.open} title={ai('Reset Account')}>
  <form onsubmit={resetAccount}>
    <input type="text" autocomplete="username" value={account.user} hidden readonly />
    <input
      aria-label={ai('Password')}
      placeholder={ai('password')}
      type="password"
      autocomplete="current-password"
      bind:value={reset.password}
      required
    />
    {#if reset.error}<p class="error" role="alert">{reset.error}</p>{/if}
    <button class="danger-fill" disabled={reset.busy}>{ai('Reset')}</button>
  </form>
</Modal>

<style>
  .account-settings {
    display: grid;
    gap: 2rem;
  }
  .done {
    color: var(--main-color);
  }
  .opts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(4.5rem, 1fr));
    gap: 0.5rem;
  }
  form {
    display: grid;
    gap: 0.5rem;
  }
  form button {
    margin-top: 0.5rem;
  }
  p {
    margin: 0;
  }
  .danger-fill {
    background: var(--error-color);
    color: var(--bg-color);
  }
  .danger-fill:hover {
    background: var(--text-color);
    color: var(--bg-color);
  }
</style>
