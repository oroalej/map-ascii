import { expect, it } from 'vitest';
import { artStamp, FACINGS } from '../../drawings/stamps';
import { BirdPose } from '../../life/birds';
import type { VisibleAgent } from '../../life/simulate';
import type { Farm } from '../farms';
import { DUCKS } from '../figures/ducks';
import { inFarm, LAND, type Spot } from '../land';
import type { FieldScene, Harvest } from '../scene';
import { farmsOn, farmWith, fieldOn, ground, placeIn } from '../testing';
import { Ducks, flowAt, placeOf, tourOf, wayOf } from './ducks';

const farms = farmsOn();
const herds = [0, 1, 2, 3, 4, 5].map((nth) => farmWith('herd', nth, farms));
const farm = herds[0]!;

const ducksIn = ({ added = [] }: Harvest) =>
  added.filter(({ drawn }) => drawn?.[0]!.figure.key.startsWith('fields:duck'));
const herderIn = ({ added = [] }: Harvest) => added.find(({ kind }) => kind === 'person')!;
type At = { id: number; x: number; y: number; heads: Spot };
const spotOf = (of: Farm, agent: VisibleAgent): At => {
  const [x, y] = placeIn(of, agent);
  const [u, v] = placeIn(of, { lng: agent.ahead![0], lat: agent.ahead![1] });
  return { id: agent.drawSeed!, x, y, heads: [u - x, v - y] };
};
const flockIn = (of: Farm, harvest: Harvest) => ducksIn(harvest).map((duck) => spotOf(of, duck));
const middleOf = (flock: readonly At[]): Spot => [
  flock.reduce((sum, { x }) => sum + x, 0) / flock.length,
  flock.reduce((sum, { y }) => sum + y, 0) / flock.length,
];
/** One look at a farm, `time` s in, by someone who just came. */
const look = (of: Farm, time: number, more: Partial<FieldScene> = {}) =>
  new Ducks().update(fieldOn(of, { time, ...more }));
/** Watches a farm: `cursor` and `click` in its own coordinates, as the visitor has them at a moment. */
function watch(
  of: Farm,
  [from, to]: Spot,
  each: (harvest: Harvest, time: number) => void,
  visitor: { cursor?: (time: number) => Spot | undefined; click?: { at: Spot; time: number } } = {},
  step = 0.05,
) {
  const crew = new Ducks();
  const map = (at: Spot) => ground.map(inFarm(of, at));
  let clicked = false;
  for (let time = from; time < to; time += step) {
    if (visitor.click && !clicked && time >= visitor.click.time) {
      crew.poke(map(visitor.click.at));
      clicked = true;
    }
    const cursor = visitor.cursor?.(time);
    each(
      crew.update(fieldOn(of, { time, clock: time, ...(cursor && { cursor: map(cursor) }) })),
      time,
    );
  }
}
const roundOf = (of: Farm) => wayOf(of).seconds;

it('goes through every plot of a farm and only ever into the next one', () => {
  for (const { order } of herds) {
    const tour = tourOf(order);
    expect(new Set(tour)).toEqual(new Set(order));
    tour.forEach((plot, i) => {
      const next = tour[(i + 1) % tour.length]!;
      expect(Math.abs(plot.row - next.row) + Math.abs(plot.col - next.col)).toBe(1);
    });
  }
  // With a plot missing in the middle they turn back at the ends.
  const holed = farm.plots.filter(({ row, col }) => !(row === 1 && col === 1));
  expect(new Set(tourOf(holed))).toEqual(new Set(holed));
  const way = wayOf({ seed: farm.seed, order: holed });
  const on = { x: 0, y: 0, tx: 0, ty: 0, wide: 0, far: 0 };
  for (let at = 0; at < way.whole; at += 5) {
    const { x, y } = placeOf(way, at, on);
    expect(x > 0 && x < LAND.block && y > 0 && y < LAND.deep).toBe(true);
  }
});

it('walks a flock of 35 to 60 with one herder, the same for everyone', () => {
  for (const herd of herds) {
    const [once, again] = [look(herd, 1000), look(herd, 1000)];
    expect(once.added).toEqual(again.added);
    const flock = ducksIn(once);
    expect(flock.length).toBeGreaterThanOrEqual(35);
    expect(flock.length).toBeLessThanOrEqual(60);
    expect(once.added!.filter(({ kind }) => kind === 'person')).toHaveLength(1);
    const ids = once.added!.map(({ drawSeed }) => drawSeed);
    expect(new Set(ids).size).toBe(ids.length);
    for (const { bird, inspectionId, fieldLabel } of flock) {
      expect(bird).toEqual({ species: 'duck', pose: BirdPose.perched, afoot: true });
      expect(inspectionId).toBeUndefined();
      expect(fieldLabel).toMatch(/\(simulated\)$/);
    }
    expect(herderIn(once)).toMatchObject({ stays: true, people: [{ kind: 'farmer' }] });
  }
  // Whoever has watched for a while sees what someone sees who just comes.
  let last: Harvest = {};
  watch(farm, [500, 520], (harvest) => (last = harvest));
  const fresh = look(farm, 519.95);
  const [a, b] = [flockIn(farm, last), flockIn(farm, fresh)];
  a.forEach(({ x, y }, i) => expect(Math.hypot(x - b[i]!.x, y - b[i]!.y)).toBeLessThan(0.05));
});

it('moves as one body: no jump in a whole round, nobody on anybody, and all on the farm', () => {
  const whole = roundOf(farm);
  let before = new Map<number, At>();
  let [fastest, closest, herder] = [0, Infinity, 0];
  let frame = 0;
  let last: At | undefined;
  const step = 0.2;
  const each = (harvest: Harvest) => {
    const flock = flockIn(farm, harvest);
    for (const at of flock) {
      const was = before.get(at.id)!;
      if (was) fastest = Math.max(fastest, Math.hypot(at.x - was.x, at.y - was.y));
    }
    before = new Map(flock.map((at) => [at.id, at]));
    const who = spotOf(farm, herderIn(harvest));
    if (last) herder = Math.max(herder, Math.hypot(who.x - last.x, who.y - last.y));
    last = who;
    if (frame++ % 10) return;
    for (const [i, a] of flock.entries())
      for (const b of flock.slice(0, i))
        closest = Math.min(closest, Math.hypot(a.x - b.x, a.y - b.y));
    for (const { x, y } of flock)
      expect(x > 0 && x < LAND.block && y > 0 && y < LAND.deep).toBe(true);
    const [x, y] = middleOf(flock);
    expect(Math.max(...flock.map((at) => Math.hypot(at.x - x, at.y - y)))).toBeLessThan(14);
    expect(harvest.cues).toEqual([]);
    expect(harvest.fastest).toBeUndefined();
  };
  watch(farm, [0, whole + 5], each, {}, step);
  // Nobody runs, not even for a frame.
  expect(fastest / step).toBeLessThan(1.4);
  expect(herder / step).toBeLessThan(1.4);
  expect(closest).toBeGreaterThan(0.45);
});

it('streams at a walk, draws together over a dike, and gathers where it feeds', () => {
  const way = wayOf(farm);
  const paces: number[] = [];
  const [over, open, feeding]: number[][] = [[], [], []];
  const on = { x: 0, y: 0, tx: 0, ty: 0, wide: 0, far: 0 };
  for (let time = 0; time < way.seconds; time += 1) {
    const [flock, feeds] = flowAt(way, time);
    const { x, y, wide, far } = placeOf(way, flock, on);
    const next = placeOf(way, flowAt(way, time + 1)[0], { ...on });
    const speed = Math.hypot(next.x - x, next.y - y);
    if (feeds === 1) feeding!.push(wide);
    else if (way.dikes.some((dike) => Math.abs(dike - far) < 1)) over!.push(wide);
    else if (wide < 5.5) {
      open!.push(wide);
      paces.push(speed);
    }
  }
  const mean = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0) / all.length;
  expect(mean(paces)).toBeGreaterThan(0.4);
  expect(mean(paces)).toBeLessThan(0.7);
  expect(mean(over!)).toBeLessThan(0.9 * mean(open!));
  expect(mean(feeding!)).toBeGreaterThan(1.5 * mean(open!));
  // It feeds for a good part of the time, and not for most of it.
  expect(feeding!.length / way.seconds).toBeGreaterThan(0.15);
  expect(feeding!.length / way.seconds).toBeLessThan(0.6);
});

it('heads the way it goes, with the herder behind who looks after them', () => {
  const way = wayOf(farm);
  let [walks, right] = [0, 0];
  for (let time = 0; time < way.seconds; time += 7) {
    const crew = new Ducks();
    const [now, soon] = [0, 0.4].map((by) =>
      crew.update(fieldOn(farm, { time: time + by, clock: time + by })),
    );
    const [flock, after] = [flockIn(farm, now!), flockIn(farm, soon!)];
    const [middle, next] = [middleOf(flock), middleOf(after)];
    const goes: Spot = [next[0] - middle[0], next[1] - middle[1]];
    const who = spotOf(farm, herderIn(now!));
    // The herder looks at them, and no closer than a few steps.
    const [dx, dy] = [middle[0] - who.x, middle[1] - who.y];
    expect(dx * who.heads[0] + dy * who.heads[1]).toBeGreaterThan(0);
    expect(Math.min(...flock.map(({ x, y }) => Math.hypot(x - who.x, y - who.y)))).toBeGreaterThan(
      0.9,
    );
    if (Math.hypot(...goes) < 0.12) continue;
    expect(goes[0] * dx + goes[1] * dy).toBeGreaterThan(0);
    flock.forEach(({ x, y, heads }, i) => {
      const [u, v] = [after[i]!.x - x, after[i]!.y - y];
      if (Math.hypot(u, v) < 0.1) return;
      walks++;
      right += +((u * heads[0] + v * heads[1]) / Math.hypot(u, v) > 0.7);
    });
  }
  expect(walks).toBeGreaterThan(200);
  expect(right / walks).toBeGreaterThan(0.95);
});

it('is three flocks at most, and none comes or goes while its farm is in view', () => {
  const herding = Array.from({ length: 6 }, (_, i) => farmWith('herd', i));
  const crew = new Ducks();
  const out = (...them: Farm[]) => {
    const scene = fieldOn(farm, { bounds: [-180, -80, 180, 80], farms: them });
    const herders = crew.update(scene).added!.filter(({ kind, drawn }) => kind === 'person' && !drawn); // prettier-ignore
    return them.filter((one) => herders.some((who) => { const [x, y] = placeIn(one, who); return x > -5 && x < 107 && y > -5 && y < 57; })); // prettier-ignore
  };
  const [a, b, c, d, e, f] = herding as [Farm, Farm, Farm, Farm, Farm, Farm];
  expect(out(a, b, c, d)).toEqual([a, b, c]);
  // Another is nearer to the middle now, or one of them is gone: it stays as it was.
  expect(out(d, e, c, b, a)).toEqual([c, b, a]);
  expect(out(d, e, b, a)).toEqual([b, a]);
  // One that comes into view has room.
  expect(out(d, e, f, b, a)).toEqual([f, b, a]);
  // And who was passed over has it once they have been out of it.
  expect(out(a)).toEqual([a]);
  expect(out(d, e, a)).toEqual([d, e, a]);
});

it('has a herder who waves at whoever clicks them, and at nobody who clicks farther off', () => {
  const crew = new Ducks();
  const at = (time: number) => crew.update(fieldOn(farm, { time, clock: time }));
  const pose = (now: Harvest) => herderIn(now).people![0]!.pose;
  const { lng, lat } = herderIn(at(0));
  crew.poke([lng, lat + 1e-4]);
  expect(pose(at(0.05))).toBeUndefined();
  crew.poke([lng, lat]);
  expect(pose(at(0.1))).toBe('hail');
  expect(pose(at(2))).toBe('hail');
  expect(pose(at(4))).toBeUndefined();
});

it('has a long pole over the last of them, that swings from side to side', () => {
  const tips: number[] = [];
  for (let time = 0; time < 8; time += 0.25) {
    const pole = look(farm, time).added!.at(-1)!;
    expect(pole.drawn!.length).toBeGreaterThan(5);
    expect(pole.fieldLabel).toBe(herderIn(look(farm, time)).fieldLabel);
    const [ahead, side] = pole.drawn!.at(-1)!.at!;
    expect(Math.hypot(ahead, side)).toBeGreaterThan(3.5);
    expect(Math.hypot(ahead, side)).toBeLessThan(6.5);
    expect(ahead).toBeGreaterThan(2);
    tips.push(side);
  }
  expect(Math.min(...tips)).toBeLessThan(-1);
  expect(Math.max(...tips)).toBeGreaterThan(1);
  // From far away there is nothing to see of it.
  const far = look(farm, 0, { wide: 2, tall: 3.3 });
  expect(far.added!.at(-1)).toEqual(ducksIn(far).at(-1));
});

it('parts round the cursor and closes behind it', () => {
  const start = 40;
  const middle = middleOf(flockIn(farm, look(farm, start + 3)));
  let closest = Infinity;
  let before = new Map<number, At>();
  let fastest = 0;
  let end: Harvest = {};
  watch(
    farm,
    [start, start + 12],
    (harvest, time) => {
      const flock = flockIn(farm, harvest);
      if (time > start + 2 && time < start + 5)
        for (const { x, y } of flock)
          closest = Math.min(closest, Math.hypot(x - middle[0], y - middle[1]));
      for (const at of flock) {
        const was = before.get(at.id);
        if (was) fastest = Math.max(fastest, Math.hypot(at.x - was.x, at.y - was.y) * 20);
      }
      before = new Map(flock.map((at) => [at.id, at]));
      expect(harvest.cues).toEqual([]);
      end = harvest;
    },
    { cursor: (time) => (time > start + 0.5 && time < start + 5 ? middle : undefined) },
  );
  expect(closest).toBeGreaterThan(1);
  expect(fastest).toBeLessThan(6);
  const [after, alone] = [end, look(farm, start + 11.95)].map((harvest) => flockIn(farm, harvest));
  after!.forEach(({ x, y }, i) =>
    expect(Math.hypot(x - alone![i]!.x, y - alone![i]!.y)).toBeLessThan(0.1),
  );
});

it('bursts apart where the visitor clicks, with one round of quacks, and streams back', () => {
  const start = 40;
  const at = middleOf(flockIn(farm, look(farm, start + 1)));
  const spread = (harvest: Harvest) => {
    const flock = flockIn(farm, harvest);
    const [x, y] = middleOf(flock);
    return flock.reduce((sum, one) => sum + Math.hypot(one.x - x, one.y - y), 0) / flock.length;
  };
  const cues: unknown[] = [];
  let [widest, fastest, flaps] = [0, 0, 0];
  let before = new Map<number, At>();
  let end: Harvest = {};
  watch(
    farm,
    [start, start + 20],
    (harvest) => {
      cues.push(...harvest.cues!);
      widest = Math.max(widest, spread(harvest));
      fastest = Math.max(fastest, harvest.fastest ?? 0);
      const wings = ducksIn(harvest).filter(({ drawn }) => /flaps/.test(drawn![0]!.figure.key));
      flaps = Math.max(flaps, wings.length);
      const flock = flockIn(farm, harvest);
      for (const one of flock) {
        const was = before.get(one.id);
        if (was) expect(Math.hypot(one.x - was.x, one.y - was.y) * 20).toBeLessThan(10);
      }
      before = new Map(flock.map((one) => [one.id, one]));
      end = harvest;
    },
    { click: { at, time: start + 1 } },
  );
  expect(cues).toHaveLength(1);
  expect(cues[0]).toMatchObject({ kind: 'quacks' });
  const alone = look(farm, start + 19.95);
  expect(widest).toBeGreaterThan(1.3 * spread(look(farm, start + 3)));
  expect(fastest).toBeGreaterThan(3);
  expect(flaps).toBeGreaterThan(20);
  const [after, rest] = [end, alone].map((harvest) => flockIn(farm, harvest));
  after!.forEach(({ x, y }, i) =>
    expect(Math.hypot(x - rest![i]!.x, y - rest![i]!.y)).toBeLessThan(0.1),
  );
  // Too far off for them to hear it.
  const heard: unknown[] = [];
  const far: Spot = [at[0] > 50 ? at[0] - 35 : at[0] + 35, at[1]];
  watch(farm, [start, start + 3], ({ cues, fastest }) => heard.push(...cues!, ...(fastest ? [fastest] : [])), { click: { at: far, time: start + 1 } }); // prettier-ignore
  expect(heard).toEqual([]);
});

it('has nobody out at night, in a storm, elsewhere or from too far away', () => {
  const none = (more: Partial<FieldScene>) => look(farm, 0, more).added;
  expect(none({ out: () => false })).toEqual([]);
  expect(none({ wide: 6, tall: 10 })).toEqual([]);
  expect(none({ bounds: [120, 10, 120.001, 10.001] })).toEqual([]);
  expect(none({ farms: [farmWith('plow', 0, farms)] })).toEqual([]);
  // The ducks are gone before their herder is.
  expect(none({ wide: 3, tall: 5 })!.map(({ kind }) => kind)).toEqual(['person']);
});

it('leaves out the same ones when there is less room, and keeps the shape of the flock', () => {
  const all = ducksIn(look(farm, 90)).map(({ drawSeed }) => drawSeed);
  const few = look(farm, 90, { crowd: 0.3 });
  const ids = ducksIn(few).map(({ drawSeed }) => drawSeed);
  expect(ids.length).toBeLessThan(0.8 * all.length);
  expect(ids).toEqual(all.slice(0, ids.length));
  const far = look(farm, 90, { wide: 1.8, tall: 3 });
  const marks = flockIn(farm, far);
  expect(marks.length).toBeLessThan(30);
  const reach = (flock: readonly At[], axis: 'x' | 'y') =>
    Math.max(...flock.map((at) => at[axis])) - Math.min(...flock.map((at) => at[axis]));
  const whole = flockIn(farm, look(farm, 90));
  for (const axis of ['x', 'y'] as const)
    expect(reach(marks, axis)).toBeGreaterThan(0.7 * reach(whole, axis));
});

it('is drawn from straight above: the same on both sides of its way, but for its tail', () => {
  for (const [name, { sizes }] of Object.entries(DUCKS))
    for (const arts of sizes.slice(0, 2)) {
      expect(arts.length % FACINGS).toBe(0);
      const steps = arts.length / FACINGS;
      arts.forEach((art, i) => {
        const { cols, rows } = artStamp(art);
        const first = artStamp(arts[Math.floor(i / steps) * steps]!);
        expect([cols, rows], `${name} ${i}`).toEqual([first.cols, first.rows]);
        if (i >= 2 * steps) return;
        // Facing right, then up: without the tail, from its left to its right side.
        const across = i < steps ? 1 : 0;
        const inked = art.flatMap(([glyphs], y) =>
          [...glyphs].flatMap((glyph, x) => {
            const tail = across ? x === 0 && ",'".includes(glyph) : y === art.length - 1 && ",'.".includes(glyph); // prettier-ignore
            return glyph === ' ' || tail ? [] : [[x, y] as const];
          }),
        );
        const sides = inked.map((at) => at[across]);
        const ends = Math.min(...sides) + Math.max(...sides);
        const other = inked.map(([x, y]) => (across ? [x, ends - y] : [ends - x, y]).join());
        expect(new Set(other), `${name} ${i}`).toEqual(new Set(inked.map((at) => at.join())));
      });
    }
});
