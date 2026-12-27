import { expect, it } from 'vitest';
import {
  CELL_TINTS,
  headlightLook,
  HEADS,
  oneLamp,
  OUT_HEADS,
  PLAIN_HEADS,
  type HeadlightLook,
} from './headlight-looks';
import { BRAKE_GLOW, FLASH_BEAM } from './lamps';
import { TORCH_LIGHT } from './lights';
import { ARC_LIGHT, BEACON_LIGHT, FIRE_LIGHT } from '../power/mark';
import { SIGNAL_VEHICLES } from './turn-signals';
import type { CraftType } from './vehicles';

const many = (vehicle: CraftType, count = 2000) =>
  Array.from({ length: count }, (_, i) => headlightLook({ inspectionId: i * 7 + 1, vehicle }));
const share = (looks: HeadlightLook[], of: (look: HeadlightLook) => boolean) =>
  looks.filter(of).length / looks.length;

it('keeps the lamps of each vehicle, whoever else was asked for in between', () => {
  const one = { inspectionId: 12, vehicle: 'car' } as const;
  const first = { ...headlightLook(one) };
  many('jeepney', 5000);
  expect(headlightLook(one)).toEqual(first);
  // Nobody knows anything of this one.
  expect(headlightLook({ vehicle: 'car' })).toMatchObject({ kind: 'halogen', reach: 1, lamps: [1, 1] }); // prettier-ignore
});

it('has old yellow lamps mostly on jeepneys and tricycles, and white ones on cars', () => {
  const [cars, jeepneys, tricycles] = (['car', 'jeepney', 'tricycle'] as const).map((v) => many(v));
  const kinds = (looks: HeadlightLook[]) => new Set(looks.map(({ kind }) => kind));
  expect(kinds(cars!)).toEqual(new Set(['old', 'halogen', 'white', 'icy']));
  for (const older of [jeepneys!, tricycles!]) {
    expect(share(older, ({ kind }) => kind === 'old')).toBeGreaterThan(0.35);
    expect(share(older, ({ kind }) => kind === 'white')).toBeLessThan(0.1);
  }
  expect(share(cars!, ({ kind }) => kind === 'white')).toBeGreaterThan(0.25);
  expect(share(cars!, ({ kind }) => kind === 'old')).toBeLessThan(0.12);
});

it('makes no two quite alike, within what lamps do', () => {
  const cars = many('car');
  expect(new Set(cars.map(({ reach, spread }) => `${reach} ${spread}`)).size).toBeGreaterThan(1990);
  for (const { cool, reach, spread, strength, hard, told } of cars) {
    expect(Math.min(cool, hard)).toBeGreaterThanOrEqual(0);
    expect(Math.max(cool, hard)).toBeLessThanOrEqual(1);
    expect(reach).toBeGreaterThan(0.55);
    expect(reach).toBeLessThan(1.3);
    expect(spread).toBeLessThan(1.8);
    expect(strength).toBeGreaterThan(0.6);
    expect(told).toBeGreaterThan(PLAIN_HEADS);
    expect(told).toBeLessThan(HEADS.all);
  }
});

it('has one of two lamps out now and then, never both, and none on what has only one', () => {
  const dark = ({ lamps }: HeadlightLook) => !lamps[0] || !lamps[1];
  const jeepneys = many('jeepney');
  expect(share(jeepneys, dark)).toBeGreaterThan(0.03);
  expect(share(jeepneys, dark)).toBeLessThan(0.1);
  expect(jeepneys.some(({ lamps }) => !lamps[0] && !lamps[1])).toBe(false);
  // The drawing knows which one.
  for (const { lamps, told } of jeepneys) expect((told - 1) & 3).toBe(+!lamps[0] + 2 * +!lamps[1]);
  expect((OUT_HEADS - 1) & 3).toBe(3);
  for (const vehicle of SIGNAL_VEHICLES)
    if (oneLamp(vehicle) || ['ambulance', 'police', 'firetruck'].includes(vehicle))
      expect(many(vehicle).every(({ lamps }) => lamps[0] === 1 && lamps[1] === 1)).toBe(true);
});

it('tells its colors from every other light on the cells', () => {
  const others = [0, ...[BRAKE_GLOW, FLASH_BEAM, TORCH_LIGHT, ARC_LIGHT, BEACON_LIGHT, FIRE_LIGHT].map(({ seed }) => seed)]; // prettier-ignore
  const own = CELL_TINTS.map(({ seed }) => seed);
  expect(new Set(own).size).toBe(own.length);
  for (const seed of own) {
    expect(others).not.toContain(seed);
    expect(seed).toBeLessThan(32);
  }
});
