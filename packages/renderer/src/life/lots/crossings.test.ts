import { describe, expect, it } from 'vitest';
import type { Mover } from '../simulate';
import { givesWay, shares, stopsWithin, takesTurns, type Crossings } from './crossings';

type Hold = Crossings extends { holds(m: Mover): Iterable<infer H> } ? H : never;

/** What one vehicle has booked, nearest first unless said otherwise; `through`: it could go now. */
function booked(holds: { ahead: number; arrival?: number; since?: number; inside?: true }[]) {
  const all = holds.map(({ ahead, ...hold }) => ({
    ...hold,
    movement: { key: `at ${ahead}`, ahead },
  })) as unknown as Hold[];
  const revoked: string[] = [];
  const crossings: Crossings = {
    holds: () => all,
    at: () => all,
    canEnter: () => false,
    release: (_m, key) => {
      all.splice(
        all.findIndex(({ movement }) => movement.key === key),
        1,
      );
    },
    revokeGrant: (_m, key) => revoked.push(key),
  };
  return { all, revoked, crossings };
}
const stands = { vehicle: 'car', v: 0 } as Mover;

describe('whose turn it is at the way into a lot', () => {
  it('is the same at two crossings right after each other', () => {
    const { all, crossings } = booked([{ ahead: 11 }, { ahead: 0, arrival: 20 }]);
    takesTurns(crossings, stands, 1, 30);
    expect(all.map(({ arrival }) => arrival)).toEqual([20, 20]);
  });

  it('is first of all that of one who stands between them', () => {
    const { all, crossings } = booked([
      { ahead: -6, arrival: 40, since: 40, inside: true },
      { ahead: 1, arrival: 44 },
    ]);
    takesTurns(crossings, stands, 1, 50);
    expect(all[1]!.arrival).toBeLessThan(0);
  });

  it('goes to another if one has the first but not the second', () => {
    const waits = booked([{ ahead: 0, arrival: 20, since: 29.8 }, { ahead: 11 }]);
    takesTurns(waits.crossings, stands, 1, 30);
    expect(waits.revoked).toEqual([]);
    takesTurns(waits.crossings, stands, 1, 30.5);
    expect(waits.revoked).toEqual(['at 0']);
    // Who drives isn't bothered.
    const drives = booked([{ ahead: 5, since: 20 }, { ahead: 16 }]);
    takesTurns(drives.crossings, { ...stands, v: 5 }, 1, 30);
    expect(drives.revoked).toEqual([]);
  });

  it('is kept for nobody who is far from it or stops before it', () => {
    const { all, crossings } = booked([{ ahead: 8 }, { ahead: 19 }]);
    shares(crossings, stands, 9);
    expect(all).toHaveLength(2);
    shares(crossings, stands, 0);
    expect(all).toHaveLength(0);
  });

  it('lets one book nothing beyond a crossing it stops before', () => {
    const { crossings } = booked([{ ahead: 4, arrival: 20 }]);
    expect(stopsWithin(crossings, stands, 7)).toBe(true);
    // The crossing is beyond the edge of the tile, or it can go on, or stands in it already.
    expect(stopsWithin(crossings, stands, 3)).toBe(false);
    expect(stopsWithin({ ...crossings, canEnter: () => true }, stands, 7)).toBe(false);
    expect(stopsWithin(booked([{ ahead: -2, inside: true }]).crossings, stands, 7)).toBe(false);
  });

  it('is one after the other where one turns into the street another comes out of', () => {
    type Way = {
      ahead: number;
      ways: [number, number, number, number];
      since?: number;
      v?: number;
    };
    const room = (one: Way, other: Way & { inside?: true }) => {
      const [own, theirs] = [one, other].map(({ ahead, ways, v = 0, ...hold }) => {
        const [inHx, inHy, outHx, outHy] = ways;
        const m = { vehicle: 'car', v } as Mover;
        return { ...hold, m, movement: { key: 'x', ahead, inHx, inHy, outHx, outHy } };
      }) as unknown as [Hold, Hold];
      const crossings = { holds: () => [own], at: () => [own, theirs] } as unknown as Crossings;
      return givesWay(crossings, own.m, 1);
    };
    // East, and right into a street to the south; north out of it, and right to the east.
    const south: Way['ways'] = [1, 0, 0, 1],
      east: Way['ways'] = [0, -1, 1, 0];
    const waits = { ahead: 4, ways: south, since: 20 };
    expect(room(waits, { ahead: -5, ways: east, since: 21, inside: true })).toBe(4);
    expect(room(waits, { ahead: 6, ways: east, since: 19, v: 3 })).toBe(4);
    // Who has it already, or finds the other one standing, goes on.
    expect(room(waits, { ahead: 6, ways: east, since: 21, v: 3 })).toBeUndefined();
    expect(room(waits, { ahead: 6, ways: east, since: 19 })).toBeUndefined();
    // Neither is anybody else in the way of a right turn.
    expect(room(waits, { ahead: -5, ways: [-1, 0, 0, -1], inside: true })).toBeUndefined();
    expect(
      room({ ...waits, ways: [1, 0, 1, 0] }, { ahead: 0, ways: east, inside: true }),
    ).toBeUndefined();
  });
});
