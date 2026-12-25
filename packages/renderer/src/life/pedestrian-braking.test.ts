import { tileToLngLat } from '../raster/geometry';
import { describe, expect, it, vi } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import {
  LifeWorld,
  type TileLife,
  type Mover,
  type Stall,
  type Gatherer,
  type WorldGroundGuard,
} from './simulate';
import { completeScenarioState, worldTiles } from './testing/scenarios';
import { expectCruising } from './testing/driving';
import { remoteGroundEvent } from './testing/processions';
import { FrameProfiler } from '../profile';
import { frameBetween } from './frames';
import type { PedestrianView } from './pedestrians';
import { FOLLOW, PEDESTRIAN, activityLevels, kinematicsOf, laneOffset } from './config';
import { VEHICLES } from './vehicles';
import { BODY_KIND, ON_FOOT, Occupancy, animalSize, bodiesOverlap, type Body } from './occupancy';
import {
  PedestrianCrossings,
  pedestrianLimit,
  pedestrianView,
  type PedestrianSegment,
  type PedestrianHold,
} from './pedestrians';
import { complete } from './cooperate';
import { TileLife as StandaloneLife } from './simulate';
import { EXTENT, metersPerUnit } from '../raster/geometry';
import { pedestrianWorld } from './testing/pedestrians';
import { dispatchFixture } from './testing/emergency-replay';
import { continuityMover } from './testing/continuity';

const tile = { z: 16, x: 55192, y: 30266 };
function ahead(
  view: PedestrianView,
  x: number,
  y: number,
  hx: number,
  hy: number,
  width: number,
  range: number,
) {
  return view.walkersAlong([{ x, y, hx, hy, length: range, ahead: 0, line: 0 }], width, range);
}
function population(tiles = [tile], profiled = false) {
  const builder = new LifeBuilder();
  builder.line(
    [
      { x: 0, y: 2000 },
      { x: 4095, y: 2000 },
    ],
    LifeLine.plaza,
  );
  const geo = builder.finish();
  const world = new LifeWorld(undefined, profiled ? new FrameProfiler(() => 0) : undefined);
  world.sync(tiles.map((tile) => ({ key: `${tile.z}/${tile.x}/${tile.y}`, tile, life: geo })));
  const lives = [...worldTiles(world).values()];
  for (const life of lives)
    life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  return { world, lives };
}
function person(life: TileLife, x = 1000): Mover {
  return {
    kind: 'person',
    line: 0,
    from: 0,
    dir: 1,
    d: x,
    x,
    y: 2000,
    hx: 1,
    hy: 0,
    speed: 0,
    pause: 100,
    rank: 0,
    paint: 0,
    lane: 0,
    group: [{ figure: 'adult', shirt: 3, umbrella: 0, canopy: 0, lateral: 0, back: 0, step: 0 }],
  };
}
function guard(world: LifeWorld) {
  return (world as unknown as { groundGuard(minimum: number): WorldGroundGuard }).groundGuard(0.9);
}
describe('live pedestrian readers', () => {
  it('clips a full straight query to rotated, scaled footprint boundaries', () => {
    for (const angle of [Math.PI / 4, -Math.PI / 3]) {
      const hx = Math.cos(angle),
        hy = Math.sin(angle),
        frame = { x: 100, y: -30, scale: 2 },
        occupied = new Occupancy();
      const body = (along: number, side: number, length = 1, width = 1): Body => ({
        x: frame.x + (along * hx - side * hy) * frame.scale,
        y: frame.y + (along * hy + side * hx) * frame.scale,
        hx,
        hy,
        length: length * frame.scale,
        width: width * frame.scale,
        kind: BODY_KIND.human,
      });
      occupied.set({}, [body(-20, 0), body(20, 25)]);
      const reader = pedestrianView(occupied, 0.9, frame);
      const path = [{ x: 0, y: 0, hx, hy, length: 30, ahead: 0, line: 0 }];
      expect(reader.walkersAlong(path, 1.2, 30)).toBe(Infinity);
      occupied.set({}, [body(31, 1.6, 4, 1)]);
      const scan = vi.spyOn(occupied, 'nearestInCorridor');
      expect(reader.walkersAlong(path, 1.2, 30)).toBeCloseTo(29);
      expect(scan).toHaveBeenCalledExactlyOnceWith(100, -30, hx, hy, 2.4, 60, ON_FOOT);
    }
  });
  it('preserves zero-length and sub-tolerance straight query behavior', () => {
    const occupied = new Occupancy();
    occupied.set({}, [{ x: 0, y: 0, hx: 1, hy: 0, length: 1, width: 1, kind: BODY_KIND.human }]);
    const reader = pedestrianView(occupied, 0.9);
    const path = [{ x: 0, y: 0, hx: 1, hy: 0, length: 1, ahead: 0, line: 0 }];
    expect(reader.walkersAlong(path, 1, 0)).toBe(0);
    expect(reader.walkersAlong(path, 1, 1e-8)).toBe(Infinity);
  });
  it('reuses prepared conversions across readers but converts mutable query geometry again', () => {
    const f = crossingFixture(),
      frame = { x: 10, y: 20, scale: 2 };
    const crossing = [...f.crossings.along(f.path, 1.2).keys()][0]!;
    const local = f.body(0, 3.5),
      owner = {},
      occupied = new Occupancy();
    const body = {
      ...local,
      x: frame.x + local.x * frame.scale,
      y: frame.y + local.y * frame.scale,
      length: local.length * frame.scale,
      width: local.width * frame.scale,
    };
    occupied.set(owner, [body]);
    const calls = vi.spyOn(occupied, 'someInArea');
    for (let i = 0; i < 2; i++) {
      const reader = pedestrianView(occupied, 0.9, frame);
      expect(
        reader.walkersInArea(crossing.polygon, (b) => b.x === local.x && b.width === local.width),
      ).toBe(true);
    }
    expect(calls.mock.calls[1]![0]).toBe(calls.mock.calls[0]![0]);
    const mutable = crossing.polygon.map((ring) => ring.map((p) => ({ ...p })));
    const reader = pedestrianView(occupied, 0.9, frame);
    expect(reader.walkersInArea(mutable)).toBe(true);
    for (const ring of mutable) for (const p of ring) p.x += 100;
    expect(reader.walkersInArea(mutable)).toBe(false);
    expect(calls.mock.calls[3]![0]).not.toBe(calls.mock.calls[2]![0]);
    body.x += 100 * frame.scale;
    occupied.set(owner, [body]);
    expect(reader.walkersInArea(crossing.polygon)).toBe(false);
  });
  it('queries distant humans once and retains footprint and bend intersections after live updates', () => {
    const occupied = new Occupancy(),
      view = pedestrianView(occupied, 0.9);
    const owner = {},
      body: Body = { x: 100, y: 100, hx: 1, hy: 0, length: 1, width: 1, kind: BODY_KIND.human };
    occupied.set(owner, [body]);
    const path: PedestrianSegment[] = [
      { x: 0, y: 0, hx: 1, hy: 0, length: 15, ahead: 0, line: 0 },
      { x: 15, y: 0, hx: 0, hy: 1, length: 15, ahead: 15, line: 0 },
    ];
    const regions = vi.spyOn(occupied, 'someInArea');
    expect(pedestrianLimit(view, path, 1.2, 4.4, 8, kinematicsOf('car'), 1, 0.1, 30)).toBe(8);
    expect(regions).toHaveBeenCalledTimes(1);
    body.x = 15;
    body.y = 5;
    occupied.set(owner, [body]);
    expect(view.walkersAlong(path, 1.2, 30)).toBeCloseTo(19.5);
    body.x = 32;
    body.y = 0;
    body.length = 8;
    occupied.set(owner, [body]);
    expect(view.walkersAlong([{ ...path[0]!, length: 30 }], 1.2, 30)).toBeCloseTo(28);
    occupied.delete(owner);
    expect(view.walkersAlong(path, 1.2, 30)).toBe(Infinity);
    expect(view.empty).toBe(true);
  });
  it('closes a lazy path once later chords cannot improve the nearest hit', () => {
    const occupied = new Occupancy();
    occupied.set({}, [{ x: 5, y: 0, hx: 1, hy: 0, length: 1, width: 1, kind: BODY_KIND.human }]);
    let consumed = 0,
      closed = false;
    function* path(): Generator<PedestrianSegment> {
      try {
        for (let i = 0; i < 30; i++) {
          consumed++;
          yield { x: i, y: 0, hx: 1, hy: 0, length: 1, ahead: i, line: 0 };
        }
      } finally {
        closed = true;
      }
    }
    expect(pedestrianView(occupied, 0.9).walkersAlong(path(), 1.2, 30)).toBeCloseTo(4.5);
    expect(consumed).toBe(6);
    expect(closed).toBe(true);
  });
  it.each([
    ['brakes for whoever is out', 0.4, 1, true],
    ["drives on past whoever isn't, as nobody sees them", 0.9, 1, false],
    ['drives on past whoever a lower quality leaves out', 0.4, 0.3, false],
    ['brakes for whoever a lower quality still draws', 0.1, 0.3, true],
  ])('%s, also where a city has emergency services', (_, rank, crowd, brakes) => {
    const { world, life, view } = dispatchFixture();
    const at = life.placeSeed({ ...continuityMover(life, 1700), vehicle: 'car' }, 1700 - 200)!;
    const car = { ...at, speed: 8 * life.perMeter, v: 8 * life.perMeter, rank: 0 };
    const stands = { ...person(life, car.x + 25 * life.perMeter), y: life.pose(car).y, rank };
    life.movers.push(car, stands);
    let slowest = Infinity;
    for (let i = 0; i < 180; i++) {
      const levels = { ...activityLevels(1), person: 0.5 };
      world.visible(18, levels, [0, 0], undefined, view.bounds, crowd);
      world.step(1 / 30, undefined, 18, view.bounds);
      slowest = Math.min(slowest, car.v / life.perMeter);
    }
    if (brakes) expect(slowest).toBeLessThan(3);
    else expect(slowest).toBeGreaterThan(6);
  });
  it('rewrites body tags in reused buffers and sees animals as well as people through both readers', () => {
    const {
      world,
      lives: [life],
    } = population();
    const human = person(life!),
      out: Body[] = [];
    for (const kind of ['cat', 'dog'] as const) {
      const animal = { ...human, kind, group: undefined };
      life!.movers.push(animal);
      expect(life!.groundBodies(animal, 0.9, out)[0]?.kind).toBe(BODY_KIND.animal);
      const local = (
        life as unknown as { standalonePedestrians(): PedestrianView }
      ).standalonePedestrians();
      for (const view of [guard(world).pedestrians(life!), local])
        expect(
          ahead(view, human.x / life!.perMeter - 10, human.y / life!.perMeter, 1, 0, 1, 30),
        ).toBeCloseTo(10 - Math.max(view.minimum, animalSize(kind).length) / 2);
      life!.movers.length = 0;
    }
    expect(life!.groundBodies(human, 0.9, out)[0]?.kind).toBe(BODY_KIND.human);
    const stall: Stall = {
      x: human.x,
      y: human.y,
      hx: 1,
      hy: 0,
      side: 1,
      rank: 0,
      paint: 0,
      shirt: 0,
    };
    expect(life!.groundBodies(stall, 0.9, out).map((b) => b.kind)).toEqual([
      BODY_KIND.fixed,
      BODY_KIND.human,
    ]);
    const gatherer: Gatherer = {
      x: human.x,
      y: human.y,
      hx: 1,
      hy: 0,
      speed: 0,
      pause: 100,
      rank: 0,
      place: 'bench',
      behavior: 'sit',
      cx: human.x,
      cy: human.y,
      inner: 0,
      outer: 0,
      tx: human.x,
      ty: human.y,
      walked: 0,
      walker: human.group![0]!,
      rx: 0,
      ry: 0,
      sign: 1,
    };
    expect(life!.groundBodies(gatherer, 0.9, out)[0]?.kind).toBe(BODY_KIND.human);
    life!.gatherers.push(gatherer);
    const local = (
      life as unknown as { standalonePedestrians(): PedestrianView }
    ).standalonePedestrians();
    for (const view of [guard(world).pedestrians(life!), local])
      expect(
        ahead(view, human.x / life!.perMeter - 10, human.y / life!.perMeter, 1, 0, 1, 30),
      ).toBeCloseTo(9.55);
  });
  it.each([false, true])(
    'exposes an ordinary attendant without collision footprints (remote event=%s)',
    (remoteEvent) => {
      const { world, life, car, human } = pedestrianWorld(-9.5);
      if (remoteEvent) {
        world.setProcessions([remoteGroundEvent]);
        world.setLive(remoteGroundEvent.id, 0.6, 'remote');
      }
      life.movers.splice(life.movers.indexOf(human), 1);
      const stall: Stall = {
        x: human.x + 1.3 * life.perMeter,
        y: human.y,
        hx: 0,
        hy: 1,
        side: 1,
        rank: 0,
        paint: 0,
        shirt: 0,
      };
      life.stalls.push(stall);
      expect(life.canIdle(stall)).toBe(true);
      const g = guard(world),
        view = g.pedestrians(life);
      const local = (
        life as unknown as { standalonePedestrians(): PedestrianView }
      ).standalonePedestrians();
      for (const reader of [view, local]) {
        expect(
          ahead(reader, human.x / life.perMeter - 10, human.y / life.perMeter, 1, 0, 0.1, 30),
        ).toBeCloseTo(9.5);
        expect(
          ahead(reader, stall.x / life.perMeter - 10, stall.y / life.perMeter - 1, 1, 0, 0.05, 30),
        ).toBe(Infinity);
      }
      // The original movement guard reserves the cart alone, so this legal attendant overlap stays legal.
      expect(g(life, human)).toBe(true);
      g.remove(human);
      const snapshot = structuredClone(stall);
      world.step(0.1, undefined, 18);
      expect(life.eventPopulation).toBe(0);
      expect(car.pedestrianHolds).toHaveLength(1);
      expect(car.v! / life.perMeter).toBeLessThan(8);
      expect(stall).toEqual(snapshot);
      g.remove(stall);
      expect(ahead(view, human.x / life.perMeter - 10, human.y / life.perMeter, 1, 0, 1, 30)).toBe(
        Infinity,
      );
      stall.open = false;
      expect(
        ahead(
          guard(world).pedestrians(life),
          human.x / life.perMeter - 10,
          human.y / life.perMeter,
          1,
          0,
          1,
          30,
        ),
      ).toBe(Infinity);
      expect(
        (life as unknown as { standalonePedestrians(): PedestrianView }).standalonePedestrians()
          .empty,
      ).toBe(true);
    },
  );
  it('reads a returning person when the world view starts empty', () => {
    const { world, life, car, human } = pedestrianWorld(3.5);
    let hidden = true;
    const visibility = vi
      .spyOn(life.scenes, 'hidden')
      .mockImplementation((m) => m === human && hidden);
    const scene = vi
      .spyOn(life.scenes, 'step')
      .mockImplementation((_, __, ___, ____, _____, accept) => {
        hidden = false;
        expect(accept!(human, { ...human })).toBe(true);
      });
    try {
      world.step(0.1, undefined, 18);
      expect(car.v! / life.perMeter).toBeLessThan(8);
    } finally {
      visibility.mockRestore();
      scene.mockRestore();
    }
  });
  for (const profiled of [false, true])
    it(`reads accepted positions and removal (profiled=${profiled})`, () => {
      const {
        world,
        lives: [life],
      } = population([tile], profiled);
      const m = person(life!);
      life!.movers.push(m);
      const g = guard(world),
        view = g.pedestrians(life!);
      const start = (m.x - 10 * life!.perMeter) / life!.perMeter;
      expect(view.minimum).toBe(0.9);
      expect(ahead(view, start, 2000 / life!.perMeter, 1, 0, 1, 30)).toBeCloseTo(9.55);
      const before = { ...m };
      m.x += 5 * life!.perMeter;
      m.d = m.x;
      expect(g(life!, m, before)).toBe(true);
      expect(ahead(view, start, 2000 / life!.perMeter, 1, 0, 1, 30)).toBeCloseTo(14.55);
      g.remove(m);
      expect(ahead(view, start, 2000 / life!.perMeter, 1, 0, 1, 30)).toBe(Infinity);
    });
  it('converts adjacent and mixed-zoom footprints to the querying tile metres', () => {
    for (const sourceTile of [tile, { z: 15, x: tile.x >> 1, y: tile.y >> 1 }]) {
      const targetTile = sourceTile.z === 16 ? { ...tile, x: tile.x + 1 } : tile;
      const {
        world,
        lives: [source, target],
      } = population([sourceTile, targetTile]);
      const m = person(target!, 5 * target!.perMeter);
      target!.movers.push(m);
      const f = frameBetween(targetTile, sourceTile);
      const cx = (f.x + m.x * f.scale) / source!.perMeter;
      const cy = (f.y + m.y * f.scale) / source!.perMeter;
      const sizeScale = (f.scale * target!.perMeter) / source!.perMeter;
      const view = guard(world).pedestrians(source!);
      expect(ahead(view, cx - 10, cy, 1, 0, 1, 30)).toBeCloseTo(10 - 0.45 * sizeScale, 6);
      let at = 0;
      expect(
        view.walkersInArea(
          [
            [
              { x: cx - 1, y: cy - 1 },
              { x: cx + 1, y: cy - 1 },
              { x: cx + 1, y: cy + 1 },
              { x: cx - 1, y: cy + 1 },
            ],
          ],
          (b) => {
            at = b.x;
            return true;
          },
        ),
      ).toBe(true);
      expect(at).toBeCloseTo(cx, 6);
    }
  });
  it('omits hidden people and bodies outside tile ownership', () => {
    const {
      world,
      lives: [life],
    } = population();
    life!.movers.push(person(life!), person(life!, -10));
    life!.scenes.hidden = () => true;
    expect(ahead(guard(world).pedestrians(life!), 0, 2000 / life!.perMeter, 1, 0, 1, 100)).toBe(
      Infinity,
    );
  });
  it('provides a standalone human reader and an empty fast path', () => {
    const {
      lives: [life],
    } = population();
    const read = () =>
      (life as unknown as { standalonePedestrians(): PedestrianView }).standalonePedestrians();
    expect(ahead(read(), 0, 2000 / life!.perMeter, 1, 0, 1, 200)).toBe(Infinity);
    const m = person(life!);
    life!.movers.push(m);
    expect(
      ahead(read(), m.x / life!.perMeter - 10, 2000 / life!.perMeter, 1, 0, 1, 30),
    ).toBeCloseTo(9.55);
    m.x += life!.perMeter;
    expect(
      ahead(read(), 1000 / life!.perMeter - 10, 2000 / life!.perMeter, 1, 0, 1, 30),
    ).toBeCloseTo(10.55);
  });
});

function brakingFixture(craft: 'car' | 'bus' = 'car', distance = 15) {
  const builder = new LifeBuilder();
  builder.line(
    [
      { x: 0, y: 2000 },
      { x: 4095, y: 2000 },
    ],
    LifeLine.roadMajor,
    14,
  );
  const world = new LifeWorld();
  world.sync([{ key: 'braking', tile, life: builder.finish() }]);
  const life = worldTiles(world).get('braking')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  const car: Mover = {
    ...person(life),
    kind: 'vehicle',
    vehicle: craft,
    paint: 0,
    lane: 0,
    group: undefined,
    pause: 0,
    speed: 8 * life.perMeter,
    v: 8 * life.perMeter,
  };
  const human = person(life, car.x + distance * life.perMeter);
  human.group![0]!.lateral = life.offsetOf(car);
  human.avoid = 0;
  life.movers.push(car, human);
  return { world, life, car, human };
}
describe('pedestrian braking targets', () => {
  for (const expired of [false, true])
    it(`bounds a slow straight courtesy path without losing its timer (expired=${expired})`, () => {
      const { world, life, car } = pedestrianWorld(-9.5);
      car.x = car.d = 2000 - 8 * life.perMeter;
      car.v = 0.3 * life.perMeter;
      world.step(0.1, undefined, 18);
      const first = car.pedestrianHolds?.[0];
      if (!first) throw new Error('Expected a crossing record');
      if (expired) car.pedestrianHolds = [{ ...first, elapsed: PEDESTRIAN.holdMax, expired: true }];
      const tracer = life as unknown as {
        pedestrianTarget(m: Mover, target: number, view: PedestrianView, dt: number): number;
        pedestrianSegments(m: Mover, range: number, physicalRange: number): PedestrianSegment[];
      };
      const paths = vi.spyOn(tracer, 'pedestrianSegments');
      tracer.pedestrianTarget(car, car.speed, guard(world).pedestrians(life), 0.1);
      expect(paths).toHaveBeenCalledOnce();
      const [, full, physical] = paths.mock.calls[0]!;
      expect(full).toBeGreaterThanOrEqual(physical);
      expect(full).toBeLessThan(PEDESTRIAN.maxRange);
      expect(car.pedestrianHolds?.[0]?.key).toBe(first.key);
      expect(car.pedestrianHolds?.[0]?.elapsed).toBeCloseTo(
        expired ? PEDESTRIAN.holdMax : first.elapsed + 0.1,
      );
      expect(car.pedestrianHolds?.[0]?.expired).toBe(expired);
    });
  it('retains detached straight paths across synchronous borrowed-buffer queries', () => {
    const { world, life, car } = brakingFixture();
    const tracer = life as unknown as {
      pedestrianPath(m: Mover, range: number): Generator<PedestrianSegment>;
      pedestrianTarget(m: Mover, target: number, view: PedestrianView, dt: number): number;
    };
    const path = [...tracer.pedestrianPath(car, 20)],
      saved = structuredClone(path),
      other = { ...car, x: car.x - life.perMeter, d: car.d - life.perMeter };
    const a = tracer.pedestrianPath(car, 20),
      first = a.next();
    if (first.done) throw new Error('Expected a straight segment');
    const retained = structuredClone(first.value);
    const view = guard(world).pedestrians(life);
    tracer.pedestrianTarget(car, car.speed, view, 0.1);
    tracer.pedestrianTarget(other, other.speed, view, 0.1);
    expect(path).toEqual(saved);
    expect(first.value).toEqual(retained);
    expect(a.next().done).toBe(true);
    expect([...tracer.pedestrianPath(other, 20)][0]).not.toBe(path[0]);
  });
  it('keeps unrelated crossings lazy while checking known exits and cleaning retained holds', () => {
    const setup = (onExit: boolean) => {
      const pm = 1 / metersPerUnit(tile),
        builder = new LifeBuilder();
      builder.line(
        [
          { x: 0, y: 2000 },
          { x: 2000, y: 2000 },
        ],
        LifeLine.roadMinor,
        6,
      );
      builder.line(
        [
          { x: 2000, y: 2000 },
          { x: 2000, y: 4000 },
        ],
        LifeLine.roadMinor,
        6,
      );
      builder.line(
        [
          { x: 0, y: 500 },
          { x: 4095, y: 500 },
        ],
        LifeLine.roadMinor,
        6,
      );
      const cx = onExit ? 2000 : 1000,
        cy = onExit ? 2000 + 10 * pm : 500;
      builder.area('crossing', [
        [
          { x: cx - (onExit ? 3 : 1.5) * pm, y: cy - (onExit ? 1.5 : 3) * pm },
          { x: cx + (onExit ? 3 : 1.5) * pm, y: cy - (onExit ? 1.5 : 3) * pm },
          { x: cx + (onExit ? 3 : 1.5) * pm, y: cy + (onExit ? 1.5 : 3) * pm },
          { x: cx - (onExit ? 3 : 1.5) * pm, y: cy + (onExit ? 1.5 : 3) * pm },
        ],
      ]);
      const life = new StandaloneLife(tile, builder.finish(), 1);
      const car: Mover = {
        ...person(life, 2000 - 5 * pm),
        kind: 'vehicle',
        vehicle: 'car',
        group: undefined,
        pause: 0,
        speed: 8 * pm,
        v: 8 * pm,
        next: 2,
      };
      const occupied = new Occupancy();
      occupied.set({}, [
        {
          x: (cx - 5.5 * pm) / pm,
          y: cy / pm,
          hx: 1,
          hy: 0,
          length: 0.9,
          width: 1,
          kind: BODY_KIND.human,
        },
      ]);
      const tracer = life as unknown as {
        pedestrianTarget(m: Mover, target: number, view: PedestrianView, dt: number): number;
        pedestrianPath(
          m: Mover,
          range: number,
          physicalRange: number,
        ): Generator<PedestrianSegment>;
        pedestrianSegments(m: Mover, range: number, physicalRange: number): PedestrianSegment[];
      };
      const original = tracer.pedestrianPath.bind(life);
      let consumed = 0;
      vi.spyOn(tracer, 'pedestrianPath').mockImplementation(function* (...args) {
        for (const p of original(...args)) {
          consumed++;
          yield p;
        }
      });
      const materialized = vi.spyOn(tracer, 'pedestrianSegments');
      const target = () =>
        tracer.pedestrianTarget(car, car.speed, pedestrianView(occupied, 0.9), 0.1);
      return {
        car,
        target,
        materialized,
        path: () => [...original(car, 30, 30)],
        consumed: () => consumed,
      };
    };
    const unrelated = setup(false);
    expect(unrelated.target()).toBe(unrelated.car.speed);
    expect(unrelated.consumed()).toBe(1);
    expect(unrelated.materialized).not.toHaveBeenCalled();
    for (const route of ['next', 'plan', 'linked'] as const) {
      const exit = setup(true);
      exit.car.next = undefined;
      if (route === 'next') exit.car.next = 2;
      else if (route === 'plan')
        exit.car.routing = {
          seed: 1,
          turns: 0,
          plan: { line: 0, dir: 1, vertex: 1, exit: 2, radius: 6 },
        };
      else exit.car.junctionRoute = { key: 'turn', exits: [2] };
      expect(exit.target()).toBeLessThan(exit.car.speed);
      expect(exit.car.pedestrianHolds).toHaveLength(1);
      expect(exit.materialized).toHaveBeenCalledTimes(1);
      expect(exit.consumed()).toBeGreaterThan(1);
      const key = exit.car.pedestrianHolds?.[0]?.key;
      exit.car.v = (0.3 * exit.car.speed) / 8;
      exit.target();
      expect(exit.materialized.mock.calls[1]?.[1]).toBe(PEDESTRIAN.maxRange);
      expect(exit.car.pedestrianHolds?.[0]?.key).toBe(key);
      const path = exit.path(),
        start = path[0]!,
        last = path[path.length - 1]!;
      expect(
        Math.hypot(
          last.x + last.hx * last.length - start.x,
          last.y + last.hy * last.length - start.y,
        ),
      ).toBeLessThan(last.ahead + last.length);
      exit.car.next = -1;
      exit.car.routing = undefined;
      exit.car.junctionRoute = undefined;
      exit.target();
      expect(exit.materialized).toHaveBeenCalledTimes(3);
      expect(exit.car.pedestrianHolds).toBeUndefined();
    }
  });
  for (const hz of [10, 30, 60, 120])
    it(`brakes gradually and preserves front clearance at ${hz} Hz`, () => {
      const { world, life, car, human } = brakingFixture();
      const speeds: number[] = [];
      let before = 8;
      for (let frame = 0; frame < hz * 6; frame++) {
        world.step(1 / hz, undefined, 18, undefined, undefined, undefined, 0.9);
        const v = car.v! / life.perMeter;
        expect(car.pedestrianHolds).toBeUndefined();
        expect(before - v).toBeLessThanOrEqual(kinematicsOf('car').maxBrake / hz + 1e-6);
        expect(bodiesOverlap(life.groundBodies(car)[0]!, life.groundBodies(human)[0]!, 0)).toBe(
          false,
        );
        speeds.push(v);
        before = v;
      }
      expect(car.v).toBe(0);
      expect(speeds.filter((v) => v > 0 && v < 7).length).toBeGreaterThan(3);
      const a = life.groundBodies(car)[0]!,
        b = life.groundBodies(human)[0]!;
      expect(b.x - b.length / 2 - a.x - a.length / 2).toBeGreaterThanOrEqual(FOLLOW.minGap - 1e-7);
      expect(life.motionStats.hardCaps).toBe(0);
    });
  it('keeps a stopped bus from accelerating into its front stopping gap', () => {
    const { world, car } = brakingFixture('bus', VEHICLES.bus.length / 2 + 0.45 + FOLLOW.minGap);
    car.v = 0;
    const start = car.x;
    for (let frame = 0; frame < 120; frame++) world.step(1 / 30, undefined, 18);
    expect(car.x).toBe(start);
    expect(car.v).toBe(0);
  });
  it('ignores a human beside the lane but sees a group member in it', () => {
    const miss = brakingFixture();
    miss.human.avoid! += 3;
    miss.world.step(0.1, undefined, 18);
    expectCruising(miss.car.v!, miss.car.speed);
    const hit = brakingFixture('car', 10);
    hit.human.avoid! += 3;
    hit.human.group!.push({ ...hit.human.group![0]!, lateral: hit.human.group![0]!.lateral - 3 });
    hit.world.step(0.1, undefined, 18);
    expect(hit.car.v!).toBeLessThan(miss.car.v! - 0.4 * hit.life.perMeter);
  });
  it('retains curb-service identity while predicting the actual lane path', () => {
    const { life, car } = brakingFixture();
    const original = structuredClone(car);
    life.scenes.services.set(car, {
      site: {
        x: car.x,
        y: car.y,
        hx: car.hx,
        hy: car.hy,
        kind: 'stop',
        modes: 0,
        covered: false,
        queue: [],
        capacity: 1,
        road: car.line,
        roadWidth: 14,
        direction: car.dir,
      },
      time: 10,
      boarded: 0,
      arriving: false,
    });
    const curbScene = vi.spyOn(life.scenes, 'curbSite').mockReturnValue(car);
    const offset = vi
      .spyOn(life.scenes, 'offsetAt')
      .mockImplementation((owner, at, normal, curb) =>
        owner === car
          ? normal +
            (curb - normal) * Math.max(0, 1 - Math.abs(at.x - car.x) / (20 * life.perMeter))
          : normal,
      );
    const currentOffset = vi
      .spyOn(life.scenes, 'offset')
      .mockImplementation((owner, normal, curb) =>
        life.scenes.offsetAt(owner, owner, normal, curb),
      );
    try {
      const path = [
        ...(
          life as unknown as {
            pedestrianPath(m: Mover, range: number): Iterable<PedestrianSegment>;
          }
        ).pedestrianPath(car, 10),
      ];
      const pose = life.pose(car);
      expect(path[0]!.y * life.perMeter).toBeCloseTo(pose.y);
      expect(path[0]!.hy).toBeLessThan(0);
      expect(car).toEqual(original);
    } finally {
      offset.mockRestore();
      currentOffset.mockRestore();
      curbScene.mockRestore();
      life.scenes.services.delete(car);
    }
  });
  it('queries the known curved exit using actual lane poses without changing routing', () => {
    const builder = new LifeBuilder();
    builder.line(
      [
        { x: 0, y: 2000 },
        { x: 2000, y: 2000 },
      ],
      LifeLine.roadMinor,
      6,
    );
    builder.line(
      [
        { x: 2000, y: 2000 },
        { x: 2000, y: 4000 },
      ],
      LifeLine.roadMinor,
      6,
    );
    const world = new LifeWorld();
    world.sync([{ key: 'curve', tile, life: builder.finish() }]);
    const life = worldTiles(world).get('curve')!;
    life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
    const car: Mover = {
      ...person(life, 2000 - 5 * life.perMeter),
      kind: 'vehicle',
      vehicle: 'car',
      lane: 0,
      paint: 0,
      pause: 0,
      group: undefined,
      speed: 8 * life.perMeter,
      v: 8 * life.perMeter,
      next: 2,
    };
    const original = structuredClone(car);
    const tracer = life as unknown as {
      pedestrianPath(m: Mover, range: number, physicalRange?: number): Iterable<PedestrianSegment>;
    };
    const path = [...tracer.pedestrianPath(car, 20)];
    const other = { ...car, d: car.d - life.perMeter, x: car.x - life.perMeter };
    const expectedOther = [...tracer.pedestrianPath(other, 20)];
    const a = tracer.pedestrianPath(car, 20)[Symbol.iterator]();
    const first = a.next();
    if (first.done) throw new Error('Expected a curved lookahead segment');
    expect([...tracer.pedestrianPath(other, 20)]).toEqual(expectedOther);
    const rest: PedestrianSegment[] = [];
    for (let step = a.next(); !step.done; step = a.next()) rest.push(step.value);
    expect([first.value, ...rest]).toEqual(path);
    const uncached = vi.spyOn(life.scenes, 'curbSite').mockReturnValue(car);
    const unchangedOffset = vi
      .spyOn(life.scenes, 'offsetAt')
      .mockImplementation((_, __, normal) => normal);
    try {
      expect(path).toEqual([...tracer.pedestrianPath(car, 20)]);
    } finally {
      uncached.mockRestore();
      unchangedOffset.mockRestore();
    }
    expect(path.some((p) => p.line === 1)).toBe(true);
    expect(path.some((p) => p.hx > 0.1 && p.hy > 0.1)).toBe(true);
    const queries = (input: Iterable<PedestrianSegment>, range: number) => {
      const calls: number[][] = [];
      const occupied = new Occupancy(),
        start = path[0]!;
      // A nearby footprint behind the path keeps the real candidate query active without a hit.
      occupied.set({}, [
        {
          x: start.x - 5,
          y: start.y - 5,
          hx: 1,
          hy: 0,
          length: 1,
          width: 1,
          kind: BODY_KIND.human,
        },
      ]);
      function* observed() {
        for (const p of input) {
          if (p.ahead < range - 1e-7)
            calls.push([p.x, p.y, p.hx, p.hy, 1.2, Math.min(p.length, range - p.ahead)]);
          yield p;
        }
      }
      pedestrianLimit(
        pedestrianView(occupied, 0.9),
        observed(),
        1.2,
        4.4,
        car.speed,
        kinematicsOf('car'),
        life.perMeter,
        1 / 30,
        range,
      );
      expect(calls.length).toBeGreaterThan(1);
      return calls;
    };
    for (const range of [8.37, 14.73])
      expect(queries(tracer.pedestrianPath(car, 30, range), range)).toEqual(
        queries(tracer.pedestrianPath(car, range), range),
      );
    const p = path.find((p) => p.ahead > 8)!;
    const human = person(life);
    human.x = p.x * life.perMeter;
    human.y = p.y * life.perMeter;
    life.movers.push(car, human);
    const target = pedestrianLimit(
      guard(world).pedestrians(life),
      path,
      1.2,
      4.4,
      car.speed,
      kinematicsOf('car'),
      life.perMeter,
      1 / 30,
      20,
    );
    expect(target).toBeLessThan(car.speed);
    expect(car).toEqual(original);
    const stopped = life as unknown as {
      pedestrianSegments(m: Mover, range: number, physicalRange: number): PedestrianSegment[];
    };
    car.v = 0;
    expect(stopped.pedestrianSegments(car, 20, 20)).toEqual(path);
    const cached = stopped.pedestrianSegments(car, 20, 20);
    const unrelated = vi.spyOn(life.scenes, 'hasCurbScenes', 'get').mockReturnValue(true);
    try {
      expect(stopped.pedestrianSegments(car, 20, 20)).toBe(cached);
    } finally {
      unrelated.mockRestore();
    }
    // A stopped vehicle can receive a new committed exit without moving.
    car.next = -1;
    expect(stopped.pedestrianSegments(car, 20, 20)).toEqual([...tracer.pedestrianPath(car, 20)]);
    expect(stopped.pedestrianSegments(car, 20, 20).every((p) => p.line === 0)).toBe(true);
    car.junctionRoute = { key: 'turn', exits: [2] };
    expect(stopped.pedestrianSegments(car, 20, 20).some((p) => p.line === 1)).toBe(true);
    car.junctionRoute = { key: 'turn', exits: [] };
    expect(stopped.pedestrianSegments(car, 20, 20).every((p) => p.line === 0)).toBe(true);
  });
});

describe('retained pedestrian query geometry', () => {
  function retained() {
    const pm = 1 / metersPerUnit(tile),
      builder = new LifeBuilder();
    const x = 1000 + 60 * pm;
    builder.line(
      [
        { x: 1000, y: 2048 },
        { x, y: 2048 },
      ],
      LifeLine.roadMajor,
      14,
    );
    builder.line(
      [
        { x, y: 2048 - 100 * pm },
        { x, y: 2048 },
        { x, y: 2048 + 100 * pm },
      ],
      LifeLine.roadMajor,
      14,
    );
    const life = new StandaloneLife(tile, builder.finish(), 42);
    life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
    life.scenes.sites.length = 0;
    const cx = life.geo.coords[2]!;
    const car: Mover = {
      ...person(life),
      kind: 'vehicle',
      vehicle: 'car',
      group: undefined,
      d: cx - 1000,
      x: cx,
      y: 2048,
      hx: 1,
      hy: 0,
      pause: 0,
      speed: 5 * pm,
      v: 0,
      next: 2,
      curveLengthM: 10,
      curveCorner: { x: cx, y: 2048 },
    };
    const tracer = life as unknown as {
      pedestrianPath(m: Mover, range: number): Iterable<PedestrianSegment>;
      pedestrianSegments(m: Mover, range: number, physicalRange: number): PedestrianSegment[];
    };
    return { life, car, tracer, pm };
  }
  it('keeps shortened curve variants out of the permanent terrain cache', () => {
    const { life, car } = retained();
    life.setLaneTerrain({ near: () => true, hits: () => false });
    const cache = life as unknown as {
      clearCorners: Map<string, unknown>;
      transientCorners: WeakMap<Mover, unknown>;
    };
    for (let i = 0; i < 100; i++) {
      car.curveLengthM = 10 - i * 0.05;
      const before = { ...car };
      life.pose(before, undefined, car);
      expect(cache.transientCorners.has(car)).toBe(true);
      expect(cache.transientCorners.has(before)).toBe(false);
    }
    expect(cache.clearCorners.size).toBe(0);
    car.curveLengthM = undefined;
    life.pose(car);
    expect(cache.clearCorners.size).toBeGreaterThan(0);
  });
  it('starts at the actual shortened pose and invalidates warm stopped paths without cursor movement', () => {
    const { life, car, tracer, pm } = retained();
    const before = structuredClone(car);
    const cached = tracer.pedestrianSegments(car, 15, 15);
    car.curveLengthM = 6;
    const changed = tracer.pedestrianSegments(car, 15, 15);
    const cold = [...tracer.pedestrianPath(car, 15)],
      pose = life.pose(car);
    expect(changed).not.toEqual(cached);
    expect(changed).toEqual(cold);
    expect(changed[0]!.x).toBeCloseTo(pose.x / pm, 10);
    expect(changed[0]!.y).toBeCloseTo(pose.y / pm, 10);
    expect(changed.some((p) => p.line === 1)).toBe(true);
    expect(car).toEqual({ ...before, curveLengthM: 6 });
    expect(tracer.pedestrianSegments(car, 15, 15)).toBe(changed);
  });
  it('copies interior entry geometry, invalidates in-place changes and clears scratch for another mover', () => {
    const { life, car, tracer, pm } = retained();
    car.line = 1;
    car.from = 3;
    car.d = 0.2 * pm;
    car.y += car.d;
    car.hx = 0;
    car.hy = 1;
    car.came = 1;
    car.next = undefined;
    car.curveLengthM = 6;
    car.entered = { vertex: 3, x: 1000, y: 2048, offset: 3 };
    const cached = tracer.pedestrianSegments(car, 15, 15);
    car.entered.offset = 2;
    const changed = tracer.pedestrianSegments(car, 15, 15),
      pose = life.pose(car);
    expect(changed).not.toEqual(cached);
    expect(changed).toEqual([...tracer.pedestrianPath(car, 15)]);
    expect(changed[0]!.x).toBeCloseTo(pose.x / pm, 10);
    expect(changed[0]!.y).toBeCloseTo(pose.y / pm, 10);
    const ordinary = {
      ...car,
      curveLengthM: undefined,
      curveCorner: undefined,
      entered: undefined,
    };
    const original = structuredClone(ordinary);
    const afterReuse = [...tracer.pedestrianPath(ordinary, 15)];
    const other = retained();
    expect(afterReuse).toEqual([...other.tracer.pedestrianPath(ordinary, 15)]);
    expect(ordinary).toEqual(original);
  });
});

function crossingFixture(angle = 0, reverse = false, signal = false) {
  const pm = 1 / metersPerUnit(tile),
    cx = 2000,
    cy = 2000;
  const hx = Math.cos(angle),
    hy = Math.sin(angle);
  const point = (x: number, y: number) => ({
    x: cx + (x * hx - y * hy) * pm,
    y: cy + (x * hy + y * hx) * pm,
  });
  const builder = new LifeBuilder();
  builder.line([point(-80, 0), point(80, 0)], LifeLine.roadMajor, 14);
  // The mapped walking path is much longer than the stripe.
  builder.line([point(0, -40), point(0, 40)], LifeLine.path, 3);
  builder.area('crossing', [[point(-1.5, -7), point(1.5, -7), point(1.5, 7), point(-1.5, 7)]]);
  if (signal) {
    builder.signal(point(-10, 0), 8, 90, 0, true);
    builder.controlledCrossing({
      id: 'crossing',
      anchor: point(0, 0),
      bearing: 90,
      width: 14,
      lineId: 42,
      controller: {
        id: 'signal',
        at: tileToLngLat(tile, point(-10, 0)),
        seed: 7,
        midBlock: false,
        walk: 'b',
      },
    });
  }
  const geo = builder.finish(),
    life = new StandaloneLife(tile, geo, 1);
  const crossings = new PedestrianCrossings(tile, pm);
  complete(crossings.prepare(geo, life.signals));
  const p = point(reverse ? 15 : -15, reverse ? -3.5 : 3.5);
  const path: PedestrianSegment[] = [
    {
      x: p.x / pm,
      y: p.y / pm,
      hx: reverse ? -hx : hx,
      hy: reverse ? -hy : hy,
      length: 30,
      ahead: 0,
      line: 0,
    },
  ];
  const occupied = new Occupancy(),
    view = pedestrianView(occupied, 0.9);
  const body = (x: number, y: number, dx = 0, dy = 1): Body => {
    const p = point(x, y);
    return {
      x: p.x / pm,
      y: p.y / pm,
      hx: dx * hx - dy * hy,
      hy: dx * hy + dy * hx,
      length: 0.9,
      width: 1,
      kind: BODY_KIND.human,
    };
  };
  const limit = (holds?: readonly PedestrianHold[], dt = 0.1) =>
    crossings.limit(view, path, 1.2, 4.4, 30, 8 * pm, kinematicsOf('car'), dt, holds);
  return { pm, crossings, path, occupied, view, body, limit };
}
describe('unsignalised pedestrian crossings', () => {
  it('skips courtesy only for clearing identities, preserving timers and physical lane braking', () => {
    const f = crossingFixture(),
      owner = {},
      crossing = [...f.crossings.along(f.path, 1.2).keys()][0]!;
    f.occupied.set(owner, [f.body(0, -5)]);
    const limit = (keys: ReadonlySet<string>, holds?: readonly PedestrianHold[]) =>
      f.crossings.limit(
        f.view,
        f.path,
        1.2,
        4.4,
        30,
        8 * f.pm,
        kinematicsOf('car'),
        0.1,
        holds,
        8,
        keys,
      );
    const unrelated = limit(new Set(['another crossing']));
    expect(unrelated.target).toBeLessThan(8 * f.pm);
    const clearing = limit(new Set([crossing.identity.key]), unrelated.holds);
    expect(clearing.target).toBe(8 * f.pm);
    expect(clearing.holds?.[0]).toMatchObject({ elapsed: 0.2, expired: false, committed: false });
    f.occupied.set(owner, [f.body(0, 3.5)]);
    const physical = limit(new Set([crossing.identity.key]), clearing.holds);
    f.path[0]!.x += 5;
    expect(
      pedestrianLimit(
        f.view,
        f.path,
        1.2,
        4.4,
        physical.target,
        kinematicsOf('car'),
        f.pm,
        0.1,
        30,
      ),
    ).toBeLessThan(physical.target);
    expect(limit(new Set(), physical.holds).target).toBeLessThan(8 * f.pm);
  });
  for (const expired of [false, true])
    it(`retains a real crossing timer through an adjacent-tile handover (expired=${expired})`, () => {
      const right = { ...tile, x: tile.x + 1 },
        pm = 1 / metersPerUnit(tile);
      const geometry = (cx: number) => {
        const b = new LifeBuilder();
        b.line(
          [
            { x: 0, y: 2000 },
            { x: EXTENT, y: 2000 },
          ],
          LifeLine.roadMajor,
          14,
        );
        b.line(
          [
            { x: cx, y: 2000 - 40 * pm },
            { x: cx, y: 2000 + 40 * pm },
          ],
          LifeLine.path,
          3,
        );
        b.area('crossing', [
          [
            { x: cx - 1.5 * pm, y: 2000 - 7 * pm },
            { x: cx + 1.5 * pm, y: 2000 - 7 * pm },
            { x: cx + 1.5 * pm, y: 2000 + 7 * pm },
            { x: cx - 1.5 * pm, y: 2000 + 7 * pm },
          ],
        ]);
        return b.finish();
      };
      const world = new LifeWorld();
      world.sync([
        { key: 'left', tile, life: geometry(EXTENT) },
        { key: 'right', tile: right, life: geometry(0) },
      ]);
      const lives = worldTiles(world),
        left = lives.get('left')!,
        incoming = lives.get('right')!;
      for (const life of [left, incoming]) {
        life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
        life.scenes.sites.length = 0;
      }
      const car: Mover = {
        ...person(left, EXTENT - pm),
        kind: 'vehicle',
        vehicle: 'car',
        group: undefined,
        pause: 0,
        speed: 8 * pm,
        v: 3 * pm,
      };
      const human: Mover = {
        ...person(incoming, 0.2 * pm),
        line: 1,
        from: 2,
        d: 30.5 * pm,
        y: 2000 - 9.5 * pm,
        hx: 0,
        hy: 1,
      };
      left.movers.push(car);
      incoming.movers.push(human);
      world.step(0.1, undefined, 18);
      const first = car.pedestrianHolds?.[0];
      expect(first).toBeDefined();
      if (!first) throw new Error('Expected a real crossing hold');
      expect(first.committed).toBe(true);
      if (expired) car.pedestrianHolds = [{ ...first, elapsed: PEDESTRIAN.holdMax, expired: true }];
      let previous = car.pedestrianHolds![0]!.elapsed;
      for (let frame = 0; frame < 20 && !incoming.movers.includes(car); frame++) {
        world.step(0.1, undefined, 18);
        expect(car.pedestrianHolds?.[0]?.key).toBe(first.key);
        expect(car.pedestrianHolds?.[0]?.elapsed).toBeCloseTo(
          expired ? PEDESTRIAN.holdMax : previous + 0.1,
        );
        expect(car.pedestrianHolds?.[0]?.expired).toBe(expired);
        previous = car.pedestrianHolds![0]!.elapsed;
      }
      expect(incoming.movers).toContain(car);
      expect(left.movers).not.toContain(car);
      world.step(0.1, undefined, 18);
      expect(car.pedestrianHolds?.[0]?.key).toBe(first.key);
      expect(car.pedestrianHolds?.[0]?.elapsed).toBeCloseTo(
        expired ? PEDESTRIAN.holdMax : previous + 0.1,
      );
      expect(car.pedestrianHolds?.[0]?.expired).toBe(expired);
    });
  for (const angle of [0, Math.PI / 4])
    it(`shares actual curb entrances across overlapping roads at ${angle} radians`, () => {
      const pm = 1 / metersPerUnit(tile),
        hx = Math.cos(angle),
        hy = Math.sin(angle);
      const point = (x: number, y: number) => ({
        x: 2000 + (x * hx - y * hy) * pm,
        y: 2000 + (x * hy + y * hx) * pm,
      });
      const builder = new LifeBuilder();
      builder.line([point(0, 0), point(100, 0)], LifeLine.roadMajor, 14);
      builder.line([point(50, -20), point(50, 30)], LifeLine.roadMinor, 6);
      builder.area('crossing', [[point(47, 3.5), point(53, 3.5), point(53, 6.5), point(47, 6.5)]]);
      const life = new StandaloneLife(tile, builder.finish(), 1),
        crossings = new PedestrianCrossings(tile, pm);
      complete(crossings.prepare(life.geo, life.signals));
      const start = point(35, 5.25);
      const path: PedestrianSegment[] = [
        {
          x: start.x / pm,
          y: start.y / pm,
          hx,
          hy,
          ahead: 0,
          length: 30,
          line: 0,
        },
      ];
      const main = [...crossings.along(path, 1.2).keys()][0]!;
      const sideStart = point(48.5, -10);
      const side = [
        ...crossings
          .along(
            [
              {
                x: sideStart.x / pm,
                y: sideStart.y / pm,
                hx: -hy,
                hy: hx,
                ahead: 0,
                length: 30,
                line: 1,
              },
            ],
            1.2,
          )
          .keys(),
      ][0]!;
      expect(main.body).toBe(side.body);
      expect(main.entrances).toBe(side.entrances);
      expect(main.entranceAreas).toBe(side.entranceAreas);
      expect(main.identity).toBe(side.identity);
      for (const at of [point(46, 5), point(54, 5)])
        expect(
          main.entrances.some((p) => Math.hypot(p.x - at.x / pm, p.y - at.y / pm) < 1e-6),
        ).toBe(true);
      const occupied = new Occupancy();
      const set = (x: number, y: number, dx: number, dy: number) => {
        const at = point(x, y);
        occupied.set(occupied, [
          {
            x: at.x / pm,
            y: at.y / pm,
            hx: dx * hx - dy * hy,
            hy: dx * hy + dy * hx,
            length: 0.9,
            width: 1,
            kind: BODY_KIND.human,
          },
        ]);
      };
      const limit = () =>
        crossings.limit(
          pedestrianView(occupied, 0.9),
          path,
          1.2,
          4.4,
          30,
          8 * pm,
          kinematicsOf('car'),
          0.1,
        );
      set(46, 5, 1, 0);
      expect(limit().holds).toHaveLength(1);
      expect(limit().target).toBeLessThan(8 * pm);
      set(50, 2.5, 0, 1);
      expect(limit().holds).toBeUndefined();
      expect(limit().target).toBe(8 * pm);
    });
  it('keeps yielding inside the stopping margin after a leader clears', () => {
    const { world, life, car } = pedestrianWorld(-9.5);
    // The front is 1 m before the stripes, inside the 1.5 m desired stopping margin.
    car.x = car.d = 2000 - 4.7 * life.perMeter;
    car.v = 0;
    const leader = {
      ...car,
      x: car.x + (4.4 + FOLLOW.minGap) * life.perMeter,
      d: car.d + (4.4 + FOLLOW.minGap) * life.perMeter,
      speed: 0,
      pause: 100,
    };
    life.movers.push(leader);
    const start = car.x;
    world.step(0.1, undefined, 18);
    expect(car.v).toBe(0);
    expect(car.pedestrianHolds?.[0]?.committed).toBe(false);
    life.movers.splice(life.movers.indexOf(leader), 1);
    for (let i = 0; i < 20; i++) {
      world.step(0.1, undefined, 18);
      expect(car.v).toBe(0);
      expect(car.x).toBeCloseTo(start);
      expect(car.pedestrianHolds?.[0]?.committed).toBe(false);
    }
    expect(life.motionStats.hardCaps).toBe(0);
  });
  for (const [centre, speed] of [
    [0, 3],
    [-3.2, 3],
    [-6, 8],
  ] as const)
    it(`clears a late crossing arrival from ${centre} m at ${speed} m/s`, () => {
      const { world, life, car } = pedestrianWorld(-9.5);
      car.x = car.d = 2000 + centre * life.perMeter;
      car.v = speed * life.perMeter;
      const start = car.x;
      world.step(0.1, undefined, 18);
      expect(car.pedestrianHolds?.[0]?.committed).toBe(true);
      const record = car.pedestrianHolds![0]!;
      for (let i = 0; i < 40; i++) {
        const previous = car.v / life.perMeter;
        world.step(0.1, undefined, 18);
        expect(car.v / life.perMeter).toBeGreaterThan(0);
        expect(Math.abs(car.v / life.perMeter - previous)).toBeLessThanOrEqual(
          kinematicsOf('car').maxBrake * 0.1 + 1e-6,
        );
        if (car.pedestrianHolds) expect(car.pedestrianHolds[0]?.committed).toBe(true);
      }
      expect(record.committed).toBe(true);
      expect(car.x).toBeGreaterThan(start + 10 * life.perMeter);
      expect(car.pedestrianHolds).toBeUndefined();
      expect(life.motionStats.hardCaps).toBe(0);
    });
  it('keeps lane braking active for a committed crossing', () => {
    const f = crossingFixture();
    f.path[0]!.x += 12;
    f.occupied.set({}, [f.body(0, -9.5), f.body(10, 3.5)]);
    const crossing = f.limit();
    expect(crossing.holds?.[0]?.committed).toBe(true);
    expect(crossing.target).toBe(8 * f.pm);
    expect(
      pedestrianLimit(
        f.view,
        f.path,
        1.2,
        4.4,
        crossing.target,
        kinematicsOf('car'),
        f.pm,
        0.1,
        30,
      ),
    ).toBeLessThan(crossing.target);
  });
  it('matches direct and indexed road associations for rotated and reverse lookahead', () => {
    const pm = 1 / metersPerUnit(tile),
      angle = Math.PI / 4,
      hx = Math.cos(angle),
      hy = Math.sin(angle);
    const point = (x: number, y: number) => ({
      x: 2000 + (x * hx - y * hy) * pm,
      y: 2000 + (x * hy + y * hx) * pm,
    });
    const prepare = (count: number) => {
      const builder = new LifeBuilder();
      builder.line([point(-80, 0), point(160, 0)], LifeLine.roadMajor, 14);
      for (let i = 0; i < count; i++) {
        const x = i < 8 ? -40 + i * 10 : 100 + (i - 8) * 10;
        builder.area('crossing', [
          [point(x - 1.5, -7), point(x + 1.5, -7), point(x + 1.5, 7), point(x - 1.5, 7)],
        ]);
      }
      const geo = builder.finish(),
        life = new StandaloneLife(tile, geo, 1),
        crossings = new PedestrianCrossings(tile, pm);
      complete(crossings.prepare(geo, life.signals));
      return crossings;
    };
    const direct = prepare(8),
      indexed = prepare(10);
    for (const reverse of [false, true]) {
      const at = point(reverse ? 0 : -30, reverse ? -3.5 : 3.5);
      const path: PedestrianSegment[] = [
        {
          x: at.x / pm,
          y: at.y / pm,
          hx: reverse ? -hx : hx,
          hy: reverse ? -hy : hy,
          ahead: 0,
          length: 30,
          line: 0,
        },
      ];
      const values = (crossings: PedestrianCrossings) =>
        [...crossings.along(path, 1.2)]
          .map(([c, distance]) => ({ key: c.identity.key, distance }))
          .sort((a, b) => a.key.localeCompare(b.key));
      const expected = values(direct),
        actual = values(indexed);
      expect(expected.length).toBeGreaterThan(0);
      expect(actual).toEqual(expected);
    }
  });
  it('skips signal-associated entrance holds while still braking for a person in the lane', () => {
    const f = crossingFixture(0, false, true);
    expect(f.crossings.along(f.path, 1.2).size).toBe(0);
    f.path[0]!.x += 5;
    f.occupied.set({}, [f.body(0, 3.5)]);
    expect(
      pedestrianLimit(f.view, f.path, 1.2, 4.4, 8 * f.pm, kinematicsOf('car'), f.pm, 0.1, 30),
    ).toBeLessThan(8 * f.pm);
  });
  it('retains active records through real zoom adoption', () => {
    const { world, entry, car } = pedestrianWorld();
    world.step(0.1, undefined, 18);
    const saved = structuredClone(car.pedestrianHolds);
    const child = { z: tile.z + 1, x: tile.x * 2, y: tile.y * 2 },
      f = frameBetween(tile, child);
    const coords = entry.life.coords.map((value, i) => (i % 2 ? f.y : f.x) + value * f.scale);
    const areas = entry.life.areas?.map((a) => ({
      ...a,
      rings: a.rings.map((ring) =>
        ring.map((p) => ({ x: f.x + p.x * f.scale, y: f.y + p.y * f.scale })),
      ),
    }));
    world.sync([{ key: 'child-crossing', tile: child, life: { ...entry.life, coords, areas } }]);
    expect(worldTiles(world).get('child-crossing')!.movers).toContain(car);
    expect(car.pedestrianHolds).toEqual(saved);
    world.step(0.1, undefined, 18);
    expect(car.pedestrianHolds?.[0]?.elapsed).toBe(0.2);
    expect(car.pedestrianHolds?.[0]?.key).toBe(saved?.[0]?.key);
  });
  for (const hz of [30, 60, 120])
    it(`replays complete braking and expired hold state at ${hz} Hz`, () => {
      const a = pedestrianWorld(1.75),
        b = pedestrianWorld(1.75);
      for (let i = 0; i < 21 * hz; i++) {
        for (const f of [a, b])
          f.world.step(1 / hz, undefined, 18, undefined, undefined, undefined, 0.9);
      }
      expect(a.car.pedestrianHolds?.[0]?.expired).toBe(true);
      expect(completeScenarioState(a.world)).toEqual(completeScenarioState(b.world));
    });
  it('releases an off-lane curb hold after twenty active seconds', () => {
    const { world, car } = pedestrianWorld(-9.5);
    for (let i = 0; i < 199; i++) world.step(0.1, undefined, 18);
    expect(car.v).toBe(0);
    const x = car.x;
    for (let i = 0; i < 3; i++) world.step(0.1, undefined, 18);
    expect(car.pedestrianHolds?.[0]?.expired).toBe(true);
    expect(car.x).toBeGreaterThan(x);
  });
  it('stops the bumper before the edge for a far-side blocker and resumes when clear', () => {
    const { world, life, car, human } = pedestrianWorld();
    for (let i = 0; i < 60; i++)
      world.step(0.1, undefined, 18, undefined, undefined, undefined, 0.9);
    const front = life.groundBodies(car)[0]!;
    expect(2000 / life.perMeter - 1.5 - front.x - front.length / 2).toBeGreaterThanOrEqual(
      FOLLOW.minGap - 1e-6,
    );
    expect(car.v).toBe(0);
    expect(car.pedestrianHolds?.[0]?.elapsed).toBeCloseTo(6);
    life.movers.splice(life.movers.indexOf(human), 1);
    for (let i = 0; i < 100; i++) world.step(0.1, undefined, 18);
    expect(car.x).toBeGreaterThan(2000 + 10 * life.perMeter);
    expect(car.pedestrianHolds).toBeUndefined();
  });
  it('retains the physical stopping gap and bounded braking after an in-lane hold expires', () => {
    const { world, life, car, human } = pedestrianWorld(laneOffset(14, VEHICLES.car.width, 0));
    let afterHold = 0;
    for (let i = 0; i < 240; i++) {
      const velocity = (car.v ?? car.speed) / life.perMeter;
      world.step(0.1, undefined, 18, undefined, undefined, undefined, 0.9);
      expect((car.v ?? 0) / life.perMeter).toBeGreaterThanOrEqual(
        Math.max(0, velocity - kinematicsOf('car').maxBrake * 0.1) - 1e-6,
      );
      if (i === 199) afterHold = car.x;
      expect(bodiesOverlap(life.groundBodies(car)[0]!, life.groundBodies(human)[0]!, 0)).toBe(
        false,
      );
    }
    expect(car.pedestrianHolds?.[0]).toMatchObject({ expired: true, elapsed: 20 });
    expect(car.x).toBeGreaterThan(afterHold);
    expect(car.x).toBeLessThan(human.x);
    const body = life.groundBodies(human)[0]!;
    const gap =
      (human.x - car.x) / life.perMeter -
      (Math.abs(body.hx) * body.length + Math.abs(body.hy) * body.width) / (2 * life.perMeter) -
      VEHICLES.car.length / 2;
    expect(gap).toBeGreaterThanOrEqual(FOLLOW.minGap - 0.01);
    expect(life.motionStats.hardCaps).toBe(0);
  });
  it('freezes active hold time during inspection and retirement', () => {
    const { world, entry, car } = pedestrianWorld();
    world.step(0.1, undefined, 18);
    const saved = structuredClone(car.pedestrianHolds);
    (world as unknown as { inspection: { owner: object } }).inspection = { owner: car };
    for (let i = 0; i < 20; i++) world.step(0.1, undefined, 18);
    expect(car.pedestrianHolds).toEqual(saved);
    (world as unknown as { inspection: undefined }).inspection = undefined;
    world.sync([]);
    for (let i = 0; i < 20; i++) world.step(0.1);
    world.sync([entry]);
    expect(car.pedestrianHolds).toEqual(saved);
    world.step(0.1, undefined, 18);
    expect(car.pedestrianHolds?.[0]?.elapsed).toBe(0.2);
  });
  for (const [angle, reverse] of [
    [0, false],
    [0, true],
    [Math.PI / 3, false],
  ] as const)
    it(`derives stripe edges and curb entrances at ${angle}, reverse=${reverse}`, () => {
      const f = crossingFixture(angle, reverse);
      const matches = [...f.crossings.along(f.path, 1.2)];
      expect(matches).toHaveLength(1);
      const [crossing, edge] = matches[0]!;
      expect(edge).toBeCloseTo(13.5, 3);
      expect(
        Math.hypot(
          crossing.entrances[0].x - crossing.entrances[1].x,
          crossing.entrances[0].y - crossing.entrances[1].y,
        ),
      ).toBeCloseTo(16, 3);
      f.occupied.set({}, [f.body(0, reverse ? 5 : -5)]);
      const held = f.limit();
      expect(held.target / f.pm).toBeLessThan(8);
      expect(held.holds?.[0]?.elapsed).toBe(0.1);
    });
  it('holds for inward curb arrivals, misses distant or outward humans, and releases immediately', () => {
    const f = crossingFixture(),
      owner = {};
    f.occupied.set(owner, [f.body(0, -9.5)]);
    const held = f.limit();
    const saved = structuredClone(held);
    expect(held.holds).toHaveLength(1);
    const shortened = f.crossings.limit(
      f.view,
      f.path,
      1.2,
      4.4,
      5,
      8 * f.pm,
      kinematicsOf('car'),
      0.1,
      held.holds,
    );
    expect(shortened.holds?.[0]?.elapsed).toBe(0.2);
    expect(held).toEqual(saved);
    f.occupied.set(owner, [f.body(0, -9.5, 0, -1)]);
    const released = f.limit(held.holds);
    expect(released.target / f.pm).toBe(8);
    expect(released.holds?.[0]?.elapsed).toBe(0.1);
    f.occupied.set(owner, [f.body(0, -10.1)]);
    expect(f.limit().holds).toBeUndefined();
    f.occupied.set(owner, [f.body(0, -9.5)]);
    expect(f.limit(released.holds).holds?.[0]?.elapsed).toBe(0.2);
  });
  it('latches courtesy expiry while retaining physical lane braking and abandons an unused route', () => {
    const f = crossingFixture(),
      owner = {};
    f.occupied.set(owner, [f.body(0, 3.5)]);
    let result = f.limit();
    for (let i = 1; i < 210; i++) result = f.limit(result.holds);
    expect(result.holds?.[0]).toMatchObject({ expired: true, elapsed: PEDESTRIAN.holdMax });
    expect(result.target / f.pm).toBe(8);
    expect(ahead(f.view, f.path[0]!.x, f.path[0]!.y, 1, 0, 1.2, 30)).toBeCloseTo(14.5, 3);
    f.path[0]!.x += 5;
    expect(
      pedestrianLimit(f.view, f.path, 1.2, 4.4, result.target, kinematicsOf('car'), f.pm, 0.1, 30),
    ).toBeLessThan(result.target);
    f.occupied.set(owner, [f.body(-5, 3.5)]);
    expect(ahead(f.view, f.path[0]!.x, f.path[0]!.y, 1, 0, 1.2, 30)).toBeCloseTo(4.5, 3);
    f.path[0]!.line = 1;
    expect(f.limit(result.holds).holds).toBeUndefined();
  });
  it('preserves the timer across an equivalent geographic index at another zoom', () => {
    const f = crossingFixture();
    f.occupied.set({}, [f.body(0, -9.5)]);
    const first = f.limit();
    const coarse = { z: tile.z - 1, x: tile.x >> 1, y: tile.y >> 1 };
    const frame = frameBetween(tile, coarse),
      pm = 1 / metersPerUnit(coarse);
    const crossing = [...f.crossings.along(f.path, 1.2).keys()][0]!;
    const builder = new LifeBuilder();
    const convert = (p: { x: number; y: number }) => ({
      x: frame.x + p.x * f.pm * frame.scale,
      y: frame.y + p.y * f.pm * frame.scale,
    });
    const p = f.path[0]!;
    builder.line(
      [convert(p), convert({ x: p.x + p.hx * 30, y: p.y + p.hy * 30 })],
      LifeLine.roadMajor,
      14,
    );
    builder.area(
      'crossing',
      crossing.polygon.map((ring) => ring.map(convert)),
    );
    const geo = builder.finish(),
      life = new StandaloneLife(coarse, geo, 1),
      index = new PedestrianCrossings(coarse, pm);
    complete(index.prepare(geo, life.signals));
    const at = convert(p),
      path = [{ ...p, x: at.x / pm, y: at.y / pm }];
    const body = f.body(0, -9.5),
      b = convert(body),
      occupied = new Occupancy();
    occupied.set({}, [{ ...body, x: b.x / pm, y: b.y / pm }]);
    const result = index.limit(
      pedestrianView(occupied, 0.9),
      path,
      1.2,
      4.4,
      30,
      8 * pm,
      kinematicsOf('car'),
      0.1,
      first.holds,
    );
    expect(result.holds?.[0]?.key).toBe(first.holds?.[0]?.key);
    expect(result.holds?.[0]?.elapsed).toBe(0.2);
  });
});

describe('pedestrian lookahead through directed interior road entries', () => {
  it.each([
    { sourceDir: 1, targetDir: 1 },
    { sourceDir: 1, targetDir: -1 },
    { sourceDir: -1, targetDir: 1 },
    { sourceDir: -1, targetDir: -1 },
  ] as const)(
    'follows the actual entry from $sourceDir to $targetDir without mutation',
    ({ sourceDir, targetDir }) => {
      const pm = 1 / metersPerUnit(tile),
        builder = new LifeBuilder();
      const junction = { x: 1000, y: 2048 },
        previous = { x: 1000 - 30 * pm, y: 2048 };
      builder.line(
        sourceDir === 1 ? [previous, junction] : [junction, previous],
        LifeLine.roadMajor,
        14,
      );
      builder.line(
        [
          { x: junction.x, y: junction.y - 50 * pm },
          junction,
          { x: junction.x, y: junction.y + 50 * pm },
        ],
        LifeLine.roadMajor,
        14,
      );
      const life = new StandaloneLife(tile, builder.finish(), 42);
      life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
      life.scenes.sites.length = 0;
      const from = sourceDir === 1 ? 0 : 1,
        endpoint = from + sourceDir;
      const car: Mover = {
        ...person(life),
        kind: 'vehicle',
        vehicle: 'car',
        group: undefined,
        from,
        dir: sourceDir,
        d: Math.abs(life.geo.coords[endpoint * 2]! - life.geo.coords[from * 2]!) - pm,
        x: life.geo.coords[endpoint * 2]! - pm,
        y: junction.y,
        hx: 1,
        hy: 0,
        speed: 5 * pm,
        v: 0,
        pause: 0,
        next: targetDir === 1 ? 2 : 3,
      };
      const tracer = life as unknown as {
        pedestrianPath(m: Mover, range: number): Iterable<PedestrianSegment>;
        pedestrianSegments(m: Mover, range: number, physicalRange: number): PedestrianSegment[];
        advance(m: Mover, distance: number): number;
        rng(): number;
        walkerRng(): number;
        routeRng(): number;
      };
      const original = structuredClone(car);
      const randomSpies = ['rng', 'walkerRng', 'routeRng'].map((key) =>
        vi.spyOn(tracer, key as 'rng' | 'walkerRng' | 'routeRng'),
      );
      const path = [...tracer.pedestrianPath(car, 15)];
      expect(tracer.pedestrianSegments(car, 15, 15)).toEqual(path);
      expect(tracer.pedestrianSegments(car, 15, 15)).toEqual(path);
      expect(car).toEqual(original);
      for (const spy of randomSpies) {
        expect(spy).not.toHaveBeenCalled();
        spy.mockRestore();
      }
      const pose = life.pose(car);
      expect(path[0]!.x).toBeCloseTo(pose.x / pm, 10);
      expect(path[0]!.y).toBeCloseTo(pose.y / pm, 10);
      expect(path.some((p) => p.line === 1)).toBe(true);
      expect(path.every((p) => Object.values(p).every(Number.isFinite))).toBe(true);
      expect(path.every((p) => p.hy * targetDir >= -1e-6)).toBe(true);
      const moved = structuredClone(car);
      tracer.advance(moved, 2 * pm);
      expect(moved.line).toBe(1);
      expect(moved.from).toBe(3);
      expect(moved.dir).toBe(targetDir);
      expect(moved.entered).toMatchObject({
        vertex: 3,
        x: life.geo.coords[from * 2]!,
        y: life.geo.coords[from * 2 + 1]!,
      });
      expect(life.pose(moved).hy * targetDir).toBeGreaterThan(0);
    },
  );
});
