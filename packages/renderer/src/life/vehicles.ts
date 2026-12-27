/**
 * The life layer's vehicles (SPEC.md §4 "Life layer"): what kinds there are, how big, and how
 * each looks. A vehicle smaller than a couple of cells on screen is one glyph; a bigger one is
 * drawn at its real size from a top-down plan of its parts (life/draw.ts). Which kinds drive on
 * which roads is a city's traffic mix (its pack's `traffic`), over `DEFAULT_TRAFFIC`.
 */
import {
  TRAFFIC_ROADS,
  PROCESSION_GEOMETRY,
  type BoatType,
  type TrafficMix,
  type TrafficRoad,
  type VehicleType,
} from '@atlas/shared';
import { LifeLine } from './geometry';
import { FINE_PLANS } from './vehicle-plans';

/**
 * A vehicle cell's part, which the glyph shader colors from the vehicle's paint
 * (shaders/glyph.ts). `mini` is a whole vehicle in one glyph.
 */
export const VehiclePart = {
  body: 0,
  roof: 1,
  glass: 2,
  headlight: 3,
  taillight: 4,
  trim: 5,
  /** A second color: a jeepney's stripes. */
  accent: 6,
  mini: 7,
} as const;
export type VehiclePart = (typeof VehiclePart)[keyof typeof VehiclePart];

/** The glyph each part is drawn with. The color does most of the work. */
export const PART_GLYPHS: Readonly<Record<Exclude<VehiclePart, typeof VehiclePart.mini>, string>> =
  {
    [VehiclePart.body]: '█',
    [VehiclePart.roof]: '▓',
    [VehiclePart.glass]: '▒',
    [VehiclePart.headlight]: '█',
    [VehiclePart.taillight]: '█',
    [VehiclePart.trim]: '▓',
    [VehiclePart.accent]: '█',
  };

/** Plan letters → parts; `.` is empty. */
const planLetters: Readonly<Record<string, VehiclePart>> = {
  B: VehiclePart.body,
  R: VehiclePart.roof,
  G: VehiclePart.glass,
  H: VehiclePart.headlight,
  T: VehiclePart.taillight,
  D: VehiclePart.trim,
  A: VehiclePart.accent,
  L: VehiclePart.trim,
  // A fire truck's ladder and its white cab.
  J: VehiclePart.trim,
  F: VehiclePart.roof,
};

/**
 * Paints, by index into the theme's `vehiclePaints` (theme.ts). At most 16: the life texel
 * keeps a vehicle's paint in 4 bits.
 */
export const Paint = {
  white: 0,
  silver: 1,
  graphite: 2,
  red: 3,
  maroon: 4,
  blue: 5,
  sky: 6,
  yellow: 7,
  green: 8,
  orange: 9,
  purple: 10,
  chrome: 11,
  cream: 12,
  teal: 13,
  pink: 14,
} as const;
export const PAINT_COUNT = 15;

export type VehicleSpec = {
  /** Meters. */
  length: number;
  width: number;
  /** Times the road's (or river's) speed (config.ts `spawnRules`). */
  speed: number;
  /** At most this fast, m/s. */
  maxSpeed?: number;
  /** Rides by the road's right edge instead of in a lane (config.ts `laneOffset`). */
  curb?: boolean;
  /** Meters tall, for its shadow on the ground. */
  height: number;
  /** Paints it may have, each equally likely. */
  paints: readonly number[];
  /** One glyph when small: across the screen, up or down, then rising and falling if it has them. */
  mini: readonly [string, string];
  /**
   * Seen from above, front to the right: one string per row across the vehicle, its left side
   * first. Letters are parts (`planLetters`).
   */
  plan: readonly string[];
  /** Close-up plans (life/vehicle-plans.ts), about twice as fine; individuals vary between them. */
  fine?: readonly (readonly string[])[];
};

const P = Paint;

/** A long vehicle in one glyph: across the screen, and up or down it. */
const BAR = ['▬', '▮'] as const;

/** Boat paints never use these: they vanish on water. */
export const BOAT_PAINTS_AVOID: readonly number[] = [P.blue, P.sky, P.teal, P.green];

/** Something the life layer draws from a plan: a vehicle, a boat, or a vendor's cart. */
export type CraftType =
  | VehicleType
  | BoatType
  | ProcessionCraft
  | RailCraft
  | StallCraft
  | AnimalCraft
  | EmergencyCraft
  | PeddlerCraft
  | ServiceCraft
  | RescueCraft
  | GroundCraft
  | ClubCraft;

export type PeddlerCraft = 'box-cart' | 'fry-cart' | 'flatbed-cart';
export const PEDDLER_GLYPHS = ['\uE0C9', '\uE0CA', '\uE0CB'] as const;
export const isPeddlerCart = (prop: string): prop is PeddlerCraft =>
  prop === 'box-cart' || prop === 'fry-cart' || prop === 'flatbed-cart';
/** Metres ahead of the adult pusher; also used by swept physical clearance. */
export const peddlerCartOffset = (craft: PeddlerCraft) => 0.7 + VEHICLES[craft].length / 2;

export type EmergencyCraft = 'ambulance' | 'police' | 'firetruck';

/** What the city's own crews drive: the garbage truck (life/garbage-round.ts), the roller that presses
 * down a repaired road (life/road-repair.ts), the truck of who mends a line (life/line-repair.ts),
 * the one that takes a damaged car away on its bed (life/crash.ts), and what comes from the roads
 * department's yard: a dump truck and a grader (life/depot/). And a truck with a container, which
 * brings something to a warehouse (life/docks/). */
export type ServiceCraft =
  'garbagetruck' | 'roller' | 'linetruck' | 'towtruck' | 'dumptruck' | 'grader' | 'container';

/** What goes round a golf course, with two players and their bags (grounds/golfers.ts). */
export type ClubCraft = 'golfcart';

/** The boat that fetches people out of flooded streets (life/rescue-boat.ts). */
export type RescueCraft = 'rescueboat';

/**
 * What works a large field, a landfill, a yard or a road that is built, and never goes on a street (grounds/, life/depot/, life/docks/):
 * `length` takes in what a tractor pulls, and leaves out the arm of an excavator.
 */
export type GroundCraft =
  'tractor' | 'harvester' | 'bulldozer' | 'excavator' | 'mixertruck' | 'forklift';

/**
 * What a farmer leads along a field (life/simulate.ts `Gatherer`): a carabao, or in some crop
 * stages the two-wheeled hand tractor (kuliglig) that some farmers plow and haul with.
 */
export type AnimalCraft = 'carabao' | 'hand-tractor';

/** A street vendor's cart (life/simulate.ts `Stall`), which stands where people walk. */
export type StallCraft = 'cart';

/**
 * A cart as one glyph: a striped awning, drawn by the glyph atlas (glyphs/atlas.ts). A Private
 * Use code point, after people's figures (life/people.ts).
 */
export const STALL_GLYPH = '';

/** A train's cars (life/simulate.ts): a locomotive at the head, then its coaches. */
export type RailCraft = 'locomotive' | 'coach';

/** A train's paints: the whole train shares one. */
export const TRAIN_PAINTS: readonly number[] = [
  Paint.orange,
  Paint.orange,
  Paint.blue,
  Paint.cream,
];

/** A river procession's own boats (life/procession.ts). */
export type ProcessionCraft = 'pagoda' | 'voyador' | 'baroto' | 'sailboat';

export const VEHICLES: Readonly<Record<CraftType, VehicleSpec>> = {
  car: {
    fine: FINE_PLANS.car,
    height: 1.5,
    ...PROCESSION_GEOMETRY.vehicles.car,
    speed: 1,
    paints: [P.white, P.silver, P.graphite, P.red, P.blue, P.sky, P.maroon, P.yellow],
    mini: BAR,
    // Trunk, rear window, roof, windshield, hood.
    plan: ['TBGRRRRGGBBH', 'BBGRRRRGGBBB', 'BBGRRRRGGBBB', 'TBGRRRRGGBBH'],
  },
  motorcycle: {
    fine: FINE_PLANS.motorcycle,
    height: 1.4,
    ...PROCESSION_GEOMETRY.vehicles.motorcycle,
    speed: 1.1,
    paints: [P.graphite, P.red, P.blue, P.silver, P.graphite],
    mini: ['•', '•'],
    // The rider (trim) astride.
    plan: ['TBDDBH'],
  },
  tricycle: {
    fine: FINE_PLANS.tricycle,
    height: 1.7,
    length: 2.6,
    width: 1.6,
    speed: 0.8,
    paints: [P.red, P.blue, P.yellow, P.green, P.orange, P.sky, P.teal, P.purple],
    mini: ['▪', '▪'],
    // A motorcycle on the left, its roofed sidecar on the right, shorter at the front.
    plan: ['TBBDBBH', 'RRRRRG.', 'RRRRRG.'],
  },
  jeepney: {
    fine: FINE_PLANS.jeepney,
    height: 2.4,
    length: 7,
    width: 2,
    speed: 0.9,
    paints: [P.chrome, P.chrome, P.white, P.blue, P.red, P.yellow, P.green, P.purple, P.pink],
    mini: BAR,
    // A long roof striped down its sides, the open door at the back, a short hood.
    plan: ['TAAAAAAAAAGBBH', 'DRRRRRRRRRGBBB', 'TAAAAAAAAAGBBH'],
  },
  van: {
    fine: FINE_PLANS.van,
    height: 2.3,
    length: 5.4,
    width: 1.9,
    speed: 1,
    paints: [P.white, P.white, P.white, P.silver, P.cream],
    mini: BAR,
    // A long roof with rows of seats under it, and hardly any hood.
    plan: ['TGRGRGRGRGGH', 'BRRRRRRRRGGB', 'BRRRRRRRRGGB', 'TGRGRGRGRGGH'],
  },
  bus: {
    fine: FINE_PLANS.bus,
    height: 3.2,
    length: 11,
    width: 2.5,
    speed: 0.85,
    paints: [P.white, P.blue, P.yellow, P.green, P.red],
    mini: BAR,
    // Air conditioners on the roof.
    plan: ['TBBBBBBBBBBBBBBBGH', 'BRRDDRRRRRRDDRRRGB', 'TBBBBBBBBBBBBBBBGH'],
  },
  truck: {
    fine: FINE_PLANS.truck,
    height: 3,
    ...PROCESSION_GEOMETRY.vehicles.truck,
    speed: 0.85,
    paints: [P.blue, P.red, P.white, P.green, P.yellow],
    mini: BAR,
    // A cargo bed behind the cab.
    plan: ['TDDDDDDDDDDBBBGH', 'DDDDDDDDDDDBBRGB', 'TDDDDDDDDDDBBBGH'],
  },
  bicycle: {
    fine: FINE_PLANS.bicycle,
    height: 1.5,
    length: 1.8,
    width: 0.6,
    speed: 0.7,
    maxSpeed: 5,
    curb: true,
    paints: [P.graphite, P.red, P.blue, P.silver, P.green, P.yellow],
    mini: ['·', '·'],
    // Two wheels and the rider (trim) between them.
    plan: ['TDBDDBH'],
  },
  pedicab: {
    fine: FINE_PLANS.pedicab,
    height: 1.7,
    length: 2.1,
    width: 1.3,
    // Pushed along by one pair of legs, with two in the sidecar.
    speed: 0.42,
    maxSpeed: 3.2,
    curb: true,
    paints: [P.blue, P.green, P.orange, P.sky, P.yellow, P.red],
    mini: ['▪', '▪'],
    // A bicycle on the left, its roofed sidecar for two on the right.
    plan: ['TDBDBH', 'RARAR.', 'RARARG'],
  },
  rowboat: {
    fine: FINE_PLANS.rowboat,
    height: 0.6,
    length: 3.5,
    width: 1.3,
    speed: 0.7,
    paints: [P.white, P.cream, P.red, P.yellow, P.graphite],
    mini: ['◊', '◊'],
    // The rower amidships; no lights.
    plan: ['.BBBBB.', 'BBBDBBB', '.BBBBB.'],
  },
  motorboat: {
    fine: FINE_PLANS.motorboat,
    height: 1.5,
    length: 5,
    width: 2,
    speed: 1.6,
    paints: [P.white, P.white, P.red, P.graphite, P.orange],
    mini: ['◊', '◊'],
    // A canopy, a windscreen, and a light at the bow.
    plan: ['BBBRRGBB.', 'BBBRRGBBH', 'BBBRRGBB.'],
  },
  banca: {
    fine: FINE_PLANS.banca,
    height: 1.8,
    length: 7,
    width: 3.2,
    speed: 1.2,
    paints: [P.white, P.white, P.red, P.yellow, P.orange, P.cream],
    mini: ['◊', '◊'],
    // A slender painted hull under a canopy, with outriggers on booms either side.
    plan: ['..RRRRRRRR..', '...B....B...', 'BAABRRRRBAAH', '...B....B...', '..RRRRRRRR..'],
  },
  locomotive: {
    fine: FINE_PLANS.locomotive,
    height: 3.8,
    length: 14,
    width: 2.8,
    speed: 1,
    paints: TRAIN_PAINTS,
    mini: BAR,
    // A long hood behind the cab: roof vents down the middle, the cab's windows and lamps at
    // the front.
    plan: ['TDBBBBBBBBBBGGBH', 'DDRRDDRRDDRRRGBB', 'DDRRDDRRDDRRRGBB', 'TDBBBBBBBBBBGGBH'],
  },
  coach: {
    fine: FINE_PLANS.coach,
    height: 3.6,
    length: 18,
    width: 2.8,
    speed: 1,
    paints: TRAIN_PAINTS,
    mini: BAR,
    // Windows down both sides of a long roof, the couplings at the ends.
    plan: ['BBGGBGGBGGBGGBGGBB', 'DRRRRRRRRRRRRRRRRD', 'DRRRRRRRRRRRRRRRRD', 'BBGGBGGBGGBGGBGGBB'],
  },
  pagoda: {
    fine: FINE_PLANS.pagoda,
    height: 5,
    length: 14,
    width: 7,
    speed: 1,
    paints: [P.white, P.cream, P.yellow],
    mini: ['◊', '◊'],
    // A tiered, decorated canopy around the shrine, ringed with lights that glow at dusk.
    plan: [
      '..AAAAAAAAAA..',
      '.ARRRRRRRRRRA.',
      'ARRBBHHHHBBRRA',
      'ARRBHAAAAHBRRH',
      'ARRBBHHHHBBRRA',
      '.ARRRRRRRRRRA.',
      '..AAAAAAAAAA..',
    ],
  },
  voyador: {
    fine: FINE_PLANS.voyador,
    height: 0.7,
    length: 12,
    width: 1.6,
    speed: 1,
    // The paddlers' team colors.
    paints: [P.yellow, P.red, P.white, P.orange, P.purple, P.pink],
    mini: ['◊', '◊'],
    // Paddlers down both sides of a long hull, a lamp at the bow.
    plan: ['.BBBBBBBBBBBBBB.', 'RRRRRRRRRRRRRRRH', '.BBBBBBBBBBBBBB.'],
  },
  baroto: {
    fine: FINE_PLANS.baroto,
    height: 0.6,
    length: 4.5,
    width: 0.9,
    speed: 1,
    // Wood tones.
    paints: [P.cream, P.orange, P.maroon],
    mini: ['◊', '◊'],
    // A dugout canoe, pointed at both ends, with one paddler.
    plan: ['RBBBDBBR'],
  },
  sailboat: {
    fine: FINE_PLANS.sailboat,
    height: 4,
    length: 5,
    width: 2,
    speed: 1,
    paints: [P.white, P.red, P.yellow, P.orange],
    mini: ['◊', '◊'],
    // A small hull under a sail in a second color.
    plan: ['.BBBBBB.', 'BBAAAABB', '.BBBBBB.'],
  },
  cart: {
    fine: FINE_PLANS.cart,
    height: 1.9,
    length: 1.8,
    width: 1,
    speed: 0,
    paints: [P.red, P.blue, P.yellow, P.orange, P.green, P.white, P.sky],
    mini: [STALL_GLYPH, STALL_GLYPH],
    // An awning striped in its paint and a second color, its handles and wheels, and a lantern
    // that glows from dusk.
    plan: ['DARARAD', 'DRARARH', 'DARARAD'],
  },
  carabao: {
    fine: FINE_PLANS.carabao,
    height: 1.4,
    length: 2.6,
    width: 1.3,
    speed: 0,
    // Slate grey to near black.
    paints: [P.graphite, P.graphite, P.silver],
    mini: ['▪', '▪'],
    // A broad back, its head in front with horns sweeping out to both sides (trim); no lights.
    plan: ['......D.', '.BBBBB..', 'BBBBBBBB', '.BBBBB..', '......D.'],
  },
  // Append crafts: the simulation's earlier craft ordinals remain stable.
  ambulance: {
    fine: FINE_PLANS.ambulance,
    height: 2.3,
    length: 5.4,
    width: 2,
    speed: 1,
    paints: [P.chrome],
    mini: BAR,
    plan: ['TAARRRLGGBBH', 'BBARRRLGGBBB', 'BBARRRLGGBBB', 'TAARRRLGGBAH'],
  },
  police: {
    fine: FINE_PLANS.police,
    height: 1.5,
    length: 4.6,
    width: 1.8,
    speed: 1,
    paints: [P.blue],
    mini: BAR,
    plan: ['TAGRRRLGGBBH', 'BBARRRLGGBBB', 'BBARRRLGGBBB', 'TAGRRRLGGBAH'],
  },
  firetruck: {
    fine: FINE_PLANS.firetruck,
    height: 3.1,
    length: 9.5,
    width: 2.5,
    speed: 0.85,
    paints: [P.red],
    mini: BAR,
    // Its ladder, the light bar, which is all there is on its paint from afar, and a white cab.
    plan: ['TBJJJJLLLFGH', 'BBJJJJLLLFGB', 'BBJJJJLLLFGB', 'TBJJJJLLLFGH'],
  },
  'box-cart': {
    fine: FINE_PLANS['box-cart'],
    height: 1.3,
    length: 1.2,
    width: 0.9,
    speed: 0,
    paints: [P.red, P.yellow, P.sky],
    mini: [PEDDLER_GLYPHS[0], PEDDLER_GLYPHS[0]],
    plan: ['DARRAD', 'BRHRRB', 'DARRAD'],
  },
  'fry-cart': {
    fine: FINE_PLANS['fry-cart'],
    height: 1.4,
    length: 1.3,
    width: 0.9,
    speed: 0,
    paints: [P.silver, P.green, P.orange],
    mini: [PEDDLER_GLYPHS[1], PEDDLER_GLYPHS[1]],
    plan: ['DBBBBD', 'BGGGAB', 'DBBBBD'],
  },
  'flatbed-cart': {
    fine: FINE_PLANS['flatbed-cart'],
    height: 1,
    length: 1.5,
    width: 1,
    speed: 0,
    paints: [P.cream, P.maroon],
    mini: [PEDDLER_GLYPHS[2], PEDDLER_GLYPHS[2]],
    plan: ['DBBBBD', 'BDRARB', 'DBBBBD'],
  },
  garbagetruck: {
    fine: FINE_PLANS.garbagetruck,
    height: 2.9,
    length: 7.5,
    width: 2.4,
    speed: 0.7,
    paints: [P.green, P.white, P.orange],
    mini: BAR,
    // The hopper at the back, a closed ribbed body, the cab.
    plan: ['TDRRBBRRBBRRDBGH', 'DDRRBBRRBBRRDBGB', 'TDRRBBRRBBRRDBGH'],
  },
  linetruck: {
    fine: FINE_PLANS.linetruck,
    height: 3,
    length: 7,
    width: 2.3,
    speed: 0.8,
    paints: [P.white],
    mini: BAR,
    // Lockers down its sides, the boom folded along its back, the cab.
    plan: ['TAAAAAAABGBH', 'XCCCCCCCRRGB', 'TAAAAAAABGBH'],
  },
  towtruck: {
    fine: FINE_PLANS.towtruck,
    // As big as the garbage truck, so whatever lets that one past lets this one past.
    height: 2.4,
    length: 7.5,
    width: 2.4,
    speed: 0.8,
    paints: [P.white],
    mini: BAR,
    // A long flat bed with its winch, the light bar over the cab.
    plan: ['TEEEEEEEEEEBLLGH', 'DEEEEEEEEENBLLRB', 'TEEEEEEEEEEBLLGH'],
  },
  roller: {
    fine: FINE_PLANS.roller,
    height: 1.8,
    length: 2.5,
    width: 1.2,
    speed: 0,
    paints: [P.yellow, P.orange],
    mini: ['▪', '▪'],
    // A wide steel drum at each end, the driver between them; no lights.
    plan: ['DDBBBDD', 'DDBRBDD', 'DDBBBDD'],
  },
  tractor: {
    fine: FINE_PLANS.tractor,
    height: 2.6,
    length: 6.6,
    width: 3,
    speed: 0,
    paints: [P.blue, P.red, P.green],
    mini: ['▪', '▪'],
    // What it pulls, two wide wheels, the driver's roof between them, and a narrow hood.
    plan: ['DD.DDD....', 'DDDRRRBBBH', 'DDDRRRBBBH', 'DD.DDD....'],
  },
  harvester: {
    fine: FINE_PLANS.harvester,
    height: 2.8,
    length: 5.2,
    width: 2.4,
    speed: 0,
    paints: [P.orange, P.red],
    mini: ['▪', '▪'],
    // Its engine, the tank that fills with grain, the driver's roof, and the reel across its front.
    plan: ['DDDDDD.N', 'BKKBBBIN', 'BKKBRRIN', 'DDDDDD.N'],
  },
  bulldozer: {
    fine: FINE_PLANS.bulldozer,
    height: 3,
    length: 6.2,
    width: 3.4,
    speed: 0,
    paints: [P.yellow],
    mini: ['▪', '▪'],
    // Tracks on both sides, the cab, the engine, and the blade ahead of them.
    plan: ['DDDDDDDD.D', 'BRRRGBBBDD', 'BRRRGBBBDD', 'DDDDDDDD.D'],
  },
  excavator: {
    fine: FINE_PLANS.excavator,
    height: 3,
    length: 4.6,
    width: 2.8,
    speed: 0,
    paints: [P.yellow],
    mini: ['▪', '▪'],
    // Tracks on both sides, the engine at its back, the cab beside its arm (drawings/digger.ts).
    plan: ['DDDDDDDD', 'BBBRRRG.', 'BBBBBBB.', 'DDDDDDDD'],
  },
  dumptruck: {
    fine: FINE_PLANS.dumptruck,
    // As big as the garbage truck, so whatever lets that one past lets this one past.
    height: 2.9,
    length: 7.5,
    width: 2.4,
    speed: 0.7,
    paints: [P.yellow],
    mini: BAR,
    // An open bed with a rim all round it, and the cab.
    plan: ['TBBBBBBBBBBBBBGH', 'BEEEEEEEEEEBRRGB', 'TBBBBBBBBBBBBBGH'],
  },
  container: {
    fine: FINE_PLANS.container,
    height: 3.8,
    // With one of 20 feet on it, the shorter of the two kinds.
    length: 9,
    width: 2.5,
    speed: 0.7,
    paints: [P.blue, P.red, P.maroon, P.green, P.orange, P.teal],
    mini: BAR,
    // The container's ribs, a gap, and a white cab.
    plan: ['TBBBBBBBBBBB.FGH', 'BRRRRRRRRRRBDFGF', 'TBBBBBBBBBBB.FGH'],
  },
  forklift: {
    fine: FINE_PLANS.forklift,
    height: 2.2,
    // Its forks are a third of that.
    length: 3,
    width: 1.3,
    speed: 0,
    paints: [P.yellow, P.orange],
    mini: ['▪', '▪'],
    // The counterweight, a roof over the driver, the mast, and the two forks.
    plan: ['BBBBDII', 'BRRRD..', 'BBBBDII'],
  },
  grader: {
    fine: FINE_PLANS.grader,
    height: 3.4,
    length: 8.9,
    width: 2.5,
    speed: 0.6,
    paints: [P.yellow],
    mini: BAR,
    // Four wheels under the engine and the cab, a long slim frame, the blade slanting under it, and
    // the two front wheels. No lamps at its corners, as it has no corners in front.
    plan: [
      'WWWWWWWW..D...WWW.',
      'BBBBBRRGBDDBBBBBBB',
      'BBBBBRRGBBBBBBBBBB',
      'BBBBBRRGDDBBBBBBBB',
      'WWWWWWWWD.....WWW.',
    ],
  },
  mixertruck: {
    fine: FINE_PLANS.mixertruck,
    height: 3.6,
    length: 8,
    width: 2.5,
    speed: 0,
    paints: [P.white],
    mini: BAR,
    // The chute, the drum with its stripes, wider in the middle, and the cab.
    plan: ['T..AARRAAB.BGGBH', 'DDDRAARRAABBRGBB', 'T..AARRAAB.BGGBH'],
  },
  golfcart: {
    fine: FINE_PLANS.golfcart,
    height: 1.8,
    length: 2.4,
    width: 1.2,
    speed: 0,
    paints: [P.white, P.cream, P.green],
    mini: ['▪', '▪'],
    // The bags at the back, a roof over the seat, the windshield and a short hood.
    plan: ['DRRRRVB', 'XRRRRVB', 'DRRRRVB'],
  },
  rescueboat: {
    // Drawn with whoever is aboard, at any size (drawings/rescue-boat.ts).
    height: 0.6,
    length: 5,
    width: 1.7,
    speed: 0,
    paints: [P.orange],
    mini: ['◊', '◊'],
    // Three benches in an open hull, pointed at the bow.
    plan: ['.BBBBBB..', 'BADRDADBH', '.BBBBBB..'],
    fine: FINE_PLANS.rescueboat,
  },
  'hand-tractor': {
    fine: FINE_PLANS['hand-tractor'],
    height: 1,
    length: 2.6,
    width: 1,
    speed: 0,
    paints: [P.red, P.orange, P.blue],
    mini: ['▪', '▪'],
    // Handles trailing to the farmer, the engine on two wide wheels in front; no lights.
    plan: ['D....DD.', '.DDBBBBB', 'D....DD.'],
  },
};

/** Lines over the water (ropes, poles), by direction on screen: across, up and down, rising, falling. */
export const LINE_GLYPHS = { across: '─', upDown: '│', rising: '╱', falling: '╲' } as const;
export type LineGlyph = (typeof LINE_GLYPHS)[keyof typeof LINE_GLYPHS];
/** The glyph for a line's step of `dc` columns and `dr` rows (rows count down the screen). */
export const stepGlyph = (dc: number, dr: number): LineGlyph =>
  dr === 0
    ? LINE_GLYPHS.across
    : dc === 0
      ? LINE_GLYPHS.upDown
      : dc * dr < 0
        ? LINE_GLYPHS.rising
        : LINE_GLYPHS.falling;
/** The pennant at the top of a pole. */
export const PENNANT_GLYPH = '¶';

/** Every glyph vehicles, boats, and their lines draw with, for the map atlas (theme.ts `mapGlyphs`). */
export function vehicleGlyphs(): string[] {
  const out = new Set<string>([
    ...Object.values(PART_GLYPHS),
    ...Object.values(LINE_GLYPHS),
    PENNANT_GLYPH,
  ]);
  for (const spec of Object.values(VEHICLES)) for (const g of spec.mini) out.add(g);
  return [...out];
}

/** The part at (`u` along from the back, `v` across from the left), both 0–1, or null. */
export function planPart({ plan }: VehicleSpec, u: number, v: number): VehiclePart | null {
  const row = plan[Math.min(plan.length - 1, Math.max(0, Math.floor(v * plan.length)))]!;
  const letter = row[Math.min(row.length - 1, Math.max(0, Math.floor(u * row.length)))]!;
  return planLetters[letter] ?? null;
}

/** Once a vehicle is this many cells long on screen, it is drawn from its plan. */
export const STAMP_MIN_CELLS = 2;

/** What a traffic mix is set for: road classes, rivers, and parked vehicles. */
export type MixKey = TrafficRoad | 'river' | 'canal' | 'parked';
const MIX_KEYS: readonly MixKey[] = [...TRAFFIC_ROADS, 'river', 'canal', 'parked'];

/** A city without a traffic mix gets this one, which fits most places. */
export const DEFAULT_TRAFFIC: Readonly<Record<MixKey, Partial<Record<CraftType, number>>>> = {
  road_major: { car: 50, motorcycle: 25, truck: 15, bus: 10 },
  road_mid: { car: 50, motorcycle: 30, truck: 10, bus: 5, bicycle: 5 },
  road_minor: { car: 45, motorcycle: 40, bicycle: 15 },
  river: { motorboat: 60, rowboat: 40 },
  canal: { rowboat: 60, banca: 40 },
  parked: { car: 85, motorcycle: 15 },
};

/** The mix a line's vehicles or boats come from. */
export const trafficRoadFor: Readonly<Partial<Record<LifeLine, MixKey>>> = {
  [LifeLine.roadMajor]: 'road_major',
  [LifeLine.roadMid]: 'road_mid',
  [LifeLine.roadMinor]: 'road_minor',
  [LifeLine.river]: 'river',
  [LifeLine.canal]: 'canal',
};

/** Per mix key, the types with a weight above 0 and their share of 0–1 (cumulative). */
export type ResolvedTraffic = Readonly<Record<MixKey, readonly [CraftType, number][]>>;

/** A city's mix over the default: each key it sets replaces the default's. */
export function resolveTraffic(mix: TrafficMix = {}): ResolvedTraffic {
  const out = {} as Record<MixKey, [CraftType, number][]>;
  for (const key of MIX_KEYS) {
    const weights = Object.entries(mix[key] ?? DEFAULT_TRAFFIC[key]).filter(
      (entry): entry is [CraftType, number] => (entry[1] ?? 0) > 0,
    );
    const total = weights.reduce((sum, [, w]) => sum + w, 0);
    let running = 0;
    out[key] = weights.map(([type, w]) => [type, (running += w / total)]);
  }
  return out;
}

/** A type from a mix's cumulative shares, for `r` in [0, 1). */
export function pickVehicle(shares: readonly [CraftType, number][], r: number): CraftType {
  for (const [type, upTo] of shares) if (r < upTo) return type;
  return shares[shares.length - 1]?.[0] ?? 'car';
}
