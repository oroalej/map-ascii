import { beforeEach, expect, it, vi } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { skyAnchor, type Meters } from '../life/sky';
import { marksAt, patchFrom } from '../touch/testing';
import type { LiveTouch, Paints } from '../touch/touches';
import { type Lie, metersOf, placeOf } from './below';
import { PLACES } from './roof-places';
import { LOOSE, Roofs, workOf } from './roofs';
import { SHEET_PAINTS } from './sheet';
import type { SightScene } from './sights';

const anchor = skyAnchor([123, 13, 123.2, 13.2]);
const window = { at: [120, 80] as Meters, reach: [50, 34] as Meters };
/** Lawn with rows of houses, 12 m by 8 m, their ridges up the screen. */
const drawn = patchFrom(
  Array.from({ length: 70 }, (_, y) =>
    Array.from({ length: 104 }, (_, x) => (x % 26 < 12 && y % 23 < 8 ? '#' : 'g')).join(''),
  ),
);
const houseAt = (x: number, y: number) => [Math.floor((x + 52) / 26), Math.floor((y + 35) / 23)];
const lie: Lie = {
  ...window,
  serial: 1,
  patch: {
    ...drawn,
    featureAt: (x, y) =>
      drawn.kindAt(x, y) === 'building'
        ? { id: houseAt(x, y).join(), class: 'building', height: 4 }
        : null,
    slopeAt: (x, y) =>
      drawn.kindAt(x, y) === 'building'
        ? { paint: 0, across: (((x + 52) % 26) - 6) / 6 }
        : undefined,
  },
};
const place = (at: Meters) => placeOf(anchor, at);
const camera = { lng: place(window.at)[0], lat: place(window.at)[1], zoom: 19.5 };

const heard = vi.fn();
let roofs: Roofs;
let time: number;
let agents: VisibleAgent[];
beforeEach(() => {
  heard.mockClear();
  agents = [];
  time = 0;
  roofs = new Roofs({ lie, window }, 5, heard);
});
const step = (more: Partial<SightScene> = {}) => {
  time += 0.1;
  return roofs.step({
    ...{ now: time * 1000, time, dt: 0.1, camera, night: 0, lively: true, storm: true },
    // Its gusts go by at 18 m/s.
    ...{ wind: { from: 270, dir: [1, 0], strength: 1.5 }, gustOffset: [18 * time, 0], anchor },
    ...{ depth: () => 0, agents, roofPaints: () => [1, 0.2, 0.1] },
    ...more,
  } as SightScene);
};
/** Runs until `until`, or so many seconds, and returns what was drawn last. */
const run = (seconds: number, until: () => boolean = () => false, more?: Partial<SightScene>) => {
  let shown: readonly LiveTouch[] = [];
  for (const end = time + seconds; time < end && !until();) shown = step(more);
  return shown;
};
const sounds = () => heard.mock.calls.map(([sound]) => sound as string);
const glyphs = (shown: readonly LiveTouch[]) =>
  shown.flatMap((touch) => marksAt([touch], touch.age)).map(({ glyph }) => glyph).join(''); // prettier-ignore

it('takes one sheet in the first minutes, which flaps, tears off, flies and lands', () => {
  run(LOOSE.first[0] - 1);
  expect(heard).not.toHaveBeenCalled();
  run(70, () => heard.mock.calls.length > 0);
  const since = time;
  expect(since).toBeLessThan(LOOSE.first[1] + LOOSE.waits + 1);
  const [[, from]] = heard.mock.calls as [[string, [number, number]]];
  run(8);
  expect(sounds()).toEqual(['flaps', 'flaps', 'flaps', 'tears', 'lands']);
  const to = heard.mock.calls.at(-1)![1] as [number, number];
  const [a, b] = [metersOf(anchor, from), metersOf(anchor, to)];
  // With the wind, and down on open ground.
  expect(b[0] - a[0]).toBeGreaterThan(12);
  expect(Math.hypot(b[0] - a[0], b[1] - a[1])).toBeLessThan(36);
  expect(drawn.kindAt(b[0] - window.at[0], b[1] - window.at[1])).toBe('grass');
  // The next one takes its time.
  run(LOOSE.next[0] - 15);
  expect(sounds().filter((sound) => sound === 'tears')).toHaveLength(1);
});

it('never gets brighter more than twice in a second', () => {
  const { flaps, tears, speed } = LOOSE;
  /** How bright the sheet is, by the paint of most of it: a sheet's row, in one or another color. */
  const lightOf = (shown: readonly LiveTouch[]) => {
    let light = 0;
    for (const { id, draw } of shown)
      if ([3, 4].includes(id % 8))
        draw!({ wide: 0.7, tall: 1.2, mark: () => {}, art: (_: unknown, _a: number, _d: number, [paint]: Paints) => (light = Math.max(light, (paint >> 8) & 255)) } as never); // prettier-ignore
    return light;
  };
  for (let seed = 0; seed < 12; seed++) {
    heard.mockClear();
    roofs = new Roofs({ lie, window }, seed, heard);
    run(160, () => heard.mock.calls.length > 0);
    const rises: number[] = [];
    let was = lightOf(step());
    let rising = false;
    for (const end = time + tears + PLACES.far[1] / speed + 3; time < end;) {
      const light = lightOf(step());
      // From rust to dull to bright is once.
      if (light > was && !rising) rises.push(time);
      if (light !== was) rising = light > was;
      was = light;
    }
    expect(rises.length).toBeGreaterThan(flaps.length);
    for (let i = 2; i < rises.length; i++)
      expect(rises[i]! - rises[i - 2]!, `seed ${seed}`).toBeGreaterThan(0.95);
  }
});

it('leaves a hole, over which somebody unrolls a tarp with a stone on each corner', () => {
  // There is none until the sheet has lifted once.
  let first = step();
  while (!first.length) first = step();
  expect(glyphs([first[0]!])).toBe('');
  run(120, () => sounds().includes('lands'));
  const [hole] = step();
  expect(glyphs([hole!])).toMatch(/^[+-]+$/);
  // Nothing else comes off once the storm is over.
  const calm = { storm: false };
  run(LOOSE.climbs[0] - 6, undefined, calm);
  expect(step(calm)).toHaveLength(2);
  const shown = new Set<number>();
  for (let i = 0; i < 400; i++) shown.add(step(calm).length);
  // Each stone is heard as it is put down, over the hole.
  expect(sounds().slice(-5)).toEqual(['lands', ...Array<string>(4).fill('weighs')]);
  expect(heard.mock.calls.at(-1)![1]).toEqual(heard.mock.calls[0]![1]);
  // It is hard work at first, and well done at last; nobody is there before.
  const moods = heard.mock.calls.map(([, , mood]) => mood as string | undefined);
  expect(moods.slice(-4)).toEqual(['working', undefined, undefined, 'thumbs']);
  expect(moods.slice(0, -4).filter(Boolean)).toEqual([]);
  // They came with a ladder and have gone again.
  expect([...shown]).toEqual([2, 4]);
  const tarp = glyphs([step(calm)[0]!]);
  expect(tarp.match(/o/g)).toHaveLength(4);
  expect(tarp).toMatch(/^[o#%]+$/);
  // It fades from sight in the end, long after the sheet.
  expect(run(LOOSE.lies - 80, undefined, calm)).toHaveLength(2);
  expect(run(60, undefined, calm)).toHaveLength(1);
  expect(run(120, undefined, calm)).toEqual([]);
});

it('comes down where nobody is, on a roof if need be', () => {
  // Somebody every few meters.
  const crowd = Array.from({ length: 400 }, (_, i) => {
    const [lng, lat] = place([120 + ((i % 20) - 10) * 6, 80 + (Math.floor(i / 20) - 10) * 6]);
    return { kind: 'person', lng, lat } as VisibleAgent;
  });
  const lands = () => {
    heard.mockClear();
    roofs = new Roofs({ lie, window }, 5, heard);
    run(150, () => sounds().includes('lands'));
    const to = metersOf(anchor, heard.mock.calls.at(-1)![1] as [number, number]);
    return { to, on: drawn.kindAt(to[0] - window.at[0], to[1] - window.at[1]) };
  };
  agents = crowd.filter(({ lng }) => lng < camera.lng);
  const { to, on } = lands();
  expect(on).toBe('grass');
  for (const { lng, lat } of agents) {
    const [x, y] = metersOf(anchor, [lng, lat]);
    expect(Math.hypot(x - to[0], y - to[1])).toBeGreaterThan(LOOSE.clear - 1);
  }
  agents = crowd;
  expect(lands().on).toBe('building');
});

it('needs a storm, life and a closer look', () => {
  run(200, undefined, { storm: false });
  run(200, undefined, { lively: false });
  run(200, undefined, { camera: { ...camera, zoom: 17.8 } });
  expect(heard).not.toHaveBeenCalled();
});

it('has whoever mends it come over the roof, unroll, set the stones and go', () => {
  const stages = Array.from({ length: 80 }, (_, i) => workOf({ edge: 4 }, i / 4));
  const seen = stages.flatMap(({ doing }) => (doing ? [doing.stage] : []));
  expect([...new Set(seen)]).toEqual(['comes', 'weighs', 'unrolls', 'holds', 'goes']);
  expect(stages.at(-1)).toEqual({ unrolled: 1, stones: 4, doing: undefined });
  // Two hold its far end down before it is unrolled, and two the near one.
  for (const { unrolled, stones } of stages) {
    if (unrolled > LOOSE.ready) expect(stones).toBeGreaterThanOrEqual(2);
    if (stones > 2) expect(unrolled).toBe(1);
  }
});

it('has the roll come in their hands, and lie where they put it down', () => {
  run(120, () => sounds().includes('lands'));
  /** Where the blue of the tarp is: its first and last column, in characters. */
  const blueOf = (shown: readonly LiveTouch[]) => {
    const blue = marksAt(shown, 0).flatMap(({ color, across }) =>
      SHEET_PAINTS.tarp.slice(0, 2).includes(color as never) ? [across] : [],
    );
    return blue.length ? [Math.min(...blue), Math.max(...blue)] : undefined;
  };
  const seen: number[][] = [];
  run(30, () => {
    const now = blueOf(step()),
      was = seen.at(-1);
    // It never is in another place at once.
    if (now && was) for (const k of [0, 1]) expect(Math.abs(now[k]! - was[k]!)).toBeLessThan(1.2);
    if (now) seen.push(now);
    return false;
  });
  // It is one column, from the eave to the far side of the hole.
  const [first] = seen;
  expect(first![0]).toBe(first![1]);
  const laid = seen.find(([a, b]) => a !== b)!;
  expect(Math.abs(laid[0]! - first![0]!)).toBeGreaterThan(2);
});

it('can be drawn from as far out as it is to be seen, step for step', () => {
  // From one character for whoever mends it to a drawing of many.
  const widths = [1.7, 1, 0.6, 0.4, 0.3];
  const least = widths.map(() => Infinity);
  run(120, () => sounds().includes('lands'));
  for (let i = 0; i < 400; i++) {
    const shown = step();
    widths.forEach((wide, k) => {
      const mender = marksAt(shown.slice(2, 3), 0, { wide, tall: 1.8 * wide }).length;
      if (shown.length === 4) least[k] = Math.min(least[k]!, mender);
    });
  }
  expect(least.every((many) => many > 0 && many < Infinity)).toBe(true);
  expect(least[0]).toBeLessThan(least.at(-1)!);
});
