import { tileToLngLat, type TileAddress } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { metersPerUnit } from '../raster/geometry';
import { bodiesOf, CALLED_TRICYCLES, onWay, type Other } from './called-tricycles';
import { DISMISSAL_LIFE, dismissalLife } from './dismissal';
import { LET_OUT } from './crowds/let-out';
import { LifeBuilder, LifeLine } from './geometry';
import { bodiesOverlap } from './occupancy';

const tile: TileAddress = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
const GATE = { x: 2048, y: 2048 };
/** A school beside a road from west to east, so wide, and so far east, m: another gate is another draw. */
function town(width = 8, east = 0) {
  const b = new LifeBuilder();
  const { x, y } = GATE;
  b.line([{ x: 0, y }, { x, y }, { x: 4095, y }], LifeLine.roadMid, width); // prettier-ignore
  b.place({ x: x + east * pm, y: y - 30 * pm }, 'school', 20 * pm);
  return b.finish();
}
/** A place so far east and south of the gate, m. */
const place = (east: number, south: number) =>
  tileToLngLat(tile, { x: GATE.x + east * pm, y: GATE.y + south * pm });
const vehicle = (east: number, south: number, more: Partial<Other> = {}): Other => {
  const [[lng, lat], ahead] = [place(east, south), place(east + 1, south)];
  return { lng, lat, ahead, vehicle: 'car', parked: true, ...more };
};
type Around = (age: number) => Other[];
const STEP = 0.25;
/** Those that come for the bell of the school, from one step to the next, and who else is about. */
function* bell(
  around: Around = () => [],
  { width = 8, east = 0, from = 0, to = 115, again = [] as number[] } = {},
) {
  // As crowds/let-out.ts has them: each is told of for so long.
  const runs = (age: number) =>
    [0, ...again].flatMap((at, id) => (age >= at && age < at + LET_OUT.waits ? [{ id, age: age - at }] : [])); // prettier-ignore
  const tiles = [{ tile, geo: town(width, east) }];
  for (let age = from; age < to; age += STEP) {
    const others = around(age);
    const agents = dismissalLife({ ...{ tiles, others, after: 0, time: 0, center: place(0, 0), crowd: 1 }, called: runs(age).map(({ id, age }) => ({ id, at: place(east, 0), age })) }); // prettier-ignore
    yield { age, agents, bodies: bodiesOf(agents, tile, pm), others: bodiesOf(others, tile, pm) };
  }
}
/** How many came, and in how many steps one of them was in another, or in one of the others. */
function watch(...args: Parameters<typeof bell>) {
  const seen = new Set<number>();
  let own = 0,
    hits = 0,
    most = 0,
    last = 0;
  for (const { age, agents, bodies, others } of bell(...args)) {
    for (const { drawSeed } of agents) seen.add(drawSeed!);
    most = Math.max(most, agents.length);
    if (agents.length) last = age;
    bodies.forEach((one, i) => {
      own += +bodies.slice(i + 1).some((other) => bodiesOverlap(one, other, 0));
      hits += +others.some((other) => bodiesOverlap(one, other, 0));
    });
  }
  return { came: seen.size, own, hits, most, last };
}
const [FEW, MANY] = DISMISSAL_LIFE.tricycles;

describe('the tricycles that a visitor’s bell calls', () => {
  it('come and leave without driving through each other', () => {
    // Some gates have them stand before it, some after it.
    for (const east of [0, 5, 10, 15, 20, 25]) {
      const { came, own, last } = watch(undefined, { east });
      expect(came).toBeGreaterThanOrEqual(FEW);
      expect(came).toBeLessThanOrEqual(MANY);
      expect(own).toBe(0);
      expect(last).toBeGreaterThan(CALLED_TRICYCLES.leaves);
      expect(last).toBeLessThan(CALLED_TRICYCLES.latest + 10);
    }
  });
  it('come once more for the next bell, once those of the first have left', () => {
    for (const next of [71, 74, 82, 90, 105, 109])
      for (const east of [0, 5, 10, 15, 20, 25]) {
        const first = watch(undefined, { east }),
          both = watch(undefined, { east, again: [next], to: next + 115 });
        expect([both.own, both.most], `${next}, ${east}`).toEqual([0, first.came]);
        const last = new Map<number, { x: number; y: number; parked: boolean }>();
        let came = 0;
        for (const { age, agents, bodies } of bell(undefined, {
          east,
          again: [next],
          to: next + 115,
        })) {
          // prettier-ignore
          const seen = new Map(agents.map(({ drawSeed }, i) => [drawSeed!, bodies[i]!]));
          for (const [id, { x, y, parked }] of last) {
            const now = seen.get(id);
            // Nobody leaps, and whoever stands there drives off first.
            if (now) expect(Math.hypot(now.x - x, now.y - y), `${next}, ${age}`).toBeLessThan(4);
            else expect(parked, `${next}, ${age}`).toBe(false);
          }
          for (const id of seen.keys()) came += +!last.has(id);
          last.clear();
          for (const [id, body] of seen) last.set(id, body);
        }
        expect(came, `${next}, ${east}`).toBe(2 * first.came);
      }
  });
  it('stand where nobody is parked, and drive past those who are, in a narrow street as well', () => {
    // Cars at both curbs, or at one where there is no room for more, with a gap here and there.
    for (const width of [6.4, 8, 10]) {
      const curb = width / 2 - 1.2;
      const cars = [-40, -30, -6, 4, 9, 24, 45].flatMap((x) => [vehicle(x, curb), ...(width > 7 ? [vehicle(x + 3, -curb)] : [])]); // prettier-ignore
      const { came, own, hits } = watch(() => cars, { width });
      expect([own, hits], `${width}`).toEqual([0, 0]);
      expect(came, `${width}`).toBeGreaterThan(0);
    }
  });
  it('set off only while the way is free', () => {
    // A truck comes along their side of the street and stops for a while.
    const truck: Around = (age) => [
      vehicle(age < 12 ? -60 + 3 * age : -24 + 8 * Math.max(0, age - 20), 2, {
        ...{ vehicle: 'truck', parked: false },
      }),
    ];
    const { came, hits } = watch(truck);
    expect(came).toBeGreaterThanOrEqual(FEW);
    expect(hits).toBe(0);
    // Where somebody never goes on, nobody comes.
    expect(watch(() => [vehicle(-20, 2, { parked: false }), vehicle(20, 2, { parked: false }), vehicle(-20, -2, { parked: false }), vehicle(20, -2, { parked: false })]).came).toBe(0); // prettier-ignore
  });
  it('are there already for whoever looks later, and are gone after a while', () => {
    const [first] = bell(undefined, { from: 30 });
    expect(first!.agents.length).toBeGreaterThanOrEqual(FEW);
    expect(first!.agents.every(({ parked }) => parked)).toBe(true);
    expect(watch(undefined, { from: 80 }).came).toBe(0);
  });
  it('face the way they drive, and stop at the curb', () => {
    const road = {
      at: (u: number, aside: number) => ({ x: u, y: aside, hx: 1, hy: 0 }),
      ...{ curb: 3, lane: 1 },
    };
    expect(onWay(road, 10, 0)).toEqual({ x: 10, y: 3, hx: 1, hy: 0 });
    expect(onWay(road, 10, -30)).toMatchObject({ x: -20, y: 1 });
    expect(onWay(road, 10, -6)!.hy).toBeGreaterThan(0.1);
    expect(onWay(road, 10, 6)!.hy).toBeLessThan(-0.1);
  });
});
