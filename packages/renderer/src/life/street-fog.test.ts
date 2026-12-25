import { expect, it } from 'vitest';
import { FOG_BANKS, mistAt } from './mist';
import { skyAnchor } from './sky';
import {
  blindAt,
  blindIn,
  fogAround,
  fogOver,
  STREET_BANKS,
  STREET_FOG,
  streetLow,
} from './street-fog';

const places = Array.from(
  { length: 400 },
  (_, i) => [(i % 20) * 60, Math.floor(i / 20) * 60] as const,
);
const share = (amount: number, blind = 0.5) =>
  places.filter((at) => blindAt(at, { amount, offset: [0, 0] }) > blind).length / places.length;

it('hides most streets on a thick morning, few on a thin one, and none in clear air', () => {
  expect(share(0.72)).toBeGreaterThan(0.6);
  expect(share(0.2)).toBeLessThan(0.2);
  expect(share(0, 0)).toBe(0);
});

it('lies in banks: how little is seen changes from place to place, and only gradually', () => {
  const along = Array.from({ length: 300 }, (_, i) =>
    blindAt([i, 40], { amount: 0.5, offset: [0, 0] }),
  );
  expect(Math.max(...along) - Math.min(...along)).toBeGreaterThan(0.4);
  for (let i = 1; i < along.length; i++)
    expect(Math.abs(along[i]! - along[i - 1]!)).toBeLessThan(0.12);
});

it('is as thick around a place as over the ground its sounds come from, not only right there', () => {
  const lies = { ...skyAnchor([0, 0, 0, 0]), amount: 0.5, offset: [0, 0] as const };
  const at = (m: number) => [m / 111_320, 0] as const;
  const walk = Array.from({ length: 200 }, (_, i) => {
    const place = at(i * 5);
    return [blindIn(lies, place), fogAround(lies, place)] as const;
  });
  const swing = (which: 0 | 1) =>
    walk.slice(1).reduce((sum, seen, i) => sum + Math.abs(seen[which] - walk[i]![which]), 0);
  expect(swing(1)).toBeLessThan(0.7 * swing(0));
  for (const [, around] of walk) expect(around).toBeLessThanOrEqual(1);
  expect(Math.max(...walk.map(([, around]) => around))).toBeGreaterThan(0.5);
  expect(fogAround({ ...lies, amount: 0 }, at(0))).toBe(0);
  expect(fogAround(undefined, at(0))).toBe(0);
});

it('clears in town before it does over the fields, and opens in holes that only grow', () => {
  const left = (amount: number, lowness: number) => {
    const { lay, low } = fogOver(amount, lowness);
    return places.filter((at) => mistAt(at, [0, 0], amount, lay, low) > 0).length / places.length;
  };
  expect(left(0.72, 0)).toBeGreaterThan(0.85 * left(0.72, 1));
  expect(left(0.2, 0)).toBeLessThan(0.75 * left(0.2, 1));
  expect(left(0.2, 0)).toBeGreaterThan(0.05);
  expect(left(0.04, 0)).toBe(0);
  for (const at of places) {
    let thick = Infinity;
    for (const amount of [0.72, 0.6, 0.4, 0.2, 0.1, 0.04]) {
      const now = mistAt(at, [0, 0], amount, STREET_BANKS, streetLow(amount));
      expect(now).toBeLessThan(thick);
      thick = now;
    }
  }
});

it('is the fields’ own amid them, and the drivers’ in town', () => {
  expect(fogOver(0.3, 1)).toEqual({ lay: FOG_BANKS, low: 1 });
  const { lay, low } = fogOver(0.3, 0);
  expect({ lay, low }).toEqual({ lay: STREET_BANKS, low: streetLow(0.3) });
  const [none, all] = STREET_FOG.blind;
  for (const at of places) {
    const blind = blindAt(at, { amount: 0.3, offset: [5, 9] });
    const thick = mistAt(at, [5, 9], 0.3, lay, low);
    expect(blind).toBeCloseTo(Math.max(0, Math.min(1, (thick - none) / (all - none))), 9);
  }
});
