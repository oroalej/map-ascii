/**
 * The life layer's tuning (SPEC.md §4 "Life layer"): who moves where, how fast, how many, and
 * from which zoom. Everything is in real-world units, so motion reads the same at any zoom.
 */
import {
  LAMP_PLACEMENT,
  curveAt,
  districtFactor,
  hasDistricts,
  SHOP_POINT_RADIUS_M,
  PARKING_SLOTS,
  PLACE_KINDS,
  VEHICLE_TYPES,
  placeShare,
  rhythmFor,
  WINDOW_GROUPS,
  type WindowGroup,
  type CityLifeConfig,
  type ParkingConfig,
  type ParkingSlot,
  type PlaceKind,
  type RhythmDistrict,
  type RuntimeSeasonConfig,
  type ZoomBand,
  type CropNow,
  type HarvestNow,
  type CropStage,
} from '@atlas/shared';
import {
  classId,
  groundClasses,
  MAX_CLASSES,
  renderClasses,
  roofClasses,
  type LifeClass,
  type RenderClass,
} from '../classes';
import { roadLanes } from '../road-lanes';
import { LifeLine } from './geometry';
import { VEHICLES, type CraftType } from './vehicles';

export type AgentKind = 'vehicle' | 'person' | 'boat' | 'bird' | 'train' | 'dog' | 'cat';

/** Hover reaches in CSS cells, converted to metres at the current camera scale. */
export const POINTER = {
  cat: 3,
  dog: 12,
  sit: 1.5,
  person: 3,
  boat: 4,
  folklore: 6,
  fleeSeconds: 2,
  fleePace: 2.5,
} as const;

/** Ground walkers share routing, crossing, and clearance rules. */
export const isWalker = (kind: AgentKind) => kind === 'person' || kind === 'dog' || kind === 'cat';

/** The zoom band in which each kind shows. */
export const LIFE_ZOOM: Readonly<Record<AgentKind, ZoomBand>> = {
  boat: { min: 13.5 },
  train: { min: 13.5 },
  bird: { min: 13.5 },
  vehicle: { min: 15 },
  person: { min: 17 },
  dog: { min: 17 },
  cat: { min: 17 },
};

/** Life agents come from tiles at least this deep; the shallowest band starts at 13.5. */
export const LIFE_TILE_MIN_ZOOM = 13;

/** At most this many agents are drawn, those nearest the view's center first. */
export const MAX_VISIBLE_AGENTS = 1200;
/** At most this many agents live in one tile. */
export const MAX_TILE_AGENTS = 600;
/** A longer frame (a background tab) is simulated as this long, so agents don't jump. */
export const MAX_STEP_S = 0.1;
/** Frozen out-of-view tiles, bounded by simulated time and count. */
export const RETIRE = { seconds: 8, max: 24 } as const;
/** Maximum rendered-pose discontinuity for a cross-zoom vehicle or boat. */
export const ADOPT = {
  snap: 4,
  bearing: 35,
  /** Quantized vertex matching tolerance in the destination tile's units. */
  vertexSnap: 2,
  /** A vehicle this far beside its lane in the next tile, m, steers back to it. */
  apartM: 0.1,
} as const;
/** Two CSS cells in meters; admission alone applies the minimum protected margin (births.ts). */
export const spawnMargin = (cellMeters: number, aspect: number) =>
  2 * cellMeters * Math.max(1, aspect);
export { LANE_WIDTH_M } from '../road-lanes';
/** The width of a road line without one, m. */
export { DEFAULT_ROAD_WIDTH_M } from '@atlas/shared';
/** Vehicles keep at least this far inside the road's edge, m. */
export const ROAD_MARGIN_M = 0.2;
/** And so far off the middle of a two-way street, m, even where that takes them onto its verge. */
export const MIDDLE_GAP_M = 0.15;

/**
 * Travel-relative directional carriageway, with the lanes that are painted on it; reverse one-way
 * flow uses the same offsets.
 */
export function laneLayout(roadWidth: number, oneway = 0) {
  const span = oneway ? roadWidth : roadWidth / 2,
    count = roadLanes(roadWidth, !!oneway);
  return { count, start: oneway ? -roadWidth / 2 : 0, span, width: span / count };
}

/**
 * How far right of a road's center line a vehicle drives, m, so two-way traffic passes: down
 * the middle of one of the lanes on its half of the road (`lane`, 0–1, picks which), or by the
 * edge with `curb` (bicycles), never closer to the edge than `ROAD_MARGIN_M`.
 */
export function laneOffset(
  roadWidth: number,
  vehicleWidth: number,
  lane: number,
  curb = false,
  oneway = 0,
): number {
  const half = roadWidth / 2;
  if (curb) return Math.max(0, half - vehicleWidth / 2 - ROAD_MARGIN_M);
  const layout = laneLayout(roadWidth, oneway);
  const lanes = layout.count;
  if (oneway) {
    const index = Math.max(0, Math.min(lanes - 1, Math.floor(lane * lanes)));
    const edge = Math.max(0, half - vehicleWidth / 2 - ROAD_MARGIN_M);
    return Math.max(-edge, Math.min(edge, layout.start + (index + 0.5) * layout.width));
  }
  const index = Math.min(lanes - 1, Math.floor(lane * lanes));
  const offset = ((index + 0.5) * half) / lanes;
  // On a narrow street everyone keeps off the middle first, on the verge if need be.
  const own = Math.min(
    vehicleWidth / 2 + MIDDLE_GAP_M,
    half - vehicleWidth / 2 + ROAD_AVOID.shoulder,
  );
  return Math.max(0, own, Math.min(offset, half - vehicleWidth / 2 - ROAD_MARGIN_M));
}

/**
 * Following: a vehicle or boat slows behind the one ahead in its lane, keeping this gap (m)
 * plus this many seconds of the gap beyond it, so queues form instead of overlaps. Two side by
 * side on water may overlap by `squeeze` (m); road vehicles retain the physical 0.15 m gap.
 */
export const FOLLOW = {
  minGap: 1.5,
  headway: 1.2,
  squeeze: 0.3,
  roadGap: 0.15,
  /** Someone who is suddenly closer than the gap is braked for this hard, m/s², down to `least` m. */
  hard: 8,
  least: 0.5,
  lateralPad: 0.3,
  /** Where a lane moves sideways, following compares lanes this far ahead too, m. */
  laneAheadM: 10,
  /** Nearer than this, m, and so much along (cosine), the gap goes by how two really stand. */
  footprint: { near: 15, along: 0.94 },
  /** Before what turns on the street without being among the traffic (`TileLife.blocks`), and beside it, m. */
  blockAhead: 2,
  blockAside: 0.3,
} as const;
/** Road cruising factors; wet following targets leave the physical safety gap unchanged. */
export const DRIVE = {
  rain: { pace: [0.8, 0.85], headway: 1.8, gap: 2.5, lateral: 0.8 },
  /** Rain this hard (0-1) starts to hide the road, and the hardest as much as fog does at `blind`. */
  downpour: { from: 0.6, blind: 0.7 },
  /** Where a driver sees nothing (sight.ts): halfway there it does half of it. */
  fog: {
    pace: [0.56, 0.64],
    /** On a bicycle, which goes no faster than one can see anyway. */
    pedalled: [0.85, 0.9],
    /** Seconds behind whoever is ahead: over `FOLLOW.headway / pace`, or slowing down would close them up. */
    headway: 3.5,
    /** Behind whoever stands, m. */
    gap: 3,
    /** From how blind on nobody hurries or passes who drives. */
    blind: 0.2,
    /** It comes over a driver, and lifts, no faster than this, s: easing off, no brake lamps. */
    seconds: 7,
    /** How often a driver looks how thick it is, s. */
    look: 0.5,
  },
  rush: {
    chance: 0.001,
    seconds: [5, 12],
    pace: [1.25, 1.4],
    maxPerTile: 1,
    kinds: ['car', 'motorcycle', 'tricycle', 'jeepney'],
  },
} as const;
/**
 * How drivers differ (life/temperament.ts). `headway` (s) and `gap` (m) only ever add to
 * `FOLLOW`, and comfortable `brake` is at most the craft's own. `accel` is a share of the craft's
 * acceleration, centred near 1 so junctions keep their throughput. `moveOff` is the road, m, that opens before a standing
 * follower starts, `green` the first driver's reaction, s. `launch` is the share of acceleration
 * at a standstill and the speed, m/s, by which all of it is there. `drift` is how far, as a share,
 * and over how many seconds a cruising pace sags; `coast` the most, m/s², it slows a vehicle by,
 * far under the brake lamps' threshold. Below `standing` m/s a vehicle counts as stopped.
 */
export const DRIVER: {
  readonly headway: number;
  readonly gap: readonly [number, number];
  readonly accel: Readonly<Record<string, readonly [number, number]>>;
  readonly brake: readonly [number, number];
  readonly moveOff: readonly [number, number];
  readonly green: readonly [number, number];
  readonly eager: readonly [number, number];
  readonly launch: { readonly from: number; readonly full: number };
  readonly drift: {
    readonly depth: readonly [number, number];
    readonly seconds: readonly [number, number];
  };
  readonly coast: number;
  readonly standing: number;
} = {
  headway: 0.15,
  gap: [0.05, 0.5],
  accel: {
    default: [0.94, 1.08],
    motorcycle: [1, 1.15],
    jeepney: [0.92, 1.04],
    truck: [0.92, 1.04],
  },
  brake: [0.85, 1],
  moveOff: [0.1, 0.4],
  green: [0.15, 0.5],
  eager: [0.6, 1.6],
  launch: { from: 0.65, full: 0.8 },
  drift: { depth: [0.03, 0.07], seconds: [20, 45] },
  coast: 0.4,
  standing: 0.06,
};
/** Boats ease along with the current and the paddle, more than traffic does. */
export const BOAT_DRIFT = { depth: [0.08, 0.18], seconds: [15, 40] } as const;
/** Required distance from a vehicle centre to a stop edge, m. */
export const frontClearance = (length: number): number => length / 2 + FOLLOW.minGap;
/** Conservative broad phase for ordinary terminal approaches, m/s and m. */
export const TERMINAL = { cruise: 12, pad: 4, creep: 1 } as const;
/**
 * Vehicle terrain recovery: lane slope in m/m; bounded steering, restoring and reversing speeds
 * in m/s; road edge allowance for inferred widths in m. A vehicle stopped against something
 * reverses straight, then steers out; `backoffShift` is the sideways room, m, it plans for when
 * no side visibly clears the fixed ground, and `room` the road, m, a follower leaves behind a
 * vehicle working its way out.
 */
export const ROAD_AVOID = {
  slope: 0.25,
  steer: 0.6,
  restore: 0.4,
  reverse: 1.2,
  backoffShift: 1.5,
  /** Spare road when planning a reverse, m, and how far ahead of it to check it is clear, m. */
  backoffPad: 1.5,
  backoffLook: [0.5, 3, 6, 10],
  room: 6,
  shoulder: 0.5,
  /** Backing up to where it can turn round, it gets back into its lane by so much a metre. */
  straighten: 0.1,
} as const;
/**
 * Where not even a bent lane gets past what stands by the road: vehicles come up to it braking at
 * `brake`, m/s², and go on at `pace`, m/s. Looked for every `sampleM`, m, but within `end` of the
 * line's ends; spots no further apart than `gap` are one.
 */
export const TIGHT = { pace: 1.6, brake: 2.5, sampleM: 0.5, end: 4, gap: 3 } as const;
/**
 * A line shorter than `within`, m, at whose end a vehicle turns more than `angle` degrees: it is
 * down to `pace`, m/s, `before` metres before that end, braking at `brake`, m/s².
 */
export const SHARP = { within: 25, angle: 45, before: 4, pace: 3, brake: 3 } as const;
/**
 * Changing lanes on a street with several one way (lane-choice.ts), in actor-active seconds, metres
 * and m/s. `lateral` is the peak sideways speed of a lane change, m/s; `comfort` its sideways
 * acceleration, m/s² (lane-steer.ts); `rolling` the lead speed, m/s, under which a leader
 * no longer opens the road a vehicle needs to steer out; `yieldAfter` the seconds a vehicle
 * between lanes stays refused before it gives way at a junction.
 */
export const LANE = {
  lateral: 1.5,
  comfort: 1,
  rolling: 0.5,
  yieldAfter: 1.5,
  /** Less than `within` m beside its lane, a vehicle drifts back: by `share` of that a metre. */
  drift: { within: 0.5, share: 0.12, least: 0.02 },
  /** Another lane is worth it if one gets on this much faster in it. */
  gain: 1.2,
  /** Back to the right they go once that costs them no more than this, and before a turn, this. */
  lose: 0.4,
  turnLose: 3,
  /** How far off someone slower holds a driver up: as if they were to catch up in this long. */
  horizon: 8,
  /** Nobody further ahead than this matters. */
  look: 60,
  /** How often a driver looks for a better lane. */
  every: 0.4,
  /** How long they put up with being held up, by kind. */
  patience: { motorcycle: 0.3, tricycle: 0.8, bus: 2, truck: 2, default: 1 } as Partial<
    Record<CraftType | 'default', number>
  >,
  /** Road that is left before a junction, a light or the like once across. */
  clear: 3,
  /** So far before a turn they get into its lane. */
  turn: 60,
  /** A crawling driver picks up this much on the way across. */
  pace: 3,
  /** Headway to whoever they are pulling out from behind of. */
  headway: 0.4,
  /** They speed up to this share of the pace at which they would only just be out in time. */
  sure: 0.8,
  /** And if they go hardly faster than that, by this, they don't brake for it. */
  near: 1.1,
  /** Less than this from its lane it is as good as there: it settles, and signals no other way. */
  settles: 0.3,
  /** One this long swings its tail out over the next lane in a bend, by this much of its length. */
  long: 4,
  swing: 0.3,
  cooldown: 2,
} as const;
/** Two that meet where they don't fit side by side (life/oncoming.ts). Metres, m/s and seconds. */
export const MEET = {
  /** Two fit past each other with this much between them; a lane this far off its usual place is. */
  gap: 0.2,
  noise: 0.05,
  /** How far they look out for each other. */
  look: 80,
  /** Whoever waits stops so far before the stretch, and up to so far into it nobody is in it yet. */
  clear: 1,
  past: 0.25,
  /** Standing within this much of where it is to stop, one is held there. */
  held: 0.5,
  /** One asks for its turn so long before it would have to brake, and always this near. */
  notice: 1.5,
  near: 4,
  /** Slower than these someone stands, and is in a queue. */
  standing: 0.3,
  crawl: 1,
  /** Whoever would have to brake this much harder than usual to stop goes on. */
  hardBrake: 1.6,
  /** After so long the one who waits is next, however many come the other way, unless it has not
   * asked for some time. */
  patience: 6,
  lapse: 5,
  /** Whoever has the turn and stands there for so long loses it, for a while. At a junction it takes
   * them longer to get through. */
  dawdle: 3,
  through: 10,
  next: 4,
  /** Whoever waited in vain for so long goes on anyway for a while; a truck that waits in a corner sooner,
   * and one that a visitor called too. */
  enough: 60,
  called: 15,
  corner: 8,
  rest: 20,
  /** So near each other, m, one who comes through thanks whoever waited. */
  thanks: 20,
  /** Out of its lane for any other reason than passing, one is back in it after so far. */
  back: 6,
  /** Who turns by more than this cosine into a street swings out so far, m, over its own length. */
  straight: 0.85,
  swing: 0.6,
  /** So near the end of a street a queue for the junction may stand in the stretch. */
  queue: 15,
  /** Two that face each other keep this far apart, so either can steer out again. */
  apart: 3,
  /** What it costs that one more has to back up, in metres of backing up. */
  each: 8,
  /** After so long in each other's way elsewhere, as at a corner, one of two backs up. */
  impasse: 3,
  /** Someone who overtakes and stands nose to nose with whoever comes backs up after so long. */
  nose: 1.5,
  /** Headings with less than this in common go across each other, or against. */
  across: 0.5,
  /** Two who wait for each other's street that long don't get out of it unless one turns back. */
  locked: 20,
  /** Who can't back up asks again so soon, gives up after so long, and tries again so late. */
  again: 1,
  stuck: 8,
  retry: 20,
} as const;
/**
 * Two-wheelers retain a physically clear queue corridor until a safe return. Above `max` m/s a
 * rider commits only within `reach` m of the queue, so it brakes as it steers out.
 */
export const FILTER = {
  enter: 1.5,
  leave: 4,
  gain: 3,
  max: 5,
  reach: 25,
  clear: 15,
  retry: 3,
  /** At a red light they still set out this near to the line, m, past a queue of at most `queue` m. */
  least: 6,
  queue: 60,
  /** They squeeze by this close to the curb or the middle of the street, m. */
  margin: 0.03,
  slack: 0.01,
  /** The first of them stand past the line, so that they are before everyone, m: `onto` the stripes at most. */
  front: 2.1,
  onto: 0.4,
  /** On green they need this share of the time others need to notice. */
  quick: 0.4,
  /** Whoever turns across somebody beside it has to be this far ahead before that one goes, m. */
  gone: 3,
  /** Nor does it wait for one that has had its turn this long and stands there still, s. */
  stuck: 3,
} as const;
/**
 * Out of view, a vehicle leaves once fixed obstacles have stopped it this many seconds in a row,
 * or the movement guard has refused it for any reason this long.
 */
export const STALL = { terrainSeconds: 8, anySeconds: 20 } as const;
/**
 * A vehicle that a wall or something parked has kept from getting on for so many seconds in view
 * squeezes past: until it is clear of it, only this much less of its body counts, m.
 */
export const SQUEEZE = { after: 20, width: 0.7, length: 1 } as const;
/**
 * Whether a vehicle gets round a corner: from how far before it to how far past it that is tried, in
 * steps, m, how many streets on and through how many tiles it is looked for ways out, and after how
 * many tries in one step those who are still far from their corner wait for the next.
 */
export const WAY_ROUND = {
  before: 8,
  past: 12,
  step: 0.5,
  streets: 2,
  tiles: 4,
  tries: 4,
} as const;
/**
 * Turn back after this many active seconds attempting a blocked walking route; from fixed
 * obstacles at once, once at least `terrainMinWalkM` has been walked since the last turn back.
 * Someone shut in, who turned back less than `pocketM` ago, stands about for `linger` seconds
 * instead of pacing to and fro.
 */
export const WALK_RECOVERY = {
  blockedTurnSeconds: 4,
  terrainMinWalkM: 1,
  pocketM: 12,
  linger: [5, 16],
} as const;
/**
 * People wait at the curb while a vehicle moving faster than `movingMs` (m/s) couldn't stop
 * `marginM` short of the crossing; and for one that comes out of thick fog, `fogM` more.
 */
export const WALK_GAP = { movingMs: 0.5, marginM: 2, fogM: 4 } as const;
/** People turn round on the spot over this many seconds. */
export const TURN_AROUND = { seconds: 0.4 } as const;
/**
 * A vehicle or boat whose heading goes round past `cos` in one step, as where its road ends, is
 * drawn swinging round (life/swing.ts): half a turn takes `seconds` s and
 * `perMeter` more for each metre of its length. Within `about` radians of half a turn it goes by
 * the side it comes out on. It comes about within `reach` metres,
 * and drives on at `pace` m/s at most until it has.
 */
export const SWING = {
  cos: 0.5,
  seconds: 2.2,
  perMeter: 0.1,
  about: 0.6,
  reach: 15,
  pace: 1,
} as const;
/**
 * Where walkers keep on a line (life/walking.ts), metres unless noted: at least `margin` inside its
 * edges and at most `reach` from its middle, `rightShare` of them on the right, wandering by `drift`
 * of that reach over some `driftM`. They come back to it by `restore` of the gap per metre walked,
 * at most `slope` sideways per metre, and leave a refused place alone for `holdM`.
 */
export const WALK_LANE = {
  margin: 0.5,
  reach: 1.6,
  rightShare: 0.85,
  drift: 0.12,
  driftM: 6,
  restore: 0.3,
  slope: 0.35,
  holdM: 2,
} as const;
/** People gather speed and stop, m/s² (`dash` for a run); their pace dips by `waver` now and then. */
export const WALK_PACE = {
  accel: 1.2,
  dash: 3,
  brake: 2.5,
  waver: 0.08,
  waverM: 5,
  withChild: 0.85,
  blockedShare: 0.6,
} as const;
/**
 * How a facing follows a bend: the share closed per metre, a group's limit, and when it is done.
 * Past `onSpot` radians people heading another way turn where they stand (`TURN_AROUND`).
 */
export const WALK_TURN = { perM: 2.5, groupRadPerM: 2, done: 0.02, onSpot: 2 } as const;
/**
 * Kinds of walkers (life/walker-kinds.ts), read from `rank`. Shares are of people walking alone or
 * in twos (`stroller`: of anyone) with no child. `pace` is a share of their drawn speed, never
 * under `slowest` m/s, and `pauses` scales `PERSON_PAUSE`. Some elders rest for `rest` s every
 * `restM` m. `hurried` follows the clock: `rush` around the middle of each of `rushAt` (city
 * minutes) and `midday` between them, easing over `ramp` minutes.
 */
export const WALKER_KIND = {
  slowest: 0.5,
  elder: { share: 0.09, pace: [0.6, 0.75], pauses: 1, restM: [30, 55], rest: [3, 6] },
  stroller: { share: 0.13, pace: [0.8, 0.92], pauses: 1.6 },
  hurried: {
    pace: [1.2, 1.35],
    pauses: 0.15,
    rushAt: [
      [390, 510],
      [960, 1110],
    ],
    ramp: 60,
    rush: 0.3,
    midday: 0.08,
    otherwise: 0.12,
  },
  /** A group with a child loiters for `slowM` m at `slow`, then makes up for it over `catchUpM`. */
  family: { everyM: [18, 40], slowM: 1.6, slow: 0.45, catchUpM: 5, catchUp: 1.2 },
} as const;
/**
 * Getting past each other (life/overtaking.ts), metres and seconds: every `every` s walkers look
 * `ahead` m on for someone at least `gain` m/s slower, and `meet` m for people coming their way.
 * They move over by `restore` of the gap per metre walked, to `gap` clear of them (never under
 * `least`, just over the movement guard's own), and come back `behind` m past them. With no room
 * beside someone slower, or with others there (within `oncoming` m if they are coming), they follow
 * `follow` m behind, closing `close` of a longer gap a second and never under `crawl` m/s.
 */
export const OVERTAKE = {
  every: 0.4,
  ahead: 5,
  meet: 7,
  behind: 1.4,
  gain: 0.12,
  gap: 0.3,
  least: 0.17,
  oncoming: 9,
  restore: 0.8,
  follow: 1.6,
  close: 0.5,
  crawl: 0.3,
} as const;
/**
 * Turning to someone for a talk, a greeting or a look, and back (life/moments-host.ts): radians a
 * second, once they stand; from `setOff` radians of their way they walk on and finish the turn as
 * they go. One refused this many seconds (`patience`) leaves the rest to ordinary movement.
 */
export const SOCIAL_TURN = { radPerS: 5.5, setOff: 0.6, patience: 1.5 } as const;
/**
 * Someone waiting glances aside (life/glances.ts): in `chance` of the spells `every` s long, for
 * `seconds`, by an `angle` in radians, turning at `radPerS`, as they do to face it on arriving.
 */
export const GLANCE = {
  every: [7, 13],
  chance: 0.35,
  seconds: [1, 2.2],
  angle: [0.25, 0.7],
  radPerS: 3,
} as const;
/** Walking lines shorter than this, m, joined to no other at either end, get no residents. */
export const STRANDED_WALK_M = 20;
/**
 * A crossing's walking line runs this far past its walkable cut at each end (raster/geometry.ts),
 * giving a group room to clear the road before turning at an unattached end.
 */
export const CROSSING_WALK_PAST_M = 1.5;
/** Distances are metres; holdMax counts active simulation seconds. */
export const PEDESTRIAN = {
  corridorPad: 0.3,
  lookaheadPad: 4,
  maxRange: 30,
  curbReach: 2,
  holdMax: 20,
  holdMatch: 2,
  /**
   * At a junction a driver waits for everybody who walks up to the stripes; downtown somebody always
   * does. After so many s at the line, longer than a red light, it goes once the stripes are free.
   */
  patience: 40,
} as const;
/** Active seconds and ordered metre offsets for checked recovery. */
export const RECOVERY = {
  yieldSeconds: 20,
  returnReplanSeconds: 16,
  visitReturnSeconds: 8,
  vehicleApproachSeconds: 8,
  contactRetrySeconds: 0.5,
  /** How long one that found no room to back into isn't asked again. */
  backoffRetrySeconds: 1,
  reciprocalSeconds: 0.25,
  walkerRetreats: [0, 0.05, 0.15, 0.3, 0.5],
  bypassOffsets: [1.2, 1, 0.8, 0.65],
  holdingOffsets: [0.65, 1, 1.2, 1.5],
  /** Wider formations need more room than the ordinary one-person holding corridor. */
  holdingFormationOffsets: [2, 2.5, 3, 3.5],
  bypassReachM: 1.5,
  bypassSpanM: 4,
  bypassRetreatMinM: 0.75,
  bypassRetreatMaxM: 2,
  retreats: [0, 0.5, 1, 2, 3, 4],
  /**
   * A vehicle that a wall or a parked one still stops at the same place, within `sameStopM`, after
   * so many seconds of backing up and steering round it turns back.
   */
  fixedSeconds: 10,
  sameStopM: 3,
  /** Further back, in reverse, for one that can't turn round where it is stuck, m. */
  longRetreats: [6, 9, 12, 16, 20, 25, 30, 40],
} as const;

export const COS20 = Math.cos(Math.PI / 9),
  COS30 = Math.cos(Math.PI / 6);

/**
 * m/s²: acceleration, comfortable braking, routine braking limit, lateral acceleration.
 * `turnRadius` is the tightest circle it steers at a crawl, m; `sway` scales how hard it may
 * lean into a lane change (lane-steer.ts), so a rider threads a queue a car could not.
 * Safety caps may exceed maxBrake to prevent overlap or overshoot. */
export type Kinematics = {
  accel: number;
  brake: number;
  maxBrake: number;
  lateral: number;
  turnRadius: number;
  sway?: number;
};
export const KINEMATICS: Readonly<Record<string, Kinematics>> = {
  default: { accel: 1.5, brake: 2.5, maxBrake: 5, lateral: 2, turnRadius: 6 },
  car: { accel: 2, brake: 3, maxBrake: 6, lateral: 2.5, turnRadius: 5.5 },
  motorcycle: { accel: 2.5, brake: 3.5, maxBrake: 7, lateral: 3, turnRadius: 3, sway: 2.5 },
  tricycle: { accel: 1.2, brake: 2.5, maxBrake: 5, lateral: 1.8, turnRadius: 4 },
  jeepney: { accel: 1, brake: 2, maxBrake: 5, lateral: 1.5, turnRadius: 8 },
  bus: { accel: 0.8, brake: 1.8, maxBrake: 4.5, lateral: 1.3, turnRadius: 10 },
  truck: { accel: 0.8, brake: 1.8, maxBrake: 4.5, lateral: 1.3, turnRadius: 10 },
  bicycle: { accel: 1, brake: 2, maxBrake: 4, lateral: 2, turnRadius: 3, sway: 2.5 },
  pedicab: { accel: 0.6, brake: 1.5, maxBrake: 3.5, lateral: 1.4, turnRadius: 3 },
  rowboat: { accel: 0.3, brake: 0.4, maxBrake: 0.8, lateral: 1, turnRadius: 10 },
  motorboat: { accel: 0.8, brake: 0.8, maxBrake: 1.5, lateral: 1.5, turnRadius: 15 },
  banca: { accel: 0.5, brake: 0.6, maxBrake: 1.2, lateral: 1.2, turnRadius: 15 },
  locomotive: { accel: 0.8, brake: 0.9, maxBrake: 1.5, lateral: 1, turnRadius: 100 },
  ambulance: { accel: 1.6, brake: 2.5, maxBrake: 5.5, lateral: 2, turnRadius: 6 },
  police: { accel: 2, brake: 3, maxBrake: 6, lateral: 2.5, turnRadius: 5.5 },
  firetruck: { accel: 0.8, brake: 1.8, maxBrake: 4.5, lateral: 1.3, turnRadius: 10 },
  garbagetruck: { accel: 0.8, brake: 1.8, maxBrake: 4.5, lateral: 1.3, turnRadius: 8 },
  linetruck: { accel: 1, brake: 1.8, maxBrake: 4.5, lateral: 1.4, turnRadius: 8 },
  towtruck: { accel: 1, brake: 1.8, maxBrake: 4.5, lateral: 1.4, turnRadius: 8 },
  dumptruck: { accel: 0.8, brake: 1.8, maxBrake: 4.5, lateral: 1.3, turnRadius: 8 },
  container: { accel: 0.7, brake: 1.8, maxBrake: 4.5, lateral: 1.2, turnRadius: 9 },
  grader: { accel: 0.7, brake: 1.8, maxBrake: 4.5, lateral: 1.2, turnRadius: 8 },
};
export const kinematicsOf = (craft?: string): Kinematics =>
  KINEMATICS[craft ?? ''] ?? KINEMATICS.default!;
/**
 * Corners: how far before and after its vertex one runs, m, for turns of `minAngle`–`maxAngle`
 * degrees, and how far ahead drivers slow for one. A bend is no gentler than `maxRadiusM`, m, and
 * before it gives way to a sharper one on the same segment it is as gentle as `easyRadiusM`; one
 * under `leastAngle` degrees isn't rounded at all. A turn at a junction, from `kerbAngle` degrees on,
 * keeps the inner side of the body off a kerb rounded over `kerbM`, m, but runs at least `leastKerbM`
 * where the streets do. Inside a turn a vehicle gets along the route up to `innerPace` times as
 * fast as it drives: less than the sharpest ones need, and it would drop to half its speed there.
 */
export const FILLET = {
  maxM: 10,
  minAngle: 3,
  maxAngle: 150,
  padM: 0.5,
  lookaheadM: 60,
  maxRadiusM: 150,
  easyRadiusM: 12,
  leastAngle: 0.3,
  kerbAngle: 45,
  kerbM: 2.5,
  leastKerbM: 4,
  innerPace: 3.5,
} as const;
/** A terrain-cleared corner may run this far past its vertex, m. */
export const FILLET_RUN_ON_M = 2 * FILLET.maxM;
export const JUNCTION = {
  insideToleranceM: 0.05,
  atLine: 3,
  /** Nobody slower than this, m/s, and further off than that, m, takes a turn. */
  standing: 0.3,
  near: 12,
  /** How hard one brakes that is past its stop when its turn is taken back, m/s². */
  brake: 6,
  linkedLookaheadM: 60,
  /**
   * Whoever can't stop between two junctions, as they are less than its length and this apart, m,
   * settles its exits at both together, and at so many in a row at most.
   */
  chain: 14,
  chained: 6,
  /** Two that keep each other out of such a pair for so many seconds are told apart. */
  cycle: 2,
  gap: 1.5,
  margin: 1,
  tie: 1,
  maxWait: 10,
  giveUp: 30,
  holdMax: 20,
  exitHalfWidth: 4,
  /** Two that turn right, one into the street the other comes from, both fit on one this wide, m. */
  cornersAbreast: 8,
  crossingReach: 30,
} as const;
export const TRAIN_FOLLOW = { minGap: 30, lookahead: 400, tolerance: 2.5 } as const;

/**
 * Parked vehicles: shown from `zoom`; along both curbs of about `chance` of secondary/minor roads at least
 * `minWidth` m wide, in a strip `strip` m wide, one every vehicle length plus `gap` m with
 * `taken` of the places filled; and on `lotTaken` of parking lots' stalls. Where a street runs through
 * a lot, its middle stays free, at least `way` m wide: a car may stand on its edge, not in the way.
 */
export const PARKED = {
  classes: [LifeLine.roadMid, LifeLine.roadMinor],
  zoom: { min: 17 } as ZoomBand,
  minWidth: 10,
  chance: 0.5,
  strip: 2.4,
  gap: 1.5,
  taken: 0.6,
  lotTaken: 0.65,
  way: 3.2,
  junctionGap: 5,
} as const;

const WALKING_LINES = [LifeLine.path, LifeLine.plaza] as const;
/** The line kinds each moving kind may use, at junctions too. */
export const usableLines: Readonly<Record<Exclude<AgentKind, 'bird'>, readonly LifeLine[]>> = {
  vehicle: [LifeLine.roadMajor, LifeLine.roadMid, LifeLine.roadMinor],
  person: WALKING_LINES,
  dog: WALKING_LINES,
  cat: WALKING_LINES,
  boat: [LifeLine.river, LifeLine.canal],
  train: [LifeLine.rail],
};

/** One train per this many meters of track, on average. */
export const TRAIN_SPACING_M = 3000;

/**
 * Trains: a locomotive and `coaches` cars (life/vehicles.ts), `coupling` m apart. At a junction a
 * train keeps to the straightest track. It stops `dwell` seconds at a station it comes within
 * `stationReach` m of (then not again within `stationGap` m of that stop), and at the end of the
 * track, where it pulls back out the way it came.
 */
export const TRAIN = {
  /** So long after the last one left the next one comes, s; the first one comes sooner. */
  arrivals: [60, 120] as const,
  first: [10, 40] as const,
  /**
   * It sets off out of sight, so long before it comes into view, s: long enough to blow its horn at a
   * crossing or two by then (life/train-horns.ts).
   */
  approach: [20, 40] as const,
  /**
   * One that somebody asks for with a click so near a track, m, sets off nearer, s; and they are told
   * that none comes after so long, s. One that is to run so near to that place, m, is the one.
   */
  called: { reach: 45, approach: [2, 9], picky: 1.5, patience: 6, by: 12 } as const,
  coaches: [2, 4] as const,
  coupling: 1,
  /** How far from either end of a car it stands on the track, as a share of its length. */
  bogies: 0.15,
  dwell: [20, 40] as const,
  stationReach: 25,
  stationGap: 150,
  /** Breadcrumbs along the track behind the head, every this many meters (cars sit on them). */
  crumb: 2,
  /** Passed to the next tile, a train must land within this many meters of its track there. */
  handover: 5,
  /**
   * A train standing by on each siding, spur, or yard track: `margin` m in from the siding's
   * start (clear of the switch), with up to this many coaches, as many as fit.
   */
  standby: { margin: 15, coaches: [1, 3] as const },
} as const;

export type SpawnRule = {
  kind: Exclude<AgentKind, 'bird'>;
  /** One agent per this many meters of line, on average. */
  spacing: number;
  /** Speed range, m/s. */
  speed: readonly [number, number];
};

/** Who is spawned on each line kind. */
export const spawnRules: Readonly<Record<LifeLine, readonly SpawnRule[]>> = {
  [LifeLine.roadMajor]: [{ kind: 'vehicle', spacing: 30, speed: [7, 12] }],
  [LifeLine.roadMid]: [{ kind: 'vehicle', spacing: 50, speed: [6, 10] }],
  // Consume the legacy person stream on side streets, but spawnOn rejects those candidates.
  // This preserves unrelated traffic seeds while people use mapped walking lines only.
  [LifeLine.roadMinor]: [
    { kind: 'vehicle', spacing: 100, speed: [3, 6] },
    { kind: 'person', spacing: 50, speed: [0.9, 1.5] },
  ],
  [LifeLine.path]: [
    { kind: 'person', spacing: 20, speed: [0.9, 1.4] },
    { kind: 'dog', spacing: 180, speed: [0.8, 1.3] },
    { kind: 'cat', spacing: 300, speed: [0.5, 0.9] },
  ],
  [LifeLine.plaza]: [
    { kind: 'person', spacing: 10, speed: [0.6, 1.2] },
    { kind: 'cat', spacing: 300, speed: [0.5, 0.9] },
  ],
  [LifeLine.river]: [{ kind: 'boat', spacing: 200, speed: [1, 2.5] }],
  // Canals: a few small boats, slowly (the city's `traffic.canal` mix).
  [LifeLine.canal]: [{ kind: 'boat', spacing: 250, speed: [0.6, 1.4] }],
  // Sparse: a train every few kilometers of track, at a provincial line's easy pace.
  [LifeLine.rail]: [{ kind: 'train', spacing: TRAIN_SPACING_M, speed: [8, 14] }],
  // Trains stand by on sidings (tile/spawn.ts `spawnStandby`); none run there.
  [LifeLine.siding]: [],
};

/**
 * People stop for a while (chance per second, and how long in s), or turn back: rarely on their way
 * somewhere, more often strolling round a plaza.
 */
export const PERSON_PAUSE = { chance: 0.006, stroll: 0.03, seconds: [2, 8] as const };
export const PERSON_TURN = { chance: 0.0008, stroll: 0.005 } as const;

/**
 * Waving down a ride away from the mapped stops, and getting off again (life/hailing.ts). People
 * can do it at curbs `curb` m off the road's edge with a clear way of at most `footing` m to a
 * walk, looked for every `step` m of road. In coarse cells they stand farther off, so that their
 * cell stays `berth` m clear of the road.
 *
 * It takes a ride to start with: when one with room can be at such a curb within `coming` s, going
 * at `pace` of its usual speed, someone who can be there about as soon goes over to wave it down,
 * and it turns their way. That is someone seen in the last `fresh` s, in a party of
 * at most `party`, with `walk` m to go, or `back` m the way they came; the nearest `tries` of
 * them are asked. A tile sends a party every
 * so often (`every` s). They wait `patience` s, and don't try again for `cooldown` s.
 *
 * A driver with room pulls over for `dwell` s, for whoever stands at the curb or is on their `last`
 * m to it, and spends at most `arrival` s on getting there and waiting for them. `full` of them
 * never have room; the others take as many parties as they have `seats`. After `ride` s people want
 * to get off: at the nearest good curb within `search` s, which the driver looks for every `look`
 * s, `out` s after the vehicle stands. It is the ride they got on, or any other once theirs has
 * left the area or they are `overdue` s late.
 *
 * At most `waiting` parties wait, `riders` ride and `stops` vehicles stand in a tile, `spacing` m
 * apart and as far from a mapped stop, on roads at least `minWidth` m wide and straight there (a
 * cosine), `clear` m from junctions, lights and crossings, `deadEnd` m from a dead end and `parked`
 * m from a parked vehicle. A vehicle comes by faster than `rolling` m/s, `turned` m past a corner
 * and `rest` s after it last pulled over, and never holds up more than `most` vehicles, or a slow
 * one, within `reach` m behind it. Whoever waits waves for `seconds` s at a time while a ride is
 * within `reach` m.
 */
export const HAILING = {
  curb: 0.75,
  berth: 0.35,
  footing: 20,
  step: 6,
  coming: 35,
  pace: 0.6,
  fresh: 5,
  party: 3,
  walk: 40,
  back: 15,
  tries: 3,
  every: [4, 10],
  patience: [40, 60],
  cooldown: [60, 120],
  dwell: [3, 7],
  arrival: 20,
  last: 14,
  full: 0.25,
  seats: { jeepney: 3, tricycle: 2 },
  ride: [10, 40],
  search: 90,
  look: 5,
  out: 1,
  overdue: 20,
  waiting: 4,
  riders: 6,
  stops: 3,
  spacing: 30,
  minWidth: 5,
  straight: 0.985,
  clear: 7,
  deadEnd: 35,
  parked: 2.5,
  rolling: 0.5,
  turned: 7,
  rest: 20,
  behind: { reach: 25, slow: 1.5, most: 1 },
  wave: { reach: 60, seconds: 2.5 },
} as const;

/** Dry midday under a high sun; an altitude rule rather than a temperature model. */
export const HEAT = {
  hours: [660, 870],
  altitude: 45,
  share: 0.25,
  window: 10,
  reach: 25,
  dwell: [20, 60],
  cooldown: [180, 300],
  treeSeats: 2,
} as const;

/** Seconds an arrived person waits after the rain releases. */
export const SHELTER_DEPARTURE = { umbrella: [0, 6], first: 2, last: 60 } as const;

export const inHours = (minutes: number | undefined, [from, to]: readonly [number, number]) =>
  minutes !== undefined &&
  (to < from ? minutes >= from || minutes < to : minutes >= from && minutes < to);

export function hotAt(minutes: number | undefined, rain: number, sunAltitude: number | undefined) {
  return inHours(minutes, HEAT.hours) && rain === 0 && (sunAltitude ?? -90) >= HEAT.altitude;
}

/**
 * The low sun whose light people look up at: its altitudes, degrees, and the most `cover` of the sky,
 * a little more than fair weather's (life/sky.ts `SKY.maxCover`), before a shower closes it.
 */
export const LOW_SUN = { altitude: [-2, 7], cover: 0.85 } as const;

/** Whether the sun can be seen to come up or go down now, and which of the two. */
export function lowSun({
  minutes = 0,
  rain,
  sunAltitude = -90,
  cover = 0,
}: {
  minutes?: number;
  rain: number;
  sunAltitude?: number;
  cover?: number;
}): 'sunrise' | 'sunset' | undefined {
  const [from, to] = LOW_SUN.altitude;
  if (rain > 0 || cover > LOW_SUN.cover || sunAltitude < from || sunAltitude > to) return;
  return minutes < 720 ? 'sunrise' : 'sunset';
}

/**
 * Street dogs (askals, life/pet-motion.ts). Sniffs come in clusters: one begins with `chance` per
 * second, after slowing for `slow` s to `pace` of its walk, lasts `seconds`, and with the chance
 * `again` another follows `apart` s on. Now and then a stop is a long lie down (`lie.chance` of
 * them), a walk turns back (`turnChance` per second), or it trots at `trot.speed` m/s for
 * `trot.seconds`. It speeds up, settles from a trot, and stops by `ease` m/s². Each step of its
 * gait goes `stride` m.
 */
export const DOG = {
  sniff: {
    chance: 0.06,
    seconds: [1, 4.5] as const,
    again: 0.55,
    apart: [1.2, 3.5] as const,
    slow: 0.6,
    pace: 0.35,
  },
  turnChance: 0.01,
  trot: { chance: 0.02, speed: 2.6, seconds: [2, 5] as const },
  lie: { chance: 0.03, seconds: [30, 120] as const },
  ease: { up: 1.6, settle: 0.9, stop: 3 },
  stride: 0.35,
} as const;

/**
 * Cats rest or groom long, hold still for `freeze` s before setting off, and ease (m/s²) into
 * short walks. They occupy at most six slots per tile.
 */
export const CAT = {
  initialPause: [15, 40],
  pause: { chance: 0.14, seconds: [20, 75] },
  freeze: [0.5, 1.4],
  ease: 0.7,
  groomChance: 0.4,
  blockedPause: 2,
  stride: 0.25,
  maxPerTile: 6,
} as const;

/**
 * Where a street dog or cat belongs (life/pet-habits.ts), in m as the crow flies. It lives where it
 * was placed, or within `settle` m of that on its own line, `beside` m or less from a cart's
 * resting place or a tree. It goes out to a distance in `range`, heads back, and is home within
 * `near`. From `pull.from` of its range it favors ways leading home, by up to e^`strength`. Heading
 * for home, it turns round when that lies behind it (`awayCos`), `turnWalkM` walked metres after
 * it last turned and twice that each further time. `at` home, `out` and on its way `back`, `stops`
 * and `rest` scale how often it stops, and how long a cat rests or how likely a dog's stop is a
 * lie down.
 */
export const PET_HOME = {
  settle: 20,
  beside: 5,
  pull: { from: 0.4, strength: 3.5 },
  awayCos: -0.5,
  turnWalkM: 10,
  dog: {
    range: [30, 60],
    near: 10,
    at: { stops: 1.2, rest: 4 },
    out: { stops: 1, rest: 0.7 },
    back: { stops: 0.4, rest: 0.3 },
  },
  cat: {
    range: [12, 28],
    near: 4,
    at: { stops: 1.5, rest: 1.4 },
    out: { stops: 0.9, rest: 0.6 },
    back: { stops: 0.35, rest: 0.4 },
  },
} as const;

/**
 * The hours of dogs and cats, minutes of the day: dogs lie about more in the midday heat (`HEAT`)
 * and trot more in the cool of the morning and evening; cats rest less from dusk to early morning.
 */
export const PET_HOURS = {
  plain: { rest: 1, trot: 1 },
  dog: {
    morning: [300, 480],
    evening: [1020, 1200],
    out: { rest: 0.6, trot: 1.8 },
    hot: { rest: 2.2, trot: 0.4 },
  },
  cat: { hours: [1050, 420], out: { rest: 0.7, trot: 1 }, day: { rest: 1.2, trot: 1 } },
} as const;

/**
 * Dogs in company (life/pet-habits.ts), m unless noted. Every `look` s, two within `meetM` of each
 * other coming the opposite way, no more than `asideM` apart across the line, stop for a sniff, and
 * with `chance` one within `homeM` of home trots after someone `fromM` ahead for some `metres`,
 * `keepM` behind, no nearer than `closeM`. It gives up when they get `lostM` away, and keeps to
 * itself for `apartM` walked after any company.
 */
export const PET_COMPANY = {
  look: 0.5,
  meetM: 3.4,
  asideM: 1.2,
  apartM: 25,
  follow: {
    chance: 0.12,
    homeM: 25,
    fromM: [1.6, 6],
    metres: [5, 12],
    keepM: 2.2,
    closeM: 1,
    lostM: 9,
  },
} as const;

/**
 * Who walks together (life/people.ts): of the people spawned on a line, the shares that walk
 * alone, in twos, threes, and fours (cumulative); the chance each companion is a child (the
 * first is always an adult); and how far each step goes, m (the figure alternates its stride).
 */
export const PEOPLE = { groups: [0.62, 0.88, 0.97, 1] as const, child: 0.4, stride: 0.7 };

/**
 * Umbrellas (payong): the share of adults carrying one open, at least `base`, `rain` in rain from
 * `full` on (a drizzle brings out most of them too: it is said to give you a cold), and against the
 * sun from `sunFrom` degrees of solar altitude, up to `sun` by `sunFull`.
 */
export const UMBRELLA = {
  base: 0.02,
  rain: 0.75,
  full: 0.45,
  sun: 0.3,
  sunFrom: 35,
  sunFull: 65,
} as const;

/** Close-up canopy timing (seconds) and widths; distant figures keep their instant look. */
export const UMBRELLA_MOTION = {
  zoom: 19,
  open: 0.7,
  close: 0.9,
  stagger: 1.5,
  lost: 0.5,
  folded: 0.3,
  stageCutoff: 0.5,
  stages: [0.45, 0.75],
} as const;

/** The share of adults under an umbrella for `rain` (0–1) and the sun's altitude (degrees). */
export function umbrellaShare(rain: number, sunAltitude: number): number {
  const sun = Math.min(
    1,
    Math.max(0, (sunAltitude - UMBRELLA.sunFrom) / (UMBRELLA.sunFull - UMBRELLA.sunFrom)),
  );
  const wet = Math.min(1, rain / UMBRELLA.full);
  return Math.max(UMBRELLA.base, wet * UMBRELLA.rain, sun * UMBRELLA.sun);
}

/** Whether this adult carries an umbrella for the current share. */
export function underUmbrella(
  walker: { figure: 'adult' | 'child'; umbrella: number },
  share: number,
): boolean {
  return walker.figure === 'adult' && walker.umbrella < share;
}

/**
 * Errands: people go into the shops and homes beside their walk (life/errands.ts), metres and
 * seconds unless noted. A doorway stands `step` off its wall with `front` free on both sides, tried
 * every `wall` along it and at most `reach` from the walk. Homes are the buildings of `homeArea` m²
 * at least `homeWidth` wide. A door shows from `sight` along the way there, and each second its
 * `chance` is to be gone in by (`rain`: by those caught with no umbrella). At most `share` of the
 * people about are indoors, in small tiles by turns of `window`. They `stay`, `places` to a door,
 * wait inside while there is no room to come out (`look`), join their walk `onward` of the door,
 * and go in nowhere `again` for a while.
 */
export const ERRANDS = {
  step: 1,
  front: 0.7,
  wall: 5,
  reach: 8,
  homeArea: [20, 400],
  homeWidth: 3.5,
  maxHomes: 64,
  shopsPerBuilding: 4,
  sight: 12,
  chance: { shop: 0.1, home: 0.03, rain: 0.5 },
  share: 0.1,
  window: 90,
  stay: { shop: [20, 90], home: [60, 180] },
  closing: 10,
  places: { shop: 6, home: 4 },
  look: 1,
  onward: 1.5,
  again: [120, 300],
} as const;

/**
 * People running (life/running.ts): now and then someone walking alone runs at `speed` m/s for
 * `seconds` (`chance` per second), at most `maxPerTile` at once. In the rain those with no
 * umbrella run at `dash` m/s, on their way or to a covered shelter within `shelter.reach` m,
 * which they head for with `shelter.chance` (life/interactions.ts); elders only step out at
 * `elderDash`. Unreachable cover waits `shelter.retry` seconds before another route search.
 */
export const RUN = {
  chance: 0.004,
  seconds: [3, 8] as const,
  speed: [2.6, 3.4] as const,
  maxPerTile: 2,
  dash: [2.8, 3.6] as const,
  elderDash: [1.3, 1.7] as const,
  shelter: { reach: 60, chance: 0.9, retry: 5 },
} as const;

/**
 * Street vendors with their carts: one per this many meters of line (`spacing`), `marketBoost`
 * times as many on lines within `marketReach` m of a market, at most `maxPerTile`. A cart stands
 * `curb` m in from a road's edge, or `beside` m off a path or a park's edge, facing along it.
 */
export const VENDORS = {
  spacing: {
    [LifeLine.plaza]: 80,
    [LifeLine.path]: 250,
    [LifeLine.roadMinor]: 300,
  } as Readonly<Partial<Record<LifeLine, number>>>,
  marketReach: 120,
  marketBoost: 5,
  maxPerTile: 40,
  curb: 0.9,
  beside: 1.2,
} as const;
/**
 * Streets lined with stalls (a pack's `life.stalls`). `curb`: how far off the road the middle of each
 * is, m; `rank`: they are all out in the quieter hours too, unlike a lone vendor. `maxPerTile` counts
 * those as well that turn out to have a building in the way.
 */
export const STALL_ROWS = { curb: 1.2, maxPerTile: 240, rank: 0.4 } as const;
export const COMMERCE = { reach: 60, perShop: 0.5, max: 2 } as const;

/**
 * How people use a place (life/simulate.ts `Gatherer`): stand about and mill (`gather`), sit on a
 * bench (`sit`), run about a pitch (`play`), or walk the rows of a field with a carabao (`work`).
 */
export type PlaceBehavior = 'gather' | 'sit' | 'play' | 'work';

export type PlaceRule = {
  behavior: PlaceBehavior;
  /** People at the place: `base` plus `perMeter` per meter of its radius, at most `max`. */
  base: number;
  perMeter: number;
  max: number;
  /** How far from the place people wander, m past its radius (a building's: around it). */
  wander: number;
  /** Walking speed, m/s. */
  speed: readonly [number, number];
  /** How long people stand still between moves, s. */
  pause: readonly [number, number];
};

/**
 * People at places (SPEC.md §4 "Places"), by the place's kind. How many are out at a time
 * follows the place's own hours (rhythm.ts `placeShare`). At most `MAX_TILE_GATHERERS` per tile.
 */
export const PLACES: Readonly<Record<PlaceKind, PlaceRule>> = {
  worship: {
    behavior: 'gather',
    base: 4,
    perMeter: 0.6,
    max: 40,
    wander: 8,
    speed: [0.3, 0.8],
    pause: [5, 20],
  },
  school: {
    behavior: 'gather',
    base: 4,
    perMeter: 0.6,
    max: 40,
    wander: 8,
    speed: [0.4, 1.1],
    pause: [3, 12],
  },
  pitch: {
    behavior: 'play',
    base: 4,
    perMeter: 0.3,
    max: 14,
    wander: 0,
    speed: [1.5, 3.5],
    pause: [0.5, 3],
  },
  monument: {
    behavior: 'gather',
    base: 2,
    perMeter: 0.2,
    max: 8,
    wander: 5,
    speed: [0.3, 0.7],
    pause: [5, 20],
  },
  bench: { behavior: 'sit', base: 1, perMeter: 0, max: 2, wander: 0, speed: [0, 0], pause: [0, 0] },
  fountain: {
    behavior: 'gather',
    base: 3,
    perMeter: 0,
    max: 6,
    wander: 5,
    speed: [0.3, 0.7],
    pause: [5, 20],
  },
  farm: {
    behavior: 'work',
    base: 1,
    perMeter: 0.02,
    max: 4,
    wander: 0,
    speed: [0.3, 0.5],
    pause: [2, 6],
  },
};

/**
 * How people at places move (life/gatherer-motion.ts): how fast they turn (rad/s) and ease their
 * pace (m/s²) by behavior, and the cosine within which someone standing already faces their way.
 */
export const GATHERER_MOTION = {
  gather: { turn: 2.6, ease: 0.8 },
  sit: { turn: 0, ease: 0 },
  play: { turn: 5, ease: 3.5 },
  work: { turn: 1.2, ease: 0.5 },
  faced: 0.985,
  /** How long someone whose way is blocked stands before setting off another way, s. */
  balk: 0.5,
} as const;

/**
 * Loose circles of two to four: the chance someone moving on joins one, how far off (m) and how
 * long still to stand (s) the person they join may be; those there wait `stay` s past their
 * coming. The circle's `radius` (m), and how long each stays. Standing people turn at `turn` rad/s and, each `glance` s, look up to `aside`
 * radians away in `glances` of the cases.
 */
export const MINGLE = {
  join: 0.7,
  reach: 11,
  linger: 1,
  stay: 10,
  radius: 1.1,
  pause: [14, 45],
  turn: 1.6,
  glance: [4, 9],
  glances: 0.4,
  aside: 0.8,
} as const;

/**
 * Play follows a point that wanders over `reach` of the pitch, in legs of at least `leg` s at
 * about `speed` m/s. `chasers` of the players keep `near` it (m), aiming `lead` s ahead; the
 * others spread up to `spread` of the pitch round it, their bearing drifting once in `drift` s.
 * They run flat out past `burst` m.
 */
export const PLAY = {
  leg: 5,
  speed: 3,
  reach: 0.65,
  chasers: 0.35,
  near: [1.5, 4],
  lead: 1.2,
  spread: 0.6,
  drift: 90,
  burst: 7,
} as const;

/** At most this many people at places per tile. */
export const MAX_TILE_GATHERERS = 150;
/** The share of farm workers who lead a carabao. */
export const CARABAO_SHARE = 0.5;

/**
 * Birds: flocks per tile (at most one per roost or tree) and how long a flock stays over one
 * roost, s. Each flock's species sets the rest (life/birds.ts `BIRD_SPECIES`).
 */
export const BIRDS = {
  flocksPerTile: 5,
  stay: [15, 45] as const,
};

/** Ground feeding: bounded spot searches, visit seconds, nearby tree rests and landing blend. */
export const FORAGE = {
  attempts: 8,
  /** Search radius in metres for both reachable shoreline and a nearby resting tree. */
  reach: 40,
  visit: [60, 180],
  returnChance: 0.8,
  settleSeconds: 1,
} as const;

/**
 * Birds in trees: a flock picking where to go next lands in a tree (a perch, raster/geometry.ts)
 * with its species' chance (life/birds.ts `BirdSpec.perch`), settles within `spread` m of its
 * trunk, and stays its `stay`. A gust in the crown of at least `flush` (life/wind.ts strength ×
 * life/gusts.ts `gustAt`) sends it up at once, its birds scattering outward for `scatter`
 * seconds before they regroup.
 */
export const PERCH = { spread: 2.5, flush: 0.85, scatter: 1.2 } as const;

/**
 * A circling flock's round is never a perfect circle: its radius and its pace drift by up to
 * these shares, over tens of seconds (`rate`, rad/s).
 */
export const BIRD_SWAY = { width: 0.25, pace: 0.2, rate: 0.31 } as const;

/** Mouse reach in CSS cells, and escape speed relative to a normal flight step. */
export const BIRD_POINTER = { cells: 3, flee: 2 } as const;

/** Individual mouse-flush reaction delays and acceleration into flight, in seconds. */
export const BIRD_TAKEOFF = { stagger: 0.18, seconds: [0.4, 0.7] } as const;

/** Airborne escape: radians/s of turning, acceleration in cruise speeds/s, regroup speed. */
export const BIRD_FLIGHT = {
  flee: BIRD_POINTER.flee,
  turn: 5,
  accelerate: 3,
  regroup: 1.4,
} as const;

/**
 * Birds and the weather: from `shelter` rain (0–1) they stay in, or at least stop feeding; a flock's
 * circle drifts `drift` m downwind at full wind strength, and circling it
 * speeds up by up to `push` on the downwind side.
 */
export const BIRD_WEATHER = { shelter: 0.5, drift: 12, push: 0.5 } as const;

/**
 * Birds that perch sit the rain out in the crown of the nearest tree, out of sight, and burst out
 * of it once it is over (`Flock.cover`).
 * - `rain`: 0–1, from where on they go in, which a drizzle never reaches, and below which it is over.
 * - `leaves`, `closes`: so close to the trunk the leaves hide them, and so far from it they close up
 *   on their way in, m.
 * - `starts`, `leaving`, `apart`: a flock is off up to so many s after it first minds the rain, and
 *   out again so many s after the last of it, its birds up to so many s after each other.
 * - `round`: it goes round for so many s, and then comes down on the wet grass.
 * - `peeks`: every so many s one of a flock looks out of the leaves and shakes itself, for so many s.
 * - `cloud`: a visitor's little cloud sends in those up to so many m around it, and keeps those
 *   within so many m in there.
 * - `sings`: the share of flocks of which one is seen to sing once they are out.
 */
export const BIRD_COVER = {
  rain: [0.4, 0.1],
  leaves: 2,
  closes: 14,
  starts: 3,
  leaving: [1, 9],
  apart: 1.1,
  round: [7, 14],
  peeks: [24, 1.8],
  cloud: [6, 40],
  sings: 0.4,
} as const;

/** How often a bird on wet ground bathes, a beat of its wings and a shake: every so many s, for so long. */
export const BIRD_BATH = { wet: 0.25, every: 6, lasts: 1.3 } as const;

/**
 * A flying bird's shadow (life/draw.ts): it flies `altitude` m up, so its shadow falls that
 * height over the tangent of the sun's altitude away from the sun, but never more than `reach`
 * m off; it darkens the ground by `dark`. A `kite` flies higher.
 */
export const BIRD_SHADOW = { altitude: 8, kite: 22, reach: 40, dark: 0.3 } as const;

/**
 * A life texel with no agent (kind bits 0) whose last byte is this marks a flying bird's shadow:
 * the glyph shader darkens the map there by `BIRD_SHADOW.dark` (shaders/glyph.ts).
 */
export const LIFE_SHADOW = 1;

/**
 * A vehicle's or a large figure's shadow on the ground (life/ground-shadows.ts): it reaches its
 * height over the tangent of the sun's altitude away from the sun, at most `reach` m, and darkens
 * the ground by `dark`. Vehicles cast one from `vehicleCellsPerMeter`, people from
 * `figureCellsPerMeter`, whose shadow takes up `figureFootprint` of their width.
 */
export const GROUND_SHADOW = {
  reach: 4,
  dark: 0.34,
  vehicleCellsPerMeter: 1.2,
  figureCellsPerMeter: 2.4,
  figureFootprint: 0.6,
} as const;

/** A life texel with no agent whose last byte is this marks a ground shadow, sextant by sextant. */
export const LIFE_GROUND_SHADOW = 2;

/**
 * A boat's wake (life/wakes.ts): a life texel with no agent bit whose last byte is this draws its
 * glyph as foam on water cells; land cells ignore it (shaders/glyph.ts).
 */
export const LIFE_WAKE = 3;

/**
 * Boat wakes (life/wakes.ts): the zoom they start at; the speeds a boat has none below and its
 * longest at (m/s); each arm's angle from straight behind (the Kelvin angle, degrees); the length
 * behind the stern by craft (m) and the share of it a slow boat keeps; its limits in cells, and the
 * length it shows all its detail from; how fast a crest widens (m per m); the weakest foam drawn;
 * how much speckle roughens its edges; the glyph for each foam strength, strongest first (weaker
 * only tints the water); and how many boats and cells each frame may spend on them.
 */
export const WAKE = {
  zoom: { min: 15 },
  minSpeed: 0.3,
  fullSpeed: 2.5,
  angle: 19.5,
  length: { rowboat: 14, banca: 34, motorboat: 44 },
  baseLength: 0.4,
  minCells: 4,
  maxCells: 48,
  fineCells: 24,
  rim: 0.06,
  minFoam: 0.05,
  speckle: 0.2,
  glyphs: [
    { from: 0.58, glyph: '≈' },
    { from: 0.34, glyph: '~' },
    { from: 0.22, glyph: '·' },
  ],
  maxPerFrame: 64,
  maxVisits: 8000,
} as const;

/** A boat's wake at `zoom`, 0–1 by its speed in m/s; none when it is slow, held, or too far out. */
export const boatWake = (zoom: number, speed: number, held: boolean): number | undefined =>
  held || zoom < WAKE.zoom.min || speed <= WAKE.minSpeed
    ? undefined
    : Math.min(1, speed / WAKE.fullSpeed);

/**
 * How much of each kind is out at a time of day (`daylight`, 0 night – 1 day, life/sun.ts):
 * fewer people and cars at night, and birds roost after dusk. Each agent has a fixed rank in
 * 0–1 and shows while its rank is below this.
 */
export function activity(kind: AgentKind, daylight: number): number {
  switch (kind) {
    case 'vehicle':
      return 0.3 + 0.7 * daylight;
    case 'person':
      return 0.12 + 0.88 * daylight;
    case 'boat':
      return 0.2 + 0.8 * daylight;
    case 'bird':
      return Math.min(1, Math.max(0, (daylight - 0.2) / 0.5));
    case 'train':
      return 0.5 + 0.5 * daylight;
    case 'dog':
      return 0.5 + 0.5 * daylight;
    case 'cat':
      return 0.7 + 0.3 * daylight;
  }
}

/** How much of the night creatures (bats) are out: from dusk, all of them by full night. */
export const nightActivity = (daylight: number) =>
  Math.min(1, Math.max(0, (0.45 - daylight) / 0.3));

/**
 * How much of each kind is out (0–1), and of the people at each kind of place: each agent shows
 * while its rank is below its kind's (or its place's).
 */
export type Activity = Readonly<Record<AgentKind, number>> & {
  /** Night creatures (bats, life/birds.ts `nocturnal`): `nightActivity`. */
  night: number;
  /** People by district, when the city's rhythm tells them apart (life/mover-share.ts). */
  districts?: Readonly<Record<RhythmDistrict, number>>;
  places: Readonly<Record<PlaceKind, number>>;
  season?: { visitors: number; congregations: number };
  /** The harvest scene (climate.ts `harvestAt`), when the city has one and the crop has a stage. */
  harvest?: HarvestNow;
  /** Share of parked cars showing per slot, when the city's parking follows the day. */
  parking?: Readonly<Record<ParkingSlot, number> & { mall?: number }>;
  /** Of those, the share that is drawn at a lower quality, which may be more for some. */
  drawn?: (owner: object) => number;
};

/** Share of drying slots that hold palay at the peak of the harvest (life/palay.ts). */
export const PALAY_SHOW_SHARE = 0.35;
/** Here rather than in fixtures.ts so the legend, which loads at startup, stays free of it. */
export const PALAY_PAINT = [0.96, 0.76, 0.24] as const;
export const PALAY_COVER_PAINT = [0.16, 0.38, 0.78] as const;

/**
 * How much of each kind is out: by the city's daily rhythm at `clock.minutes` past local
 * midnight on `clock.weekday` (the pack's `life.rhythm` and `life.schedules`, else the
 * defaults, rhythm.ts), or without a clock, by the daylight alone (`activity`). Birds and bats
 * always follow the daylight; dogs keep to people's hours, but some are always out.
 */
/** Illustrative field attendance, leaving spawn counts and carabao ownership unchanged. */
export function cropWork(stage: CropStage, progress: number): number {
  switch (stage) {
    case 'fallow':
      return 0.15;
    case 'flooded':
      return 0.8;
    case 'transplanted':
      return progress < 0.4 ? 1 : 0.5;
    case 'growing':
      return 0.35;
    case 'ripe':
      return 0.6;
    case 'harvested':
      return progress < 0.4 ? 1 : 0.25;
  }
}

/** How full the lots of malls and big stores are on this day of the week, at this hour. */
function mallParking(
  { mall, mall_days }: ParkingConfig,
  { minutes, weekday }: { minutes: number; weekday: number },
): number {
  const day = mall_days?.find(({ weekdays }) => weekdays.includes(weekday));
  return Math.min(1, curveAt(mall!, minutes) * (day?.factor ?? 1));
}

export function activityLevels(
  daylight: number,
  clock?: {
    minutes: number;
    weekday: number;
    classes?: boolean | undefined;
    life?: Pick<CityLifeConfig, 'rhythm' | 'rhythm_days' | 'schedules' | 'parking'> | undefined;
    crop?: CropNow | undefined;
    harvest?: HarvestNow | undefined;
  },
  season?: Pick<RuntimeSeasonConfig, 'visitors' | 'congregations'>,
): Activity {
  const byRhythm = (kind: 'vehicle' | 'person' | 'boat' | 'train') =>
    clock
      ? curveAt(rhythmFor(clock.life, kind, clock.weekday), clock.minutes)
      : activity(kind, daylight);
  const places = {} as Record<PlaceKind, number>;
  for (const kind of PLACE_KINDS) {
    places[kind] = clock ? placeShare(kind, clock, clock.life) : activity('person', daylight);
  }
  if (clock?.crop) places.farm *= cropWork(clock.crop.stage, clock.crop.progress);
  const person = byRhythm('person');
  return {
    vehicle: byRhythm('vehicle'),
    person,
    boat: byRhythm('boat'),
    train: byRhythm('train'),
    bird: activity('bird', daylight),
    dog: Math.max(person, activity('dog', 0)),
    cat: activity('cat', daylight),
    night: nightActivity(daylight),
    places,
    ...(clock &&
      hasDistricts(clock.life) && {
        districts: {
          centre: person * districtFactor(clock.life, 'centre', clock),
          home: person * districtFactor(clock.life, 'home', clock),
        },
      }),
    ...((season?.visitors || season?.congregations) && {
      season: {
        visitors: season.visitors && clock ? curveAt(season.visitors.hours, clock.minutes) : 0,
        congregations:
          season.congregations && clock ? curveAt(season.congregations.hours, clock.minutes) : 0,
      },
    }),
    ...(clock?.harvest && { harvest: clock.harvest }),
    ...(clock?.life?.parking && {
      parking: {
        lot: curveAt(clock.life.parking.lot, clock.minutes),
        ...(clock.life.parking.mall && { mall: mallParking(clock.life.parking, clock) }),
        centre: curveAt(clock.life.parking.centre, clock.minutes),
        home: curveAt(clock.life.parking.home, clock.minutes),
      },
    }),
  };
}

/** How many of those who visit the graves stay at home in the rain (festive/undas/hours.ts). */
const SOAKED = 0.35;
/** The same hour while it rains, 0-1. Whoever goes to church goes, and has an umbrella. */
export const rainedOn = (levels: Activity, rain: number): Activity =>
  rain && levels.season?.visitors
    ? { ...levels, season: { ...levels.season, visitors: levels.season.visitors * (1 - SOAKED * rain) } } // prettier-ignore
    : levels;

/** Whether two activities differ by more than `epsilon` for any kind or place. */
export function activityChanged(a: Activity, b: Activity, epsilon = 0.001): boolean {
  const kinds: readonly AgentKind[] = ['vehicle', 'person', 'boat', 'bird', 'train', 'dog', 'cat'];
  return (
    kinds.some((k) => Math.abs(a[k] - b[k]) > epsilon) ||
    Math.abs(a.night - b.night) > epsilon ||
    Math.abs((a.districts?.centre ?? 0) - (b.districts?.centre ?? 0)) > epsilon ||
    Math.abs((a.districts?.home ?? 0) - (b.districts?.home ?? 0)) > epsilon ||
    PLACE_KINDS.some((k) => Math.abs(a.places[k] - b.places[k]) > epsilon) ||
    Math.abs((a.season?.visitors ?? 0) - (b.season?.visitors ?? 0)) > epsilon ||
    Math.abs((a.season?.congregations ?? 0) - (b.season?.congregations ?? 0)) > epsilon ||
    Math.abs((a.harvest?.drying ?? 0) - (b.harvest?.drying ?? 0)) > epsilon ||
    Math.abs((a.harvest?.tractors ?? 0) - (b.harvest?.tractors ?? 0)) > epsilon ||
    a.harvest?.spread !== b.harvest?.spread ||
    PARKING_SLOTS.some(
      (slot) => Math.abs((a.parking?.[slot] ?? 1) - (b.parking?.[slot] ?? 1)) > epsilon,
    ) ||
    Math.abs((a.parking?.mall ?? 1) - (b.parking?.mall ?? 1)) > epsilon
  );
}

/**
 * Who belongs to a commercial centre: someone who starts with at least `minShops` mapped shops
 * within `radiusM` (life/mover-share.ts). On the first city's OSM shops, about one road in seven.
 */
export const DISTRICT = { radiusM: 200, minShops: 5 } as const;

/** Illustrative long pauses beside memorials and outside churches, in seconds. */
export const SEASON_CROWD = {
  pause: [40, 180] as const,
  speed: [0.3, 0.7] as const,
  congregationWanderScale: 1.5,
};

/** The render class each kind is drawn with (its glyphs and color, theme.ts). */
export const lifeClassFor: Readonly<Record<AgentKind, LifeClass>> = {
  vehicle: 'life_vehicle',
  // Dogs are drawn as people are (their own figures, life/dogs.ts): the classes are all taken.
  // Listed before people, so a lookup from the class finds people.
  dog: 'life_person',
  cat: 'life_person',
  person: 'life_person',
  boat: 'life_boat',
  bird: 'life_bird',
  train: 'life_train',
};

/**
 * What the glyph pass may do on a cell, by the map class under it (`cellBits`): which agents
 * may be drawn there, and how the night lights it.
 */
export const CellBit = {
  /** Shop paint eligibility, independent of the class id's bit-mask range. */
  frontage: 256,
  vehicle: 1,
  person: 2,
  boat: 4,
  bird: 8,
  /** Some cells show a lit window at night. */
  window: 16,
  /** Major and secondary roads: a warm lit corridor from dusk, until streetlights show. */
  streetlight: 32,
  train: 64,
  /**
   * Grounds classes (classes.ts `groundClasses`): a church's or a school's grounds, where people
   * may stand on the cells without a height, never on the buildings.
   */
  grounds: 128,
} as const;
/**
 * Above the bits: the share of its own glyphs a class keeps under the surfaces (surfaces.ts), out of
 * 127. An array of its own would take the glyph shader past the uniforms every device has.
 */
export const KEEP_SHIFT = 24;
/** Unique permission pattern for bounded event walkers; ordinary vehicles/exhaust use 3. */
export const EVENT_PERSON_BITS = CellBit.person | CellBit.vehicle | CellBit.train;

/**
 * Streetlights (life/lights.ts) along major and secondary roads, always at the roadside: shown
 * from `zoom`, one every `spacing` m alternating sides, `setback` m in from the carriageway's
 * edge (so the head lands on the road, not the buildings beside it) but never nearer the center
 * line than `minSide` of the half-width, each lighting a pool `radius` m across. None stand in a
 * divided road's median (another carriageway alongside, `minMedian`–`median` m off). `dead` of
 * them are out and `flicker` of them flicker.
 */
export const STREETLIGHT = {
  zoom: { min: 15 } as ZoomBand,
  ...LAMP_PLACEMENT,
  radius: 12,
  /** How far in over the road a lamp's arm reaches, m: its pool is centered there. */
  reach: 3,
  dead: 0.1,
  flicker: 0.1,
} as const;
/** The light of a lone lamp (raster/lone-lamps.ts): smaller than a streetlight's, dimmer, and lower, m. */
export const LONE_LAMP = { radius: 10, strength: 0.75, high: 3.4 } as const;
/** The colored light of a promenade's lantern (raster/promenades.ts): the lights of a row run into each other. */
export const ROW_LAMP = { radius: 11, strength: 1.2, high: 3.6 } as const;
/** A pair of them as one light over the middle of the street, once a character covers so many m (`from`). */
export const ROW_PAIR = { radius: 14, strength: 1, from: 1.3 } as const;

/**
 * Headlight beams (life/lights.ts `packBeams`): a moving vehicle's lights reach `length` m ahead,
 * the cone widening by `spread` m per m, `strength` at its brightest (0–1).
 */
export const BEAM = { length: 14, spread: 0.35, strength: 0.8 } as const;

/** A candle (life/lights.ts `packCandles`): a pool `radius` m across, `strength` at its brightest. */
export const CANDLE = { radius: 6, strength: 0.85 } as const;

/**
 * A flashlight (life/lights.ts `packTorches`): pools one behind the other, each so many m ahead of
 * the hand and `radius` m across, `strength` at its brightest.
 */
export const TORCH = [
  { ahead: 2, radius: 1.4, strength: 0.7 },
  { ahead: 4, radius: 2.1, strength: 0.55 },
  { ahead: 6.5, radius: 3, strength: 0.4 },
] as const;

/**
 * Floodlit landmarks (life/lights.ts): the light washes `spill` m past a landmark's footprint,
 * counted at most `maxRadius` m from its center (a big campus is lit around its heart, not
 * whole), `strength` at its brightest; a point landmark counts as `pointRadius` m across.
 */
export const FLOOD = { spill: 6, maxRadius: 30, pointRadius: 6, strength: 0.55 } as const;

/**
 * Lit shops and markets (life/lights.ts), while open (shared rhythm.ts `shopHours`): the light
 * spills `spill` m past the footprint, counted at most `maxRadius` m from its center, `strength`
 * at its brightest; a point shop counts as `pointRadius` m across.
 */
export const SHOP = {
  spill: 8,
  maxRadius: 30,
  pointRadius: SHOP_POINT_RADIUS_M * 2,
  strength: 0.9,
} as const;

/** A vendor's cart carries a bulb at night: a pool `radius` m across, `strength` at its brightest. */
export const BULB = { radius: 3, strength: 0.6 } as const;

/**
 * The pressure lamp of a boat that fishes at night (life/lights.ts `packCandles`), white and steady:
 * the last few meters of its `radius` hardly show. The ripples close to it are in wildlife/lamp-light.ts.
 */
export const LANTERN = { radius: 10, strength: 1 } as const;

/** The bit an agent needs on the cell under it. */
export const agentBit: Readonly<Record<AgentKind, number>> = {
  vehicle: CellBit.vehicle,
  person: CellBit.person,
  boat: CellBit.boat,
  bird: CellBit.bird,
  train: CellBit.train,
  // Dogs go where people go.
  dog: CellBit.person,
  cat: CellBit.person,
};

/** The window hours each lit class keeps (`windowShares`). */
export const WINDOW_GROUP_OF: Readonly<Partial<Record<RenderClass, WindowGroup>>> = {
  building: 'home',
  building_daytime: 'daytime',
  building_school: 'daytime',
  building_market: 'market',
  building_religious: 'worship',
  building_hospital: 'hospital',
  building_station: 'station',
};

/** The glyph pass's `u_windowShare`: a group's share at its index in `WINDOW_GROUPS`. */
export const windowShareUniform = (shares: Readonly<Record<WindowGroup, number>>): Float32Array =>
  Float32Array.from(WINDOW_GROUPS, (group) => shares[group]);

const roads = ['road_major', 'road_mid', 'road_minor'];
const water = ['water_river', 'water_stream', 'water_area', 'water_sea'];
const lit: readonly string[] = roofClasses;
/** Where people can't stand: roofs, water, and walls. */
const noWalking = new Set([
  ...lit,
  'building_part',
  'building_woodwork',
  ...water,
  'barrier',
  'coastline',
]);

/**
 * Per class id, the `CellBit`s of its cells. Vehicles keep to roads, trains to track (and the
 * roads it crosses), and boats to water; people
 * stay off roofs and water; birds fly anywhere. Empty cells (id 0) count as open ground.
 */
export function cellBits(): Int32Array {
  const bits = new Int32Array(MAX_CLASSES);
  bits[0] = CellBit.person | CellBit.bird;
  for (const cls of renderClasses) {
    const id = classId(cls);
    let b = CellBit.bird;
    if (!noWalking.has(cls)) b |= CellBit.person;
    if (roads.includes(cls)) b |= CellBit.vehicle | CellBit.train;
    if (cls === 'rail') b |= CellBit.train;
    if (cls === 'road_major' || cls === 'road_mid') b |= CellBit.streetlight;
    if (water.includes(cls)) b |= CellBit.boat;
    if (lit.includes(cls)) b |= CellBit.window;
    if (groundClasses.includes(cls)) b |= CellBit.grounds;
    if (cls.startsWith('building') || cls === 'furniture') b |= CellBit.frontage;
    bits[id] = b;
  }
  return bits;
}
export const SIGNAL = {
  greenA: [20, 35],
  greenB: [15, 30],
  amber: 3,
  allRed: 2,
  midBlock: { green: 40, walk: 12 },
  gap: 1.5,
  lookahead: 40,
  brake: 3,
  walkMin: 5,
} as const;

/** Protect full road-vehicle signal and linked-route lookahead before splitting a road. */
export const ROAD_SPLIT_CLEARANCE_M =
  Math.max(SIGNAL.lookahead, FILLET.lookaheadM, JUNCTION.linkedLookaheadM) +
  SIGNAL.gap +
  Math.max(...VEHICLE_TYPES.map((vehicle) => VEHICLES[vehicle].length / 2));
