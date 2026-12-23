import { beforeEach, expect, it, vi } from 'vitest';
import type { HoldReceipt } from '../life/hold';
import type { VisibleAgent } from '../life/simulate';
import { Hand, type HandMap } from './hand';

const agent = (over: Partial<VisibleAgent> = {}) =>
  ({ kind: 'person', inspectionId: 7, lng: 1, lat: 2, flap: 0, ...over }) as VisibleAgent;
const cat = agent({ kind: 'cat' });

let now = 0,
  generation = 1;
const map = {
  groundAt: vi.fn<HandMap['groundAt']>(([x, y]) => [x / 1000, y / 1000]),
  generation: () => generation,
  zoom: () => 20,
  find: vi.fn<HandMap['find']>(),
  shown: vi.fn<HandMap['shown']>(),
  drop: vi.fn(),
  stir: vi.fn<HandMap['stir']>(),
  heard: vi.fn<HandMap['heard']>(),
};
const heard = () => map.heard.mock.calls.map(([{ kind }]) => kind);
let hand: Hand;
beforeEach(() => {
  vi.clearAllMocks();
  map.find.mockReset();
  map.shown.mockReset().mockReturnValue(true);
  [now, generation] = [1000, 1];
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  hand = new Hand(map);
});
const answer = (receipt: Omit<HoldReceipt, 'id'>) =>
  hand.answer({ id: hand.message()!.id, ...receipt });
const look = () => hand.look(now, map.groundAt);
const lift = () => hand.take({ act: 'lift', agent: agent() }, [10, 20], 'mouse');

it('tells the simulation where whoever is carried is, until it has set them down', () => {
  const grip = lift();
  expect(hand.message()).toMatchObject({ act: 'lift', who: 7, at: [0.01, 0.02], pointer: 'mouse' });
  answer({ state: 'held' });
  grip.move!([50, 60]);
  expect(hand.message()).toMatchObject({ at: [0.05, 0.06] });
  grip.end(false);
  grip.move!([90, 90]);
  expect(hand.message()).toMatchObject({ at: [0.05, 0.06], done: 'down' });
  answer({ state: 'over', landed: 'there' });
  expect(hand.message()).toBeUndefined();
  expect(map.drop).not.toHaveBeenCalled();
});

it('is heard as they are picked up, and as they touch the ground again', () => {
  const grip = lift();
  expect(heard()).toEqual([]);
  answer({ state: 'held' });
  answer({ state: 'held' });
  expect(heard()).toEqual(['lift']);
  grip.end(false);
  map.find.mockReturnValue(agent({ lng: 3 }));
  answer({ state: 'over', landed: 'near' });
  now += 100;
  expect(look()).toBeDefined();
  expect([hand.full, heard()]).toEqual([true, ['lift']]);
  now += 2000;
  expect(look()).toBeUndefined();
  expect(hand.full).toBe(false);
  look();
  expect(heard()).toEqual(['lift', 'land']);
  expect(map.heard.mock.lastCall![0]).toMatchObject({ lng: 3, lat: 2 });
});

it('stands where they landed until the picture has them there too', () => {
  lift().end(false);
  map.find.mockReturnValue(agent({ lng: 3 }));
  map.shown.mockReturnValue(false);
  answer({ state: 'over', landed: 'there' });
  now += 2000;
  expect(look()).toMatchObject({ up: 0, agent: { lng: 3, lat: 2 } });
  expect(heard()).toEqual([]);
  map.shown.mockReturnValue(true);
  expect(look()).toBeUndefined();
  expect(heard()).toEqual(['land']);
});

it('splashes, and is heard to, where they fall into the water', () => {
  lift().end(false);
  answer({ state: 'over', landed: 'water' });
  expect(map.stir.mock.calls[0]![0][0]!.at).toEqual([0.01, 0.02]);
  now += 3000;
  look();
  expect(map.heard.mock.calls).toEqual([
    [expect.objectContaining({ kind: 'land', water: true, lng: 0.01, lat: 0.02 })],
  ]);
});

it('strokes a pet where it is, and lets go when the hand goes off', () => {
  const grip = hand.take({ act: 'pet', agent: cat }, [10, 20], 'mouse');
  answer({ state: 'held' });
  expect([heard(), hand.full, look()]).toEqual([['pet'], false, undefined]);
  expect(hand.petting).toBe(7);
  grip.move!([30, 20]);
  expect(hand.message()).toEqual(expect.objectContaining({ act: 'pet', at: [1, 2] }));
  expect(hand.message()).not.toHaveProperty('done');
  expect(map.drop).not.toHaveBeenCalled();
  map.drop.mockImplementationOnce(() => grip.end(true));
  grip.move!([60, 20]);
  expect(map.drop).toHaveBeenCalledOnce();
  expect(hand.message()).toHaveProperty('done', 'down');
  // It lies there a little longer.
  map.find.mockReturnValue(agent({ kind: 'cat', rest: 'purr' }));
  expect(hand.petting).toBe(7);
  map.find.mockReturnValue(cat);
  expect(hand.petting).toBeUndefined();
});

it('lets go when the simulation will not have it, and puts them back when the map moves on', () => {
  lift();
  expect(hand.petting).toBeUndefined();
  answer({ state: 'refused' });
  expect(map.drop).toHaveBeenCalledOnce();
  expect(heard()).toEqual([]);
  lift().end(true);
  expect(hand.message()).toHaveProperty('done', 'back');
});

it('is empty in another simulation, which knows nobody of the last', () => {
  lift();
  generation = 2;
  expect(hand.message()).toBeUndefined();
  expect(hand.full).toBe(false);
  lift();
  hand.clear();
  expect(look()).toBeUndefined();
});
