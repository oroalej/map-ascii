import { describe, expect, it, vi } from 'vitest';
import { lngLatToTile } from '../raster/tile-space';
import { activityLevels } from './config';
import { LifeLine } from './geometry';
import type { Point } from './occupancy';
import type { Outing, OutingState } from './outings';
import { trainLength, type Mover } from './simulate';
import { at, home, homePm, serviceTown, type House, type Streets } from './testing/service';
import { TrainGreeting, WAVING } from './train-greeting';
import { trainIn } from './train-motion';

/** A track from left to right with houses on both sides of it, and a street across it, m. */
const TRACK = 300,
  STREET = 300,
  WIDE = 8;
const STREETS: Streets = [
  { id: 'track', points: [[-15, TRACK], [610, TRACK]], kind: LifeLine.rail, width: 0 }, // prettier-ignore
  { id: 'street', points: [[STREET, 0], [STREET, 600]], width: WIDE }, // prettier-ignore
];
const HOUSES = [180, 200, 220, 240, 260, 280, 312, 332, 352, 372, 392, 412].flatMap(
  (x): House[] => [
    [x, TRACK + 14, 9, 8],
    [x, TRACK - 22, 9, 8],
  ],
);
const VIEW = [200, 230, 400, 370] as const;
const HOURS = { hours: { from: 6, to: 18 } };
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

function train(x: number, speed: number): Mover {
  const cars = ['locomotive', 'coach', 'coach'] as const;
  const [px, y] = [x * homePm, TRACK * homePm];
  return {
    ...{
      kind: 'train',
      line: 0,
      from: 0,
      dir: 1,
      d: (x + 15) * homePm,
      lane: 0,
      pause: 0,
      rank: 0,
    },
    ...{ speed: speed * homePm, v: speed * homePm, paint: 0, x: px, y, hx: 1, hy: 0 },
    train: {
      ...{ cars: [...cars], edge: false, reverse: false, stopX: NaN, stopY: NaN },
      trail: [px - trainLength(cars) * homePm, y],
    },
  };
}

type Town = ReturnType<typeof serviceTown>;
type Someone = { outing: Outing; how: OutingState };
/** The town, with a train on its way there, and whoever comes out. */
function town(env: Partial<Town['env']> = {}, config: typeof HOURS | null = HOURS, speed = 10) {
  const t = serviceTown(STREETS, VIEW, undefined, HOUSES);
  t.env = { rain: 0, minutes: 480, today: 20_000, ...env };
  t.world.setWaving(config ?? undefined);
  const [life] = t.lives();
  const m = train(90, speed);
  life!.movers.push(m);
  const people: Someone[] = [];
  const walk = t.world.outings.send.bind(t.world.outings);
  vi.spyOn(t.world.outings, 'send').mockImplementation((outing) => {
    const how = walk(outing);
    people.push({ outing, how });
    return how;
  });
  const waving = () => people.filter(({ how }) => how.state === 'there' && how.stop === 1);
  const passed = () => m.x > 560 * homePm || !life!.movers.includes(m);
  return { ...t, t, life: life!, m, people, waving, passed };
}
const until = (
  { t }: ReturnType<typeof town>,
  done: () => boolean,
  seconds = 90,
  each?: () => void,
) => t.until(done, seconds, 0.1, each);

describe('those who wave at a train', () => {
  it('come out before it is there, wave as it goes by, turn with it and go home', () => {
    const one = town();
    const { life, m, people, waving, passed } = one;
    until(one, () => waving().length > 1);
    // It is still to come.
    expect(m.x / homePm).toBeLessThan(people[0]!.how.x);
    let most = 0;
    const seen = new Set<number>();
    until(one, passed, 90, () => {
      most = Math.max(most, waving().length);
      const body = trainIn({ life, m }, life);
      for (const { how, outing } of waving()) {
        const turn = Math.atan2(how.hy, how.hx);
        seen.add(Math.round((turn * 4) / Math.PI));
        expect(outing.stops[1]!.pose).toBe('wave');
        const { x, y } = outing.stops[1]!.facing!;
        expect(Math.min(...body.map((p) => dist(p, { x, y })))).toBeLessThan(20);
      }
    });
    expect(most).toBeGreaterThanOrEqual(WAVING.people[0]);
    // First to where it comes from, then to where it went.
    expect(seen.size).toBeGreaterThan(2);
    until(one, () => people.every(({ how }) => how.state === 'over'));
    expect(people.map(({ how }) => how.state)).toEqual(people.map(() => 'over'));
    expect(life.gatherers.filter((g) => g.sent)).toEqual([]);
  });

  it('begin one after another, and then lower their arms and look after it before they go', () => {
    const one = town();
    const { t, people, passed } = one;
    const times = people as (Someone & Record<'begins' | 'lowers' | 'goes', number>)[];
    let clock = 0;
    const note = () => {
      clock += 0.1;
      for (const [i, { how }] of people.entries()) {
        const mark = (what: 'begins' | 'lowers' | 'goes') => (times[i]![what] ??= clock);
        if (how.state === 'there' && how.stop === 1) mark('begins');
        if (how.stop < 2) continue;
        mark(how.state === 'there' ? 'lowers' : 'goes');
        if (how.state !== 'there') continue;
        const [person] = one.life.gatherers.filter((g) => g.sent?.looks === times[i]!.outing.looks);
        expect(person!.sent!.pose).toBeUndefined();
      }
    };
    until(one, passed, 90, note);
    t.until(() => people.every(({ how }) => how.state === 'over'), 90, 0.1, note);
    const begins = times.map((one) => one.begins).sort((a, b) => a - b);
    expect(begins.length).toBeGreaterThan(2);
    // Never three of them at once.
    begins.slice(2).forEach((at, i) => expect(at - begins[i]!).toBeGreaterThan(0.15));
    expect(new Set(times.map(({ goes }) => Math.round(goes * 5))).size).toBeGreaterThan(1);
    for (const { lowers, goes } of times) {
      expect(goes - lowers).toBeGreaterThan(WAVING.after[0] - 0.2);
      expect(goes - lowers).toBeLessThan(WAVING.after[1] + 0.3);
    }
  });

  it('do not wave on and on at one that has stopped', () => {
    const one = town();
    const { m, waving, people } = one;
    until(one, () => waving().length > 2);
    m.speed = m.v = 0;
    until(
      one,
      () => false,
      24,
      () => (m.v = 0),
    );
    expect([people.length > 2, waving().length]).toEqual([true, 0]);
  });

  it('look at each other now and then while they wait, and else to where it comes from', () => {
    const one = town();
    const { m, people } = one;
    const looks = { train: 0, aside: 0 };
    until(
      one,
      () => one.waving().length > 0,
      90,
      () => {
        for (const { how, outing } of people) {
          if (how.state !== 'there') continue;
          const eye = outing.stops[0]!.facing!;
          if (dist(eye, { x: m.x / homePm, y: m.y / homePm }) < 1) looks.train++;
          else if (people.some((other) => other.how !== how && dist(eye, other.how) < 1))
            looks.aside++;
        }
      },
    );
    expect(looks.aside).toBeGreaterThan(20);
    expect(looks.train).toBeGreaterThan(looks.aside);
  });

  it('show that they are glad before it is there, and wave to it then, one at a time', () => {
    const one = town();
    const { t, m, passed } = one;
    const seen = new Map<string, { mood: string; far: number }>();
    until(one, passed, 90, () => {
      const shown = t.world
        .visible(19, activityLevels(1), at([300, 300]))
        .filter(({ emoji }) => emoji?.id.startsWith('works:'));
      expect(shown.length).toBeLessThan(2);
      for (const { emoji, lng } of shown) {
        const far = lngLatToTile(home, lng, 0).x - m.x;
        seen.set(emoji!.id, { mood: emoji!.mood, far: far / homePm, ...seen.get(emoji!.id) });
      }
    });
    const all = [...seen.values()];
    const early = all.filter(({ far }) => far >= WAVING.waves[1]);
    expect(early.length).toBeGreaterThan(0);
    for (const { mood } of early) expect(['happy', 'playful']).toContain(mood);
    expect(all.map(({ mood }) => mood)).toContain('wave');
    for (const { mood, far } of all) if (mood === 'wave') expect(far).toBeLessThan(WAVING.waves[1]);
  });

  it('are few, most of them children, side by side at one place or two', () => {
    const one = town();
    const all = Array.from({ length: 9 }, (_, i) => {
      const before = one.people.length;
      if (i) one.life.movers.splice(0, one.life.movers.length, (one.m = train(90, 8 + 0.6 * i)));
      until(one, () => one.m.x > 330 * homePm);
      const people = one.people.slice(before);
      until(one, () => people.every(({ how }) => how.state !== 'going' && how.state !== 'there'));
      return people;
    });
    const out = all.filter((people) => people.length);
    // The first train always has them, and the others more often than not.
    expect(all[0]!.length).toBeGreaterThan(0);
    expect(out.length).toBeGreaterThan(all.length / 2);
    expect(out.length).toBeLessThan(all.length);
    for (const people of out) {
      expect(people.length).toBeGreaterThanOrEqual(WAVING.people[0]);
      expect(people.length).toBeLessThanOrEqual(2 * WAVING.people[1]);
      const places = people.map(({ outing }) => outing.stops[0]!.to);
      for (const [i, a] of places.entries())
        for (const b of places.slice(i + 1)) expect(dist(a, b)).toBeGreaterThan(1.4);
    }
    const looks = out.flat().map(({ outing }) => outing.looks[0]!.figure);
    expect(looks.filter((figure) => figure === 'child').length).toBeGreaterThan(looks.length / 2.5);
  });

  it('keep off the track and the street', () => {
    for (const speed of [9, 12]) {
      const one = town({}, HOURS, speed);
      until(one, one.passed, 90, () => {
        for (const { how, outing } of one.people) {
          if (!how.out) continue;
          // They never cross it, and stand 4 m from the nearest rail.
          const side = Math.sign(outing.from.y - TRACK);
          expect((how.y - TRACK) * side).toBeGreaterThan(how.state === 'there' ? 4.5 : 2.9);
          expect(Math.abs(how.x - STREET)).toBeGreaterThan(WIDE / 2);
        }
      });
      expect(one.people.length).toBeGreaterThan(0);
    }
  });

  it('show with their arms up', () => {
    const one = town();
    until(one, () => one.waving().length > 1);
    const drawn = one.world
      .visible(19, activityLevels(1), at([300, 300]))
      .filter(({ people }) => people?.[0]?.pose === 'wave');
    expect(drawn).toHaveLength(one.waving().length);
  });

  it('go home when it does not come', () => {
    const one = town();
    until(one, () => one.people.some(({ how }) => how.state === 'there'));
    one.m.pause = 1e6;
    until(one, () => one.people.every(({ how }) => how.state === 'over'), WAVING.patience[1] + 40);
    expect(one.people.every(({ how }) => how.state === 'over')).toBe(true);
  });

  it('stay in without the city having them, by night, in the rain, from afar and in the past', () => {
    const none = [
      town({}, null),
      town({ minutes: 5 * 60 }),
      town({ minutes: 18 * 60 }),
      town({ rain: 1 }),
      town({ today: undefined }),
    ];
    for (const one of none) {
      until(one, () => one.m.x > 400 * homePm, 60);
      expect(one.people).toHaveLength(0);
      expect(one.world.outings.idle).toBe(true);
    }
    const far = town(),
      greeting = new TrainGreeting(HOURS, far.world);
    for (let i = 0; i < 100; i++) greeting.step(0.1, far.env, 16);
    expect(far.people).toHaveLength(0);
  });

  it('change nothing for anyone else', () => {
    const states = [null, HOURS].map((config) => {
      const one = town({ minutes: 480 }, config);
      const car = one.life.movers.length;
      until(one, one.passed);
      return [
        car,
        JSON.stringify(one.life.movers),
        one.life.gatherers.filter((g) => !g.sent).length,
      ];
    });
    expect(states[0]).toEqual(states[1]);
  });
});
