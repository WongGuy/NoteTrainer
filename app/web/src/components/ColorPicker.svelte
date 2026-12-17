<script lang="ts">
  // A color swatch that opens sliders, as hue / saturation / lightness or as
  // red / green / blue (the choice is remembered). Each slider's track shows
  // the colors it reaches from the current one.
  import { untrack } from 'svelte';
  import { fade } from 'svelte/transition';
  import { ai } from '../../../shared/ai';
  import { hexToHsl, hexToRgb, hslToHex, parseHex, rgbToHex, type Hsl, type Rgb255 } from '../lib/themes';
  import { local, setColorModel, type ColorModel } from '../lib/settings.svelte';

  let {
    value,
    label,
    onchange,
    align = 'right',
    hex = false,
  }: {
    value: string;
    label: string;
    onchange: (hex: string) => void;
    /** Which edge of the swatch the sliders line up with (center: under its middle). */
    align?: 'left' | 'center' | 'right';
    /** Show a hex field above the sliders. */
    hex?: boolean;
  } = $props();

  let open = $state(false);
  let hsl = $state<Hsl>(untrack(() => hexToHsl(value)));
  let rgb = $derived(hexToRgb(value));
  let root = $state<HTMLElement>();
  let swatch = $state<HTMLButtonElement>();

  // Follow changes made elsewhere (hex field, presets, RGB sliders). A grey has
  // no hue of its own, so the hue slider stays where it was.
  $effect(() => {
    const v = value;
    const cur = untrack(() => hsl);
    if (hslToHex(...cur) === v) return;
    const next = hexToHsl(v);
    if (next[1] === 0) next[0] = cur[0];
    hsl = next;
  });

  const stops = (n: number, f: (t: number) => string) =>
    `linear-gradient(to right, ${Array.from({ length: n }, (_, i) => f(i / (n - 1))).join(', ')})`;

  interface Channel {
    short: string;
    name: string;
    max: number;
    unit: string;
    get: () => number;
    set: (v: number) => void;
    track: () => string;
  }

  function setHsl(i: number, v: number) {
    const next = [...hsl] as Hsl;
    next[i] = v;
    hsl = next;
    onchange(hslToHex(...next));
  }
  function setRgb(i: number, v: number) {
    const next = [...rgb] as Rgb255;
    next[i] = v;
    onchange(rgbToHex(next));
  }
  /** A typed value: applied while typing when it's a whole number in range; clamped on Enter or leaving the field. */
  function typed(c: Channel, el: HTMLInputElement, commit: boolean) {
    const v = Math.round(Number(el.value));
    if (el.value.trim() === '' || !Number.isFinite(v)) {
      if (commit) el.value = String(Math.round(c.get()));
      return;
    }
    const clamped = Math.min(c.max, Math.max(0, v));
    if (clamped === v || commit) c.set(clamped);
    if (commit) el.value = String(clamped);
  }
  const rgbTrack = (i: number) => {
    const lo = [...rgb];
    const hi = [...rgb];
    lo[i] = 0;
    hi[i] = 255;
    return `linear-gradient(to right, rgb(${lo.join(' ')}), rgb(${hi.join(' ')}))`;
  };

  const CHANNELS: Record<ColorModel, Channel[]> = {
    hsl: [
      {
        short: ai('H'),
        name: ai('Hue'),
        max: 360,
        unit: '°',
        get: () => hsl[0],
        set: (v) => setHsl(0, v),
        track: () => stops(7, (t) => `hsl(${t * 360} ${hsl[1]}% ${hsl[2]}%)`),
      },
      {
        short: ai('S'),
        name: ai('Saturation'),
        max: 100,
        unit: '%',
        get: () => hsl[1],
        set: (v) => setHsl(1, v),
        track: () => stops(2, (t) => `hsl(${hsl[0]} ${t * 100}% ${hsl[2]}%)`),
      },
      {
        short: ai('L'),
        name: ai('Lightness'),
        max: 100,
        unit: '%',
        get: () => hsl[2],
        set: (v) => setHsl(2, v),
        track: () => stops(3, (t) => `hsl(${hsl[0]} ${hsl[1]}% ${t * 100}%)`),
      },
    ],
    rgb: [
      { short: ai('R'), name: ai('Red'), max: 255, unit: '', get: () => rgb[0], set: (v) => setRgb(0, v), track: () => rgbTrack(0) },
      { short: ai('G'), name: ai('Green'), max: 255, unit: '', get: () => rgb[1], set: (v) => setRgb(1, v), track: () => rgbTrack(1) },
      { short: ai('B'), name: ai('Blue'), max: 255, unit: '', get: () => rgb[2], set: (v) => setRgb(2, v), track: () => rgbTrack(2) },
    ],
  };
  const MODELS: { id: ColorModel; label: string }[] = [
    { id: 'hsl', label: ai('HSL') },
    { id: 'rgb', label: ai('RGB') },
  ];
</script>

<svelte:window
  onpointerdown={(e) => {
    if (open && root && !root.contains(e.target as Node)) open = false;
  }}
  onkeydown={(e) => {
    if (open && e.key === 'Escape') {
      open = false;
      swatch?.focus();
    }
  }}
/>

<div class="picker" bind:this={root}>
  <button
    class="swatch"
    bind:this={swatch}
    style:background={value}
    aria-label={label}
    aria-expanded={open}
    onclick={() => (open = !open)}
  ></button>
  {#if open}
    <div class="pop {align}" role="group" aria-label={label} transition:fade={{ duration: 100 }}>
      {#if hex}
        <input
          class="hex"
          type="text"
          value={value}
          maxlength="7"
          spellcheck="false"
          aria-label={ai(`${label} hex`)}
          oninput={(e) => {
            // Live only for a whole 6-digit code: "#abc" mid-typing isn't meant as #aabbcc.
            const t = e.currentTarget.value.trim();
            const h = /^#?[0-9a-f]{6}$/i.test(t) ? parseHex(t) : null;
            if (h && h !== value) onchange(h);
          }}
          onchange={(e) => {
            const h = parseHex(e.currentTarget.value);
            if (h && h !== value) onchange(h);
            e.currentTarget.value = h ?? value;
          }}
        />
      {/if}
      <div class="models">
        {#each MODELS as m}
          <button class:sel={local.colorModel === m.id} aria-pressed={local.colorModel === m.id} onclick={() => setColorModel(m.id)}
            >{m.label}</button
          >
        {/each}
      </div>
      {#each CHANNELS[local.colorModel] as c}
        <div class="row">
          <span class="k" aria-hidden="true">{c.short}</span>
          <input
            type="range"
            min="0"
            max={c.max}
            step="1"
            value={Math.round(c.get())}
            style:--track={c.track()}
            aria-label={c.name}
            oninput={(e) => c.set(+e.currentTarget.value)}
          />
          <span class="v">
            <input
              type="number"
              min="0"
              max={c.max}
              step="1"
              value={Math.round(c.get())}
              aria-label={c.name}
              oninput={(e) => typed(c, e.currentTarget, false)}
              onchange={(e) => typed(c, e.currentTarget, true)}
            />{#if c.unit}<span class="unit">{c.unit}</span>{/if}
          </span>
        </div>
      {/each}
    </div>
  {/if}
</div>

<style>
  .picker {
    position: relative;
    height: 100%;
  }
  /* Inline background beats the global button hover fill. */
  .swatch {
    width: 100%;
    height: 100%;
    min-height: 2.25rem;
    padding: 0;
    border: 1px solid var(--sub-alt-color);
    transition: box-shadow 0.125s;
  }
  .swatch:hover,
  .swatch[aria-expanded='true'] {
    box-shadow: 0 0 0 0.15rem var(--sub-color);
  }
  .pop {
    position: absolute;
    top: calc(100% + 0.6rem);
    right: 0;
    z-index: 10;
    width: min(18rem, 80vw);
    display: grid;
    gap: 0.9rem;
    padding: 1rem;
    border-radius: var(--roundness);
    background: var(--sub-alt-color);
    box-shadow: 0 0 0 6px var(--bg-color);
  }
  .pop.left {
    right: auto;
    left: 0;
  }
  .pop.center {
    right: auto;
    left: 50%;
    transform: translateX(-50%);
  }
  .hex {
    width: 100%;
    box-sizing: border-box;
    padding: 0.4em 0.6em;
    font-size: 0.9rem;
    background: var(--bg-color);
  }
  /* A bar of two choices, the chosen one in the main color. */
  .models {
    display: grid;
    grid-template-columns: 1fr 1fr;
    border-radius: var(--roundness);
    background: var(--bg-color);
  }
  .models button {
    background: transparent;
    color: var(--sub-color);
    font-size: 0.85rem;
    padding: 0.4em;
  }
  .models button:hover {
    background: transparent;
    color: var(--text-color);
  }
  .models button.sel {
    background: transparent;
    color: var(--main-color);
  }
  .row {
    display: grid;
    grid-template-columns: 1rem 1fr 4.5rem;
    gap: 0.75rem;
    align-items: center;
  }
  .k {
    color: var(--sub-color);
  }
  .v {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 0.15rem;
    font-size: 0.9rem;
  }
  .v input {
    width: 3.25rem;
    padding: 0.25em 0.4em;
    font-size: inherit;
    text-align: right;
    font-variant-numeric: tabular-nums;
    background: var(--bg-color);
    -moz-appearance: textfield;
    appearance: textfield;
  }
  .v input::-webkit-inner-spin-button,
  .v input::-webkit-outer-spin-button {
    -webkit-appearance: none;
    margin: 0;
  }
  .unit {
    width: 0.75rem;
    color: var(--sub-color);
  }
  input[type='range'] {
    -webkit-appearance: none;
    appearance: none;
    width: 100%;
    height: 0.75rem;
    margin: 0;
    border-radius: 999px;
    background: var(--track);
    cursor: pointer;
  }
  input[type='range']::-webkit-slider-thumb {
    -webkit-appearance: none;
    width: 1.1rem;
    height: 1.1rem;
    border-radius: 50%;
    background: transparent;
    border: 3px solid var(--text-color);
    box-shadow: 0 0 0 2px var(--bg-color);
  }
  input[type='range']::-moz-range-thumb {
    width: 1.1rem;
    height: 1.1rem;
    box-sizing: border-box;
    border-radius: 50%;
    background: transparent;
    border: 3px solid var(--text-color);
    box-shadow: 0 0 0 2px var(--bg-color);
  }
  input[type='range']::-moz-range-track {
    background: transparent;
  }
</style>
