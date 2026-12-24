import { describe, expect, it } from 'vitest';
import { LANE, SWING, TIGHT, activityLevels } from './config';
import { LifeLine } from './geometry';
import { BRAKE } from './lamps';
import { settleFrom } from './motion';
import {
  driver,
  place,
  placeOf,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
} from './testing/narrow-street';
import { VEHICLES, type CraftType } from './vehicles';

type Street = ReturnType<typeof streetWorld>;
type GeoOptions = NonNullable<Parameters<typeof streetGeometry>[0]>;

/** Drives one vehicle, and tells where it was after each step and how fast it had got there, m/s. */
function drive(
  { world, life }: Street,
  vehicle: CraftType,
  at: number,
  seconds: number,
  lane = 0.5,
) {
  const m = driver(life, vehicle, at, 1, 9, { lane });
  life.movers.push(m);
  const dt = 1 / 30,
    seen = [{ ...placeOf(life, m), v: m.v! / streetPm }];
  for (let i = 0; i < seconds * 30; i++) {
    stepStreet(world, dt);
    const last = seen.at(-1)!,
      now = placeOf(life, m);
    seen.push({ ...now, v: Math.hypot(now.x - last.x, now.y - last.y) / dt });
  }
  return { m, seen };
}
/** The street from the west ends in the middle, and `more` goes on from there. */
const goesOn = (width: number, more: GeoOptions['more']) =>
  streetWorld(streetGeometry({ width, ends: [-160, 0], more }));

/** The hardest braking from more than a walk, m/s². */
const hardest = (seen: { v: number }[]) =>
  Math.max(...seen.slice(1).map((s, i) => (seen[i]!.v > 2.5 ? (seen[i]!.v - s.v) * 30 : 0)));

describe('the way vehicles move', () => {
  it.each([0.1, 0.4, 0.9])(
    'goes straight on where a street gets another lane, whichever lane it would like (%s)',
    (lane) => {
      const street = goesOn(8, (b) => b.line([spot(0), spot(160)], LifeLine.roadMinor, 8, 9, 1));
      const { seen } = drive(street, 'car', -60, 8, lane);
      const near = seen.filter((s) => s.x > -40 && s.x < 6);
      expect(near.length).toBeGreaterThan(50);
      for (const { y } of near) expect(y).toBeCloseTo(2, 1);
    },
  );

  it('turns into the lane it likes all the same', () => {
    const street = goesOn(8, (b) => b.line([spot(0), spot(0, 160)], LifeLine.roadMinor, 8, 9, 1));
    const { m } = drive(street, 'car', -40, 12, 0.1);
    expect(m.line).toBe(1);
    expect(m.lane).toBe(0.1);
    expect(m.chosenLane).toBeUndefined();
  });

  it('slows down before a turn at the end of a few meters of street', () => {
    const street = goesOn(8, (b) => {
      b.line([spot(0), spot(7)], LifeLine.roadMinor, 8, 9);
      b.line([spot(7), spot(7, 160)], LifeLine.roadMinor, 8, 10);
    });
    const { m, seen } = drive(street, 'car', -60, 14);
    expect(m.line).toBe(2);
    expect(hardest(seen)).toBeLessThan(6.5);
  });

  it('creeps on while it turns round at the end of its street', () => {
    const street = streetWorld(streetGeometry({ width: 8, ends: [-160, 0] }));
    const { world, life } = street;
    const m = driver(life, 'jeepney', -40, 1, 6);
    life.movers.push(m);
    let swinging = 0;
    for (let i = 0; i < 30 * 30 && !(swinging && !m.swing); i++) {
      const was = m.swing;
      stepStreet(world, 1 / 30);
      if (!was) continue;
      swinging += 1 / 30;
      expect(m.v! / streetPm).toBeLessThanOrEqual(SWING.pace + 1e-6);
    }
    expect(swinging).toBeGreaterThan(2);
  });

  it('drifts back over the last few centimeters without turning its nose', () => {
    const { world, life } = streetWorld(streetGeometry({ width: 8 }));
    const m = driver(life, 'motorcycle', -120, 1, 6, {
      lat: 0.3,
      maneuver: { kind: 'return', target: 0.5, returning: true },
    });
    life.movers.push(m);
    let steepest = 0;
    for (let i = 0; i < 30 * 20 && m.maneuver; i++) {
      stepStreet(world, 1 / 30);
      steepest = Math.max(steepest, Math.abs(m.latYaw ?? 0));
    }
    expect(m.maneuver).toBeUndefined();
    expect(steepest).toBeLessThanOrEqual(LANE.drift.share * 0.3 + 1e-6);
  });

  it('comes up slowly to a wall over the road, and is not stopped by it at full speed', () => {
    const wall = [spot(-1, -7), spot(1, -7), spot(1, 7), spot(-1, 7), spot(-1, -7)];
    const street = streetWorld(
      streetGeometry({ width: 6, more: (b) => b.area('blocked', [wall]) }),
    );
    const { seen } = drive(street, 'car', -60, 20);
    const near = seen.filter((s) => s.x > -5);
    expect(near.length).toBeGreaterThan(0);
    expect(Math.max(...near.map((s) => s.v))).toBeLessThan(2.2 * TIGHT.pace);
  });

  it.each([
    ['motorcycle', 6],
    ['car', 6],
    ['car', 10],
  ] as const)('takes a %s past on a %d m street without a brake lamp', (kind, width) => {
    const { world, life } = streetWorld(streetGeometry({ width, ends: [-200, 260] }));
    const ahead = driver(life, 'tricycle', -90, 1, 3),
      m = driver(life, kind, -160, 1, 9);
    life.movers.push(ahead, m);
    let [own, fastest, hardest, beside] = [0, 0, 0, Infinity];
    for (let i = 0; i < 30 * 25; i++) {
      const before = [m.v!, ahead.v!];
      stepStreet(world, 1 / 30);
      // The first second they settle to their pace.
      if (i < 30) continue;
      [m, ahead].forEach((one, k) => {
        hardest = Math.max(hardest, ((before[k]! - one.v!) * 30) / streetPm);
      });
      if (m.maneuver) fastest = Math.max(fastest, m.v! / streetPm);
      else if (!fastest) own = Math.max(own, m.v! / streetPm);
      const [a, b] = [placeOf(life, m), placeOf(life, ahead)];
      if (Math.abs(a.x - b.x) < 2)
        beside = Math.min(beside, b.y - a.y - (VEHICLES[kind].width + VEHICLES.tricycle.width) / 2);
    }
    expect(placeOf(life, m).x).toBeGreaterThan(placeOf(life, ahead).x + 20);
    expect(hardest).toBeLessThan(BRAKE.on);
    expect(fastest).toBeLessThan(own + 0.2);
    expect(beside).toBeGreaterThan(0.7);
  });

  it('starts from a standstill to get round someone who stands', () => {
    const { world, life } = streetWorld();
    const jeepney = driver(life, 'jeepney', -60, 1),
      m = driver(life, 'car', -78, 1, 7);
    const site = { ...spot(-60, 4), kind: 'stop' as const, modes: 7, covered: true, queue: [] };
    life.movers.push(jeepney, m);
    life.scenes.services.set(jeepney, {
      site: { ...site, capacity: 6, hx: 1, hy: 0, road: 0, roadWidth: 6, direction: 1 },
      time: 1e3,
      boarded: 0,
      arriving: false,
    });
    jeepney.v = m.v = 0;
    for (let i = 0; i < 20 * 15; i++) stepStreet(world);
    expect(placeOf(life, m).x).toBeGreaterThan(-40);
  });

  it.each([3, 4.5, 6])(
    'does not brake any more once it goes over a lane past one at %s m/s',
    (slow) => {
      const { world, life } = streetWorld(streetGeometry({ width: 8, oneway: 1 }));
      const lane = { lane: 0.9, routing: { seed: 1, turns: 0 } },
        ahead = driver(life, 'jeepney', -95, 1, slow, lane),
        m = driver(life, 'car', -125, 1, 8, lane);
      life.movers.push(ahead, m);
      let [over, hard] = [0, 0];
      for (let i = 0; i < 20 * 25; i++) {
        const v = m.v!,
          moved = Math.abs(life.offsetOf(m) - 2) > 0.1;
        stepStreet(world);
        if (life.travelled(m) > life.travelled(ahead)) break;
        if (!moved) continue;
        over++;
        hard = Math.max(hard, (v - m.v!) / streetPm / 0.05);
      }
      expect(life.travelled(m)).toBeGreaterThan(life.travelled(ahead));
      expect(over).toBeGreaterThan(20);
      expect(hard).toBeLessThan(1.5);
    },
  );

  it('lets one drive in for each that drives out, all of it out of sight', () => {
    const { world, life } = streetWorld(streetGeometry({ width: 8, ends: [-290, 290] }));
    const first = [0, 1, 2, 3].map((i) => driver(life, 'car', 30 + 14 * i, 1, 9));
    life.movers.push(...first);
    // What the view shows; everything stands from 100 m around it on.
    const [west, south] = place(-150, 60),
      [east, north] = place(150, -60);
    const known = new Set(life.movers);
    let least = Infinity;
    for (let i = 0; i < 60 * 30; i++) {
      stepStreet(world, 1 / 30, [west, south, east, north]);
      const there = life.movers.map((m) => ({ m, ...placeOf(life, m) }));
      least = Math.min(least, there.length);
      for (const { m, x } of there) {
        if (!known.has(m)) expect(Math.abs(x)).toBeGreaterThan(180);
        expect(Math.abs(x)).toBeLessThan(251);
        known.add(m);
      }
      for (const a of there)
        for (const b of there)
          if (a !== b && Math.abs(a.y - b.y) < 2) expect(Math.abs(a.x - b.x)).toBeGreaterThan(4.5);
    }
    expect(first.some((m) => life.movers.includes(m))).toBe(false);
    expect(least).toBeGreaterThanOrEqual(3);
    expect(life.movers).toHaveLength(4);
  });

  it('lets nobody show up on top of another as the quality goes up', () => {
    const { world, life, center } = streetWorld(streetGeometry({ width: 8, ends: [-200, 200] }));
    const step = (crowd: number) => {
      world.visible(18, activityLevels(1), center, undefined, undefined, crowd);
      stepStreet(world, 1 / 30);
    };
    // Those with a higher rank stand unseen at the lower quality, and whoever is drawn drives on.
    const rank = 0.5 * activityLevels(1).vehicle,
      under = driver(life, 'car', 0, 1, 9, { rank }),
      clear = driver(life, 'car', 60, 1, 9, { rank }),
      seen = driver(life, 'car', -20, 1, 9);
    life.movers.push(under, clear, seen);
    for (let i = 0; i < 300 && placeOf(life, seen).x < 0; i++) step(0.3);
    expect(placeOf(life, seen).x).toBeGreaterThanOrEqual(0);
    expect(placeOf(life, under).x).toBeCloseTo(0, 5);
    step(1);
    expect(life.movers).toContain(seen);
    expect(life.movers).toContain(clear);
    expect(life.movers).not.toContain(under);
  });

  it('brakes evenly for a stop it sees late', () => {
    const [brake, dt] = [3, 1 / 30];
    let [v, gap, hardest] = [6, 5, 0];
    for (let i = 0; i < 150; i++) {
      const next = Math.min(v, settleFrom(v, gap, 0, brake, 1, dt));
      hardest = Math.max(hardest, (v - next) / dt);
      gap -= (v = next) * dt;
    }
    expect(hardest).toBeLessThan(4.2);
    expect(gap).toBeGreaterThan(-0.05);
    expect(gap).toBeLessThan(0.3);
  });
});
