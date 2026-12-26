import type { RebuiltStreet } from '@atlas/shared';
import { expect, it } from 'vitest';
import { placeAt } from '../../wildlife/frog-testing';
import type { WildScene } from '../../wildlife/scene';
import { GROUND } from '../testing';
import { REBUILDERS, Rebuilders, swingAt } from './crew';
import { dayOf, streetOf } from './index';

const STREET: RebuiltStreet = {
  ...{ id: 'osm:way/1', name: 'Long Avenue', wide: 12, days: [100, 200], every: 24 },
  line: [placeAt(0, 0), placeAt(400, 0)],
  mouths: [[100, -1, 3], [250, 1, 3]],
  room: [Array(17).fill(3.6), Array(17).fill(3.6)],
}; // prettier-ignore
const street = streetOf(STREET, GROUND);
const scene = (over: Partial<WildScene> = {}) =>
  ({
    ...{ clock: 10, time: 5000, minutes: 600, midnight: 0, zoom: 18, wide: 1, tall: 2, rain: 0 },
    ...{ agents: [], tiles: [], fixtures: [], storm: false },
    bounds: [...placeAt(-50, 100), ...placeAt(450, -100)],
    ...over,
  }) as unknown as WildScene;
const added = (day: number | undefined, over?: Partial<WildScene>) =>
  new Rebuilders([street], GROUND, dayOf(() => day)).update(scene(over)).added ?? []; // prettier-ignore
const x = ({ lng, lat }: { lng: number; lat: number }) =>
  GROUND.meters([lng, lat])[0] - GROUND.meters(placeAt(0, 0))[0];

it('has room beside it where no house stands, and none where another street comes in', () => {
  expect(street.room(30, 1)).toBe(3.6);
  expect(street.mouth(101, -1)).toBe(true);
  expect(street.mouth(101, 1)).toBe(false);
});

it('is at work on one block by day, between its cones', () => {
  const all = added(130);
  const diggers = all.filter(({ vehicle }) => vehicle === 'excavator');
  expect(diggers).toHaveLength(2);
  for (const { boom, parked } of diggers) {
    expect(parked).toBeUndefined();
    expect(boom).toBeDefined();
  }
  const crew = all.filter(({ people }) => people?.[0]?.kind === 'crew');
  expect(crew.length).toBeGreaterThan(5);
  expect(all.some(({ fieldLabel }) => fieldLabel?.startsWith('Neighbor'))).toBe(true);
  const cones = all.filter(({ works }) => works?.kind === 'cone');
  expect(cones.length).toBeGreaterThan(20);
  expect(cones.filter(({ works }) => works?.lamp).length).toBeGreaterThan(8);
  for (const one of all) {
    expect(x(one)).toBeGreaterThan(100);
    expect(x(one)).toBeLessThan(250);
  }
});

it('leaves its machines and cones there at night and in a storm, and nothing before or after', () => {
  for (const over of [{ minutes: 1300 }, { storm: true }]) {
    const all = added(130, over);
    expect(all.some(({ people }) => people)).toBe(false);
    expect(all.filter(({ vehicle }) => vehicle).map(({ parked }) => parked)).toEqual([true, true]);
    expect(all.some(({ works }) => works?.kind === 'cone')).toBe(true);
  }
  for (const day of [undefined, 90, 300]) expect(added(day)).toEqual([]);
  expect(added(130, { wide: 9 })).toEqual([]);
});

it('swings its bucket without a jump, full on the way to the heap and empty on the way back', () => {
  const { digs, turns, tips } = REBUILDERS.swing;
  const round = digs + tips + 2 * turns;
  let before = swingAt(0).over;
  for (let clock = 0; clock < 2 * round; clock += 0.05) {
    const { over } = swingAt(clock);
    expect(Math.abs(over - before)).toBeLessThan(0.05);
    before = over;
  }
  expect(swingAt(digs + turns / 2).full).toBe(true);
  expect(swingAt(round - turns / 2).full).toBe(false);
});

it('answers whoever clicks one of the crew', () => {
  const all = new Rebuilders([street], GROUND, dayOf(() => 130)); // prettier-ignore
  const crew = (time: number) => all.update(scene({ time })).added!.filter(({ people }) => people?.[0]?.kind === 'crew'); // prettier-ignore
  const [first] = crew(5000);
  all.poke([first!.lng, first!.lat]);
  expect(crew(5000.1)[0]!.emoji).toMatchObject({ mood: 'wave', poke: true });
  expect(crew(5004)[0]!.emoji?.poke).toBeUndefined();
});
