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
    // Its coals are still there at its end, but they glow no more.
    const glows = (time: number) =>
      played([{ ...fire, to: 14 }], time).marks.reduce((sum, value, i) => sum + (i % 4 ? 0 : value), 0); // prettier-ignore
    expect(glows(13.9)).toBeLessThan(glows(10) * 0.7);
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

  it('breaks on the houses in its way', () => {
    const houses: HistoryPosition[][] = [
      [
        [20, -10],
        [40, -10],
        [40, 10],
        [20, 10],
      ],
    ];
    const bright = (acts: HistoryScene['acts']) => {
      const stage = played(acts, 12);
      return places(stage, (i) => stage.marks[i * 4 + 2]! > 160).filter(([x, y]) => x > 14 && x < 46 && y > 8 && y < 20).length; // prettier-ignore
    };
    expect(bright([{ ...flood, houses }])).toBeGreaterThan(bright([flood]) + 3);
  });

  it('never covers roofs', () => {
    const stage = played([flood], 9);
    expect(places(stage, (i) => !stage.rules[i] || !!(stage.rules[i] & On.roofs))).toEqual([]);
  });
});

describe('storm', () => {
  const winds = (strength: number, toward = 250) => [{ from: 0, toward, strength }];

  it('drives more rain the stronger it is', () => {
    const drops = (strength: number) => places(played([{ kind: 'storm', winds: winds(strength) }], 3), () => true); // prettier-ignore
    expect(drops(1).length).toBeGreaterThan(drops(0.3).length * 1.5);
  });

  it('darkens the town, and lets the sun out once it hardly blows', () => {
    const act = { kind: 'storm', winds: [...winds(1), { from: 6, toward: 250, strength: 0.02 }] } as const; // prettier-ignore
    const lit = (time: number) => played([act], time).light.reduce((sum, value) => sum + value, 0);
    expect(lit(12)).toBeGreaterThan(lit(5) * 1.2);
  });

  it('stays where it is on the ground while the map pans', () => {
    const act = { kind: 'storm', winds: winds(1) } as const;
    const shifted = { ...VIEW, base: [10, 0] as const, project: (x: number, y: number) => [40 + x / 2, 30 - y / 3] as const }; // prettier-ignore
    const [here, there] = [played([act], 4), played([act], 4, shifted)];
    const same = Array.from({ length: 80 }, (_, i) => i + 10).filter((i) => there.marks[(30 * 100 + i - 10) * 4 + 3] === here.marks[(30 * 100 + i) * 4 + 3]); // prettier-ignore
    expect(same.length).toBeGreaterThan(70);
  });
});

describe('unroofing', () => {
  const rings: HistoryPosition[][] = [
    [
      [-20, -12],
      [20, -12],
      [20, 12],
      [-20, 12],
    ],
  ];
  // It blows to the left, so the right side is the one it takes hold of.
  const act = { kind: 'unroofing', rings, whole: 1, seconds: 6, winds: [{ from: 0, toward: 270, strength: 1 }] } as const; // prettier-ignore
  const bare = (time: number) => places(played([act], time), (i) => i >= 0);
  const roofs = (stage: Stage) => places(stage, (i) => stage.rules[i] === On.roofs);

  it('lays a roof bare from its windward side on, and no more than that roof', () => {
    const counts = [2, 6, 10, 14, 30].map((time) => roofs(played([act], time)).length);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts.at(-1)).toBeGreaterThan(100);
    const all = roofs(played([act], 30));
    expect(Math.max(...all.map(([x, y]) => Math.max(Math.abs(x) - 20, Math.abs(y) - 12)))).toBeLessThan(0); // prettier-ignore
  });

  it('blows the sheets away with the wind, and leaves them there', () => {
    const [later, latest] = [bare(40), bare(60)];
    expect(later).toEqual(latest);
    const away = later.filter(([x]) => Math.abs(x) > 24);
    expect(away.length).toBeGreaterThan(3);
    expect(away.every(([x]) => x < 0)).toBe(true);
  });
});

it('throws water from the hose to where it aims', () => {
  const hose = { kind: 'hose', path: [[-40, -20], [20, 0]] as [HistoryPosition, HistoryPosition] } as const; // prettier-ignore
  const reach = (time: number) => Math.max(...burning(played([hose], time)).map(([x]) => x));
  expect(reach(0.2)).toBeLessThan(-15);
  expect(reach(3)).toBeGreaterThan(10);
});
