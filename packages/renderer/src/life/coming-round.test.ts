import { describe, expect, it, vi } from 'vitest';
import { metersPerUnit } from '../raster/geometry';
import { TURN_AROUND, WALK_RECOVERY, WALK_TURN } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import { headFor } from './mover-pose';
import { LifeWorld, type Mover, type TileLife, type Walker } from './simulate';
import { worldTiles } from './testing/scenarios';
import { facingNow, headingTurn } from './walking';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
const dt = 1 / 30;
const adult = (lateral = 0, back = 0): Walker => ({
  figure: 'adult',
  shirt: 1,
  canopy: 0,
  umbrella: 1,
  lateral,
  back,
  step: 0,
});
const wall = (from: number, to: number, across = 5) =>
  [
    [1000 + from * pm, 2048 - across * pm],
    [1000 + to * pm, 2048 - across * pm],
    [1000 + to * pm, 2048 + across * pm],
    [1000 + from * pm, 2048 + across * pm],
  ].map(([x, y]) => ({ x: x!, y: y! }));

/** One person at `at` m along a path, whose corners are at `points`, m from its start. */
function path(points: [number, number][], at: number, walls: [number, number][] = []) {
  const b = new LifeBuilder();
  b.line(
    points.map(([x, y]) => ({ x: 1000 + x * pm, y: 2048 + y * pm })),
    LifeLine.path,
    3,
  );
  for (const [from, to] of walls) b.area('blocked', [wall(from, to)]);
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'path', tile, life: b.finish() }]);
  const life = worldTiles(world).get('path')!;
  life.parked.length = life.stalls.length = life.gatherers.length = life.scenes.sites.length = 0;
  Object.assign(life, { walkerRng: () => 0.999, runRng: () => 0.999 });
  const m: Mover = {
    kind: 'person',
    line: 0,
    from: 0,
    dir: 1,
    d: at * pm,
    speed: 1.2 * pm,
    paint: 0,
    lane: 0,
    pause: 0,
    rank: 0.3,
    x: 1000 + at * pm,
    y: 2048,
    hx: 1,
    hy: 0,
    walked: 0,
    group: [adult()],
  };
  life.movers.splice(0, life.movers.length, m);
  return { world, life, m };
}
type Scene = ReturnType<typeof path>;

/** Walk on for `seconds`: the most anyone's facing changed in a step, and how often they turned back. */
function watch({ world, life, m }: Scene, seconds: number) {
  let most = 0,
    back = 0,
    { dir } = m,
    was = { ...life.pose(m) };
  for (let t = 0; t < seconds; t += dt) {
    world.step(dt, undefined, 21, undefined, undefined, { rain: 0, minutes: 720 }, 0.2);
    const now = { ...life.pose(m) };
    most = Math.max(most, Math.abs(headingTurn(was.hx, was.hy, now.hx, now.hy)));
    back += Number(m.dir !== dir);
    ({ dir } = m);
    was = now;
  }
  return { most, back };
}
/** Half a turn on the spot takes `TURN_AROUND.seconds`. */
const step = (Math.PI * dt) / TURN_AROUND.seconds + 1e-6;

const recovery = (life: TileLife) =>
  life as unknown as {
    blockedProgress: WeakMap<Mover, object>;
    walkerRecoveryProgress: WeakMap<Mover, object>;
  };

describe('coming round', () => {
  it('turns someone away from a wall bit by bit, once there is room', () => {
    const scene = path(
      [
        [0, 0],
        [100, 0],
      ],
      65,
      [[70, 73]],
    );
    const seen = watch(scene, 10);
    expect(seen.back).toBe(1);
    expect(seen.most).toBeLessThanOrEqual(step);
    expect(scene.life.pose(scene.m).hx).toBeLessThan(-0.95);
  });

  it('has someone shut in stand about instead of pacing to and fro', () => {
    const scene = path(
      [
        [0, 0],
        [100, 0],
      ],
      65,
      [
        [62, 63],
        [67, 68],
      ],
    );
    const seen = watch(scene, 120);
    expect(seen.back).toBeGreaterThan(3);
    expect(seen.back).toBeLessThan(120 / WALK_RECOVERY.linger[0]);
    expect(seen.most).toBeLessThanOrEqual(step);
  });

  it('does not turn back again for what blocked them before a corner', () => {
    const scene = path(
      [
        [0, 0],
        [30, 0],
        [32, 25],
      ],
      29.9,
    );
    // Having waited for long and just turned back this way.
    const { life, m } = scene;
    m.waiting = WALK_RECOVERY.blockedTurnSeconds + 1;
    recovery(life).blockedProgress.set(m, { x: m.x, y: m.y, hx: 1, hy: 0, leg: 1 });
    recovery(life).walkerRecoveryProgress.set(m, { travelled: 0, blocked: 0 });
    expect(watch(scene, 6).back).toBe(0);
    expect(m.waiting).toBe(0);
  });

  it('does not turn back for what blocked them before a ride', () => {
    const scene = path(
      [
        [0, 0],
        [200, 0],
      ],
      40,
    );
    const { life, m } = scene;
    // On another path altogether, further on than where they are now.
    const was = { x: m.x + 50 * pm, y: m.y + 80 * pm, hx: 1, hy: 0, leg: 99 };
    recovery(life).blockedProgress.set(m, was);
    expect(watch(scene, 8).back).toBe(0);
    expect(m.waiting).toBe(0);
  });

  it('keeps the body as it stands for a bend, and a company each in their place', () => {
    const { life, m } = path(
      [
        [0, 0],
        [100, 0],
      ],
      50,
    );
    const places = () => life.groundBodies(m).map((b) => ({ x: b.x, y: b.y, hx: b.hx, hy: b.hy }));
    const near = (now: ReturnType<typeof places>, was: ReturnType<typeof places>) =>
      now.forEach((b, i) => {
        expect(b.x).toBeCloseTo(was[i]!.x);
        expect(b.y).toBeCloseTo(was[i]!.y);
      });
    let was = places();
    headFor(m, 0, 1);
    expect([m.hx, m.hy, m.turning]).toEqual([0, 1, undefined]);
    near(places(), was);
    expect(places()[0]!.hx).toBeCloseTo(was[0]!.hx);
    headFor(m, 0, 1, 0.2);
    const part = Math.abs(headingTurn(facingNow(m).hx, facingNow(m).hy, 0, 1));
    expect(part).toBeGreaterThan(WALK_TURN.done);
    expect(part).toBeCloseTo((Math.PI / 2) * (1 - 0.2 * WALK_TURN.perM));

    Object.assign(m, { hx: 1, hy: 0, bend: undefined, group: [adult(-0.3), adult(0.4, 1.2)] });
    was = places();
    headFor(m, 0, 1);
    near(places(), was);
    expect(m.turning).toMatchObject({ hx: 1, hy: 0 });
    // Two turns in one step: they still face the way they did before the first.
    headFor(m, -1, 0);
    near(places(), was);
    expect(life.pose(m).hx).toBeCloseTo(1);
  });

  it('leaves the rest of a social turn to the tile someone goes to', () => {
    const { life, m } = path(
      [
        [0, 0],
        [100, 0],
      ],
      50,
    );
    const { turns } = life.momentHost as unknown as { turns: Map<object, { seconds: number }> };
    m.momentFacing = { hx: 0, hy: 1 };
    turns.set(m, { seconds: 0 });
    life.release(m, true);
    expect(turns.size).toBe(0);
    life.momentHost.clear();
    expect(m.momentFacing).toEqual({ hx: 0, hy: 1 });
  });
});

it('counts a dog as turned for home only when it had the room to', () => {
  const { life, m } = path(
    [
      [0, 0],
      [100, 0],
    ],
    50,
  );
  const dog: Mover = {
    ...m,
    kind: 'dog',
    group: undefined,
    walked: 9,
    home: { x: 0, y: 0, outings: 0, back: 0 },
  };
  const turn = (fits: boolean) =>
    (life as unknown as { turnForHome(m: Mover, guard: () => boolean): void }).turnForHome(
      dog,
      () => fits,
    );
  turn(false);
  expect(dog).toMatchObject({ dir: 1, turnedAt: 9, home: { back: 0 } });
  turn(true);
  expect(dog).toMatchObject({ dir: -1, turnedAt: 9, home: { back: 1 } });
});

it('sends indoors only people still there once a prepared tile has been checked', () => {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 100, y: 1800 },
      { x: 3900, y: 1800 },
    ],
    LifeLine.path,
    3,
  );
  const entries = [{ key: 'prepared', tile, life: b.finish() }];
  const complete = <T>(work: Generator<void, T, void>): T => {
    let next = work.next();
    while (!next.done) next = work.next();
    return next.value;
  };
  const world = new LifeWorld();
  const life: TileLife = complete(world.prepareTile(entries[0]!));
  const prepared = new Map([['prepared', life]]);
  complete(world.prepareActivation(entries, prepared));
  const people = life.movers.filter((m) => m.kind === 'person');
  // Two in one place by the time the tile comes to life: one has to go.
  Object.assign(people[1]!, { ...people[0]!, group: people[1]!.group });
  const count = life.movers.length;
  let asked: Mover[] = [];
  vi.spyOn(life.scenes, 'settleIndoors').mockImplementation((movers) => {
    asked = [...movers];
  });
  world.sync(entries, undefined, undefined, prepared);
  expect(life.movers.length).toBeLessThan(count);
  expect(asked).toEqual(life.movers);
});
