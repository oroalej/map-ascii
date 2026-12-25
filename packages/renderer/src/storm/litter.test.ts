import { beforeEach, expect, it, vi } from 'vitest';
import { carryGusts, gustAt } from '../life/gusts';
import { LampState } from '../life/lights';
import { skyAnchor, type Meters } from '../life/sky';
import { windAt, type WindNow } from '../life/wind';
import { patchFrom } from '../touch/testing';
import type { LiveTouch } from '../touch/touches';
import { metersOf, placeOf } from './below';
import { EDDY, Litter, LITTER, shareOf } from './litter';
import type { SightScene } from './sights';

const anchor = skyAnchor([123, 13, 123.2, 13.2]);
const window = { at: [120, 80] as Meters, reach: [36, 22] as Meters };
const ground = (letter: string) => patchFrom(Array.from({ length: 60 }, () => letter.repeat(90)));

let litter: Litter;
let time: number;
let offset: Meters;
let wind: WindNow;
let patch: ReturnType<typeof ground>;
beforeEach(() => {
  time = 0;
  offset = [0, 0];
});
const over = (letter: string, seed = 3) => {
  patch = ground(letter);
  litter = new Litter({ window, lie: { ...window, patch, serial: 1 } }, seed);
};
/** One frame on, a 20th of a second later. */
const step = (more: Partial<SightScene> = {}): readonly LiveTouch[] => {
  time += 0.05;
  wind = windAt(time, { from: 225, strength: 'storm' });
  offset = carryGusts(offset, wind, 0.05);
  return litter.step({
    ...{ now: time * 1000, time, dt: 0.05, night: 0, lively: true, storm: true },
    ...{ camera: { lng: 0, lat: 0, zoom: 19.5 }, wind, gustOffset: offset, anchor },
    fixtures: () => [],
    ...more,
  } as SightScene);
};
const run = (seconds: number, visit: (shown: readonly LiveTouch[]) => void) => {
  for (let i = 0; i < seconds * 20; i++) visit(step());
};
const flies = (leaf: LiveTouch) => (leaf as { lain?: number }).lain === undefined;
const spot = ({ at }: LiveTouch) => metersOf(anchor, at);

it('flies in the gusts with the wind, and lies down between them', () => {
  over('t');
  let [most, seen, gusty, along] = [0, 0, 0, 0];
  let before = new Map<number, Meters>();
  run(40, (shown) => {
    most = Math.max(most, shown.length);
    const now = new Map(shown.map((leaf) => [leaf.id, spot(leaf)]));
    for (const leaf of shown.filter(flies)) {
      const [at, was] = [now.get(leaf.id)!, before.get(leaf.id)];
      seen++;
      if (gustAt(at, offset, wind.dir) > LITTER.drops) gusty++;
      if (was) along += (at[0] - was[0]) * wind.dir[0] + (at[1] - was[1]) * wind.dir[1];
    }
    for (const leaf of shown.filter((leaf) => !flies(leaf))) {
      const [at, was] = [now.get(leaf.id)!, before.get(leaf.id)];
      if (was) expect(Math.hypot(at[0] - was[0], at[1] - was[1])).toBeLessThan(0.8);
    }
    before = now;
  });
  expect(most).toBeGreaterThan(60);
  expect(most).toBeLessThanOrEqual(LITTER.most + 10);
  expect(gusty / seen).toBeGreaterThan(0.7);
  // As fast as they should be, on the average of all that fly.
  expect(along / (seen * 0.05)).toBeGreaterThan(3);
  expect(along / (seen * 0.05)).toBeLessThan(9);
});

it('bends round a house, and is never thrown about', () => {
  // Houses all over, with streets between them.
  patch = patchFrom(
    Array.from({ length: 60 }, (_, y) =>
      Array.from({ length: 90 }, (_, x) => (x % 22 < 9 && y % 18 < 9 ? '#' : 't')).join(''),
    ),
  );
  litter = new Litter({ window, lie: { ...window, patch, serial: 1 } }, 3);
  const before = new Map<number, { at: Meters; v?: Meters }>();
  let [seen, thrown] = [0, 0];
  run(30, (shown) => {
    for (const leaf of shown) {
      const [at, was] = [spot(leaf), before.get(leaf.id)];
      const v: Meters | undefined = was && [(at[0] - was.at[0]) / 0.05, (at[1] - was.at[1]) / 0.05];
      if (v && was?.v) {
        seen++;
        // Hardly more than two thirds of what it could have at all.
        if (Math.hypot(v[0] - was.v[0], v[1] - was.v[1]) > 6) thrown++;
      }
      before.set(leaf.id, { at, ...(v && { v }) });
    }
  });
  expect(seen).toBeGreaterThan(5000);
  expect(thrown / seen).toBeLessThan(0.001);
});

it('goes from sight step by step wherever it comes down, in a crown too', () => {
  for (const letter of ['t', 'g', '.']) {
    over(letter);
    let before = new Map<number, { at: Meters; layer: string; inks: number[] }>();
    let gone = 0;
    run(40, (shown) => {
      const now: typeof before = new Map();
      for (const leaf of shown) {
        const inks = before.get(leaf.id)?.inks ?? [];
        leaf.draw!({ mark: (_: string, _a: number, _d: number, ink: number) => void (ink !== inks.at(-1) && inks.push(ink)) } as never); // prettier-ignore
        now.set(leaf.id, { at: spot(leaf), layer: leaf.layer, inks });
        // Under the leaves of a crown nobody would see it any more.
        if (letter === 't') expect(leaf.layer).toBe('over');
      }
      for (const [id, { at, inks }] of before) {
        if (now.has(id) || [0, 1].some((k) => Math.abs(at[k]! - window.at[k]!) > window.reach[k]!))
          continue;
        gone++;
        const [bright, , darkest] = inks.slice(-3);
        expect(darkest).toBeLessThan(bright!);
      }
      before = now;
    });
    expect(gone).toBeGreaterThan(10);
  }
});

it('goes round in a corner between houses, one leaf after the other', () => {
  // Houses with two wings, all over.
  patch = patchFrom(
    Array.from({ length: 60 }, (_, y) =>
      Array.from({ length: 90 }, (_, x) =>
        (x % 24 < 13 && y % 24 < 6) || (x % 24 < 6 && y % 24 < 13) ? '#' : '.',
      ).join(''),
    ),
  );
  litter = new Litter({ window, lie: { ...window, patch, serial: 1 } }, 3);
  const round = (leaf: LiveTouch) => !!(leaf as { eddy?: object }).eddy;
  let [most, before] = [0, new Set<number>()];
  run(60, (shown) => {
    const now = new Set(shown.filter(round).map(({ id }) => id));
    expect([...now].filter((id) => !before.has(id)).length).toBeLessThanOrEqual(EDDY.most);
    most = Math.max(most, now.size);
    before = now;
  });
  expect(most).toBeGreaterThanOrEqual(EDDY.leaves[0]);
});

it('takes little from a street, and nothing off roofs and water', () => {
  const most = (letter: string) => {
    over(letter);
    let most = 0;
    run(15, (shown) => (most = Math.max(most, shown.length)));
    return most;
  };
  expect(most('#')).toBe(0);
  expect(most('w')).toBe(0);
  expect(most('.')).toBeGreaterThan(5);
});

it('is dark at night but under a streetlight', () => {
  over('t');
  const at = placeOf(anchor, window.at);
  const lamp = { kind: 'streetlight', tip: at, state: LampState.working };
  const inks = { lit: new Set<number>(), unlit: new Set<number>() };
  for (let i = 0; i < 400; i++)
    for (const leaf of step({ night: 1, fixtures: () => [lamp] as never }).filter(flies)) {
      // It is dim as it goes up, too.
      if (leaf.age < LITTER.rises) continue;
      const [x, y] = spot(leaf);
      const lit = Math.hypot(x - window.at[0], y - window.at[1]) < LITTER.lamp;
      leaf.draw!({ mark: (_: string, _a: number, _d: number, ink: number) => inks[lit ? 'lit' : 'unlit'].add(ink) } as never); // prettier-ignore
    }
  expect(inks.lit.size).toBeGreaterThan(2);
  for (const ink of inks.unlit) expect(inks.lit.has(ink)).toBe(false);
});

it('has fewer in a gusty wind, none in a breeze or from afar, and stops with the storm', () => {
  const share = (storm: boolean, strength: number, zoom = 19) =>
    shareOf({ storm, wind: { from: 0, dir: [0, 1], strength }, camera: { lng: 0, lat: 0, zoom } });
  expect(share(true, 1.5)).toBe(1);
  expect(share(false, 1.2)).toBeCloseTo(LITTER.gusty);
  expect(share(false, 0.9)).toBe(0);
  expect(share(true, 1.5, 17.3)).toBe(0);
  over('t');
  run(20, () => {});
  let left: readonly LiveTouch[] = [];
  for (let i = 0; i < 20 * 40; i++) left = step({ storm: false, wind: { ...wind, strength: 0.7 } });
  expect(left).toEqual([]);
  // With Life off it is gone at once.
  run(20, (shown) => (left = shown));
  expect(left.length).toBeGreaterThan(0);
  expect(step({ lively: false })).toEqual([]);
});

it('looks at no more places from farther up than close by', () => {
  const kindAt = vi.fn(() => 'grass' as const);
  const wide = { at: window.at, reach: [450, 400] as Meters };
  const lie = { ...wide, patch: { ...ground('g'), kindAt }, serial: 1 };
  litter = new Litter({ window: wide, lie }, 3);
  step();
  const looks = kindAt.mock.calls.length / LITTER.places;
  expect(looks).toBeGreaterThan(0.9);
  expect(looks).toBeLessThan(1.1);
});
