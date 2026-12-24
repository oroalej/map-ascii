import { expect, it } from 'vitest';
import { artStamp, FACINGS } from '../../drawings/stamps';
import { BirdPose } from '../../life/birds';
import type { VisibleAgent } from '../../life/simulate';
import { cornerOf, isToil, middleOf, shiftOf, WORK, type Farm, type Job } from '../farms';
import { FIGURES } from '../figures/mayas';
import { laneAt, lanesOf } from '../fronts';
import type { Spot } from '../land';
import { inFarm } from '../land';
import type { FieldScene } from '../scene';
import { farmsOn, farmWith, fieldOn, ground, placeIn } from '../testing';
import { Mayas, scarecrowOf } from './mayas';

const START = 1.79e9;
const farms = farmsOn();
const guarded = farmWith('guard', 0, farms);
type Seen = { id: number; at: Spot; way: Spot; up: boolean; flees: boolean };
const isBird = ({ kind }: VisibleAgent) => kind === 'bird';
const birdsIn = (farm: Farm, agents: readonly VisibleAgent[] = []): Seen[] =>
  agents.filter(isBird).map((agent) => {
    const at = placeIn(farm, agent);
    const ahead = placeIn(farm, { lng: agent.ahead![0], lat: agent.ahead![1] });
    const { pose, flees } = agent.bird!;
    const way: Spot = [ahead[0] - at[0], ahead[1] - at[1]];
    return { id: agent.drawSeed!, at, way, up: pose !== BirdPose.perched, flees: !!flees };
  });
const far = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const middle = (birds: readonly Seen[]): Spot =>
  [0, 1].map((i) => birds.reduce((sum, { at }) => sum + at[i]!, 0) / birds.length) as [
    number,
    number,
  ];

/**
 * Plays a farm for so many seconds, 20 frames each, with the cursor at a place of the farm; or only
 * every so many of the frames while nobody is in the air.
 */
function play(
  mayas: Mayas,
  farm: Farm,
  from: number,
  seconds: number,
  cursor?: (time: number, birds: readonly Seen[]) => Spot | undefined,
  more: Partial<FieldScene> = {},
  still = 1,
) {
  let birds: Seen[] = [];
  const frames: { time: number; birds: Seen[]; fastest: number }[] = [];
  for (let i = 0; i < Math.round(seconds * 20); i += frames.at(-1)!.fastest ? 1 : still) {
    const time = from + i / 20;
    const at = cursor?.(time, birds);
    const scene = fieldOn(farm, {
      time,
      ...(at && { cursor: ground.map(inFarm(farm, at)) }),
      ...more,
    });
    const out = mayas.update(scene);
    birds = birdsIn(farm, out.added);
    frames.push({ time, birds, fastest: out.fastest ?? 0 });
  }
  return frames;
}
/** A moment at which all of a farm's flock sits, and stays for a while yet. */
function quiet(farm: Farm, lasts = 12): number {
  for (let from = START; ; from += 7) {
    const frames = play(new Mayas(), farm, from, lasts, undefined, {}, 10);
    if (frames.every(({ birds, fastest }) => birds.length && !fastest)) return from;
  }
}

it('stands a scarecrow in the middle of the largest plot, day and night, where nobody has reaped yet', () => {
  const { at, plot } = scarecrowOf(guarded);
  expect(plot.size[0] * plot.size[1]).toBe(
    Math.max(...guarded.order.map(({ size }) => size[0] * size[1])),
  );
  for (const more of [{}, { out: () => false }, { time: 5e4 }]) {
    const all = new Mayas().update(fieldOn(guarded, { time: START, ...more })).added!;
    const [scarecrow, ...others] = all.filter((agent) => !isBird(agent));
    expect(others).toEqual([]);
    expect(far(placeIn(guarded, scarecrow!), at)).toBeLessThan(0.05);
    expect(scarecrow).toMatchObject({ parked: true, prop: 'ball', stays: true });
    expect(scarecrow!.inspectionId).toBeUndefined();
  }
  const reaped = farmWith('reap', 0, farms);
  const there = new Mayas().update(fieldOn(reaped, { time: START })).added ?? [];
  expect(there.every(isBird)).toBe(true);
});

it('flutters its rags in a gust, and wobbles when it is clicked', () => {
  const mayas = new Mayas();
  const drawn = (time: number, blows: number) =>
    mayas
      .update(fieldOn(guarded, { time: START + time, gust: () => blows }))
      .added!.find((agent) => !isBird(agent))!.drawn!;
  const steps = (from: number, blows: number, part: number) =>
    new Set(Array.from({ length: 40 }, (_, i) => drawn(from + i / 20, blows)[part]!.step));
  expect(steps(0, 0, 1)).toEqual(new Set([0]));
  expect(steps(2, 0.3, 1).size).toBe(2);
  expect(steps(4, 0.7, 1)).not.toContain(0);
  expect(steps(6, 0.7, 0)).toEqual(new Set([0]));
  mayas.poke(ground.map(inFarm(guarded, scarecrowOf(guarded).at)));
  expect(steps(8, 0, 0).size).toBe(3);
  expect(steps(10.1, 0, 0)).toEqual(new Set([0]));
});

it('has a flock of 25 to 40 on the ripe rice, and nobody at night or from afar', () => {
  for (let nth = 0; nth < 4; nth++) {
    const farm = farmWith('guard', nth, farms);
    const { birds } = play(new Mayas(), farm, quiet(farm), 0.05)[0]!;
    expect(birds.length).toBeGreaterThanOrEqual(25);
    expect(birds.length).toBeLessThanOrEqual(40);
    // They sit in one of its plots, but for the one on the scarecrow.
    const plots = farm.order.filter(
      ({ at, size }) =>
      birds.every((bird) => [0, 1].every((i) => bird.at[i]! > at[i]! && bird.at[i]! < at[i]! + size[i]!)), // prettier-ignore
    );
    expect(plots).toHaveLength(1);
  }
  const scene = fieldOn(guarded, { time: START });
  expect(birdsIn(guarded, new Mayas().update({ ...scene, out: () => false }).added)).toEqual([]);
  expect(birdsIn(guarded, new Mayas().update({ ...scene, rain: 0.9 }).added)).toEqual([]);
  expect(new Mayas().update({ ...scene, wide: 2.6, tall: 4 }).added ?? []).toEqual([]);
  const few = new Mayas().update({ ...scene, wide: 1.8, tall: 3, crowd: 0.5 }).added!;
  expect(few.filter(isBird).length).toBeLessThan(15);
});

it('is the same for whoever comes later', () => {
  const at = quiet(guarded);
  const [first, second] = [new Mayas(), new Mayas()];
  play(first, guarded, at - 100, 100);
  const [a, b] = [first, second].map(
    (mayas) => play(mayas, guarded, at + 5, 0.05).at(-1)!.birds,
  ) as [Seen[], Seen[]];
  expect(a.length).toBe(b.length);
  a.forEach((bird, i) => {
    expect(bird.id).toBe(b[i]!.id);
    expect(far(bird.at, b[i]!.at)).toBeLessThan(0.1);
  });
});

it('gets up by itself every 40 to 90 s, and settles on another plot without anybody jumping', () => {
  const frames = play(new Mayas(), guarded, START, 300, undefined, {}, 2);
  const starts: number[] = [];
  const plots: number[] = [];
  let up = false;
  // The furthest anybody gets in a frame, or on the ground in two: to expect it of each would take
  // longer than the birds do.
  const furthest = { up: 0, still: 0 };
  frames.forEach(({ time, birds, fastest }, i) => {
    const last = frames[i - 1];
    for (const [n, { id, at }] of birds.entries()) {
      const before = last?.birds[n];
      if (!before) continue;
      const by = id === before.id ? far(at, before.at) : Infinity;
      const how = last.fastest ? 'up' : 'still';
      furthest[how] = Math.max(furthest[how], by);
    }
    if (fastest && !up) starts.push(time);
    if (!fastest && up) {
      const [x, y] = middle(birds);
      plots.push(
        guarded.order.findIndex(
          ({ at, size }) => x > at[0] && x < at[0] + size[0] && y > at[1] && y < at[1] + size[1],
        ),
      );
    }
    up = !!fastest;
  });
  expect(furthest.up).toBeLessThan(0.7);
  expect(furthest.still).toBeLessThan(0.9);
  expect(starts.length).toBeGreaterThanOrEqual(3);
  starts.slice(2).forEach((at, i) => {
    expect(at - starts[i + 1]!).toBeGreaterThan(38);
    expect(at - starts[i + 1]!).toBeLessThan(95);
  });
  expect(plots).not.toContain(-1);
  plots.slice(1).forEach((plot, i) => expect(plot).not.toBe(plots[i]));
  // Nobody scared them.
  expect(frames.some(({ birds }) => birds.some(({ flees }) => flees))).toBe(false);
});

it('runs from the cursor like a wave, wheels as one body, and comes down far from it', () => {
  const at = quiet(guarded, 24);
  const mayas = new Mayas();
  const before = play(mayas, guarded, at, 1).at(-1)!.birds;
  const left = Math.min(...before.map(({ at: [x] }) => x));
  const cursor: Spot = [left - 1, middle(before)[1]];
  const frames = play(mayas, guarded, at + 1, 40, () => cursor);
  const off = new Map<number, number>();
  for (const { time, birds } of frames)
    for (const { id, up, flees } of birds)
      if (up && flees && !off.has(id)) off.set(id, time - at - 1);
  expect(off.size).toBe(before.length);
  // Whoever is closer is up sooner: as far as a wave goes at 9 m/s, and a little.
  const least = Math.min(...before.map((bird) => far(bird.at, cursor)));
  for (const bird of before) {
    const wave = (far(bird.at, cursor) - least) / 9;
    expect(off.get(bird.id)! - wave).toBeGreaterThan(-0.2);
    expect(off.get(bird.id)! - wave).toBeLessThan(0.45);
  }
  // On the wing they all go the same way, close together, and turn through most of a circle.
  const wheel = frames.slice(4 * 20, 8 * 20);
  const ways = wheel.map(({ birds }) => {
    expect(birds.every(({ up }) => up)).toBe(true);
    const mean = [0, 1].map((i) => birds.reduce((sum, { way }) => sum + way[i]!, 0) / birds.length);
    expect(Math.hypot(...mean)).toBeGreaterThan(0.75);
    const here = middle(birds);
    for (const bird of birds) expect(far(bird.at, here)).toBeLessThan(12);
    return Math.atan2(mean[1]!, mean[0]!);
  });
  const turned = ways.slice(1).reduce((sum, way, i) => {
    const by = way - ways[i]!;
    return sum + Math.atan2(Math.sin(by), Math.cos(by));
  }, 0);
  expect(Math.abs(turned)).toBeGreaterThan(1.5);
  const last = frames.slice(10 * 20).find(({ fastest }) => !fastest)!;
  expect(last.time - at).toBeLessThan(30);
  for (const bird of last.birds) expect(far(bird.at, cursor)).toBeGreaterThan(25);
  frames
    .slice(1)
    .forEach(({ birds }, i) =>
      birds.forEach((bird, n) => expect(far(bird.at, frames[i]!.birds[n]!.at)).toBeLessThan(0.75)),
    );
});

it('stays up for as long as it is chased', () => {
  const at = quiet(guarded);
  const frames = play(new Mayas(), guarded, at, 30, (time, birds) =>
    birds.length && time > at + 0.5 ? middle(birds) : undefined,
  );
  for (const { birds } of frames.slice(5 * 20))
    expect(birds.filter(({ up }) => up).length).toBe(birds.length);
});

it('takes a quick wave of the hand for what it is, and a click from further off', () => {
  const at = quiet(guarded);
  const { birds } = play(new Mayas(), guarded, at, 0.05)[0]!;
  const [x, y] = middle(birds);
  const right = Math.max(...birds.map((bird) => bird.at[0]));
  const scares = (mayas: Mayas, time: number) =>
    play(mayas, guarded, time, 3).some((frame) => frame.birds.some(({ flees }) => flees));
  const waved = new Mayas();
  play(waved, guarded, at, 0.5, () => [x - 40, y - 3]);
  play(waved, guarded, at + 0.5, 0.05, () => [x + 40, y + 3]);
  expect(scares(waved, at + 0.55)).toBe(true);
  // Next to them, a cursor that far off is nothing, but a click is.
  const clicked = new Mayas();
  play(clicked, guarded, at, 0.5, () => [right + 9, y]);
  expect(scares(clicked, at + 0.5)).toBe(false);
  clicked.poke(ground.map(inFarm(guarded, [right + 9, y])));
  expect(scares(clicked, at + 3.5)).toBe(true);
});

/** A view with a farm in the middle, so many m wide and deep. */
function viewOf(farm: Farm, wide: number, deep: number): FieldScene['bounds'] {
  const [x, y] = ground.meters(ground.map(middleOf(farm)));
  const [west, north] = ground.lngLat([x - wide / 2, y - deep / 2]);
  const [east, south] = ground.lngLat([x + wide / 2, y + deep / 2]);
  return [west, south, east, north];
}
/** How deep in the view anybody was, m, as they first or last were seen in it: below 0 outside. */
function deepest(farm: Farm, frames: ReturnType<typeof play>, bounds: FieldScene['bounds']) {
  const [west, south, east, north] = bounds;
  const [x0, y0] = ground.meters([west, north]);
  const [x1, y1] = ground.meters([east, south]);
  let deep = -Infinity;
  const missing = (some: readonly Seen[], others: readonly Seen[]) => {
    const ids = new Set(others.map(({ id }) => id));
    for (const { id, at } of some) {
      if (ids.has(id)) continue;
      const [x, y] = ground.meters(ground.map(inFarm(farm, at)));
      deep = Math.max(deep, Math.min(x - x0, x1 - x, y - y0, y1 - y));
    }
  };
  frames.slice(1).forEach(({ birds }, i) => {
    missing(birds, frames[i]!.birds);
    missing(frames[i]!.birds, birds);
  });
  return deep;
}
const [close, large] = [
  { bounds: viewOf(guarded, 130, 130), wide: 0.5, tall: 0.8 },
  { bounds: viewOf(guarded, 700, 350), wide: 1, tall: 1.6 },
];

it.each([
  ['a close view', close, 30],
  ['a large one', large, 75],
])('leaves %s on the wing when it pours, and comes back over its edge', (_, view, lasts) => {
  const at = quiet(guarded);
  const mayas = new Mayas();
  const frames = play(mayas, guarded, at, 1, undefined, view);
  const all = frames.at(-1)!.birds.length;
  frames.push(...play(mayas, guarded, at + 1, lasts, undefined, { ...view, rain: 0.9 }));
  // At the first drops they are all still there.
  expect(frames[20]!.birds).toHaveLength(all);
  expect(frames.at(-1)!.birds).toEqual([]);
  // They set out for it again when the clock has them get up, and then have all that way to come.
  frames.push(...play(mayas, guarded, at + 1 + lasts, 78 + lasts, undefined, view, 2));
  expect(frames.at(-1)!.birds).toHaveLength(all);
  expect(deepest(guarded, frames, view.bounds)).toBeLessThan(0);
});

it('leaves nobody behind who has only just come down', () => {
  const mayas = new Mayas();
  const from = quiet(guarded);
  let time = from;
  // Some of them are down again, and some are not.
  for (let was = 0; ; time += 0.05) {
    const { birds } = play(mayas, guarded, time, 0.05, undefined, close)[0]!;
    const up = birds.filter((bird) => bird.up).length;
    if (up < was && up < birds.length / 2) break;
    was = up;
  }
  const frames = play(mayas, guarded, time + 0.05, 30, undefined, { ...close, out: () => false });
  expect(frames.at(-1)!.birds).toEqual([]);
  expect(deepest(guarded, frames, close.bounds)).toBeLessThan(0);
});

it('flies in where somebody has watched the field without them, and at once', () => {
  const at = quiet(guarded, 40);
  // Before the day begins, in a shower, and while there are enough of them elsewhere.
  for (const none of [{ out: () => false }, { rain: 0.9 }, { crowd: 0 }]) {
    const mayas = new Mayas();
    const frames = play(mayas, guarded, at, 0.5, undefined, { ...close, ...none });
    expect(frames.every(({ birds }) => !birds.length)).toBe(true);
    frames.push(...play(mayas, guarded, at + 0.5, 25, undefined, close, 2));
    expect(deepest(guarded, frames, close.bounds)).toBeLessThan(0);
    // It is the same place as for whoever comes only now.
    const [a, b] = [frames.at(-1)!, play(new Mayas(), guarded, at + 25.5, 0.05, undefined, close)[0]!]; // prettier-ignore
    expect(a.fastest).toBe(0);
    expect(a.birds).toHaveLength(b.birds.length);
    expect(far(middle(a.birds), middle(b.birds))).toBeLessThan(1.5);
  }
});

it('stays on the wing while its farm is already far out of the view', () => {
  const at = quiet(guarded);
  const mayas = new Mayas();
  play(mayas, guarded, at, 0.5, undefined, close);
  const frames = play(mayas, guarded, at + 0.5, 4, undefined, { ...close, out: () => false });
  const all = frames.at(-1)!.birds.length;
  expect(all).toBeGreaterThan(20);
  frames.push(...play(mayas, guarded, at + 4.5, 26, undefined, { ...close, farms: [] }));
  expect(frames.at(-1)!.birds).toEqual([]);
  expect(deepest(guarded, frames, close.bounds)).toBeLessThan(0);
});

/** Where the people of a farm cut, and whether they have been at a place. */
const frontOf = (farm: Farm, time: number) => {
  const job = farm.job as Job;
  if (!isToil(job)) throw new Error('Nobody cuts here');
  const { turn, done, rests } = shiftOf(farm, job, time);
  const plot = farm.order[turn]!;
  const lane = laneAt(plot.size, WORK[job].lane, cornerOf(job, plot), done);
  const cut = ([x, y]: Spot) => {
    const i = farm.order.findIndex(
      ({ at, size }) => x > at[0] && x < at[0] + size[0] && y > at[1] && y < at[1] + size[1],
    );
    if (i !== turn) return i >= 0 && i < turn;
    const { count, wide } = lanesOf(plot.size, WORK[job].lane);
    const which = Math.floor((y - plot.at[1]) / wide);
    const mine = cornerOf(job, plot)[1] ? count - 1 - which : which;
    const along = x - plot.at[0] - lane.at[0];
    return rests !== undefined || mine < lane.lane || (mine === lane.lane && along * lane.way < 0);
  };
  return { at: [plot.at[0] + lane.at[0], plot.at[1] + lane.at[1]] as Spot, cut };
};
it.each(['reap', 'pick'] as const)(
  'comes down on what they cut behind those who %s, and moves up with them',
  (job) => {
    const farm = farmWith(job, 0, farms);
    // The third plot, well under way.
    const { seconds, walk } = WORK[job];
    let from = START;
    while (Math.abs(shiftOf(farm, job, from).turn + shiftOf(farm, job, from).done - 2.4) > 0.02)
      from += 5;
    const frames = play(new Mayas(), farm, from, 0.4 * (seconds - walk));
    const places: Spot[] = [];
    for (const { time, birds, fastest } of frames.filter((_, i) => i % 20 === 0)) {
      expect(birds.length).toBeGreaterThanOrEqual(8);
      expect(birds.length).toBeLessThanOrEqual(18);
      const { at, cut } = frontOf(farm, time);
      if (fastest) continue;
      for (const bird of birds) {
        expect(cut(bird.at)).toBe(true);
        expect(far(bird.at, at)).toBeGreaterThan(6);
      }
      expect(far(middle(birds), at)).toBeLessThan(45);
      const last = places.at(-1);
      if (!last || far(last, middle(birds)) > 5) places.push(middle(birds));
    }
    expect(places.length).toBeGreaterThan(2);
  },
);

it('draws all of them from straight above: the same on both sides of their way', () => {
  const same = (name: 'scarecrow' | 'maya-flies' | 'maya-feeds', steps: readonly number[]) => {
    for (const arts of FIGURES[name].sizes.slice(0, name === 'scarecrow' ? 3 : 1)) {
      const each = arts.length / FACINGS;
      for (const facing of [0, 1])
        for (const step of steps.filter((one) => one < each)) {
          const art = arts[facing * each + step]!;
          const inked = art.flatMap(([glyphs], y) =>
            [...glyphs].flatMap((glyph, x) => (glyph === ' ' ? [] : [[x, y] as const])),
          );
          // Facing right it is as deep on its left as on its right, and facing up as wide.
          const [cols, rows] = [art[0]![0].length, art.length];
          const other = inked.map(([x, y]) =>
            String(facing ? [cols - 1 - x, y] : [x, rows - 1 - y]),
          );
          expect(new Set(other), `${name} ${facing} ${step}`).toEqual(new Set(inked.map(String)));
        }
    }
  };
  same('scarecrow', [0]);
  same('maya-flies', [0, 1, 2]);
  same('maya-feeds', [0, 1]);
  // And they keep their place from one step to the next.
  for (const { sizes, key } of Object.values(FIGURES))
    for (const arts of sizes) {
      if (arts.length < FACINGS) continue;
      const each = arts.length / FACINGS;
      arts.forEach((art, i) => {
        const [now, first] = [artStamp(art), artStamp(arts[Math.floor(i / each) * each]!)];
        expect([(now.cols - first.cols) % 2, (now.rows - first.rows) % 2], `${key} ${i}`).toEqual([
          0, 0,
        ]);
      });
    }
});
