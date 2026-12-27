import type { RuntimeStand } from '@atlas/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { dist, type Point } from '../../math';
import { lngLatToTile } from '../../raster/tile-space';
import { crowdTown, type CrowdTown } from '../testing/crowd-town';
import { at, home } from '../testing/service';
import { VEHICLES } from '../vehicles';
import { onFoot } from './afoot';
import { alone } from './company';
import type { Line } from './lines';
import { MARKED } from './marked';
import { beside, waitsAt } from './stands';

type Place = readonly [number, number];
const [NOON, NIGHT] = [12 * 60, 23 * 60 + 30];
/** Up a side street on its left side, and along a street with houses on the right one. */
const TRICYCLES: readonly [Place, Place] = [[295, 330], [295, 305]]; // prettier-ignore
const JEEPNEYS: readonly [Place, Place] = [[340, 105], [365, 105]]; // prettier-ignore
const STANDS: readonly RuntimeStand[] = [
  { mode: 'tricycle', from: at(TRICYCLES[0]), to: at(TRICYCLES[1]), side: 'left' },
  { mode: 'jeepney', from: at(JEEPNEYS[0]), to: at(JEEPNEYS[1]), bound: 'market' },
];
const SOMEBODY = { company: alone(5), seed: 5, rank: 0, umbrella: false, label: '', pace: 1.3, scene: 'line' as const }; // prettier-ignore
const townAt = (minutes: number, rain = 0) => {
  const town = crowdTown(minutes, 2, rain, undefined, STANDS);
  town.until(() => false, 1);
  return town;
};
const spot = (t: CrowdTown, p: Place): Point =>
  t.parts().net.plan.from(home, lngLatToTile(home, ...at(p)));
const line = (t: CrowdTown, stand: number): Line =>
  t.parts().lines.all.find(({ goal }) => goal.stand === stand)!;
const middle = ([a, b]: readonly [Place, Place]): Place => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

describe('where the pack has public transport wait', () => {
  let t: CrowdTown;
  beforeAll(() => void (t = townAt(NOON)));

  it('they stand there, on the side it names, off the street and facing the way they drive off', () => {
    for (const [i, [from, to]] of [TRICYCLES, JEEPNEYS].entries()) {
      const { cabs, stand } = line(t, i),
        [a, b] = [spot(t, from), spot(t, to)],
        long = dist(a, b);
      expect(stand.craft).toBe(STANDS[i]!.mode);
      expect(cabs.line.length).toBeGreaterThan(1);
      for (const cab of cabs.line) {
        const [hx, hy] = [(b.x - a.x) / long, (b.y - a.y) / long],
          along = (cab.x - a.x) * hx + (cab.y - a.y) * hy,
          aside = Math.abs((cab.x - a.x) * hy - (cab.y - a.y) * hx);
        expect(cab.hx * hx + cab.hy * hy).toBeGreaterThan(0.99);
        expect(aside).toBeLessThan(2);
        expect(along).toBeGreaterThan(-8);
        expect(along).toBeLessThan(long);
        expect(t.parts().net.ground.at(cab, 1, cab, 2)).toBe('open');
      }
    }
  });

  it('no line of the map’s own is near', () => {
    for (const { goal, stand } of t.parts().lines.all)
      if (goal.stand === undefined && stand.craft === 'tricycle')
        for (const place of [TRICYCLES, JEEPNEYS])
          expect(dist(stand.at, spot(t, middle(place)))).toBeGreaterThan(MARKED.clears.tricycle);
  });

  it('nobody else stops for passengers right beside it', () => {
    const { plan } = t.parts().net,
      { stand } = line(t, 1),
      { link, head, side, slots } = stand;
    const lined = (along: number, off: number) =>
      t.lives().some((life) => life.scenes.lined!(plan.into(life.tile, beside(link, along, off))));
    const curb = side * (link.width / 2 + 0.75);
    t.until(() => false, 3);
    expect(lined(head, curb)).toBe(true);
    expect(lined(head - (slots - 1) * 7, curb)).toBe(true);
    expect(lined(head, -curb)).toBe(false);
    expect(lined(head - slots * 7 - 20, curb)).toBe(false);
  });

  it('only a driver of theirs calls where they are bound for', () => {
    const { lines } = t.parts();
    for (const { craft, bound } of lines.vehicles())
      expect(bound).toBe(craft === 'jeepney' ? 'market' : undefined);
  });

  it('somebody walks there along the streets, gets in line and gets in', () => {
    const { walkers } = t.parts(),
      both = [line(t, 0), line(t, 1)];
    const coming = () => walkers.all.find(({ then, phase }) => then && phase === 'way');
    t.until(() => !!coming(), 45);
    const who = coming()!;
    expect(t.parts().net.ground.at(who, 0.4, who, 0.4)).not.toBe('wall');
    expect(who.at).toBeLessThan(who.trail.length - 20);
    // Not to wait for all of the way.
    who.at = who.trail.length - 4;
    t.until(() => !walkers.all.includes(who), 20);
    const seeds = () =>
      both.flatMap(({ fares, boarding }) => [
        ...fares.map(({ seed }) => seed),
        ...(boarding ? [boarding.who.seed] : []),
      ]);
    expect(seeds()).toContain(who.seed);
    t.until(() => !seeds().includes(who.seed), 40);
    expect(seeds()).not.toContain(who.seed);
  });

  it('a jeepney leaves once it is full, into the traffic, and the next one moves up', () => {
    const own = line(t, 1),
      { cabs } = own,
      [first, second] = cabs.line,
      { lines } = t.parts();
    first!.aboard = first!.stood = 0;
    own.fares.length = 0;
    t.until(() => false, 2);
    expect(cabs.line[0]).toBe(first);
    first!.aboard = MARKED.seats.jeepney - 1;
    lines.joins(own, onFoot(waitsAt(own.stand, 2), SOMEBODY));
    t.until(() => cabs.line[0] !== first, 40);
    expect(first!.aboard).toBe(MARKED.seats.jeepney);
    expect(cabs.line[0]).toBe(second);
    t.until(() => !cabs.leaving.includes(first!), 20);
    expect(t.lives().some((life) => life.movers.includes(first!.mover))).toBe(true);
  });
});

it('with a wall behind the first jeepney people wait beside it and walk along it to its back door', () => {
  const t = townAt(NOON),
    own = line(t, 1),
    { fares, stand, cabs } = own;
  Object.assign(stand, { ahead: true });
  fares.length = 0;
  t.parts().lines.joins(own, onFoot(waitsAt(stand, 0), SOMEBODY));
  const [who] = fares,
    { x, y, hx, hy } = cabs.line[0]!;
  const back = () => (x - who!.x) * hx + (y - who!.y) * hy,
    aside = () => Math.abs((who!.x - x) * hy - (who!.y - y) * hx);
  expect(back()).toBeLessThan(1);
  t.until(() => back() > 2, 20);
  expect(aside()).toBeGreaterThan(VEHICLES.jeepney.width / 2);
  t.until(() => back() > VEHICLES.jeepney.length / 2 && aside() < 0.5, 20);
  expect(aside()).toBeLessThan(0.5);
});

it('late at night one or two tricycles are left, and hardly anybody waits', () => {
  const t = townAt(NIGHT),
    { cabs } = line(t, 0);
  line(t, 0).fares.length = 0;
  cabs.line.forEach((cab) => (cab.aboard = 0));
  const [first] = cabs.line;
  t.until(() => false, 4);
  // Nobody drives off empty.
  expect(cabs.line[0]).toBe(first);
  expect(cabs.line).toHaveLength(2);
  expect(line(t, 1).cabs.line).toHaveLength(0);
  for (const i of [0, 1]) expect(line(t, i).fares.length).toBeLessThan(2);
});

it('in the rain they come with umbrellas, also to a line that was gone in the meantime', () => {
  const t = townAt(NOON, 0.8),
    { walkers, lines } = t.parts();
  const coming = () => walkers.all.find(({ then, phase }) => then && phase === 'way');
  t.until(() => !!coming(), 45);
  const who = coming()!;
  expect(who.umbrella).toBe(true);
  lines.clear();
  t.until(() => !!line(t, 0) && !!line(t, 1), 5);
  who.at = who.trail.length - 4;
  t.until(() => !walkers.all.includes(who), 20);
  const there = [line(t, 0), line(t, 1)].flatMap(({ fares, boarding }) => [
    ...fares,
    ...(boarding ? [boarding.who] : []),
  ]);
  expect(there.map(({ seed }) => seed)).toContain(who.seed);
});

it('a place without a street to stand by has no line, and nothing else changes', () => {
  const nowhere: RuntimeStand = { mode: 'tricycle', from: at([200, 325]), to: at([200, 350]) };
  const [t, before] = [[nowhere], undefined].map((stands) => {
    const town = crowdTown(NOON, 2, 0, undefined, stands);
    town.until(() => false, 1);
    return town;
  }) as [CrowdTown, CrowdTown];
  const keys = (town: CrowdTown) => town.parts().lines.all.map(({ key }) => key);
  expect(line(t, 0)).toBeUndefined();
  expect(keys(before).length).toBeGreaterThan(0);
  expect(keys(t)).toEqual(keys(before));
});
