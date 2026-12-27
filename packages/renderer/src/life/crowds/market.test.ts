import type { RhythmCurve, StallRow } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { crowdTown } from '../testing/crowd-town';
import { home, homePm } from '../testing/service';
import { fillMarkets, Market, MARKET, type MarketSigns } from './market';
import { View, type CrowdNet } from './net';
import type { Driven, Traffic } from './walkers';

const MORNING = 8 * 60,
  HOURS: RhythmCurve = [
    [5, 0],
    [7, 1],
    [10, 1],
    [14, 0.3],
    [19, 0],
  ];
const row: StallRow = {
  id: 'market',
  roads: ['row 250'],
  hours: { from: 5, to: 19 },
  spacing_m: 5,
  shoppers: { per_100m: 50, hours: HOURS },
};
/** The main street of the town as a market, with a stall every 5 m on both of its sides. */
function market(
  minutes = MORNING,
  rain = 0,
  closed?: () => boolean,
  hours = row.hours,
  shoppers = row.shoppers,
  over: Partial<StallRow> = {},
) {
  const town = crowdTown(MORNING);
  town.until(() => false, 0.2);
  const { net } = town.parts();
  const stalls: object[] = [];
  for (let x = 110; x < 490; x += 5)
    for (const side of [1, -1] as const)
      stalls.push({
        x: x * homePm,
        y: (250 + side * 7.5) * homePm,
        side,
        hours: [hours.from * 60, hours.to * 60],
      });
  // Nobody sells anything to those who are only out for the evening.
  if (shoppers && 'evening' in shoppers) stalls.length = 0;
  const tiles = () => [{ tile: home, stalls }] as never;
  const it = new Market(tiles, () => rows),
    rows = [{ ...row, hours, shoppers, ...over }] as StallRow[];
  const view = new View(net.plan, town.bounds, closed);
  const signs: MarketSigns = { minutes, rain };
  const step = (dt: number, traffic: Traffic = () => [], now: CrowdNet = net, seen = view) =>
    it.step(dt, signs, now, seen, traffic);
  step(0.1);
  const { bounds } = town;
  const folk = () => it.ways.flatMap(({ folk }) => folk);
  return { net, signs, stalls, bounds, step, folk, people: () => it.people() };
}
const later = (seconds: number, each: () => void) => {
  for (let t = 0; t < seconds; t += 0.05) each();
};

describe('how full it is', () => {
  it('goes by the hour, the rain and what an event leaves of it', () => {
    const many = (...of: Parameters<typeof market>) => market(...of).folk().length;
    const full = many();
    // 480 m of street in view, and some around it.
    expect(full).toBeGreaterThan(200);
    expect(full).toBeLessThanOrEqual(MARKET.most + 4);
    expect(many(14 * 60) / full).toBeLessThan(0.45);
    expect(many(MORNING, 1) / full).toBeLessThan(0.55);
    expect(many(4 * 60)).toBe(0);
    expect(many(20 * 60)).toBe(0);
    // Stalls that are open past midnight.
    const night = { from: 18, to: 9 };
    expect(many(MORNING, 0, undefined, night)).toBeGreaterThan(200);
    expect(many(10 * 60, 0, undefined, night)).toBe(0);
    expect(many(MORNING, 0, () => true)).toBe(0);
  });

  it('changes one by one, through the doors, and not all at once', () => {
    const t = market();
    const before = t.folk().length;
    t.signs.minutes = 14 * 60;
    t.step(0.1);
    expect(t.folk().length).toBeGreaterThan(before - 3);
    later(90, () => t.step(0.05));
    expect(t.folk().length).toBeLessThan(0.75 * before);
    expect(t.folk().some(({ phase }) => phase === 'goes')).toBe(true);
  });

  it('is as full where the view has just come to', () => {
    const t = market();
    const [west, south, east, north] = t.bounds,
      wide = (east - west) / 4;
    const part = (from: number) =>
      new View(t.net.plan, [west + from * wide, south, west + (from + 1) * wide, north]);
    const there = (view: View) => t.folk().filter((one) => view.near(one)).length;
    const look = (from: number) => {
      const view = part(from);
      t.step(0.05, undefined, undefined, view);
      return there(view);
    };
    const [first, next, back] = [look(1), look(2), look(1)];
    expect(first).toBeGreaterThan(30);
    expect(next).toBeGreaterThan(0.6 * first);
    expect(back).toBeGreaterThan(0.6 * first);
    expect(back).toBeLessThan(1.5 * first);
  });

  it('empties without doors as well', () => {
    const t = market();
    const net = { ...t.net, ground: { at: () => 'open' as const } };
    t.step(0.05, undefined, net);
    const before = t.folk().length;
    t.signs.minutes = 20 * 60;
    // They have up to 240 m to go.
    for (let i = 0; i < 1500; i++) t.step(0.12, undefined, net);
    expect(t.folk().length).toBeLessThan(0.75 * before);
    expect(t.folk().every(({ done }) => done)).toBe(true);
  });

  it('has those who are out for the evening stroll along its edges, more of them on its busy nights', () => {
    const evening = {
      tables: [[18, 0], [20, 0.4], [25, 0]],
      busy: { weekdays: [5], tables: [[18, 0], [20, 1], [25, 0]] },
    } as const; // prettier-ignore
    const strollers = {
      per_100m: 40,
      evening,
      stroll: { pace_mps: 3 },
    } as unknown as StallRow['shoppers'];
    const t = market(20 * 60, 0, undefined, { from: 0, to: 24 }, strollers);
    const quiet = t.folk().length;
    expect(quiet).toBeGreaterThan(30);
    later(20, () => t.step(0.05));
    const walk = t.folk().filter(({ phase }) => phase === 'walks');
    const aside = walk.filter(({ off, way }) => Math.abs(off) > way.half - 1.8);
    // The others are just pushed past somebody, or on their way over.
    expect(aside.length).toBeGreaterThan(0.75 * walk.length);
    t.signs.weekday = 5;
    later(120, () => t.step(0.05));
    expect(t.folk().length).toBeGreaterThan(1.4 * quiet);
  });

  it('slows the traffic by the same measure, and not in other years', () => {
    const rows = [{ row, full: 0 }];
    const lives = [{ marketLines: new Map([[1, rows[0]!]]) }] as never;
    fillMarkets(lives, { minutes: MORNING, rain: 0 }, true);
    expect(rows[0]!.full).toBe(1);
    fillMarkets(lives, { minutes: MORNING, rain: 1 }, true);
    expect(rows[0]!.full).toBeCloseTo(MARKET.wet);
    fillMarkets(lives, { minutes: MORNING, rain: 0 }, false);
    expect(rows[0]!.full).toBe(0);
  });
});

describe('the shoppers', () => {
  it('look at stalls, haggle and go on with more bags, one at each stall', () => {
    const t = market();
    const bags = () => t.folk().reduce((sum, one) => sum + (one.bags ?? 0), 0) / t.folk().length;
    const before = bags(),
      seen = new Set<string>();
    later(60, () => {
      t.step(0.05);
      for (const { phase } of t.folk()) seen.add(phase);
    });
    expect(seen).toContain('looks');
    expect(seen).toContain('haggles');
    expect(bags()).toBeGreaterThan(before);
    const fronts = t.folk().flatMap(({ front }) => front ?? []);
    expect(new Set(fronts).size).toBe(fronts.length);
    for (const one of t.folk())
      expect(one.pose === 'gesture', one.phase).toBe(one.phase === 'haggles');
  });

  it('get on past each other without a jump, and stay in their street', () => {
    const t = market();
    const was = new Map(t.folk().map((one) => [one, { x: one.x, y: one.y, walked: one.walked }]));
    let most = 0;
    later(30, () => {
      t.step(0.05);
      for (const one of t.folk()) {
        const from = was.get(one);
        if (from) most = Math.max(most, Math.hypot(one.x - from.x, one.y - from.y));
        was.set(one, { x: one.x, y: one.y, walked: one.walked });
        if (one.phase === 'walks')
          expect(Math.abs(one.off)).toBeLessThanOrEqual(one.way.half + 0.7);
      }
    });
    expect(most).toBeLessThan(0.16);
    const far = t.folk().filter(({ walked }) => walked > 3).length;
    expect(far / t.folk().length).toBeGreaterThan(0.6);
  });

  it('make way for whoever drives through, and close behind them again', () => {
    const t = market();
    const car = { hx: 1, hy: 0, v: 1.9, length: 2.6, width: 1.5 };
    const y = t.net.plan.from(home, { x: 0, y: 250 * homePm }).y,
      from = t.net.plan.from(home, { x: 120 * homePm, y: 0 }).x;
    let [x, hit, all] = [from, 0, 0];
    later(100, () => {
      x += car.v * 0.05;
      const drives: Driven = { ...car, x, y };
      t.step(0.05, () => [drives]);
      if (x < from + 12) return;
      for (const one of t.folk()) {
        if (Math.abs(one.x - x) > 1.3) continue;
        all++;
        hit += +(Math.abs(one.y - y) < 0.75 + 0.25);
      }
    });
    expect(all).toBeGreaterThan(500);
    expect(hit / all).toBeLessThan(0.02);
    const middle = t.folk().filter((one) => one.x < x - 30 && Math.abs(one.y - y) < 1.4);
    expect(middle.length).toBeGreaterThan(5);
  });

  it('go on with what they are at when other streets are loaded', () => {
    const t = market();
    later(15, () => t.step(0.05));
    const before = new Map(t.folk().map((one) => [one, { ...one }]));
    const again = crowdTown(MORNING);
    again.until(() => false, 0.2);
    const net = { ...t.net, streets: again.parts().net.streets };
    t.step(0.001, undefined, net);
    expect(t.folk().length).toBe(before.size);
    let busy = 0;
    for (const one of t.folk()) {
      const was = before.get(one)!;
      expect(Math.abs(one.x - was.x)).toBeLessThan(0.1);
      expect(one.front).toBe(was.front);
      if (was.phase === 'looks' || was.phase === 'haggles') expect(one.phase, `${++busy}`).toBe(was.phase); // prettier-ignore
    }
    expect(busy).toBeGreaterThan(20);
    // An event took the stalls away: nobody goes on haggling there.
    t.stalls.length = 0;
    t.step(0.001, undefined, { ...net, ground: { ...net.ground } });
    expect(t.folk().every(({ front }) => !front)).toBe(true);
  });
});

describe('those out for a walk by the river', () => {
  const stroll = { per_100m: 50, hours: HOURS, stroll: { pace_mps: 4, view: 'north' } } as const;
  const out = (rain = 0) => market(MORNING, rain, undefined, undefined, stroll, { side: 'south' });
  const NORTH = -1;

  it('keep to the edges, most on the side of the view, and many are two', () => {
    const t = out();
    const { folk } = t;
    later(20, () => t.step(0.05));
    const walk = folk().filter(({ phase, front }) => phase === 'walks' && !front);
    // To the right of a street that runs east is south.
    const north = walk.filter(({ y, way }) => y < way.link.points[1]!).length;
    expect(north / walk.length).toBeGreaterThan(0.5);
    const middle = walk.filter(({ off, way }) => Math.abs(off) < way.half - 2.6).length;
    expect(middle / walk.length).toBeLessThan(0.15);
    const two = folk().filter(({ company }) => company.length === 2).length / folk().length;
    expect(two).toBeGreaterThan(0.25);
    expect(two).toBeLessThan(0.55);
    for (const { label } of folk()) expect(label).toBe('Person out for a stroll');
  });

  it('stop to look out, face that way, and walk on', () => {
    const t = out();
    let [looked, left] = [0, 0];
    const at = new Set<object>();
    later(60, () => {
      t.step(0.05);
      for (const [one, , doing] of t.people()) {
        if (doing === 'view') {
          at.add(one);
          looked++;
          if (one.left < 1) expect(one.hy).toBeLessThan(0.9 * NORTH);
          expect(one.pose).toBeUndefined();
        } else if (at.delete(one)) left++;
      }
    });
    expect(looked).toBeGreaterThan(1000);
    expect(left).toBeGreaterThan(10);
    // One at each place.
    const fronts = t.folk().flatMap(({ front }) => front ?? []);
    expect(new Set(fronts).size).toBe(fronts.length);
  });

  it('leave the view as it begins to rain, and do not stop for it until it is over', () => {
    const t = out();
    later(30, () => t.step(0.05));
    const looks = () => [...t.people()].filter(([, , doing]) => doing === 'view').length;
    expect(looks()).toBeGreaterThan(10);
    t.signs.rain = 1;
    t.step(0.05);
    expect(looks()).toBe(0);
    // Counted, as an `expect` for each of them in each step takes most of the test's time.
    let looked = 0;
    later(60, () => {
      t.step(0.05);
      for (const [, , doing] of t.people()) if (doing === 'view') looked++;
    });
    expect(looked).toBe(0);
    expect(t.folk().length).toBeGreaterThan(20);
  });
});

it('fills a street without stalls with people who only stroll', () => {
  const { spacing_m: _, ...avenue } = row;
  const town = crowdTown(MORNING);
  town.world.setStallRows([avenue]);
  town.until(() => false, 3);
  const strolls = town.sees().filter(({ fieldLabel }) => fieldLabel === 'Person out for a stroll');
  expect(strolls.length).toBeGreaterThan(50);
  expect(new Set(strolls.map(({ drawSeed }) => drawSeed)).size).toBe(strolls.length);
  expect(strolls.some(({ bags }) => bags)).toBe(false);
});
