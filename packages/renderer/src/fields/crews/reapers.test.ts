import { describe, expect, it } from 'vitest';
import { artStamp } from '../../drawings/stamps';
import { drawSeedOf } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import type { Pen } from '../../touch/touches';
import { cornerOf, shiftOf, WORK, type Farm } from '../farms';
import { REAPER } from '../figures/reapers';
import { laneAt } from '../fronts';
import { LAND, type Spot } from '../land';
import type { Harvest } from '../scene';
import { farmsOn, farmWith, fieldOn, ground, placeIn } from '../testing';
import { dikesOf, planOf, Reapers, roundAt, rowOf, stackArt, stackAt } from './reapers';

type Task = 'reap' | 'pick' | 'cut';
const TASKS = ['reap', 'pick', 'cut'] as const;
const FARMS = Object.fromEntries(TASKS.map((task) => [task, farmWith(task)])) as Record<Task, Farm>;
const roundOf = (task: Task) => (FARMS[task].order.length + WORK[task].rest) * WORK[task].seconds;
/** When a farm's round begins, in shared seconds. */
const startOf = (task: Task) => {
  const round = roundOf(task);
  const into = roundAt(FARMS[task], task, 0);
  return round - into;
};
const see = (task: Task, time: number, more = {}, crew = new Reapers()) =>
  crew.update(fieldOn(FARMS[task], { time, wide: 0.25, tall: 0.42, ...more }));
const carries = ({ fieldLabel = '' }: VisibleAgent) => /gathering|carrying/.test(fieldLabel);
const rowIn = ({ added = [] }: Harvest) => added.filter((agent) => !carries(agent));
const works = ({ drawn }: VisibleAgent) =>
  [REAPER.reaps, REAPER.picks, REAPER.cuts, REAPER.stretches].includes(drawn![0]!.figure);
const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** What a touch draws, in characters. */
const inked = (draw: ((pen: Pen) => void) | undefined) => {
  const marks: string[] = [];
  draw?.({
    age: 0,
    wide: 0.25,
    tall: 0.42,
    night: 0,
    mark: (glyph) => marks.push(glyph),
    bird: () => {},
    art: ({ art }) => marks.push(...art().map(([glyphs]) => glyphs)),
  });
  return marks;
};

describe.each(TASKS)('those who %s', (task) => {
  const farm = FARMS[task];
  const start = startOf(task);
  const { seconds, walk, lane } = WORK[task];

  it('stand in a row right behind the edge of the crop', () => {
    let seen = 0;
    for (const share of [0.03, 0.2, 0.37, 0.6, 0.83]) {
      const time = start + seconds + walk + share * (seconds - walk);
      const { turn, done } = shiftOf(farm, task, time);
      const plot = farm.order[turn]!;
      const front = laneAt(plot.size, lane, cornerOf(task, plot), done);
      const row = rowIn(see(task, time));
      expect(row.length).toBeGreaterThan(1);
      expect(row.length).toBeLessThan(7);
      // They are just turning into the next lane.
      if (!row.every(works)) continue;
      seen++;
      for (const agent of row) {
        const at = placeIn(farm, agent);
        const behind = (plot.at[0] + front.at[0] - at[0]) * front.way;
        expect(behind).toBeGreaterThan(0.2);
        expect(behind).toBeLessThan(2.2);
        expect(Math.abs(plot.at[1] + front.at[1] - at[1])).toBeLessThan(lane / 2 + 0.6);
        const ahead = placeIn(farm, { lng: agent.ahead![0], lat: agent.ahead![1] });
        expect((ahead[0] - at[0]) * front.way).toBeGreaterThan(0.9);
      }
      // Nobody stands where somebody else does.
      const across = row.map((agent) => placeIn(farm, agent)[1]).sort((a, b) => a - b);
      for (let i = 1; i < across.length; i++)
        expect(across[i]! - across[i - 1]!).toBeGreaterThan(0.7);
    }
    expect(seen).toBeGreaterThan(2);
  });

  it('go from lane to lane and plot to plot without a jump, all through a round', () => {
    const plan = planOf(farm, task);
    // The way itself in fine steps, and what is drawn of it round every turn.
    const crew = new Reapers();
    const turns = [
      ...plan.lanes.flatMap((plot) => [plot[0]!.starts, plot[0]!.ends, plot.at(-1)!.ends]),
      0,
      roundOf(task) - 5,
    ];
    for (const turn of turns) {
      let before = new Map<number, Spot>();
      for (let t = turn - 4; t < turn + 12; t += 0.05) {
        const now = new Map<number, Spot>();
        for (const agent of see(task, start + t, {}, crew).added!)
          now.set(agent.drawSeed!, placeIn(farm, agent));
        for (const [id, at] of now)
          if (before.has(id)) expect(apart(at, before.get(id)!)).toBeLessThan(0.15);
        before = now;
      }
    }
  });

  it('are the same people for everyone who looks at the same moment', () => {
    const time = start + 1.4 * seconds;
    const first = see(task, time);
    const crew = new Reapers();
    see(task, time - 700, {}, crew);
    see(task, time - 30, {}, crew);
    const later = see(task, time, {}, crew);
    expect(later.added).toEqual(first.added);
    expect(new Set(first.added!.map(({ drawSeed }) => drawSeed)).size).toBe(first.added!.length);
    expect(first.added!.every(({ stays, fieldLabel }) => stays && fieldLabel?.endsWith('(simulated)'))).toBe(true); // prettier-ignore
  });

  it('sit on the dike by the stack while the farm rests', () => {
    const time = start + (farm.order.length + 0.5) * seconds;
    const { added } = see(task, time);
    expect(added!.length).toBeGreaterThan(2);
    const plan = planOf(farm, task);
    for (const agent of added!) {
      expect(agent.drawn![0]!.figure).toBe(REAPER.sits);
      const [along, across] = placeIn(farm, agent);
      expect(Math.abs(across - plan.corner[1])).toBeLessThan(1);
      expect(Math.abs(along - plan.corner[0])).toBeLessThan(25);
    }
  });

  it('leave a stack that grows load by load, and is gone when it all starts over', () => {
    const plan = planOf(farm, task);
    expect(plan.loads.length).toBeGreaterThan(farm.order.length);
    const shares = plan.loads.map(({ share }) => share);
    expect([...shares].sort((a, b) => a - b)).toEqual(shares);
    expect(shares.at(-1)).toBe(1);
    expect(stackAt(plan, plan.loads[0]!.t - 1)).toBe(0);
    expect(stackAt(plan, plan.loads.at(-1)!.t + 1)).toBeCloseTo(1, 1);
    expect(stackAt(plan, plan.round - 1)).toBe(0);
  });

  it('are not there at night, in a storm, or from far away', () => {
    const time = start + 1.4 * seconds;
    expect(see(task, time, { out: () => false }).added).toEqual([]);
    expect(see(task, time, { wide: 6, tall: 10 })).toMatchObject({ added: [], touches: [] });
    // What they left is.
    expect(see(task, time, { out: () => false }).touches!.length).toBeGreaterThan(0);
    // There are fewer of them where there is less room, and in a small crowd.
    const some = rowIn(see(task, time, { wide: 1.7, tall: 2.9 })).length;
    expect(some).toBeLessThan(rowIn(see(task, time)).length);
    expect(rowIn(see(task, time, { wide: 0.1, tall: 0.16, crowd: 0.3 })).length).toBeLessThan(
      rowIn(see(task, time, { wide: 0.1, tall: 0.16 })).length,
    );
  });
});

it('goes on as before when more of the map comes in, and starts over where a plot turns out not to be one', () => {
  const [a, b] = [farmWith('reap', 1, farmsOn()), farmWith('reap', 1, farmsOn())];
  const time = 5000;
  const crew = new Reapers();
  const seen = (farm: Farm) => crew.update(fieldOn(farm, { time, wide: 0.25, tall: 0.42 })).added;
  expect(seen(b)).toEqual(seen(a));
  const less = { ...b, order: b.order.slice(0, 3) };
  expect(seen(less)).toEqual(new Reapers().update(fieldOn(less, { time, wide: 0.25, tall: 0.42 })).added); // prettier-ignore
  expect(seen(less)).not.toEqual(seen(a));
});

it('walks along the dikes only', () => {
  for (let nth = 0; nth < 12; nth++) {
    const farm = farmWith('reap', nth);
    const { border, cuts } = farm;
    const from: Spot = [cuts[0]![0], border / 2],
      to: Spot = [LAND.block, (border + LAND.deep) / 2];
    const way = [from, ...dikesOf(farm)(from, to), to];
    expect(way.length).toBeGreaterThan(3);
    for (let i = 1; i < way.length; i++) {
      const [a, b] = [way[i - 1]!, way[i]!];
      const along = Math.abs(a[1] - b[1]) < 0.01;
      expect(along || Math.abs(a[0] - b[0]) < 0.01).toBe(true);
      if (along) expect([0, border, LAND.deep].some((y) => Math.abs(y - a[1]) < 0.01)).toBe(true);
      else {
        const row = (a[1] + b[1]) / 2 < border ? 0 : 1;
        expect([0, ...cuts[row]!, LAND.block].some((x) => Math.abs(x - a[0]) < 0.01)).toBe(true);
      }
    }
  }
});

it.each(['reap', 'cut'] as const)('lays what they %s behind the row, where it is cut', (task) => {
  for (let nth = 0; nth < 4; nth++) {
    const farm = farmWith(task, nth);
    const plan = planOf(farm, task);
    const round = plan.round;
    const start = round - roundAt(farm, task, 0);
    for (const { at, plot, laid, taken } of plan.sheaves) {
      const { at: from, size } = farm.order[plot]!;
      expect(at[0] > from[0] && at[0] < from[0] + size[0]).toBe(true);
      expect(at[1] > from[1] && at[1] < from[1] + size[1]).toBe(true);
      const { done } = shiftOf(farm, task, start + laid);
      const front = laneAt(size, WORK[task].lane, cornerOf(task, farm.order[plot]!), done);
      // In the lane they are at, and behind them.
      if (Math.abs(from[1] + front.at[1] - at[1]) < WORK[task].lane / 2)
        expect((from[0] + front.at[0] - at[0]) * front.way).toBeGreaterThan(1.5);
      expect(taken).toBeGreaterThan(laid);
    }
  }
});

it.each(['reap', 'cut'] as const)('has all they %s fetched as they sit down, at a walk', (task) => {
  for (let nth = 0; nth < 8; nth++) {
    const farm = farmWith(task, nth);
    const { sheaves, carrier, lanes, round } = planOf(farm, task);
    const { seconds } = WORK[task];
    // Soon after the last of it is cut the ground is empty.
    const last = Math.max(...sheaves.map(({ taken }) => taken));
    expect(last - farm.order.length * seconds).toBeLessThan(0.2 * seconds);
    const from = lanes[0]![0]!.starts;
    let before: Spot | undefined;
    for (let t = from; t < from + round; t += 0.5) {
      const { at, back } = carrier.at(t);
      // Off what they reach for.
      const now: Spot = [at[0] + back[0] * 0.9, at[1] + back[1] * 0.9];
      if (before) expect(apart(now, before)).toBeLessThan(0.5 * 1.4);
      before = now;
    }
  }
});

it.each(TASKS)('has those who %s at the edge of the crop as it starts to move again', (task) => {
  for (let nth = 0; nth < 4; nth++) {
    const plan = planOf(farmWith(task, nth), task);
    const row = rowOf(plan, plan.gang);
    for (const plot of plan.lanes)
      for (const [i, { starts, ends, from, to, way }] of plot.entries()) {
        for (const track of row) {
          const [first, last] = [track.at(starts + 1), track.at(ends - 1)];
          expect(last.does).toBe('works');
          expect(Math.abs(last.at[0] - to)).toBeLessThan(0.4);
          // From another plot the last of them may still be on the way.
          if (!i) continue;
          expect(first.does).toBe('works');
          expect((from - first.at[0]) * way[0]).toBeLessThan(0.1);
          expect(Math.abs(first.at[0] - from)).toBeLessThan(0.4);
        }
      }
  }
});

it('never shows more than so many sheaves', () => {
  const farms = [0, 1, 2, 3].map((nth) => farmWith('reap', nth));
  for (const time of [0, 900, 2100, 3300]) {
    const { touches = [] } = new Reapers().update(
      fieldOn(farms[0]!, { time, farms, bounds: [-180, -90, 180, 90] }),
    );
    expect(touches.length).toBeLessThan(110);
  }
});

it('has a drawing for its sheaves from as far as they are seen', () => {
  for (const task of TASKS)
    for (const wide of [0.2, 0.4, 0.7, 1, 1.2]) {
      const time = startOf(task) + roundOf(task) / 2;
      const { touches = [] } = see(task, time, { wide, tall: 1.7 * wide });
      expect(touches.length, `${task} ${wide}`).toBeGreaterThan(0);
      for (const { draw } of touches) expect(inked(draw).length).toBeGreaterThan(0);
    }
});

it('straightens up and waves when clicked, one after the other, and then goes on where it left off', () => {
  const crew = new Reapers();
  const time = startOf('reap') + WORK.reap.walk + 60;
  const before = rowIn(see('reap', time, {}, crew));
  expect(before.every(works)).toBe(true);
  crew.poke([before[0]!.lng, before[0]!.lat]);
  see('reap', time + 0.05, {}, crew);
  const wave = (agents: readonly VisibleAgent[]) =>
    agents.filter(({ drawn }) => drawn![0]!.figure === REAPER.stands && drawn![0]!.step! >= 8);
  expect(wave(rowIn(see('reap', time + 0.1, {}, crew))).length).toBe(1);
  let last = rowIn(see('reap', time + 1.2, {}, crew));
  expect(wave(last).length).toBe(last.length);
  for (let t = 1.25; t < 16; t += 0.05) {
    const now = rowIn(see('reap', time + t, {}, crew));
    now.forEach((agent, i) =>
      expect(apart(placeIn(FARMS.reap, agent), placeIn(FARMS.reap, last[i]!))).toBeLessThan(0.15),
    );
    last = now;
  }
  expect(last).toEqual(rowIn(see('reap', time + 15.95)).map((agent, i) => ({ ...agent, drawn: last[i]!.drawn }))); // prettier-ignore
});

it('has straw fly off a stack that is clicked, for a moment', () => {
  const farm = FARMS.reap;
  const plan = planOf(farm, 'reap');
  const crew = new Reapers();
  const time = startOf('reap') + plan.loads.at(-1)!.t + 5;
  const quiet = see('reap', time, {}, crew);
  expect(quiet.fastest).toBeUndefined();
  const [x, y] = plan.stack;
  expect(crew.minds(ground.mapIn(farm, [x, y]))).toBe(true);
  expect(crew.minds(ground.mapIn(farm, [x + 8, y]))).toBe(false);
  crew.poke(ground.mapIn(farm, plan.stack));
  see('reap', time + 0.05, {}, crew);
  const { touches, fastest } = see('reap', time + 0.4, {}, crew);
  expect(fastest).toBeGreaterThan(1);
  const straw = touches!.filter(({ layer }) => layer === 'over');
  expect(straw.length).toBe(1);
  expect(inked(straw[0]!.draw).length).toBeGreaterThan(8);
  expect(see('reap', time + 3, {}, crew).fastest).toBeUndefined();
});

it('is heard now and then, once a stroke, and not for what was before one came', () => {
  const crew = new Reapers();
  const time = startOf('reap') + WORK.reap.walk + 40;
  expect(see('reap', time, {}, crew).cues).toEqual([]);
  const heard: number[] = [];
  for (let t = 0.05; t < 60; t += 0.05) {
    const { cues = [] } = see('reap', time + t, {}, crew);
    expect(cues.length).toBeLessThan(2);
    for (const { kind } of cues) {
      expect(kind).toBe('sickle');
      heard.push(t);
    }
  }
  expect(heard.length).toBeGreaterThan(4);
  expect(heard.length).toBeLessThan(40);
  for (let i = 1; i < heard.length; i++) expect(heard[i]! - heard[i - 1]!).toBeGreaterThan(0.85);
  // Corn is picked by hand.
  const corn = startOf('pick') + WORK.pick.walk + 40;
  const pickers = new Reapers();
  for (let t = 0; t < 30; t += 0.1) expect(see('pick', corn + t, {}, pickers).cues).toEqual([]);
});

it('carries more and more on the way, and nothing back to the field', () => {
  const plan = planOf(FARMS.reap, 'reap');
  const { t } = plan.loads[1]!;
  const loadAt = (at: number) => plan.carrier.at(at).load;
  expect(loadAt(t - 5)).toBeGreaterThan(3);
  expect(loadAt(t + 1)).toBe(0);
  const carrier = (time: number) =>
    see('reap', startOf('reap') + time).added!.find((agent) => carries(agent))!;
  expect(carrier(t - 5).drawSeed).toBe(drawSeedOf(FARMS.reap.seed, 20));
  expect(carrier(t - 5).drawn!.map(({ figure }) => figure)).toContain(REAPER.load);
  expect(carrier(t + 5).drawn!.length).toBe(1);
});

it('has a color for every character of its drawings', () => {
  for (const [name, { sizes }] of Object.entries(REAPER))
    for (const art of sizes.flat()) {
      expect(() => artStamp(art), name).not.toThrow();
      for (const [glyphs, roles] of art) expect(roles.length, `${name}: ${glyphs}`).toBe(glyphs.length); // prettier-ignore
    }
});

it('keeps everybody in the middle of their drawing, and a stack as round from every side', () => {
  for (const name of ['reaps', 'picks', 'cuts', 'gathers', 'stretches'] as const)
    for (const [size, arts] of REAPER[name].sizes.entries())
      for (const art of arts) {
        const [rows, cols] = [art.length, art[0]![0].length];
        expect([rows % 2, cols % 2], `${name} ${size}`).toEqual([1, 1]);
        // The hat, from right above.
        if (size < 4) expect(art[(rows - 1) / 2]![0][(cols - 1) / 2], `${name} ${size}`).toBe('O');
      }
  for (const [across, down] of [
    [8, 5],
    [5, 3],
    [3, 1.75],
    [1.5, 1],
  ] as const) {
    // prettier-ignore
    const art = stackArt('reap', across, down, false);
    const shape = art.map(([glyphs]) => glyphs.replace(/\S/g, '#'));
    expect([...shape].reverse()).toEqual(shape);
    expect(shape.map((line) => [...line].reverse().join(''))).toEqual(shape);
  }
});

it('finds somebody to reap on other days as well', () => {
  const farms = farmsOn(155);
  for (let nth = 0; nth < 6; nth++) {
    const farm = farmWith('reap', nth, farms);
    for (const time of [0, 1000, 2500]) {
      const { added } = new Reapers().update(fieldOn(farm, { time }));
      for (const { lng, lat } of added!) expect(Number.isFinite(lng + lat)).toBe(true);
    }
  }
});
