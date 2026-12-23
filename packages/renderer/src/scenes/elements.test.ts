import type { HistoryPosition, HistoryScene } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { play } from './play';
import { On, Stage, type StageView } from './stage';

/** Characters of 2 by 3 m, and a degree is a meter from the middle: the tests think in meters. */
const VIEW: StageView = {
  cols: 100,
  rows: 60,
  wide: 2,
  tall: 3,
  base: [0, 0],
  project: (x, y) => [50 + x / 2, 30 - y / 3],
};
const played = (acts: HistoryScene['acts'], time: number, view = VIEW, still = false) => {
  const stage = new Stage();
  play(stage, view, { still: time, acts }, time, still);
  return stage;
};
/** Where the scene has characters that pass, in m from the middle. */
const places = (stage: Stage, passes: (i: number) => boolean) => {
  const found: [number, number][] = [];
  for (let i = 0; i < stage.cols * stage.rows; i++)
    if (stage.marks[i * 4 + 3] && passes(i))
      found.push([((i % 100) + 0.5) * 2 - 100, 90 - (Math.floor(i / 100) + 0.5) * 3]);
  return found;
};
const burning = (stage: Stage) => places(stage, (i) => !!(stage.rules[i]! & On.lit));
const wet = (stage: Stage) => places(stage, (i) => !!(stage.rules[i]! & On.water));

describe('fire', () => {
  const fire = { kind: 'fire', at: [0, 0], radius: 50, spread: 8, smoke: 0 } as const;

  it('starts at its place and reaches the edge after its spread', () => {
    const far = (time: number) =>
      Math.max(...burning(played([fire], time)).map(([x]) => Math.abs(x)));
    expect(far(1)).toBeLessThan(25);
    expect(far(10)).toBeGreaterThan(40);
  });

  it('keeps to an outline, but for the flames that leap up from it', () => {
    const ring: HistoryPosition[] = [
      [-20, -10],
      [20, -10],
      [20, 10],
      [-20, 10],
    ];
    const found = burning(played([{ ...fire, ring }], 12));
    expect(found.length).toBeGreaterThan(100);
    expect(Math.min(...found.map(([, y]) => y))).toBeGreaterThan(-12);
  });

  it('dies down toward its end', () => {
    const count = (time: number) => burning(played([{ ...fire, to: 14 }], time)).length;
    expect(count(13.9)).toBeLessThan(count(10) * 0.9);
  });

  it('stays where it burns on the ground while the map pans', () => {
    const shifted = { ...VIEW, base: [10, 0] as const, project: (x: number, y: number) => [40 + x / 2, 30 - y / 3] as const }; // prettier-ignore
    const [here, there] = [played([fire], 9), played([fire], 9, shifted)];
    for (let i = 10; i < 100; i++)
      expect(there.marks[(30 * 100 + i - 10) * 4 + 3]).toBe(here.marks[(30 * 100 + i) * 4 + 3]);
  });
});

describe('flood', () => {
  const along: HistoryPosition[] = [
    [60, 90],
    [60, -90],
  ];
  const flood = { kind: 'flood', along, reach: 90, seconds: 8 } as const;

  it('rises out of the river, spreads, and stays', () => {
    const [early, full, later] = [1, 8, 60].map((time) => wet(played([flood], time)).length);
    expect(early).toBeGreaterThan(0);
    expect(full).toBeGreaterThan(early! * 2);
    expect(Math.abs(later! - full!)).toBeLessThan(full! * 0.05);
  });

  it('never covers roofs', () => {
    const stage = played([flood], 9);
    expect(places(stage, (i) => !stage.rules[i] || !!(stage.rules[i] & On.roofs))).toEqual([]);
  });
});

describe('storm', () => {
  const storm = { kind: 'storm', strength: 1, toward: 250 } as const;

  it('drives more rain the stronger it is', () => {
    const drops = (strength: number) => places(played([{ ...storm, strength }], 3), () => true);
    expect(drops(1).length).toBeGreaterThan(drops(0.3).length * 2);
  });

  it('leaves its eye clear, wherever along the path that is', () => {
    const eye = { path: [[0, 0], [-60, 0]] as [HistoryPosition, HistoryPosition], radius: 100 }; // prettier-ignore
    const stage = played([{ ...storm, eye }], 60);
    const clouds = places(stage, () => true);
    expect(clouds.filter(([x, y]) => Math.hypot(x + 60, y) < 5)).toEqual([]);
    expect(clouds.length).toBeGreaterThan(1000);
  });
});

it('throws water from the hose to where it aims', () => {
  const hose = { kind: 'hose', path: [[-40, -20], [20, 0]] as [HistoryPosition, HistoryPosition] } as const; // prettier-ignore
  const reach = (time: number) => Math.max(...burning(played([hose], time)).map(([x]) => x));
  expect(reach(0.2)).toBeLessThan(-15);
  expect(reach(3)).toBeGreaterThan(10);
});
