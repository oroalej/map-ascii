import { expect, it } from 'vitest';
import { FLOOD, WADE } from '../life/flood';
import { VEHICLES } from '../life/vehicles';
import { crestAt, deepIn, wades, WADING, Wash } from './wading';

/** A character is 0.4 m wide and 0.7 m tall, as at zoom 20.5, and a degree is a meter. */
const cell = [0.4, 0.7] as const;
const scale = { degrees: [1, 1], cell } as const;
const DT = 1 / 30;
const man = { cols: 5, rows: 5 };
type Seen = { glyph: string; x: number; y: number };
/** Goes on for so many seconds, `each` frame at another time, and returns what is on the water after each. */
function film(wash: Wash, seconds: number, each: (time: number) => void, from = 100) {
  return Array.from({ length: Math.round(seconds / DT) }, (_, i) => {
    const time = from + i * DT;
    wash.begin(time, scale);
    each(time);
    const seen: Seen[] = [];
    wash.each((glyph, x, y) => seen.push({ glyph, x, y }));
    return seen;
  });
}
/** A car that goes east at `speed`, m/s, from 0 at 100 s on. */
const east = (wash: Wash, speed: number, deep = 0.2, small = false) => {
  let bow: ReturnType<Wash['drives']> = [];
  const step = (time: number) => {
    const at = { lng: (time - 100) * speed, lat: 0 };
    bow = wash.drives({ id: 7, ...at, deep, ahead: [1, 0] }, VEHICLES.car, small);
  };
  return { step, bow: () => bow };
};

it('trails two arms that part behind a vehicle, and nothing ahead of it', () => {
  const wash = new Wash();
  const seen = film(wash, 6, east(wash, 2).step).at(-1)!;
  const x = 6 * 2;
  expect(seen.length).toBeGreaterThan(8);
  for (const one of seen) expect(one.x).toBeLessThan(x);
  for (const side of [-1, 1]) {
    const arm = seen.filter(({ y }) => y * side > VEHICLES.car.width / 2).sort((a, b) => a.x - b.x);
    expect(arm.length).toBeGreaterThan(3);
    expect(arm[0]!.y * side).toBeGreaterThan(arm.at(-1)!.y * side + 0.4);
  }
});

it('trails further the faster and the deeper it goes, up to a limit', () => {
  const tail = (speed: number, deep?: number) => {
    const wash = new Wash();
    const seen = film(wash, 6, east(wash, speed, deep).step).at(-1)!;
    return 6 * speed - Math.min(...seen.map(({ x }) => x));
  };
  expect(tail(3)).toBeGreaterThan(tail(1) + 1);
  expect(tail(2, 0.4)).toBeGreaterThan(tail(2, 0.1) + 0.5);
  expect(tail(12, 0.5)).toBeLessThan(VEHICLES.car.length + WADING.trail + 1);
});

it('leaves the wake where it was made, until it has worn off, when the vehicle stops', () => {
  const wash = new Wash();
  const car = east(wash, 2);
  const stop = (time: number) => car.step(Math.min(time, 104));
  const frames = film(wash, 9, stop);
  const [going, after, later] = [3.9, 4.6, 8.5].map((s) => frames[Math.round(s / DT)]!);
  // No crest is anywhere else from one frame to the next, but a little further out.
  frames.slice(1).forEach((seen, i) => {
    for (const { x, y } of seen) {
      const near = frames[i]!.some((was) => Math.hypot(was.x - x, was.y - y) < 0.05);
      const born = x < Math.min(8, (i + 1) * DT * 2) && Math.abs(y) < 2;
      expect(near || born).toBe(true);
    }
  });
  expect(after!.length).toBeGreaterThan(0.4 * going!.length);
  expect(later).toEqual([]);
});

it('pushes a wave ahead that comes and goes with its pace', () => {
  const wash = new Wash();
  const car = east(wash, 2);
  film(wash, 0.1, car.step);
  expect(car.bow()).toEqual([]);
  film(wash, 3, car.step, 100.1);
  expect(car.bow().length).toBeGreaterThan(2);
  for (const { across, down } of car.bow()) {
    expect(across * cell[0]).toBeGreaterThan(VEHICLES.car.length / 2);
    expect(Math.abs(down * cell[1])).toBeLessThan(VEHICLES.car.width / 2 + cell[1]);
  }
  const stands = (time: number) => (time < 103 ? car.step(time) : car.step(103));
  film(wash, 0.2, stands, 103.1);
  expect(car.bow().length).toBeGreaterThan(2);
  film(wash, 3, stands, 103.3);
  expect(car.bow()).toEqual([]);
});

it('is only the churned water behind it from afar, and none that was not driven', () => {
  const wash = new Wash();
  const far = film(wash, 4, east(wash, 2, 0.2, true).step).at(-1)!;
  for (const { y } of far) expect(y).toBe(0);
  const moved = new Wash();
  const jumps = (time: number) =>
    moved.drives({ id: 1, lng: time > 101 ? 90 : 0, lat: 0, deep: 0.2, ahead: [1, 0] }, VEHICLES.car, false); // prettier-ignore
  expect(film(moved, 2, jumps).flat()).toEqual([]);
});

it('sends a crest out from each foot as it lands, on its side', () => {
  const wash = new Wash();
  const walks = (time: number) => {
    const steps = (time - 100) / 0.6;
    const flap = (Math.floor(steps) & 1) | (steps % 1 >= 0.5 ? 2 : 0);
    const at = { lng: (time - 100) * 0.6, lat: 0 };
    wash.treads({ id: 3, ...at, deep: 0.2, ahead: [1, 0] }, man, flap, 0.4);
  };
  const frames = film(wash, 1.75, walks);
  const [one, both] = [0.7, 1.3].map((s) => frames[Math.round(s / DT)]!);
  // Heading right, the right foot is further down the screen.
  expect(one!.map(({ glyph }) => glyph)).toEqual(['/', '~', '\\']);
  for (const { y } of one!) expect(y).toBeGreaterThan(0);
  expect(both!.some(({ y }) => y < 0)).toBe(true);
});

it('opens a ring round whoever stands, now and then, and not as they stop', () => {
  const wash = new Wash();
  const stands = (flap?: number) => () =>
    wash.treads({ id: 3, lng: 0, lat: 0, deep: 0.2, ahead: [1, 0] }, man, flap, 0.4);
  film(wash, 0.5, stands(1));
  expect(film(wash, 0.2, stands(), 100.5).at(-1)).toEqual([]);
  const frames = film(wash, 3 * WADING.ring.every, stands(), 100.7);
  const open = frames.filter((seen) => seen.length);
  expect(open.length / frames.length).toBeGreaterThan(0.3);
  expect(open.length / frames.length).toBeLessThan(0.7);
  const wide = open.map((seen) => Math.max(...seen.map(({ x }) => x)));
  // It never closes again, and widens by less than a character at a time.
  for (let i = 1; i < wide.length; i++)
    if (wide[i]! > wide[0]! + 0.02) expect(wide[i]! - wide[i - 1]!).toBeLessThan(0.05);
});

it('forgets what it knew when the clock is set', () => {
  const wash = new Wash();
  film(wash, 3, east(wash, 2).step);
  wash.begin(50, scale);
  expect(wash.crests).toEqual([]);
});

it('bends a crest round what made it, and knows a sidewalk is higher than its street', () => {
  expect([crestAt(-3, 0), crestAt(3, 0), crestAt(0, 2), crestAt(2, 1), crestAt(2, -1)]).toEqual(['(', ')', '~', '/', '\\']); // prettier-ignore
  const shallow = WADE.wet + FLOOD.kerb / 2;
  expect([wades(deepIn(shallow, true)), wades(deepIn(shallow, false))]).toEqual([true, false]);
});
