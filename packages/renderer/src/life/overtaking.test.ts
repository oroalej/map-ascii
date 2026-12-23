import { describe, expect, it } from 'vitest';
import { metersPerUnit } from '../raster/geometry';
import { LifeBuilder, LifeLine } from './geometry';
import type { Overtaking } from './overtaking';
import { LifeWorld, type Mover, type VisibleAgent, type Walker } from './simulate';
import { worldTiles } from './testing/scenarios';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);

type Start = { at: number; dir?: 1 | -1; speed: number; side?: number; group?: Walker[] };
const adult = (umbrella = 0.5, lateral = 0): Walker => ({
  figure: 'adult',
  shirt: 1,
  umbrella,
  canopy: 0,
  lateral,
  back: 0,
  step: 0,
});

/** One path `width` m wide with only these people on it, starting `at` m along it. */
function path(width: number, starts: Start[], inspectable = false) {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 100, y: 1000 },
      { x: 4000, y: 1000 },
    ],
    LifeLine.path,
    width,
  );
  const world = new LifeWorld(undefined, undefined, { enabled: false }, inspectable);
  world.sync([{ key: 'path', tile, life: b.finish() }]);
  const life = worldTiles(world).get('path')!;
  life.stalls.length = life.gatherers.length = life.flocks.length = 0;
  life.scenes.sites.length = 0;
  // Nobody stops, turns back or breaks into a run by chance.
  Object.assign(life, { walkerRng: () => 0.999, runRng: () => 0.999 });
  const movers = starts.map(({ at, dir = 1, speed, side, group }): Mover => ({
    kind: 'person',
    line: 0,
    from: dir === 1 ? 0 : 1,
    dir,
    d: dir === 1 ? at * pm : 3900 - at * pm,
    speed: speed * pm,
    paint: 0,
    lane: 0,
    pause: 0,
    rank: 0,
    x: 100 + at * pm,
    y: 1000,
    hx: dir,
    hy: 0,
    walked: 0,
    group: group ?? [adult(side)],
  }));
  life.movers.splice(0, life.movers.length, ...movers);
  life.settleGround(() => true);
  const step = (dt = 0.05) => {
    world.step(dt, undefined, 21, undefined, undefined, { rain: 0, minutes: 720 }, 0.2);
  };
  return { life, movers, step, world };
}
/** How far apart `a` and `b` are along the path, m. */
const apart = (a: Mover, b: Mover) => Math.abs(a.x - b.x) / pm;

/** Steps for `seconds`; how long anyone was held up, and the least and greatest pace of the first. */
function run(scene: ReturnType<typeof path>, seconds: number) {
  const [first] = scene.movers;
  let held = 0,
    slowest = Infinity;
  for (let t = 0; t < seconds; t += 0.05) {
    scene.step();
    held += scene.movers.some((m) => (m.waiting ?? 0) > 0) ? 0.05 : 0;
    if (t > 3) slowest = Math.min(slowest, (first!.v ?? 0) / pm);
  }
  return { held, slowest };
}
// Where people keep across the path: from one side of their part of it to the other.
const SIDES = [0.02, 0.2, 0.4, 0.6, 0.8, 0.98];

describe('getting past each other', () => {
  it('goes round someone slower on the free side, without a touch or a stop', () => {
    for (const width of [3, 4])
      for (const side of SIDES) {
        const scene = path(width, [
          { at: 20, speed: 1.6, side },
          { at: 26, speed: 0.7, side: 1 - side },
        ]);
        const [quick, slow] = scene.movers;
        let widest = 0;
        for (let i = 0; i < 20 * 20; i++) {
          scene.step();
          expect(quick!.waiting ?? 0).toBe(0);
          if (apart(quick!, slow!) < 0.3)
            widest = Math.max(widest, Math.abs((quick!.avoid ?? 0) - (slow!.avoid ?? 0)));
        }
        expect(quick!.x).toBeGreaterThan(slow!.x + 3 * pm);
        // Side by side there was a whole body and a gap between their middles.
        expect(widest).toBeGreaterThan(0.95);
        expect(quick!.v! / pm).toBeGreaterThan(1.2);
      }
  });
  it('falls in behind at the slower pace where there is no room beside', () => {
    const scene = path(2, [
      { at: 20, speed: 1.6 },
      { at: 26, speed: 0.7 },
    ]);
    const [quick, slow] = scene.movers;
    const { held } = run(scene, 25);
    expect(held).toBe(0);
    expect(quick!.x).toBeLessThan(slow!.x);
    expect(apart(quick!, slow!)).toBeLessThan(3);
    expect(quick!.v! / pm).toBeGreaterThan(0.45);
    expect(quick!.v! / pm).toBeLessThan(0.95);
  });
  it('makes way for people coming, on the same side of each other, without stopping', () => {
    for (const width of [3, 4])
      for (const side of SIDES) {
        const scene = path(width, [
          { at: 20, speed: 1.3, side },
          { at: 45, dir: -1, speed: 1.2, side: 1 - side },
        ]);
        const { held, slowest } = run(scene, 20);
        expect(held).toBe(0);
        expect(slowest).toBeGreaterThan(0.8);
        expect(scene.movers[0]!.x).toBeGreaterThan(scene.movers[1]!.x);
      }
  });
  it('waits behind someone slower while others come through the gap, then passes', () => {
    const scene = path(3, [
      { at: 20, speed: 1.6 },
      { at: 26, speed: 0.7 },
      { at: 38, dir: -1, speed: 1.2, side: 0.5 },
    ]);
    const [quick, slow, coming] = scene.movers;
    let beside = false;
    for (let i = 0; i < 20 * 30; i++) {
      scene.step();
      // Never three abreast where only two fit.
      beside ||= [slow!, coming!].every((m) => apart(quick!, m) < 0.5);
    }
    expect(beside).toBe(false);
    expect(quick!.x).toBeGreaterThan(slow!.x);
  });
  it('passes a couple as one body', () => {
    for (const side of SIDES) {
      const scene = path(6, [
        { at: 20, speed: 1.6, side },
        { at: 26, speed: 0.7, group: [adult(side, -0.55), adult(side, 0.55)] },
      ]);
      const { held } = run(scene, 20);
      expect(held).toBe(0);
      expect(scene.movers[0]!.x).toBeGreaterThan(scene.movers[1]!.x);
    }
  });
  it('goes round someone held where they are while the cursor inspects them', () => {
    for (const side of [0.2, 0.5, 0.8]) {
      const scene = path(
        4,
        [
          { at: 20, speed: 1.3, side },
          { at: 26, speed: 1.3, side },
        ],
        true,
      );
      const { world, movers } = scene;
      for (let i = 0; i < 20; i++) scene.step();
      const inspection = world.inspection!;
      const id = inspection.present(movers[1]!, { kind: 'person' } as VisibleAgent).inspectionId!;
      inspection.select({ id, revision: 1, time: world.signalClock }, world.signalClock);
      expect(inspection.held(movers[1]!)).toBe(true);
      const { x } = movers[1]!;
      let held = 0;
      for (let i = 0; i < 20 * 14; i++) {
        scene.step();
        held += Number((movers[0]!.waiting ?? 0) > 0);
      }
      expect(movers[1]!.x).toBe(x);
      expect(held).toBe(0);
      expect(movers[0]!.x).toBeGreaterThan(x + 2 * pm);
    }
  });

  it('drops a way round once someone turns back or takes another line', () => {
    const scene = path(4, [
      { at: 20, speed: 1.6 },
      { at: 26, speed: 0.7 },
    ]);
    const { overtaking } = scene.life as unknown as { overtaking: Pick<Overtaking, 'of'> };
    for (let i = 0; i < 40; i++) scene.step();
    const [m] = scene.movers;
    expect(overtaking.of(m!)).toBeDefined();
    expect(overtaking.of(Object.assign(m!, { dir: -1 }))).toBeUndefined();
    expect(overtaking.of(Object.assign(m!, { dir: 1, line: 1 }))).toBeUndefined();
    expect(overtaking.of(Object.assign(m!, { line: 0 }))).toBeDefined();
  });

  it('looks only now and then, not at runners, and the same way every time', () => {
    const start: Start[] = [
      { at: 20, speed: 1.6 },
      { at: 26, speed: 0.7 },
    ];
    const trace = () => {
      const scene = path(4, start);
      const out: number[] = [];
      for (let i = 0; i < 200; i++) {
        scene.step();
        out.push(...scene.movers.flatMap((m) => [m.x, m.y, m.avoid ?? 0]));
      }
      return out;
    };
    expect(trace()).toEqual(trace());
    const scene = path(4, start);
    const { overtaking } = scene.life as unknown as {
      overtaking: Pick<Overtaking, 'of'>;
    };
    for (let i = 0; i < 40; i++) scene.step();
    const pass = overtaking.of(scene.movers[0]!);
    expect(pass?.side).toBeDefined();
    expect(pass?.pace).toBeUndefined();
    // The slower one ahead has nobody to get past.
    expect(overtaking.of(scene.movers[1]!)).toBeUndefined();
    scene.movers[0]!.run = 5;
    for (let i = 0; i < 9; i++) scene.step();
    expect(overtaking.of(scene.movers[0]!)).toBeUndefined();
  });
});
