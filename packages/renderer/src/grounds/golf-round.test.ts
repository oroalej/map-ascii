import { expect, it } from 'vitest';
import { courseOf } from './course';
import { rangeOf, strokeAt } from './golf-range';
import { ballAt, cartAt, driven, driveTime, flying, hitsAt, playerAt, ROUND, roundOf } from './golf-round'; // prettier-ignore
import { insideOf } from './sheet';
import { COURSE, GROUND } from './testing';

const course = courseOf(COURSE, GROUND);
const round = roundOf(course);
const apart = (a: readonly [number, number], b: readonly [number, number]) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]);

it('stops at each tee, by each ball on the way and at each green, one after the other', () => {
  expect(round.stops.map(({ hole, kind }) => `${hole} ${kind}`)).toEqual([
    ...['0 tee', '0 way', '0 green'],
    ...['1 tee', '1 way', '1 way', '1 green'],
    ...['2 tee', '2 green'],
  ]);
  round.stops.slice(1).forEach(({ at, comes }, i) => {
    expect(at).toBeGreaterThan(round.stops[i]!.at);
    expect(comes).toBeGreaterThan(round.stops[i]!.comes + round.stops[i]!.lasts);
  });
});

it('drives on without a jump, no faster than a cart goes, and never over a green', () => {
  for (let time = 0, last = cartAt(round, 1, 0, 0); time < 2 * round.lasts; time += 0.5) {
    const now = cartAt(round, 1, 0, time);
    expect(apart(now.at, last.at)).toBeLessThan(ROUND.goes * 0.5 + 0.01);
    if (now.stands && last.stands && now.stop === last.stop) expect(now.at).toEqual(last.at);
    for (const { green } of course.holes)
      expect(apart(now.at, [green[0], green[1]])).toBeGreaterThan(Math.min(green[2], green[3]));
    last = now;
  }
  expect(driven(100, driveTime(100))).toBeCloseTo(100);
  expect(driven(5, driveTime(5) / 2)).toBeCloseTo(2.5);
});

it('turns no sharper than a cart can, also as it begins its next round', () => {
  for (let time = 0, last = cartAt(round, 1, 0, 0).way; time < 1.1 * round.lasts; time += 0.05) {
    const { way } = cartAt(round, 1, 0, time);
    expect(way[0] * last[0] + way[1] * last[1]).toBeGreaterThan(Math.cos(0.35));
    last = way;
  }
});

it('keeps two carts from ever standing at the same place', () => {
  const two = { ...round, carts: 2 };
  for (let time = 0; time < round.lasts; time += 3)
    expect(apart(cartAt(two, 1, 0, time).at, cartAt(two, 1, 1, time).at)).toBeGreaterThan(5);
});

it('plays each ball from where the last shot left it, down to the cup', () => {
  for (const player of [0, 1] as const)
    for (const hole of [0, 1, 2]) {
      const hits = round.stops
        .filter((stop) => stop.hole === hole)
        .flatMap((stop) => hitsAt(round, 7, stop))
        .filter((hit) => hit.player === player);
      expect(hits[0]!.from).toEqual(ballAt(round, 7, player, hole, 0));
      hits.slice(1).forEach(({ from }, i) => expect(from).toEqual(hits[i]!.to));
      const { green } = course.holes[hole]!;
      expect(hits.at(-1)).toMatchObject({ holed: true, to: [green[0], green[1]] });
      expect(hits.filter(({ holed }) => holed)).toHaveLength(1);
    }
});

it('flies a drive in a bow and rolls a putt along the ground', () => {
  const [drive] = hitsAt(round, 7, round.stops[0]!);
  const putt = hitsAt(round, 7, round.stops[2]!)[0]!;
  expect(flying(drive!, 0)).toEqual({ at: drive!.from, up: 0 });
  expect(flying(drive!, drive!.flies).at[1]).toBeCloseTo(drive!.to[1]);
  expect(flying(drive!, drive!.flies * 0.4).up).toBeCloseTo(drive!.high);
  for (const age of [0, 0.5, 1]) expect(flying(putt, age).up).toBe(0);
});

it('has both players walk to their balls, hit them, and sit in the cart before it goes on', () => {
  for (const stop of round.stops) {
    const hits = hitsAt(round, 7, stop);
    const cart = { ...cartAt(round, 1, 0, stop.comes), stop };
    for (const player of [0, 1] as const) {
      let last: ReturnType<typeof playerAt>;
      for (let since = 0; since < stop.lasts; since += 0.1) {
        const now = playerAt(player, { ...cart, since, stands: true }, hits);
        // Whoever has far to go back runs, a little.
        if (now && last) expect(apart(now.at, last.at)).toBeLessThan(0.45);
        const own = hits.find((hit) => hit.player === player && Math.abs(hit.at - since) < 0.05);
        if (own) expect(apart(now!.at, own.from)).toBeCloseTo(ROUND.stance);
        last = now;
      }
      expect(last).toBeUndefined();
    }
  }
});

it('sends the balls of the driving range out over it, each bay at its own time', () => {
  const bays = rangeOf(course);
  expect(bays.length).toBeGreaterThan(1);
  const begins = bays.map((bay, i) => {
    const { hit, age } = strokeAt(bay, 3, i, 100);
    expect(insideOf(course.range!.ring, ...flying(hit, 1).at)).toBeGreaterThan(-3);
    expect(hit.to[1]).toBeLessThan(bay.ball[1] - 40);
    return age;
  });
  expect(new Set(begins).size).toBe(bays.length);
});
