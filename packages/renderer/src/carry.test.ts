import { beforeEach, expect, it } from 'vitest';
import { bubbleOf, CARRY, Carry, plunge, type CarriedLook, type GroundAt } from './carry';
import type { HoldReceipt } from './life/hold';
import type { VisibleAgent } from './life/simulate';
import { marksAt } from './touch/testing';

/** About 1.1 m. */
const STEP = 1e-5;
const agent = (over: Partial<VisibleAgent> = {}) =>
  ({ kind: 'person', inspectionId: 7, lng: 0, lat: 0, flap: 0, ...over }) as VisibleAgent;
/** The ground each CSS pixel is, which a zoom changes. */
let perPx = STEP;
const groundAt: GroundAt = ([x, y]) => [x * perPx, y * perPx];
beforeEach(() => void (perPx = STEP));

const receipt = (over: Partial<HoldReceipt> = {}): HoldReceipt => ({
  id: 1,
  state: 'over',
  ...over,
});
const picked = (over?: Partial<VisibleAgent>, pointer = 'mouse') =>
  new Carry(agent(over), [10, 0], pointer, 0);
/** Let go of at the pointer, and since 1000 ms on the way to where the simulation has them. */
const landing = (landed: HoldReceipt['landed'], state: HoldReceipt['state'] = 'over') => {
  const carry = picked();
  carry.release(groundAt);
  carry.receipt(receipt({ state, landed }), 1000);
  return carry;
};

it('comes up into the hand, and then stays right under the pointer', () => {
  const carry = picked();
  const rising = carry.look(1000 * (CARRY.rise / 2), groundAt)!;
  expect(rising.up).toBeCloseTo(0.5);
  expect(rising.agent.lng).toBeCloseTo(5 * STEP);
  expect(carry.look(400, groundAt)).toMatchObject({ up: 1, agent: { lng: 10 * STEP } });
  carry.move([30, 0]);
  expect(carry.look(401, groundAt)!.agent.lng).toBeCloseTo(30 * STEP);
  perPx = STEP / 2;
  expect(carry.look(402, groundAt)!.agent.lng).toBeCloseTo(15 * STEP);
});

it('is higher over a finger, which would hide them', () => {
  expect(picked().look(400, groundAt)!.clear).toBe(0);
  expect(picked({}, 'touch').look(400, groundAt)!.clear).toBe(CARRY.finger);
});

it('hangs on where they were let go until the simulation has put them somewhere', () => {
  const carry = picked();
  expect(carry.release(groundAt)).toEqual([10 * STEP, 0]);
  carry.move([90, 0]);
  carry.receipt(receipt({ state: 'held' }), 500);
  expect(carry.look(9000, groundAt)).toMatchObject({ up: 1, agent: { lng: 10 * STEP } });
});

it('hops to where they landed, longer the farther it is, and is done', () => {
  const near = agent({ lng: 14 * STEP }),
    far = agent({ lng: 200 * STEP });
  const down = 1000 + 1000 * CARRY.hop.least;
  const halfway = landing('near').look(1200, groundAt, near)!;
  expect(halfway.up).toBeGreaterThan(CARRY.leap / 2);
  expect(halfway.agent.lng).toBeGreaterThan(10 * STEP);
  expect(halfway.agent.lng).toBeLessThan(14 * STEP);
  expect(landing('near').look(down + 100, groundAt, near)).toBeUndefined();
  expect(landing('near').look(down + 100, groundAt, far)).toBeDefined();
  expect(landing('near').look(1001 + 1000 * CARRY.hop.most, groundAt, far)).toBeUndefined();
});

it('falls into the water where they were let go, and only then hops onto the bank', () => {
  const bank = agent({ lng: 14 * STEP });
  const carry = landing('water');
  expect(carry.look(1100, groundAt, bank)!.up).toBeCloseTo(0.5);
  const under = carry.look(1000 + 1000 * CARRY.fall, groundAt, bank)!;
  expect(under.up).toBeCloseTo(0);
  expect(under.agent.lng).toBeCloseTo(10 * STEP);
  const out = carry.look(1400, groundAt, bank)!;
  expect(out.up).toBeGreaterThan(0.3);
  expect(out.agent.lng).toBeGreaterThan(under.agent.lng);
  expect(carry.thuds).toBe(false);
  expect(landing('there').thuds).toBe(true);
});

it.each([
  ['refused', undefined],
  ['over', 'back'],
  ['over', 'gone'],
] as const)('goes back where they stood when they are %s, %s', (state, landed) => {
  const carry = landing(landed, state);
  const looks: CarriedLook[] = [];
  for (let now = 1000, look; (look = carry.look(now, groundAt)); now += 5) looks.push(look);
  const { agent, up } = looks.at(-1)!;
  expect(agent.lng).toBeLessThan(0.5 * STEP);
  expect(up).toBeLessThan(0.1);
});

it('has whoever hangs there upright, and a vehicle headed as it was, its lamps off', () => {
  const ahead: [number, number] = [STEP, 0];
  const lamps = { kind: 'hazard', on: true } as VisibleAgent['lamps'];
  expect(picked({ ahead }).look(400, groundAt)!.agent.ahead).toBeUndefined();
  const { agent } = picked({ kind: 'vehicle', vehicle: 'tricycle', ahead, lamps, speed: 5 }).look(
    400,
    groundAt,
  )!;
  expect(agent.ahead![0] - agent.lng).toBeCloseTo(STEP);
  expect([agent.lamps, agent.speed]).toEqual([undefined, undefined]);
});

it('is scared, over their head however high they are held', () => {
  const bubble = (pointer: string) => bubbleOf(picked({}, pointer).look(400, groundAt)!, 20);
  expect(bubble('mouse')).toMatchObject({ at: [10 * STEP, 0], bubble: { mood: 'scared' } });
  const high = (pointer: string) => bubble(pointer).bubble!.up!;
  expect(high('touch')).toBeGreaterThan(high('mouse') + 2);
});

it('splashes once they are down in the water', () => {
  const drawn = (age: number) => marksAt(plunge([0, 0], 19.6), age).length;
  expect(drawn(CARRY.fall / 2)).toBe(0);
  expect(drawn(CARRY.fall + 0.3)).toBeGreaterThan(0);
});
