import { describe, expect, it, vi } from 'vitest';
import { VEHICLES, type CraftType } from './vehicles';
import type { MetricGust } from './pointer';

const DIESEL = { kind: 'diesel', thick: false } as const;

it('carries a puff faster while a gust passes over it', () => {
  const wind = { dir: [1, 0], strength: 0.7 } as const;
  const still = { x: 0, y: 0, hx: 1, hy: 0 };
  const moved = (blow?: (x: number, y: number) => number) => {
    const store = new PuffStore();
    store.add(spawnPuff(1, 'bus', DIESEL, still, still, 1, 2, 0, 1, 1, 1, undefined));
    const from = store.snapshot(1)[0]!.x;
    store.advance(2, 1, wind, 1, undefined, blow);
    return store.snapshot(2)[0]!.x - from;
  };
  expect(moved()).toBeCloseTo(0.7 * PUFF.steady * PUFF.drift);
  expect(moved(() => 0.7) - moved()).toBeCloseTo(0.7 * PUFF.drift);
});

it('advects both existing and newborn puffs locally without changing far-away arithmetic', () => {
  const start = { x: 0, y: 0, hx: 1, hy: 0 };
  const base = spawnPuff(1, 'jeepney', DIESEL, start, start, 0.5, 2, 0, 1, 1, 1, undefined);
  const gust: MetricGust = { x: base.x, y: base.y, radius: 8, dir: [0, 1], strength: 1 };
  const born = spawnPuff(1, 'jeepney', DIESEL, start, start, 0.5, 2, 0, 1, 1, 1, undefined, gust);
  expect(born.y - base.y).toBeCloseTo(PUFF.drift * 0.5);
  const store = new PuffStore();
  store.add({ ...base });
  store.advance(1.1, 0.1, undefined, 1, gust);
  expect(store.snapshot(1.1)[0]!.y - base.y).toBeCloseTo(PUFF.drift * 0.1);
  expect(
    spawnPuff(1, 'jeepney', DIESEL, start, start, 0.5, 2, 0, 1, 1, 1, undefined, {
      ...gust,
      x: 100,
    }),
  ).toEqual(base);
});
import { tileToLngLat } from '../raster/geometry';
import {
  emitter,
  exhaustKind,
  PUFF,
  PuffStore,
  PuffSelector,
  PUFF_STRIDE,
  stepEmitter,
  type PuffKind,
  spawnPuff,
  stoppedFor,
} from './exhaust';

function replay(
  hz: number,
  kind: PuffKind = 'diesel',
  idle = false,
  seed = 42,
  vehicle?: CraftType,
) {
  const state = emitter(seed, 0, vehicle);
  const events: { at: number; life: number; spread: number }[] = [];
  const store = new PuffStore();
  const speed = (t: number) => (idle ? 0 : Math.max(0, Math.min(2, (t - 2) * 2)));
  for (let frame = 1; frame <= hz * (idle ? 18 : 5); frame++) {
    const clock = frame / hz;
    store.advance(clock, 1 / hz, { dir: [1, 0], strength: 1 }, 1);
    stepEmitter(
      state,
      kind,
      speed((frame - 1) / hz),
      speed(clock),
      clock,
      1 / hz,
      (at, life, spread) => {
        events.push({ at, life, spread });
        // An analytic linear accepted pose exercises real birth interpolation/advection.
        const pose = (time: number) => ({ x: time * 2, y: time, hx: 1, hy: 0 });
        store.add(
          spawnPuff(
            1,
            'bus',
            { kind, thick: false },
            pose(clock - 1 / hz),
            pose(clock),
            at,
            life,
            spread,
            clock,
            1 / hz,
            1,
            { dir: [1, 0], strength: 1 },
          ),
        );
      },
    );
  }
  return { events, puffs: store.snapshot(idle ? 18 : 5), state };
}

describe('exhaust scheduling', () => {
  it('knows what each engine burns, and that the rest have none', () => {
    for (const v of ['bus', 'truck', 'jeepney', 'firetruck', 'garbagetruck', 'linetruck'] as const)
      expect(exhaustKind(v)).toBe('diesel');
    for (const v of ['tricycle', 'motorcycle'] as const) expect(exhaustKind(v)).toBe('twoStroke');
    for (const v of ['car', 'ambulance', 'police'] as const) expect(exhaustKind(v)).toBe('petrol');
    for (const v of ['bicycle', 'motorboat', 'locomotive', 'cart'] as const)
      expect(exhaustKind(v)).toBeUndefined();
  });
  it('emits 3–5 puffs as it pulls away, and one from a petrol engine', () => {
    const counts = new Set<number>();
    for (let seed = 0; seed < 32; seed++) {
      const [diesel, small, petrol] = (['diesel', 'twoStroke', 'petrol'] as const).map(
        // It may puff once more as it stands, before it leaves.
        (kind) => replay(60, kind, false, seed).events.filter(({ at }) => at > 2.24),
      );
      counts.add(diesel!.length);
      expect(small!.map((event) => event.at)).toEqual(diesel!.map((event) => event.at));
      expect(petrol!.map((event) => event.at)).toEqual([diesel![0]!.at]);
      expect(diesel!.at(-1)!.at - diesel![0]!.at).toBeCloseTo(PUFF.pullAway.window);
      expect(diesel![0]!.at).toBeCloseTo(2.25);
    }
    expect(counts).toEqual(new Set([3, 4, 5]));
  });
  it('puffs every 2–4 seconds while it stands, but for a petrol engine', () => {
    for (const kind of ['diesel', 'twoStroke'] as const) {
      const events = replay(60, kind, true).events;
      expect(events.length).toBeGreaterThan(0);
      for (const [i, e] of events.entries()) {
        const gap = e.at - (events[i - 1]?.at ?? 0);
        expect(gap).toBeGreaterThanOrEqual(PUFF.idle[0]);
        expect(gap).toBeLessThanOrEqual(PUFF.idle[1]);
      }
    }
    expect(replay(60, 'petrol', true).events).toEqual([]);
  });
  it('leaves a trail while it drives if its engine is old, thick from the worst', () => {
    const trail = (vehicle: CraftType, seed: number) => {
      const state = emitter(seed, 0, vehicle);
      const events: { at: number; thick: boolean }[] = [];
      for (let i = 1; i <= 300; i++)
        stepEmitter(state, exhaustKind(vehicle)!, 8, 8, i / 10, 0.1, (at, _, __, thick) =>
          events.push({ at, thick }),
        );
      return { smokes: state.smokes, events };
    };
    const share = (vehicle: CraftType) => {
      const all = Array.from({ length: 200 }, (_, seed) => trail(vehicle, seed));
      for (const { smokes, events } of all) {
        if (smokes === 'no') expect(events).toEqual([]);
        else {
          const [least, most] = PUFF.trail[smokes];
          expect(events.every(({ thick }) => thick === (smokes === 'heavy'))).toBe(true);
          for (const [i, { at }] of events.slice(1).entries()) {
            expect(at - events[i]!.at).toBeGreaterThanOrEqual(least - 1e-9);
            expect(at - events[i]!.at).toBeLessThanOrEqual(most + 1e-9);
          }
        }
      }
      return ['light', 'heavy'].map((how) => all.filter(({ smokes }) => smokes === how).length);
    };
    const [tricycles, motorcycles, jeepneys] = (['tricycle', 'motorcycle', 'jeepney'] as const).map(
      share,
    );
    for (const [light, heavy] of [tricycles!, jeepneys!]) {
      expect(light).toBeGreaterThan(heavy!);
      expect(heavy).toBeGreaterThan(10);
    }
    expect(motorcycles![0]).toBeLessThan(tricycles![0]! / 2);
    expect(share('car')).toEqual([0, 0]);
    // The same one always smokes the same.
    expect(trail('tricycle', 5)).toEqual(trail('tricycle', 5));
  });
  it('does not burst after a brief stop', () => {
    const state = emitter(0, 0),
      events: number[] = [];
    stepEmitter(state, 'diesel', 0, 0, 0.1, 0.1, (at) => events.push(at));
    stepEmitter(state, 'diesel', 0, 1, 0.2, 0.1, (at) => events.push(at));
    expect(events).toEqual([]);
  });
  it('has matching schedules and positions across 30/60/120 Hz accepted histories', () => {
    for (const idle of [false, true])
      for (const [kind, vehicle] of [
        ['diesel', 'jeepney'],
        ['twoStroke', 'tricycle'],
      ] as const) {
        // One that smokes a lot under way.
        const seed = 4;
        const a = replay(30, kind, idle, seed, vehicle);
        for (const hz of [60, 120]) {
          const b = replay(hz, kind, idle, seed, vehicle);
          expect(b.events.length).toBe(a.events.length);
          b.events.forEach((e, i) => {
            expect(e.at).toBeCloseTo(a.events[i]!.at, 8);
            expect(e.life).toBe(a.events[i]!.life);
            expect(e.spread).toBe(a.events[i]!.spread);
          });
          expect(b.puffs.length).toBe(a.puffs.length);
          b.puffs.forEach((p, i) => {
            expect(p.x).toBeCloseTo(a.puffs[i]!.x, 6);
            expect(p.y).toBeCloseTo(a.puffs[i]!.y, 6);
          });
        }
      }
  });
  it('rebases inactive emitters without accumulating catch-up puffs', () => {
    const state = replay(30, 'diesel', true).state;
    const events: number[] = [];
    stepEmitter(state, 'diesel', 0, 0, 100, 0.1, (at) => events.push(at));
    expect(events).toEqual([]);
    expect(stoppedFor(state, 100)).toBeCloseTo(18.1);
  });
});

describe('puff ring', () => {
  it('is bounded, overwrites insertion-oldest, drifts, expires, and does not revive', () => {
    const store = new PuffStore();
    for (let i = 0; i < PUFF.cap + 10; i++)
      store.add({
        sourceId: 1,
        x: i,
        y: 0,
        t0: 0,
        life: 2,
        vx: 0,
        vy: 0,
        ...DIESEL,
        vehicle: 'bus',
      });
    expect(store.snapshot(0)).toHaveLength(PUFF.cap);
    expect(Math.min(...store.snapshot(0).map((p) => p.x))).toBe(10);
    store.advance(1, 1, { dir: [1, 0], strength: 1 }, 2);
    expect(Math.min(...store.snapshot(1).map((p) => p.x))).toBeCloseTo(
      10 + PUFF.steady * PUFF.drift * 2,
    );
    expect(store.snapshot(3)).toEqual([]);
    store.advance(3, 1, undefined, 2);
    expect(store.snapshot(3)).toEqual([]);
  });
  it('freezes particle age while its tile is retired', () => {
    const store = new PuffStore();
    store.advance(1, 0.1, undefined, 1);
    store.add({
      sourceId: 1,
      x: 0,
      y: 0,
      t0: 1,
      life: 2,
      vx: 0.2,
      vy: 0,
      ...DIESEL,
      vehicle: 'bus',
    });
    store.advance(11.1, 0.1, undefined, 1);
    const [p] = store.snapshot(11.1);
    expect(p!.t0).toBeCloseTo(11);
    expect(p!.x).toBeCloseTo(0.02);
    store.advance(13.1, 2, undefined, 1);
    expect(store.snapshot(13.1)).toEqual([]);
  });
});

describe('accepted tailpipe geometry', () => {
  it.each(['bus', 'motorcycle'] as const)(
    'interpolates the birth pose and advects the remaining step (%s)',
    (vehicle) => {
      const kind = { kind: exhaustKind(vehicle)!, thick: false };
      const spec = VEHICLES[vehicle];
      const start = { x: 10, y: 20, hx: 1, hy: 0 };
      const end = { x: 14, y: 26, hx: 1, hy: 0 };
      const p = spawnPuff(3, vehicle, kind, start, end, 0.25, 2, 0.4, 1, 1, 2, {
        dir: [1, -1],
        strength: 0.5,
      });
      const blown = 0.5 * PUFF.steady * PUFF.drift;
      expect(p.x).toBeCloseTo(11 - spec.length + blown * 0.75 * 2);
      expect(p.y).toBeCloseTo(21.5 + 0.3 * spec.width * 2 + (0.4 - blown) * 0.75 * 2);
      expect(p.t0).toBe(0.25);
      expect(p.sourceId).toBe(3);
      const born = spawnPuff(3, vehicle, kind, start, start, 1, 2, 0, 1, 1, 1, undefined);
      expect(born.x).toBeCloseTo(10 - spec.length / 2);
      expect(born.y).toBeCloseTo(20 + 0.3 * spec.width);
    },
  );
  it('normalizes the interpolated heading before placing the rear-side offset', () => {
    const p = spawnPuff(
      1,
      'bus',
      DIESEL,
      { x: 0, y: 0, hx: 1, hy: 0 },
      { x: 4, y: 6, hx: 0, hy: 1 },
      0.5,
      2,
      0,
      1,
      1,
      1,
      undefined,
    );
    const unit = Math.SQRT1_2,
      spec = VEHICLES.bus;
    expect(p.x).toBeCloseTo(2 - unit * (spec.length / 2 + 0.3 * spec.width));
    expect(p.y).toBeCloseTo(3 - unit * (spec.length / 2 - 0.3 * spec.width));
  });
});

describe('bounded puff selection', () => {
  it('avoids per-tile selection geometry for empty stores and resumes after refill', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    const puffs = new PuffStore();
    const selector = new PuffSelector();
    const inside = vi.fn(() => () => true);
    const sources = new Map([[1, 3]]);
    const select = () =>
      selector.select([{ tile, perMeter: 1, puffs }], sources, [0, 0], 0, inside);
    expect(select().length).toBe(0);
    expect(inside).not.toHaveBeenCalled();
    const add = () =>
      puffs.add({
        sourceId: 1,
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        t0: 0,
        life: 2,
        ...DIESEL,
        vehicle: 'bus',
      });
    add();
    expect(select()[0]).toBe(3);
    expect(inside).toHaveBeenCalledTimes(1);
    puffs.advance(2, 2, undefined, 1);
    expect(select().length).toBe(0);
    expect(inside).toHaveBeenCalledTimes(1);
    add();
    expect(select()[0]).toBe(3);
    expect(inside).toHaveBeenCalledTimes(2);
  });
  it('projects nearest winners only and maps stable emitter IDs to final actor indices', () => {
    const tile = { z: 16, x: 55192, y: 30266 };
    const stores = [1, 2, 3].map((sourceId) => {
      const puffs = new PuffStore();
      for (let i = 1; i <= PUFF.cap; i++)
        puffs.add({
          sourceId,
          x: i + (sourceId - 1) * 200,
          y: 0,
          vx: 0,
          vy: 0,
          t0: 0,
          life: 2,
          ...DIESEL,
          vehicle: 'bus',
        });
      return { tile, perMeter: 1, puffs };
    });
    const selector = new PuffSelector();
    const sources = new Map([
      [1, 4],
      [2, 0],
    ]);
    const select = () =>
      selector.select(stores, sources, tileToLngLat(tile, { x: 0, y: 0 }), 0, () => (x) => x < 281);
    const packet = select();
    expect(packet.length).toBe(PUFF.visible * PUFF_STRIDE);
    for (let i = 0; i < PUFF.visible; i++) {
      const x = i < 96 ? i + 1 : i - 96 + 201;
      expect(packet[i * PUFF_STRIDE]).toBe(i < 96 ? 4 : 0);
      expect(packet[i * PUFF_STRIDE + 1]).toBe(tileToLngLat(tile, { x, y: 0 })[0]);
    }
    expect(select()).toEqual(packet);
    selector.clear();
    expect(selector.select(stores, new Map(), [0, 0], 0, () => () => true).length).toBe(0);
  });
});
