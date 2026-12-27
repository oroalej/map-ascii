import type { NightStreet } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { type LifeGeometry, LifeLine } from '../life/geometry';
import { hashString } from '../life/random';
import type { LifeTile } from '../life/simulate';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { Nightlife, type NightScene } from '.';
import { BIKES, type Front, FRONT, frontsOf, isOut, type Seat } from './fronts';
import { LABELS } from './labels';

const TILE = { z: 16, x: 55195, y: 30262 };
const UNIT = 1 / metersPerUnit(TILE);
const street: NightStreet = {
  id: 'main',
  roads: ['osm:way/1'],
  tables: [
    [18, 0],
    [20, 1],
    [25, 1],
    [27, 0],
  ],
};
/** A street of 160 m to the east, 8 m wide, with buildings so many m behind its curbs, north and south. */
const town = (north: number, south: number, more: LifeGeometry['areas'] = []): LifeTile => {
  const [x, y] = [1000, 2000];
  const block = (from: number, to: number) =>
    [
      [0, from],
      [160, from],
      [160, to],
      [0, to],
    ].map(([a, b]) => ({ x: x + a! * UNIT, y: y + b! * UNIT }));
  const life: LifeGeometry = {
    coords: new Float32Array([x, y, x + 160 * UNIT, y]),
    starts: new Uint32Array([0, 2]),
    kinds: new Uint8Array([LifeLine.roadMinor]),
    widths: new Float32Array([8]),
    lineIds: new Uint32Array([hashString('osm:way/1')]),
    gates: new Float32Array(0),
    areas: [
      { kind: 'blocked', rings: [block(-4 - north - 20, -4 - north)] },
      { kind: 'blocked', rings: [block(4 + south, 4 + south + 20)] },
      ...more,
    ],
  } as unknown as LifeGeometry;
  return { key: 'town', tile: TILE, life };
};
const middle = tileToLngLat(TILE, { x: 1000 + 80 * UNIT, y: 2000 });
const scene = (tile: LifeTile, over: Partial<NightScene> = {}): NightScene => ({
  ...{ time: 1000, now: 1000, minutes: 21 * 60, weekday: 3, wide: 0.6, tall: 1, tiles: [tile] },
  bounds: [middle[0] - 0.002, middle[1] - 0.002, middle[0] + 0.002, middle[1] + 0.002],
  ...{ rain: 0, gale: false, wind: undefined, leans: false },
  dark: () => false,
  dialogue: undefined,
  paintOf: () => 0xffffff,
  ...over,
});
/** The scene played on for so many s. */
function play(
  life: Nightlife,
  tile: LifeTile,
  seconds: number,
  over: Partial<NightScene> = {},
  from = 1000,
) {
  // prettier-ignore
  for (let t = 0; t <= seconds; t += 0.5) life.step(scene(tile, { ...over, time: from + t, now: from + t })); // prettier-ignore
}
const called = (life: Nightlife, label: string) =>
  life.agents.filter(({ fieldLabel }) => fieldLabel === label);

describe('frontsOf', () => {
  const fronts = frontsOf(town(9, 7), [street])!;
  const all = (pick: (front: Front) => readonly Seat[]) =>
    fronts.flatMap((front) => pick(front).map((seat) => ({ ...seat, front })));

  it('fills the room before the buildings on both sides, between the curb and the wall', () => {
    expect(new Set(fronts.map(({ deep }) => Math.ceil(deep)))).toEqual(new Set([9, 7]));
    expect(all(({ tables }) => tables).length).toBeGreaterThan(20);
    for (const { across, along, front } of all(({ tables }) => tables)) {
      expect(across).toBeGreaterThan(FRONT.walk);
      expect(across).toBeLessThan(front.deep);
      expect(Math.abs(along)).toBeLessThan(front.half + 0.5);
    }
    for (const { across } of all(({ bikes }) => bikes)) expect(across).toBe(BIKES.across);
  });
  it('gives everything a name of its own, the same each time', () => {
    const names = all(({ tables, bikes }) => [...tables, ...bikes]).map(({ own }) => own);
    expect(new Set(names).size).toBe(names.length);
    expect(frontsOf(town(9, 7), [street])).toEqual(fronts);
  });
  it('stops when there is no time, goes on from there, and finds the same', () => {
    const [tile, streets] = [town(9, 7), [street]];
    let [calls, found] = [0, frontsOf(tile, streets, () => false)];
    while (!found && ++calls < 1000) {
      let steps = 0;
      found = frontsOf(tile, streets, () => steps++ < 5);
    }
    expect(calls).toBeGreaterThan(10);
    expect(found).toEqual(fronts);
  });
  it('has none where the buildings are close, where there are none, or on another street', () => {
    expect(frontsOf(town(2, 3), [street])).toEqual([]);
    expect(frontsOf(town(60, 60), [street])).toEqual([]);
    expect(frontsOf(town(9, 9), [{ ...street, roads: ['osm:way/2'] }])).toEqual([]);
  });
  it('opens more of them the livelier the evening is, and fewer away from its heart', () => {
    const open = (share: number, heart?: NightStreet['heart']) =>
      fronts.filter((front) => isOut({ ...front, street: { ...street, heart } }, share)).length;
    expect(open(0)).toBe(0);
    expect(open(1)).toBe(fronts.length);
    expect(open(0.2)).toBeLessThan(open(1));
    const far = { at: [0, 0] as [number, number], radius_m: 100, elsewhere: 0.3 };
    expect(open(1, far)).toBeLessThan(open(1));
  });
});

describe('Nightlife', () => {
  const tile = town(9, 9);

  it('is found in full swing, with light, smoke, talk and motorcycles', () => {
    const life = new Nightlife([street]);
    life.step(scene(tile));
    expect(called(life, LABELS.table).length).toBeGreaterThan(8);
    expect(called(life, LABELS.bike).length).toBeGreaterThan(8);
    expect(life.lights.length).toBeGreaterThan(2);
    expect(life.seen).toContain('night-tables');
    expect(life.places.filter(({ kind }) => kind === 'tables').length).toBeGreaterThan(2);
    const seeds = life.agents.map(({ drawSeed }) => drawSeed);
    expect(new Set(seeds).size).toBe(seeds.length);
  });
  it('is empty by day, from afar and in a storm', () => {
    for (const over of [{ minutes: 12 * 60 }, { wide: 6 }, { gale: true }]) {
      const life = new Nightlife([street]);
      life.step(scene(tile, over));
      expect([life.agents.length, life.touches.length, life.lights.length]).toEqual([0, 0, 0]);
    }
  });
  it('runs from heavy rain and comes back when it is over', () => {
    const life = new Nightlife([street]);
    play(life, tile, 10);
    const before = called(life, LABELS.table).length;
    play(life, tile, 30, { rain: 0.8 }, 1010);
    expect(called(life, LABELS.table)).toHaveLength(0);
    // The tables get wet.
    expect(called(life, LABELS.empty).length).toBeGreaterThanOrEqual(before);
    expect(life.seen).toEqual([]);
    play(life, tile, 90, {}, 1041);
    expect(called(life, LABELS.table).length).toBeGreaterThan(before / 3);
  });
  it('carries the tables in as the evening ends', () => {
    const life = new Nightlife([street]);
    play(life, tile, 5, { minutes: 26 * 60 - 24 * 60 });
    expect(life.agents.length).toBeGreaterThan(0);
    // The clock may not be turned at once, or it would be found anew.
    for (let t = 0; t < 800; t++)
      life.step(scene(tile, { time: 1006 + t, now: 1006 + t, minutes: 120 + Math.min(61, t) }));
    expect(life.agents.filter(({ kind }) => kind === 'person')).toHaveLength(0);
  });
  it('starts with a few places, and motorcycles roll in as it fills', () => {
    const life = new Nightlife([street]);
    const bikes = () => called(life, LABELS.bike);
    life.step(scene(tile, { minutes: 18 * 60 + 0.1 }));
    expect(life.agents).toEqual([]);
    let moved = 0;
    const before = new Map<number, number>();
    for (let t = 0; t <= 1200; t++) {
      const now = 1000 + t / 4;
      life.step(scene(tile, { time: now, now, minutes: 18 * 60 + 1 + t / 10 }));
      for (const { drawSeed, lat, parked } of bikes()) {
        const last = before.get(drawSeed);
        if (last !== undefined && Math.abs(last - lat) > 1e-7) moved++;
        // From one frame to the next none is anywhere else.
        expect(Math.abs((last ?? lat) - lat) * 111_320).toBeLessThan(0.8);
        if (last === lat) expect(parked).toBe(true);
        before.set(drawSeed, lat);
      }
    }
    expect(moved).toBeGreaterThan(10);
    expect(bikes().length).toBeGreaterThan(8);
  });
  it('lets one of them finish, whoever else comes or goes, and has no waiter jump', () => {
    const life = new Nightlife([street]);
    const said = new Map<number, Set<number>>();
    const waiters = new Map<number, readonly [number, number]>();
    for (let t = 0; t < 600; t += 0.5) {
      const time = 1000 + t;
      life.step(scene(tile, { time, now: time }));
      for (const { emoji, drawSeed } of life.agents)
        if (emoji) said.set(Math.floor(time / 7), (said.get(Math.floor(time / 7)) ?? new Set()).add(drawSeed)); // prettier-ignore
      const there = new Set<number>();
      for (const { drawSeed, lng, lat } of called(life, LABELS.waiter)) {
        there.add(drawSeed);
        const last = waiters.get(drawSeed);
        if (last) expect(Math.hypot((lng - last[0]) * 108_000, (lat - last[1]) * 111_320)).toBeLessThan(0.8); // prettier-ignore
        waiters.set(drawSeed, [lng, lat]);
      }
      for (const seed of waiters.keys()) if (!there.has(seed)) waiters.delete(seed);
    }
    expect(said.size).toBeGreaterThan(20);
    for (const who of said.values()) expect(who.size).toBe(1);
  });
  it('has no light, songs or lit bulbs in a brownout, and people stay', () => {
    const life = new Nightlife([street]);
    life.step(scene(tile, { dark: () => true }));
    expect(life.lights).toEqual([]);
    expect(life.places.some(({ kind }) => kind === 'karaoke')).toBe(false);
    expect(called(life, LABELS.table).length).toBeGreaterThan(8);
  });
  it('seats everybody by themselves where the map leans', () => {
    const [flat, leans] = [new Nightlife([street]), new Nightlife([street])];
    flat.step(scene(tile));
    leans.step(scene(tile, { leans: true }));
    expect(called(leans, LABELS.table).length).toBeGreaterThan(2.5 * called(flat, LABELS.table).length); // prettier-ignore
  });
  it('shows fewer tables where there is no room for all', () => {
    const [near, far] = [new Nightlife([street]), new Nightlife([street])];
    near.step(scene(tile));
    far.step(scene(tile, { wide: 1.6, tall: 2.7 }));
    const tables = (life: Nightlife) => called(life, LABELS.table).length;
    expect(tables(far)).toBeGreaterThan(0);
    expect(tables(far)).toBeLessThan(tables(near) / 1.5);
    expect(far.agents.length).toBeLessThan(near.agents.length);
  });
  it('answers a click with a bubble over whoever was clicked, and tells what it was', () => {
    const life = new Nightlife([street]);
    life.step(scene(tile));
    const one = called(life, LABELS.table)[3]!;
    expect(life.press(one)).toBe('table');
    life.step(scene(tile, { time: 1000.1 }));
    const said = life.agents.filter(({ emoji }) => emoji);
    expect(said.map(({ drawSeed }) => drawSeed)).toEqual([one.drawSeed]);
    life.step(scene(tile, { time: 1005 }));
    expect(life.agents.some(({ emoji, drawSeed }) => emoji && drawSeed === one.drawSeed)).toBe(false); // prettier-ignore
    expect(life.press(called(life, LABELS.bike)[0]!)).toBe('bike');
    expect(life.press({ drawSeed: 5 })).toBeUndefined();
  });
  it('has something to say now and then, over whoever says it', () => {
    const life = new Nightlife([street]);
    const said = new Map<string, string>();
    const dialogue = (['at-table', 'at-grill'] as const).map((works) => ({ id: works, conditions: { works } })) as unknown as NightScene['dialogue']; // prettier-ignore
    for (let t = 0; t < 400; t += 2) {
      life.step(scene(tile, { time: 1000 + t, now: 1000 + t, dialogue }));
      const shown = life.agents.filter(({ speech, emoji }) => speech || emoji);
      expect(shown.length).toBeLessThanOrEqual(1);
      for (const { speech, fieldLabel } of shown) if (speech) said.set(speech.exchangeId, fieldLabel!); // prettier-ignore
    }
    expect(said.get('at-table')).toBe(LABELS.table);
    expect(said.get('at-grill') ?? LABELS.cook).toBe(LABELS.cook);
  });
  it('is heard: glasses and laughs, now and then', () => {
    const life = new Nightlife([street]);
    const kinds = new Set<string>();
    for (let t = 0; t < 60; t += 0.5) {
      life.step(scene(tile, { time: 1000 + t, now: 1000 + t }));
      for (const { kind } of life.cues) kinds.add(kind);
    }
    expect([...kinds].sort()).toEqual(['merry', 'toast']);
  });
});
