import { describe, expect, it } from 'vitest';
import { metersPerUnit } from '../raster/geometry';
import { RUN, WALKER_KIND } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import { TileLife, type Mover, type Walker } from './simulate';
import {
  elderRest,
  familyPace,
  hurriedPace,
  hurriedShare,
  lookKind,
  ownSpeed,
  pauseShare,
  walkerKind,
  type WalkerKind,
} from './walker-kinds';

const tile = { z: 16, x: 55192, y: 30266 };
const perMeter = 1 / metersPerUnit(tile);
const adult: Walker = {
  figure: 'adult',
  shirt: 0,
  umbrella: 1,
  canopy: 0,
  lateral: 0,
  back: 0,
  step: 0,
};
type Person = Pick<Mover, 'kind' | 'rank' | 'group'>;
const person = (rank: number, group: Walker[] = [adult]): Person => ({
  kind: 'person',
  rank,
  group,
});
const people = Array.from({ length: 4000 }, (_, i) => person((i + 0.5) / 4000));
const share = (kind: WalkerKind, minutes?: number) =>
  people.filter((m) => walkerKind(m, minutes) === kind).length / people.length;
const elders = people.filter((m) => walkerKind(m) === 'elder');

describe('kinds of walkers', () => {
  it('leaves most people ordinary, with some elders and strollers at any hour', () => {
    for (const minutes of [undefined, 0, 450, 720, 1020]) {
      expect(share('ordinary', minutes)).toBeGreaterThan(0.45);
      expect(share('elder', minutes)).toBeCloseTo(WALKER_KIND.elder.share, 1);
      expect(share('stroller', minutes)).toBeCloseTo(WALKER_KIND.stroller.share, 1);
    }
    expect(walkerKind(person(0))).toBe('ordinary');
  });
  it('has more people in a hurry in both rushes, and fewest between them', () => {
    const [morning, evening, midday, night] = [450, 1020, 720, 60].map((at) => hurriedShare(at));
    expect(morning).toBe(WALKER_KIND.hurried.rush);
    expect(evening).toBe(WALKER_KIND.hurried.rush);
    expect(midday).toBe(WALKER_KIND.hurried.midday);
    expect(night).toBeGreaterThan(midday!);
    expect(night).toBeLessThan(morning!);
    expect(share('hurried', 450)).toBeCloseTo(morning!, 1);
    expect(share('hurried', 720)).toBeCloseTo(midday!, 1);
    // Eased over an hour, and round midnight: nobody changes with a jump of the crowd.
    for (let at = 0; at < 1440; at++)
      expect(Math.abs(hurriedShare(at) - hurriedShare(at + 1))).toBeLessThan(0.03);
  });
  it('makes a hurry last: those hurrying at midday do so in the rush too', () => {
    for (const m of people)
      if (walkerKind(m, 720) === 'hurried') expect(walkerKind(m, 450)).toBe('hurried');
  });
  it('shows an elder at any hour, and a worker while they hurry', () => {
    for (const minutes of [undefined, 450, 720])
      for (const m of people) {
        const kind = walkerKind(m, minutes);
        expect(lookKind(m, minutes)).toBe(
          kind === 'hurried' ? 'worker' : kind === 'elder' ? 'elder' : undefined,
        );
      }
  });

  it('knows a family by its child, and only people have a kind', () => {
    const child: Walker = { ...adult, figure: 'child', lateral: 1 };
    for (const m of people.slice(0, 200)) {
      expect(walkerKind({ ...m, group: [adult, child] }, 450)).toBe('family');
      expect(walkerKind({ ...m, kind: 'dog', group: undefined }, 450)).toBe('ordinary');
      // A company of friends doesn't hobble or hurry.
      expect(['ordinary', 'stroller']).toContain(
        walkerKind({ ...m, group: [adult, adult, adult] }, 450),
      );
    }
  });
  it('slows elders and strollers, never to a crawl, and a hurry stays short of running', () => {
    for (const m of people) {
      const kind = walkerKind(m);
      for (const speed of [0.6, 1.2, 1.5]) {
        const own = ownSpeed(m, speed);
        if (kind === 'elder' || kind === 'stroller') {
          const [lo, hi] = WALKER_KIND[kind].pace;
          expect(own).toBeGreaterThanOrEqual(Math.max(WALKER_KIND.slowest, speed * lo));
          expect(own).toBeLessThanOrEqual(Math.max(WALKER_KIND.slowest, speed * hi));
        } else expect(own).toBe(speed);
        expect(own * hurriedPace(m)).toBeLessThan(RUN.speed[0]);
      }
      expect(hurriedPace(m)).toBeGreaterThanOrEqual(WALKER_KIND.hurried.pace[0]);
      expect(hurriedPace(m)).toBeLessThanOrEqual(WALKER_KIND.hurried.pace[1]);
    }
    expect(pauseShare('hurried')).toBeLessThan(pauseShare('ordinary'));
    expect(pauseShare('stroller')).toBeGreaterThan(pauseShare('ordinary'));
  });
  it('has a child loiter a moment and then catch up, without losing much ground', () => {
    for (const { rank } of people.slice(0, 60)) {
      const paces: number[] = [];
      for (let walked = 0; walked < 400; walked += 0.1) paces.push(familyPace({ rank, walked }));
      expect(new Set(paces)).toEqual(
        new Set([1, WALKER_KIND.family.slow, WALKER_KIND.family.catchUp]),
      );
      // They speed up only after having loitered.
      for (let i = 1; i < paces.length; i++)
        if (paces[i]! > 1 && paces[i - 1]! <= 1) expect(paces[i - 1]).toBe(WALKER_KIND.family.slow);
      const seconds = paces.reduce((sum, pace) => sum + 0.1 / pace, 0);
      expect(400 / seconds).toBeGreaterThan(0.9);
    }
  });
  it('rests elders for a few seconds every so many metres, whatever the length of a step', () => {
    const [near, far] = WALKER_KIND.elder.restM,
      [least, most] = WALKER_KIND.elder.rest;
    for (const m of elders.slice(0, 40)) {
      const rests = (step: number) => {
        const out: number[] = [];
        for (let k = 0; k < Math.round(1000 / step); k++) {
          const rest = elderRest(m, k * step, (k + 1) * step);
          if (rest) out.push(rest);
        }
        return out;
      };
      const seconds = rests(0.05);
      expect(seconds).toEqual(rests(0.4));
      expect(seconds.length).toBeGreaterThanOrEqual(Math.floor(1000 / far));
      expect(seconds.length).toBeLessThanOrEqual(Math.ceil(1000 / near));
      expect(Math.min(...seconds)).toBeGreaterThanOrEqual(least);
      expect(Math.max(...seconds)).toBeLessThanOrEqual(most);
    }
    expect(elderRest(person(0), 0, 1000)).toBe(0);
    expect(elderRest(elders[0]!, 10, 10)).toBe(0);
  });
});

describe('kinds of walkers on the map', () => {
  /** One path with only these people on it, each far from the next and with nothing else to do. */
  const path = (ranks: number[]) => {
    const b = new LifeBuilder();
    b.line(
      [
        { x: 0, y: 2048 },
        { x: 4095, y: 2048 },
      ],
      LifeLine.path,
      4,
    );
    const life = new TileLife(tile, b.finish(), 1);
    life.flocks.length = life.gatherers.length = life.stalls.length = 0;
    life.scenes.sites.length = 0;
    const movers = ranks.map((rank, i): Mover => {
      const x = 200 + (i * 3000) / ranks.length;
      return {
        kind: 'person',
        line: 0,
        from: 0,
        dir: 1,
        d: x,
        speed: ownSpeed(person(rank), 1.2) * perMeter,
        paint: 0,
        lane: 0,
        pause: 0,
        rank,
        x,
        y: 2048,
        hx: 1,
        hy: 0,
        group: [{ ...adult }],
        walked: 0,
      };
    });
    life.movers.splice(0, life.movers.length, ...movers);
    // Nobody stops, turns back or breaks into a run by chance.
    Object.assign(life, { walkerRng: () => 0.999, runRng: () => 0.999 });
    return { life, movers };
  };
  const rankOf = (kind: WalkerKind) =>
    people.find((m) => walkerKind(m, 450) === kind && m.rank > 0.05)!.rank;

  it('walks the hurried far ahead of the elder, who stands to rest on the way', () => {
    const { life, movers } = path([rankOf('hurried'), 0, rankOf('elder')]);
    const from = movers.map((m) => m.x);
    let rested = 0,
      dead = 0;
    const last = movers.map((m) => m.v ?? 0);
    for (let i = 0; i < 60 * 10; i++) {
      life.step(0.1, undefined, undefined, undefined, { rain: 0, minutes: 450, clock: i / 10 });
      if (movers[2]!.pause > 0) rested += 0.1;
      movers.forEach((m, k) => {
        // From a walk to a stand or back in one step of a tenth of a second.
        if (Math.abs((m.v ?? 0) - last[k]!) > 0.4 * perMeter && i) dead++;
        last[k] = m.v ?? 0;
      });
    }
    const [hurried, ordinary, elder] = movers.map((m, i) => (m.x - from[i]!) / perMeter / 60);
    expect(hurried! / ordinary!).toBeGreaterThan(1.15);
    expect(elder! / ordinary!).toBeLessThan(0.75);
    expect(rested).toBeGreaterThan(2);
    expect(dead).toBe(0);
  });
});
