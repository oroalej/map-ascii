/**
 * What is on screen now of all that the classes on screen (`classeschange`) cannot tell, for the
 * legend (legend.ts): whoever moves, the paint on the streets, what stands beside them, and what
 * grows by itself. Each is looked up where its drawing is (drawings/), and the last read of the
 * class buffer says what hides it. Part of the drawings' module: before that is loaded, nobody who
 * moves is drawn, and the legend leaves out the street paint and furniture the cells make.
 */
import {
  carnivalRing,
  offsetUtility,
  PEDDLER_SERVINGS,
  pointInPolygon,
  type CameraState,
  type PeddlerServing,
} from '@atlas/shared';
import { asciiBox } from './ascii';
import { ASCII, characterMeters, FITS, isFar, TINY, treesShow } from './characters';
import { classId } from './classes';
import { isKite, isPut } from './drawings/agents';
import { groundBits } from './drawings/cover';
import { cloudDepth } from './drawings/clouds';
import { made } from './drawings/streets';
import { FESTIVE } from './festive/rows';
import type { FestiveSeen } from './festive/types';
import { lifeFocusOf, type LifeFocus } from './focus';
import { cellHash } from './glyphs/select';
import { metersPerCssPx, type GridPlacement } from './grid';
import { showerOver, type Cloudburst } from './life/cloudburst';
import { CellBit, STREETLIGHT } from './life/config';
import { DRIFTS, driftSeason, driftUnder } from './life/drifts';
import type { StreetFixture } from './life/fixtures';
import { FLOOD, floodAt, type FloodView } from './life/flood';
import { LampState } from './life/lights';
import { muddyAt, type Mire } from './life/mire';
import { fogFrom, LOW, LOW_RING, mistAt } from './life/mist';
import { driesAt, weedsDry } from './life/patches';
import { isAloft } from './life/pointed';
import type { LngLatBounds } from './life/procession';
import type { Known, VisibleAgent } from './life/simulate';
import { puddleAt } from './life/puddles';
import { leapAt, LEAPS } from './life/rings';
import { shadowAt, SKY, type Meters } from './life/sky';
import { fogOver } from './life/street-fog';
import type { ThrongCell } from './life/throng';
import { clipUtilityLine } from './life/utilities';
import { VEHICLES } from './life/vehicles';
import type { Weather } from './passes';
import type { YearNow } from './life/year';
import { leastRank, RoadRank } from './raster/road-records';
import { AWNING, HEDGE, MARK_STRIDE, TileMark } from './raster/tile-marks';
import { lngLatToTile, metersPerUnit, tileToLngLat } from './raster/tile-space';
import { TREE_STRIDE } from './raster/tree-records';
import { COVER } from './shaders/drawings/shown';
import { PAVED, VEILED, WET } from './shaders/drawings/fog';
import { Ground, UNDER } from './shaders/drawings/streets';
import { TENDED, WILD } from './shaders/drawings/trees';
import { woodsStand } from './life/woods';
import { BUSH } from './shaders/trees';
import {
  bloomsWithin,
  sproutsWithin,
  treeLook,
  treeNow,
  type CityTrees,
  type TreeTile,
} from './species';
import { BUSHES, BUSHY, crownOver, lattice, OPEN } from './trees';

/** What only an accident brings (life/crash.ts): what it did and left behind, the police on foot, and the tow truck. */
export type AtCrash = 'accident' | 'officer' | 'towtruck' | 'checkpoint';
/**
 * What the legend asks after: whoever moves, by group, the season's own of them, and the rest.
 * What is sold on foot (`cup`) counts while someone has it in their hand.
 * `details`: that what only has a drawing of its own shows at all, which a low tier goes without:
 * there the map's cells still make lamps, signals and paint, but no poles or pennants. `standing` and
 * `kerbs`: that a character covers little enough ground for what stands in the streets, and for their
 * kerbs and what hangs over them. `sidewalks` are mapped, and `verges` derived: drawn where nothing
 * is, and at the ends of crosswalks. `lamps`: streetlights as they are drawn on the streets, or
 * their light; on a low tier the cells report them (`fixtureschange`).
 */
export type Seen =
  | LifeFocus
  | AtCrash
  | 'stalls'
  | 'tarps'
  | 'covers'
  | 'visitors'
  | 'congregations'
  | PeddlerServing
  | 'moods'
  | 'fish'
  | 'puddles'
  | 'drifts'
  | 'treads'
  | 'fluff'
  | 'rafts'
  | 'river-weeds'
  | 'roost'
  | 'swallows'
  | 'flood'
  | 'mud'
  | 'runoff'
  | 'banks'
  | 'rapids'
  | 'creek-mouths'
  | 'fireflies'
  | 'frogs'
  | 'termites'
  | 'screens'
  | 'billboards'
  | 'landfill'
  | 'building-ground'
  | 'machine-yard'
  | 'power-yard'
  | 'loading-yard'
  | 'works'
  | 'large-fields'
  | 'open-country'
  | 'power-station'
  | 'closed-road'
  | 'road-lights'
  | 'maze'
  | 'playground'
  | 'young-forest'
  | 'courts'
  | 'pumps'
  | 'golf'
  | 'golfcart'
  | 'hot-springs'
  | 'soakers'
  | 'night-tables'
  | 'grills'
  | Known
  | 'corn'
  | 'sugarcane'
  | 'upland'
  | 'huts'
  | 'thresher'
  | 'burnt'
  | 'vegetables'
  | 'pasture'
  | 'hedges'
  | 'whirls'
  | 'mist'
  | 'valley-fog'
  | 'clouds'
  | 'mountain-clouds'
  | 'mountain-shade'
  | 'fireworks'
  | FestiveSeen
  | 'details'
  | 'standing'
  | 'kerbs'
  | 'sidewalks'
  | 'verges'
  | 'dirt-roads'
  | 'concrete-streets'
  | 'bridges'
  | 'driveways'
  | 'lots'
  | 'crosswalks'
  | 'stop-lines'
  | 'humps'
  | 'asphalt'
  | 'one-way'
  | 'furniture'
  | 'lamps'
  | 'shops'
  | 'plants'
  | 'weeds';
/**
 * All of it on screen, the names of the season's installations there, and the kinds of tree in flower
 * with the color of their flowers, 0xRRGGBB, or of the fluff in their pods.
 */
export type InView = {
  seen: readonly Seen[];
  installations: readonly string[];
  blooms?: readonly { name: string; color: number; fluff?: boolean }[];
  /** And those that have come into new leaves, with the color of these. */
  sprouts?: readonly { name: string; color: number }[];
  /** How much of the city's grass is dry by now, in tenths; left out while none is (life/year.ts). */
  dry?: number;
};

type Point = readonly [number, number];
/** The part of the class buffer that was on screen when it was last read. */
export type ClassRead = {
  /** RGBA, the class in red. */
  texels: Uint8Array;
  left: number;
  top: number;
  width: number;
  height: number;
  toCell: GridPlacement['toCell'];
  /** Where on the ground its grid starts, and how far a cell goes (life/sky.ts `skyGrid`). */
  ground?: { meterOrigin: Meters; meterStep: Meters } | undefined;
};

export type LookFrame = {
  camera: CameraState;
  /** Device px to a CSS px, as the map is drawn: characters take whole ones. */
  dpr: number;
  bounds: LngLatBounds;
  read: ClassRead;
  agents: readonly VisibleAgent[];
  /** Whom an old year's everyday life shows there (surroundings.ts `groupsInView`). */
  everyday?: readonly LifeFocus[];
  /** What today's event or season shows there besides its people (festive.ts). */
  festive?: readonly FestiveSeen[] | undefined;
  /** Whoever the visitor carries, over everything else (carry.ts). */
  carried?: VisibleAgent;
  /** An event's crowd, whom nobody simulates (life/throng.ts). */
  crowd: readonly Pick<ThrongCell, 'agent'>[] | undefined;
  /** Whether anyone's mood shows over their head. */
  moods: boolean;
  /**
   * Where the characters are (ascii.ts `asciiGrid`) on a canvas so large, device px, and the time a
   * fish goes by (life/rings.ts), s. None where no fish leaps.
   */
  fish:
    | { base: Point; offset: Point; box: Point; width: number; height: number; time: number }
    | undefined;
  /** How wet the streets are, 0–1 (life/rain.ts). */
  wet: number | undefined;
  /** The water that stands in the low streets (life/flood.ts); absent while they are dry. */
  flood?: FloodView | undefined;
  /** The visitor's little clouds (touch/cloud.ts), under which they are wetter. */
  showers?: readonly Cloudburst[];
  /** The trees where fireflies are out (touch/fireflies.ts). */
  fireflies?: readonly Point[] | undefined;
  /** Whether frogs sit and call somewhere (wildlife/frogs.ts). */
  frogs?: boolean;
  /** Whether rainwater runs down a street in view, also from afar (runoff/reach.ts). */
  runoff?: boolean | undefined;
  /** What else of the main thread's own is there without being an agent (wildlife/index.ts). */
  wild?: readonly Seen[];
  /** What stands in the fields that is not rice (fields/index.ts), also from afar. */
  crops?: readonly Seen[];
  /** Whether the streets show how old their asphalt is (pavement.ts): in no other year than its own. */
  ages?: boolean;
  /** Whether the empty lots are grown over (life/empty-lots.ts): as `ages`, and where the pack says when. */
  lots?: boolean;
  /** How thick the dawn's mist lies, 0-1, and how far it has drifted, m (life/sky.ts). */
  mist?: number;
  mistOffset?: Meters;
  /** The same for its fog over the fields. */
  fog?: number;
  fogOffset?: Meters;
  /** The clouds over the ground (passes.ts `Weather`), and how bright the day is, 0-1. */
  clouds?: Required<Pick<Weather, 'cloudCover' | 'cloudDetail' | 'cloudSeed' | 'cloudOffset'>> &
    Pick<Weather, 'cloudShadows' | 'clouds' | 'shaded'> & { daylight: number };
  /** Whether any of the clouds on the pack's mountain are in view (mountain/). */
  mountainClouds?: boolean;
  /** Whether its morning shadow lies on some of the view, or the fog that comes down its valleys. */
  mountainShade?: boolean;
  valleyFog?: boolean;
  /** How much of the city's grass is dry, 0-1 (life/year.ts). */
  dry?: number;
  /** Whether the streets have drawings of their own (drawings/streets.ts), which a low tier goes without. */
  streets: boolean;
  tiles: readonly (TreeTile & { mesh: { marks?: Float32Array } })[];
  /** Which trees the city has (species.ts), and the time of its year. */
  species?: CityTrees;
  year?: YearNow;
  /** Which way the wind lays what they shed (passes.ts `Weather`), where that is drawn. */
  lay?: Weather['lay'];
  fixtures: readonly StreetFixture[];
  /** Whether the streetlights are on. */
  lit: boolean;
  /** The season's installations, by id. */
  installations: readonly { id: string; label: string }[] | undefined;
  /** The shells in the air (fireworks-pass.ts), and the canvas they are over, device px. */
  fireworks: { shells: Float32Array; width: number; height: number } | undefined;
};

/** The class in a cell of the read; undefined off the screen, where nothing is known. */
function classAt({ texels, left, top, width, height }: ClassRead, col: number, row: number) {
  const x = Math.floor(col) - left,
    y = Math.floor(row) - top;
  return x < 0 || y < 0 || x >= width || y >= height ? undefined : texels[4 * (y * width + x)]!;
}
/**
 * Crowns and roofs lie over whoever is there. A school's class may be its grounds, which only its
 * height would tell; but nobody walks through its buildings, so whoever is on it is on those.
 */
const covered = (cls: number | undefined) =>
  cls !== undefined && (groundBits[cls]! & (COVER | CellBit.grounds)) === COVER;
/** A boundary is a line over the ground, or the water, that is beside it. */
const LIMITS = [classId('admin_city'), classId('admin_subdivision')];
/** A boat shows on water only. */
const ashore = (cls: number | undefined) =>
  cls !== undefined && !LIMITS.includes(cls) && !(groundBits[cls]! & CellBit.boat);

const within = ([west, south, east, north]: LngLatBounds, [lng, lat]: Point) =>
  lng >= west && lng <= east && lat >= south && lat <= north;
/** The bounds, so many m wider on every side. */
function spread([west, south, east, north]: LngLatBounds, meters: number): LngLatBounds {
  const [lng, lat] = offsetUtility([west, south], meters, meters);
  return [2 * west - lng, 2 * south - lat, east + lng - west, north + lat - south];
}

/** What of an accident or a checkpoint of the police an agent is. */
function atCrash({ people, tow, vehicle, works, wreck }: VisibleAgent): AtCrash[] {
  if (people?.[0]?.kind === 'officer') return ['officer'];
  if (works?.yard) return [];
  if (works?.kind === 'barrier' || works?.kind === 'floodlight') return ['checkpoint'];
  const left = works?.kind === 'skid' || works?.kind === 'shards';
  const hit: AtCrash[] = wreck || left || tow?.load ? ['accident'] : [];
  return vehicle === 'towtruck' ? [...hit, 'towtruck'] : hit;
}
/** Within how many m of it cones and whoever is at work are there because of it. */
const AROUND = 20;

/**
 * What the legend calls an agent, and what they have in their hand where a character covers no more
 * than `meters`: nothing for a rope, a barrier, a stage or a ball.
 */
function namesOf(agent: VisibleAgent, meters: number): readonly Seen[] {
  // A bag at the curb is no work site.
  if (agent.works?.kind === 'sack') return [];
  // What lies in a yard has the yard's own name (grounds/index.ts).
  if (agent.works?.yard) return [];
  if (agent.works && atCrash(agent).length) return atCrash(agent);
  if (agent.works || agent.branch) return [lifeFocusOf(agent)];
  if (agent.known) return [agent.known];
  if (agent.line || agent.prop || agent.eventFootprint || agent.eventScenery) return [];
  const stall = agent.season === 'stalls' ? 'stalls' : lifeFocusOf(agent);
  if (agent.tarp) return [stall, 'tarps'];
  if (agent.cover) return [stall, 'covers'];
  if (agent.season === 'stalls') return [stall];
  if (agent.holds && meters <= FITS.standing) return ['people', agent.holds];
  return agent.season ? ['people', agent.season] : [lifeFocusOf(agent), ...atCrash(agent)];
}
/** An agent's middle, and the ends of a long one. */
function reaches({ lng, lat, ahead, vehicle }: VisibleAgent): Point[] {
  const half = vehicle && ahead ? VEHICLES[vehicle].length / 2 : 0;
  const [dx, dy] = half ? [(ahead![0] - lng) * half, (ahead![1] - lat) * half] : [0, 0];
  return half ? [[lng, lat], [lng + dx, lat + dy], [lng - dx, lat - dy]] : [[lng, lat]]; // prettier-ignore
}

type Class = number | undefined;
const lies = (...grounds: number[]) => {
  return (cls: Class) => cls !== undefined && grounds.includes(made[cls]!);
};
const open = (cls: Class) => cls !== undefined && OPEN[cls] === 1;
const hung = lies(Ground.street, Ground.walk);
const leaves = classId('tree_crown');
/** Whether an awning shows on a wall here, with a street before it (`before`: so many m out). */
function awning(cls: Class, before: (out: number) => Class): boolean {
  if (cls === undefined || cls === leaves) return false;
  for (let i = 1; i <= AWNING.steps; i++) if (hung(before(i * AWNING.step))) return true;
  return false;
}
/**
 * What a tile's marks are (raster/tile-marks.ts): up to how many m a character they show, and on
 * what. The ground tells whether a sidewalk, an awning or a row of plants is there at all.
 */
const MARKS: Readonly<Record<number, readonly [Seen, number, typeof awning]>> = {
  [TileMark.furniture]: ['furniture', FITS.standing, (cls) => !covered(cls)],
  [TileMark.crosswalk]: ['crosswalks', Infinity, (cls) => !covered(cls)],
  [TileMark.stop]: ['stop-lines', Infinity, (cls) => !covered(cls)],
  [TileMark.hump]: ['humps', Infinity, (cls) => !covered(cls)],
  [TileMark.arrow]: ['one-way', FITS.arrows, (cls) => !covered(cls)],
  [TileMark.sidewalk]: ['sidewalks', Infinity, lies(Ground.walk)],
  [TileMark.verge]: ['verges', FITS.kerbs, lies(Ground.earth)],
  [TileMark.pad]: ['verges', Infinity, lies(Ground.walk)],
  [TileMark.awning]: ['shops', FITS.awnings, awning],
  [TileMark.hedge]: ['plants', Infinity, open],
  [TileMark.bridge]: ['bridges', Infinity, (cls) => !covered(cls)],
  [TileMark.drive]: ['driveways', FITS.standing, lies(Ground.earth)],
  [TileMark.lot]: ['lots', FITS.standing, lies(Ground.earth, Ground.grass, Ground.spot)],
  [TileMark.dirt]: ['dirt-roads', Infinity, lies(Ground.street, Ground.walk)],
  [TileMark.concrete]: ['concrete-streets', Infinity, lies(Ground.street)],
};
/** How many cells apart a mark is looked for along its line. */
const STRIDE = 2;
function findMarks(
  { bounds, camera, read, streets, tiles, lots }: LookFrame,
  meters: number,
  seen: Set<Seen>,
) {
  const [west, south, east, north] = bounds;
  // The view's corners in cells: everything between is as far along in a tile's units.
  const from = read.toCell(west, north),
    to = read.toCell(east, south);
  const [cols, rows] = [to[0] - from[0], to[1] - from[1]];
  const at = ([x, y]: Point) => classAt(read, from[0] + x, from[1] + y);
  // Rows of plants come once bushes are half grown (trees.ts `low`).
  const [few, all] = BUSHES.from;
  const hedges = 1 / metersPerCssPx(camera) > (few + all) / 2;
  for (const { tile, mesh } of tiles) {
    const { marks = [] } = mesh;
    const a = lngLatToTile(tile, west, north),
      b = lngLatToTile(tile, east, south);
    const unit = metersPerUnit(tile);
    const place = (x: number, y: number): [number, number] => [
      ((x - a.x) / (b.x - a.x)) * cols,
      ((y - a.y) / (b.y - a.y)) * rows,
    ];
    for (let i = 0; i < marks.length; i += MARK_STRIDE) {
      const kind = marks[i]!;
      const [name, most, shows] = MARKS[kind]!;
      // Without drawings of their own, these show as the cells they are in, from however far.
      const cells = !streets && (kind === TileMark.furniture || kind === TileMark.arrow);
      if ((meters > most && !cells) || seen.has(name)) continue;
      if (kind === TileMark.lot && !lots) continue;
      if (
        kind >= TileMark.dirt || kind === TileMark.verge
          ? !streets
          : kind === TileMark.hedge && !hedges
      )
        continue;
      const [ax, ay, bx, by] = [marks[i + 1]!, marks[i + 2]!, marks[i + 3]!, marks[i + 4]!];
      // Most of a tile is off the screen.
      if ((ax < a.x && bx < a.x) || (ax > b.x && bx > b.x)) continue;
      if ((ay < a.y && by < a.y) || (ay > b.y && by > b.y)) continue;
      const ends = [place(ax, ay), place(bx, by)] as const;
      const line = clipUtilityLine(...ends, cols, rows);
      if (!line) continue;
      // The way out of a wall: its building is on the right.
      const long = Math.hypot(bx - ax, by - ay) * unit || 1;
      const out = place(a.x + (by - ay) / long, a.y + (ax - bx) / long);
      const before = (x: number, y: number) => (meters: number) =>
        at([x + out[0] * meters, y + out[1] * meters]);
      if (kind === TileMark.hedge) {
        // The ground before its middle says whether there is a row at all; off the screen, nobody knows.
        const [x, y] = [0, 1].map((k) => (ends[0][k]! + ends[1][k]!) / 2) as [number, number];
        if (!open(before(x, y)(HEDGE.open))) continue;
      }
      const [[x0, y0], [x1, y1]] = line;
      const steps = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / STRIDE);
      for (let k = 0; k <= steps && !seen.has(name); k++) {
        const along = steps ? k / steps : 0;
        const [x, y] = [x0 + (x1 - x0) * along, y0 + (y1 - y0) * along];
        if (shows(at([x, y]), before(x, y))) seen.add(name);
      }
    }
  }
}

/** What tiles have no mark of: flags, which are furniture, and streetlights, but for broken ones. */
function hardwareShown(
  { bounds, read, streets, fixtures, lit }: LookFrame,
  meters: number,
  seen: Set<Seen>,
) {
  const clear = (at: Point) =>
    within(bounds, at) && classAt(read, ...read.toCell(...at)) !== leaves;
  // The brighter half of a lamp's light reaches the screen from so far off it.
  const pool = spread(bounds, STREETLIGHT.radius / 2);
  for (const fixture of fixtures) {
    if (fixture.kind === 'flagpole') {
      if ((!streets || meters <= FITS.standing) && clear(fixture.base)) seen.add('furniture');
    } else if (
      fixture.kind === 'streetlight' &&
      !seen.has('lamps') &&
      (fixture.style === 'lantern' || fixture.state !== LampState.dead) &&
      (clear(fixture.base) ||
        clear(fixture.tip) ||
        // Switched off or without power it stands there all the same, but has no light.
        (lit && !fixture.out && within(pool, fixture.tip)))
    )
      seen.add('lamps');
  }
}

const bushy = (cls: Class) => cls !== undefined && BUSHY[cls] === 1;
const [WOODS, HEDGES] = [classId('trees'), classId('shrubs')];
const LEAFY = WILD.map((name) => !['grass', 'tuft', 'weed'].includes(name));
/** Whether a shrub or a flower comes up on the open ground: the dice of `treePlaceGlsl` for bushes. */
function plantsShow({ camera, read }: LookFrame): boolean {
  if (!read.ground || 1 / metersPerCssPx(camera) <= BUSHES.from[0]) return false;
  const { meterOrigin, meterStep: step } = read.ground;
  const { apart } = BUSHES;
  const origin: Meters = [
    meterOrigin[0] + read.left * step[0],
    meterOrigin[1] + read.top * step[1],
  ];
  const at = (x: number, y: number) =>
    classAt(read, read.left + (x - origin[0]) / step[0], read.top + (y - origin[1]) / step[1]);
  const roofs = crownOver();
  const { first, size } = lattice(origin, step, [read.width, read.height], apart);
  const wrap = SKY.wrap / apart - 1;
  for (let i = 0; i < size[0] * size[1]; i++) {
    const site = [first[0] + (i % size[0]), first[1] + Math.floor(i / size[0])] as const;
    const [col, row] = [site[0] & wrap, site[1] & wrap];
    const h = cellHash(col + BUSH.site[0], row + BUSH.site[1]);
    const lush = (cellHash((col >> 2) + BUSH.lush[0], (row >> 2) + BUSH.lush[1]) & 255) / 255;
    const die = (h >>> 24) / 255;
    const thin = BUSH.share[0] + BUSH.share[1] * lush ** 3;
    if (die > Math.max(BUSH.floor[0], thin + BUSH.edge)) continue;
    const one = (cellHash(h & 0xffffff, BUSH.sort) >>> 24) & 15;
    const [x, y] = [0, 8].map(
      (by, k) => (site[k]! + BUSH.off[0] + (BUSH.off[1] * ((h >>> by) & 255)) / 255) * apart,
    ) as [number, number];
    const reach = BUSH.radius[0] + BUSH.radius[1] * (((h >>> 16) & 255) / 255) ** 2;
    if (![0, reach, -reach].every((by) => bushy(at(x + by, y + by)))) continue;
    // More of them round the edge of a wood, and in its clearings.
    const wood = at(x, y) === WOODS;
    let deep = 0;
    for (let k = 0; k < 8; k++) {
      const [turn, far] = [(k * Math.PI) / 4, BUSH.round[k & 1]!];
      const cls = at(x + far * Math.cos(turn), y + far * Math.sin(turn));
      if (cls === WOODS || cls === HEDGES) deep += 1 / 8;
    }
    const [clear, dense] = BUSH.floor;
    const share = wood
      ? BUSH.edge + (clear + (dense - clear) * woodsStand([x, y]) - BUSH.edge) * deep
      : thin + BUSH.edge * Math.min(2 * deep, 1);
    if (die > share) continue;
    // By a house it is tended: a pot, or a plant of the garden.
    const house = [1, -1].some(
      (by) => roofs[at(x + BUSH.house[0] * by, y + BUSH.house[1] * by) ?? 0] === 1,
    );
    if (LEAFY[one] || (house && one < TENDED.length)) return true;
  }
  return false;
}

const LIVELY = [classId('water_river'), classId('water_area')];
/**
 * Whether a fish or the ring it left is on the water: the last leap in each block of characters
 * (life/rings.ts), counted over the ground as `site` in shaders/drawings.ts does.
 */
function fishShow({ bounds, read, fish }: LookFrame): boolean {
  if (!fish) return false;
  const { base, offset, box, width, height, time } = fish;
  const [west, south, east, north] = bounds;
  const from = read.toCell(west, north),
    to = read.toCell(east, south);
  const [across, down] = LEAPS.block.map((bits) => 1 << bits) as [number, number];
  const first = base.map((at) => at & 4095) as [number, number];
  for (let y = first[1] & -down; (y - first[1]) * box[1] < height + offset[1]; y += down)
    for (let x = first[0] & -across; (x - first[0]) * box[0] < width + offset[0]; x += across) {
      const { dx, dy, age } = leapAt([x & 4095, y & 4095], time);
      if (age > LEAPS.out + LEAPS.ring) continue;
      const px = (x - dx - first[0] + 0.5) * box[0] - offset[0],
        py = (y - dy - first[1] + 0.5) * box[1] - offset[1];
      const cls = classAt(
        read,
        from[0] + (px / width) * (to[0] - from[0]),
        from[1] + (py / height) * (to[1] - from[1]),
      );
      if (cls !== undefined && LIVELY.includes(cls)) return true;
    }
  return false;
}

const street = lies(Ground.street);
const paved = lies(Ground.street, Ground.paving, Ground.walk, Ground.parking);
/**
 * Whether a cell of the read is made of this, or the grounds of a school or a church, which are paved
 * as well: the same class is the roof, which tells by its slope (shaders/cell.ts).
 */
function groundOf(
  is: typeof paved,
  { texels, left, top, width }: ClassRead,
  col: number,
  row: number,
) {
  const at = 4 * ((row - top) * width + col - left);
  const cls = texels[at]!;
  return is(cls) || (!!(groundBits[cls]! & CellBit.grounds) && !texels[at + 2]);
}
/** How far apart puddles are looked for, m: they are a few meters large. */
const APART = 0.6;
const SIDES = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const; // prettier-ignore
/** How wet the streets of a read were when no water stood there: there is none until they are wetter. */
const dry = new WeakMap<ClassRead, number>();
/** Whether water stands on the streets. */
function puddlesShow({ read, streets, wet = 0, showers = [] }: LookFrame, meters: number): boolean {
  const known = dry.get(read) ?? 0;
  if (!read.ground || !streets || (wet <= known && !showers.length)) return false;
  const { meterOrigin: from, meterStep: step } = read.ground;
  const rounds = showers.map(({ id, at, radiusM, rain, wet }) => {
    const [col, row] = read.toCell(...at);
    return {
      id,
      x: from[0] + col * step[0],
      y: from[1] + row * step[1],
      reach: radiusM,
      rain,
      wet,
    };
  });
  // As the ground's shader has it: fewer where a street is only a band.
  const least = meters > FITS.kerbs ? 0.05 : 0;
  const [across, down] = step.map((m) => Math.max(STRIDE, Math.round(APART / Math.abs(m)))) as [
    number,
    number,
  ];
  for (let row = read.top; row < read.top + read.height; row += down)
    for (let col = read.left; col < read.left + read.width; col += across) {
      if (!groundOf(paved, read, col, row)) continue;
      const at: Meters = [from[0] + (col + 0.5) * step[0], from[1] + (row + 0.5) * step[1]];
      const here = rounds.length
        ? Math.max(wet, showerOver(rounds, { x: at[0], y: at[1] }, 'wet'))
        : wet;
      if (here <= known) continue;
      // More stands by the kerbs.
      const kerb =
        street(classAt(read, col, row)) &&
        SIDES.some(([x, y]) => {
          const beside = classAt(read, col + x, row + y);
          return beside !== undefined && !street(beside);
        });
      if (puddleAt(at, kerb ? 0.5 : 1, here) > least) return true;
    }
  dry.set(read, Math.max(wet, known));
  return false;
}

/** From how many on fallen leaves are more than a stray one, 0-1. */
const STREWN = 0.3;
/** Whether dry leaves lie about a tree: one that has shed enough, with open ground or a street by it. */
function driftsShow({ tiles, bounds, read, streets, species, year, lay }: LookFrame): boolean {
  if (!lay || !streets || !species || !year) return false;
  const season = driftSeason(year);
  if (season < STREWN) return false;
  const strewn = lies(Ground.street, Ground.earth, Ground.grass, Ground.paving, Ground.walk);
  for (const { tile, mesh } of tiles) {
    const { records = [] } = mesh.trees ?? {};
    const unit = metersPerUnit(tile);
    const from = lngLatToTile(tile, bounds[0], bounds[3]),
      to = lngLatToTile(tile, bounds[2], bounds[1]);
    for (let i = 0; i < records.length; i += TREE_STRIDE) {
      const [x, y, r, seed] = [records[i]!, records[i + 1]!, records[i + 2]!, records[i + 4]!];
      if (x < from.x || x > to.x || y < from.y || y > to.y) continue;
      const { kind } = treeLook(species, seed, records[i + 5]!);
      if (driftUnder(season, treeNow(year, kind, seed).leaves, species.kinds[kind]?.fluff) < STREWN)
        continue;
      const rim = r + DRIFTS.spill / 3 / unit;
      for (const [dx, dy] of SIDES) {
        const beside = tileToLngLat(tile, { x: x + dx * rim, y: y + dy * rim });
        if (strewn(classAt(read, ...read.toCell(...beside)))) return true;
      }
    }
  }
  return false;
}

/** All that a flood can stand on: rivers and fields have water of their own. */
const floodable = lies(
  Ground.street, Ground.paving, Ground.walk, Ground.parking, Ground.earth, Ground.grass,
  Ground.court, Ground.spot, Ground.seat,
); // prettier-ignore
/** How far apart a flood is looked for, m, and how many times at most across and down. */
const FLOODED = { apart: 3, most: 96 } as const;
const large = [classId('road_major'), classId('road_mid')];
/** How high the water has stood in the streets of a view without any of it showing. */
const unflooded = new WeakMap<ClassRead, number>();
/** Whether water stands in the streets; from afar, so deep that their lines are drawn as water. */
function floodShows({ read, flood }: LookFrame, meters: number, far: boolean): boolean {
  if (!flood || !read.ground || flood.level <= (unflooded.get(read) ?? 0)) return false;
  const largeOnly = far && leastRank(meters) === RoadRank.mid;
  const shows = someGround(read, (at, cls, open) => {
    const drives = largeOnly ? large.includes(cls) : street(cls);
    if (!drives && (far || !open())) return false;
    const least = far ? UNDER.line : UNDER.covers + (drives ? 0 : FLOOD.kerb);
    return floodAt(at, flood.level, flood.lowlands) > least;
  });
  if (!shows) unflooded.set(read, flood.level);
  return shows;
}
/** When a view was last seen without any mud. */
const clean = new WeakMap<ClassRead, Mire & { level: number }>();
/** Whether the water has left mud in the streets or beside them (life/mire.ts). */
function mudShows({ read, flood }: LookFrame): boolean {
  const mire = flood?.mire;
  if (!mire || mire.peak <= flood.level) return false;
  const none = clean.get(read);
  // More of it comes out only as the water goes down.
  if (none?.peak === mire.peak && none.level === flood.level && none.age <= mire.age) return false;
  const shows = someGround(read, (at, cls, open) => {
    const drives = street(cls);
    if (!drives && !open()) return false;
    return (
      muddyAt(at, !drives, mire, flood.lowlands) &&
      floodAt(at, flood.level, flood.lowlands) <= (drives ? 0 : FLOOD.kerb)
    );
  });
  if (!shows) clean.set(read, { ...mire, level: flood.level });
  return shows;
}
/** Whether something is so somewhere in the view, looked for every few meters. */
function someGround(
  read: ClassRead,
  is: (at: Meters, cls: number, open: () => boolean) => boolean,
): boolean {
  if (!read.ground) return false;
  const { meterOrigin: from, meterStep: step } = read.ground;
  const [across, down] = [read.width, read.height].map((size, i) =>
    Math.max(1, Math.round(Math.max(FLOODED.apart / Math.abs(step[i]!), size / FLOODED.most))),
  ) as [number, number];
  for (let row = read.top; row < read.top + read.height; row += down)
    for (let col = read.left; col < read.left + read.width; col += across) {
      const at: Meters = [from[0] + (col + 0.5) * step[0], from[1] + (row + 0.5) * step[1]];
      if (is(at, classAt(read, col, row)!, () => groundOf(floodable, read, col, row))) return true;
    }
  return false;
}

/** Whether weeds that have dried show on open ground (shaders/ascii.ts), which has no class to list. */
function weedsShow({ read, camera, dry = 0 }: LookFrame, meters: number): boolean {
  const latest = weedsDry(dry, camera.zoom);
  if (!latest || !read.ground) return false;
  const { meterOrigin: from, meterStep: step } = read.ground;
  // As far beside a character as the shader looks, so that a gap between houses is none.
  const [x, y] = [2 * meters, 1.3 * ASCII.tall * meters].map((m, i) =>
    Math.round(m / Math.abs(step[i]!)),
  ) as [number, number];
  for (let row = read.top; row < read.top + read.height; row += STRIDE)
    for (let col = read.left; col < read.left + read.width; col += STRIDE)
      if (
        classAt(read, col, row) === 0 &&
        SIDES.every(([a, b]) => !classAt(read, col + a * x, row + b * y)) &&
        driesAt([from[0] + (col + 0.5) * step[0], from[1] + (row + 0.5) * step[1]]) < latest - 0.15
      )
        return true;
  return false;
}

const water = lies(Ground.water);
const low = lies(...WET);
/** Where fog lies, but for yards: their class is the roofs' too. */
const veiled = lies(...VEILED.filter((ground) => ground !== Ground.yard));
const inTown = lies(...PAVED);
/**
 * How far apart mist is looked for, m, across and down, since its banks lie in rows; and how many
 * times at most, for a view that is all water.
 */
const LYING = { apart: [6, 2.5], most: [48, 48] } as const;
/** How far apart a cloud's shadow is looked for, m, and how many times at most either way. */
const SHADES = { apart: 40, most: 24 } as const;
/** Whether a cloud's shadow lies somewhere in view. */
function cloudsShow({ camera, read, clouds, fog }: LookFrame): boolean {
  if (!clouds || !read.ground) return false;
  if (cloudDepth(camera, { ...clouds, fog }, clouds.daylight) < 0.2) return false;
  const { cloudCover, cloudOffset, cloudSeed, clouds: field } = clouds;
  const { meterOrigin: from, meterStep: step } = read.ground;
  const [across, down] = [read.width, read.height].map((size, i) =>
    Math.ceil(Math.max(SHADES.apart / Math.abs(step[i]!), size / SHADES.most)),
  ) as [number, number];
  for (let row = read.top; row < read.top + read.height; row += down)
    for (let col = read.left; col < read.left + read.width; col += across) {
      const at: Meters = [from[0] + (col + 0.5) * step[0], from[1] + (row + 0.5) * step[1]];
      if (shadowAt(at, cloudCover, cloudOffset, cloudSeed, field) > 0.5) return true;
    }
  return false;
}

/**
 * Whether any of the dawn's mist lies on the water, or its fog on low ground or in town, and thick
 * enough that one takes it for that. From afar there is only the fog on low ground.
 */
function mistShows({ camera, read, streets, ...frame }: LookFrame): boolean {
  const { lay, left, reach } = fogFrom(characterMeters(camera));
  const far = isFar(camera);
  const mist = far ? 0 : (frame.mist ?? 0),
    fog = (frame.fog ?? 0) * left;
  if ((mist <= 0 && fog <= 0) || !(streets || far) || !read.ground) return false;
  const { mistOffset = [0, 0], fogOffset = [0, 0] } = frame;
  const { meterOrigin: from, meterStep: step } = read.ground;
  const [across, down] = [read.width, read.height].map((size, i) =>
    Math.ceil(Math.max(LYING.apart[i]! / Math.abs(step[i]!), size / LYING.most[i]!)),
  ) as [number, number];
  for (let row = read.top; row < read.top + read.height; row += down)
    for (let col = read.left; col < read.left + read.width; col += across) {
      const cls = classAt(read, col, row);
      const at: Meters = [from[0] + (col + 0.5) * step[0], from[1] + (row + 0.5) * step[1]];
      if (mist > 0 && water(cls) && mistAt(at, mistOffset, mist) > 0.2) return true;
      if (fog <= 0 || !(veiled(cls) || (!far && inTown(cls)))) continue;
      const around = inTown(cls)
        ? 0
        : LOW_RING.filter(([x, y]) =>
            low(classAt(read, col + (x * reach) / step[0], row + (y * reach) / step[1])),
          ).length;
      if (far && !around) continue;
      const lowness = Math.min(around / LOW.enough, 1);
      const over = far ? { lay, low: lowness } : fogOver(fog, lowness);
      if (mistAt(at, fogOffset, fog, over.lay, over.low) > 0.2) return true;
    }
  return false;
}

/** Whether some of a line is within the bounds. */
const crosses = ([west, south, east, north]: LngLatBounds, a: Point, b: Point) =>
  !!clipUtilityLine(
    [a[0] - west, north - a[1]],
    [b[0] - west, north - b[1]],
    east - west,
    north - south,
  );
function installationsShown(
  { bounds, fixtures, streets, installations = [] }: LookFrame,
  meters: number,
): string[] {
  // Without drawings of their own, their cells show from however far.
  const room = (most: number) => !streets || meters <= most;
  const names = new Map(installations.map(({ id, label }) => [id, label]));
  const shown = new Set<string>();
  const [west, south, east, north] = bounds;
  for (const fixture of fixtures) {
    if (fixture.kind !== 'season-installation' || fixture.record.kind === 'access-path') continue;
    const { record } = fixture;
    const label = names.get(record.installation);
    if (!label || shown.has(label)) continue;
    if (record.kind === 'carnival') {
      // Its rides fill their grounds, which may be all there is to see.
      const ring = carnivalRing(record);
      const middle: Point = [(west + east) / 2, (south + north) / 2];
      if (
        pointInPolygon(middle, [ring]) ||
        ring.some((p, i) => i > 0 && crosses(bounds, ring[i - 1]!, p))
      )
        shown.add(label);
    } else if (record.kind === 'light-string') {
      if (room(FITS.kerbs) && crosses(bounds, record.from, record.to)) shown.add(label);
    } else if (record.kind === 'decorated-canopy' || room(FITS.standing)) {
      if (within(spread(bounds, record.radius_m), record.at)) shown.add(label);
    }
  }
  return [...shown];
}

/** All that is on screen in this frame. */
export function lookAround(frame: LookFrame): InView {
  const { camera, dpr, bounds, read, agents, streets, fireworks } = frame;
  const seen = new Set<Seen>();
  // As the shaders have it, whose characters are whole px large.
  const meters = (metersPerCssPx(camera) * asciiBox(camera.zoom, dpr)[0]) / dpr;
  const onGround = ({ lng, lat }: VisibleAgent) =>
    within(bounds, [lng, lat]) && !covered(classAt(read, ...read.toCell(lng, lat)));
  for (const group of frame.everyday ?? []) seen.add(group);
  for (const name of frame.festive ?? []) seen.add(name);
  if (frame.crowd?.some(({ agent }) => onGround(agent))) seen.add('people');
  if (frame.carried) for (const name of namesOf(frame.carried, meters)) seen.add(name);
  const there = agents.flatMap((agent) => {
    const [name] = atCrash(agent),
      { lng, lat } = agent;
    return name ? [{ name, box: spread([lng, lat, lng, lat], AROUND) }] : [];
  });
  for (const agent of agents) {
    let names = namesOf(agent, meters);
    if (names[0] === 'works' && there.length) {
      const by = there.filter(({ box }) => within(box, [agent.lng, agent.lat]));
      if (by.length)
        names = [by.some(({ name }) => name === 'checkpoint') ? 'checkpoint' : 'accident'];
    }
    if (names.every((name) => seen.has(name)) || (isPut(agent) && meters > TINY.parked)) continue;
    if (meters > TINY.foot && isKite(agent)) continue;
    const hidden = agent.kind === 'boat' || agent.aboard || agent.bathing ? ashore : covered;
    const shows = (at: Point) =>
      within(bounds, at) && (isAloft(agent) || !hidden(classAt(read, ...read.toCell(...at))));
    if (reaches(agent).some(shows)) for (const name of names) seen.add(name);
  }
  if (frame.moods) seen.add('moods');
  if (frame.fireflies?.some((at) => within(bounds, at))) seen.add('fireflies');
  if (fireworks) {
    const { shells, width, height } = fireworks;
    for (let i = 0; i < shells.length; i += 4) {
      const [x = 0, y = 0, , radius = 0] = shells.subarray(i);
      if (radius > 0 && x > -radius && x < width + radius && y > -radius && y < height + radius)
        seen.add('fireworks');
    }
  }
  if (cloudsShow(frame)) seen.add('clouds');
  if (frame.mountainClouds) seen.add('mountain-clouds');
  if (frame.mountainShade) seen.add('mountain-shade');
  if (frame.valleyFog) seen.add('valley-fog');
  if (mistShows(frame)) seen.add('mist');
  const { species, year } = frame;
  // A past year's trees are in tiles that show from farther than each tree does.
  const flowering =
    species && year && treesShow(camera) ? bloomsWithin(frame.tiles, bounds, species, year) : [];
  const sprouting =
    species && year && treesShow(camera) ? sproutsWithin(frame.tiles, bounds, species, year) : [];
  const kinds = {
    ...(flowering.length > 0 && {
      blooms: flowering.map(({ name, flowers, fluff }) => ({
        name,
        color: flowers!,
        ...(fluff && { fluff }),
      })),
    }),
    ...(sprouting.length > 0 && {
      sprouts: sprouting.map(({ name, young }) => ({ name, color: young })),
    }),
  };
  if (weedsShow(frame, meters)) seen.add('weeds');
  for (const crop of frame.crops ?? []) seen.add(crop);
  if (frame.runoff) seen.add('runoff');
  // From afar a street is a line, and nothing small has a drawing.
  if (isFar(camera)) {
    for (const name of frame.wild ?? []) if (FROM_AFAR.has(name)) seen.add(name);
    if (floodShows(frame, meters, true)) seen.add('flood');
    return { seen: [...seen], installations: [], ...kinds };
  }
  if (streets) seen.add('details');
  // Where the streets have no drawings, their cells show whatever the size.
  if (!streets || meters <= FITS.standing) seen.add('standing');
  if (meters <= FITS.kerbs) seen.add('kerbs');
  if (plantsShow(frame)) seen.add('plants');
  if (streets && fishShow(frame)) seen.add('fish');
  if (frame.ages) seen.add('asphalt');
  if (frame.frogs) seen.add('frogs');
  for (const name of frame.wild ?? []) seen.add(name);
  if (driftsShow(frame)) seen.add('drifts');
  if (floodShows(frame, meters, false)) seen.add('flood');
  // Nobody tells a puddle from what stands all round it.
  else if (puddlesShow(frame, meters)) seen.add('puddles');
  if (mudShows(frame)) seen.add('mud');
  findMarks(frame, meters, seen);
  hardwareShown(frame, meters, seen);
  return { seen: [...seen], installations: installationsShown(frame, meters), ...kinds };
}

/**
 * How long what comes and goes stays listed after it was last on screen, ms, so that its line does
 * not blink while someone walks under a tree.
 */
const LINGER_MS = 2000;
/** Large enough to have a look of its own where a house or a street is a single character (grounds/open/). */
const FROM_AFAR: ReadonlySet<Seen> = new Set(['open-country', 'corn']);
const PASSING: readonly Seen[] = [
  'traffic', 'people', 'vendors', 'pets', 'boats', 'trains', 'birds', 'chickens', 'kites', 'works',
  'potholes', 'branches', 'construction', 'enforcers', 'stalls', 'tarps', 'covers', 'visitors', 'congregations', 'moods', 'fish', 'frogs', 'runoff', 'mist', 'valley-fog',
  'clouds', 'mountain-clouds', 'mountain-shade', 'fireworks', 'fireflies',
  ...PEDDLER_SERVINGS,
  'bathers', 'herd-crossing', 'river-ducks', 'net-fishing', 'lamp-fishing', 'hyacinths', 'clearers', 'rafts', 'straw-fires', 'treads', 'fluff', 'roost', 'swallows', 'termites',
  'accident', 'officer', 'towtruck', 'checkpoint', 'firefighters',
  ...FESTIVE.map(([name]) => name),
]; // prettier-ignore

/** Looks around whenever it is called, and reports what is on screen if that has changed. */
export function createLookout(report: (view: InView) => void) {
  const last = new Map<Seen, number>();
  let reported: string | undefined;
  return (now: number, frame: LookFrame) => {
    const { seen, installations, blooms, sprouts } = lookAround(frame);
    const all = new Set(seen);
    for (const name of PASSING)
      if (all.has(name)) last.set(name, now);
      else if (now - (last.get(name) ?? -Infinity) < LINGER_MS) all.add(name);
    const dry = Math.round((frame.dry ?? 0) * 10) / 10;
    const view: InView = {
      seen: [...all].sort(),
      installations: [...installations].sort(),
      ...(blooms && { blooms }),
      ...(sprouts && { sprouts }),
      ...(dry ? { dry } : {}),
    };
    const key = JSON.stringify(view);
    if (key === reported) return;
    reported = key;
    report(view);
  };
}
