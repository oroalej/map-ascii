import { describe, expect, it } from 'vitest';
import { skyAnchor } from '../life/sky';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { LiveTouch } from '../touch/touches';
import { raftArt, Rafts, RAFTS } from './rafts';
import type { SightScene, WideStreets } from './sights';
import { drainsOf } from './whirls';

const tile = { z: 16, x: 55188, y: 30275 };
const scale = metersPerUnit(tile);
/** One street from west to east, 8 m wide. */
const street: WideStreets = {
  tile,
  life: {
    coords: Float32Array.from([20, 300, 400, 300].map((m) => m / scale)),
    starts: Uint32Array.from([0, 2]),
    kinds: Uint8Array.from([1]),
    widths: Float32Array.from([8]),
  },
};
const [lng, lat] = tileToLngLat(tile, { x: 200 / scale, y: 300 / scale });
const scene = (time: number, over: Partial<SightScene> = {}): SightScene => ({
  ...{ now: 1000 * time, time, dt: 0.2, night: 0, lively: true, storm: true, rain: 1, level: 1 },
  camera: { lng, lat, zoom: 19.5 },
  bounds: [lng - 0.0008, lat - 0.0004, lng + 0.0008, lat + 0.0004],
  depth: () => 0.4,
  wind: { from: 270, dir: [1, 0], strength: 1 },
  gustOffset: [0, 0],
  anchor: skyAnchor([123, 13, 124, 14]),
  streets: () => [street],
  agents: [],
  ground: () => undefined,
  fixtures: () => [],
  roofPaints: () => [],
  ...over,
});
/** Where one is, m along the street and to its south. */
const placeOf = ({ at }: LiveTouch) => {
  const { x, y } = lngLatToTile(tile, ...at);
  return { x: x * scale, y: y * scale - 300 };
};
const run = (rafts: Rafts, from: number, seconds: number, over: Partial<SightScene> = {}) => {
  let touches: LiveTouch[] = [];
  for (let i = 1; i <= seconds * 5; i++) touches = rafts.step(scene(from + i / 5, over));
  return touches;
};

describe('rafts of debris', () => {
  it('are one or two in the deep water in view, and nowhere else', () => {
    for (const over of [{ depth: () => 0.15 }, { level: 0 }, { lively: false }])
      expect(run(new Rafts(), 0, 10, over)).toEqual([]);
    const some = run(new Rafts(), 0, 10);
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThanOrEqual(RAFTS.most);
    for (const touch of some) {
      expect(touch).toMatchObject({ layer: 'flood', under: true, glides: true });
      expect(Math.abs(placeOf(touch).y)).toBeLessThan(4);
    }
  });
  /** Deep enough for them, and nowhere for a whirlpool. */
  const calm = (...[lng, lat]: [number, number]) =>
    drainsOf(street).some(({ at }) => at[0] === lng && at[1] === lat) ? 0.1 : 0.4;
  it('drift slowly down the wind, and lie at the lee kerb for a while', () => {
    const rafts = new Rafts();
    const [first] = run(rafts, 0, 1, { depth: calm });
    const start = placeOf(first!);
    const [then] = run(rafts, 1, 20, { depth: calm });
    const gone = placeOf(then!).x - start.x;
    expect(gone).toBeGreaterThan(20 * RAFTS.pace[0]);
    expect(gone).toBeLessThan(20 * RAFTS.pace[1] + 0.5);
    // The wind across the street now: it is taken to the south side, and stays there.
    const south = { depth: calm, wind: { from: 0, dir: [0, 1] as const, strength: 1 } };
    let lay = 0;
    let before = placeOf(then!);
    for (let i = 0; i < 90; i++) {
      const at = run(rafts, 21 + i, 1, south).find(({ id }) => id === first!.id);
      if (!at) break;
      const now = placeOf(at);
      if (now.x === before.x && now.y === before.y) {
        lay++;
        expect(now.y).toBeCloseTo(4 - RAFTS.kerb, 1);
      }
      before = now;
    }
    expect(lay).toBeGreaterThan(5);
  });
  it('go with water that runs down the street, faster than the wind blows them and against it', () => {
    const rafts = new Rafts();
    const over = { depth: calm, flow: () => ({ way: [-1, 0] as const, pace: 2, aside: 0 }) };
    const [first] = run(rafts, 0, 1, over);
    const there = run(rafts, 1, 6, over).find(({ id }) => id === first!.id);
    // It may have left the street by its end; it never went up it.
    if (there) expect(placeOf(there).x).toBeLessThan(placeOf(first!).x - 3);
    else expect(placeOf(first!).x).toBeLessThan(200);
  });
  it('are taken by a whirlpool on their way, and never lie on one', () => {
    const drains = drainsOf(street).map(({ at }) => placeOf({ at } as LiveTouch));
    const longest = (over: Partial<SightScene>) => {
      const rafts = new Rafts();
      const on = new Map<number, number>();
      for (let i = 0; i < 300; i++)
        for (const touch of run(rafts, i, 1, over)) {
          const { x, y } = placeOf(touch);
          if (drains.some((drain) => Math.hypot(drain.x - x, drain.y - y) < RAFTS.drawn))
            on.set(touch.id, (on.get(touch.id) ?? 0) + 1);
        }
      return Math.max(0, ...on.values());
    };
    expect(longest({ depth: calm })).toBeGreaterThan(8);
    expect(longest({})).toBeLessThanOrEqual(Math.ceil(RAFTS.grows));
  });
  it.each([
    ['car', undefined, 1.3],
    ['rescueboat', { seats: [], rains: true, waves: false }, 1.8],
  ] as const)('are pushed aside by a %s, and not run over', (vehicle, rescue, apart) => {
    const rafts = new Rafts();
    const still = { depth: calm, wind: { from: 270, dir: [1, 0] as const, strength: 0 } };
    const id = run(rafts, 0, 1, still)[0]!.id;
    const m = 1 / scale;
    let nearest = Infinity;
    // From the west at 3 m/s, along the line it lies on.
    const lies = placeOf(run(rafts, 1, 0.2, still).find((raft) => raft.id === id)!);
    for (let i = 0; i < 50; i++) {
      const car = { x: lies.x - 15 + 0.6 * i, y: 300 + lies.y };
      const lngLat = (x: number) => tileToLngLat(tile, { x: x * m, y: car.y * m });
      const [at, ahead] = [lngLat(car.x), lngLat(car.x + 1)];
      const driver = {
        kind: 'vehicle',
        vehicle: 'car',
        lng: at[0],
        lat: at[1],
        ahead,
        flap: 0,
      } as const;
      const raft = rafts
        .step(scene(1.4 + i / 5, { ...still, agents: [driver] }))
        .find((one) => one.id === id)!;
      const place = placeOf(raft);
      nearest = Math.min(nearest, Math.hypot(place.x - car.x, place.y + 300 - car.y));
    }
    expect(nearest).toBeGreaterThan(apart);
  });
  it('come apart where the water has gone, and are not there after a pause elsewhere', () => {
    const rafts = new Rafts();
    expect(run(rafts, 0, 3).length).toBeGreaterThan(0);
    expect(run(rafts, 3, 5, { depth: () => 0.05 })).toEqual([]);
    run(rafts, 8, 5);
    rafts.clear();
    expect(rafts.step(scene(20, { depth: () => 0 }))).toEqual([]);
  });
  it('are mats of leaves and twigs with one bright thing, which turn', () => {
    const turns = Array.from({ length: RAFTS.steps }, (_, turn) => raftArt(2, 6, turn));
    for (const art of turns) {
      const roles = art.map(([, role]) => role).join('');
      expect(roles.match(/c/g)).toHaveLength(1);
      expect(roles.match(/[lpdac]/g)!.length).toBeGreaterThan(7);
      for (const [glyphs] of art) expect(glyphs).toMatch(/^[ -~]*$/);
    }
    expect(turns[RAFTS.steps / 4]).not.toEqual(turns[0]);
    // A few of its characters at a time, never the most of it at once.
    const text = turns.map((art) => art.map(([glyphs]) => glyphs).join(''));
    const changed = text.map(
      (now, i) => [...now].filter((glyph, at) => glyph !== text.at(i - 1)![at]).length,
    );
    expect(changed.reduce((sum, n) => sum + n) / RAFTS.steps).toBeLessThan(3);
  });
});
