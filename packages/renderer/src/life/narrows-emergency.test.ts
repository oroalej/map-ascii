import { describe, expect, it } from 'vitest';
import type { EmergencyTarget } from '@atlas/shared';
import { activityLevels } from './config';
import { EMERGENCY, type EmergencyState } from './emergency';
import { NARROWS } from './narrows';
import { hashString } from './random';
import type { Mover, TileLife } from './simulate';
import { emergencyConfig, emergencyFixture } from './testing/emergency';
import {
  driver,
  inTheWay,
  place,
  placeOf,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
} from './testing/narrow-street';

const pit = inTheWay({ across: [0.6, 4.2], length: 19 });
function street(ends: [number, number] = [-200, 200]) {
  const geo = streetGeometry({ width: 7, ends });
  geo.lineIds![0] = hashString('road');
  return streetWorld(geo);
}
const called = (kind: EmergencyState['kind'], more: Partial<EmergencyState> = {}) => ({
  emergency: {
    ...{ id: 'e', kind, phase: 'responding', lights: true, baseSpeedMps: 8 },
    ...{ remaining: 0, offscreen: 0, run: 1, ...more },
  } as EmergencyState,
});
/** Calls a fire truck to a house on the south side of the street, `to` m east of the middle. */
function toHouse(life: TileLife, at: number, to: number): Mover {
  const house: EmergencyTarget = {
    ...{ id: 'house', kind: 'building', at: place(to), road: 'road' },
    ...{ tangent: [1, 0], side: -1, edge: 0, t: 0 },
  };
  Object.assign(life, { emergencyRouter: { targets: new Map([['house', house]]) } });
  return driver(life, 'firetruck', at, 1, 8, called('fire', { target: 'house' }));
}
const isThere = (life: TileLife, m: Mover) => {
  const stop = life.emergencyArrival(m);
  return (
    !!stop &&
    stop.remaining <= EMERGENCY.arrivalM &&
    m.v! <= 0.1 * streetPm &&
    Math.abs(life.offsetOf(m) - stop.curb) <= EMERGENCY.curbToleranceM
  );
};

describe('a fire truck called to a house by a dug-up lane', () => {
  it.each([
    [0, 'before'],
    [25, 'after'],
    [40, 'after'],
  ] as const)('stops at the curb near by it (%i m from the middle)', (to, where) => {
    const { world, life } = street();
    world.narrows.set('test', [pit]);
    stepStreet(world);
    const truck = toHouse(life, -95, to),
      other = driver(life, 'car', 70, -1);
    life.movers.push(truck, other);
    let took = 0;
    for (; took < 90 && !isThere(life, truck); took += 0.05) stepStreet(world);
    expect(took).toBeLessThan(90);
    const { stops } = world.narrows.get('pit')!,
      { x } = placeOf(life, truck);
    if (where === 'before') expect(x).toBeLessThan(-stops[0]);
    else expect(x).toBeGreaterThan(stops[1]);
    expect(Math.abs(x - to)).toBeLessThan(40);
    // And nobody is shut out for it.
    truck.emergency = { ...truck.emergency!, phase: 'onscene' };
    for (let t = 0; t < 40 && placeOf(life, other).x > -stops[0]; t += 0.05) stepStreet(world);
    expect(placeOf(life, other).x).toBeLessThanOrEqual(-stops[0]);
  });
});

describe('a vehicle that is not out at this hour', () => {
  it.each([
    ['before', -42],
    ['after', 34],
  ] as const)('closes a dug-up lane to nobody from just %s it', (_, at) => {
    const { world, life, center } = street([-290, 290]);
    // With emergency crews about, everyone takes their place in the street, seen or not.
    world.configureEmergency({ ...emergencyConfig }, emergencyFixture().data);
    world.visible(18, { ...activityLevels(1), vehicle: 0.7 }, center);
    world.narrows.set('test', [pit]);
    stepStreet(world);
    const [hidden, further] = [at, 200].map((x) => driver(life, 'jeepney', x, 1, 8, { rank: 0.9 })),
      out = [-60, 65].map((x) => driver(life, 'car', x, x < 0 ? 1 : -1));
    life.movers.push(hidden!, further!, ...out);
    const past = Math.max(...world.narrows.get('pit')!.stops),
      waits = () => out.filter((m) => m.dir * placeOf(life, m).x < past);
    for (let i = 0; i < 40 * 10 && waits().length; i++) stepStreet(world, 0.1);
    expect(waits()).toEqual([]);
    // Only where someone has to get by.
    expect(life.movers).not.toContain(hidden);
    expect(life.movers).toContain(further);
  });
});

describe('an ambulance far from a dug-up lane', () => {
  it('has whoever is before it pull over as anywhere else', () => {
    const { world, life } = street([-290, 290]);
    world.narrows.set('test', [{ ...pit, at: place(215) }]);
    stepStreet(world);
    const ambulance = driver(life, 'ambulance', -230, 1, 8, called('ambulance')),
      slow = driver(life, 'tricycle', -200, 1, 4);
    life.movers.push(ambulance, slow);
    for (let i = 0; i < 40; i++) stepStreet(world);
    expect(placeOf(life, slow).y).toBeGreaterThan(1.8);
    expect(placeOf(life, slow).x).toBeLessThan(215 - NARROWS.look);
  });
});
