import { describe, expect, it } from 'vitest';
import { metersFrom, pondAt, PONDS } from '../life/flood';
import { skyAnchor } from '../life/sky';
import { EXTENT, metersPerUnit } from '../raster/tile-space';
import type { LiveTouch, Pen } from '../touch/touches';
import {
  drawGrate,
  drawLitter,
  drawThread,
  Drains,
  DRAINS,
  filled,
  isClogged,
  stepGutter,
} from './drains';
import type { SightScene, WideStreets } from './sights';
import { drainsOf, type Drain } from './whirls';

const tile = { z: 16, x: 55188, y: 30275 };
const scale = metersPerUnit(tile);
const side = EXTENT * scale;
/** Four streets of 9 m, side by side. */
const lines = [100, 220, 340, 460].map((y) => [20, y, side - 20, y].map((m) => m / scale));
const city: WideStreets = {
  tile,
  life: {
    coords: Float32Array.from(lines.flat()),
    starts: Uint32Array.from([0, 2, 4, 6, 8]),
    kinds: Uint8Array.from(lines.map(() => 1)),
    widths: Float32Array.from(lines.map(() => 9)),
  },
};
const all = drainsOf(city);
const clogged = all.find(isClogged)!;
const open = all.find((drain) => !isClogged(drain))!;
const anchor = skyAnchor([123, 13, 124, 14]);

const sceneAt = (
  { kerb: [lng, lat] }: Drain,
  over: Partial<SightScene> = {},
  zoom = 20,
): SightScene => ({
  ...{ now: 0, time: 0, dt: 0.5, night: 0, lively: true, storm: false, rain: 1, level: 0 },
  camera: { lng, lat, zoom },
  bounds: [lng - 0.0001, lat - 0.0001, lng + 0.0001, lat + 0.0001],
  depth: () => 0,
  wind: null,
  gustOffset: [0, 0],
  anchor,
  streets: () => [city],
  agents: [],
  ground: () => undefined,
  fixtures: () => [],
  roofPaints: () => [],
  ...over,
});
const FULL = DRAINS.fills + DRAINS.late;
/** Runs one for so many seconds, with so much in the gutters. */
function run(drains: Drains, drain: Drain, seconds: number, gutter: number, from = 0, rain = 1) {
  let touches: LiveTouch[] = [];
  for (let s = 0; s <= seconds; s += 0.5) {
    const now = (from + s) * 1000;
    drains.ponds(gutter, now);
    touches = drains.step(sceneAt(drain, { now, time: from + s, rain }));
  }
  return touches;
}
const marksOf = (touches: readonly LiveTouch[]) => {
  const marks: { glyph: string; x: number; y: number }[] = [];
  const pen = {
    ...{ age: 0, wide: 0.4, tall: 0.66, night: 0, bird: () => {}, art: () => {} },
    mark: (glyph: string, x: number, y: number) => marks.push({ glyph, x, y }),
  } as Pen;
  for (const { draw } of touches) draw!(pen);
  return marks;
};

describe('the water in the gutters', () => {
  const after = (rain: number, seconds: number, was = 0) => {
    for (let s = 0; s < seconds; s++) was = stepGutter(was, rain, 1);
    return was;
  };
  it('gathers in a downpour only, and is gone some minutes after it', () => {
    expect(after(0.5, 600)).toBe(0);
    expect(after(1, 30)).toBe(30);
    expect(after(1, 600)).toBe(FULL);
    expect(after(0, DRAINS.sinks + 1, FULL)).toBe(0);
    expect(after(0, 60, FULL)).toBeGreaterThan(0.5 * FULL);
    // It goes down slower as long as it still rains.
    expect(after(0.5, 60, FULL)).toBeGreaterThan(after(0, 60, FULL));
  });
  it('fills the hollow round a clogged drain, one sooner than another', () => {
    expect(all.every((drain) => filled(drain, 0) === 0 && filled(drain, FULL) === 1)).toBe(true);
    expect(new Set(all.map((drain) => filled(drain, 40))).size).toBeGreaterThan(5);
  });
});

it('are clogged about one in four, always the same ones', () => {
  const share = all.filter(isClogged).length / all.length;
  expect(share).toBeGreaterThan(0.1);
  expect(share).toBeLessThan(0.45);
});

describe('an open drain', () => {
  it('is a grate while it is dry, and water swirls into it in hard rain', () => {
    const drains = new Drains();
    const dry = run(drains, open, 1, 0, 0, 0);
    expect(dry).toHaveLength(1);
    expect(drains.places).toEqual([]);
    const wet = run(drains, open, 30, FULL, 1);
    expect(wet.length).toBeGreaterThan(6);
    expect(drains.places[0]).toMatchObject({ kind: 'drain', lng: open.kerb[0], lat: open.kerb[1] });
    expect(drains.places[0]!.force).toBeGreaterThan(0.9);
    expect(run(drains, open, 40, 0, 40, 0)).toHaveLength(1);
  });
  it('is not to be seen from afar, nor in the past, nor under a flood', () => {
    const drains = new Drains();
    run(drains, open, 20, FULL);
    expect(drains.step(sceneAt(open, { now: 21000 }, 18))).toEqual([]);
    expect(drains.step(sceneAt(open, { now: 22000, lively: false }))).toEqual([]);
    expect(drains.step(sceneAt(open, { now: 23000, depth: () => 0.2 }))).toEqual([]);
  });
  it('draws the water along the kerb, faster and faster, and round it at the end', () => {
    const { threads } = DRAINS;
    for (let i = 0; i < threads[0] + threads[1]; i++) {
      let before: { x: number; y: number } | undefined;
      let ends = 0;
      for (let time = 0; time < 12; time += 1 / 30) {
        const marks: { x: number; y: number }[] = [];
        const pen = {
          ...{ age: 0, wide: 0.4, tall: 0.66, night: 0, bird: () => {}, art: () => {} },
          mark: (glyph: string, x: number, y: number) => {
            expect(glyph).toMatch(/^[!-~]$/);
            marks.push({ x, y });
          },
        } as Pen;
        drawThread(pen, open, 1, time, i);
        // Its head comes last, over what trails behind it.
        const head = marks.at(-1);
        if (head) {
          expect(Math.hypot(head.x * 0.4, head.y * 0.66)).toBeLessThan(DRAINS.from + 1);
          const jump = before ? Math.hypot(head.x - before.x, head.y - before.y) : 0;
          expect(jump).toBeLessThan(1.6);
        } else if (before) {
          ends++;
          expect(Math.hypot(before.x * 0.4, before.y * 0.66)).toBeLessThan(DRAINS.swirl);
        }
        before = head;
      }
      expect(ends).toBeGreaterThan(1);
    }
  });
});

describe('a clogged drain', () => {
  const east = (drains: Drains, gutter: number, now = 1000) => {
    const [pond] = drains.ponds(gutter, now).filter(({ at }) => {
      const [x, y] = metersFrom(anchor, ...clogged.kerb);
      return Math.hypot(at[0] - x, at[1] - y) < 5;
    });
    return pond;
  };
  it('has leaves over its grate, which float off as the water rises', () => {
    const { leaves, strays } = DRAINS;
    const drains = new Drains();
    const dry = marksOf(run(drains, clogged, 1, 0, 0, 0));
    expect(dry.length).toBeGreaterThanOrEqual(leaves + strays);
    expect(drains.places).toEqual([]);
    const wide = (marks: typeof dry) => Math.max(...marks.map(({ x }) => Math.abs(x)));
    expect(wide(marksOf(run(drains, clogged, 1, FULL, 1)))).toBeGreaterThan(wide(dry));
  });
  it('makes a puddle that spreads over the lane, from the kerb out', () => {
    const drains = new Drains();
    run(drains, clogged, 1, 1);
    expect(east(drains, 0)).toBeUndefined();
    const [some, most] = [east(drains, 45)!, east(drains, FULL)!];
    expect(some.long).toBeLessThan(0.9 * most.long);
    expect(some.deep).toBeLessThan(most.deep);
    // It lies along the street, with the kerb behind it.
    const [x, y] = metersFrom(anchor, ...clogged.kerb);
    const at = (off: number) =>
      pondAt([x + clogged.out[0] * off, y + clogged.out[1] * off], [most]);
    expect(at(0.5)).toBeGreaterThan(0.1);
    expect(at(2)).toBeGreaterThan(0.1);
    expect(at(-9)).toBeLessThanOrEqual(0);
  });
  it('tells of a dozen at most, the nearest to the middle of the view', () => {
    const drains = new Drains();
    const [lng, lat] = clogged.kerb;
    const bounds = [lng - 0.01, lat - 0.01, lng + 0.01, lat + 0.01] as const;
    drains.step(sceneAt(clogged, { bounds: [...bounds] }));
    const ponds = drains.ponds(FULL, 1000);
    expect(all.filter(isClogged).length).toBeGreaterThan(PONDS.most);
    expect(ponds).toHaveLength(PONDS.most);
    const [x, y] = metersFrom(anchor, lng, lat);
    expect(Math.hypot(ponds[0]!.at[0] - x, ponds[0]!.at[1] - y)).toBeLessThan(3);
  });
  it('lets the water go down once somebody clicks the leaves loose, until new ones come', () => {
    const drains = new Drains();
    run(drains, clogged, 2, FULL);
    const full = east(drains, FULL, 2000)!;
    expect(drains.stuck(clogged)).toBe(true);
    expect(drains.labelAt(clogged.kerb, 0.4)).toBe('Clogged drain (simulated)');
    expect(drains.tap([clogged.kerb[0] + 0.0001, clogged.kerb[1]], 0.4)).toBeUndefined();
    expect(drains.tap(clogged.kerb, 0.4)).toEqual({ did: 'cleared', at: clogged.kerb });
    expect(drains.stuck(clogged)).toBe(false);
    expect(drains.tap(clogged.kerb, 0.4)!.did).toBe('plop');
    run(drains, clogged, 4, FULL, 2);
    expect(drains.places[0]!.kind).toBe('whirl');
    expect(east(drains, FULL, 6000)!.long).toBeLessThan(full.long);
    run(drains, clogged, 12, FULL, 6);
    expect(east(drains, FULL, 18000)).toBeUndefined();
    expect(drains.places[0]!.kind).toBe('drain');
    run(drains, clogged, 1, FULL, DRAINS.stays + 3);
    expect(drains.stuck(clogged)).toBe(true);
  });
  it('is raked while it is dry, and is what it was once the map is elsewhere', () => {
    const drains = new Drains();
    run(drains, clogged, 1, 0, 0, 0);
    expect(drains.tap(clogged.kerb, 0.4)!.did).toBe('raked');
    drains.clear();
    expect(drains.tap(clogged.kerb, 0.4)).toBeUndefined();
    expect(drains.stuck(clogged)).toBe(true);
  });
  it('loses every leaf down the drain, each on its own way and none by a jump', () => {
    const { leaves, strays } = DRAINS;
    for (let i = 0; i < leaves + strays; i++) {
      let before: { x: number; y: number } | undefined;
      for (let loose = 0.01; loose <= 1; loose += 1 / 200) {
        const [now] = marksOf([
          {
            draw: (pen: Pen) => drawLitter(pen, clogged, { full: 1, wet: true, loose, time: 9 }, i),
          },
        ] as LiveTouch[]);
        if (now && before) expect(Math.hypot(now.x - before.x, now.y - before.y)).toBeLessThan(1.5);
        before = now;
      }
      expect(before).toBeUndefined();
    }
  });
});

it('draws a grate by how much room there is for it', () => {
  const bars = (wide: number) => {
    let art: readonly (readonly [string, string])[] = [];
    const marks: string[] = [];
    drawGrate(
      {
        ...{ age: 0, wide, tall: 1.65 * wide, night: 0, bird: () => {} },
        mark: (glyph: string) => marks.push(glyph),
        art: (drawing: { art: () => typeof art }) => (art = drawing.art()),
      },
      open,
    );
    return art[0]?.[0] ?? marks.join('');
  };
  expect(bars(0.2)).toBe('[|||]');
  expect(bars(1)).toBe('#');
});
