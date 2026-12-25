import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { Onlookers, ONLOOKERS, inTheOpen } from './onlookers';
import { HERE, placeAt, sceneOn } from './frog-testing';

const base = sceneOn(() => 'terrain');
const one = (east: number, id: number, over: object = {}) => {
  const [lng, lat] = placeAt(east, 0);
  return { kind: 'person', lng, lat, flap: 0, inspectionId: id, ...over } as VisibleAgent;
};
const always = { reach: 6, chance: 1 };
const { after, shows, rests, own } = ONLOOKERS;

it('has the nearest one show it, a moment later, for as long as it can be read', () => {
  const others = new Onlookers('dusty');
  const agents = [one(5, 1), one(2, 2), one(9, 3)];
  const at = (clock: number) => others.show({ ...base, agents, clock });
  expect(others.ask({ ...base, agents, clock: 0 }, HERE, always)).toBe(true);
  expect(at(after / 2)).toBeUndefined();
  const shown = at(after)!;
  expect([...shown.keys()]).toEqual([1]);
  expect(shown.get(1)).toMatchObject({ inspectionId: 2, emoji: { subject: 'person', mood: 'dusty' } }); // prettier-ignore
  expect(at(after + shows - 0.1)!.get(1)!.emoji!.id).toBe(shown.get(1)!.emoji!.id);
  expect(at(after + shows)).toBeUndefined();
});

it('leaves alone whoever is far off or has something else on their mind', () => {
  const others = new Onlookers('dusty');
  const busy = [one(7, 1), one(1, 2, { speech: {} }), one(1, 3, { emoji: {} }), one(1, 4, { aboard: true }), one(1, 5, { kind: 'vehicle', vehicle: 'tricycle' })]; // prettier-ignore
  expect(others.ask({ ...base, agents: busy, clock: 0 }, HERE, always)).toBe(false);
  // As far to the north as to the side.
  const [lng, lat] = placeAt(0, -40);
  const north = [one(0, 7, { lng, lat })];
  expect(others.ask({ ...base, agents: north, clock: 0 }, HERE, { reach: 38, chance: 1 })).toBe(false); // prettier-ignore
  expect(new Onlookers('dusty').ask({ ...base, agents: north, clock: 0 }, HERE, { reach: 45, chance: 1 })).toBe(true); // prettier-ignore
  // One who has begun to talk meanwhile.
  const agents = [one(1, 6)];
  expect(others.ask({ ...base, agents, clock: 0 }, HERE, always)).toBe(true);
  expect(others.show({ ...base, agents: [one(1, 6, { speech: {} })], clock: 1 })).toBeUndefined();
  expect(others.show({ ...base, agents, clock: 1.1 })!.size).toBe(1);
});

it('has whoever rides in the open show it as a driver, and nobody behind glass', () => {
  const others = new Onlookers('dusty');
  const ride = (vehicle: string) => [one(1, 1, { kind: 'vehicle', vehicle })];
  const ask = (agents: VisibleAgent[]) =>
    others.ask({ ...base, agents, clock: 0 }, HERE, { ...always, who: inTheOpen });
  expect(ask(ride('car'))).toBe(false);
  expect(ask(ride('motorcycle').map((agent) => ({ ...agent, parked: true })))).toBe(false);
  expect(ask(ride('motorcycle'))).toBe(true);
  const shown = others.show({ ...base, agents: ride('motorcycle'), clock: 1 })!;
  expect(shown.get(0)!.emoji).toMatchObject({ subject: 'driver' });
});

it('is now and then: one at a time, and the same one not again for a while', () => {
  const others = new Onlookers('mired');
  const agents = [one(1, 1), one(2, 2)];
  const who: number[] = [];
  for (let clock = 0; clock < own; clock += 0.5) {
    if (!others.ask({ ...base, agents, clock }, HERE, always)) continue;
    who.push([...others.show({ ...base, agents, clock: clock + after })!.keys()][0]!);
    // Until then nobody else does.
    expect(clock % rests).toBe(0);
  }
  expect(who).toEqual([0, 1]);
  // Some never do, however often it happens beside them.
  const shy = new Onlookers('mired');
  expect(shy.ask({ ...base, agents, clock: 0 }, HERE, { reach: 6, chance: 0 })).toBe(true);
  expect(shy.show({ ...base, agents, clock: 1 })).toBeUndefined();
  others.clear();
  expect(others.ask({ ...base, agents, clock: 0 }, HERE, always)).toBe(true);
});
