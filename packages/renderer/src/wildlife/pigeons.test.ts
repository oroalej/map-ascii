import { expect, it } from 'vitest';
import { BirdPose } from '../life/birds';
import type { VisibleAgent } from '../life/simulate';
import { asciiBox } from '../ascii';
import { metersPerCssPx } from '../grid';
import { HERE, metersTo, placeAt } from './frog-testing';
import { Wildlife } from './index';
import { landOf, plazaScene, plazaTile, SQUARE, type Layout } from './pigeon-testing';
import { Pigeons } from './pigeons';
import type { Wild, WildScene } from './scene';

const FPS = 20;
type Spot = readonly [number, number];
type Frame = Wild & { clock: number; added: readonly VisibleAgent[] };
type Over = Partial<WildScene>;
/** Goes on for so many seconds, and what each frame shows. */
class Film {
  readonly pigeons = new Pigeons();
  clock = 1000;
  frames: Frame[] = [];
  constructor(readonly base: WildScene = plazaScene()) {}
  play(seconds: number, over: Over | ((gone: number) => Over) = {}): Frame[] {
    const from = this.frames.length;
    for (let i = 0; i < Math.max(1, seconds * FPS); i++) {
      this.clock += 1 / FPS;
      const more = typeof over === 'function' ? over(i / FPS) : over;
      const wild = this.pigeons.update({ ...this.base, clock: this.clock, ...more });
      this.frames.push({ added: [], ...wild, clock: this.clock });
    }
    return this.frames.slice(from);
  }
  /** Until something is so, for so long at most. */
  until(is: (frame: Frame) => boolean, seconds: number, over: Over = {}): Frame {
    for (let i = 0; i < seconds * FPS; i++) {
      const [frame] = this.play(0, over);
      if (is(frame!)) return frame!;
    }
    throw new Error('it never came to that');
  }
}
/** One of the simulation's people, m east and south. */
const walker = (x: number, y: number): VisibleAgent => {
  const [lng, lat] = placeAt(x, y);
  return { kind: 'person', lng, lat, flap: 0 };
};
const birds = ({ added }: Frame) => added.filter(({ kind }) => kind === 'bird');
const people = ({ added }: Frame) => added.filter(({ kind }) => kind === 'person');
const spot = ({ lng, lat }: VisibleAgent) => metersTo([lng, lat]);
const down = (frame: Frame) =>
  birds(frame).filter(({ bird }) => bird!.pose === BirdPose.perched).length;
const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const middleOf = (list: readonly VisibleAgent[]): Spot => {
  const sum = list.map(spot).reduce(([x, y], [ax, ay]) => [x + ax, y + ay] as const, [0, 0]);
  return [sum[0] / list.length, sum[1] / list.length];
};
const settled = (frame: Frame) => down(frame) === birds(frame).length && birds(frame).length > 0;
const flown = (frame: Frame) => down(frame) < 0.2 * birds(frame).length;
/** The view of `plazaScene`, m east and south. */
const VIEW = [45, 30] as const;

/** Nobody comes or goes in view but where they cannot be told, and nobody jumps. */
function expectSmooth(frames: readonly Frame[], hidden: (at: Spot) => boolean = () => false) {
  const unseen = ([x, y]: Spot) => Math.abs(x) > VIEW[0] || Math.abs(y) > VIEW[1];
  for (let i = 1; i < frames.length; i++) {
    const [was, now] = [frames[i - 1]!, frames[i]!].map(
      ({ added }) => new Map(added.map((agent) => [agent.drawSeed, agent])),
    ) as [Map<number, VisibleAgent>, Map<number, VisibleAgent>];
    for (const [seed, agent] of now) {
      const before = was.get(seed);
      const at = spot(agent);
      if (before)
        expect(apart(spot(before), at)).toBeLessThan((agent.kind === 'bird' ? 14 : 3.3) / FPS);
      else expect(unseen(at) || hidden(at), `came at ${at.join()}`).toBe(true);
    }
    for (const [seed, agent] of was)
      if (!now.has(seed)) {
        const at = spot(agent);
        expect(unseen(at) || hidden(at), `went at ${at.join()}`).toBe(true);
      }
  }
}

it('has a flock at it on the paving as soon as the plaza is seen, somebody who feeds it and a child', () => {
  const film = new Film();
  const first = film.until(({ added }) => added.length > 0, 1.5);
  expect(birds(first).length).toBeGreaterThanOrEqual(8);
  expect(birds(first).length).toBeLessThanOrEqual(20);
  expect(people(first)).toHaveLength(2);
  expect(down(first)).toBeGreaterThan(0.6 * birds(first).length);
  const land = landOf(SQUARE);
  for (const agent of first.added)
    expect(land(...(spot(agent) as [number, number]))).toBe('paving');
  // The sound tells them from the simulation's by this (apps/web/lib/sound/).
  for (const { bird, drawSeed, inspectionId } of birds(first)) {
    expect(bird!.species).toBe('pigeon');
    expect([drawSeed === undefined, inspectionId]).toEqual([false, undefined]);
  }
  expect(new Set(first.added.map(({ drawSeed }) => drawSeed)).size).toBe(first.added.length);
});

it('is the same for every visitor', () => {
  const [one, other] = [new Film(), new Film()].map((film) => film.play(3).at(-1)!.added);
  expect(one).toEqual(other);
});

it('closes in on a handful, and spreads out again until the next', () => {
  const film = new Film();
  film.play(2);
  const far = (frame: Frame) => {
    // It lies where the feeder faces as they throw, some 2.4 m off.
    const list = birds(frame);
    return list.reduce((sum, bird) => sum + apart(spot(bird), food), 0) / list.length;
  };
  let food: Spot = [0, 0];
  const [before, after]: [number[], number[]] = [[], []];
  while (before.length < 3) {
    const grain = film.until(({ cues = [] }) => cues.some(({ kind }) => kind === 'grain'), 30);
    const [feeder] = people(grain);
    const [[x, y], ahead] = [spot(feeder!), metersTo(feeder!.ahead!)];
    food = [x + (ahead[0] - x) * 2.4, y + (ahead[1] - y) * 2.4];
    expect(grain.touches).toHaveLength(1);
    const was = far(grain);
    const last = film.play(4).at(-1)!;
    // Unless the child ran through in the meantime.
    if (down(last) < 0.8 * birds(last).length) continue;
    before.push(was);
    after.push(far(last));
  }
  const mean = (list: number[]) => list.reduce((sum, one) => sum + one, 0) / list.length;
  expect(mean(after)).toBeLessThan(0.82 * mean(before));
});

it('goes up for a child about once a minute, wheels round and comes down again', () => {
  const film = new Film();
  film.play(1);
  const ups: number[] = [];
  const all = birds(film.frames.at(-1)!).length;
  for (let i = 0; i < 2; i++) {
    film.until((frame) => birds(frame).some(({ bird }) => bird!.flees), 130);
    // They only go up as the child is among them at a run, and not as it sets off.
    const [then, now] = [film.frames.at(-FPS)!, film.frames.at(-1)!].map((frame) =>
      spot(people(frame)[1]!),
    ) as [Spot, Spot];
    expect(apart(then, now)).toBeGreaterThan(0.4);
    const up = film.until(flown, 2);
    ups.push(up.clock);
    // The child is in the middle of where they were, and they flee from it.
    expect(birds(up).some(({ bird }) => bird!.flees)).toBe(true);
    expect(up.fastest).toBeGreaterThan(5);
    const back = film.until(settled, 20);
    expect(birds(back)).toHaveLength(all);
    expect(back.clock - up.clock).toBeGreaterThan(4);
  }
  expect(ups[1]! - ups[0]!).toBeGreaterThan(45);
  expect(ups[1]! - ups[0]!).toBeLessThan(125);
  expectSmooth(film.frames.slice(FPS));
});

it('keeps to a few flocks, however many plazas there are', () => {
  const at = [[-60, -60], [60, -60], [-60, 60], [60, 60]] as const; // prettier-ignore
  const layout: Layout = {
    monuments: at,
    paved: at.map(([x, y]) => [x - 25, y - 25, x + 25, y + 25] as const),
  };
  const film = new Film(plazaScene(layout, { size: [200, 180] }));
  for (const { added } of film.play(8))
    expect(added.filter(({ kind }) => kind === 'person').length).toBeLessThanOrEqual(4);
  expect(people(film.frames.at(-1)!)).toHaveLength(4);
});

it('is no second flock beside the first, when a tile brings another monument of the plaza', () => {
  for (const by of [
    [20, 0],
    [-20, 0],
    [0, 20],
    [0, -20],
    [14, 14],
  ] as const) {
    const layout: Layout = { ...SQUARE, monuments: [[0, 0], by] };
    const film = new Film();
    film.play(4);
    const [one, other] = people(film.play(6, { tiles: [plazaTile(layout)] }).at(-1)!).filter(
      ({ people: [who] = [] }) => who!.figure === 'adult',
    );
    expect(one).toBeDefined();
    if (other) expect(apart(spot(one!), spot(other))).toBeGreaterThan(20);
  }
});

it('goes home before dark and in the rain, and comes back, out of nowhere in view', () => {
  const trees = [[-22, -20, 6], [22, 21, 6]] as const; // prettier-ignore
  const layout: Layout = { ...SQUARE, trees };
  const under = ([x, y]: Spot) => trees.some(([tx, ty, r]) => Math.hypot(tx - x, ty - y) < r);
  const film = new Film(plazaScene(layout));
  film.play(3);
  film.until(({ added }) => !added.length, 60, { rain: 0.6 });
  film.until(settled, 60);
  expect(people(film.frames.at(-1)!)).toHaveLength(2);
  expectSmooth(film.frames.slice(FPS), under);
});

it('stays into the evening, and is gone by dark', () => {
  const film = new Film();
  // The last come in the afternoon; from then on the hour goes by in half a minute.
  const evening = (gone: number) => ({ minutes: 17 * 60 + 5 + Math.min(70, 2 * gone) });
  const frames = film.play(65, evening);
  expect(birds(frames[20 * FPS]!).length).toBeGreaterThan(7);
  expect(frames.at(-1)!.added).toEqual([]);
  expectSmooth(frames.slice(FPS));
});

it('has nobody there at night, in the rain, or from afar', () => {
  for (const over of [
    { sunAltitude: -20, minutes: 21 * 60 },
    { sunAltitude: -20, minutes: 4 * 60 },
    { rain: 0.7 },
    { zoom: 17.6, wide: 2.3, tall: 3.8 },
  ]) {
    const frames = new Film().play(3, over);
    expect(frames.every(({ added }) => !added.length)).toBe(true);
  }
});

it('comes one by one as the map zooms in, first the people, and nobody goes again', () => {
  for (const dpr of [1, 2]) {
    const film = new Film();
    let zoom = 17.6;
    let was: Frame | undefined;
    while (zoom < 20) {
      zoom += 0.01;
      // As large as the characters are at that zoom: they do not only cover less and less.
      const [wide, tall] = asciiBox(zoom, dpr).map(
        (px) => (px * metersPerCssPx({ lng: HERE[0], lat: HERE[1], zoom })) / dpr,
      ) as [number, number];
      const [frame] = film.play(0, { zoom, wide, tall });
      const seeds = new Set(frame!.added.map(({ drawSeed }) => drawSeed));
      for (const { drawSeed } of was?.added ?? []) expect(seeds.has(drawSeed)).toBe(true);
      if (was && people(was).length)
        expect(birds(frame!).length - birds(was).length).toBeLessThan(2);
      if (birds(frame!).length) expect(people(frame!)).toHaveLength(2);
      was = frame;
    }
    expect(birds(was!).length).toBeGreaterThan(8);
  }
});

it('comes back whole if the rain is over before all of them are gone', () => {
  const film = new Film();
  film.play(3);
  film.play(2, { rain: 0.6 });
  film.until(settled, 60);
  film.play(1);
  expect(people(film.frames.at(-1)!)).toHaveLength(2);
  expectSmooth(film.frames.slice(FPS));
});

it('makes room for the crowd of an event, and comes back after it', () => {
  const film = new Film();
  film.play(3);
  film.until(({ added }) => !added.length, 60, { crowded: () => true });
  expect(film.play(5, { crowded: () => true }).every(({ added }) => !added.length)).toBe(true);
  expect(people(film.until(settled, 60))).toHaveLength(2);
  // Where it stands on one side only, there is another round.
  const [home] = people(new Film().play(3).at(-1)!).map(spot) as [Spot];
  const crowded: Over['crowded'] = (at) => metersTo(at)[0] < 0 === home[0] < 0;
  const beside = new Film().play(3, { crowded }).at(-1)!;
  expect(people(beside)).toHaveLength(2);
  for (const agent of beside.added) expect(spot(agent)[0] < 0).toBe(home[0] > 0);
});

it('is rained off by a little cloud over it, and flies up in a gust that comes by', () => {
  const film = new Film();
  const middle = middleOf(birds(film.play(5).at(-1)!));
  const cloudAt = (x: number): Over => ({
    showers: [{ id: 1, at: placeAt(x, middle[1]), radiusM: 14, rain: 0.8, wet: 0.5 }],
  });
  const gustAt = (x: number): Over => ({
    front: { lngLat: placeAt(x, middle[1]), dir: [1, 0], strength: 1.2, radiusM: 6, roll: 1 },
  });
  for (const other of [cloudAt(middle[0] + 30), gustAt(middle[0] + 30)])
    expect(film.play(1, other).some(flown)).toBe(false);
  const frames = film.play(3, (gone) => gustAt(middle[0] - 12 + 24 * gone));
  // Along with it.
  const up = frames[frames.findIndex(flown) + FPS / 2]!;
  expect(middleOf(birds(up))[0]).toBeGreaterThan(middle[0] + 2);
  film.until(settled, 20);
  film.until(({ added }) => !added.length, 60, cloudAt(middle[0]));
  expect(people(film.until(settled, 60))).toHaveLength(2);
});

it('asks for more frames only for those in the view', () => {
  const film = new Film();
  const [x] = middleOf(birds(film.play(5).at(-1)!));
  // On until they are some way out of it.
  const past = (gone: number) => x + 45 + Math.min(16, 4 * gone);
  const view = (east: number): Over => ({
    bounds: [...placeAt(east - 45, 30), ...placeAt(east + 45, -30)],
  });
  film.play(5, (gone) => view(past(gone)));
  const frames = film.play(150, view(past(5)));
  const inView = (agent: VisibleAgent) => spot(agent)[0] > past(5) - 45 - 1.1;
  expect(frames.some(flown)).toBe(true);
  for (const { added, fastest = 0 } of frames) if (!added.some(inView)) expect(fastest).toBe(0);
  expect(frames.some(({ added }) => !added.some(inView))).toBe(true);
});

it('comes back from outside the view, wherever that has moved to', () => {
  for (const [right, down] of [
    [32, 0],
    [-32, 0],
    [0, 32],
    [0, -32],
  ] as const) {
    const film = new Film();
    film.play(3);
    film.until(({ added }) => !added.length, 60, { rain: 0.6 });
    // It is fair again, and at once the map moves on.
    const middle = (gone: number) =>
      [right, down].map((by) => by * Math.min(1, gone / 8)) as [number, number];
    const frames = film.play(45, (gone) => {
      const [x, y] = middle(gone);
      return { bounds: [...placeAt(x - 45, y + 30), ...placeAt(x + 45, y - 30)] };
    });
    let shown = 0;
    for (const [i, frame] of frames.entries())
      for (const bird of birds(frame)) {
        if (frames[i - 1]?.added.some(({ drawSeed }) => drawSeed === bird.drawSeed)) continue;
        const [x, y] = spot(bird);
        const [mx, my] = middle(i / FPS);
        expect(Math.max(Math.abs(x - mx) - 45, Math.abs(y - my) - 30)).toBeGreaterThan(0);
        shown++;
      }
    expect(shown).toBeGreaterThan(7);
  }
});

it('goes up when the visitor clicks among them, and not for a click far off', () => {
  const film = new Film();
  const at = middleOf(birds(film.play(5).at(-1)!));
  film.pigeons.poke(placeAt(at[0] + 14, at[1] + 6));
  expect(flown(film.play(1).at(-1)!)).toBe(false);
  film.pigeons.poke(placeAt(...(at as [number, number])));
  const up = film.play(1).at(-1)!;
  expect(flown(up)).toBe(true);
  expect(birds(up).every(({ bird }) => bird!.flees)).toBe(true);
  film.until(settled, 20);
});

it('goes up when the cursor sweeps over them, but walks round one that rests there', () => {
  const film = new Film();
  const [x, y] = middleOf(birds(film.play(5).at(-1)!));
  // Two frames, one on either side of them.
  film.play(0, { cursor: placeAt(x - 9, y) });
  film.play(0, { cursor: placeAt(x + 9, y) });
  expect(flown(film.play(1).at(-1)!)).toBe(true);

  // Before the child runs for the first time.
  const other = new Film();
  other.play(2);
  other.play(5, (gone) => ({ cursor: placeAt(x + 4 - 0.5 * gone, y) }));
  for (const frame of other.play(2, { cursor: placeAt(x + 1.5, y) })) {
    expect(flown(frame)).toBe(false);
    const near = birds(frame).filter((bird) => apart(spot(bird), [x + 1.5, y]) < 0.4);
    expect(near.length).toBeLessThan(2);
  }
});

it('loses only one or two to a cursor that turns up right on top of them, for a moment', () => {
  const film = new Film();
  const cursor = placeAt(...spot(birds(film.play(5).at(-1)!)[3]!));
  const all = birds(film.frames.at(-1)!).length;
  const frames = film.play(4, { cursor });
  const least = Math.min(...frames.map(down));
  expect(least).toBeLessThan(all);
  expect(least).toBeGreaterThan(0.6 * all);
  expect(down(film.until(settled, 20))).toBe(all);
  expectSmooth(film.frames.slice(4 * FPS));
});

it('comes in on foot and on the wing at a plaza that the map shows only later', () => {
  const film = new Film();
  film.play(4, { tiles: [] });
  // Nobody has it in view yet; then its tile is there at last.
  film.play(1);
  film.until(settled, 60);
  film.play(3);
  const under = ([x, y]: Spot) => Math.abs(x) > 44 || Math.abs(y) > 29;
  // The first frames are still new to the visitor.
  expect(birds(film.frames.at(-1)!).length).toBeGreaterThan(7);
  expectSmooth(film.frames.slice(5 * FPS), under);
});

it('is at it already where the map is moved to a plaza', () => {
  // One look at all of the ground, and a view of 90 m that goes over it.
  const { read, tiles } = plazaScene(SQUARE, { size: [200, 60], middle: [50, 0] });
  const film = new Film({ ...plazaScene(), read, tiles });
  const view = (x: number): Over => ({ bounds: [...placeAt(x - 45, 30), ...placeAt(x + 45, -30)] });
  film.play(5, view(100));
  const frames = film.play(8, (gone) => view(100 - 14 * gone));
  let shown = 0;
  for (const [i, frame] of frames.entries())
    for (const agent of frame.added) {
      if (frames[i - 1]?.added.some(({ drawSeed }) => drawSeed === agent.drawSeed)) continue;
      // Nobody turns up inside the view.
      expect(spot(agent)[0]).toBeLessThan(100 - 14 * (i / FPS) - 45);
      shown++;
    }
  expect(shown).toBeGreaterThan(8);
});

it('is soon at it where the map is flung to a plaza', () => {
  const { read, tiles } = plazaScene(SQUARE, { size: [240, 60], middle: [60, 0] });
  const film = new Film({ ...plazaScene(), read, tiles });
  const view = (x: number): Over => ({ bounds: [...placeAt(x - 45, 30), ...placeAt(x + 45, -30)] });
  film.play(5, view(130));
  film.play(0.6, (gone) => view(130 - 210 * gone));
  const last = film.play(1.2, view(4)).at(-1)!;
  expect(people(last)).toHaveLength(2);
  expect(down(last)).toBeGreaterThan(6);
});

it('starts afresh when the clock jumps, back or ahead', () => {
  const film = new Film();
  film.play(4);
  for (const by of [-300, 4000]) {
    film.clock += by;
    const last = film.play(1.5).at(-1)!;
    expect(people(last)).toHaveLength(2);
    expect(down(last)).toBeGreaterThan(6);
  }
});

it('gives back the very same list while nobody is there, and keeps everyone else in their place', () => {
  const wildlife = new Wildlife([new Pigeons()]);
  const agents = [walker(20, 20)];
  const base = plazaScene();
  const night = { ...base, agents, sunAltitude: -20, minutes: 22 * 60 };
  expect(wildlife.update({ ...night, clock: 1 })).toBe(agents);
  let last: VisibleAgent[] = agents;
  for (let i = 2; i < 60; i++) last = wildlife.update({ ...base, agents, clock: 1 + i / FPS });
  expect(last.length).toBeGreaterThan(10);
  expect(last[0]).toBe(agents[0]);
  expect(agents).toHaveLength(1);
  // A year of the past has none of ours.
  expect(wildlife.update({ ...base, agents, clock: 4, past: true })).toBe(agents);
});

it('steps aside for whoever walks by', () => {
  const film = new Film();
  const [x, y] = middleOf(birds(film.play(5).at(-1)!));
  const crowd = Array.from({ length: 400 }, (_, i) =>
    walker(-40 + (i % 40) * 2, 20 + Math.floor(i / 40)),
  );
  film.play(10, (gone) => ({ agents: [...crowd, walker(x - 5 + gone, y)] }));
  const frames = film.frames.slice(-10 * FPS);
  for (const [i, frame] of frames.entries()) {
    const by = [x - 5 + i / FPS, y] as const;
    const under = birds(frame).filter(
      (bird) => bird.bird!.pose === BirdPose.perched && apart(spot(bird), by) < 0.25,
    );
    expect(under).toHaveLength(0);
  }
});

it('is where the visitor sees it, if the plaza has room there, and not right beyond the edge', () => {
  // Close up, on one side of the plaza after another.
  for (const [x, y] of [
    [14, 0],
    [0, 14],
    [-14, 0],
    [0, -14],
  ] as const) {
    const [west, north] = placeAt(x - 13, y - 9),
      [east, south] = placeAt(x + 13, y + 9);
    const film = new Film(plazaScene(SQUARE, { bounds: [west, south, east, north] }));
    const [bx, by] = middleOf(birds(film.play(3).at(-1)!));
    expect(Math.abs(bx - x)).toBeLessThan(13);
    expect(Math.abs(by - y)).toBeLessThan(9);
  }
});
