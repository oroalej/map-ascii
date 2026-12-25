import { describe, expect, it } from 'vitest';
import { asAnswered, GLIDE, Glide, sameOrder } from './glide';
import type { FrameView } from './host';
import { flashLit } from './lamps';
import type { VisibleAgent } from './simulate';

const METER = 1 / 111_320;
const LAT = 13.6;
const WIDE = Math.cos((LAT * Math.PI) / 180);
/** Someone so many meters east and north, heading so many degrees counterclockwise from east. */
const agent = (
  id: number | undefined,
  east: number,
  {
    north = 0,
    heading = 0,
    ...over
  }: Partial<VisibleAgent> & { north?: number; heading?: number } = {},
): VisibleAgent => {
  const [c, s] = [Math.cos((heading * Math.PI) / 180), Math.sin((heading * Math.PI) / 180)];
  const at = (x: number, y: number): [number, number] => [(x * METER) / WIDE, LAT + y * METER];
  const [lng, lat] = at(east, north);
  return {
    kind: 'vehicle',
    vehicle: 'car',
    lng,
    lat,
    ahead: at(east + c, north + s),
    side: at(east + s, north - c),
    flap: 0,
    ...(id !== undefined && { inspectionId: id }),
    ...over,
  };
};
const view = (at: number | undefined, agents: VisibleAgent[], over: Partial<FrameView> = {}) => ({
  agents,
  at,
  generation: 1,
  folklore: { sprites: [], haunts: [] },
  puffs: new Float64Array(0),
  procession: undefined,
  signalClock: 0,
  cellGuard: () => undefined,
  ...over,
});
const east = ({ lng }: VisibleAgent) => (lng * WIDE) / METER;
const heading = ({ lng, lat, ahead }: VisibleAgent) =>
  (Math.atan2(ahead![1] - lat, (ahead![0] - lng) * WIDE) * 180) / Math.PI;

/** One answer reached, and the next one in `gap` later. */
const between = (from: VisibleAgent[], to: VisibleAgent[], gap = 0.05) => {
  const glide = new Glide();
  glide.accept(view(0, from), 0);
  glide.advance(gap);
  glide.accept(view(gap, to), gap);
  let now = gap;
  return {
    glide,
    /** Goes on by this share of the gap; the clock is a touch slow until it has its `spareS`. */
    on: (share: number) => {
      glide.advance((now += (share * gap) / (1 - GLIDE.spareS / GLIDE.settleS)));
      return glide.agents;
    },
  };
};

/**
 * Frames `frameS` apart, with a step asked for every `gapS` or as soon as the last is
 * answered, `late()` seconds after: how far a car at 10 m/s is seen to go in each frame.
 */
const drive = (frameS: number, gapS: number, late: (step: number) => number, seconds = 20) => {
  const glide = new Glide();
  const went: number[] = [];
  let pending: { view: FrameView; due: number } | undefined;
  let [asked, step, was] = [-Infinity, 0, NaN];
  for (let now = 0; now < seconds; now += frameS) {
    if (pending && now >= pending.due) {
      glide.accept(pending.view, now);
      pending = undefined;
    }
    if (!pending && now - asked >= gapS - 0.004) {
      asked = now;
      pending = { view: view(now, [agent(1, now * 10)]), due: now + late(step++) };
    }
    glide.advance(now);
    const seen = glide.agents[0];
    if (!seen) continue;
    // Never ahead of the simulation, nor far behind it.
    expect(east(seen)).toBeLessThanOrEqual(now * 10 + 1e-6);
    if (!Number.isNaN(was)) went.push(east(seen) - was);
    was = east(seen);
  }
  return went;
};
/** Pseudo-random and the same every time, 0-1. */
const dice = (step: number) => (Math.sin(step * 12.9898) * 43758.5453) % 1;

describe('Glide', () => {
  it.each([
    ['60 fps', 1 / 60, 0.05],
    ['30 fps', 1 / 30, 0.066],
    ['144 fps', 1 / 144, 0.04],
    ['60 fps on a slow machine', 1 / 60, 0.09, 0.08],
  ])('goes evenly at %s though answers come unevenly', (_name, frameS, gapS, tookS = 0.008) => {
    const went = drive(frameS, gapS, (step) => tookS + 0.045 * Math.abs(dice(step)));
    const pace = went.slice(Math.ceil(5 / frameS)).map((far) => far / (frameS * 10));
    expect(Math.min(...went)).toBeGreaterThanOrEqual(-1e-6);
    // All but one frame in a hundred, when an answer is later than any before it.
    expect(pace.filter((of) => Math.abs(of - 1) > 0.08).length).toBeLessThan(pace.length / 100);
    expect(Math.max(...pace)).toBeLessThan(1.1);
  });

  it('neither goes back nor hops when an answer is late, and catches up gently', () => {
    const went = drive(1 / 60, 0.05, (step) => (step === 100 ? 1 : 0.015));
    const even = 10 / 60;
    expect(Math.min(...went)).toBeGreaterThanOrEqual(-1e-6);
    // The wait: they stand, and then go on from there.
    expect(went.filter((far) => far < 1e-6).length).toBeGreaterThan(40);
    // A stall is asked to make up for no more than a step can, and here the car did it all.
    const after = went.filter((far) => far > even * (1 + GLIDE.faster) + 1e-6);
    expect(after.length).toBeLessThan(10);
    expect(Math.max(...went.slice(-200))).toBeLessThan(even * 1.02);
    expect(Math.min(...went.slice(-200))).toBeGreaterThan(even * 0.98);
  });

  it('stops at the latest answer and holds still while Life does', () => {
    const { glide, on } = between([agent(1, 0)], [agent(1, 0.5)]);
    expect(east(on(0.5)[0]!)).toBeCloseTo(0.25);
    const { lng } = glide.agents[0]!;
    for (let i = 0; i < 5; i++) glide.advance(0.075);
    expect(glide.agents[0]!.lng).toBe(lng);
    for (let i = 0; i < 9; i++) on(1);
    expect(east(glide.agents[0]!)).toBeCloseTo(0.5, 9);
  });

  it('turns the short way round, at full length and square', () => {
    for (const [from, to, half] of [
      [359, 1, 0],
      [1, 359, 0],
      [170, 190, 180],
      [0, 175, 87.5],
    ] as const) {
      const [seen] = between([agent(1, 0, { heading: from })], [agent(1, 0, { heading: to })]).on(
        0.5,
      );
      const off = heading(seen!) - half;
      expect(off - Math.round(off / 360) * 360).toBeCloseTo(0, 5);
      const { lng, lat, ahead, side } = seen!;
      const [ax, ay] = [(ahead![0] - lng) * WIDE, ahead![1] - lat];
      const [bx, by] = [(side![0] - lng) * WIDE, side![1] - lat];
      expect(Math.hypot(ax, ay) / METER).toBeCloseTo(1, 5);
      expect(Math.hypot(bx, by) / METER).toBeCloseTo(1, 5);
      expect((ax * bx + ay * by) / METER ** 2).toBeCloseTo(0, 5);
    }
  });

  it('lets whoever got too far to have driven jump', () => {
    const { glide, on } = between([agent(1, 0), agent(2, 0)], [agent(1, 60), agent(2, 1)]);
    const [far, near] = on(0.5);
    expect(east(far!)).toBeCloseTo(0);
    expect(east(near!)).toBeCloseTo(0.5);
    for (let i = 0; i < 9; i++) on(1);
    expect(glide.agents.map((a) => Math.round(east(a)))).toEqual([60, 1]);
  });

  it('keeps a kite on its string, however fast a gust and a loop take it', () => {
    const kite = { kind: 'bird', vehicle: undefined, kite: { pull: 1 } } as const;
    const { on } = between([agent(1, 0, kite)], [agent(1, 9, kite)]);
    expect(east(on(0.5)[0]!)).toBeCloseTo(4.5);
  });

  it('knows everyone by identity, whoever comes and goes', () => {
    const from = [agent(1, 0), agent(2, 10), agent(3, 20)];
    const to = [agent(4, 5), agent(3, 21), agent(1, 1)];
    const { glide, on } = between(from, to);
    // The list, and so whoever a tap is on, is the reached answer's until the next is.
    expect(on(0.5).map((a) => [a.inspectionId, east(a).toFixed(1)])).toEqual([
      [1, '0.5'],
      [2, '10.0'],
      [3, '20.5'],
    ]);
    expect(glide.view!.agents).toBe(from);
    for (let i = 0; i < 9; i++) on(1);
    expect(glide.agents).toBe(to);
    expect(glide.view!.agents).toBe(to);
    // The answers themselves are left as they came.
    expect(east(from[0]!)).toBeCloseTo(0);
  });

  it('keeps the cars of a train apart, and another vehicle of the same name', () => {
    const car = (at: number, vehicle: VisibleAgent['vehicle']) =>
      agent(1, at, { kind: 'train', vehicle });
    const seen = between(
      [car(0, 'locomotive'), car(-2, 'coach'), car(-4, 'coach')],
      [car(1, 'locomotive'), car(-1, 'coach'), car(-3, 'coach')],
    ).on(0.5);
    expect(seen.map((a) => +east(a).toFixed(3))).toEqual([0.5, -1.5, -3.5]);
    const [other] = between([car(0, 'locomotive')], [car(1, 'coach')]).on(0.5);
    expect(east(other!)).toBeCloseTo(0);
  });

  it('moves those without an identity only if they are a line or a ball', () => {
    const points = (at: number): [number, number][] => [
      [at * METER, LAT],
      [(at + 3) * METER, LAT],
    ];
    const rope = (at: number) =>
      agent(undefined, at, { kind: 'boat', line: { points: points(at), paints: [0] } });
    const [plain, line] = between(
      [agent(undefined, 0), rope(0)],
      [agent(undefined, 1), rope(1)],
    ).on(0.5);
    expect(east(plain!)).toBeCloseTo(0);
    expect(line!.line!.points[1]![0] / METER).toBeCloseTo(3.5);
  });

  it('knows how far a kite is from the hand all the way', () => {
    const kite = (at: number) => agent(1, at, { kind: 'bird', kite: { pull: 0.5, off: at } });
    const { on } = between([kite(1)], [kite(2)]);
    for (const share of [0.25, 0.5]) {
      const [seen] = on(share);
      expect(seen!.kite!.off).toBeCloseTo(east(seen!));
      expect(seen!.kite!.pull).toBe(0.5);
    }
  });

  it('swings a boom evenly while its truck stands', () => {
    const truck = (at: number) => agent(1, 0, { boom: { to: [at * METER, 0], works: false } });
    const from = truck(1);
    const { on } = between([from], [truck(2)]);
    expect([0.25, 0.25].map((share) => on(share)[0]!.boom!.to[0] / METER)).toEqual([
      expect.closeTo(1.25),
      expect.closeTo(1.5),
    ]);
    expect(from.boom!.to[0] / METER).toBeCloseTo(1);
  });

  it('keeps those in a turning group where they stand, and eases a speed, a wake and a stroke', () => {
    const group = (lateral: number, wake: number, work: 'dig' | 'rake' = 'dig') =>
      agent(1, 0, {
        kind: 'person',
        vehicle: undefined,
        wake,
        ...{ work, worked: 10 * wake },
        people: [{ figure: 'adult', paint: 1, lateral, back: 0, flap: 0 }],
      });
    const from = group(1, 0.2);
    const [seen] = between([from], [group(0, 0.6)]).on(0.5);
    expect(seen!.people![0]!.lateral).toBeCloseTo(0.5);
    expect(seen!.wake).toBeCloseTo(0.4);
    expect(seen!.worked).toBeCloseTo(4);
    // Not from one work into the next.
    expect(between([from], [group(0, 0.6, 'rake')]).on(0.5)[0]!.worked).toBe(2);
    expect(from.people![0]!.lateral).toBe(1);
  });

  it('blinks by the clock between two answers, however far apart, and never in the pointer\u2019s hold', () => {
    // The second blink ends, and is seen to, between two answers a quarter of a second apart.
    const { glide, on } = between([agent(1, 0, { flash: 0.5 })], [agent(1, 2, { flash: 0.75 })], 0.25); // prettier-ignore
    const [first] = on(0.2);
    expect(first!.flash).toBeCloseTo(0.55);
    expect(flashLit(first!.flash)).toBe(true);
    expect(on(0.4).map(({ flash }) => [flash! > 0.6, flashLit(flash)])).toEqual([[true, false]]);
    // What an answer said stays as it was.
    expect(glide.view!.agents[0]!.flash).toBe(0.5);
    glide.hold(1);
    expect(glide.agents[0]!.flash).toBeUndefined();
    expect(on(0.1)[0]!.flash).toBeUndefined();
  });

  it('takes and adds at once whoever a command does, and has the rest go on as they were', () => {
    const { glide, on } = between([agent(1, 0), agent(2, 5)], [agent(1, 1), agent(2, 6)]);
    on(0.5);
    // It leaves the time as it was, and so does an answer while Life's clock stands.
    for (let i = 0; i < 2; i++) {
      glide.accept(view(0.05, [agent(3, 9), agent(1, 1)]), 0.075);
      glide.advance(0.075);
      expect(glide.agents.map((a) => [a.inspectionId, +east(a).toFixed(2)])).toEqual([
        [3, 9],
        [1, 0.5],
      ]);
      expect(glide.view!.agents).toHaveLength(2);
    }
    let was = 0.5;
    for (let i = 0; i < 9; i++) {
      const at = east(on(0.2)[1]!);
      expect(at).toBeGreaterThanOrEqual(was);
      expect(at - was).toBeLessThan(0.3);
      was = at;
    }
    expect(was).toBeCloseTo(1, 9);
  });

  it('holds whoever the pointer is on where they are drawn, and lets them catch up after', () => {
    const glide = new Glide();
    let [now, at, held] = [0, 0, false];
    const seen: number[] = [];
    const run = (steps: number) => {
      for (let i = 0; i < steps * 3; i++) {
        if (i % 3 === 0) {
          glide.accept(view(now, [agent(1, at), agent(2, now * 10)]), now);
          if (!held) at += 0.5;
        }
        glide.advance((now += 0.05 / 3));
        expect(east(glide.agents[1]!)).toBeLessThanOrEqual(now * 10);
        seen.push(east(glide.agents[0]!));
      }
      return seen.splice(0);
    };
    const place = run(20).at(-1)!;
    const other = east(glide.agents[1]!);
    glide.hold(1);
    // The simulation takes a step more to hear of it, and has it well ahead.
    expect(Math.max(...run(1).map((x) => Math.abs(x - place)))).toBeLessThan(1e-6);
    held = true;
    expect(Math.max(...run(20).map((x) => Math.abs(x - place)))).toBeLessThan(1e-6);
    expect(at - place).toBeGreaterThan(0.5);
    // The cells and the pointer go by the answer that is reached, which has it there too.
    expect(east(glide.view!.agents[0]!)).toBeCloseTo(place, 6);
    expect(east(glide.agents[1]!) - other).toBeCloseTo(10.5, 0);
    glide.hold(undefined);
    held = false;
    const after = run(40);
    const steps = after.map((x, i) => x - (after[i - 1] ?? place));
    expect(Math.min(...steps)).toBeGreaterThanOrEqual(-1e-6);
    // No hop: at most about twice its pace of half a meter in three frames.
    expect(Math.max(...steps)).toBeLessThan(0.4);
    expect(steps.at(-1)).toBeCloseTo(0.5 / 3, 3);
    expect(at - after.at(-1)!).toBeLessThan(2);
  });

  it('has whoever was picked up land where they are put, not where they were held', () => {
    const { glide, on } = between([agent(1, 0), agent(2, 0)], [agent(1, 1), agent(2, 1)]);
    on(0.5);
    glide.hold(1);
    glide.accept(view(0.2, [agent(2, 2)]), 0.2);
    glide.forget(1);
    glide.hold(undefined);
    glide.accept(view(0.3, [agent(1, 5), agent(2, 3)]), 0.3);
    for (let now = 0.3; now < 1.2; now += 0.05) glide.advance(now);
    expect(east(glide.agents[0]!)).toBeCloseTo(5, 6);
  });

  it('knows how fast the fastest goes', () => {
    const { glide, on } = between(
      [agent(1, 0), agent(2, 0), agent(3, 0)],
      [agent(1, 0.1), agent(2, 0.5), agent(3, 90)],
    );
    on(0.5);
    // Whoever jumped didn't drive.
    expect(glide.fastest).toBeCloseTo(10, 6);
    glide.accept(undefined, 1);
    expect(glide.fastest).toBe(0);
  });

  it('shows another season, city or event at once', () => {
    const { glide, on } = between([agent(1, 0)], [agent(1, 1)]);
    on(0.5);
    const city = view(0.1, [agent(1, 9)], { generation: 2 });
    glide.accept(city, 0.12);
    expect(glide.agents).toBe(city.agents);
    // Without a time there is nothing to go by.
    const plain = view(undefined, [agent(1, 3)]);
    glide.accept(plain, 0.2);
    expect(glide.agents).toBe(plain.agents);
    glide.accept(undefined, 0.3);
    expect(glide.view).toBeUndefined();
    expect(glide.agents).toEqual([]);
  });
});

it('has the cells keep everyone where the answer has them, whoever joins the drawn list', () => {
  const { glide, on } = between([agent(1, 0), agent(2, 5)], [agent(1, 1), agent(2, 6)]);
  const answer = glide.view!.agents;
  on(0.2);
  // One of them has something added, and another one comes after them.
  const drawn = glide.agents.map((one, i) => (i ? one : { ...one, candle: true }));
  const cells = asAnswered([...drawn, agent(undefined, 9, { drawSeed: -3 })], answer);
  on(0.6);
  expect(east(glide.agents[1]!)).toBeCloseTo(5.8, 1);
  expect(cells.map(east).map(Math.round)).toEqual([0, 5, 9]);
  expect(cells.slice(0, 2).map(heading)).toEqual(answer.map(heading));
  expect(cells[0]!.candle).toBe(true);
  expect(sameOrder(cells.slice(0, 2), glide.agents)).toBe(true);
});

it('tells whether two lists have the same agents in the same order', () => {
  const list = [agent(1, 0), agent(2, 0)];
  expect(sameOrder(list, [agent(1, 5), agent(2, 6)])).toBe(true);
  expect(sameOrder(list, [agent(2, 0), agent(1, 0)])).toBe(false);
  expect(sameOrder(list, [agent(1, 0)])).toBe(false);
});

describe('the clock whoever moves is drawn by', () => {
  it('goes on between two answers as they do', () => {
    const glide = new Glide();
    expect(glide.drawnClock).toBeUndefined();
    glide.accept(view(0, [agent(1, 0)], { signalClock: 40 }), 0);
    glide.advance(0.05);
    expect(glide.drawnClock).toBe(40);
    glide.accept(view(0.05, [agent(1, 1)], { signalClock: 40.05 }), 0.05);
    let was = 40;
    for (let now = 0.05; now < 0.1; now += 0.01) {
      glide.advance(now);
      const clock = glide.drawnClock!;
      expect(clock).toBeGreaterThanOrEqual(was);
      // A car at 20 m/s is just as far as that says.
      expect(east(glide.agents[0]!)).toBeCloseTo((clock - 40) * 20, 4);
      was = clock;
    }
    expect(was).toBeGreaterThan(40.02);
  });

  it('has the splash out of a pothole known before the wheel is drawn in it', () => {
    const works = { kind: 'pothole', length: 1, width: 1 } as const;
    const hit = { at: 0.03, speed: 8, way: 1, full: 1, reach: 2 } as const;
    const hole = (more = {}) =>
      agent(undefined, 0, { prop: 'works', drawSeed: -5, works: { ...works, ...more } });
    const { glide, on } = between([hole()], [hole({ hit })]);
    expect(on(0.1)[0]!.works!.hit).toEqual(hit);
    expect(glide.view!.agents[0]!.works!.hit).toBeUndefined();
    // One that still shows is over first.
    const last = { ...hit, at: -0.6 };
    const again = between([hole({ hit: last })], [hole({ hit })]);
    expect(again.on(0.1)[0]!.works!.hit).toEqual(last);
  });
});
