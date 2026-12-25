import { describe, expect, it } from 'vitest';
import { LifeLine, type LifeBuilder } from './geometry';
import { PASSING } from './passing';
import type { Mover, TileLife } from './simulate';
import {
  driver,
  inTheWay,
  placeOf,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
  trafficThrough,
} from './testing/narrow-street';
import type { CraftType } from './vehicles';

/** A stop at the curb of the south lane, `x` m east of the middle, with `m` standing at it. */
function board(life: TileLife, m: Mover, x: number) {
  const site = {
    ...spot(x, 4),
    kind: 'stop' as const,
    modes: 7,
    covered: true,
    queue: [],
    capacity: 6,
    hx: 1,
    hy: 0,
    road: 0,
    roadWidth: 6,
    direction: 1,
  };
  life.scenes.services.set(m, { site, time: 1e3, boarded: 0, arriving: false });
  m.v = 0;
}

/** Runs a street until `done`, or for `seconds`; tells what `m` did meanwhile. */
function drive(
  { world, life }: ReturnType<typeof streetWorld>,
  m: Mover,
  { seconds = 30, tick }: { seconds?: number; tick?: (time: number) => boolean | void } = {},
) {
  const seen = { out: 0, left: Infinity, signals: new Set<string>(), nearest: Infinity };
  for (let i = 0; i < seconds * 20; i++) {
    stepStreet(world);
    const at = placeOf(life, m);
    if (m.maneuver?.kind === 'pass' && !m.maneuver.returning) seen.out += 0.05;
    if (m.maneuver && m.laneSignal) seen.signals.add(`${m.maneuver.kind} ${m.laneSignal}`);
    seen.left = Math.min(seen.left, at.y);
    if (tick?.(i / 20)) break;
  }
  return seen;
}
const slow = (life: TileLife, at: number, kind: CraftType = 'tricycle') =>
  driver(life, kind, at, 1, 4);

describe('overtaking on a street with one lane each way', () => {
  it.each(['motorcycle', 'car', 'tricycle', 'jeepney'] as const)(
    'takes a %s past someone slower, over the middle and back',
    (kind) => {
      const street = streetWorld(),
        { life } = street;
      const ahead = driver(life, 'tricycle', -110, 1, 3),
        m = driver(life, kind, -130, 1, 8);
      life.movers.push(ahead, m);
      const seen = drive(street, m, { seconds: 24 });
      expect(placeOf(life, m).x).toBeGreaterThan(placeOf(life, ahead).x + 10);
      expect(placeOf(life, m).y).toBeCloseTo(1.5, 1);
      expect(m.maneuver).toBeUndefined();
      expect(m.laneSignal).toBeUndefined();
      expect(seen.left).toBeLessThan(kind === 'motorcycle' ? 0.2 : -0.4);
      expect([...seen.signals]).toEqual(['pass left', 'return right']);
      expect(life.passing.back(m)).toBeUndefined();
    },
  );

  it('says where it will be back, and is by then', () => {
    const street = streetWorld(),
      { life } = street;
    const m = driver(life, 'car', -130, 1, 8);
    life.movers.push(slow(life, -110), m);
    let planned = 0,
      back = 0;
    drive(street, m, {
      tick: () => {
        if (m.maneuver) planned ||= life.passing.back(m)!;
        else if (planned) back ||= life.travelled(m);
        return back > 0;
      },
    });
    expect(planned).toBeGreaterThan(40);
    expect(Math.abs(back - planned)).toBeLessThan(8);
  });

  it.each(['car', 'motorcycle', 'bus'] as const)(
    'takes a %s round a jeepney that stands for passengers',
    (kind) => {
      const street = streetWorld(),
        { life } = street;
      const jeepney = driver(life, 'jeepney', -60, 1),
        m = driver(life, kind, -140, 1, 7);
      life.movers.push(jeepney, m);
      board(life, jeepney, -60);
      const { signals } = drive(street, m, {
        seconds: 40,
        tick: () => placeOf(life, m).x > -20,
      });
      expect(placeOf(life, m).x).toBeGreaterThan(-20);
      expect(placeOf(life, m).y).toBeCloseTo(1.5, 1);
      expect(placeOf(life, jeepney).x).toBeCloseTo(-60, 0);
      expect(signals).toContain('pass left');
    },
  );

  it('waits for whoever comes, far enough behind to pull out, then goes', () => {
    const street = streetWorld(),
      { life } = street;
    const jeepney = driver(life, 'jeepney', -60, 1),
      m = driver(life, 'car', -110, 1, 7),
      coming = [-10, 5, 20].map((at) => driver(life, 'car', at, -1, 6));
    life.movers.push(jeepney, m, ...coming);
    board(life, jeepney, -60);
    let nearest = Infinity;
    const { left } = drive(street, m, {
      seconds: 60,
      tick: () => {
        const { x: at, y } = placeOf(life, m);
        // It may set out just before the last of them is by, but never over to them.
        for (const o of coming) {
          const gap = placeOf(life, o).x - at;
          if (gap > -4 && gap < 25) expect(y).toBeGreaterThan(1);
          if (gap > 25) nearest = Math.min(nearest, -60 - at);
        }
        return at > -20;
      },
    });
    expect(nearest).toBeGreaterThan(10);
    expect(placeOf(life, m).x).toBeGreaterThan(-20);
    expect(left).toBeLessThan(-0.4);
  });

  it('goes back behind whom it was to pass when someone turns up', () => {
    const street = streetWorld(),
      { life } = street;
    const ahead = slow(life, -110),
      m = driver(life, 'car', -128, 1, 8);
    life.movers.push(ahead, m);
    let came: Mover | undefined;
    const seen = drive(street, m, {
      seconds: 14,
      tick: () => {
        if (came || !m.maneuver || placeOf(life, m).y > 1.1) return;
        // Out of nowhere, as from a gate.
        came = driver(life, 'car', placeOf(life, m).x + 62, -1, 8);
        life.movers.push(came);
      },
    });
    expect(came).toBeDefined();
    expect(seen.signals).toContain('return right');
    expect(placeOf(life, came!).x).toBeLessThan(placeOf(life, m).x);
    expect(came!.v! / streetPm).toBeGreaterThan(6);
  });

  it('leaves someone alone who is as fast, and a bus whoever drives', () => {
    for (const [kind, speed] of [
      ['car', 4.5],
      ['bus', 8],
    ] as const) {
      const street = streetWorld(),
        { life } = street;
      const m = driver(life, kind, -130, 1, speed);
      life.movers.push(driver(life, 'car', -110, 1, 4), m);
      expect(drive(street, m).out, kind).toBe(0);
    }
  });

  it('stays in line where there is no place to go back to', () => {
    const street = streetWorld(),
      { life } = street;
    const queue = [-90, -83, -76, -69].map((at) => driver(life, 'car', at, 1, 1)),
      m = driver(life, 'car', -120, 1, 8);
    life.movers.push(...queue, m);
    expect(drive(street, m).out).toBe(0);
  });

  const crossing = (x: number, more?: (b: LifeBuilder) => void) => (b: LifeBuilder) => {
    b.line([spot(x, -100), spot(x), spot(x, 100)], LifeLine.roadMinor, 6);
    more?.(b);
  };
  it.each([
    ['a junction', { ends: [-160, -60] as [number, number], more: crossing(-60) }],
    [
      'traffic lights',
      {
        ends: [-160, -60] as [number, number],
        more: crossing(-60, (b) => b.signal(spot(-60), 6, -1, 90, true, undefined, { seed: 0 })),
      },
    ],
    [
      'rails',
      {
        more: (b: LifeBuilder) =>
          b.line([spot(-60, -100), spot(-60), spot(-60, 100)], LifeLine.rail),
      },
    ],
  ])('pulls out before %s only as far off as it takes', (_, street) => {
    for (const [at, passes] of [
      [-100, false],
      [-155, true],
    ] as const) {
      const world = streetWorld(streetGeometry(street)),
        { life } = world;
      const m = driver(life, 'car', at, 1, 8);
      life.movers.push(slow(life, at + 18), m);
      const seen = drive(world, m, { tick: () => placeOf(life, m).x > -70 });
      expect(seen.out > 0, `${at}`).toBe(passes);
      expect(placeOf(life, m).y).toBeCloseTo(1.5, 0);
    }
  });

  it('keeps to its lane on a one-way street and where a street has more of them', () => {
    for (const more of [{ oneway: 1 as const }, { width: 14 }]) {
      const street = streetWorld(streetGeometry(more)),
        { life } = street;
      const m = driver(life, 'car', -130, 1, 8);
      life.movers.push(slow(life, -110), m);
      expect(drive(street, m).out).toBe(0);
    }
  });

  it('never has two run into each other, however fast each likes to go', () => {
    const { world, life } = streetWorld();
    const out = new Set<Mover>();
    let longest = 0;
    const since = new Map<Mover, number>();
    const { through } = trafficThrough(world, life, inTheWay(), {
      hz: 15,
      seconds: 150,
      every: 7,
      kinds: ['tricycle', 'motorcycle', 'car', 'bicycle', 'jeepney', 'car', 'bus', 'motorcycle'],
      tick: (time) => {
        for (const m of life.movers)
          if (m.maneuver?.shift !== undefined) {
            out.add(m);
            if (!since.has(m)) since.set(m, time);
            longest = Math.max(longest, time - since.get(m)!);
          } else since.delete(m);
      },
    });
    expect(out.size).toBeGreaterThan(5);
    expect(longest).toBeLessThan(PASSING.seconds + 4);
    expect(Math.min(through.east, through.west)).toBeGreaterThan(10);
  });
});
