import type { CameraState } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { followable } from '../follow';
import { metersPerCssPx } from '../grid';
import { BirdPose } from '../life/birds';
import { drawSeedOf } from '../life/exhaust';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import type * as AvatarModule from './avatar';
import { stepAvatar } from './avatar';
import { createPlayFrame } from './frame';
import { PlaySession, SESSION } from './session';
import { NO_STEER, type PlayGround, type PlayKind, type PlaySteer } from './types';

const ground = vi.hoisted(() => ({
  ready: vi.fn<PlayGround['ready']>(() => true),
  blocked: vi.fn<PlayGround['blocked']>(() => false),
  onStreet: vi.fn<PlayGround['onStreet']>(() => true),
  nearestLane: vi.fn<PlayGround['nearestLane']>(() => undefined),
  refresh: vi.fn(),
}));
vi.mock('./ground', () => ({ createPlayGround: () => ground }));
vi.mock('./avatar', async (load) => {
  const actual = await load<typeof AvatarModule>();
  return { ...actual, stepAvatar: vi.fn(actual.stepAvatar) };
});

const limits = { bounds: [123, 13, 124, 14] as [number, number, number, number], minZoom: 15 };
/** Straight on: they start out facing north, up the screen. */
const AHEAD: PlaySteer = { x: 0, y: 1, by: 'wheel', fast: false };
const home: CameraState = { lng: 123.2, lat: 13.6, zoom: 20.5 };
const meters = createPlayFrame(home.lng, home.lat);

let now = 0,
  camera = home,
  wet = 0;
const onPerch = vi.fn(),
  onCall = vi.fn();
const begin = (kind: PlayKind, from: Partial<CameraState> = {}, width = 1280) => {
  camera = { ...home, ...from };
  return new PlaySession(kind, camera, now, {
    bounds: limits.bounds,
    maxZoom: 21,
    size: () => ({ width, height: 800 }),
    wet: () => wet,
    tiles: () => [],
    onPerch,
    onCall,
  });
};
/** As the frame loop does, at 60 fps. */
const play = (session: PlaySession, seconds: number, agents: VisibleAgent[] = []) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    now += 1000 / 60;
    session.step(now, camera, agents);
    camera = session.follow(now, camera, 1);
  }
};
/** How far from the middle of the view they are, CSS px east and south. */
const offset = ({ agent }: PlaySession) => {
  const at = meters.toMeters(agent!.lng, agent!.lat),
    middle = meters.toMeters(camera.lng, camera.lat),
    px = metersPerCssPx(camera);
  return [(at.x - middle.x) / px, (at.y - middle.y) / px] as const;
};

beforeEach(() => {
  now = 1000;
  wet = 0;
  vi.clearAllMocks();
  ground.ready.mockReturnValue(true);
  ground.blocked.mockReturnValue(false);
  ground.nearestLane.mockReturnValue(undefined);
});

describe('who they are', () => {
  it.each(['person', 'car', 'bird'] as const)(
    'draws a %s that nobody can be mistaken for',
    (kind) => {
      const session = begin(kind);
      expect(session.agent).toBeUndefined();
      play(session, 0.1);
      const agent = session.agent!;
      expect(agent.you).toBe(true);
      expect(agent.inspectionId).toBeUndefined();
      // Below all that the simulation gives out.
      expect(agent.drawSeed).toBeLessThan(-0x1000000);
      expect(drawSeedOf(1, 1)).toBeGreaterThanOrEqual(-0x1000000);
      expect(followable({ ...agent, inspectionId: 1 })).toBe(false);
      expect([agent.lng, agent.lat]).toEqual([
        expect.closeTo(home.lng, 5),
        expect.closeTo(home.lat, 5),
      ]);
      expect(session.state).toEqual({ kind, perched: false });
    },
  );

  it('walks with a gait, and stands with its feet together', () => {
    const session = begin('person');
    play(session, 0.1);
    expect(session.agent!.people).toMatchObject([{ figure: 'adult', flap: 0 }]);
    session.steer(AHEAD, camera);
    const flaps = new Set<number>();
    let changes = 0,
      last = 0;
    for (let i = 0; i < 60; i++) {
      play(session, 1 / 60);
      const { flap } = session.agent!.people![0]!;
      flaps.add(flap);
      changes += +(flap !== last);
      last = flap;
    }
    expect(flaps).toEqual(new Set([0, 1, 2, 3]));
    // Two looks a step, and never more steps than eyes can follow.
    expect(changes).toBeLessThanOrEqual(2 * SESSION.stepsPerS + 2);
    session.steer(NO_STEER, camera);
    play(session, 1);
    expect(session.agent!.people![0]!.flap).toBe(0);
  });

  it('shows the brakes of the car, and beats the wings of the bird', () => {
    const car = begin('car');
    car.steer(AHEAD, camera);
    play(car, 2);
    expect(car.agent).toMatchObject({ kind: 'vehicle', vehicle: 'car' });
    expect(car.agent!.lamps).toBeUndefined();
    car.steer({ ...AHEAD, y: -1 }, camera);
    play(car, 0.1);
    expect(car.agent!.lamps).toEqual({ kind: 'brake' });
    const bird = begin('bird');
    const poses = new Set<number>();
    for (let i = 0; i < 60; i++) {
      play(bird, 1 / 30);
      poses.add(bird.agent!.bird!.pose);
    }
    expect(poses).toEqual(new Set([BirdPose.spread, BirdPose.raised]));
  });

  it('goes last among the frame, which it leaves alone', () => {
    const session = begin('person');
    const others: VisibleAgent[] = [{ kind: 'cat', lng: 0, lat: 0, flap: 0 }];
    expect(session.among(others)).toBe(others);
    play(session, 0.1);
    const all = session.among(others);
    expect(all).toEqual([others[0], session.agent]);
    expect(others).toHaveLength(1);
    // Nobody has moved: the picture of them is good as it is.
    play(session, 0.1);
    expect(session.among(others)).toBe(all);
    expect(session.shown(all)).toBe(all);
    // A step or two is drawn at once, but doesn't put everybody else on the map again.
    session.steer(AHEAD, camera);
    play(session, 0.2);
    expect(session.among(others)).toBe(all);
    expect(session.shown(all)).toEqual([others[0], session.agent]);
    expect(all[1]).not.toBe(session.agent);
    expect(session.among([...others])[1]).toBe(session.agent);
    play(session, 1);
    expect(session.among(others)[1]).toBe(session.agent);
  });
});

describe('their place on the ground', () => {
  it('waits for the map under them, and lets a bird go at once', () => {
    ground.ready.mockReturnValue(false);
    const bird = begin('bird');
    play(bird, 0.05);
    expect(bird.agent).toBeDefined();
    const session = begin('person');
    session.steer(AHEAD, camera);
    play(session, 2);
    expect(session.agent).toBeUndefined();
    expect(session.presence).toBeUndefined();
    ground.ready.mockReturnValue(true);
    play(session, 0.05);
    expect(session.agent).toBeDefined();
    expect(session.presence).toMatchObject({ kind: 'person', calls: 0 });
  });

  it('goes without it after five seconds, and looks again when it comes', () => {
    ground.ready.mockReturnValue(false);
    const session = begin('person');
    play(session, SESSION.waitS - 0.2);
    expect(session.agent).toBeUndefined();
    play(session, 0.4);
    expect(session.agent).toBeDefined();
    // It was a house, up to ten meters east.
    ground.ready.mockReturnValue(true);
    ground.blocked.mockImplementation((body) => body.x < 10);
    play(session, 0.05);
    expect(meters.toMeters(session.agent!.lng, session.agent!.lat).x).toBeGreaterThanOrEqual(10);
  });

  it('puts a car in the nearest lane, facing along it', () => {
    ground.nearestLane.mockReturnValue({ x: 30, y: 20, hx: -1, hy: 0 });
    const session = begin('car');
    play(session, 0.05);
    const at = meters.toMeters(session.agent!.lng, session.agent!.lat);
    expect(at.x).toBeCloseTo(30, 1);
    expect(at.y).toBeCloseTo(20, 1);
    expect(session.presence!.heading).toEqual([-1, 0]);
  });

  it('moves out of what another year has built over them, and only then', () => {
    const session = begin('person');
    play(session, 0.1);
    const before = session.agent!;
    session.resettle();
    play(session, 0.1);
    expect(session.agent).toBe(before);
    ground.blocked.mockImplementation((body) => Math.abs(body.x) < 6);
    session.resettle();
    play(session, 0.1);
    const { x } = meters.toMeters(session.agent!.lng, session.agent!.lat);
    expect(Math.abs(x)).toBeGreaterThanOrEqual(6);
  });

  it('moves out of what turns up around them: another year while they were away, or a late tile', () => {
    const session = begin('person');
    play(session, 0.1);
    // The ground still has the year before while the visitor looks elsewhere.
    session.look();
    camera = { ...camera, lng: camera.lng + 0.001 };
    play(session, 0.1);
    session.resettle();
    play(session, 0.1);
    ground.blocked.mockImplementation((body) => Math.abs(body.x) < 6);
    session.steer({ ...AHEAD, y: 0.01 }, camera);
    play(session, 3);
    const place = () => Math.abs(meters.toMeters(session.agent!.lng, session.agent!.lat).x);
    expect(place()).toBeGreaterThanOrEqual(6);
    ground.ready.mockReturnValue(false);
    play(session, 0.1);
    ground.blocked.mockImplementation((body) => Math.abs(body.x) < 12);
    ground.ready.mockReturnValue(true);
    play(session, 0.1);
    expect(place()).toBeGreaterThanOrEqual(12);
  });

  it('stays where it is as someone else', () => {
    const session = begin('person');
    session.steer(AHEAD, camera);
    play(session, 2);
    const { lat } = session.agent!;
    session.become('bird', camera);
    expect(session.state).toEqual({ kind: 'bird', perched: false });
    play(session, 1 / 60);
    expect(session.agent!.lat).toBeCloseTo(lat, 5);
    expect(session.agent!.kind).toBe('bird');
  });

  it('leaves the ground alone while the visitor looks far away', () => {
    const session = begin('person');
    play(session, 0.1);
    session.look();
    camera = { ...camera, lng: camera.lng + 0.01 };
    ground.refresh.mockClear();
    play(session, 0.2);
    expect(ground.refresh).not.toHaveBeenCalled();
    session.steer(AHEAD, camera);
    play(session, 3);
    expect(ground.refresh).toHaveBeenCalled();
  });
});

describe('the way they head, which a view turns to', () => {
  it('is north at first, and goes round with them', () => {
    const session = begin('person');
    expect(session.heading).toBeUndefined();
    play(session, 0.1);
    expect(session.heading).toBeCloseTo(0);
    session.steer({ ...AHEAD, x: 1, y: 0 }, camera);
    play(session, 0.4);
    const right = session.heading!;
    expect(right).toBeGreaterThan(0.3);
    expect(right).toBeLessThan(2);
    // Stepping back, they face where they faced.
    session.steer({ ...AHEAD, y: -1 }, camera);
    play(session, 1);
    expect(session.heading! - right).toBeGreaterThanOrEqual(0);
    expect(session.heading! - right).toBeLessThan(0.3);
  });

  it('rests while the visitor looks around, and under a bird that circles', () => {
    const session = begin('bird');
    play(session, 0.5);
    expect(session.heading).toBeUndefined();
    session.steer(AHEAD, camera);
    play(session, 0.5);
    expect(session.heading).toBeDefined();
    session.look();
    expect(session.heading).toBeUndefined();
    session.steer(NO_STEER, camera);
    session.steer(AHEAD, camera);
    expect(session.heading).toBeDefined();
    session.act();
    play(session, 2);
    expect(session.state.perched).toBe(true);
    expect(session.heading).toBeDefined();
  });
});

describe('the camera', () => {
  it('keeps them in the middle, and rests when they do', () => {
    const session = begin('person');
    session.steer(AHEAD, camera);
    play(session, 3);
    expect(camera.lat).toBeGreaterThan(home.lat);
    expect(Math.hypot(...offset(session))).toBeLessThan(4);
    session.steer(NO_STEER, camera);
    play(session, 2);
    const rested = camera;
    play(session, 1);
    expect(camera).toBe(rested);
  });

  it('looks ahead of whoever is fast', () => {
    const session = begin('car', { zoom: 19.4 });
    session.steer(AHEAD, camera);
    play(session, 4);
    const { heading, speed } = session.presence!;
    const [x, y] = offset(session);
    const behind = -(x * heading[0] + y * heading[1]) * metersPerCssPx(camera);
    expect(speed).toBeGreaterThan(8);
    expect(behind).toBeCloseTo(speed * SESSION.aheadS.car, 0);
  });

  it('keeps whoever is fast in view, however close', () => {
    const session = begin('car', { zoom: 21 }, 390);
    session.steer({ ...AHEAD, fast: true }, camera);
    play(session, 5);
    expect(session.presence!.speed).toBeGreaterThan(18);
    expect(Math.hypot(...offset(session))).toBeLessThan(0.3 * 390);
  });

  it('rests over a bird that circles', () => {
    const session = begin('bird');
    play(session, 4);
    const { lng, lat } = camera;
    const from = session.agent!;
    play(session, 3);
    expect([camera.lng, camera.lat]).toEqual([expect.closeTo(lng, 6), expect.closeTo(lat, 6)]);
    expect([session.agent!.lng, session.agent!.lat]).not.toEqual([
      expect.closeTo(from.lng, 5),
      expect.closeTo(from.lat, 5),
    ]);
  });

  it('keeps a bird that circles in view, however close', () => {
    const session = begin('bird', { zoom: 21 }, 360);
    play(session, 4);
    let furthest = 0;
    // More than once around.
    for (let i = 0; i < 12 * 60; i++) {
      play(session, 1 / 60);
      furthest = Math.max(furthest, Math.hypot(...offset(session)));
    }
    expect(furthest).toBeLessThan(0.3 * 360);
  });

  it('comes closer from far out in about a second and a half, without a jump', () => {
    const session = begin('person', { zoom: 15 });
    const zooms = [camera.zoom];
    for (let i = 0; i < 108; i++) {
      play(session, 1 / 60);
      zooms.push(camera.zoom);
    }
    expect(Math.max(...zooms.map((zoom, i) => zoom - (zooms[i - 1] ?? zoom)))).toBeLessThan(0.25);
    expect(camera.zoom).toBe(SESSION.zoom.person);
    expect(Math.hypot(...offset(session))).toBeLessThan(2);
  });

  it('stays further out for whoever is fast on a narrow view', () => {
    const zoomOf = (kind: PlayKind, width: number) => {
      play(begin(kind, { zoom: 18 }, width), 3);
      return camera.zoom;
    };
    for (const kind of ['car', 'bird'] as const)
      expect(zoomOf(kind, 390)).toBeLessThan(zoomOf(kind, 1280));
    expect(zoomOf('person', 390)).toBe(zoomOf('person', 1280));
  });

  it('keeps a closer view, and the zoom that the visitor chose', () => {
    const session = begin('car', { zoom: 20.5 });
    play(session, 2);
    expect(camera.zoom).toBe(20.5);
    camera = { ...camera, zoom: session.zoom(camera, -0.4, { ...limits, maxZoom: 21 }) };
    expect(camera.zoom).toBeCloseTo(20.1);
    session.become('bird', camera);
    play(session, 2);
    expect(camera.zoom).toBeCloseTo(20.1);
    // Too far out to make out somebody on foot.
    session.become('person', camera);
    play(session, 2);
    expect(camera.zoom).toBe(SESSION.zoom.person);
  });

  it('lets the visitor zoom only as far out as they can still be seen', () => {
    const within = { ...limits, maxZoom: 21 };
    expect(begin('person').zoom(camera, -9, within)).toBe(SESSION.minZoom.person);
    expect(begin('bird').zoom(camera, -9, within)).toBe(SESSION.minZoom.bird);
    expect(begin('bird').zoom(camera, 9, within)).toBe(21);
    // On its way in, the visitor changes where it goes to.
    const session = begin('person', { zoom: 15 });
    play(session, 0.2);
    expect(session.zoom(camera, 0.5, within)).toBe(camera.zoom);
    play(session, 2.5);
    expect(camera.zoom).toBeCloseTo(SESSION.zoom.person + 0.5);
  });

  it('is the visitor’s while they look around, until they steer', () => {
    const session = begin('person');
    play(session, 0.5);
    session.look();
    const there = (camera = { ...camera, lng: camera.lng + 0.0005 });
    play(session, 0.5);
    expect(camera).toBe(there);
    expect(session.steer(NO_STEER, camera)).toBe(false);
    expect(session.steer(AHEAD, camera)).toBe(true);
    expect(session.looking).toBe(false);
    play(session, 1 / 60);
    expect(there.lng - camera.lng).toBeLessThan(0.0001);
    play(session, 2);
    expect(Math.hypot(...offset(session))).toBeLessThan(4);
  });
});

describe('what they do', () => {
  it('waves, one more call each time, but not over and over', () => {
    const session = begin('person');
    session.act();
    expect(onCall).not.toHaveBeenCalled();
    play(session, 0.1);
    session.act();
    session.act();
    expect(onCall).toHaveBeenCalledExactlyOnceWith(session.agent);
    expect(session.agent!.people![0]!.pose).toBe('hail');
    expect(session.presence!.calls).toBe(1);
    play(session, 0.4);
    session.act();
    expect(session.presence!.calls).toBe(2);
    play(session, SESSION.waveS + 0.1);
    expect(session.agent!.people![0]!.pose).toBeUndefined();
    expect(onPerch).not.toHaveBeenCalled();
  });

  it('keeps its legs while it waves on the move', () => {
    const session = begin('person');
    session.steer(AHEAD, camera);
    play(session, 1);
    session.act();
    const poses = new Set<string | undefined>();
    for (let i = 0; i < 60; i++) {
      play(session, 1 / 60);
      poses.add(session.agent!.people![0]!.pose);
    }
    expect(poses).toEqual(new Set([undefined, 'hail']));
  });

  it('throws up spray behind it on a wet street', () => {
    const session = begin('car');
    session.steer(AHEAD, camera);
    play(session, 2);
    expect(session.agent!.speed).toBeUndefined();
    wet = 1;
    play(session, 0.1);
    expect(session.agent!.speed).toBeGreaterThan(5);
    session.steer(NO_STEER, camera);
    play(session, 6);
    expect(session.agent!.speed).toBeUndefined();
  });

  it('honks, and flashes its lamps', () => {
    const session = begin('car');
    play(session, 0.1);
    session.act();
    expect(session.presence).toMatchObject({ kind: 'car', calls: 1 });
    expect(onCall).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ vehicle: 'car' }));
    expect(session.agent!.lamps).toEqual({ kind: 'hazard', on: true });
    play(session, SESSION.againS + 0.1);
    expect(session.agent!.lamps).toBeUndefined();
  });

  it('lands while it is steered, and takes off once it is steered again', () => {
    const session = begin('bird');
    session.steer(AHEAD, camera);
    play(session, 1);
    session.act();
    play(session, 1);
    // As a thumb slides on the pad.
    session.steer({ ...AHEAD, x: 0.6, y: 0.4 }, camera);
    play(session, 1);
    expect(session.state.perched).toBe(true);
    expect(session.agent!.bird!.pose).toBe(BirdPose.perched);
    expect(onPerch).toHaveBeenCalledOnce();
    session.steer(NO_STEER, camera);
    session.steer(AHEAD, camera);
    play(session, 0.1);
    expect(session.state.perched).toBe(false);
  });

  it('sits down and takes off, by itself or as it is steered', () => {
    const session = begin('bird');
    play(session, 1);
    session.act();
    expect(session.state.perched).toBe(true);
    expect(onPerch).toHaveBeenCalledOnce();
    expect(onCall).not.toHaveBeenCalled();
    // Its wings fold once it stands.
    expect(session.agent!.bird!.pose).not.toBe(BirdPose.perched);
    play(session, 1);
    expect(session.agent!.bird!.pose).toBe(BirdPose.perched);
    const { lng } = session.agent!;
    play(session, 1);
    expect(session.agent!.lng).toBe(lng);
    session.act();
    expect(session.state.perched).toBe(false);
    expect(onCall).toHaveBeenCalledOnce();
    play(session, 1);
    session.act();
    session.steer(AHEAD, camera);
    play(session, 0.1);
    expect(session.state.perched).toBe(false);
    expect(onPerch).toHaveBeenCalledTimes(4);
    expect(onCall).toHaveBeenCalledTimes(2);
    expect(session.presence!.calls).toBe(0);
  });

  it('is the city’s pointer on the ground, and nobody’s in the air', () => {
    const session = begin('person');
    play(session, 0.1);
    expect(session.pointer).toEqual([session.agent!.lng, session.agent!.lat]);
    session.become('bird', camera);
    play(session, 0.1);
    expect(session.pointer).toBeUndefined();
  });

  it('knows a tap on itself', () => {
    const session = begin('car');
    const at = (x: number, y: number) => session.covers(meters.toLngLat({ x, y }), 0.5);
    expect(at(0, 0)).toBe(false);
    ground.nearestLane.mockReturnValue({ x: 0, y: 0, hx: 1, hy: 0 });
    play(session, 0.05);
    expect(at(2.5, 0)).toBe(true);
    expect(at(0, 2.5)).toBe(false);
    expect(at(4, 0)).toBe(false);
  });
});

it('gets as far, and stays as still in the view, however uneven the frames are', () => {
  const walk = (gaps: number[]) => {
    const session = begin('person');
    play(session, 0.1);
    session.steer(AHEAD, camera);
    play(session, 2);
    const from = session.agent!.lat;
    const places: number[] = [];
    for (let passed = 0, i = 0; passed < 2999; i++) {
      const gap = gaps[i % gaps.length]!;
      passed += gap;
      session.step((now += gap), camera, []);
      camera = session.follow(now, camera, 1);
      places.push(offset(session)[1]);
    }
    return { far: session.agent!.lat - from, sways: Math.max(...places) - Math.min(...places) };
  };
  const even = walk([1000 / 60]);
  for (const gaps of [[10, 40], [250], [100, 20, 180]]) {
    const uneven = walk(gaps);
    expect(uneven.far / even.far).toBeCloseTo(1, 1);
    expect(uneven.sways).toBeLessThan(1);
  }
});

describe('who is in the way', () => {
  const near = (x: number, y: number, more: Partial<VisibleAgent>): VisibleAgent => {
    const [lng, lat] = meters.toLngLat({ x, y });
    return { kind: 'person', lng, lat, ahead: meters.toLngLat({ x: x + 1, y }), flap: 0, ...more };
  };
  const look = { figure: 'adult', paint: 0, flap: 0 } as const;

  it('is whoever stands or moves on the ground nearby', () => {
    const session = begin('person');
    play(session, 0.05, [
      near(5, 0, { kind: 'vehicle', vehicle: 'jeepney', parked: true }),
      near(0, 10, {
        people: [
          { ...look, lateral: 0, back: 0 },
          { ...look, lateral: 1, back: 2 },
        ],
      }),
      near(-8, 0, { vehicle: 'cart', people: [{ ...look, lateral: 1.2, back: 0 }] }),
      near(0, -9, { kind: 'dog' }),
      near(7, 7, { kind: 'bird' }),
      near(7, 8, { kind: 'boat', vehicle: 'banca', aboard: true }),
      near(7, 9, { prop: 'ball' }),
      near(200, 0, {}),
    ]);
    const { neighbors } = vi.mocked(stepAvatar).mock.calls.at(-1)![2];
    const [length, width] = [VEHICLES.jeepney.length, VEHICLES.jeepney.width];
    expect(neighbors.map(({ kind }) => kind)).toEqual([
      'vehicle',
      'person',
      'person',
      'vehicle',
      'person',
      'animal',
    ]);
    const bodies = neighbors.map(({ body }) => body);
    const apart = (i: number, x: number, y: number) =>
      Math.hypot(bodies[i]!.x - x, bodies[i]!.y - y);
    expect(apart(0, 5, 0)).toBeLessThan(0.01);
    expect(bodies[0]).toMatchObject({ length, width });
    expect(bodies[0]!.hx).toBeCloseTo(1);
    // Behind the first and to its right, which is south for whoever faces east.
    expect(apart(2, -2, 11)).toBeLessThan(0.01);
    expect(apart(4, -8, 1.2)).toBeLessThan(0.01);
    play(session, 0.05, []);
    expect(vi.mocked(stepAvatar).mock.calls.at(-1)![2].neighbors).toHaveLength(0);
  });

  it('is where they are drawn as well as where the simulation has them by now, and whoever it has not', () => {
    const session = begin('person');
    play(session, 0.05);
    const at = (x: number) => [near(x, 0, { kind: 'vehicle', vehicle: 'car' })];
    const [drawn, latest, others] = [at(3), at(5), at(8)];
    const wherefrom = (...lists: VisibleAgent[][]) => {
      session.step((now += 1000 / 60), camera, ...lists);
      const { neighbors } = vi.mocked(stepAvatar).mock.calls.at(-1)![2];
      return neighbors.map(({ body }) => Math.round(body.x));
    };
    expect(wherefrom(drawn, latest, others)).toEqual([3, 5, 8]);
    expect(wherefrom(drawn, drawn, others)).toEqual([3, 8]);
  });
});
