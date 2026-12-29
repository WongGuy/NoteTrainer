import { describe, expect, it } from 'vitest';
import { CHORD_PACKS, packShapes } from '../shared/chordShapes';
import { INSTRUMENTS } from '../shared/instruments';
import { Listener, makePlan } from '../tools/chord-recorder/plan';

const { tuning } = INSTRUMENTS.guitar;

describe('what a session asks for', () => {
  it('asks for every string of a chord once, most of them one by one', () => {
    const plan = makePlan(40, {}, tuning);
    expect(plan).toHaveLength(40);
    for (const { voicing, order } of plan) expect([...order].sort()).toEqual(voicing.notes.map((n) => n.string).sort());
    expect(plan.map((p) => p.style).join()).toBe([...Array(24).fill('one'), ...Array(8).fill('roll'), ...Array(8).fill('strum')].join());
  });

  it('starts with the shapes recorded least', () => {
    const ids = CHORD_PACKS.flatMap(packShapes).map((s) => s.id);
    const fresh = ids.slice(30, 50);
    const plan = makePlan(20, Object.fromEntries(ids.filter((id) => !fresh.includes(id)).map((id) => [id, 1])), tuning);
    expect(plan.map((p) => p.voicing.shape.id).sort()).toEqual([...fresh].sort());
  });
});

describe('when a chord has been played', () => {
  const NOISE = -80;

  it('is once every note was heard and nothing more comes', () => {
    const l = new Listener('one', 4, NOISE);
    [1000, 1600, 2200, 2800].forEach((t) => l.pick(t, -40, -25));
    expect(l.done(4000)).toBe(false);
    expect(l.done(4300)).toBe(true);
  });

  it('waits longer with notes missing, and for good with most of them missing', () => {
    const l = new Listener('one', 4, NOISE);
    l.pick(1000, -80, -25);
    expect(l.done(60_000)).toBe(false);
    l.pick(1600, -40, -25);
    expect(l.done(4000)).toBe(false);
    expect(l.done(4600)).toBe(true);
  });

  it('is not started by the hand moving', () => {
    const l = new Listener('strum', 4, NOISE);
    l.pick(1000, -80, -70); // a squeak barely above the noise
    l.pick(1200, -32, -30); // a touch on strings still ringing
    expect(l.done(60_000)).toBe(false);
    l.pick(2000, -40, -15);
    expect(l.done(3500)).toBe(true);
  });
});
