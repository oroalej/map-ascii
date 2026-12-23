import { expect, it } from 'vitest';
import { HoldLine } from './hold';

const cat = { act: 'pet', who: 7, at: [1, 2], pointer: 'mouse' } as const;

it('repeats a hold until the simulation is done with it, and tells of each change once', () => {
  const line = new HoldLine();
  expect(line.message(1)).toBeUndefined();
  const id = line.begin(cat, 1);
  expect(line.message(1)).toEqual({ ...cat, id });
  expect(line.consume({ id, state: 'held' })).toEqual({ id, state: 'held' });
  expect(line.consume({ id, state: 'held' })).toBeUndefined();
  line.move([3, 4]);
  line.end('down');
  line.end('back');
  line.move([5, 6]);
  for (let i = 0; i < 2; i++)
    expect(line.message(1)).toEqual({ ...cat, id, at: [3, 4], done: 'down' });
  expect(line.consume({ id: id + 1, state: 'over' })).toBeUndefined();
  expect(line.consume({ id, state: 'over', landed: 'near' })).toMatchObject({ landed: 'near' });
  expect(line.message(1)).toBeUndefined();
});

it('forgets a hold with the simulation that knew them', () => {
  const line = new HoldLine();
  const id = line.begin(cat, 1);
  expect(line.message(2)).toBeUndefined();
  expect(line.message(1)).toBeUndefined();
  expect(line.consume({ id, state: 'over' })).toBeUndefined();
  expect(line.begin(cat, 2)).not.toBe(id);
});
