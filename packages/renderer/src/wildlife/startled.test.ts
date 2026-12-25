import { expect, it } from 'vitest';
import type { Noise } from '../life/noise';
import { ACACIA, grown, MANGO, orchard, played, viewOf } from './orchard-testing';
import { placeAt } from './frog-testing';
import { Listening, type Sounding } from './listening';
import { STARTLED, Startled } from './startled';
import type { WildScene } from './scene';

/** Rows of mangoes, a hundred of them, to the east of where it bangs. */
const rows = grown(
  ...Array.from({ length: 100 }, (_, i) => [-55 + 11 * (i % 11), -36 + 8 * Math.floor(i / 11), 4, MANGO] as const), // prettier-ignore
);
const [lng, lat] = placeAt(-60, 0);
const horn: Noise = { kind: 'horn', lng, lat, reach: 130, loud: 1, passed: 0 };
const scene = viewOf(rows, 0.2, { sunAltitude: 40 });

/** The bang, and what follows. */
function bang(them: Startled, seconds: number, more: Partial<WildScene> = {}) {
  them.update({ ...scene, ...more, clock: 0, noises: [horn] });
  return played(them, { ...scene, ...more }, seconds);
}

it('sends birds up out of some trees, those near the noise first, and all are back soon after', () => {
  const them = new Startled();
  const { frames, cues, last } = bang(them, 14);
  const birds = frames.map(({ marks }) => marks.filter(({ glyph }) => glyph === 'v').length);
  expect(Math.max(...birds)).toBeGreaterThan(20);
  expect(Math.max(...birds)).toBeLessThanOrEqual(STARTLED.most);
  expect(cues.length).toBeGreaterThan(3);
  expect(cues[0]!.lng).toBeLessThan(cues.at(-1)!.lng);
  expect(last.touches).toBeUndefined();
});

it('moves every bird on by a little from frame to frame', () => {
  const { frames } = bang(new Startled(), 9);
  for (const [i, { marks }] of frames.entries()) {
    const was = i ? frames[i - 1]!.marks.filter(({ glyph }) => glyph === 'v') : [];
    if (was.length < 5) continue;
    const steps = marks
      .filter(({ glyph }) => glyph === 'v')
      .map(({ x, y }) => Math.min(...was.map((one) => Math.hypot(one.x - x, one.y - y))))
      .sort((a, b) => a - b);
    // Those of a tree that has just gone up are far off all the others.
    expect(steps[Math.floor(0.7 * steps.length)] ?? 0).toBeLessThan(6);
  }
});

it('has none without a bang, from afar, too far off, or right after the last one', () => {
  expect(played(new Startled(), scene, 3).frames.every(({ touches }) => !touches)).toBe(true);
  expect(bang(new Startled(), 3, { wide: 4 }).last.touches).toBeUndefined();
  const far = new Startled();
  far.update({ ...scene, clock: 0, noises: [{ ...horn, reach: 3 }] });
  expect(played(far, scene, 3).cues).toEqual([]);
  const again = new Startled();
  const { length } = bang(again, 3).cues;
  again.update({ ...scene, clock: 3.05, noises: [horn] });
  const more = played(again, scene, 3, 3.05).cues.length;
  expect(more).toBeLessThan(length);
});

it('leaves the birds of an old giant to it at dusk', () => {
  const giants = grown(
    ...Array.from({ length: 30 }, (_, i) => [-50 + 3 * i, 0, 14, ACACIA] as const),
  );
  const dusk = { trees: [giants], roosts: true, sunAltitude: 0, species: orchard };
  expect(bang(new Startled(), 4, dusk).cues).toEqual([]);
  expect(bang(new Startled(), 4, { ...dusk, sunAltitude: 40 }).cues.length).toBeGreaterThan(0);
});

it('tells every noise once', () => {
  const ears = new Listening();
  const none: Sounding = { clock: 0, bounds: [0, 0, 0.002, 0.002], shells: [], rockets: [], trains: [], agents: [] }; // prettier-ignore
  const at = [0.001, 0.001] as const;
  const strike = { id: 5, since: 1, far: 0.1, side: -0.5, thunder: 1, twice: false };
  const agent = {
    vehicle: 'truck',
    emoji: { id: 'a', subject: 'driver', mood: 'honk' },
    lng: 0,
    lat: 0,
  };
  const loud = {
    ...none,
    ...{ strike, shells: [{ id: 1, at }], rockets: [{ id: 1, at }] },
    trains: [{ id: 1, who: 1, lng: 0, lat: 0 }],
    agents: [agent, { ...agent, vehicle: 'car', emoji: { ...agent.emoji, id: 'b' } }],
  } as unknown as Sounding;
  expect(ears.hear(none)).toEqual([]);
  const first = ears.hear(loud);
  expect(first.map(({ kind }) => kind)).toEqual(['thunder', 'burst', 'burst', 'horn', 'horn']);
  // It came from the left, and has all but got here.
  expect(first[0]!.lng).toBeLessThan(0);
  expect(first[0]!.passed).toBeGreaterThan(200);
  expect(ears.hear(loud)).toEqual([]);
  ears.hear({ ...none, strike });
  expect(ears.hear({ ...loud })).toHaveLength(4);
});
