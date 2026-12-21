<script lang="ts">
  import { ai } from '../../../shared/ai';
  import { onMount, tick } from 'svelte';
  import { fade, slide } from 'svelte/transition';
  import SettingsSection from '../components/SettingsSection.svelte';
  import SettingRow from '../components/SettingRow.svelte';
  import { audio, applyParams, instrumentDefaults, startAudio, stopAudio } from '../lib/audio/engine.svelte';
  import { listBrowserInputs, type BrowserDevice } from '../lib/audio/browser';
  import { probeHelper, type HelperHello } from '../lib/audio/helper';
  import { PARAM_META, type DetectorParams, type ParamMeta } from '../lib/audio/params';
  import {
    bothInstruments,
    currentInput,
    inputKey,
    instrument,
    local,
    resetParams,
    setHelperPort,
    setInput,
    setCustomBoxes,
    setCustomHeat,
    setCustomTheme,
    setHeatmap,
    setParam,
    setTheme,
    synced,
    updateSynced,
    type InputSelection,
  } from '../lib/settings.svelte';
  import Meter from '../components/Meter.svelte';
  import { INSTRUMENT_LABEL } from '../lib/instruments';
  import Scope from '../components/Scope.svelte';
  import ThemePreview from '../components/ThemePreview.svelte';
  import ColorPicker from '../components/ColorPicker.svelte';
  import { midiName } from '../../../shared/theory';
  import { DEFAULT_THEME, HEAT_MAPS, THEME_COLOR_KEYS, THEME_IDS, type ThemeColorKey } from '../../../shared/types';
  import { THEMES, activeTheme, colorsOf, heatAt, heatCss, parseHex, pickedTheme, shareLink } from '../lib/themes';
  import { AUTO_PAUSE_MAX_SEC, AUTO_PAUSE_MIN_SEC } from '../../../shared/types';

  let inst = $derived(instrument());
  let source = $state<'browser' | 'helper'>(currentInput()?.kind ?? 'browser');

  // Browser inputs
  let devices = $state<BrowserDevice[]>([]);
  let deviceId = $state('');
  let channel = $state(0);
  let needsPermission = $derived(devices.length > 0 && devices.every((d) => !d.named));

  // Helper
  let port = $state(local.helperPort);
  let hello = $state<HelperHello | null>(null);
  let probing = $state(false);
  let probeError = $state('');
  let helperDevice = $state('');
  let helperChannel = $state(0);
  let bufferSize = $state<number | null>(null);

  let defaults = $state<DetectorParams | null>(null);

  /** Show an instrument's saved input in the form (each instrument has its own). */
  function fill(sel: InputSelection | null) {
    source = sel?.kind ?? source;
    deviceId = sel?.kind === 'browser' ? sel.deviceId : (devices[0]?.deviceId ?? '');
    channel = sel?.kind === 'browser' ? sel.channel : 0;
    if (sel?.kind === 'helper') {
      helperDevice = sel.device;
      helperChannel = sel.channel;
      bufferSize = sel.bufferSize;
    } else {
      helperDevice = hello?.devices[0]?.name ?? '';
      helperChannel = 0;
      bufferSize = null;
    }
  }
  fill(currentInput());

  // Switching instrument shows its input and its detection defaults.
  let filledFor = instrument();
  $effect(() => {
    const i = inst;
    void instrumentDefaults(i).then((d) => {
      if (instrument() === i) defaults = d;
    });
    if (i === filledFor) return;
    filledFor = i;
    fill(currentInput());
    if (source === 'helper' && !hello) void connectHelper();
  });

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
      probeError = ai(`No helper answered on port ${port}. Is nt-helper.exe running?`);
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

  let current = $derived(currentInput());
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

  let running = $derived(audio.status === 'running' && !!audio.info);
  let liveOpen = $state(true);

  function setA4(v: number) {
    if (!Number.isFinite(v) || v < 400 || v > 480) return;
    updateSynced({ a4Hz: v });
    void applyParams();
  }

  function setAutoPauseSec(v: number) {
    if (!Number.isFinite(v)) return;
    updateSynced({ autoPauseSec: Math.min(AUTO_PAUSE_MAX_SEC, Math.max(AUTO_PAUSE_MIN_SEC, Math.round(v))) });
  }

  // Custom theme
  const COLOR_LABEL: Record<ThemeColorKey, string> = {
    bg: ai('background'),
    main: ai('main'),
    caret: ai('caret'),
    sub: ai('sub'),
    subAlt: ai('sub alt'),
    text: ai('text'),
    error: ai('error'),
    good: ai('correct'),
  };
  // The colors in use: Custom starts from whatever theme was picked last.
  let custom = $derived(colorsOf(pickedTheme(synced.settings)));
  let customOn = $derived(synced.settings.theme === 'custom');
  let themeEl = $state<HTMLElement>();

  async function pickCustom() {
    if (!customOn) setCustomTheme(custom);
    await tick();
    revealBottom(themeEl);
  }

  /** Scroll just far enough to show the bottom of `el`, never past its top. */
  function revealBottom(el: HTMLElement | undefined) {
    if (!el) return;
    const margin = 32;
    const r = el.getBoundingClientRect();
    const over = r.bottom + margin - innerHeight;
    if (over <= 0) return;
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    scrollBy({ top: Math.min(over, Math.max(0, r.top - margin)), behavior: reduce ? 'auto' : 'smooth' });
  }
  let copied = $state(false);
  /** The link, shown when the clipboard can't be written. */
  let linkText = $state('');

  function setColor(k: ThemeColorKey, v: string) {
    setCustomTheme({ ...custom, [k]: v });
  }

  // Heatmap: the theme's, two or three colors of the user's (the middle one
  // can be off), or a matplotlib colormap.
  const HEAT_LABEL = { worst: ai('worst'), middle: ai('middle'), best: ai('best') };
  let heatChoice = $derived(synced.settings.heatmap ?? 'theme');
  let themeHeat = $derived(pickedTheme(synced.settings).heat);
  let heat = $derived(activeTheme(synced.settings).heat);
  let heatColors = $derived(heatChoice === 'custom' && 'colors' in heat ? heat.colors : null);
  let hasMiddle = $derived(heatColors?.length === 3);
  /** `n` colors that keep the heatmap looking as it does now. */
  const colorsLike = (n: number) => Array.from({ length: n }, (_, i) => heatAt(heat, i / (n - 1)));
  const setHeatColor = (i: number, v: string) => setCustomHeat(heatColors!.map((c, j) => (j === i ? v : c)));
  /** Custom starts from the heatmap in use. */
  const pickCustomHeat = () => heatChoice === 'custom' || setCustomHeat(colorsLike(3));

  async function copyLink() {
    const link = shareLink(custom);
    try {
      await navigator.clipboard.writeText(link);
      linkText = '';
      copied = true;
      setTimeout(() => (copied = false), 1500);
    } catch {
      linkText = link;
    }
  }

  // Quick nav, as on Monkeytype's settings page. Icon paths are Lucide's (ISC).
  const SECTIONS = [
    { id: 'group_input', title: ai('Input'), icon: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3', perInstrument: true },
    { id: 'group_live', title: ai('Live'), icon: 'M22 12h-4l-3 9L9 3l-3 9H2', perInstrument: true },
    { id: 'group_detection', title: ai('Detection'), icon: 'M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4', perInstrument: true },
    { id: 'group_practice', title: ai('Practice'), icon: 'M9 18V5l12-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM21 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z' },
    { id: 'group_appearance', title: 'Appearance', icon: 'M12 22a10 10 0 1 1 10-10c0 2.2-1.8 3-3.5 3H16a2 2 0 0 0-1.5 3.3c.4.5.5 1 .5 1.5 0 1.2-1.3 2.2-3 2.2zM13.5 6.5h.01M17.5 10.5h.01M8.5 7.5h.01M6.5 12.5h.01' },
  ];
  /** Input, Live and Detection are per instrument: named for it when both are played ("Bass Input"). */
  const title = (id: string) => {
    const s = SECTIONS.find((x) => x.id === id)!;
    return 'perInstrument' in s && bothInstruments() ? `${INSTRUMENT_LABEL[inst]} ${s.title}` : s.title;
  };
  const jump = (id: string) => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' });

  const groups: [ParamMeta['group'], string][] = [
    ['Picks', ai('Picks')],
    ['Pitch', ai('Pitch')],
    ['Range', ai('Range')],
    ['Safety net', ai('Safety net')],
  ];
  const median = (v: number[]) => (v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : null);

  onMount(() => {
    void refreshDevices();
    const onChange = () => void refreshDevices();
    navigator.mediaDevices.addEventListener('devicechange', onChange);
    if (source === 'helper') void connectHelper();
    return () => navigator.mediaDevices.removeEventListener('devicechange', onChange);
  });
</script>

{#snippet changedTag(m: ParamMeta)}
  {#if defaults && overrides[m.key] !== undefined && overrides[m.key] !== defaults[m.key]}
    <span class="changed" title={ai(`Default ${defaults[m.key]}`)}>{ai('changed')}</span>
  {/if}
{/snippet}

{#snippet colorRow(label: string, v: string, set: (v: string) => void)}
  <div class="color">
    <span>{label}</span>
    <input
      type="text"
      value={v}
      maxlength="7"
      spellcheck="false"
      aria-label={ai(`${label} hex`)}
      onchange={(e) => {
        const h = parseHex(e.currentTarget.value);
        if (h) set(h);
        e.currentTarget.value = h ?? v;
      }}
    />
    <ColorPicker value={v} {label} onchange={set} />
  </div>
{/snippet}

{#snippet slider(m: ParamMeta)}
  {@const v = value(m)}
  <div class="slider">
    <input type="range" min={m.min} max={m.max} step={m.step} value={v} oninput={(e) => change(m, Number(e.currentTarget.value))} aria-label={m.label} />
    <input type="number" min={m.min} max={m.max} step={m.step} value={v} onchange={(e) => change(m, Number(e.currentTarget.value))} aria-label={ai(`${m.label} value`)} />
    <span class="unit">{m.unit ?? ''}</span>
  </div>
{/snippet}

<div class="settings">
  <div class="quick-nav">
    {#each SECTIONS as s}
      <button class="ghost" onclick={() => jump(s.id)}>
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d={s.icon} /></svg>
        {title(s.id)}
      </button>
    {/each}
  </div>

  <div>
    <SettingsSection id="group_input" title={title('group_input')}>
      <SettingRow title={ai('Source')}>
        {#snippet inputs()}
          <div class="opts">
            <button aria-pressed={source === 'browser'} onclick={() => (source = 'browser')}>{ai('Browser audio')}</button>
            <button
              aria-pressed={source === 'helper'}
              onclick={() => {
                source = 'helper';
                if (!hello) void connectHelper();
              }}
            >
              {ai('ASIO helper (Windows, lowest latency)')}
            </button>
          </div>
        {/snippet}
      </SettingRow>

      {#if source === 'browser'}
        <SettingRow
          title={ai('Device')}
          description={ai(`Interfaces show up as stereo pairs (e.g. "Analogue 1 + 2"): pick the pair, then the side your ${INSTRUMENT_LABEL[inst].toLowerCase()} is on.`)}
        >
          {#snippet inputs()}
            <select bind:value={deviceId} aria-label={ai('Device')}>
              {#each devices as d}<option value={d.deviceId}>{d.label}</option>{/each}
            </select>
            {#if needsPermission || devices.length === 0}
              <button onclick={() => refreshDevices(true)}>{ai('Allow microphone access to see device names')}</button>
            {/if}
          {/snippet}
        </SettingRow>
        <SettingRow title={ai('Channel')}>
          {#snippet inputs()}
            <select bind:value={channel} aria-label={ai('Channel')}>
              <option value={0}>{ai('Left / 1st input of the pair')}</option>
              <option value={1}>{ai('Right / 2nd input of the pair')}</option>
            </select>
          {/snippet}
        </SettingRow>
      {:else}
        <SettingRow title={ai('Helper port')}>
          {#snippet description()}
            {#if probeError}
              <p class="error">{probeError}</p>
              <p class="muted">
                {ai('Download')} <code>nt-helper.exe</code> {ai("from the project's")}
                <a href="https://github.com/WongGuy/NoteTrainer/releases" target="_blank" rel="noopener">{ai('GitHub releases')}</a>
                {ai('and run it. Chrome will ask once whether this site may connect to apps on your computer: allow it.')}
              </p>
            {:else if hello}
              <span class="muted">{ai('Connected')}{hello.fake ? ai(' (fake test device)') : ''}</span>
            {/if}
          {/snippet}
          {#snippet inputs()}
            <div class="pair">
              <input type="number" bind:value={port} min="1024" max="65535" aria-label={ai('Helper port')} />
              <button onclick={connectHelper} disabled={probing}>{probing ? ai('Connecting…') : hello ? ai('Reconnect') : ai('Connect')}</button>
            </div>
          {/snippet}
        </SettingRow>
        {#if hello}
          <SettingRow title={ai('ASIO device')}>
            {#snippet inputs()}
              <select bind:value={helperDevice} onchange={() => (helperChannel = 0)} aria-label={ai('ASIO device')}>
                {#each hello!.devices as d}<option value={d.name}>{ai(`${d.name} (${d.inputs} in)`)}</option>{/each}
              </select>
            {/snippet}
          </SettingRow>
          <SettingRow title={ai('Input')}>
            {#snippet inputs()}
              <select bind:value={helperChannel} aria-label={ai('Input')}>
                {#each Array.from({ length: selectedHelperDevice?.inputs ?? 1 }, (_, i) => i) as i}
                  <option value={i}>{ai(`Input ${i + 1}`)}</option>
                {/each}
              </select>
            {/snippet}
          </SettingRow>
          <SettingRow title={ai('Buffer size')}>
            {#snippet inputs()}
              <select bind:value={bufferSize} aria-label={ai('Buffer size')}>
                <option value={null}>{ai('Driver setting')}</option>
                {#each [32, 48, 64, 96, 128, 256, 512] as b}
                  {#if !selectedHelperDevice?.bufferSize || (b >= selectedHelperDevice.bufferSize.min && b <= selectedHelperDevice.bufferSize.max)}
                    <option value={b}>{ai(`${b} frames`)}</option>
                  {/if}
                {/each}
              </select>
            {/snippet}
          </SettingRow>
        {/if}
      {/if}

      <SettingRow>
        {#snippet inputs()}
          <div class="opts">
            <button class="primary" onclick={useInput} disabled={!chosen() || audio.status === 'starting'}>{ai('Use this input')}</button>
            {#if audio.status === 'running'}<button onclick={() => stopAudio()}>{ai('Stop audio')}</button>{/if}
          </div>
        {/snippet}
      </SettingRow>
    </SettingsSection>

    <!-- One box for Live and Detection, so the readout can stay on screen while
         the detection settings scroll under it. -->
    <div>
      <SettingsSection id="group_live" title={title('group_live')} bind:open={liveOpen} flush={running}>
        {#if running}
          {#each [gainMeta, gateMeta] as m}
            <SettingRow title={m.label} description={m.help}>
              {#snippet badge()}{@render changedTag(m)}{/snippet}
              {#snippet inputs()}{@render slider(m)}{/snippet}
            </SettingRow>
          {/each}
          <SettingRow description={ai('What the detector hears. Play a few notes, then set the two dashed lines.')} />
        {:else if audio.status === 'error'}
          <p class="error">{audio.error}</p>
        {:else}
          <p class="muted">{ai('Audio is off. Choose an input above.')}</p>
        {/if}
      </SettingsSection>
      {#if running && liveOpen}
        <div class="live-readout" transition:slide={{ duration: 125 }}>
          <div class="live">
            <div class="levels">
              <Meter levelDb={audio.levelDb} gateDb={value(gateMeta)} width={260} />
              <p class="muted num">{ai(`Level ${audio.levelDb.toFixed(0)} dBFS · yellow mark = noise gate`)}</p>
            </div>
            <dl class="num">
              <dt>{ai('Last note')}</dt>
              <dd>{audio.lastNote ? `${midiName(audio.lastNote.midi)} · ${audio.lastNote.freqHz.toFixed(1)} Hz` : '–'}</dd>
              <dt>{ai('Detector delay (pick → note)')}</dt>
              <dd>{ai(`${median(audio.recentDetectMs)?.toFixed(1) ?? '–'} ms median`)}</dd>
              <dt>{ai('Delivery to page')}</dt>
              <dd>{ai(`${median(audio.recentDeliveryMs)?.toFixed(1) ?? '–'} ms median`)}</dd>
              <dt>{ai('Input')}</dt>
              <dd>
                {audio.info!.label} · {audio.info!.sampleRate} Hz{audio.info!.blockFrames ? ai(` · ${audio.info!.blockFrames} frames`) : ''}
                {audio.info!.inputLatencyMs != null ? ai(` · input latency ${audio.info!.inputLatencyMs.toFixed(1)} ms`) : ''}
              </dd>
              {#if audio.info!.kind === 'helper'}<dt>{ai('Dropouts')}</dt><dd>{audio.dropouts}</dd>{/if}
            </dl>
          </div>
          {#if defaults}
            <Scope
              sampleRate={audio.info?.sampleRate ?? 0}
              gateDb={value(gateMeta)}
              onsetDb={value(onsetMeta)}
              onGate={(v) => change(gateMeta, v)}
              onOnset={(v) => change(onsetMeta, v)}
            />
          {/if}
        </div>
      {/if}

      <SettingsSection id="group_detection" title={title('group_detection')}>
        <SettingRow title={ai('Reset to defaults')}>
          {#snippet description()}
            {ai('Saved on this computer for')} {current ? (current.kind === 'browser' ? current.label : current.device) : ai('no input')}
          {/snippet}
          {#snippet inputs()}
            <button onclick={() => { resetParams(current); void applyParams(); }}>{ai('Reset to defaults')}</button>
          {/snippet}
        </SettingRow>
        {#if defaults}
          {#each groups as [g, label]}
            <h4 class="subgroup">{label}</h4>
            {#each PARAM_META.filter((m) => m.group === g) as m}
              <SettingRow title={m.label} description={m.help}>
                {#snippet badge()}{@render changedTag(m)}{/snippet}
                {#snippet inputs()}
                  {#if m.toggle}
                    {@const on = value(m) >= 0.5}
                    <div class="opts">
                      <button aria-pressed={!on} onclick={() => change(m, 0)}>{ai('Off')}</button>
                      <button aria-pressed={on} onclick={() => change(m, 1)}>{ai('On')}</button>
                    </div>
                  {:else}
                    {@render slider(m)}
                  {/if}
                {/snippet}
              </SettingRow>
            {/each}
          {/each}
        {:else}
          <p class="muted">{ai('Loading detector…')}</p>
        {/if}
      </SettingsSection>
    </div>

    <SettingsSection id="group_practice" title={title('group_practice')}>
      <SettingRow title={ai('Tuning reference')} description={ai('Follows your account')}>
        {#snippet inputs()}
          <div class="opts">
            {#each [432, 438, 440, 442, 444] as a}
              <button aria-pressed={synced.settings.a4Hz === a} onclick={() => setA4(a)}>{a}</button>
            {/each}
          </div>
          <div class="pair">
            <input type="number" min="400" max="480" step="1" value={synced.settings.a4Hz} onchange={(e) => setA4(Number(e.currentTarget.value))} aria-label="A4" />
            <span class="unit">Hz</span>
          </div>
        {/snippet}
      </SettingRow>
      <SettingRow title={ai('Auto-pause')} description={ai('Pause practice when no notes are played')}>
        {#snippet inputs()}
          <div class="opts">
            <button aria-pressed={!synced.settings.autoPause} onclick={() => updateSynced({ autoPause: false })}>{ai('Off')}</button>
            <button aria-pressed={synced.settings.autoPause} onclick={() => updateSynced({ autoPause: true })}>{ai('On')}</button>
          </div>
        {/snippet}
      </SettingRow>
      <SettingRow
        title={ai('Pause after')}
        description={ai('The answer that was waiting when the pause started counts as a timeout and is left out of your times.')}
      >
        {#snippet inputs()}
          <div class="opts">
            {#each [5, 10, 15, 30] as s}
              <button aria-pressed={synced.settings.autoPauseSec === s} disabled={!synced.settings.autoPause} onclick={() => setAutoPauseSec(s)}>{s} s</button>
            {/each}
          </div>
          <div class="pair">
            <input
              type="number"
              min={AUTO_PAUSE_MIN_SEC}
              max={AUTO_PAUSE_MAX_SEC}
              step="1"
              value={synced.settings.autoPauseSec}
              disabled={!synced.settings.autoPause}
              onchange={(e) => setAutoPauseSec(Number(e.currentTarget.value))}
              aria-label={ai('Pause after')}
            />
            <span class="unit">{ai('seconds')}</span>
          </div>
        {/snippet}
      </SettingRow>
      <SettingRow title="Enable Custom Fretboard Box">
        {#snippet inputs()}
          <div class="opts">
            <button aria-pressed={!synced.settings.customBoxes} onclick={() => setCustomBoxes(false)}>{ai('Off')}</button>
            <button aria-pressed={!!synced.settings.customBoxes} onclick={() => setCustomBoxes(true)}>{ai('On')}</button>
          </div>
        {/snippet}
      </SettingRow>
    </SettingsSection>

    <SettingsSection id="group_appearance" title={title('group_appearance')}>
      <div bind:this={themeEl}>
        <SettingRow title={ai('Theme')} description={ai('Follows your account')}>
          {#snippet full()}
            <div class="theme-preview"><ThemePreview /></div>
            <div class="themes" role="group" aria-label={ai('Theme')}>
              {#each THEME_IDS as id}
                {@const t = THEMES[id]}
                {@const on = (synced.settings.theme ?? DEFAULT_THEME) === id}
                <button
                  class="theme"
                  class:on
                  aria-pressed={on}
                  style:--t-bg={t.bg}
                  style:--t-main={t.main}
                  style:--t-sub={t.sub}
                  style:--t-text={t.text}
                  onclick={() => setTheme(id)}
                >
                  <span class="theme-name">{t.name}</span>
                  <span class="bubbles" aria-hidden="true"><i style:background={t.main}></i><i style:background={t.sub}></i><i style:background={t.text}></i></span>
                </button>
              {/each}
              <button
                class="theme custom"
                class:on={customOn}
                aria-pressed={customOn}
                style:--t-bg={custom.bg}
                style:--t-main={custom.main}
                style:--t-sub={custom.sub}
                style:--t-text={custom.text}
                onclick={pickCustom}
              >
                <span class="theme-name">{ai('Custom')}</span>
                <span class="bubbles" aria-hidden="true"><i style:background={custom.main}></i><i style:background={custom.sub}></i><i style:background={custom.text}></i></span>
              </button>
            </div>
            {#if customOn}
              <div class="editor" in:fade={{ duration: 125 }}>
                <div class="colors">
                  {#each THEME_COLOR_KEYS as k}
                    {@render colorRow(COLOR_LABEL[k], custom[k], (v) => setColor(k, v))}
                  {/each}
                </div>
                <div class="actions">
                  <div class="opts" role="group" aria-label={ai('Load preset')}>
                    {#each THEME_IDS as id}
                      <button onclick={() => setCustomTheme(colorsOf(THEMES[id]))}>{THEMES[id].name}</button>
                    {/each}
                  </div>
                  <button onclick={copyLink}>{copied ? ai('Copied') : ai('Copy Link')}</button>
                </div>
                {#if linkText}
                  <!-- svelte-ignore a11y_autofocus -->
                  <input class="link" readonly value={linkText} aria-label={ai('Theme link')} autofocus onfocus={(e) => e.currentTarget.select()} />
                {/if}
              </div>
            {/if}
          {/snippet}
        </SettingRow>
      </div>
      <SettingRow title="Heatmap">
        {#snippet full()}
          <div class="heat" class:room-for-custom={!heatColors}>
            <div class="opts" role="group" aria-label="Heatmap">
              <button aria-pressed={heatChoice === 'theme'} onclick={() => setHeatmap('theme')}>
                Match Theme<i class="ramp" style:background={heatCss(themeHeat)}></i>
              </button>
              <button aria-pressed={heatChoice === 'custom'} onclick={pickCustomHeat}>
                Custom<i class="ramp" style:background={heatCss(heatColors ? heat : { colors: colorsLike(3) })}></i>
              </button>
              {#each HEAT_MAPS as m}
                <button aria-pressed={heatChoice === m} onclick={() => setHeatmap(m)}>
                  {m}<i class="ramp" style:background={heatCss({ map: m })}></i>
                </button>
              {/each}
            </div>
            {#if heatColors}
              {@const last = heatColors.length - 1}
              <div class="heat-custom" in:fade={{ duration: 125 }}>
                <div class="heat-bar">
                  <span class="strip" style:background={heatCss(heat, 17)}></span>
                  <div class="end">
                    <ColorPicker value={heatColors[0]} label={HEAT_LABEL.worst} align="left" hex onchange={(v) => setHeatColor(0, v)} />
                  </div>
                  <div class="mid">
                    {#if hasMiddle}
                      <ColorPicker value={heatColors[1]} label={HEAT_LABEL.middle} align="center" hex onchange={(v) => setHeatColor(1, v)} />
                    {:else}
                      <span class="off"></span>
                    {/if}
                  </div>
                  <div class="end">
                    <ColorPicker value={heatColors[last]} label={HEAT_LABEL.best} hex onchange={(v) => setHeatColor(last, v)} />
                  </div>
                </div>
                <label class="check">
                  <input
                    type="checkbox"
                    role="switch"
                    class="switch"
                    checked={hasMiddle}
                    onchange={(e) => setCustomHeat(e.currentTarget.checked ? colorsLike(3) : [heatColors[0], heatColors[last]])}
                  />
                  {ai('Middle')}
                </label>
              </div>
            {/if}
          </div>
        {/snippet}
      </SettingRow>
    </SettingsSection>
  </div>
</div>

<style>
  .settings {
    display: grid;
    align-content: start;
    gap: 2rem;
  }

  /* Monkeytype's quick nav: one sub-alt bar of text buttons. */
  .quick-nav {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
    width: 100%;
    margin: 0 auto;
    background: var(--sub-alt-color);
    border-radius: var(--roundness);
    font-size: 0.75em;
  }
  .quick-nav button {
    padding: 0.75rem;
  }
  .quick-nav button:first-child {
    padding-left: 1.5rem;
  }
  .quick-nav button:last-child {
    padding-right: 1.5rem;
  }
  @media (min-width: 1024px) {
    .quick-nav {
      display: block;
      width: max-content;
    }
  }
  svg {
    width: 1em;
    height: 1em;
    fill: none;
    stroke: currentColor;
    stroke-width: 2.5;
    stroke-linecap: round;
    stroke-linejoin: round;
  }

  /* A set of choices: equal buttons that fill the column. */
  .opts {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(4.5rem, 1fr));
    gap: 0.5rem;
  }
  select {
    width: 100%;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr auto;
    gap: 0.5rem;
    align-items: center;
  }
  .pair input {
    min-width: 0;
  }
  .unit {
    min-width: 2.5rem;
    color: var(--sub-color);
    font-size: 0.8rem;
  }
  .slider {
    display: grid;
    grid-template-columns: 1fr 5.5rem auto;
    gap: 0.5rem;
    align-items: center;
  }
  .slider input[type='range'] {
    width: 100%;
  }
  .changed {
    font-size: 0.7rem;
    color: var(--main-color);
    border: 1px solid currentColor;
    border-radius: 999px;
    padding: 0 0.4rem;
  }
  .subgroup {
    margin: 0;
    font-weight: 400;
    font-size: 1.5rem;
    color: var(--sub-color);
  }
  p {
    margin: 0 0 0.5rem;
  }

  /* Stays at the top of the screen while the detection settings scroll under
     it, when the screen is tall enough to leave room for them. Margins: the
     gap between settings above, a section's end space below. */
  .live-readout {
    margin-block: 2rem 6rem;
    background: var(--bg-color);
  }
  @media (min-height: 760px) {
    .live-readout {
      position: sticky;
      top: 0;
      z-index: 1;
      padding-block: 1rem;
      margin-block: 1rem 5rem;
    }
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
    font-size: 0.85rem;
  }
  dl {
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 0.3rem 1rem;
    margin: 0;
  }
  dt {
    color: var(--sub-color);
  }
  dd {
    margin: 0;
  }

  /* Theme buttons wear their own theme's colors (doubled class: beats the
     global button and pressed styles), ringed in its main color when picked. */
  .theme-preview {
    margin-top: 0.5rem;
  }
  .themes {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr));
    gap: 0.5rem;
    margin-top: 1rem;
  }
  .theme.theme {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    padding: 0.5rem 0.25rem;
    background: var(--t-bg);
    color: var(--t-main);
    box-shadow: 0 0 0 0.25rem transparent;
    transition:
      color 0.125s,
      box-shadow 0.125s;
  }
  .theme.theme:hover,
  .theme.theme.on {
    background: var(--t-bg);
    color: var(--t-main);
    box-shadow: 0 0 0 0.25rem var(--t-main);
  }
  /* Custom wears the current colors inverted, so it doesn't vanish into the
     page when the page is wearing those same colors. */
  .theme.theme.custom,
  .theme.theme.custom:hover,
  .theme.theme.custom.on {
    background: var(--t-main);
    color: var(--t-bg);
  }
  .theme.theme.custom:hover,
  .theme.theme.custom.on {
    box-shadow:
      0 0 0 0.15rem var(--bg-color),
      0 0 0 0.4rem var(--t-main);
  }
  .theme-name {
    grid-column: 2;
  }
  .bubbles {
    grid-column: 3;
    justify-self: end;
    display: flex;
    gap: 0.25rem;
    margin-right: 0.25rem;
    padding: 0.25rem;
    border-radius: 999px;
    background: var(--t-bg);
    opacity: 0;
    transition: opacity 0.125s;
  }
  .theme:hover .bubbles,
  .theme.on .bubbles {
    opacity: 1;
  }
  .bubbles i {
    width: 0.75rem;
    height: 0.75rem;
    border-radius: 50%;
  }

  /* Custom colors: label, hex, swatch; two columns from tablet width up. */
  .editor {
    display: grid;
    gap: 1rem;
    margin-top: 1.5rem;
  }
  .colors {
    display: grid;
    grid-template-columns: 1fr;
    gap: 1rem 2rem;
  }
  @media (min-width: 768px) {
    .colors {
      grid-template-columns: 1fr 1fr;
    }
  }
  .color {
    display: grid;
    grid-template-columns: 1fr 1fr 2.5rem;
    gap: 0.5rem;
    align-items: center;
  }
  .color input[type='text'] {
    width: 100%;
  }
  /* Heatmap is the last setting. Room below it for an open color picker, and
     for the custom colors before Custom is picked, so the page doesn't grow
     (and need scrolling) when either opens. */
  .heat {
    display: grid;
    gap: 1rem;
    padding-bottom: 14rem;
  }
  .heat.room-for-custom {
    padding-bottom: calc(14rem + 1rem + 4.3rem);
  }
  /* Buttons as wide as their names, sharing out the rest of the row. */
  .heat .opts {
    display: flex;
    flex-wrap: wrap;
  }
  .heat .opts button {
    flex: 1 1 auto;
    flex-direction: column;
    gap: 0.35em;
    white-space: nowrap;
  }
  .ramp {
    display: block;
    width: 100%;
    height: 0.35rem;
    border-radius: 999px;
  }
  /* Custom heatmap: the whole gradient, with its colors' squares at the ends and middle. */
  .heat-custom {
    display: grid;
    justify-items: center;
    gap: 0.75rem;
  }
  .heat-bar {
    position: relative;
    display: grid;
    grid-template-columns: 2.25rem 1fr 2.25rem;
    align-items: center;
    width: 100%;
  }
  /* The gradient runs behind the squares, through their middles. */
  .strip {
    position: absolute;
    inset: 50% 0 auto;
    height: 1rem;
    transform: translateY(-50%);
    border-radius: 999px;
  }
  .heat-bar > div {
    position: relative;
    width: 2.25rem;
    height: 2.25rem;
  }
  .heat-bar .mid {
    justify-self: center;
  }
  .heat-bar :global(.swatch) {
    box-sizing: border-box;
    height: 2.25rem;
    min-height: 0;
    box-shadow: 0 0 0 0.15rem var(--bg-color);
  }
  .heat-bar :global(.swatch:hover),
  .heat-bar :global(.swatch[aria-expanded='true']) {
    box-shadow:
      0 0 0 0.15rem var(--bg-color),
      0 0 0 0.3rem var(--sub-color);
  }
  .off {
    display: block;
    height: 100%;
    box-sizing: border-box;
    border: 2px dashed var(--sub-color);
    border-radius: var(--roundness);
  }
  /* An on/off switch drawn over a checkbox (as on the fretboard page). */
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-size: 0.85rem;
    color: var(--sub-color);
    cursor: pointer;
  }
  .switch {
    appearance: none;
    position: relative;
    flex: none;
    width: 2rem;
    height: 1.1rem;
    margin: 0;
    padding: 0;
    border-radius: 999px;
    background: var(--sub-alt-color);
    cursor: pointer;
    transition: background 0.125s;
  }
  .switch::before {
    content: '';
    position: absolute;
    top: 0.15rem;
    left: 0.15rem;
    width: 0.8rem;
    height: 0.8rem;
    border-radius: 50%;
    background: var(--sub-color);
    transition:
      transform 0.125s,
      background 0.125s;
  }
  .switch:checked {
    background: var(--main-color);
  }
  .switch:checked::before {
    transform: translateX(0.9rem);
    background: var(--bg-color);
  }
  .actions {
    display: grid;
    grid-template-columns: 3fr 1fr;
    gap: 0.5rem;
  }
  @media (max-width: 640px) {
    .actions {
      grid-template-columns: 1fr;
    }
  }
  .link {
    width: 100%;
  }
</style>
