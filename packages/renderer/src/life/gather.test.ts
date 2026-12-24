import { describe, expect, it } from 'vitest';
import type { Cloudburst } from './cloudburst';
import { PALAY_SHOW_SHARE } from './config';
import type { PalayFixture } from './fixtures';
import {
  GATHER,
  gatheredAt,
  Gathering,
  onStrip,
  PACES,
  rakeAt,
  shareAt,
  stripAt,
  whenAt,
  type PalaySky,
  type Spell,
} from './gather';
import { COVERED, edgeOf, heapOf, ownOf, RAKE, SWEPT, sweepOf, tarpOf } from './sweep';

/** Along x, with a coordinate a meter, but for the globe's sake far from a round number. */
const strip = (hash = 0.1, length = 30): PalayFixture => ({
  kind: 'palay',
  from: [10, 5],
  to: [10 + length, 5],
  across: [10, 6],
  hash,
  length,
});
const shower = (from: number, to: number): Spell => ({ from, to, starts: 'rain', ends: 'rain' });
/** The most of anything over a stretch of time that a sum over the clock changes from step to step. */
const steps = (from: number, to: number, by: number, of: (time: number) => number) => {
  let most = 0;
  for (let time = from + by; time <= to; time += by)
    most = Math.max(most, Math.abs(of(time) - of(time - by)));
  return most;
};

describe('how a strip lies', () => {
  const rain = [shower(1000, 1300)];

  it('is spread until somebody starts, in a heap in half a minute, and out again after', () => {
    expect(gatheredAt([], 0.3, 50).share).toBe(0);
    expect(gatheredAt(rain, 0, 999).share).toBe(0);
    const { gather, spread, comes } = PACES.rain;
    expect(gatheredAt(rain, 0, 1000 + gather / 2)).toMatchObject({ share: 0.5, inward: true });
    expect(gatheredAt(rain, 0, 1000 + gather)).toMatchObject({ share: 1, inward: true });
    expect(gather).toBeGreaterThanOrEqual(25);
    expect(gather).toBeLessThanOrEqual(30);
    // The tarp stays until they are there.
    expect(gatheredAt(rain, 0, 1300 + comes)).toMatchObject({ share: 1, inward: false });
    expect(gatheredAt(rain, 0, 1300 + comes + spread).share).toBe(0);
  });

  it('starts strips a little apart, each at the same time for everybody', () => {
    const starts = [0, 0.3, 0.9].map((own) => gatheredAt(rain, own, 1200).since);
    expect(new Set(starts).size).toBe(3);
    expect(Math.max(...starts) - Math.min(...starts)).toBeLessThan(PACES.rain.apart);
  });

  it('never jumps, not when it rains again while they still spread it', () => {
    const spells = [shower(1000, 1200), shower(1320, 1500)];
    const of = (time: number) => gatheredAt(spells, 0.2, time).share;
    expect(of(1330)).toBeGreaterThan(0);
    expect(steps(950, 1700, 0.1, of)).toBeLessThan(0.1 / PACES.rain.gather + 1e-6);
    expect(gatheredAt(spells, 0.2, 1330).before).toMatchObject({ inward: false });
  });

  it('leaves it under the tarp between two showers so close that it is not worth it', () => {
    const near = [shower(1000, 1200), shower(1200 + GATHER.brief / 2, 1500)];
    for (let time = 1050; time < 1500; time += 5) expect(gatheredAt(near, 0, time).share).toBe(1);
  });

  describe.each([0.05, 0.5, 0.95])(
    'where it rains right before the end of the day (own %s)',
    (own) => {
      const end = 10_000;
      const night: Spell = { from: end - GATHER.early, to: end + 5000, starts: 'day', ends: 'day' };
      /** As the first strip hears of it, and then its drops, s before the end of the day. */
      const dropsAt = (before: number, length = 240) =>
        shower(end - before - GATHER.lead, end - before + length + GATHER.dries);
      const spellsOf = (...showers: Spell[]) => [night, ...showers].sort((a, b) => a.from - b.from);

      it('is under its tarp while it rains, whenever that is, and stays there', () => {
        for (let before = 660; before > 30; before -= 7) {
          const spells = spellsOf(dropsAt(before));
          const of = (time: number) => gatheredAt(spells, own, time).share;
          const covered = end - before + PACES.rain.gather - GATHER.lead + PACES.rain.apart;
          for (let time = covered; time < end - before + 240; time += 20)
            expect(of(time)).toBeGreaterThanOrEqual(COVERED);
          expect(of(end + PACES.day.gather)).toBe(1);
        }
      });

      it('never jumps, and hurries only from when the rain comes', () => {
        for (const before of [640, 560, 480, 330, 200, 60]) {
          const spells = spellsOf(dropsAt(before));
          const of = (time: number) => gatheredAt(spells, own, time).share;
          expect(steps(end - 800, end + 400, 0.5, of)).toBeLessThan(0.5 / PACES.rain.gather + 1e-6);
        }
      });
    },
  );

  it('hurries with what was begun without a hurry, from as far as that has come', () => {
    const night: Spell = { from: 1000, to: 5000, starts: 'day', ends: 'day' };
    const spells = [night, shower(1060, 1300)];
    const day = gatheredAt(spells, 0, 1059);
    expect(day).toMatchObject({ pace: 'day', since: 1000, inward: true });
    const now = gatheredAt(spells, 0, 1065);
    expect(now).toMatchObject({ pace: 'rain', since: 1060, inward: true, sacks: true });
    expect(now.base).toBeCloseTo(60 / PACES.day.gather);
    // Whoever walks to it from the raking goes on from there.
    expect(now.before).toMatchObject({ pace: 'day', before: { inward: false } });
    expect(gatheredAt(spells, 0, 1300)).toMatchObject({ share: 1, inward: true });
    expect(gatheredAt(spells, 0, 5001)).toMatchObject({ pace: 'day', inward: false });
    // What already lies under its tarp is left alone.
    expect(gatheredAt([night, shower(1160, 1300)], 0, 1200).since).toBe(1000);
  });

  it('packs up for the night only, and not in rain without an end', () => {
    const night: Spell = { from: 9000, to: 20_000, starts: 'day', ends: 'day' };
    const storm = shower(1000, Infinity);
    expect(gatheredAt([storm, night], 0, 2000)).toMatchObject({ share: 1, sacks: false });
    expect(gatheredAt([storm, night], 0, 9500)).toMatchObject({ share: 1, sacks: true });
    expect(gatheredAt([night, shower(9500, Infinity)], 0, 9600).sacks).toBe(true);
  });

  it('knows when it comes to a share, which is what the people there go by', () => {
    for (const time of [1010, 1320]) {
      const now = gatheredAt(rain, 0.4, time);
      for (const share of [0.2, SWEPT, COVERED])
        expect(shareAt(now, whenAt(now, share))).toBeCloseTo(share);
    }
  });

  it('draws the grain into the heap first and then covers it', () => {
    const length = 40;
    expect(edgeOf(length, 0)).toBe(length / 2);
    expect(edgeOf(length, SWEPT)).toBeCloseTo(heapOf(length));
    expect(tarpOf(SWEPT)).toBe(0);
    expect(tarpOf(COVERED)).toBe(1);
    expect(sweepOf(0.1)).toBe(0);
    for (let share = 0.05; share <= 1; share += 0.05)
      expect(edgeOf(length, share)).toBeLessThanOrEqual(edgeOf(length, share - 0.05));
  });
});

describe('raking', () => {
  it('goes up and down in all lanes without a jump and stays on the grain', () => {
    const length = 32;
    const leg = (length - 2 * RAKE.inset) / RAKE.speed + RAKE.turn;
    const round = leg * RAKE.lanes.length * 2;
    const lanes = new Set<number>();
    for (let time = 0; time < round * 1.2; time += 0.1) {
      const [a, b] = [rakeAt(length, time), rakeAt(length, time + 0.1)];
      expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.15);
      expect(a.x).toBeGreaterThanOrEqual(RAKE.inset - 1e-9);
      expect(a.x).toBeLessThanOrEqual(length - RAKE.inset + 1e-9);
      if (!a.over) lanes.add(a.y);
    }
    expect([...lanes].sort((a, b) => a - b)).toEqual([...RAKE.lanes]);
  });

  it('finds its way between a strip and the map', () => {
    const at = stripAt(strip(), [12, -1.5]);
    expect(at).toEqual([22, 3.5]);
    const [x, y] = onStrip(strip(), at);
    expect(x).toBeCloseTo(12);
    expect(y).toBeCloseTo(-1.5);
  });
});

describe('what brings the palay in', () => {
  const midnight = 100_000;
  const at = (hour: number) => midnight + hour * 3600;
  const sky = (more: Partial<PalaySky> = {}): PalaySky => ({
    drying: 1,
    time: at(12),
    weather: 'live',
    showers: [],
    out: true,
    hours: [8, 16],
    midnight,
    bursts: [],
    ...more,
  });
  const share = (gathering: Gathering, one: PalayFixture, more: Partial<PalaySky>) => {
    gathering.update([one], sky(more));
    return one.now!.share;
  };

  it('uses as many strips as the harvest has palay to dry, always the same first', () => {
    const strips = Array.from({ length: 200 }, (_, i) => strip((i + 0.5) / 200));
    const used = (drying: number) => {
      new Gathering().update(strips, sky({ drying }));
      return strips.filter(({ now }) => now).map(({ hash }) => hash);
    };
    const all = used(1);
    expect(all.length / 200).toBeCloseTo(PALAY_SHOW_SHARE, 1);
    const third = used(1 / 3);
    expect(third.length / all.length).toBeCloseTo(1 / 3, 1);
    for (const hash of third) expect(all).toContain(hash);
    expect(used(0)).toEqual([]);
    new Gathering().update(strips, undefined);
    expect(strips.some(({ now, raked }) => now ?? raked)).toBe(false);
  });

  it('is under its tarp a little after the first drops, and people see them coming', () => {
    const showers = [{ from: at(12), to: at(12) + 280 }];
    for (const hash of [0.01, 0.1, 0.2, 0.3]) {
      const [gathering, one] = [new Gathering(), strip(hash)];
      expect(share(gathering, one, { showers, time: at(12) - 25 })).toBe(0);
      expect(one.raked).toBeDefined();
      expect(share(gathering, one, { showers, time: at(12) - 10 })).toBeGreaterThan(0);
      expect(one.raked).toBeUndefined();
      expect(share(gathering, one, { showers, time: at(12) + 16 })).toBe(1);
      expect(one.now!.sacks).toBe(false);
      expect(share(gathering, one, { showers, time: at(12) + 280 + 30 })).toBe(1);
      expect(share(gathering, one, { showers, time: at(12) + 280 + 120 })).toBe(0);
    }
  });

  it('comes in for the night with its sacks and out again in the morning, unhurried', () => {
    const [gathering, one] = [new Gathering(), strip(0.05)];
    expect(share(gathering, one, { time: at(16) - 700 })).toBe(0);
    expect(share(gathering, one, { time: at(17) })).toBe(1);
    expect(one.now).toMatchObject({ sacks: true, pace: 'day' });
    expect(share(gathering, one, { time: at(7) })).toBe(1);
    expect(share(gathering, one, { time: at(9) })).toBe(0);
    const of = (time: number) => share(gathering, one, { time });
    expect(steps(at(15.5), at(16.5), 1, of)).toBeLessThan(0.01);
  });

  it('is swept up when the visitor asks for a storm, and spread again when it is over', () => {
    const [gathering, one] = [new Gathering(), strip(0.05)];
    let time = at(12);
    expect(share(gathering, one, { time })).toBe(0);
    const of = (weather: PalaySky['weather']) => {
      time += 0.1;
      return share(gathering, one, { weather, time });
    };
    let was = 0;
    for (let i = 0; i < 400; i++) {
      const next = of('storm');
      expect(next).toBeGreaterThanOrEqual(was);
      expect(next - was).toBeLessThan(0.01);
      was = next;
    }
    expect(was).toBe(1);
    for (let i = 0; i < 1100; i++) {
      const next = of('dry');
      expect(was - next).toBeLessThan(0.01);
      was = next;
    }
    expect(was).toBe(0);
  });

  it('is there at once as it ends up where nothing may move, or in a storm from the start', () => {
    const [still, one] = [new Gathering(), strip(0.05)];
    expect(share(still, one, { time: undefined })).toBe(0);
    expect(one.raked).toBeUndefined();
    expect(share(still, one, { time: undefined, weather: 'storm' })).toBe(1);
    expect(share(still, one, { time: undefined, out: false })).toBe(1);
    expect(one.now!.sacks).toBe(true);
    expect(share(new Gathering(), one, { weather: 'storm' })).toBe(1);
    // An hour from the menu comes with the light of it.
    const chosen = new Gathering();
    expect(share(chosen, one, { midnight: undefined })).toBe(0);
    expect(share(chosen, one, { midnight: undefined, out: false })).toBe(1);
    expect(one.now!.sacks).toBe(true);
  });

  it("is swept up under a little cloud of the visitor's own, and only there", () => {
    const gathering = new Gathering();
    const [wet, dry] = [strip(0.05), { ...strip(0.06), from: [10, 80], to: [40, 80], across: [10, 81] }] as [PalayFixture, PalayFixture]; // prettier-ignore
    const burst = { at: [25, 7], radiusM: 6, rain: 0.8 } as unknown as Cloudburst;
    let time = at(12);
    const run = (seconds: number, bursts: Cloudburst[]) => {
      for (let i = 0; i < seconds * 4; i++)
        gathering.update([wet, dry], sky({ time: (time += 0.25), bursts }));
      return [wet.now!.share, dry.now!.share];
    };
    expect(run(1, [])).toEqual([0, 0]);
    const [began] = run(3, [burst]);
    expect(began).toBeGreaterThan(0);
    // It is all gathered even if the cloud is gone before that, and raked out soon after.
    const [on] = run(6, []);
    expect(on).toBeGreaterThan(began!);
    expect(run(70, [])).toEqual([0, 0]);
  });

  it('gives every strip something of its own', () => {
    const owns = Array.from({ length: 60 }, (_, i) => ownOf({ hash: i / 173 }));
    for (const own of owns) expect(own >= 0 && own < 1).toBe(true);
    expect(owns.filter((own) => own < 0.5).length).toBeGreaterThan(15);
    expect(owns.filter((own) => own >= 0.5).length).toBeGreaterThan(15);
  });
});
