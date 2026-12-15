<script lang="ts">
  import { onMount } from 'svelte';
  import { audio, applyParams, defaultParams, startAudio, stopAudio } from '../lib/audio/engine.svelte';
  import { listBrowserInputs, type BrowserDevice } from '../lib/audio/browser';
  import { probeHelper, type HelperHello } from '../lib/audio/helper';
  import { PARAM_META, type DetectorParams, type ParamMeta } from '../lib/audio/params';
  import {
    inputKey,
    local,
    resetParams,
    setHelperPort,
    setInput,
    setParam,
    synced,
    updateSynced,
    type InputSelection,
  } from '../lib/settings.svelte';
  import Meter from '../components/Meter.svelte';
  import Scope from '../components/Scope.svelte';
  import { midiName } from '../../../shared/theory';
  import { AUTO_PAUSE_MAX_SEC, AUTO_PAUSE_MIN_SEC } from '../../../shared/types';

  let source = $state<'browser' | 'helper'>(local.input?.kind ?? 'browser');

  // Browser inputs
  let devices = $state<BrowserDevice[]>([]);
  let deviceId = $state(local.input?.kind === 'browser' ? local.input.deviceId : '');
  let channel = $state(local.input?.kind === 'browser' ? local.input.channel : 0);
  let needsPermission = $derived(devices.length > 0 && devices.every((d) => d.label.startsWith('Input ')));

  // Helper
  let port = $state(local.helperPort);
  let hello = $state<HelperHello | null>(null);
  let probing = $state(false);
  let probeError = $state('');
  let helperDevice = $state(local.input?.kind === 'helper' ? local.input.device : '');
  let helperChannel = $state(local.input?.kind === 'helper' ? local.input.channel : 0);
  let bufferSize = $state<number | null>(local.input?.kind === 'helper' ? local.input.bufferSize : null);

  let defaults = $state<DetectorParams | null>(null);

  async function refreshDevices(ask = false) {
    try {
      devices = await listBrowserInputs(ask);
      if (!devices.some((d) => d.deviceId === deviceId)) deviceId = devices[0]?.deviceId ?? '';
    } catch (e) {
      probeError = (e as Error).message;
    }
  }

  async function connectHelper() {
    probing = true;
    probeError = '';
    setHelperPort(port);
    hello = await probeHelper(port);
    probing = false;
    if (!hello) {
      probeError = `No helper answered on port ${port}. Is nt-helper.exe running?`;
    } else if (!hello.devices.some((d) => d.name === helperDevice)) {
      helperDevice = hello.devices[0]?.name ?? '';
      helperChannel = 0;
    }
  }

  let selectedHelperDevice = $derived(hello?.devices.find((d) => d.name === helperDevice));

  function chosen(): InputSelection | null {
    if (source === 'browser') {
      const d = devices.find((x) => x.deviceId === deviceId);
      return d ? { kind: 'browser', deviceId: d.deviceId, label: d.label, channel } : null;
    }
    return helperDevice ? { kind: 'helper', device: helperDevice, channel: helperChannel, bufferSize } : null;
  }

  async function useInput() {
    const sel = chosen();
    if (!sel) return;
    stopAudio();
    setInput(sel);
    await startAudio(sel);
  }

  let current = $derived(local.input);
  let overrides = $derived(local.params[inputKey(current)] ?? {});
  const value = (m: ParamMeta) => (overrides[m.key] ?? defaults?.[m.key] ?? 0) as number;

  function change(m: ParamMeta, v: number) {
    if (!Number.isFinite(v)) return;
    setParam(current, m.key, Math.min(m.max, Math.max(m.min, v)));
    void applyParams();
  }

  const meta = (key: ParamMeta['key']) => PARAM_META.find((m) => m.key === key)!;
  const gainMeta = meta('inputGainDb');
  const gateMeta = meta('gateDb');
  const onsetMeta = meta('onsetDb');

  function setA4(v: number) {
    if (!Number.isFinite(v) || v < 400 || v > 480) return;
    updateSynced({ a4Hz: v });
    void applyParams();
  }

  function setAutoPauseSec(v: number) {
    if (!Number.isFinite(v)) return;
    updateSynced({ autoPauseSec: Math.min(AUTO_PAUSE_MAX_SEC, Math.max(AUTO_PAUSE_MIN_SEC, Math.round(v))) });
  }

  const groups = ['Picks', 'Pitch', 'Range', 'Safety net'] as const;
  const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : null);

  onMount(() => {
    void defaultParams().then((d) => (defaults = d));
    void refreshDevices();
    const onChange = () => void refreshDevices();
    navigator.mediaDevices.addEventListener('devicechange', onChange);
    if (source === 'helper') void connectHelper();
    return () => navigator.mediaDevices.removeEventListener('devicechange', onChange);
  });
</script>

<div class="settings">
  <section class="panel">
    <h2>Input</h2>
    <div class="tabs" role="tablist">
      <button role="tab" aria-selected={source === 'browser'} class:sel={source === 'browser'} onclick={() => (source = 'browser')}>
        Browser audio
      </button>
      <button
        role="tab"
        aria-selected={source === 'helper'}
        class:sel={source === 'helper'}
        onclick={() => {
          source = 'helper';
          if (!hello) void connectHelper();
        }}
      >
        ASIO helper (Windows, lowest latency)
      </button>
    </div>

    {#if source === 'browser'}
      <div class="form">
        <label>
          Device
          <select bind:value={deviceId}>
            {#each devices as d}<option value={d.deviceId}>{d.label}</option>{/each}
          </select>
        </label>
        <label>
          Channel
          <select bind:value={channel}>
            <option value={0}>Left / 1st input of the pair</option>
            <option value={1}>Right / 2nd input of the pair</option>
          </select>
        </label>
        {#if needsPermission || devices.length === 0}
          <button onclick={() => refreshDevices(true)}>Allow microphone access to see device names</button>
        {/if}
      </div>
      <p class="muted small">
        Interfaces show up as stereo pairs (e.g. "Analogue 1 + 2"): pick the pair, then the side your guitar is on.
      </p>
    {:else}
      <div class="form">
        <label>
          Helper port
          <input type="number" bind:value={port} min="1024" max="65535" style="width: 7rem" />
        </label>
        <button onclick={connectHelper} disabled={probing}>{probing ? 'Connecting…' : hello ? 'Reconnect' : 'Connect'}</button>
        {#if hello}
          <span class="muted">Connected{hello.fake ? ' (fake test device)' : ''}</span>
        {/if}
      </div>
      {#if probeError}
        <p class="error">{probeError}</p>
        <p class="muted small">
          Download <code>nt-helper.exe</code> from the project's
          <a href="https://github.com/WongGuy/NoteTrainer/releases" target="_blank" rel="noopener">GitHub releases</a>
          and run it. Chrome will ask once whether this site may connect to apps on your computer: allow it.
        </p>
      {/if}
      {#if hello}
        <div class="form">
          <label>
            ASIO device
            <select bind:value={helperDevice} onchange={() => (helperChannel = 0)}>
              {#each hello.devices as d}<option value={d.name}>{d.name} ({d.inputs} in)</option>{/each}
            </select>
          </label>
          <label>
            Input
            <select bind:value={helperChannel}>
              {#each Array.from({ length: selectedHelperDevice?.inputs ?? 1 }, (_, i) => i) as i}
                <option value={i}>Input {i + 1}</option>
              {/each}
            </select>
          </label>
          <label>
            Buffer size
            <select bind:value={bufferSize}>
              <option value={null}>Driver setting</option>
              {#each [32, 48, 64, 96, 128, 256, 512] as b}
                {#if !selectedHelperDevice?.bufferSize || (b >= selectedHelperDevice.bufferSize.min && b <= selectedHelperDevice.bufferSize.max)}
                  <option value={b}>{b} frames</option>
                {/if}
              {/each}
            </select>
          </label>
        </div>
      {/if}
    {/if}
    <div class="form">
      <button class="primary" onclick={useInput} disabled={!chosen() || audio.status === 'starting'}>Use this input</button>
      {#if audio.status === 'running'}<button onclick={() => stopAudio()}>Stop audio</button>{/if}
    </div>
  </section>

  <section class="panel">
    <div class="head">
      <h2>Live</h2>
      <span class="muted small">What the detector hears. Play a few notes, then set the two dashed lines.</span>
    </div>
    {#if audio.status === 'running' && audio.info}
      <div class="live">
        <div class="levels">
          <Meter levelDb={audio.levelDb} gateDb={value(gateMeta)} width={260} />
          <p class="muted small num">Level {audio.levelDb.toFixed(0)} dBFS · yellow mark = noise gate</p>
          <div class="knob">
            <div class="kl">
              <span>{gainMeta.label}</span>
              {#if defaults && overrides.inputGainDb !== undefined && overrides.inputGainDb !== defaults.inputGainDb}
                <span class="changed" title={`Default ${defaults.inputGainDb}`}>changed</span>
              {/if}
            </div>
            <div class="slider">
              <input type="range" min={gainMeta.min} max={gainMeta.max} step={gainMeta.step} value={value(gainMeta)}
                oninput={(e) => change(gainMeta, Number(e.currentTarget.value))} aria-label={gainMeta.label} />
              <input type="number" min={gainMeta.min} max={gainMeta.max} step={gainMeta.step} value={value(gainMeta)}
                onchange={(e) => change(gainMeta, Number(e.currentTarget.value))} aria-label={`${gainMeta.label} value`} />
              <span class="unit">dB</span>
            </div>
            <p class="help">{gainMeta.help}</p>
          </div>
        </div>
        <dl class="num">
          <dt>Last note</dt>
          <dd>{audio.lastNote ? `${midiName(audio.lastNote.midi)} · ${audio.lastNote.freqHz.toFixed(1)} Hz` : '–'}</dd>
          <dt>Detector delay (pick → note)</dt>
          <dd>{median(audio.recentDetectMs)?.toFixed(1) ?? '–'} ms median</dd>
          <dt>Delivery to page</dt>
          <dd>{median(audio.recentDeliveryMs)?.toFixed(1) ?? '–'} ms median</dd>
          <dt>Input</dt>
          <dd>
            {audio.info.label} · {audio.info.sampleRate} Hz{audio.info.blockFrames ? ` · ${audio.info.blockFrames} frames` : ''}
            {audio.info.inputLatencyMs != null ? ` · input latency ${audio.info.inputLatencyMs.toFixed(1)} ms` : ''}
          </dd>
          {#if audio.info.kind === 'helper'}<dt>Dropouts</dt><dd>{audio.dropouts}</dd>{/if}
        </dl>
      </div>
      {#if defaults}
        <Scope
          sampleRate={audio.info.sampleRate}
          gateDb={value(gateMeta)}
          onsetDb={value(onsetMeta)}
          onGate={(v) => change(gateMeta, v)}
          onOnset={(v) => change(onsetMeta, v)}
        />
      {/if}
    {:else if audio.status === 'error'}
      <p class="error">{audio.error}</p>
    {:else}
      <p class="muted">Audio is off. Choose an input above.</p>
    {/if}
  </section>

  <section class="panel">
    <div class="head">
      <h2>Detection</h2>
      <span class="muted small">Saved on this computer for {current ? (current.kind === 'browser' ? current.label : current.device) : 'no input'}</span>
      <button class="ghost" onclick={() => { resetParams(current); void applyParams(); }}>Reset to defaults</button>
    </div>
    {#if defaults}
      {#each groups as g}
        <h3>{g}</h3>
        <div class="knobs">
          {#each PARAM_META.filter((m) => m.group === g) as m}
            {@const v = value(m)}
            {@const changed = overrides[m.key] !== undefined && overrides[m.key] !== defaults[m.key]}
            <div class="knob">
              <div class="kl">
                <span>{m.label}</span>
                {#if changed}<span class="changed" title={`Default ${defaults[m.key]}`}>changed</span>{/if}
              </div>
              {#if m.toggle}
                <label class="switch">
                  <input type="checkbox" checked={v >= 0.5} onchange={(e) => change(m, e.currentTarget.checked ? 1 : 0)} />
                  {v >= 0.5 ? 'On' : 'Off'}
                </label>
              {:else}
                <div class="slider">
                  <input type="range" min={m.min} max={m.max} step={m.step} value={v} oninput={(e) => change(m, Number(e.currentTarget.value))} aria-label={m.label} />
                  <input type="number" min={m.min} max={m.max} step={m.step} value={v} onchange={(e) => change(m, Number(e.currentTarget.value))} aria-label={`${m.label} value`} />
                  <span class="unit">{m.unit ?? ''}</span>
                </div>
              {/if}
              <p class="help">{m.help}</p>
            </div>
          {/each}
        </div>
      {/each}
    {:else}
      <p class="muted">Loading detector…</p>
    {/if}
  </section>
  <section class="panel">
    <div class="head">
      <h2>Tuning reference</h2>
      <span class="muted small">Follows your account</span>
    </div>
    <div class="form">
      <label>
        A4
        <input type="number" min="400" max="480" step="1" value={synced.settings.a4Hz} onchange={(e) => setA4(Number(e.currentTarget.value))} style="width: 6rem" />
      </label>
      <span class="muted">Hz</span>
      {#each [432, 438, 440, 442, 444] as a}
        <button class:sel={synced.settings.a4Hz === a} onclick={() => setA4(a)}>{a}</button>
      {/each}
    </div>
  </section>
  <section class="panel">
    <div class="head">
      <h2>Auto-pause</h2>
      <span class="muted small">Follows your account</span>
    </div>
    <div class="form">
      <label class="switch">
        <input type="checkbox" checked={synced.settings.autoPause} onchange={(e) => updateSynced({ autoPause: e.currentTarget.checked })} />
        Pause practice when no notes are played
      </label>
    </div>
    <div class="form">
      <label>
        Pause after
        <input
          type="number"
          min={AUTO_PAUSE_MIN_SEC}
          max={AUTO_PAUSE_MAX_SEC}
          step="1"
          value={synced.settings.autoPauseSec}
          disabled={!synced.settings.autoPause}
          onchange={(e) => setAutoPauseSec(Number(e.currentTarget.value))}
          style="width: 6rem"
        />
      </label>
      <span class="muted">seconds</span>
      {#each [5, 10, 15, 30] as s}
        <button class:sel={synced.settings.autoPauseSec === s} disabled={!synced.settings.autoPause} onclick={() => setAutoPauseSec(s)}>{s} s</button>
      {/each}
    </div>
    <p class="help">The answer that was waiting when the pause started counts as a timeout and is left out of your times.</p>
  </section>
</div>

<style>
  .settings {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }
  h2 {
    margin-bottom: 0.7rem;
  }
  h3 {
    margin: 1.1rem 0 0.5rem;
  }
  .head {
    display: flex;
    align-items: baseline;
    gap: 1rem;
  }
  .head button {
    margin-left: auto;
  }
  .tabs {
    display: flex;
    gap: 0.4rem;
    margin-bottom: 0.8rem;
  }
  .sel {
    background: var(--accent);
    color: #fff;
    border-color: transparent;
  }
  .form {
    display: flex;
    gap: 0.8rem;
    align-items: end;
    flex-wrap: wrap;
    margin: 0.6rem 0;
  }
  label {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.85rem;
    color: var(--ink-2);
  }
  .small {
    font-size: 0.85rem;
  }
  .live {
    display: grid;
    grid-template-columns: minmax(300px, 420px) 1fr;
    gap: 2rem;
    margin-bottom: 1rem;
  }
  .levels {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
  }
  .levels p {
    margin: 0;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.3rem 1rem;
    margin: 0;
  }
  dt {
    color: var(--ink-2);
  }
  dd {
    margin: 0;
  }
  .knobs {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: 0.8rem 1.6rem;
  }
  .knob {
    display: flex;
    flex-direction: column;
    gap: 0.3rem;
  }
  .kl {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    font-weight: 600;
  }
  .changed {
    font-size: 0.7rem;
    font-weight: 500;
    color: var(--warn);
    border: 1px solid currentColor;
    border-radius: 999px;
    padding: 0 0.4rem;
  }
  .slider {
    display: flex;
    gap: 0.5rem;
    align-items: center;
  }
  .slider input[type='range'] {
    flex: 1;
  }
  .slider input[type='number'] {
    width: 5.5rem;
  }
  .unit {
    width: 2.5rem;
    color: var(--ink-2);
    font-size: 0.8rem;
  }
  .switch {
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
    color: var(--ink);
  }
  .help {
    margin: 0;
    font-size: 0.8rem;
    color: var(--ink-2);
  }
</style>
