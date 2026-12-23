import { describe, expect, it } from 'vitest';
import { PERSON_PAUSE, WALK_LANE, WALK_PACE } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import { TileLife, type Mover, type Walker } from './simulate';
import { continuityMover, continuityTile, left, parent } from './testing/continuity';
import { easeBend, easeSpeed, exitWeight, homeOffset, lateralStep } from './walking';
import { metersPerUnit } from '../raster/geometry';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
const adult = (umbrella: number, lateral = 0, back = 0): Walker => ({
  figure: 'adult',
  shirt: 0,
  umbrella,
  canopy: 0,
  lateral,
  back,
  step: 0,
});
const walker = (umbrella = 0.5, more: Partial<Mover> = {}): Mover => ({
  kind: 'person',
  line: 0,
  from: 0,
  dir: 1,
  d: 0,
  speed: 1.3 * pm,
  paint: 0,
  lane: 0,
  pause: 0,
  rank: 0,
  x: 0,
  y: 0,
  hx: 1,
  hy: 0,
  walked: 0,
  group: [adult(umbrella)],
  ...more,
});
type Metres = readonly (readonly [number, number])[];
/** Paths in metres from (1000, 1000), 4 m wide, with one walker who neither pauses nor turns. */
function scene(lines: readonly Metres[], m: Mover) {
  const b = new LifeBuilder();
  for (const line of lines)
    b.line(
      line.map(([x, y]) => ({ x: 1000 + x * pm, y: 1000 + y * pm })),
      LifeLine.path,
      4,
    );
  const life = new TileLife(tile, b.finish(), 3);
  life.movers.splice(0, life.movers.length, m);
  life.gatherers.length = life.stalls.length = life.flocks.length = 0;
  life.scenes.sites.length = 0;
  const draws = life as unknown as { walkerRng: () => number; runRng: () => number };
  draws.walkerRng = draws.runRng = () => 0.999;
  return { life, draws };
}

describe('where walkers keep across a line', () => {
  const homes = (width: number) =>
    Array.from({ length: 200 }, (_, i) => homeOffset(walker(i / 200, { walked: i * 3.1 }), width));

  it('spreads them over the width, mostly to the right, and never off it', () => {
    const at = homes(4);
    expect(Math.max(...at.map(Math.abs))).toBeLessThanOrEqual(2 - WALK_LANE.margin);
    expect(at.filter((o) => o > 0).length).toBeGreaterThan(140);
    expect(at.filter((o) => o < 0).length).toBeGreaterThan(10);
    const mean = at.reduce((sum, o) => sum + o, 0) / at.length;
    expect(Math.sqrt(at.reduce((sum, o) => sum + (o - mean) ** 2, 0) / at.length)).toBeGreaterThan(
      0.35,
    );
  });

  it('has them walk in the middle of a line with no room beside it', () => {
    for (const o of homes(1)) expect(Math.abs(o)).toBe(0);
  });

  it('keeps every member of a group on the line', () => {
    for (let i = 0; i < 50; i++) {
      const m = walker(i / 50, { group: [adult(i / 50), adult(0, 1), adult(0, 0, 1)] });
      const o = homeOffset(m, 4);
      expect(o).toBeGreaterThanOrEqual(-1.5);
      expect(o + 1).toBeLessThanOrEqual(1.5);
    }
  });

  it('gets there gently, and only by walking', () => {
    expect(lateralStep(0, 1, 0)).toBe(0);
    expect(lateralStep(0, 1, 0.1)).toBeGreaterThan(0);
    expect(lateralStep(-3, 1, 0.1)).toBeCloseTo(WALK_LANE.slope * 0.1);
  });
});

describe('round a corner', () => {
  const bends: [string, Metres][] = [
    [
      'right',
      [
        [0, 0],
        [20, 0],
        [20, 30],
      ],
    ],
    [
      'left',
      [
        [0, 0],
        [20, 0],
        [20, -30],
      ],
    ],
    [
      'sharply back',
      [
        [0, 0],
        [20, 0],
        [6, 8],
      ],
    ],
    [
      'along a curve of short segments',
      [
        [0, 0],
        [20, 0],
        [20.4, 0.1],
        [20.7, 0.4],
        [20.8, 0.8],
        [20.8, 30],
      ],
    ],
  ];
  it.each(bends)('%s, no body or facing jumps', (_, line) => {
    for (const offset of [1.2, -1.2])
      for (const group of [[adult(0.5)], [adult(0.5), adult(0.1, 1), adult(0.2, 0, 1)]]) {
        const m = walker(0.5, { group, avoid: offset, d: 14 * pm });
        const { life } = scene([line], m);
        life.step(0.05);
        let before = life.groundBodies(m).map((b) => ({ ...b })),
          facing = life.pose(m);
        for (let i = 0; i < 200; i++) {
          life.step(0.05);
          const now = life.groundBodies(m).map((b) => ({ ...b })),
            pose = life.pose(m);
          const reach = (1.3 * 0.05 + 1e-6) * (group.length > 1 ? 4 : 1);
          now.forEach((b, k) =>
            expect(Math.hypot(b.x - before[k]!.x, b.y - before[k]!.y)).toBeLessThanOrEqual(reach),
          );
          expect(facing.hx * pose.hx + facing.hy * pose.hy).toBeGreaterThan(0.8);
          before = now;
          facing = pose;
        }
        // Round it, and facing the way they walk, a little toward their own side.
        expect(m.from).toBeGreaterThan(0);
        expect(facing.hx * m.hx + facing.hy * m.hy).toBeGreaterThan(0.94);
      }
  });

  it('hands over a walker still coming round one, without moving the company', () => {
    const [from, to] = [parent, left].map((t) => {
      const c = continuityTile(t, LifeLine.path);
      return new TileLife(c.tile, c.life, 1);
    }) as [TileLife, TileLife];
    const m: Mover = {
      ...continuityMover(from, 600, 'person'),
      group: [adult(0.5), adult(0.1, 1)],
      avoid: 0.6,
      bend: 1.4,
    };
    from.movers.push(m);
    const [a, b] = from.groundBodies(m).map((p) => ({ ...p }));
    expect(to.adoptFrom(m, from)).toBe(true);
    const [c, d] = to.groundBodies(m);
    expect(d!.x - c!.x).toBeCloseTo(b!.x - a!.x);
    expect(d!.y - c!.y).toBeCloseTo(b!.y - a!.y);
    expect([m.avoid, m.bend]).toEqual([0.6, 1.4]);
  });

  it('brings a facing round within a couple of steps', () => {
    const m = walker(0.5, { bend: Math.PI / 2 });
    for (let i = 0; i < 28; i++) m.bend = easeBend(m, 0.05);
    expect(Math.abs(m.bend ?? 0)).toBeLessThan(0.1);
  });
});

describe('pace', () => {
  it('gathers and loses speed over several frames, sooner to stop than to start', () => {
    const m = walker(0.5, { d: 10 * pm, x: 1000 + 10 * pm, y: 1000, v: 0 });
    const { life } = scene(
      [
        [
          [0, 0],
          [100, 0],
        ],
      ],
      m,
    );
    const steps: number[] = [];
    const run = (n: number) => {
      for (let i = 0; i < n; i++) {
        const x = m.x;
        life.step(0.1);
        steps.push((m.x - x) / pm / 0.1);
      }
    };
    run(30);
    expect(steps[0]).toBeLessThan(0.2);
    for (let i = 1; i < steps.length; i++)
      expect(steps[i]! - steps[i - 1]!).toBeLessThanOrEqual(WALK_PACE.accel * 0.1 + 0.01);
    expect(steps.at(-1)).toBeGreaterThan(1.3 * (1 - WALK_PACE.waver) * 0.95);
    m.pause = 2;
    steps.length = 0;
    run(8);
    expect(steps[0]).toBeGreaterThan(0.8);
    expect(steps.at(-1)).toBe(0);
    expect(m.pause).toBeGreaterThan(1);
    expect(easeSpeed(1, 0, 0.1)).toBeCloseTo(1 - WALK_PACE.brake * 0.1);
  });

  it('stops more readily strolling round a plaza than on the way somewhere', () => {
    expect(PERSON_PAUSE.stroll).toBeGreaterThan(3 * PERSON_PAUSE.chance);
  });
});

describe('the way on at a junction', () => {
  it('is mostly straight ahead, often a turn, and rarely back', () => {
    const taken = { ahead: 0, turn: 0, back: 0 };
    const lines: Metres[] = [
      [
        [0, 0],
        [20, 0],
      ],
      [
        [20, 0],
        [40, 1],
      ],
      [
        [20, 0],
        [20, 20],
      ],
      [
        [20, 0],
        [20, -20],
      ],
      [
        [20, 0],
        [2, 4],
      ],
    ];
    for (let i = 0; i < 200; i++) {
      const m = walker(0.5, { d: 19.9 * pm });
      const { life, draws } = scene(lines, m);
      let draw = 0;
      // Neither pausing nor turning back, then the one draw for the way on.
      draws.walkerRng = () => (++draw === 3 ? (i + 0.5) / 200 : 0.999);
      life.step(0.2);
      expect(draw).toBe(3);
      taken[m.line === 1 ? 'ahead' : m.line === 4 ? 'back' : 'turn']++;
    }
    expect(taken.ahead).toBeGreaterThan(100);
    expect(taken.turn).toBeGreaterThan(50);
    expect(taken.back).toBeGreaterThan(0);
    expect(taken.back).toBeLessThan(10);
    expect(exitWeight(1)).toBeGreaterThan(exitWeight(0));
  });
});

describe('a walker just past the outside of a corner', () => {
  it('keeps its place when another tile takes it over', () => {
    const source = new TileLife(left, continuityTile(left, LifeLine.path).life, 1);
    const target = new TileLife(left, continuityTile(left, LifeLine.path).life, 1);
    const m = continuityMover(source, 0, 'person');
    m.speed = 1.3 * source.perMeter;
    m.group = [adult(0.5)];
    // The cursor runs a metre short of the line's start, where the body still stands.
    m.d = -source.perMeter;
    m.x = -100 - source.perMeter;
    const copy = target.projectFrom(m, source)!;
    expect(copy.d).toBeCloseTo(m.d, 6);
    expect(copy.x).toBeCloseTo(m.x, 6);
  });
});
