import { expect, it } from 'vitest';
import type { VisibleAgent } from '../life/simulate';
import { riverOn } from '../wildlife/fishing-testing';
import { metersTo, placeAt } from '../wildlife/frog-testing';
import { Shore } from '../wildlife/shore';
import { SWELL } from './swell';
import { TRAILS, Trails } from './trails';

/** One on a river that flows to the east, `along` m down it and so far to the south of its middle. */
const boat = (along: number, south = 0, more: Partial<VisibleAgent> = {}): VisibleAgent => {
  const [lng, lat] = placeAt(along, south);
  return {
    kind: 'boat',
    vehicle: 'motorboat',
    lng,
    lat,
    ahead: placeAt(along + 1, south),
    side: placeAt(along, south + 1),
    wake: 1,
    inspectionId: 7,
    ...more,
  } as VisibleAgent;
};
const on = ({ wide = 40 } = {}) => {
  const shore = new Shore();
  shore.update([riverOn({ wide }).tile]);
  return new Trails(shore);
};
/** Lets it go `speed` m/s from a place on, a frame each tenth of a second; what reached the banks. */
function row(
  trails: Trails,
  from: number,
  seconds: number,
  speed = 3,
  more?: Partial<VisibleAgent>,
) {
  const landings = [];
  for (let i = 0; i <= seconds * 10; i++) {
    trails.update({ clock: 100 + i / 10, agents: [boat(from + (speed * i) / 10, 0, more)] });
    landings.push(...trails.landings.map((one) => ({ ...one, at: i / 10 })));
  }
  return landings;
}
const only = (trails: Trails) => [...trails.all][0]!;
const apart = () => 4;

it('keeps where a boat was, how fast it went and how far the banks were', () => {
  const trails = on();
  row(trails, -30, 20);
  const { marks, held } = only(trails);
  expect(held).toBeCloseTo(3, 0);
  const near = marks.filter(({ at }) => at >= 100);
  expect(near.length).toBeGreaterThan(30);
  for (const { room, at, x, y } of near) {
    expect(room[0]).toBeCloseTo(20, 0);
    expect(room[1]).toBeCloseTo(20, 0);
    const [east, south] = metersTo(trails.from({ x, y }));
    expect(east).toBeCloseTo(-30 + 3 * (at - 100), 1);
    expect(south).toBeCloseTo(0, 1);
  }
  // The last one is the boat itself.
  expect(marks.at(-1)!.at).toBeCloseTo(120, 5);
});

it('lays the trail back up the river of one that comes into the view under way', () => {
  const trails = on();
  trails.update({ clock: 100, agents: [boat(50, 5)] });
  for (let i = 1; i < 12; i++)
    trails.update({ clock: 100 + i / 30, agents: [boat(50 + i / 10, 5)] });
  const { marks, behind } = only(trails);
  expect(behind).toBeUndefined();
  const [first] = marks;
  expect(metersTo(trails.from(first!))[0]).toBeLessThan(-40);
  // As far from the banks as it is itself.
  expect(metersTo(trails.from(first!))[1]).toBeCloseTo(5, 0);
  for (let i = 1; i < marks.length; i++) expect(marks[i]!.at).toBeGreaterThan(marks[i - 1]!.at);
});

it('never lays one back for a boat that sets off before the visitor, and none where it lay', () => {
  const trails = on();
  const still = boat(0, 0, { wake: undefined });
  for (let i = 0; i < 50; i++) trails.update({ clock: 90 + i / 10, agents: [still] });
  expect(only(trails).marks).toHaveLength(1);
  expect(trails.heaveAt(placeAt(-10, 3), apart)).toBeUndefined();
  for (let i = 1; i < 40; i++) trails.update({ clock: 95 + i / 10, agents: [boat(0.2 * i)] });
  const { marks } = only(trails);
  expect(Math.min(...marks.map((mark) => metersTo(trails.from(mark))[0]))).toBeGreaterThan(-0.1);
  expect(only(trails).held).toBeCloseTo(2, 0);
});

it('says when the waves come to each bank, as far behind the boat as they take to get there', () => {
  const trails = on({ wide: 20 });
  const landings = row(trails, -60, 30);
  expect(landings.length).toBeGreaterThan(20);
  for (const { x, y, at, size } of landings) {
    const [east, south] = metersTo(trails.from({ x, y }));
    expect(Math.abs(south)).toBeCloseTo(10, 0);
    // From beside the hull to the bank at the speed of the front.
    const behind = -60 + 3 * at - east;
    expect(Math.abs(behind * SWELL.cusp - (10 - 1))).toBeLessThan(2);
    expect(size).toBeGreaterThan(0.3);
  }
  expect(new Set(landings.map(({ key }) => key)).size).toBe(2);
});

it('rocks what floats once the waves are there, and no more when they have died down', () => {
  const trails = on();
  const raft = placeAt(0, 9);
  const heaves: { at: number; east: number; south: number; size: number }[] = [];
  let quiet = 0;
  for (let i = 0; i <= 900; i++) {
    const at = i / 10;
    const boats = at < 40 ? [boat(-30 + 3 * at)] : [];
    trails.update({ clock: 100 + at, agents: boats });
    const heave = trails.heaveAt(raft, apart);
    if (heave) heaves.push({ at, ...heave });
    else quiet++;
  }
  // The boat is abreast of it after 10 s, and the front takes 8 more.
  const first = heaves[0]!.at;
  expect(first).toBeGreaterThan(12);
  expect(first).toBeLessThan(18);
  expect(Math.max(...heaves.map(({ size }) => size))).toBeGreaterThan(0.45);
  // To and fro, never far.
  const south = heaves.map((heave) => heave.south);
  expect(Math.max(...south)).toBeGreaterThan(0.08);
  expect(Math.min(...south)).toBeLessThan(-0.08);
  for (const { east, south } of heaves)
    expect(Math.hypot(east, south)).toBeLessThan(TRAILS.heave * 1.6);
  expect(quiet).toBeGreaterThan(300);
});

it('forgets everything when the clock is turned, and leaves the slowest out where there are many', () => {
  const trails = on();
  row(trails, -30, 5);
  trails.update({ clock: 50, agents: [] });
  expect(trails.size).toBe(0);
  const many = (i: number) =>
    Array.from({ length: 40 }, (_, n) =>
      boat(-100 + 5 * n + (1 + n / 40) * i, 0, { inspectionId: n + 1, wake: (1 + n / 40) / 2.5 }),
    );
  for (let i = 0; i < 5; i++) trails.update({ clock: 50 + i, agents: many(i) });
  expect(trails.size).toBe(TRAILS.most);
});

it('tells the boats of one team apart, and leaves out ropes and carabaos', () => {
  const trails = on();
  const [a, b] = [boat(0, 2), boat(20, -2)];
  const rope = boat(3, 0, { line: { points: [], paints: [] }, inspectionId: 8 });
  const carabao = boat(6, 0, { vehicle: 'carabao' as never, bathes: 1, inspectionId: 9 });
  trails.update({ clock: 1, agents: [a, rope, b, carabao] });
  expect(trails.size).toBe(2);
});

it('takes up one that has lain still until the water forgot it', () => {
  const trails = on();
  for (let s = 0; s <= SWELL.lasts + 10; s++) trails.update({ clock: 100 + s, agents: [boat(0)] });
  trails.update({ clock: 111 + SWELL.lasts, agents: [boat(3)] });
  expect(only(trails).marks.length).toBeGreaterThan(0);
});
