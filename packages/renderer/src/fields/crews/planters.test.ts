import { describe, expect, it } from 'vitest';
import { artStamp, FACINGS, Role } from '../../drawings/stamps';
import type { VisibleAgent } from '../../life/simulate';
import { cornerOf, laneTimes, plotLook, shiftOf, WORK, type Farm } from '../farms';
import { PLANTER } from '../figures/planters';
import { laneAt, lanesOf } from '../fronts';
import type { Spot } from '../land';
import type { FieldScene } from '../scene';
import { farmWith, fieldOn, ground, placeIn } from '../testing';
import { doingAt, planOf, Planters, ROW } from './planters';

const { seconds: TURN, walk: BREAK, lane: LANE } = WORK.plant;
const farms = [0, 1, 2, 3].map((nth) => farmWith('plant', nth));
const farm = farms[0]!;
/** The shared time at which a farm is `into` seconds into a round. */
function timeOf(of: Farm, into: number) {
  const { turn, since, rests = 0 } = shiftOf(of, 'plant', 0);
  const round = (of.order.length + 1) * TURN;
  return 5 * round + into - (turn * TURN + since + rests * TURN);
}
/** Whether somebody has already planted there. */
function planted(of: Farm, [x, y]: Spot, time: number): boolean {
  const index = of.order.findIndex(
    // The dikes are for walking on.
    ({ at, size }) =>
      x > at[0] + 0.3 && x < at[0] + size[0] - 0.3 && y > at[1] + 0.3 && y < at[1] + size[1] - 0.3,
  );
  const plot = of.order[index];
  if (!plot) return false;
  const { turn, done, rests } = shiftOf(of, 'plant', time);
  if (rests !== undefined || index !== turn) return rests === undefined && index < turn;
  const corner = cornerOf('plant', plot);
  const { wide } = lanesOf(plot.size, LANE);
  const front = laneAt(plot.size, LANE, corner, done);
  const deep = corner[1] ? plot.size[1] - (y - plot.at[1]) : y - plot.at[1];
  const lane = Math.floor(deep / wide);
  if (lane !== front.lane) return lane < front.lane;
  return (x - plot.at[0] - front.at[0]) * front.way < 0;
}
const at = (into: number, more: Partial<FieldScene> = {}, of = farm) =>
  fieldOn(of, { time: timeOf(of, into), ...more });
const rowOf = (scene: FieldScene, crew = new Planters()) => crew.update(scene).added ?? [];
const stepOf = ({ drawn }: VisibleAgent) => drawn![0]!.step;
const figureOf = ({ drawn }: VisibleAgent) => drawn![0]!.figure;
/** The middle of the first lane. */
const BUSY = BREAK + 90;

describe('a row of planters', () => {
  it('stands across the lane, right behind what is planted, and faces it', () => {
    for (const of of farms)
      for (let turn = 0; turn < of.order.length; turn++) {
        const plot = of.order[turn]!;
        const { wide } = lanesOf(plot.size, LANE);
        const { count, takes, turn: wait } = laneTimes('plant', plot.size);
        for (let lane = 0; lane < count; lane++)
          for (const share of [0.1, 0.35, 0.5, 0.85]) {
            const into = turn * TURN + BREAK + lane * (takes + wait) + share * takes;
            const scene = at(into, {}, of);
            const row = rowOf(scene);
            expect(row.length).toBeGreaterThanOrEqual(ROW.people[0]);
            expect(row.length).toBeLessThanOrEqual(ROW.people[1]);
            const { done } = shiftOf(of, 'plant', scene.time);
            const front = laneAt(plot.size, LANE, cornerOf('plant', plot), done);
            const places = row.map((agent) => placeIn(of, agent));
            row.forEach((agent, i) => {
              const [x, y] = places[i]!;
              const behind = (x - plot.at[0] - front.at[0]) * front.way;
              expect(behind).toBeGreaterThan(0.75);
              expect(behind).toBeLessThan(1.7);
              expect(Math.abs(y - plot.at[1] - front.at[1])).toBeLessThan(wide / 2);
              const [ax] = placeIn(of, { lng: agent.ahead![0], lat: agent.ahead![1] });
              expect((ax - x) * front.way).toBeCloseTo(-1, 1);
            });
            const sides = places.map(([, y]) => y).sort((a, b) => a - b);
            for (let i = 1; i < sides.length; i++)
              expect(sides[i]! - sides[i - 1]!).toBeGreaterThan(1);
          }
      }
  });

  it('never treads on what is planted, nor on each other, all round the farm', () => {
    for (const of of farms) {
      const round = (of.order.length + 1) * TURN;
      const plan = planOf(of);
      for (let into = 0; into < round; into += 0.7) {
        const time = timeOf(of, into);
        const spots = plan.people.map((_, i) => doingAt(plan, of.seed, i, into).at);
        const trodden = spots.filter((spot) => planted(of, spot, time));
        expect(trodden, `${into}`).toEqual([]);
        for (let i = 0; i < spots.length; i++)
          for (let j = 0; j < i; j++)
            if (Math.hypot(spots[i]![0] - spots[j]![0], spots[i]![1] - spots[j]![1]) < 0.55)
              throw new Error(`${i} and ${j} meet ${into} s in`);
      }
    }
  });

  it('moves on without a jump, from lane to lane, plot to plot and round to round', () => {
    for (const of of farms.slice(0, 2)) {
      const plan = planOf(of);
      const again = plan.flips ? planOf(of, true) : plan;
      const [first, last] = [0, plan.people.length - 1];
      for (const i of [first, last]) {
        const moments = plan.people[i]!.legs.flatMap(({ from, to }): [number, number][] => [
          [from - 1, from + 2],
          [to - 3, to + 6],
        ]);
        for (const [from, to] of moments) {
          let before: Spot | undefined;
          for (let into = Math.max(0, from); into < Math.min(plan.round, to); into += 0.05) {
            const { at: spot } = doingAt(plan, of.seed, i, into);
            if (before)
              expect(Math.hypot(spot[0] - before[0], spot[1] - before[1])).toBeLessThan(0.1);
            before = spot;
          }
        }
        const [ends, starts] = [
          doingAt(plan, of.seed, i, plan.round - 1e-3),
          doingAt(again, of.seed, i, 0),
        ];
        expect(starts.at[0]).toBeCloseTo(ends.at[0]);
        expect(starts.at[1]).toBeCloseTo(ends.at[1]);
      }
    }
  });

  it('sees each lane through to its end, and then walks over in time for the next', () => {
    for (const of of farms) {
      const { people, posts } = planOf(of);
      for (const { legs } of people)
        legs.forEach((leg, k) => {
          const [from, to] = [posts[k]!, posts[k + 1]!];
          expect(leg.from).toBeGreaterThan(from.to);
          if (from.rests || to.rests || from.plot !== to.plot) return;
          // They do not run, and the front is hardly under way when the last of them bends down.
          expect(leg.ends.at(-1)! / (leg.to - leg.from - 1.3)).toBeLessThan(1.33);
          expect(leg.to).toBeLessThan(to.from + 3);
        });
    }
    const { people, posts } = planOf(farm);
    const { to: end } = posts[1]!;
    people.forEach((_, i) => {
      const { at: spot, act } = doingAt(planOf(farm), farm.seed, i, end - 0.05);
      expect(act).toBe('plants');
      // With their feet on the dike.
      expect(spot[0]).toBeCloseTo(posts[1]!.start + posts[1]!.way * posts[1]!.length, 1);
    });
  });

  it('steps back one after another, some every 2.5 s, and never the other way', () => {
    const plan = planOf(farm);
    const xs = (into: number) => plan.people.map((_, i) => doingAt(plan, farm.seed, i, into).at[0]);
    const { way } = plan.posts[1]!;
    const moved = new Set<number>();
    let still = 0;
    for (let t = 0; t < ROW.step; t += 0.1) {
      const [a, b] = [xs(BUSY + t), xs(BUSY + t + 0.1)];
      const steps = a.map((x, i) => (b[i]! - x) * way);
      expect(Math.min(...steps)).toBeGreaterThan(-0.02);
      steps.forEach((step, i) => step > 0.03 && moved.add(i));
      still += steps.filter((step) => step < 0.01).length;
    }
    expect(moved.size).toBe(plan.people.length);
    expect(still / (25 * plan.people.length)).toBeGreaterThan(0.6);
  });

  it('walks between the plots on the dikes, and sits on one while the farm starts over', () => {
    const { order } = farm;
    const plan = planOf(farm);
    const leg = plan.people[0]!.legs.find(({ from }) => from > TURN - 10)!;
    const walking = rowOf(at((leg.from + leg.to) / 2));
    expect(walking.some((agent) => figureOf(agent) === PLANTER.walks)).toBe(true);
    for (const agent of walking) {
      const [x, y] = placeIn(farm, agent);
      const off = order.flatMap(({ at: [u, v], size: [w, h] }) => [
        ...(y > v - 1 && y < v + h + 1 ? [Math.abs(x - u), Math.abs(x - u - w)] : []),
        ...(x > u - 1 && x < u + w + 1 ? [Math.abs(y - v), Math.abs(y - v - h)] : []),
      ]);
      expect(Math.min(...off)).toBeLessThan(0.3);
    }
    const resting = rowOf(at((order.length + 0.5) * TURN));
    expect(resting.every((agent) => figureOf(agent) === PLANTER.sits)).toBe(true);
    expect(resting[0]!.fieldLabel).toContain('resting');
    const xs = resting.map((agent) => placeIn(farm, agent)[0]);
    // With room between them.
    const ys = resting.map((agent) => placeIn(farm, agent)[1]).sort((p, q) => p - q);
    for (let i = 1; i < ys.length; i++) expect(ys[i]! - ys[i - 1]!).toBeGreaterThan(1.5);
    const first = order[0]!;
    const edges = [first.at[0], first.at[0] + first.size[0]];
    for (const x of xs) expect(Math.min(...edges.map((edge) => Math.abs(edge - x)))).toBeLessThan(0.1); // prettier-ignore
  });

  it('takes in the colors around them now and then while the sun is low, but not bent over or in rain', () => {
    const moods = (more: Partial<FieldScene>) => {
      const seen = new Map<string, number>();
      const crew = new Planters();
      for (let into = 0; into < 5 * TURN; into += 1)
        for (const agent of rowOf(at(into, { clock: into, ...more }), crew))
          if (agent.emoji) {
            expect(agent.emoji.mood).toBe('love');
            expect(figureOf(agent)).not.toBe(PLANTER.plants);
            seen.set(agent.emoji.id, (seen.get(agent.emoji.id) ?? 0) + 1);
          }
      return seen;
    };
    const low = moods({ sunAltitude: 2, rain: 0 });
    expect(low.size).toBeGreaterThan(3);
    expect(Math.max(...low.values())).toBeLessThanOrEqual(4);
    for (const more of [
      { sunAltitude: 30, rain: 0 },
      { sunAltitude: 2, rain: 0.5 },
    ])
      expect(moods(more).size).toBe(0);
  });

  it('keeps to the farmland where a road cuts a corner off it, and waits at its edge', () => {
    const { at: from, size } = farm.order[0]!;
    // Aslant over the far end of the first plot.
    const on = ([x, y]: Spot) => x < from[0] + size[0] - 9 + 0.5 * (y - from[1]);
    const plan = planOf(farm, false, on);
    const acts = new Set<string>();
    for (let into = BREAK; into < TURN; into += 1)
      plan.people.forEach((person, i) => {
        if (person.legs.some((leg) => into >= leg.from && into < leg.to)) return;
        const { at: spot, act } = doingAt(plan, farm.seed, i, into);
        acts.add(act);
        if (spot[0] < from[0] + size[0] - 0.1) expect(on([spot[0] - 0.6, spot[1]])).toBe(true);
        else expect(on([spot[0] - 1, spot[1]])).toBe(true);
      });
    expect([...acts].sort()).toEqual(['plants', 'stands', 'stretches']);
    for (const { at: spot } of plan.sheaves) expect(on(spot)).toBe(true);
    for (const { legs } of plan.people.slice(0, 1))
      for (const { from, to } of legs.slice(0, 4)) {
        let before = doingAt(plan, farm.seed, 0, Math.max(0, from - 1)).at;
        for (let into = Math.max(0, from - 1); into < to + 5; into += 0.05) {
          const { at: spot } = doingAt(plan, farm.seed, 0, into);
          expect(Math.hypot(spot[0] - before[0], spot[1] - before[1])).toBeLessThan(0.1);
          before = spot;
        }
      }
  });

  it('wears shirts of different colors, side by side', () => {
    const shirts = rowOf(at(BUSY)).map(({ drawn }) => drawn![0]!.colors[0]);
    expect(new Set(shirts).size).toBeGreaterThanOrEqual(6);
    for (let i = 1; i < shirts.length; i++) expect(shirts[i]).not.toBe(shirts[i - 1]);
  });

  it('is nobody at night, in a storm or from far away, and fewer in a small crowd', () => {
    expect(rowOf(at(BUSY, { out: () => false }))).toEqual([]);
    expect(rowOf(at(BUSY, { wide: 5.1, tall: 8.4 }))).toEqual([]);
    const all = rowOf(at(BUSY));
    const few = rowOf(at(BUSY, { crowd: 0.4 }));
    expect(few.length).toBeLessThan(all.length);
    expect(few.length).toBeGreaterThanOrEqual(ROW.least);
    const ids = all.map(({ drawSeed }) => drawSeed);
    for (const { drawSeed } of few) expect(ids).toContain(drawSeed);
    // From afar there is less room for them.
    const counts = [0.3, 1.2, 2.5, 4.5].map((wide) => rowOf(at(BUSY, { wide, tall: wide * 1.65 })).length); // prettier-ignore
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    // Still a row at zoom 18, and somebody as long as there are people at all.
    expect(rowOf(at(BUSY, { wide: 1.8, tall: 3.2 })).length).toBeGreaterThan(1);
    expect(counts.at(-1)).toBeGreaterThan(0);
    expect(counts.at(-1)).toBeLessThan(4);
  });

  it('is the same for everyone at the same time', () => {
    const crew = new Planters();
    for (let t = 0; t < 20; t++) crew.update(at(BUSY + t, { clock: t }));
    expect(crew.update(at(BUSY + 20, { clock: 20 })).added).toEqual(rowOf(at(BUSY + 20)));
  });

  it('looks up at the cursor, and only whoever is right by it', () => {
    // Whoever stretches their back shows more of their face instead.
    const one = rowOf(at(BUSY)).find((agent) => figureOf(agent) === PLANTER.plants);
    const crew = new Planters();
    const near = (cursor?: readonly [number, number], clock = 0) =>
      rowOf(at(BUSY, { clock, ...(cursor && { cursor }) }), crew);
    const up = near([one!.lng, one!.lat]).filter((agent) => stepOf(agent) === 3);
    expect(up.map(({ drawSeed }) => drawSeed)).toEqual([one!.drawSeed]);
    expect(near(undefined, 5).some((agent) => stepOf(agent) === 3)).toBe(false);
  });

  it('waves back at a click, with the ones beside, and goes on', () => {
    const crew = new Planters();
    const row = rowOf(at(BUSY, { clock: 1 }), crew);
    const { lng, lat, drawSeed } = row[2]!;
    crew.poke([lng, lat]);
    crew.update(at(BUSY, { clock: 1 }));
    const waving = (clock: number) =>
      rowOf(at(BUSY, { clock }), crew).filter((agent) => figureOf(agent) === PLANTER.stands);
    expect(waving(1.1)).toEqual([]);
    expect(waving(1.35).map((agent) => agent.drawSeed)).toEqual([drawSeed]);
    expect(waving(2.6)).toHaveLength(3);
    expect(waving(8)).toEqual([]);
    // A click far off is none of theirs.
    crew.poke(ground.mapIn(farm, [-15, -15]));
    crew.update(at(BUSY, { clock: 9 }));
    expect(waving(9.6)).toEqual([]);
  });

  it('is heard now and then, once for each seedling', () => {
    const crew = new Planters();
    const heard: number[] = [];
    expect(crew.update(at(BUSY, { clock: 0 })).cues).toEqual([]);
    for (let clock = 0.05; clock < 40; clock += 0.05)
      for (const { kind } of crew.update(at(BUSY + clock, { clock })).cues!) {
        expect(kind).toBe('seedling');
        heard.push(clock);
      }
    expect(heard.length).toBeGreaterThan(8);
    expect(heard.length).toBeLessThan(36);
    for (let i = 1; i < heard.length; i++) expect(heard[i]! - heard[i - 1]!).toBeGreaterThan(1);
    // Nothing of what went on while nobody watched.
    expect(crew.update(at(BUSY + 400, { clock: 400 })).cues).toEqual([]);
  });

  it('has bundles of seedlings waiting only where nothing is planted yet', () => {
    const count = (into: number, more: Partial<FieldScene> = {}) => {
      const scene = at(into, more);
      const { touches } = new Planters().update(scene);
      for (const touch of touches!) {
        const spot = placeIn(farm, { lng: touch.at[0], lat: touch.at[1] });
        expect(planted(farm, spot, scene.time), `${into}`).toBe(false);
        const plot = farm.order.find(
          ({ at: [x, y], size: [w, h] }) =>
            spot[0] > x && spot[0] < x + w && spot[1] > y && spot[1] < y + h,
        )!;
        // Set down once there is water, not on what is still green from the round before.
        const look = plotLook(farm, plot, farm.order.indexOf(plot), scene.time);
        expect([look.before, look.after]).toContain(WORK.plant.before);
      }
      return touches!.length;
    };
    for (let into = 0; into < farm.order.length * TURN; into += 61) count(into);
    expect(count(BREAK + 5)).toBeGreaterThan(4);
    // They come one by one, also where one round ends and the next begins.
    const round = (farm.order.length + 1) * TURN;
    for (let into = round - 60; into < round + 60; into += 5) {
      const more = count((into + 5) % round) - count(into % round);
      expect(more, `${into}`).toBeGreaterThanOrEqual(0);
      expect(more, `${into}`).toBeLessThan(5);
    }
    expect(count(BREAK + 5, { wide: 1.5, tall: 2.5 })).toBe(0);
  });
});

describe('their drawings', () => {
  it('are whole, and turn whichever way they face', () => {
    for (const [name, { sizes }] of Object.entries(PLANTER))
      for (const arts of sizes) {
        if (arts.length >= FACINGS) expect(arts.length % FACINGS, name).toBe(0);
        for (const art of arts) {
          const cols = art[0]![0].length;
          for (const [glyphs, roles] of art) {
            expect([glyphs.length, roles.length], name).toEqual([cols, cols]);
            expect([...roles].map((r) => r === ' ')).toEqual([...glyphs].map((g) => g === ' '));
          }
          for (const turn of [0, 1, 2, 3]) expect(() => artStamp(art, turn)).not.toThrow();
        }
      }
  });

  it('show who is bent over from above: the back, then the hat, then the hand by the water', () => {
    const ways = [
      [1, 0],
      [0, -1],
      [1, -1],
    ] as const;
    for (const arts of PLANTER.plants.sizes.slice(0, 2)) {
      const steps = arts.length / FACINGS;
      ways.forEach(([dx, dy], facing) => {
        const { cols, cells } = artStamp(arts[facing * steps + 1]!);
        /** How far ahead the middle of what is one of these is. */
        const ahead = (...roles: number[]) => {
          const all = Array.from({ length: cells.length / 2 }, (_, i) => i).filter((i) =>
            roles.includes(cells[i * 2 + 1]!),
          );
          expect(all.length).toBeGreaterThan(0);
          return all.reduce((sum, i) => sum + (i % cols) * dx + Math.floor(i / cols) * dy, 0) / all.length; // prettier-ignore
        };
        const [back, hat, hand] = [ahead(Role.paint, Role.shade), ahead(Role.crown), ahead(Role.skin)]; // prettier-ignore
        expect(hat).toBeGreaterThan(back);
        expect(hand).toBeGreaterThan(hat);
      });
    }
  });
});
