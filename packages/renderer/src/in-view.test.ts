import { expect, it, vi } from 'vitest';
import type { CameraState } from '@atlas/shared';
import { classId, type RenderClass } from './classes';
import { createLookout, lookAround, type LookFrame, type Seen } from './in-view';
import { CellBit } from './life/config';
import type { Towing } from './life/crash-look';
import type { StreetFixture } from './life/fixtures';
import { LampState } from './life/lights';
import { leapAt, LEAPS } from './life/rings';
import type { VisibleAgent } from './life/simulate';
import { TileMark } from './raster/tile-marks';
import { lngLatToTile, tileToLngLat } from './raster/tile-space';
import { packTrees } from './raster/tree-records';
import { cityTrees } from './species';

const TILE = { z: 16, x: 55192, y: 30266 };
const [LNG, LAT] = tileToLngLat(TILE, { x: 2048, y: 2048 });
/** The view: 60 by 60 cells of 2 m, in the middle of the tile. */
const SIZE = 60;
const METERS = 111_320;
const lngOf = (m: number) => m / (METERS * Math.cos((LAT * Math.PI) / 180));
const latOf = (m: number) => m / METERS;
/** `x` cells right of the view's left edge, and `y` below its top. */
const at = (x: number, y: number): [number, number] => [
  LNG + lngOf((x - SIZE / 2) * 2),
  LAT - latOf((y - SIZE / 2) * 2),
];
const [west, north] = at(0, 0);
const [east, south] = at(SIZE, SIZE);

/** What the view looks down on: `cls` everywhere, but for the cells of `over`. */
const frame = (
  cls: RenderClass | undefined,
  more: Partial<LookFrame> = {},
  over: readonly (readonly [x: number, y: number, cls: RenderClass])[] = [],
  zoom = 20,
): LookFrame => {
  const texels = new Uint8Array(4 * SIZE * SIZE);
  if (cls) for (let i = 0; i < texels.length; i += 4) texels[i] = classId(cls);
  for (const [x, y, name] of over) texels[4 * (y * SIZE + x)] = classId(name);
  const camera: CameraState = { lng: LNG, lat: LAT, zoom };
  return {
    camera,
    dpr: 2,
    bounds: [west, south, east, north],
    read: {
      texels,
      // The grid goes on past the screen.
      left: 5,
      top: 3,
      width: SIZE,
      height: SIZE,
      toCell: (lng, lat) => [
        5 + ((lng - west) / (east - west)) * SIZE,
        3 + ((lat - north) / (south - north)) * SIZE,
      ],
      ground: { meterOrigin: [4000, 4000], meterStep: [2, 2] },
    },
    agents: [],
    crowd: undefined,
    moods: false,
    fish: undefined,
    wet: 0,
    streets: true,
    tiles: [],
    fixtures: [],
    lit: false,
    installations: undefined,
    fireworks: undefined,
    ...more,
  };
};
const agent = (
  x: number,
  y: number,
  kind: VisibleAgent['kind'],
  over: Partial<VisibleAgent> = {},
): VisibleAgent => {
  const [lng, lat] = at(x, y);
  return { kind, lng, lat, flap: 0, ahead: [lng + lngOf(1), lat], ...over };
};
const ALWAYS: readonly Seen[] = ['details', 'standing', 'kerbs', 'plants'];
/** All that is seen, but for what is always there on such ground from so near. */
const seen = (of: LookFrame) => lookAround(of).seen.filter((name) => !ALWAYS.includes(name));

it('sees who is on screen, and not the boat, the cart or the stall a loaded tile has elsewhere', () => {
  const around = [
    agent(-30, 30, 'boat'),
    agent(30, 90, 'person', { vehicle: 'cart' }),
    agent(61, 30, 'person', { vehicle: 'cart', season: 'stalls' }),
    agent(30, -20, 'bird'),
  ];
  expect(seen(frame('park', { agents: around }))).toEqual([]);
  const here = [agent(30, 30, 'person'), agent(32, 30, 'dog')];
  expect(seen(frame('park', { agents: [...around, ...here] }))).toEqual(['people', 'pets']);
});

it('sees a boat on the water only, and whoever is aboard with it', () => {
  const boat = agent(10, 10, 'boat');
  expect(seen(frame('water_river', { agents: [boat] }))).toEqual(['boats']);
  expect(seen(frame('water_area', { agents: [boat] }))).toEqual(['boats']);
  // One moored under a bridge or drawn up on the bank has no drawing.
  expect(seen(frame('road_major', { agents: [boat] }))).toEqual([]);
  // A boundary down the river is a line over it, and hides nobody who rows along it.
  for (const cls of ['admin_city', 'admin_subdivision'] as const)
    expect(seen(frame(cls, { agents: [boat] })), cls).toEqual(['boats']);
  const paddler = agent(10, 10, 'person', { aboard: true });
  expect(seen(frame('water_river', { agents: [paddler] }))).toEqual(['people']);
  expect(seen(frame('park', { agents: [paddler] }))).toEqual([]);
});

it('sees what someone is known as, not as one more boat, and what drifts by without being anyone', () => {
  const fisher = { known: 'net-fishing' } as const;
  const agents = [
    agent(10, 10, 'boat', { vehicle: 'baroto', ...fisher }),
    agent(10, 10, 'person', { aboard: true, ...fisher }),
  ];
  expect(seen(frame('water_river', { agents }))).toEqual(['net-fishing']);
  expect(seen(frame('park', { agents }))).toEqual([]);
  expect(seen(frame('water_river', { wild: ['hyacinths'] }))).toEqual(['hyacinths']);
  // Open country is large enough to be told from afar, and nothing else is that is out there.
  const wild: Seen[] = ['hyacinths', 'open-country', 'corn'];
  expect(seen(frame('farmland', { wild }, [], 15.5))).toEqual(['open-country', 'corn']);
  // A crop is as large as its field.
  for (const zoom of [15.5, 19])
    expect(seen(frame('farmland', { crops: ['corn'] }, [], zoom))).toContain('corn');
  // What stands or burns in a field is nobody, and listed all the same.
  const straw = agent(10, 10, 'person', { prop: 'ball', known: 'straw-fires' });
  expect(seen(frame('farmland', { agents: [straw] }))).toEqual(['straw-fires']);
});

it('sees whoever is in the hand, also over a roof', () => {
  const carried = agent(30, 30, 'person');
  expect(seen(frame('building_part', { carried }))).toEqual(['people']);
});

it('leaves out who is under a crown or a roof, and keeps a bird over them', () => {
  const agents = [agent(30, 30, 'person'), agent(30, 30, 'cat'), agent(30, 30, 'bird')];
  for (const cls of ['tree_crown', 'building_part'] as const)
    expect(seen(frame(cls, { agents })), cls).toEqual(['birds']);
  // A building's class covers its grounds as well, and nobody walks through the building itself.
  expect(seen(frame('building_school', { agents }))).toEqual(['people', 'pets', 'birds']);
  expect(seen(frame('park', { agents }, [[30, 30, 'tree_crown']]))).toEqual(['birds']);
});

it('sees a chicken as it does a dog: not under a crown, nor under a roof', () => {
  const agents = [agent(30, 30, 'bird', { fowl: { who: 'rooster', does: 'stands' } })];
  expect(seen(frame('park', { agents }))).toEqual(['chickens']);
  for (const cls of ['tree_crown', 'building_part'] as const)
    expect(seen(frame(cls, { agents })), cls).toEqual([]);
});

it('sees road works while there is a pit or a cone, but not for a bag', () => {
  const thing = (kind: 'pit' | 'cone' | 'sack') =>
    agent(30, 30, 'person', { prop: 'works', works: { kind, length: 1, width: 1 } });
  const digger = { figure: 'adult', kind: 'crew', paint: 0, flap: 0, lateral: 0, back: 0 } as const;
  const crew = agent(32, 30, 'person', { people: [digger] });
  for (const there of [thing('pit'), thing('cone'), crew])
    expect(seen(frame('road_mid', { agents: [there] }))).toEqual(['works']);
  expect(seen(frame('road_mid', { agents: [thing('sack')] }))).toEqual([]);
  expect(seen(frame('tree_crown', { agents: [thing('pit')] }))).toEqual([]);
});

it('sees a traffic enforcer on the street, but not under a tree', () => {
  const look = { figure: 'adult', kind: 'enforcer', paint: 0, flap: 0, lateral: 0, back: 0 } as const; // prettier-ignore
  const enforcer = agent(30, 30, 'person', { people: [look], work: 'halt' });
  expect(seen(frame('road_mid', { agents: [enforcer] }))).toEqual(['enforcers']);
  expect(seen(frame('tree_crown', { agents: [enforcer] }))).toEqual([]);
  expect(seen(frame('road_mid', { agents: [agent(30, 30, 'person')] }))).toEqual(['people']);
});

it('sees an accident by what it did and left, with its cones, and who comes to it', () => {
  const thing = (kind: 'skid' | 'shards' | 'cone' | 'barrier' | 'floodlight', x = 30) =>
    agent(x, 30, 'person', { prop: 'works', works: { kind, length: 1, width: 1 } });
  const wreck = { end: 'nose', since: 9 } as const;
  const hit = agent(30, 30, 'vehicle', { vehicle: 'car', wreck });
  const one = (kind: 'officer' | 'crew', x = 32) => {
    const look = { figure: 'adult', kind, paint: 0, flap: 0, lateral: 0, back: 0 } as const;
    return agent(x, 30, 'person', { people: [look] });
  };
  const load = { vehicle: 'car', paint: 1, back: 1, right: 0, turn: 0 } as const;
  const truck = (tow: Towing) => agent(36, 30, 'vehicle', { vehicle: 'towtruck', tow });
  const at = (...agents: VisibleAgent[]) => seen(frame('road_mid', { agents })).sort();
  expect(at(hit)).toEqual(['accident', 'traffic']);
  for (const left of ['skid', 'shards'] as const) expect(at(thing(left))).toEqual(['accident']);
  expect(at(one('officer'))).toEqual(['officer', 'people']);
  expect(at(truck({ bed: 0 }))).toEqual(['towtruck', 'traffic']);
  expect(at(truck({ bed: 0, load }))).toEqual(['accident', 'towtruck', 'traffic']);
  // Its cones and the driver of the truck make no road works of it; those further off are some.
  expect(at(hit, thing('cone'), one('crew'))).toEqual(['accident', 'traffic']);
  // The cones of a checkpoint are its own, though there are officers.
  expect(at(thing('barrier'), thing('cone'), one('officer'))).toEqual(['checkpoint', 'officer', 'people']); // prettier-ignore
  expect(at(thing('floodlight'), thing('cone', 50))).toEqual(['checkpoint', 'works']);
  // What lies in a yard is neither: that has a name of its own.
  const inYard = thing('floodlight');
  inYard.works = { ...inYard.works!, yard: true };
  expect(at(inYard)).toEqual([]);
  expect(at(agent(5, 30, 'vehicle', { vehicle: 'car', wreck }), thing('cone', 50))).toEqual(['accident', 'traffic', 'works']); // prettier-ignore
  expect(seen(frame('tree_crown', { agents: [hit, thing('shards')] }))).toEqual([]);
});

it('sees potholes apart from the road works that come for them', () => {
  const works = { kind: 'pothole', length: 1, width: 1, amount: 0.5 } as const;
  const agents = [agent(30, 30, 'person', { prop: 'works', works })];
  expect(seen(frame('road_mid', { agents }))).toEqual(['potholes']);
  expect(seen(frame('tree_crown', { agents }))).toEqual([]);
});

it('sees a construction site by whoever and whatever belongs to it', () => {
  const works = { kind: 'hut', length: 1, width: 1 } as const;
  const hut = agent(30, 30, 'person', { prop: 'works', works, builds: true });
  const crew = agent(32, 30, 'person', { work: 'dig', builds: true });
  for (const there of [hut, crew])
    expect(seen(frame('road_mid', { agents: [there] }))).toEqual(['construction']);
});

it('sees a kite over the trees, but not by its string alone', () => {
  const layer = { cls: 'life_bird', bit: CellBit.bird, string: true } as const;
  const string = agent(30, 30, 'bird', { line: { points: [], paints: [], layer } });
  const kite = agent(30, 30, 'bird', { kite: { pull: 1 } });
  expect(seen(frame('tree_crown', { agents: [string, kite] }))).toEqual(['kites']);
  expect(seen(frame('farmland', { agents: [string] }))).toEqual([]);
  // In the hand it is under them, with the child.
  const held = { ...kite, kite: { pull: 0, held: true } as const };
  expect(seen(frame('farmland', { agents: [held] }))).toEqual(['kites']);
  expect(seen(frame('tree_crown', { agents: [held] }))).toEqual([]);
});

it('sees a fallen branch on the street, which is no vehicle, but not under a crown', () => {
  const fallen = { length: 4, width: 2, seed: 7, fallen: 1, withered: 0, tree: [0, 0], crown: 4 } as const; // prettier-ignore
  const branch = agent(30, 30, 'vehicle', { prop: 'branch', branch: fallen });
  expect(seen(frame('road_mid', { agents: [branch] }))).toEqual(['branches']);
  expect(seen(frame('tree_crown', { agents: [branch] }))).toEqual([]);
});

it('sees a long vehicle by its nose, over the edge of the screen or out of a tree', () => {
  const bus = agent(-1, 30, 'vehicle', { vehicle: 'bus' });
  expect(seen(frame('road_mid', { agents: [bus] }))).toEqual(['traffic']);
  expect(seen(frame('road_mid', { agents: [{ ...bus, vehicle: 'motorcycle' }] }))).toEqual([]);
  const crowns = [29, 30, 31].map((x) => [x, 30, 'tree_crown'] as const);
  const under = agent(30, 30, 'vehicle', { vehicle: 'bus' });
  expect(seen(frame('road_mid', { agents: [under] }, crowns))).toEqual(['traffic']);
  expect(
    seen(frame('road_mid', { agents: [{ ...under, vehicle: 'motorcycle' }] }, crowns)),
  ).toEqual([]);
});

it('tells the season from the rest of the year, and lines and props from anyone', () => {
  const of = (over: Partial<VisibleAgent>) =>
    seen(frame('path', { agents: [agent(30, 30, 'person', over)] }));
  expect(of({ vehicle: 'cart' })).toEqual(['vendors']);
  expect(of({ vehicle: 'cart', season: 'stalls' })).toEqual(['stalls']);
  expect(of({ season: 'visitors' })).toEqual(['people', 'visitors']);
  expect(of({ season: 'congregations' })).toEqual(['people', 'congregations']);
  for (const thing of [
    { line: { points: [], paints: [] } },
    { prop: 'ball' },
    { eventFootprint: { length: 4, width: 4 } },
    { eventScenery: true },
  ] as const)
    expect(of(thing)).toEqual([]);
});

it('sees what someone has from a vendor, up close, for a while after it was last there', () => {
  const buyer = { agents: [agent(30, 30, 'person', { holds: 'cup' })] };
  expect(seen(frame('path', buyer, [], 19.5))).toEqual(['people', 'cup']);
  expect(seen(frame('path', buyer, [], 18))).toEqual(['people']);
  expect(seen(frame('tree_crown', buyer, [], 19.5))).toEqual([]);
  const report = vi.fn<Parameters<typeof createLookout>[0]>();
  const look = createLookout(report);
  look(0, frame('path', buyer));
  look(1000, frame('path'));
  expect(report).toHaveBeenCalledTimes(1);
  look(4000, frame('path'));
  expect(report.mock.lastCall![0].seen).not.toContain('cup');
});

it('counts a parked car only from where it is drawn', () => {
  const car = agent(30, 30, 'vehicle', { vehicle: 'car', parked: true });
  expect(seen(frame('parking', { agents: [car] }, [], 17))).toEqual(['traffic']);
  expect(seen(frame('parking', { agents: [car] }, [], 15))).toEqual([]);
});

const mark = (kind: number, from: [number, number], to = from) => {
  const [a, b] = [from, to].map((end) => lngLatToTile(TILE, ...at(...end)));
  return [kind, a!.x, a!.y, b!.x, b!.y];
};
const tiles = (...marks: number[][]) => [
  { tile: { ...TILE, x: TILE.x + 1 }, mesh: {} },
  { tile: TILE, mesh: { marks: Float32Array.from(marks.flat()) } },
];

it('finds the paint and the furniture on screen, each from where there is room for it', () => {
  const crossing = mark(TileMark.crosswalk, [-3, 30], [2, 30]);
  const all = tiles(
    crossing,
    mark(TileMark.stop, [30, 58], [30, 63]),
    mark(TileMark.arrow, [40, 40], [44, 40]),
    mark(TileMark.furniture, [10, 10]),
  );
  const names = ['crosswalks', 'stop-lines', 'one-way', 'furniture'];
  expect(seen(frame('road_mid', { tiles: all }))).toEqual(names);
  // On a low tier the cells make them, some from farther away than a drawing would.
  const low = { tiles: all, streets: false };
  expect(seen(frame('road_mid', low))).toEqual(names);
  expect(seen(frame('road_mid', low, [], 18))).toEqual(names);
  expect(lookAround(frame('road_mid', { tiles: all }, [], 16))).toEqual({
    seen: [],
    installations: [],
  });
  // An arrow and a bench come in later than the lines.
  expect(seen(frame('road_mid', { tiles: all }, [], 18))).toEqual(['crosswalks', 'stop-lines']);
  expect(seen(frame('road_mid', { tiles: all }, [], 18.6))).not.toContain('one-way');
  // Past the edge, or under a tree.
  expect(seen(frame('road_mid', { tiles: tiles(mark(TileMark.arrow, [70, 5])) }))).toEqual([]);
  expect(seen(frame('tree_crown', { tiles: all }))).toEqual([]);
});

const pole = (x: number, y: number) =>
  ({ kind: 'flagpole', base: at(x, y), flag: 'PH' }) as unknown as StreetFixture;

it('counts a flag as furniture, which no mark of a tile tells of', () => {
  const flag = { fixtures: [pole(30, 30)] };
  expect(seen(frame('paving', flag))).toEqual(['furniture']);
  expect(seen(frame('paving', { fixtures: [pole(61, 30)] }))).toEqual([]);
  expect(seen(frame('paving', flag, [[30, 30, 'tree_crown']]))).toEqual([]);
  // It has a drawing from as near as a bench has; on a low tier its cell shows.
  expect(seen(frame('paving', flag, [], 18))).toEqual([]);
  expect(seen(frame('paving', { ...flag, streets: false }, [], 18))).toEqual(['furniture']);
});

it('counts a streetlight that is drawn, by its post, its arm or its light', () => {
  const lamp = (x: number, over: object = {}) =>
    ({
      kind: 'streetlight',
      base: at(x, 30),
      tip: at(x - 1.5, 30),
      state: LampState.working,
      ...over,
    }) as unknown as StreetFixture;
  const lamps = (fixture: StreetFixture, more: Partial<LookFrame> = {}, zoom = 20) =>
    seen(frame('road_mid', { fixtures: [fixture], ...more }, [], zoom)).includes('lamps');
  expect(lamps(lamp(30))).toBe(true);
  // One in a park is drawn from as far as any.
  expect(lamps(lamp(30, { site: true }), {}, 17.5)).toBe(true);
  expect(lamps(lamp(30), {}, 16)).toBe(false);
  // A broken one is left out, but for a lantern's post.
  expect(lamps(lamp(30, { state: LampState.dead }))).toBe(false);
  expect(lamps(lamp(30, { state: LampState.dead }), { lit: true })).toBe(false);
  expect(lamps(lamp(30, { state: LampState.dead, style: 'lantern' }))).toBe(true);
  // Its post is past the edge: its arm reaches over it, and by night its light does.
  expect(lamps(lamp(61))).toBe(true);
  expect(lamps(lamp(63.5))).toBe(false);
  expect(lamps(lamp(63.5), { lit: true })).toBe(true);
  expect(lamps(lamp(66), { lit: true })).toBe(false);
  // Switched off it still stands there, but throws no light.
  expect(lamps(lamp(30, { out: true }), { lit: true })).toBe(true);
  expect(lamps(lamp(63.5, { out: true }), { lit: true })).toBe(false);
});

it('tells of a street of concrete where one shows', () => {
  const along = tiles(mark(TileMark.concrete, [-200, 28], [200, 28]));
  expect(seen(frame('road_mid', { tiles: along }, [], 18))).toEqual(['concrete-streets']);
  expect(seen(frame('tree_crown', { tiles: along }))).toEqual([]);
});

it('tells of a dirt road where one shows, and not under the trees or on a low tier', () => {
  const along = tiles(mark(TileMark.dirt, [-200, 28], [200, 28]));
  // A farm track is a path in the cells.
  for (const cls of ['road_minor', 'path'] as const)
    expect(seen(frame(cls, { tiles: along }, [], 18)), cls).toEqual(['dirt-roads']);
  expect(seen(frame('tree_crown', { tiles: along }))).toEqual([]);
  expect(seen(frame('road_minor', { tiles: along, streets: false }))).toEqual([]);
});

it('tells of a bridge as soon as streets are drawn, and of a driveway up close on open ground', () => {
  const bridge = tiles(mark(TileMark.bridge, [-200, 28], [200, 28]));
  expect(seen(frame('road_mid', { tiles: bridge }, [], 18))).toEqual(['bridges']);
  expect(seen(frame('rail', { tiles: bridge }, [], 18))).toEqual(['bridges']);
  expect(seen(frame('road_mid', { tiles: bridge, streets: false }))).toEqual([]);
  const drive = tiles(mark(TileMark.drive, [20, 28], [40, 28]));
  expect(seen(frame('terrain', { tiles: drive }, [], 20))).toEqual(['driveways']);
  expect(seen(frame('building', { tiles: drive }, [], 20))).toEqual([]);
  expect(seen(frame('terrain', { tiles: drive }, [], 17.5))).toEqual([]);
});

it('tells a sidewalk that is drawn from one that has no room, and from a path', () => {
  // A street along the row of cells at 30, much longer than the view, and the ground beside it.
  const beside = tiles(mark(TileMark.verge, [-200, 28], [200, 28]));
  expect(seen(frame('terrain', { tiles: beside }))).toEqual(['verges']);
  expect(seen(frame(undefined, { tiles: beside }))).toEqual(['verges']);
  for (const cls of ['grass', 'paving', 'path', 'building'] as const)
    expect(seen(frame(cls, { tiles: beside })), cls).toEqual([]);
  // A short stretch that nothing is mapped on is enough.
  const gap = [40, 41, 42].map((x) => [x, 28, 'terrain'] as const);
  expect(seen(frame('grass', { tiles: beside }, gap))).toEqual(['verges']);
  // It is drawn from closer in than a mapped one, and not on a low tier.
  expect(seen(frame('terrain', { tiles: beside }, [], 18.4))).toEqual([]);
  expect(seen(frame('terrain', { tiles: beside, streets: false }))).toEqual([]);
  const mapped = { tiles: tiles(mark(TileMark.sidewalk, [-200, 28], [200, 28])), streets: false };
  expect(seen(frame('path', mapped, [], 18))).toEqual(['sidewalks']);
  // Something else lies over it.
  expect(seen(frame('building', mapped, [], 18))).toEqual([]);
  // The end of a crosswalk is one nobody has mapped, and shows from as far as those.
  const pad = { tiles: tiles(mark(TileMark.pad, [30, 28])) };
  expect(seen(frame('path', pad, [], 18))).toEqual(['verges']);
  expect(seen(frame('road_mid', pad, [], 18))).toEqual([]);
  expect(seen(frame('path'))).toEqual([]);
});

it('finds a shop by an awning over the street before it, up close', () => {
  // The upper wall of a house, which goes on past the screen. A cell is 2 m.
  const wall = (y: number) => ({ tiles: tiles(mark(TileMark.awning, [-6, y], [3.5, y])) });
  const street = (y: number, cls: RenderClass = 'road_minor') =>
    [0, 1, 2, 3].map((x) => [x, y, cls] as const);
  for (const cls of ['road_minor', 'path'] as const)
    expect(seen(frame('building', wall(30), street(28, cls))), cls).toEqual(['shops']);
  expect(seen(frame('building', wall(30), street(27)))).toEqual(['shops']);
  expect(seen(frame('building', wall(30), street(28), 19))).toEqual([]);
  // The street is too far from it, or behind the house; it looks over a yard; or a tree hides it.
  expect(seen(frame('building', wall(30), street(25)))).toEqual([]);
  expect(seen(frame('building', wall(30), street(32)))).toEqual([]);
  expect(seen(frame('building', wall(30), street(28, 'paving')))).toEqual([]);
  expect(seen(frame('building', wall(30), [...street(28), ...street(30, 'tree_crown')]))).toEqual([]); // prettier-ignore
  // The street before it is all there is on the screen.
  expect(seen(frame('road_minor', wall(61)))).toEqual([]);
});

it('has room for what a character of whole pixels leaves room for, as the drawings do', () => {
  const room = (zoom: number, dpr: number, streets = true) =>
    lookAround(frame('paving', { dpr, streets }, [], zoom)).seen.filter((name) =>
      ['standing', 'kerbs'].includes(name),
    );
  // A character is rounded up to 7 px here on a plain screen, and to 6.5 on a sharp one.
  expect(room(18.68, 1)).toEqual(['standing']);
  expect(room(18.68, 2)).toEqual(['standing', 'kerbs']);
  expect(room(18.4, 1)).toEqual([]);
  expect(room(18.4, 2)).toEqual(['standing']);
  // Without drawings what stands there is a cell, which shows from farther away.
  expect(room(17.5, 1, false)).toEqual(['standing']);
  expect(room(16, 1, false)).toEqual([]);
});

it('counts the crowd of an event, whom nobody simulates', () => {
  const crowd = [agent(-4, 30, 'person'), agent(30, 30, 'person')].map((of) => ({ agent: of }));
  expect(seen(frame('paving', { crowd }))).toEqual(['people']);
  expect(seen(frame('paving', { crowd: crowd.slice(0, 1) }))).toEqual([]);
  expect(seen(frame('tree_crown', { crowd }))).toEqual([]);
});

it('finds flowers and shrubs where the ground is open and near enough to grow them', () => {
  const grows = (...of: Parameters<typeof frame>) =>
    lookAround(frame(...of)).seen.includes('plants');
  expect(grows('park')).toBe(true);
  // Unmapped ground grows them too; a street and a roof do not. A wood has bushes.
  expect(grows(undefined)).toBe(true);
  for (const cls of ['road_mid', 'building', 'water_area'] as const)
    expect(grows(cls), cls).toBe(false);
  expect(grows('trees')).toBe(true);
  // Too far for one to have a drawing.
  expect(grows('park', {}, [], 18)).toBe(false);
  // By a house there are pots where elsewhere only grass comes up.
  const patch = (i: number) =>
    Array.from({ length: 9 }, (_, k) => {
      const [x, y] = [3 * (i % 19) + (k % 3), 3 * Math.floor(i / 19) + Math.floor(k / 3)];
      return [x, y, 'grass'] as const;
    });
  const bare = Array.from({ length: 361 }, (_, i) => patch(i)).filter((at) => !grows('paving', {}, at)); // prettier-ignore
  expect(bare.some((at) => grows('building_part', {}, at))).toBe(true);
  // A row of plants grows along a wall with open ground before it.
  const row = { tiles: tiles(mark(TileMark.hedge, [20, 30.5], [40, 30.5])) };
  const yard = [28, 29, 30, 31].flatMap((x) => [29, 30, 31].map((y) => [x, y, 'grass'] as const));
  expect(grows('paving', row, yard)).toBe(true);
  expect(grows('paving', row, yard, 19)).toBe(false);
  // The ground is open at its end only.
  expect(grows('paving', row, [[21, 30, 'grass']])).toBe(false);
  // Nobody knows what is before its middle, off the screen.
  const past = { tiles: tiles(mark(TileMark.hedge, [50, 30.5], [80, 30.5])) };
  const lawn = [54, 55, 56, 57, 58, 59].flatMap((x) => [29, 30].map((y) => [x, y, 'grass'] as const)); // prettier-ignore
  expect(grows('paving', past, lawn)).toBe(false);
  // Before the ground is known nothing is claimed.
  const { read } = frame('park');
  expect(grows('park', { read: { ...read, ground: undefined } })).toBe(false);
});

it('names the installations on screen, each from where it is drawn', () => {
  const installations = [
    { id: 'tree', label: 'Tree' },
    { id: 'lights', label: 'Lights' },
    { id: 'rides', label: 'Rides' },
  ];
  const fixture = (record: object) =>
    ({ kind: 'season-installation', record }) as unknown as StreetFixture;
  const tree = fixture({
    kind: 'christmas-tree',
    installation: 'tree',
    at: at(30, 30),
    radius_m: 3,
  });
  const rides = (x: number, size_m: [number, number], angle_deg = 0) =>
    fixture({ kind: 'carnival', style: 'midway', installation: 'rides', at: at(x, 30), size_m, angle_deg }); // prettier-ignore
  // Its ends are off the screen, and it hangs across.
  const lights = fixture({
    kind: 'light-string',
    installation: 'lights',
    from: at(-10, 30),
    to: at(70, 30),
  });
  const names = (zoom: number, fixtures: StreetFixture[]) =>
    lookAround(frame('park', { fixtures, installations }, [], zoom)).installations;
  const far = rides(90, [40, 40]);
  expect(names(20, [tree, far, lights])).toEqual(['Tree', 'Lights']);
  expect(names(18.5, [tree, far, lights])).toEqual(['Tree']);
  expect(names(18, [tree, far, lights])).toEqual([]);
  // On a low tier the cells make them all.
  const low = { fixtures: [tree, far, lights], installations, streets: false };
  expect(lookAround(frame('park', low, [], 18)).installations).toEqual(['Tree', 'Lights']);
  // A fair reaches as far as its grounds: from 60 m off the edge, over all the screen, or turned.
  expect(names(18, [rides(90, [130, 10])])).toEqual(['Rides']);
  expect(names(18, [rides(30, [400, 400])])).toEqual(['Rides']);
  expect(names(18, [rides(90, [10, 130])])).toEqual([]);
  expect(names(18, [rides(90, [10, 130], 90)])).toEqual(['Rides']);
  const canopy = (x: number) =>
    fixture({ kind: 'decorated-canopy', installation: 'lights', at: at(x, 30), radius_m: 9 });
  expect(names(18, [canopy(64)])).toEqual(['Lights']);
  expect(names(18, [canopy(65)])).toEqual([]);
});

it('sees a fish where one breaks the water, and the ring it leaves, but none on land', () => {
  // The view's 60 by 60 cells are characters here, some way into one.
  const fish = {
    base: [4090, 70],
    offset: [4, 3],
    box: [10, 10],
    width: 600,
    height: 600,
    time: 0,
  } as const;
  const leaps = (time: number) => {
    const all: { x: number; y: number }[] = [];
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        // The ground's characters are counted round again past 4095, as in the shaders.
        const { dx, dy, age } = leapAt([(4090 + x) & 4095, 70 + y], time);
        if (!dx && !dy && age <= LEAPS.out + LEAPS.ring) all.push({ x, y });
      }
    return all;
  };
  const times = Array.from({ length: 360 }, (_, i) => i / 4);
  const at = times.find((time) => leaps(time).length === 1)!;
  const { x, y } = leaps(at)[0]!;
  const of = (ground: RenderClass, there: RenderClass, time = at) =>
    seen(frame(ground, { fish: { ...fish, time } }, [[x, y, there]]));
  expect(of('park', 'water_river')).toEqual(['fish']);
  expect(of('park', 'water_area')).toEqual(['fish']);
  expect(of('water_river', 'tree_crown')).toEqual([]);
  expect(of('water_sea', 'water_sea')).toEqual([]);
  // Most of the time the water is still; and none leap where the drawing has none.
  const calm = times.find((time) => !leaps(time).length)!;
  expect(of('water_river', 'water_river', calm)).toEqual([]);
  expect(seen(frame('water_river'))).toEqual([]);
  expect(seen(frame('water_river', { fish: { ...fish, time: at }, streets: false }))).toEqual([]);
});

it('sees fireflies where their trees are on the screen', () => {
  const [here, away] = [at(20, 20), at(-20, 20)];
  expect(seen(frame('grass', { fireflies: [away, here] }))).toEqual(['fireflies']);
  expect(seen(frame('grass', { fireflies: [away] }))).toEqual([]);
});

it('sees puddles on wet streets and paving, sooner by a kerb, and none on grass or soil', () => {
  for (const cls of ['road_mid', 'paving', 'path', 'parking'] as const) {
    expect(seen(frame(cls, { wet: 1 })), cls).toContain('puddles');
    expect(seen(frame(cls, { wet: 0 })), cls).not.toContain('puddles');
  }
  for (const cls of ['park', 'terrain', 'water_river', 'building_part'] as const)
    expect(seen(frame(cls, { wet: 1 })), cls).toEqual([]);
  // A school's class is its yard, and the roofs in it, whose slopes the class buffer keeps in blue.
  const school = frame('building_school', { wet: 1 });
  expect(seen(school)).toEqual(['puddles']);
  const texels = school.read.texels.map((value, i) => (i % 4 === 2 ? 20 : value));
  expect(seen({ ...school, read: { ...school.read, texels } })).toEqual([]);
  expect(seen(frame('road_mid', { wet: 1, streets: false }))).toEqual([]);
  expect(seen(frame('road_mid', { wet: 1 }, [], 15))).toEqual([]);
  // On the same ground again: none while it dries, and there once it rains.
  const drying = frame('road_mid', { wet: 0.02 });
  for (const wet of [0.02, 0.01, 0.02]) expect(seen({ ...drying, wet }), `${wet}`).toEqual([]);
  expect(seen({ ...drying, wet: 1 })).toEqual(['puddles']);
  // Under a little cloud, and nowhere else.
  const cloud = { id: 1, at: at(30, 30), radiusM: 16, rain: 1, wet: 1 };
  const dry = frame('road_mid', { showers: [cloud] });
  expect(seen(dry)).toEqual(['puddles']);
  expect(seen({ ...dry, showers: [{ ...cloud, at: at(90, 30) }] })).toEqual([]);
  expect(seen(dry)).toEqual(['puddles']);
  const narrow = Array.from({ length: (SIZE * SIZE) / 2 }, (_, i) => {
    return [2 * (i % 30) + 1, Math.floor(i / 30), 'park'] as const;
  });
  const first = (over: typeof narrow) =>
    Array.from({ length: 101 }, (_, i) => i / 100).find((wet) =>
      seen(frame('road_mid', { wet }, over)).includes('puddles'),
    )!;
  expect(first(narrow)).toBeLessThan(first([]));
});

it('sees the rainwater that runs down a street, also from afar', () => {
  expect(seen(frame('road_mid', { runoff: true }))).toEqual(['runoff']);
  expect(seen(frame('road_mid', { runoff: false }))).toEqual([]);
  expect(seen(frame('road_mid', { runoff: true }, [], 13))).toEqual(['runoff']);
});

it('sees a flood in the streets and beside them, instead of puddles, and from afar only in them', () => {
  // Low ground all over the view, where it stands deep on the street and just over the kerb.
  const flood = (level: number, radius = 1e4) => ({
    level,
    lowlands: [{ at: [4060, 4060] as [number, number], radius }],
  });
  const wet = { wet: 1, flood: flood(1) };
  for (const cls of ['road_mid', 'paving', 'park', 'terrain'] as const)
    expect(seen(frame(cls, wet)), cls).toEqual(['flood']);
  // Water of their own, and roofs.
  for (const cls of ['water_river', 'farmland', 'building_part', 'tree_crown'] as const)
    expect(seen(frame(cls, wet)), cls).not.toContain('flood');
  expect(seen(frame('road_mid', { wet: 1 }))).toEqual(['puddles']);
  expect(seen(frame('road_mid', { wet: 1, flood: flood(0.02, 1) }))).toEqual(['puddles']);
  expect(seen(frame('road_mid', wet, [], 15))).toEqual(['flood']);
  expect(seen(frame('park', wet, [], 15))).toEqual([]);
  // Small streets are left out there, but for those under water.
  for (const cls of ['road_mid', 'road_minor'] as const)
    expect(seen(frame(cls, wet, [], 15)), cls).toEqual(['flood']);
});

it('sees the mud in the streets and beside them once the water has gone, near by, for as long as it lies', () => {
  const lowlands = [{ at: [4060, 4060] as [number, number], radius: 1e4 }];
  const after = (level: number, age: number) => ({
    flood: { level, lowlands, mire: { peak: 1, age } },
  });
  expect(seen(frame('road_mid', after(1, 0)))).toEqual(['flood']);
  expect(seen(frame('road_mid', after(0, 270)))).toEqual(['mud']);
  expect(seen(frame('park', after(0, 270)))).toEqual(['mud']);
  // It is thinner there, and goes sooner.
  expect(seen(frame('road_mid', after(0, 480)))).toEqual(['mud']);
  expect(seen(frame('park', after(0, 480)))).toEqual([]);
  expect(seen(frame('building_part', after(0, 270)))).toEqual([]);
  expect(seen(frame('road_mid', after(0, 270), [], 15))).toEqual([]);
  // The same ground, as it dries, and as another flood goes down.
  const street = frame('road_mid', after(0, 690));
  expect(seen(street)).toEqual([]);
  expect(seen({ ...street, ...after(0, 695) })).toEqual([]);
  expect(seen({ ...street, ...after(0, 270) })).toEqual(['mud']);
});

it('sees mist where some lies on the water, and none over land, once it lifts or from afar', () => {
  const dawn = { mist: 0.75, mistOffset: [0, 0] } as const;
  expect(seen(frame('water_river', dawn))).toEqual(['mist']);
  expect(seen(frame('water_area', dawn))).toEqual(['mist']);
  expect(seen(frame('park', dawn))).toEqual([]);
  expect(seen(frame('water_river', { ...dawn, mist: 0 }))).toEqual([]);
  expect(seen(frame('water_river', { ...dawn, mist: 0.01 }))).toEqual([]);
  expect(seen(frame('water_river', { ...dawn, streets: false }))).toEqual([]);
  expect(seen(frame('water_river', dawn, [], 15))).toEqual([]);
});

it('sees the fog over fields and what lies between them, also from afar, and near by in town', () => {
  const dawn = { fog: 0.75, fogOffset: [0, 0] } as const;
  // Over some places there is a hole in it.
  const at = (
    cls: RenderClass,
    over: Parameters<typeof frame>[2] = [],
    zoom?: number,
    fog = 0.75,
    streets = true,
  ) =>
    Array.from({ length: 6 }, (_, i) =>
      seen(
        frame(cls, { ...dawn, fog, fogOffset: [i * 977, i * 1433], streets }, over, zoom),
      ).includes('mist'),
    );
  expect(at('farmland')).toContain(true);
  // From afar it needs no drawings of the streets.
  for (const streets of [true, false])
    expect(at('farmland', [], 16, 0.75, streets)).toContain(true);
  const strip = (cls: RenderClass) => Array.from({ length: SIZE }, (_, y) => [30, y, cls] as const);
  expect(at('park', strip('farmland'))).toContain(true);
  expect(at('park', strip('water_river'))).toContain(true);
  // From afar the streets are lines over it, and it keeps to low ground.
  for (const cls of ['park', 'road_minor', 'road_major', 'paving', 'parking'] as const) {
    expect(at(cls), cls).toContain(true);
    expect(at(cls, [], 16), cls).not.toContain(true);
    // It is gone from the town before it is from the fields.
    expect(at(cls, [], 18, 0.04), cls).not.toContain(true);
  }
  for (const none of [
    at('farmland', [], 18, 0),
    at('farmland', [], 20, 0.75, false),
    at('farmland', [], 14),
    // The river has its mist, and a roof has none.
    at('water_river'),
    at('building_part', strip('water_river')),
    at('building_part', strip('road_minor'), 16),
  ])
    expect(none).not.toContain(true);
});

it("sees a cloud's shadow over any ground by day, and none at night, under a closed sky or from far up", () => {
  const clouds = {
    cloudCover: 0.7,
    cloudDetail: true,
    cloudSeed: 12,
    cloudOffset: [0, 0],
    daylight: 1,
  } as const;
  const at = (over: Partial<LookFrame['clouds']>, zoom?: number) =>
    // From one end of the field to the other, some place is in it and some is not.
    Array.from({ length: 12 }, (_, i) =>
      seen(
        frame('park', { clouds: { ...clouds, cloudOffset: [i * 97, i * 61], ...over } }, [], zoom),
      ).includes('clouds'),
    );
  expect(new Set(at({}))).toEqual(new Set([true, false]));
  expect(at({}, 16)).toContain(true);
  for (const none of [
    at({ daylight: 0 }),
    at({ cloudCover: 1 }),
    at({ cloudCover: 0 }),
    at({ cloudDetail: false }),
    at({}, 13),
  ])
    expect(none).not.toContain(true);
});

it('sees the clouds on the mountain from near and far, while there are any in view', () => {
  for (const zoom of [15, 19]) {
    expect(seen(frame('park', { mountainClouds: true }, [], zoom))).toContain('mountain-clouds');
    expect(seen(frame('park', { mountainClouds: false }, [], zoom))).not.toContain(
      'mountain-clouds',
    );
  }
});

it("sees the mountain's shadow, and the fog down its valleys, from near and far", () => {
  for (const zoom of [15, 19]) {
    expect(seen(frame('park', { mountainShade: true }, [], zoom))).toContain('mountain-shade');
    expect(seen(frame('park', { valleyFog: true }, [], zoom))).toContain('valley-fog');
    const none = seen(frame('park', { mountainShade: false, valleyFog: false }, [], zoom));
    expect(none).not.toContain('mountain-shade');
    expect(none).not.toContain('valley-fog');
  }
});

it('sees moods, and a shell only while some of it is over the canvas', () => {
  const shells = (...of: number[]) => ({ shells: Float32Array.from(of), width: 800, height: 600 });
  expect(seen(frame('road_mid', { moods: true }))).toEqual(['moods']);
  expect(seen(frame('road_mid', { fireworks: shells(-20, 300, 1, 50) }))).toEqual(['fireworks']);
  for (const past of [
    [-60, 300],
    [860, 300],
    [400, -60],
    [400, 660],
  ] as const)
    // prettier-ignore
    expect(seen(frame('road_mid', { fireworks: shells(...past, 1, 50) })), past.join()).toEqual([]);
  expect(seen(frame('road_mid', { fireworks: shells(400, 300, 1, 0) }))).toEqual([]);
  // They show from afar as well.
  expect(seen(frame('road_mid', { fireworks: shells(9, 9, 1, 9) }, [], 15))).toEqual(['fireworks']);
});

it.each([
  ['boats', { agents: [agent(30, 30, 'boat')] }],
  ['birds', { agents: [agent(30, 30, 'bird')] }],
  ['chickens', { agents: [agent(30, 30, 'bird', { fowl: { who: 'hen', does: 'pecks' } })] }],
  ['traffic', { agents: [agent(30, 30, 'vehicle', { vehicle: 'car' })] }],
  ['moods', { moods: true }],
  ['mountain-clouds', { mountainClouds: true }],
  ['mountain-shade', { mountainShade: true }],
  ['lamps', { fixtures: [{ kind: 'streetlight', base: at(30, 30), tip: at(30, 30) }] }, 'at once'],
] as unknown as [Seen, Partial<LookFrame>, string?][])(
  'lets %s go in their time',
  (name, there, how) => {
    const report = vi.fn();
    const look = createLookout(report);
    const listed = () =>
      (report.mock.calls.at(-1)![0] as ReturnType<typeof lookAround>).seen.includes(name);
    const on = name === 'boats' ? 'water_river' : 'road_mid';
    look(0, frame(on, there));
    expect(listed()).toBe(true);
    look(1900, frame(on));
    expect(listed()).toBe(!how);
    look(2100, frame(on));
    expect(listed()).toBe(false);
  },
);

it('says how dry the grass is, in tenths, once any is', () => {
  const report = vi.fn();
  const look = createLookout(report);
  for (const [i, dry] of [0, 0.04, 0.31, 0.33, 0.52].entries())
    look(i * 250, { ...frame('park'), dry });
  expect(report.mock.calls.map(([view]) => (view as { dry?: number }).dry)).toEqual([
    undefined,
    0.3,
    0.5,
  ]);
});

it('reports only a change, and lets whoever moves out of sight linger a moment', () => {
  const report = vi.fn();
  const look = createLookout(report);
  const last = () => report.mock.calls.at(-1)![0] as ReturnType<typeof lookAround>;
  const walker = frame('road_mid', { agents: [agent(30, 30, 'person')] });
  const empty = frame('road_mid');
  look(0, walker);
  expect(last()).toEqual({
    seen: ['details', 'kerbs', 'people', 'standing'],
    installations: [],
  });
  look(250, walker);
  look(1000, empty);
  expect(report).toHaveBeenCalledTimes(1);
  look(2200, empty);
  expect(report).toHaveBeenCalledTimes(1);
  look(2250, empty);
  expect(report).toHaveBeenCalledTimes(2);
  expect(last().seen).toEqual(['details', 'kerbs', 'standing']);
  // What stands still goes at once.
  look(2500, { ...empty, streets: false });
  expect(last().seen).toEqual(['kerbs', 'standing']);
  look(2750, { ...empty, streets: false });
  expect(report).toHaveBeenCalledTimes(3);
});

it('names the kinds of tree in flower on screen, from afar as well', () => {
  const species = cityTrees({
    mix: { dome: 1 },
    source: 'test',
    kinds: [
      { name: 'Narra', source: 'test', look: 'dome', share: 0.5, flowers: { months: Array<number>(12).fill(1), color: '#ffd21f', carpet: 1 } },
    ],
  }); // prettier-ignore
  const trees = (x: number) => ({ records: packTrees([[x, 2048, 20, 8, 3, 0]]) });
  const year = (flowers: number, lately = 1) => ({ dry: 0, river: 0, kinds: [{ flowers, leaves: 1, turning: 0, lately, before: lately }] }); // prettier-ignore
  const blooms = (x: number, flowers: number, zoom = 20) =>
    lookAround(
      frame('park', { species, year: year(flowers), tiles: [{ tile: TILE, mesh: { trees: trees(x) } }] }, [], zoom), // prettier-ignore
    ).blooms;
  expect(blooms(2048, 1)).toEqual([{ name: 'Narra', color: 0xffd21f }]);
  expect(blooms(2048, 1, 16.5)).toEqual([{ name: 'Narra', color: 0xffd21f }]);
  // Farther out no tree is drawn by itself, though a past year's tiles have them.
  expect(blooms(2048, 1, 15.5)).toBeUndefined();
  expect(blooms(2048, 0)).toBeUndefined();
  expect(blooms(100, 1)).toBeUndefined();
  // And those that have come into new leaves.
  const sprouts = (x: number, lately: number) =>
    lookAround(
      frame('park', { species, year: year(0, lately), tiles: [{ tile: TILE, mesh: { trees: trees(x) } }] }, [], 20), // prettier-ignore
    ).sprouts;
  expect(sprouts(2048, 0.3)).toEqual([{ name: 'Narra', color: 0x74ff24 }]);
  expect(sprouts(2048, 0.95)).toBeUndefined();
  expect(sprouts(100, 0.3)).toBeUndefined();
});

it('sees fallen leaves about a tree that has shed in the dry months, and not under a roof', () => {
  const species = cityTrees({
    mix: { dome: 1 },
    source: 'test',
    kinds: [{ name: 'Talisay', source: 'test', look: 'dome', share: 1 }],
  });
  const leaves = (
    { on = 0.4, dry = 0.4, x = 2048 } = {},
    cls: RenderClass = 'road_mid',
    more: Partial<LookFrame> = {},
  ) => {
    const year = {
      dry,
      river: 0,
      kinds: [{ flowers: 0, leaves: on, turning: 0, lately: 1, before: 1 }],
    };
    const trees = { records: packTrees([[x, 2048, 20, 8, 3, 0]]) };
    const tiles = [{ tile: TILE, mesh: { trees } }];
    return seen(frame(cls, { species, year, tiles, lay: [1, 0], ...more })).includes('drifts');
  };
  expect(leaves()).toBe(true);
  expect(leaves({}, 'park')).toBe(true);
  expect(leaves({ on: 1 })).toBe(false);
  // In December they are wet and rot, whatever has dropped.
  expect(leaves({ dry: 0 })).toBe(false);
  expect(leaves({ x: 100 })).toBe(false);
  expect(leaves({}, 'building_part')).toBe(false);
  // Neither a low tier nor a past year draws any.
  expect(leaves({}, 'road_mid', { lay: undefined })).toBe(false);
});

it('sees dry weeds on open ground in the dry months, from where the houses are drawn', () => {
  const weeds = (dry: number, zoom = 15, cls?: RenderClass) =>
    lookAround(frame(cls, { dry }, [], zoom)).seen.includes('weeds');
  expect(weeds(0.5)).toBe(true);
  expect(weeds(0.5, 19)).toBe(true);
  expect(weeds(0)).toBe(false);
  expect(weeds(0.5, 12.6)).toBe(false);
  // The grass has a line of its own, and a roof or a street no weeds.
  for (const cls of ['grass', 'building', 'road_major'] as const)
    expect(weeds(0.5, 15, cls), cls).toBe(false);
  // Nor has a gap between houses.
  const rows = Array.from({ length: 60 * 60 }, (_, i) => [i % 60, Math.floor(i / 60), 'building'] as const).filter(([x]) => x % 4); // prettier-ignore
  expect(lookAround(frame(undefined, { dry: 0.5 }, rows, 15)).seen).not.toContain('weeds');
});
