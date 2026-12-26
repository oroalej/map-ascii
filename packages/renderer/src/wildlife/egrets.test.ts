import { localMetricProjection } from '@atlas/shared';
import { expect, it } from 'vitest';
import { classId } from '../classes';
import { BirdPose } from '../life/birds';
import type { VisibleAgent } from '../life/simulate';
import { Egrets } from './egrets';
import type { LngLat, Wild, WildScene } from './scene';

const { to, from } = localMetricProjection([123.2, 13.6]);
/** A farmer leads the animal east, `at` m from the start, or stands with it. */
const leads = (id: number | undefined, at = 0, vehicle = 'carabao', north = 0): VisibleAgent =>
  ({
    kind: 'person',
    vehicle,
    ...(id !== undefined && { inspectionId: id }),
    lng: from([at, north])[0],
    lat: from([at, north])[1],
    ahead: from([at + 1, north]),
    flap: 0,
  }) as VisibleAgent;
const scene = (clock: number, agents: VisibleAgent[], over: Partial<WildScene> = {}): WildScene =>
  ({
    clock,
    wide: 0.5,
    tall: 0.8,
    bounds: [...from([-60, -40]), ...from([60, 40])],
    agents,
    sunAltitude: 40,
    rain: 0,
    crowd: 1,
    ...over,
  }) as WildScene;

type Seen = { id: number; x: number; y: number; pose: BirdPose; flees: boolean };
/** Every egret of a frame in m; one on a back is where its carabao is. */
const seen = ({ added = [], changed }: Wild): Seen[] => [
  ...added.map(({ drawSeed, lng, lat, bird }) => {
    const [x, y] = to([lng, lat]);
    return { id: drawSeed!, x, y, pose: bird!.pose, flees: !!bird!.flees };
  }),
  ...[...(changed?.values() ?? [])].map(({ rider, lng, lat, ahead }) => {
    const [[x, y], [ax, ay]] = [to([lng, lat]), to(ahead!)];
    const { back, drawSeed } = rider!;
    const pose = BirdPose.perched;
    return { id: drawSeed, x: x - (ax - x) * back, y: y - (ay - y) * back, pose, flees: false };
  }),
];
/** Somebody whose carabao has so many egrets. */
const withEgrets = (count: number) => {
  for (let id = 1; ; id++)
    if (seen(new Egrets().update(scene(0, [leads(id)]))).length === count) return id;
};
/** Plays `seconds` from `start`, 30 frames each, and returns every frame's egrets. */
const play = (
  egrets: Egrets,
  start: number,
  seconds: number,
  frame: (clock: number) => WildScene,
) =>
  Array.from({ length: Math.round(seconds * 30) }, (_, i) =>
    seen(egrets.update(frame(start + i / 30))),
  );
const fly = (birds: readonly Seen[]) => birds.filter(({ pose }) => pose !== BirdPose.perched);

it('gives about half the carabaos two to four egrets, each its own, and the same every time', () => {
  const parties = Array.from({ length: 300 }, (_, i) => {
    const [once, again] = [0, 1].map(() => seen(new Egrets().update(scene(0, [leads(i * 13)]))));
    expect(once).toEqual(again);
    return once!;
  });
  const some = parties.filter(({ length }) => length);
  expect(some.length / parties.length).toBeGreaterThan(0.4);
  expect(some.length / parties.length).toBeLessThan(0.6);
  expect(new Set(some.map(({ length }) => length))).toEqual(new Set([2, 3, 4]));
  const ids = some.flat().map(({ id }) => id);
  expect(new Set(ids).size).toBe(ids.length);
  // They are at it already, right by the animal.
  expect(fly(some.flat())).toEqual([]);
});

it('leaves out whoever nobody can tell again, and keeps their number small', () => {
  expect(seen(new Egrets().update(scene(0, [leads(undefined), leads(undefined, 9)])))).toEqual([]);
  const herd = (apart: number) =>
    Array.from({ length: 60 }, (_, i) => leads(i, 0, 'carabao', i * apart));
  expect(seen(new Egrets().update(scene(0, herd(30))))).toHaveLength(16);
  // Side by side in one field, one of them has egrets.
  expect(seen(new Egrets().update(scene(0, herd(0.4)))).length).toBeLessThan(5);
  // From further away there is no room for them.
  const [egrets, id] = [new Egrets(), withEgrets(3)];
  expect(egrets.update(scene(0, [leads(id)], { wide: 3 }))).toEqual({});
});

it('follows a carabao on foot, a few meters off, without a jump, and takes turns on its back', () => {
  const [egrets, id] = [new Egrets(), withEgrets(4)];
  const riders = new Set<number>();
  let [rides, steps, last] = [0, 0, new Map<number, Seen>()];
  let [count, onFoot, inAir, farthest] = [0, 0, 0, 0];
  const frames = 240 * 30;
  for (let i = 0; i < frames; i++) {
    const at = (0.35 * i) / 30;
    const wild = egrets.update(scene(i / 30, [leads(id, at)], { bounds: [0, 0, 180, 80] }));
    const birds = seen(wild);
    count += birds.length;
    for (const { rider } of wild.changed?.values() ?? []) {
      rides++;
      riders.add(rider!.drawSeed);
    }
    for (const bird of birds) {
      const before = last.get(bird.id);
      const moved = before ? Math.hypot(bird.x - before.x, bird.y - before.y) * 30 : 0;
      const sits = bird.pose === BirdPose.perched;
      if (sits && before?.pose === BirdPose.perched) onFoot = Math.max(onFoot, moved);
      else inAir = Math.max(inAir, moved);
      steps += +(sits && moved > 0.1);
      farthest = Math.max(farthest, Math.hypot(bird.x - at, bird.y));
    }
    last = new Map(birds.map((bird) => [bird.id, bird]));
  }
  expect(count).toBe(4 * frames);
  expect(onFoot).toBeLessThan(1.2);
  expect(inAir).toBeLessThan(8);
  expect(farthest).toBeLessThan(9);
  expect(riders.size).toBeGreaterThan(1);
  expect(rides / frames).toBeGreaterThan(0.4);
  expect(rides / frames).toBeLessThan(0.95);
  expect(steps / frames).toBeGreaterThan(1);
});

it('changes the ridden carabao where it is in the list, and nobody else', () => {
  const ridden = Array.from({ length: 80 }, (_, i) => i).find(
    (id) => new Egrets().update(scene(0, [leads(id)])).changed?.size,
  )!;
  const agents = [leads(undefined, 9), leads(ridden)];
  const { changed, added } = new Egrets().update(scene(0, agents));
  expect([...changed!.keys()]).toEqual([1]);
  const { rider, ...rest } = changed!.get(1)!;
  expect(rider).toBeDefined();
  expect(rest).toEqual(agents[1]);
  expect(added!.every(({ kind, fieldLabel }) => kind === 'bird' && fieldLabel)).toBe(true);
  // Those on the ground go under the trees.
  for (const { bird } of added!) expect(!!bird!.afoot).toBe(bird!.pose === BirdPose.perched);
  // Behind a machine they go too, but nobody rides on it.
  const egrets = new Egrets();
  const behind = play(egrets, 0, 150, (clock) => scene(clock, [leads(ridden, 0, 'hand-tractor')]));
  expect(behind.at(-1)!.length).toBeGreaterThan(1);
  expect(egrets.update(scene(150, [leads(ridden, 0, 'hand-tractor')])).changed!.size).toBe(0);
});

it('goes with the bulldozers of a landfill, and with none where somebody builds', () => {
  const dozer = (over: Partial<VisibleAgent>) => ({ ...leads(withEgrets(3), 0), kind: 'vehicle', vehicle: 'bulldozer', ...over }) as VisibleAgent; // prettier-ignore
  const birds = (over: Partial<VisibleAgent>) => play(new Egrets(), 0, 60, (clock) => scene(clock, [dozer(over)])).at(-1)!; // prettier-ignore
  expect(birds({}).length).toBeGreaterThan(3);
  expect(birds({ alone: true })).toEqual([]);
});

it('flies up before the cursor, circles, and comes down by the carabao once it has gone', () => {
  const [egrets, id] = [new Egrets(), withEgrets(4)];
  const cursor: LngLat = from([-2, 2]);
  play(egrets, 0, 1, (clock) => scene(clock, [leads(id)]));
  const chased = play(egrets, 1, 20, (clock) => scene(clock, [leads(id)], { cursor }));
  // One after another, and all of them within a second.
  expect(new Set(chased.slice(0, 40).map((birds) => fly(birds).length)).size).toBeGreaterThan(2);
  expect(chased[45]!.every(({ flees }) => flees)).toBe(true);
  // Each of them straight away from it.
  const off = (frame: number) =>
    chased[frame]!.map(({ id, x, y }) => [id, Math.hypot(x + 2, y - 2)] as const);
  const before = new Map(off(0));
  for (const [id, far] of off(45)) expect(far).toBeGreaterThan(before.get(id)! + 1.5);
  // As long as it stays there nobody comes down next to it.
  for (const birds of chased.slice(60))
    for (const { x, y, pose } of birds)
      if (pose === BirdPose.perched) expect(Math.hypot(x + 2, y - 2)).toBeGreaterThan(3.5);
  const after = play(egrets, 21, 20, (clock) => scene(clock, [leads(id)]));
  expect(after.at(-1)!.filter(({ pose }) => pose === BirdPose.perched).length).toBeGreaterThan(2);
  expect(after.at(-1)!.every(({ x, y }) => Math.hypot(x, y) < 6)).toBe(true);
});

it('is scared off by a click near by, and not by one across the field', () => {
  for (const [away, flies] of [
    [1, true],
    [30, false],
  ] as const) {
    const [egrets, id] = [new Egrets(), withEgrets(2)];
    const frame = (clock: number) => scene(clock, [leads(id)]);
    play(egrets, 0, 0.5, frame);
    egrets.poke(from([away, 0]));
    const birds = play(egrets, 0.5, 2, frame).at(-1)!;
    expect(birds.some(({ flees }) => flees)).toBe(flies);
  }
});

it('leaves one after another when it gets dark or pours, and comes back from outside the view', () => {
  for (const bad of [{ sunAltitude: -5 }, { rain: 0.9 }]) {
    const [egrets, id] = [new Egrets(), withEgrets(4)];
    play(egrets, 0, 1, (clock) => scene(clock, [leads(id)]));
    const goes = play(egrets, 1, 40, (clock) => scene(clock, [leads(id)], bad));
    expect(new Set(goes.map(({ length }) => length))).toEqual(new Set([4, 3, 2, 1, 0]));
    // Whoever is gone was out of the view, and so is whoever comes back at first.
    const edge = ({ x, y }: Seen) => Math.abs(x) > 60 || Math.abs(y) > 40;
    goes.forEach((birds, i) => {
      const left = goes[i - 1]?.filter(({ id }) => !birds.some((bird) => bird.id === id)) ?? [];
      expect(left.every(edge)).toBe(true);
    });
    const comes = play(egrets, 41, 60, (clock) => scene(clock, [leads(id)]));
    comes.forEach((birds, i) => {
      const before = i ? comes[i - 1]! : [];
      const fresh = birds.filter(({ id }) => !before.some((bird) => bird.id === id));
      expect(fresh.every(edge)).toBe(true);
    });
    expect(comes.at(-1)).toHaveLength(4);
  }
});

it('stands still while the clock does, and starts afresh after a long pause', () => {
  const [egrets, id] = [new Egrets(), withEgrets(3)];
  play(egrets, 0, 5, (clock) => scene(clock, [leads(id, clock / 3)]));
  const [held, still] = [0, 1].map(() => seen(egrets.update(scene(5, [leads(id, 2)]))));
  expect(still).toEqual(held);
  const late = seen(egrets.update(scene(600, [leads(id, 30)])));
  expect(late).toHaveLength(3);
  expect(fly(late)).toEqual([]);
  expect(late.every(({ x, y }) => Math.hypot(x - 30, y) < 6)).toBe(true);
});

it('flies off when the farmer goes home, and is forgotten with whoever leaves the view', () => {
  const [egrets, id] = [new Egrets(), withEgrets(3)];
  play(egrets, 0, 1, (clock) => scene(clock, [leads(id)]));
  const alone = play(egrets, 1, 40, (clock) => scene(clock, []));
  expect(alone[5]).toHaveLength(3);
  expect(fly(alone[215]!)).toHaveLength(3);
  expect(alone.at(-1)).toEqual([]);
  // Seen again, they are at it as before.
  expect(fly(seen(egrets.update(scene(50, [leads(id)]))))).toEqual([]);
});

it('keeps off water and roads where there is dry ground around the carabao', () => {
  const id = withEgrets(4);
  // South of the animal is water.
  const texels = new Uint8Array(4 * 200 * 200);
  for (let i = 0; i < 200 * 200; i++)
    texels[4 * i] = classId(Math.floor(i / 200) > 100 ? 'water_river' : 'farmland');
  const read = {
    texels,
    ...{ left: 0, top: 0, width: 200, height: 200 },
    toCell: (lng: number, lat: number): [number, number] => {
      const [x, y] = to([lng, lat]);
      return [100 + x * 2, 100 - y * 2];
    },
  };
  // It faces west, so what is on its left is in the river.
  const [lng, lat] = from([0, 0]);
  const west = { ...leads(id), lng, lat, ahead: from([-1, 0]) } as VisibleAgent;
  const walked = play(new Egrets(), 0, 30, (clock) => scene(clock, [west], { read }));
  const standing = walked.at(-1)!.filter(({ pose }) => pose === BirdPose.perched);
  expect(standing.length).toBeGreaterThan(0);
  for (const birds of walked)
    for (const { y, pose } of birds) if (pose === BirdPose.perched) expect(y).toBeGreaterThan(-1);
});
