import { expect, it } from 'vitest';
import { FLOOD, WADE } from '../life/flood';
import { VEHICLES } from '../life/vehicles';
import { craftStamp, Role, type Stamp } from './stamps';
import { crestAt, deepIn, lapsOver, ripplesOf, wades, WADING, wakeOf } from './wading';

/** A character is 0.4 m wide and 0.7 m tall, as at zoom 20.5. */
const [WIDE, TALL] = [0.4, 0.7];
const way = (degrees: number) => {
  const turn = (degrees * Math.PI) / 180;
  const [x, y] = [Math.cos(turn), Math.sin(turn)];
  return [[x / WIDE, y / TALL] as const, [-y / WIDE, x / TALL] as const] as const;
};
const CAR = { ...VEHICLES.car, speed: 2, deep: 0.2, own: 0.3, time: 100 };
const wake = (over: Partial<typeof CAR> = {}, degrees = 0, size = 1) =>
  wakeOf({ ...CAR, ...over }, ...way(degrees), size);
/** How far each mark is ahead and to the right of the middle, m. */
const from = (marks: ReturnType<typeof wake>, degrees: number) => {
  const turn = (degrees * Math.PI) / 180;
  return marks.map(({ across, down }) => {
    const [x, y] = [across * WIDE, down * TALL];
    return [x * Math.cos(turn) + y * Math.sin(turn), y * Math.cos(turn) - x * Math.sin(turn)];
  });
};
const TIMES = Array.from({ length: 24 }, (_, i) => 100 + i / 6);

it('pushes a wave ahead of a vehicle and trails two arms that part behind it, whatever its way', () => {
  for (const degrees of [0, 35, 90, 200, 300]) {
    const marks = TIMES.flatMap((time) => from(wake({ time }, degrees), degrees));
    const ahead = marks.filter(([along]) => along! > CAR.length / 2);
    expect(ahead.length).toBeGreaterThan(TIMES.length);
    for (const [, out] of ahead) expect(Math.abs(out!)).toBeLessThan(CAR.width / 2 + TALL);
    const tail = (from: number, to: number) =>
      marks
        .filter(([along, out]) => -along! >= from && -along! < to && Math.abs(out!) > 0.6)
        .map(([, out]) => out!);
    const [near, far] = [tail(2, 2.6), tail(3, 4)];
    for (const side of [-1, 1]) {
      const reach = (outs: number[]) => Math.max(...outs.map((out) => out * side));
      expect(reach(far)).toBeGreaterThan(reach(near));
    }
  }
});

it('trails further the faster and the deeper it goes, up to a limit, and stands in still water', () => {
  const tail = (over: Partial<typeof CAR>) =>
    Math.max(...TIMES.flatMap((time) => from(wake({ ...over, time }), 0).map(([x]) => -x!)));
  expect(tail({ speed: 3 })).toBeGreaterThan(tail({ speed: 1 }) + 1);
  expect(tail({ deep: 0.4 })).toBeGreaterThan(tail({ deep: 0.1 }) + 0.5);
  expect(tail({ speed: 20, deep: 0.5 })).toBeLessThan(CAR.length / 2 + WADING.trail.most + 1);
  expect(wake({ speed: 0 })).toEqual([]);
  // From afar there is room for a mark or two, and then for none.
  expect(wake({}, 0, WADING.hint).length).toBeLessThanOrEqual(2);
  expect(wake({}, 0, WADING.hint + 1)).toEqual([]);
});

it('is the same for the same vehicle and time, and another for its neighbor', () => {
  expect(wake()).toEqual(wake());
  const look = (own: number) => TIMES.map((time) => JSON.stringify(wake({ own, time }))).join();
  expect(look(0.3)).not.toBe(look(0.8));
});

it('laps over the edges of a drawing in deep water, never over its lamps or its middle', () => {
  const stamp: Stamp = craftStamp('car', 0, 0, [WIDE, TALL], false);
  const roleAt = (across: number, down: number) => {
    const [col, row] = [across + (stamp.cols - 1) / 2, down + (stamp.rows - 1) / 2];
    return stamp.cells[(row * stamp.cols + col) * 2 + 1]!;
  };
  const drawn = Array.from({ length: stamp.cols * stamp.rows }, (_, i) => stamp.cells[i * 2 + 1]!);
  const whole = drawn.filter((role) => role > Role.clear).length;
  let most = 0;
  for (const time of TIMES) {
    expect(lapsOver(stamp, 0.08, 5, time)).toEqual([]);
    const marks = lapsOver(stamp, FLOOD.deepest, 5, time);
    most = Math.max(most, marks.length);
    for (const { across, down } of marks) {
      expect(roleAt(across, down)).toBeGreaterThan(Role.clear);
      expect([Role.head, Role.tail, Role.brake, Role.signal]).not.toContain(roleAt(across, down));
    }
  }
  expect(most).toBeGreaterThan(1);
  // It stays easy to tell what it is.
  expect(most).toBeLessThan(0.3 * whole);
});

it('sends a ring out from each foot as it lands, and one now and then round whoever stands', () => {
  const man = { cols: 5, rows: 5 };
  const going = { heading: 0, own: 0.4, time: 100 };
  const sides = [0, 1].map((flap) => ripplesOf(man, { ...going, flap }).map(({ down }) => down));
  // Heading right, one foot is up the screen from the other.
  expect(Math.max(...sides[0]!)).toBeLessThan(0);
  expect(Math.min(...sides[1]!)).toBeGreaterThan(0);
  const wider = (flap: number) =>
    Math.max(...ripplesOf(man, { ...going, flap }).map(({ across }) => Math.abs(across)));
  expect(wider(2)).toBeGreaterThan(wider(0));
  const rings = Array.from({ length: 60 }, (_, i) =>
    ripplesOf(man, { heading: 0, own: 0.4, time: 100 + i * 0.1 }).map(({ across }) => across),
  );
  const open = rings.filter((ring) => ring.length);
  expect(open.length).toBeGreaterThan(10);
  expect(open.length).toBeLessThan(50);
  for (const ring of open) expect([Math.min(...ring) < 0, Math.max(...ring) > 0]).toEqual([true, true]); // prettier-ignore
});

it('bends a crest round what made it, and knows a sidewalk is higher than its street', () => {
  expect([crestAt(-3, 0), crestAt(3, 0), crestAt(0, 2)]).toEqual(['(', ')', '~']);
  const shallow = WADE.wet + FLOOD.kerb / 2;
  expect([wades(deepIn(shallow, true)), wades(deepIn(shallow, false))]).toEqual([true, false]);
});
