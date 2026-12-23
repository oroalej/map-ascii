import { describe, expect, it } from 'vitest';
import { metersPerUnit } from '../raster/geometry';
import { GLANCE, SOCIAL_TURN, WALK_PACE } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import { glanceAngle } from './glances';
import { LifeWorld, type Mover } from './simulate';
import { worldTiles } from './testing/scenarios';
import { valid } from './testing/scenario-checks';
import { walkerKind } from './walker-kinds';
import { headingTurn } from './walking';

const tileId = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tileId);
const DT = 0.05;
const dialogue = [
  { id: 'hello', kind: 'greet' as const, period: 'afternoon' as const, turns: 1, speakers: [0] },
];

/** A path with a stop beside it (when asked) and only these people, `at` m along it. */
function street(starts: { at: number; dir: 1 | -1; rank?: number }[], moments = true, stop = 0) {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 100, y: 1000 },
      { x: 4000, y: 1000 },
    ],
    LifeLine.path,
    4,
  );
  if (stop) b.site({ x: 100 + stop * pm, y: 1000 + 4 * pm }, 0, 7, true);
  const world = new LifeWorld(undefined, undefined, { enabled: moments, rng: () => 0, dialogue });
  world.sync([{ key: 'street', tile: tileId, life: b.finish() }]);
  const life = worldTiles(world).get('street')!;
  life.stalls.length = life.gatherers.length = life.flocks.length = 0;
  if (!stop) life.scenes.sites.length = 0;
  // Nobody pauses, turns back or breaks into a run by chance.
  Object.assign(life, { walkerRng: () => 0.999, runRng: () => 0.999 });
  const people = starts.map(({ at, dir, rank = 0 }): Mover => ({
    kind: 'person',
    line: 0,
    from: dir === 1 ? 0 : 1,
    dir,
    d: dir === 1 ? at * pm : 3900 - at * pm,
    speed: 1.2 * pm,
    v: 1.2 * pm,
    paint: 0,
    lane: 0,
    pause: 0,
    rank,
    x: 100 + at * pm,
    y: 1000,
    hx: dir,
    hy: 0,
    walked: 0,
    group: [{ figure: 'adult', shirt: 1, umbrella: 0.5, canopy: 0, lateral: 0, back: 0, step: 0 }],
  }));
  life.movers.splice(0, life.movers.length, ...people);
  life.settleGround(() => true);
  const step = () => {
    world.step(DT, undefined, 21, undefined, undefined, { rain: 0, minutes: 780 }, 0.2);
  };
  return { world, life, people, step };
}
type Scene = ReturnType<typeof street>;
const shown = ({ life }: Scene, m: Mover) => {
  const { x, y, hx, hy } = life.pose(m);
  return { x, y, hx, hy, v: (m.v ?? 0) / pm };
};
type Shown = ReturnType<typeof shown>;
const between = (a: Shown, b: Shown) => Math.abs(headingTurn(a.hx, a.hy, b.hx, b.hy));

describe('stopping and turning for each other', () => {
  it('slows to a stand, turns, greets once facing, turns back and gathers speed', () => {
    const scene = street([
      { at: 100, dir: 1 },
      { at: 110, dir: -1 },
    ]);
    const { life, people, step } = scene;
    const host = life.momentHost;
    const log: { stage: string; v: number }[] = [];
    let last = people.map((m) => shown(scene, m));
    let spoken = false;
    for (let i = 0; i < 16 / DT; i++) {
      step();
      const now = people.map((m) => shown(scene, m));
      now.forEach((at, k) => {
        const was = last[k]!;
        // Never a dead stop or a jump off, a snap round, or a slide on the way to a stand.
        expect(Math.abs(at.v - was.v)).toBeLessThanOrEqual(WALK_PACE.brake * DT + 1e-6);
        // Setting off, the last of the turn already eases out as a bend within the same step.
        expect(between(was, at)).toBeLessThanOrEqual(SOCIAL_TURN.radPerS * DT + 0.01);
        expect(Math.hypot(at.x - was.x, at.y - was.y) / pm).toBeLessThan(1.6 * DT);
      });
      last = now;
      const [a, b] = now as [Shown, Shown];
      const span = Math.hypot(b.x - a.x, b.y - a.y);
      const facing =
        (a.hx * (b.x - a.x) + a.hy * (b.y - a.y)) / span > 0.995 &&
        (b.hx * (a.x - b.x) + b.hy * (a.y - b.y)) / span > 0.995;
      const pose = host.pose(people[0]!);
      if (pose === 'gesture' || host.moments.speech(people[0]!)) {
        spoken = true;
        expect(facing).toBe(true);
        expect(a.v + b.v).toBe(0);
      }
      const busy = host.moments.busy(people[0]!);
      const stage = busy ? (spoken ? 'greet' : 'come') : spoken ? 'go' : 'walk';
      log.push({ stage, v: a.v });
      if (i % 20 === 0) valid(scene.world);
    }
    expect(host.moments.stats.started.greet).toBe(1);
    expect(spoken).toBe(true);
    const seconds = (stage: string) => log.filter((l) => l.stage === stage).length * DT;
    expect(seconds('come')).toBeGreaterThan(0.2);
    expect(seconds('come')).toBeLessThan(1.5);
    expect(seconds('greet')).toBeGreaterThan(1);
    // Walking on, they gather speed over about a second and go the way they went.
    const go = log.filter((l) => l.stage === 'go');
    const off = go.findIndex((l) => l.v > 0),
      full = go.findIndex((l) => l.v > 1);
    expect(off).toBeLessThan(1 / DT);
    expect((full - off) * DT).toBeGreaterThan(0.4);
    expect((full - off) * DT).toBeLessThan(2);
    people.forEach((m, i) => {
      expect(m.momentFacing).toBeUndefined();
      expect(last[i]!.hx * m.dir).toBeGreaterThan(0.99);
    });
    expect(people[0]!.x).toBeGreaterThan(people[1]!.x);
  });
  it('keeps the facing it has when a step of the turn is refused, and goes on when it fits', () => {
    const scene = street([{ at: 100, dir: 1 }], false);
    const m = scene.people[0]!;
    m.v = 0;
    const { momentHost } = scene.life;
    const to = { hx: 0, hy: 1 };
    const tried: number[] = [];
    const angle = () => headingTurn(1, 0, shown(scene, m).hx, shown(scene, m).hy);
    const guard = (fits: boolean) => () => {
      tried.push(angle());
      return fits;
    };
    expect(momentHost.turn(m, to, 0.3, guard(true))).toBe(false);
    expect(angle()).toBeCloseTo(0.3);
    for (let i = 0; i < 3; i++) expect(momentHost.turn(m, to, 0.3, guard(false))).toBe(false);
    expect(angle()).toBeCloseTo(0.3);
    let steps = 0;
    while (!momentHost.turn(m, to, 0.3, guard(true))) expect(++steps).toBeLessThan(10);
    expect(angle()).toBeCloseTo(Math.PI / 2);
    // Every facing on the way was put to the guard, the refused ones too.
    expect(tried.slice(0, 5).map((a) => +a.toFixed(3))).toEqual([0.3, 0.6, 0.6, 0.6, 0.6]);
    // And back: refused, they stay as they are.
    expect(momentHost.release(m, guard(false))).toBe(false);
    expect(angle()).toBeCloseTo(Math.PI / 2);
    expect(momentHost.release(m, guard(true))).toBe(true);
    expect(m.momentFacing).toBeUndefined();
    expect(angle()).toBeCloseTo(0);
  });
  it('leaves someone in a hurry be', () => {
    const person = {
      kind: 'person',
      group: street([{ at: 100, dir: 1 }]).people[0]!.group,
    } as const;
    const hurried = Array.from({ length: 200 }, (_, i) => i / 200).find(
      (rank) => walkerKind({ ...person, rank }, 780) === 'hurried',
    )!;
    const rush = street([
      { at: 100, dir: 1 },
      { at: 110, dir: -1, rank: hurried },
    ]);
    for (let i = 0; i < 10 / DT; i++) rush.step();
    expect(rush.life.momentHost.moments.stats.started.greet).toBe(0);
    expect(rush.people[0]!.x).toBeGreaterThan(rush.people[1]!.x);
  });
});

describe('waiting', () => {
  it('glances aside seldom, a little and for a moment, the same every time', () => {
    let aside = 0,
      longest = 0,
      looks = 0;
    const people = 40,
      seconds = 300;
    for (let k = 0; k < people; k++) {
      let since = 0;
      for (let clock = 0; clock < seconds; clock += 0.1) {
        const angle = glanceAngle(k / people, clock);
        expect(angle).toBe(glanceAngle(k / people, clock));
        if (!angle) {
          since = 0;
          continue;
        }
        expect(Math.abs(angle)).toBeGreaterThanOrEqual(GLANCE.angle[0]);
        expect(Math.abs(angle)).toBeLessThanOrEqual(GLANCE.angle[1]);
        looks += Number(!since);
        aside += 0.1;
        longest = Math.max(longest, (since += 0.1));
      }
    }
    expect(aside / people / seconds).toBeGreaterThan(0.02);
    expect(aside / people / seconds).toBeLessThan(0.1);
    // One every half a minute or so.
    expect((people * seconds) / looks).toBeGreaterThan(20);
    expect((people * seconds) / looks).toBeLessThan(45);
    expect(longest).toBeLessThan(GLANCE.seconds[1] + 0.2);
  });
  it('comes round to the stop on arriving, then looks about and back without a snap', () => {
    const scene = street([{ at: 100, dir: 1, rank: 0.31 }], false, 108);
    const { life, people, step } = scene;
    const m = people[0]!;
    expect(life.scenes.reserve(m, 0)).toBe(true);
    let last: Shown | undefined,
      arrived = 0,
      came = Infinity,
      looked = 0,
      back = 0,
      most = 0;
    for (let i = 0; i < 90 / DT; i++) {
      step();
      const waits = life.scenes.visits.get(m)?.state === 'wait';
      if (!waits) {
        if (arrived) break;
        last = shown(scene, m);
        continue;
      }
      const at = shown(scene, m);
      arrived += DT;
      const turned = between(last!, at);
      most = Math.max(most, turned);
      expect(turned).toBeLessThanOrEqual(GLANCE.radPerS * DT + 1e-6);
      const aside = Math.abs(headingTurn(m.hx, m.hy, at.hx, at.hy));
      if (aside < 1e-6) {
        came = Math.min(came, arrived);
        if (looked) back++;
        looked = 0;
      } else if (came < Infinity) {
        expect(aside).toBeLessThanOrEqual(GLANCE.angle[1] + 1e-6);
        looked = Math.max(looked, aside);
      }
      last = at;
    }
    expect(most).toBeGreaterThan(0);
    expect(came).toBeLessThan(1.5);
    expect(back).toBeGreaterThan(0);
    valid(scene.world);
  });
});
