import { beforeEach, expect, it } from 'vitest';
import { metersPerUnit, tileToLngLat, lngLatToTile } from '../raster/geometry';
import { activityLevels } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import { holdOf, type HoldReceipt, type LifeHold } from './hold';
import { liftable, LIFTING } from './lifting';
import { LifeWorld, type Gatherer, type LifeTile, type Mover, type TileLife } from './simulate';
import { left, parent, right } from './testing/continuity';
import { RAIL_CROSSING } from './rail-crossings';
import { VEHICLES } from './vehicles';

const WALK = 1.2,
  DRIVE = 5;
/** The places of the town, in metres from the corner of tile `left`. */
const SIDEWALK = 206.5,
  STREET = 200,
  PARK = 300,
  FAR_BANK = 430,
  TRACK = 500;

type At = readonly [number, number];
/** A street with a sidewalk and a crossing, a path through a park, and another across the river. */
function town(
  tile = left,
  oneway: -1 | 0 | 1 = 0,
  tracks?: { kind: LifeLine; from: At; to: At },
): LifeTile {
  const b = new LifeBuilder(),
    pm = 1 / metersPerUnit(tile),
    corner = lngLatToTile(tile, ...tileToLngLat(left, { x: 0, y: 0 }));
  const at = (x: number, y: number) => ({ x: corner.x + x * pm, y: corner.y + y * pm });
  const line = (y: number, kind: LifeLine, width: number, way: -1 | 0 | 1 = 0) =>
    b.line([at(-15, y), at(620, y)], kind, width, y, way);
  const block = (x: number, water: boolean) => {
    const ring = [at(x, 310), at(x + 30, 310), at(x + 30, 340), at(x, 340), at(x, 310)];
    b.area('blocked', [ring], water);
    b.obstacle(ring, true);
  };
  line(STREET, LifeLine.roadMid, 8, oneway);
  line(SIDEWALK, LifeLine.path, 2.5);
  line(PARK, LifeLine.path, 3);
  line(400, LifeLine.river, 20);
  line(FAR_BANK, LifeLine.path, 3);
  b.line([at(400, 150), at(400, PARK)], LifeLine.path, 3, 7);
  b.area('crossing', [[at(396, 194), at(404, 194), at(404, 205), at(396, 205), at(396, 194)]]);
  if (tracks) b.line([at(...tracks.from), at(...tracks.to)], tracks.kind);
  block(100, false);
  block(200, true);
  b.obstacle([at(150, 312), at(180, 312)], false);
  return { key: `${tile.z}/${tile.x}/${tile.y}`, tile, life: b.finish() };
}

let world: LifeWorld;
/** How high the rivers stand. */
let river = 0;
let life: TileLife;
const load = (tile: LifeTile) => {
  // One with the same key would stay.
  world.clearTiles();
  world.sync([tile]);
  life = world.resident(tile.key)!;
  life.movers.length = life.gatherers.length = life.stalls.length = life.parked.length = 0;
  life.flocks.length = life.pending.length = 0;
};
beforeEach(() => {
  river = 0;
  world = new LifeWorld(undefined, undefined, undefined, true);
  load(town());
});

const place = (x: number, y: number) =>
  tileToLngLat(left, { x: x / metersPerUnit(left), y: y / metersPerUnit(left) });
/** Where someone is, in metres. */
const spot = (m: Mover | Gatherer, home = life) => {
  const p = lngLatToTile(left, ...tileToLngLat(home.tile, 'kind' in m ? home.pose(m) : m));
  return { x: p.x * metersPerUnit(left), y: p.y * metersPerUnit(left) };
};
/** How far someone is from a place, m. */
const away = (m: Mover, x: number, y: number) => {
  const at = spot(m);
  return Math.hypot(at.x - x, at.y - y);
};
const seed = (over: Partial<Mover>): Mover => ({
  kind: 'person',
  line: 2,
  from: 0,
  dir: 1,
  d: 0,
  x: 0,
  y: 0,
  hx: 1,
  hy: 0,
  speed: WALK * life.perMeter,
  paint: 3,
  lane: 0,
  pause: 0,
  rank: 0.1,
  walked: 0,
  group: [{ figure: 'adult', shirt: 1, umbrella: 0, canopy: 0, lateral: 0, back: 0, step: 0 }],
  ...over,
});
const put = (m: Mover, x: number) => {
  const mover = life.placeSeed(m, (x + 15) * life.perMeter)!;
  life.movers.push(mover);
  return mover;
};
const walker = (x: number, over: Partial<Mover> = {}) => put(seed(over), x);
const vehicle = (x: number, over: Partial<Mover> = {}) =>
  put(
    seed({
      kind: 'vehicle',
      vehicle: 'tricycle',
      line: 0,
      speed: DRIVE * life.perMeter,
      group: undefined,
      routing: { seed: 5, turns: 1 },
      ...over,
    }),
    x,
  );
const sitter = (x: number, y: number): Gatherer => {
  const p = { x: x * life.perMeter, y: y * life.perMeter };
  const g: Gatherer = {
    ...p,
    place: 'pitch',
    behavior: 'gather',
    cx: p.x,
    cy: p.y,
    inner: 0,
    outer: 10 * life.perMeter,
    hx: 1,
    hy: 0,
    tx: p.x,
    ty: p.y,
    speed: 0,
    pause: 1000,
    walked: 0,
    rank: 0.5,
    rx: 0,
    ry: 0,
    sign: 1,
    walker: { figure: 'child', shirt: 9, umbrella: 0, canopy: 0, lateral: 0, back: 0, step: 0 },
  };
  life.gatherers.push(g);
  return g;
};

const step = (hold?: LifeHold, dt = 0.1) => {
  world.setEmojiView([19, 1, place(300, 300)]);
  world.step(
    dt,
    undefined,
    19,
    undefined,
    undefined,
    { rain: 0, minutes: 720, river },
    1,
    ...([1.8, 1, undefined, undefined, undefined, undefined, undefined, hold && { hold }] as const),
  );
  return world.holdReceipt;
};
const run = (seconds: number, hold?: LifeHold) => {
  for (let i = 0; i < seconds * 10; i++) step(hold);
};
const drawn = () => world.visible(19, 1, place(300, 300));
/** Takes hold of whoever is drawn where this one is. */
const grab = (m: Mover | Gatherer, over: Partial<LifeHold> = {}): LifeHold => {
  step();
  const p = 'kind' in m ? life.pose(m) : m;
  const near = drawn()
    .map((agent) => ({ agent, p: lngLatToTile(life.tile, agent.lng, agent.lat) }))
    .sort((a, b) => Math.hypot(a.p.x - p.x, a.p.y - p.y) - Math.hypot(b.p.x - p.x, b.p.y - p.y));
  const who = near[0]!.agent.inspectionId!;
  return { id: 1, act: 'lift', who, at: place(0, 0), pointer: 'mouse', ...over };
};
/** Lets go and waits until they stand again. */
const drop = (hold: LifeHold, x: number, y: number, done: LifeHold['done'] = 'down') => {
  let receipt: HoldReceipt | undefined;
  for (let i = 0; i < 100 && receipt?.state !== 'over'; i++)
    receipt = step({ ...hold, at: place(x, y), done });
  return receipt?.landed;
};
/** Nobody is left in the hand, or standing still for good. */
const settled = () => {
  const { lifted, still } = world as unknown as { lifted: Set<unknown>; still: Map<unknown, 0> };
  return !lifted.size && !still.size;
};

it('takes someone off the map and sets the same person down where they are let go', () => {
  const m = walker(50),
    friend = walker(58, { rank: 0.2 });
  const hold = grab(m);
  world.enableTaps();
  drawn();
  expect(step(hold)).toEqual({ id: 1, state: 'held' });
  expect(life.movers).toEqual([friend]);
  expect(drawn().map(({ inspectionId }) => inspectionId)).not.toContain(hold.who);
  run(1, hold);
  // Those near by look up.
  expect(world.emojiMemory.cue(friend)?.mood).toBe('gossip');
  expect(drop(hold, 150, PARK + 0.5)).toBe('there');
  expect(life.movers[1]).toBe(m);
  expect(away(m, 150, PARK + 0.5)).toBeLessThan(0.1);
  const seen = drawn().find(({ inspectionId }) => inspectionId === hold.who);
  expect(seen).toMatchObject({ kind: 'person', dizzy: true });
  const x = m.x;
  run(LIFTING.dizzy - 0.5);
  expect(m.x).toBe(x);
  expect(world.emojiMemory.cue(m)?.mood).toBe('dizzy');
  run(3);
  expect(Math.abs(m.x - x)).toBeGreaterThan(life.perMeter);
  expect(drawn().some(({ dizzy }) => dizzy)).toBe(false);
  expect(settled()).toBe(true);
});

it.each([
  ['the street', 300, STREET, 'near', SIDEWALK],
  ['a roof', 115, 322, 'near', PARK],
  ['a yard behind a wall', 165, 318, 'near', PARK],
  ['a pond', 215, 314, 'water', PARK],
  ['the river', 300, 408, 'water', FAR_BANK],
] as const)('sets someone let go over %s down beside it', (_where, x, y, landed, beside) => {
  const m = walker(50);
  expect(drop(grab(m), x, y)).toBe(landed);
  expect(Math.abs(spot(m).y - beside)).toBeLessThan(1.5);
  expect(life.roadTerrain.access.allows(life.groundBodies(m), false)).toBe(true);
});

it('takes a river’s bar for land, also one of the next tile’s that reaches into this', () => {
  // A bank 20 m along the edge of the next tile, whose bar goes 12 m into the river.
  const at = (x: number, y: number) => {
    const p = lngLatToTile(right, ...place(x, y));
    return [p.x, p.y];
  };
  const banks = Float32Array.from(
    [580, 600].flatMap((x, i) => [...at(x, 410), ...at(x, 398), ...at(x, 413), 1, Number(!i), 0]),
  );
  const next = town(right);
  world.sync([town(), { ...next, life: { ...next.life, banks } }]);
  river = -1;
  expect(drop(grab(walker(50)), 588, 404)).toBe('near');
  expect(drop(grab(walker(50)), 570, 404)).toBe('water');
  river = 0;
  expect(drop(grab(walker(50)), 588, 404)).toBe('water');
});

it('lets nobody stand about on a crossing', () => {
  const m = walker(50);
  expect(drop(grab(m), 401, STREET)).toBe('near');
  expect(Math.abs(spot(m).x - 400)).toBeLessThan(1.5);
  expect(Math.abs(spot(m).y - STREET)).toBeGreaterThan(4);
});

it.each([
  ['a person', 'between the rails', LifeLine.rail, PARK - 15, PARK],
  ['a person', 'where a path leads over them', LifeLine.rail, PARK, PARK],
  ['a person', 'on a train that stands by', LifeLine.siding, PARK - 15, PARK],
  ['a tricycle', 'on a level crossing', LifeLine.rail, STREET, STREET],
] as const)('sets %s let go %s down clear of the trains', (who, _where, kind, y, beside) => {
  load(town(left, 0, { kind, from: [TRACK, -15], to: [TRACK, 620] }));
  const m = who === 'a person' ? walker(50) : vehicle(50);
  expect(drop(grab(m), TRACK, y)).toBe('near');
  const at = spot(m);
  expect(Math.abs(at.y - beside)).toBeLessThan(3);
  // A tricycle that faces the tracks can still stop for a train.
  const nose = who === 'a person' ? 0 : VEHICLES.tricycle.length / 2 + RAIL_CROSSING.stopBack;
  expect(Math.abs(at.x - TRACK)).toBeGreaterThan(LIFTING.track + nose * +(at.x < TRACK));
});

it('sets a tricycle down on a street along the tracks', () => {
  const beside = STREET - 8;
  load(town(left, 0, { kind: LifeLine.rail, from: [-15, beside], to: [620, beside] }));
  expect(drop(grab(vehicle(50)), 300, STREET)).toBe('there');
});

it.each([
  ['out of reach of a path', 400, 520],
  ['off the loaded map', 400, 5000],
])('takes someone let go %s back', (_where, x, y) => {
  const m = walker(50);
  const hold = grab(m),
    from = spot(m);
  expect(drop(hold, x, y)).toBe('back');
  expect(away(m, from.x, from.y)).toBeLessThan(LIFTING.there);
});

it('puts someone back right where they were, however far from a path', () => {
  const g = sitter(300, PARK + 40);
  expect(drop(grab(g), 300, 200, 'back')).toBe('back');
  const [m] = life.movers;
  expect(away(m!, 300, PARK + 40)).toBeLessThan(0.1);
  run(45);
  expect(Math.abs(spot(m!).y - PARK)).toBeLessThan(1.5);
  expect(life.scenes.visits.size).toBe(0);
});

it('leaves someone on open ground exactly there, and they walk back to the path', () => {
  const m = walker(50);
  expect(drop(grab(m), 300, PARK + 12)).toBe('there');
  expect(away(m, 300, PARK + 12)).toBeLessThan(0.1);
  let { y } = spot(m);
  for (let i = 0; i < 200; i++) {
    step();
    // On foot, in no more than strides.
    expect(Math.abs(spot(m).y - y)).toBeLessThan(0.5);
    ({ y } = spot(m));
  }
  expect(Math.abs(y - PARK)).toBeLessThan(1.5);
  expect(life.scenes.visits.size).toBe(0);
});

it('can lift someone again who is still on the way back to the path', () => {
  const m = walker(50);
  const hold = grab(m);
  drop(hold, 300, PARK + 12);
  step();
  expect(step({ ...hold, id: 2 })?.state).toBe('held');
  expect(life.scenes.visits.size).toBe(0);
  expect(drop({ ...hold, id: 2 }, 200, PARK)).toBe('there');
  run(LIFTING.dizzy + 1);
  expect(Math.abs(spot(m).y - PARK)).toBeLessThan(1.5);
  expect(settled()).toBe(true);
});

it('keeps a family together', () => {
  const [parentOf] = seed({}).group!;
  const group = [parentOf!, { ...parentOf!, figure: 'child' as const, lateral: 1 }];
  const m = walker(50, { group });
  expect(drop(grab(m), 300, PARK)).toBe('there');
  expect(m.group).toBe(group);
});

const stale: Partial<Mover> = {
  chosenLane: 1,
  lat: 0.7,
  latYaw: 0.1,
  laneSignal: 'left',
  lanePatience: 3,
  laneCooldown: 4,
  filterRetry: 1,
  roadScan: 2,
  roadShift: 0.4,
  roadSteering: 1,
  roadBackoff: 1,
  roadYaw: 0.1,
  laneHeld: 90,
  curveLengthM: 3,
  curveCorner: { x: 1, y: 1 },
  entered: { vertex: 1, x: 1, y: 1, offset: 1 },
  bend: 1,
  turnedAt: 5,
  terrainWait: 3,
  guardWait: 9,
  waiting: 4,
  run: 3,
  rush: 6,
  next: 1,
  came: 2,
  junctionRoute: { key: 'x', exits: [1] },
};
it.each([
  ['tricycle', (x: number) => vehicle(x), STREET],
  ['person', (x: number) => walker(x), PARK],
] as const)('leaves nothing of its old place with a %s', (_who, spawn, y) => {
  const m = spawn(50);
  const hold = grab(m);
  Object.assign(m, stale, { momentFacing: { hx: 0, hy: 1 }, turning: { hx: 0, hy: 1, left: 9 } });
  expect(drop(hold, 300, y)).toBe('there');
  // They are now like someone who has only just appeared there.
  const fresh = spawn(300);
  expect(Math.abs(m.x - fresh.x) + Math.abs(m.avoid ?? 0)).toBeLessThan(0.1);
  expect(m.speed).toBeCloseTo(fresh.speed, 9);
  const { x, d, speed, walked, avoid } = m;
  expect(m).toEqual({ ...fresh, x, d, speed, walked, avoid, pause: LIFTING.dizzy });
});

it.each([0, 1, -1] as const)('puts a tricycle on the street the way it goes: %s', (oneway) => {
  load(town(left, oneway));
  const m = vehicle(50, { dir: oneway || -1, vehicle: 'tricycle' });
  // A little off the street is close enough.
  expect(drop(grab(m), 300, STREET - 10)).toBe('near');
  expect(m.dir).toBe(oneway || -1);
  expect(Math.abs(spot(m).y - STREET)).toBeLessThan(4);
  const { x } = m;
  run(LIFTING.dizzy - 0.5);
  expect(m.x).toBe(x);
  expect(drawn()[0]).toMatchObject({ vehicle: 'tricycle', dizzy: true });
  run(4);
  expect((m.x - x) * m.dir).toBeGreaterThan(5 * life.perMeter);
});

it('finds room beside whoever stands there already', () => {
  const m = walker(50),
    other = walker(300, { pause: 1000 });
  const hold = grab(m);
  other.pause = 1000;
  expect(drop(hold, spot(other).x, spot(other).y)).toBe('there');
  expect(away(m, spot(other).x, spot(other).y)).toBeGreaterThan(0.5);
});

it('goes to another zoom at the same pace', () => {
  const m = walker(50);
  const hold = grab(m);
  step(hold);
  world.sync([town(parent)]);
  const wide = world.resident(town(parent).key)!;
  expect(drop(hold, 300, PARK)).toBe('there');
  expect(wide.movers).toContain(m);
  expect(m.speed / wide.perMeter).toBeCloseTo(WALK, 6);
  expect(spot(m, wide).x).toBeCloseTo(300, 0);
});

it('makes a passer-by of someone who stood about, who stays who they were', () => {
  const g = sitter(250, PARK + 8);
  const hold = grab(g);
  expect(step(hold)?.state).toBe('held');
  expect(life.gatherers).toHaveLength(0);
  expect(drop(hold, 320, PARK)).toBe('there');
  const [m] = life.movers;
  expect(m).toMatchObject({ kind: 'person', group: [{ figure: 'child', shirt: 9 }] });
  expect(drawn()[0]!.inspectionId).toBe(hold.who);
  const { x } = m!;
  run(LIFTING.dizzy + 3);
  expect(Math.abs(m!.x - x)).toBeGreaterThan(life.perMeter);
});

it.each<[string, () => Mover | Gatherer, Partial<LifeHold>?]>([
  ['a jeepney', () => vehicle(50, { vehicle: 'jeepney' })],
  ['a cat', () => walker(50, { kind: 'cat', group: undefined })],
  ['someone at worship', () => Object.assign(sitter(250, 308), { place: 'worship' })],
  ['someone with a carabao', () => Object.assign(sitter(250, 308), { carabao: 1 })],
  ['someone nobody knows', () => walker(50), { who: 999 }],
  ['a person, for petting', () => walker(50), { act: 'pet' }],
])('refuses %s', (_who, spawn, over) => {
  const m = spawn();
  const hold = grab(m, over);
  expect(step(hold)).toEqual({ id: 1, state: 'refused' });
  expect([...life.movers, ...life.gatherers]).toEqual([m]);
  run(0.5);
  expect(settled()).toBe(true);
});

it.each<[string, () => Mover | Gatherer]>([
  ['a jeepney', () => vehicle(50, { vehicle: 'jeepney' })],
  ['someone at worship', () => Object.assign(sitter(250, 308), { place: 'worship' })],
  ['a visitor in season', () => Object.assign(sitter(250, 308), { seasonal: 'visitors' })],
  ['someone with a carabao', () => Object.assign(sitter(250, 308), { carabao: 1 })],
])('does not offer to lift %s', (_who, spawn) => {
  expect(liftable(spawn())).toBe(false);
  const levels = { ...activityLevels(1), season: { visitors: 1, congregations: 1 } };
  const [agent] = world.visible(19, levels, place(300, 300));
  expect(agent!.inspectionId).toBeDefined();
  expect(holdOf(agent!)).toBeUndefined();
});

it('puts someone back when the hold just stops, or another one begins', () => {
  const a = walker(50),
    b = walker(80);
  const one = grab(a),
    from = spot(a);
  step(one);
  const two = { ...grab(b), id: 2 };
  // The step in between had no hold in it.
  expect(life.movers).toEqual([b, a]);
  expect(away(a, from.x, from.y)).toBeLessThan(LIFTING.there);
  step(two);
  expect(step({ ...one, id: 3 })).toEqual({ id: 3, state: 'held' });
  expect(life.movers).toEqual([b]);
  run(LIFTING.dizzy + 1);
  expect(life.movers).toHaveLength(2);
  expect(settled()).toBe(true);
});

it('waits for a step with time in it, and says once more how it ended', () => {
  const m = walker(50);
  const hold = grab(m);
  expect(step(hold, 0)?.state).toBe('held');
  expect(life.movers).toHaveLength(0);
  const done: LifeHold = { ...hold, at: place(300, PARK), done: 'down' };
  expect(step(done, 0)?.state).toBe('held');
  expect(step(done)).toEqual({ id: 1, state: 'over', landed: 'there' });
  expect(step(done)).toEqual({ id: 1, state: 'over', landed: 'there' });
  expect(life.movers).toEqual([m]);
});

it('has someone turn up again out of sight where there is no room at all', () => {
  const m = walker(50);
  const hold = grab(m);
  step(hold);
  Object.defineProperty(life, 'population', { value: 600, configurable: true });
  expect(drop(hold, 300, PARK)).toBe('gone');
  expect(life.pending.map(({ mover }) => mover)).toEqual([m]);
  expect(settled()).toBe(true);
});

it('sets two down at once, each beside the other', () => {
  const a = walker(50),
    b = walker(80);
  const one = grab(a),
    two = { ...grab(b), id: 2 },
    { x, y } = spot(a);
  step(one);
  // The first finds no room to go back to until the second is let go in that very place.
  Object.defineProperty(life, 'population', { value: 600, configurable: true });
  const done: LifeHold = { ...two, at: place(x, y), done: 'down' };
  step(done);
  expect(life.movers).toHaveLength(0);
  Reflect.deleteProperty(life, 'population');
  step(done);
  expect(life.movers).toEqual([a, b]);
  expect(away(a, spot(b).x, spot(b).y)).toBeGreaterThan(0.5);
});

it('forgets whoever is in the hand with the tiles', () => {
  const m = walker(50);
  const hold = grab(m);
  step(hold);
  world.clearTiles();
  expect(settled()).toBe(true);
  load(town());
  expect(step(hold)).toEqual({ id: 1, state: 'refused' });
});
