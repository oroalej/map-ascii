/**
 * Whoever moves or is parked, as ASCII drawings (drawings.ts): vehicles, boats and trains, people,
 * animals and stalls. Each is one quad of whole characters with its drawing (stamps.ts) taken from a
 * small texture, which holds every one drawn so far at this zoom. What is parked goes into the picks,
 * on the ground's own characters; whoever moves glides between them (glide.ts).
 */
import type { PeddlerServing } from '@atlas/shared';
import type { CarriedLook } from '../carry';
import {
  ENFORCER,
  FITS,
  isFar,
  JIB,
  MUDDY,
  ramp,
  SERVED,
  SERVED_COLORS,
  SIZES,
  TINY,
  WORKS,
} from '../characters';
import { lifeFocusOf, type LifeFocus } from '../focus';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { showerUniforms } from '../life/cloudburst';
import { BIRD_SHADOW, CellBit } from '../life/config';
import { BIRD_SPECIES, BIRD_SPECIES_ORDER, BirdPose, type BirdSpecies } from '../life/birds';
import { hasTurnSignals } from '../life/turn-signals';
import { PUFF_KINDS, PUFF_STRIDE, sample } from '../life/exhaust';
import { headwear, whoIs } from '../life/headwear';
import { flashLit, GLARE } from '../life/lamps';
import { FIGURE_HEIGHT_M, FIGURE_SIZE_M, PAINT_NONE, type PersonLook } from '../life/people';
import { isAloft, parasolsOn } from '../life/pointed';
import { ProcessionGlyph } from '../life/procession-glyphs';
import type { FallenBranch } from '../life/branches';
import type { Towed, Towing, Wreck } from '../life/crash-look';
import { FLOOD, floodUniforms } from '../life/flood';
import { WAND } from '../life/lights';
import { BOOM } from '../life/line-repair';
import type { RescueLook } from '../life/rescue-boat';
import type { VisibleAgent } from '../life/simulate';
import type { WorksThing } from '../life/street-works';
import { TARP_SIDES, type TarpLook } from '../life/tarps';
import { lookOf } from '../life/vehicle-plans';
import {
  isPeddlerCart,
  Paint,
  PAINT_COUNT,
  peddlerCartOffset,
  VEHICLES,
  type CraftType,
} from '../life/vehicles';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { LETTERS } from '../shaders/ascii';
import { agentFragment, agentVertex, Flag } from '../shaders/drawings/agents';
import { seenAt } from '../tilt';
import { coatOf, type Fowl } from '../touch/brood';
import { blackoutUniforms } from './blackout';
import { arcMarks, armMarks, BASKETS, BOOM_COLORS, CONES } from './boom';
import { branchColors, branchStamp, witheredIn } from './branch';
import { cloudUniforms } from './clouds';
import { buildingColors } from './construction';
import { RIPPLES, ringsOn, shapeOf, splashAt } from './potholes';
import { asides, BESIDE, stepOut, type Beside } from './beside';
import { DRIPS, dripsOf } from './soaked-drips';
import { coverUniforms } from './cover';
import {
  CROWN,
  footOf,
  GLINT,
  glints,
  POLE,
  reachOf,
  REFLECTOR,
  shade,
  shadowOf,
  treesNear,
  type Stander,
} from './flashlight';
import { drawingUniforms, Marked, type Drawing, type DrawingFrame, type Printing } from './frame';
import {
  gliderOf,
  GLIDES,
  hide,
  linkGlide,
  pack,
  readyTray,
  TRAY,
  type Mover,
  type Tray,
} from './glide';
import { hazardGlints } from './hazards';
import { beamUniforms } from './headlights';
import { KITE_FORMS, kiteTail, stringMarks } from './kites';
import {
  aboardMarks,
  hullOf,
  hullStamp,
  isSmall,
  isThere,
  RESCUE_COLORS,
  smallMarks,
} from './rescue-boat';
import { casters, DIMS, feetUniforms, sunShade } from './shade';
import { layTrails } from './spray';
import {
  artStamp,
  craftStamp,
  eyed,
  facingsOf,
  FACINGS,
  FLOCKING,
  isBlinker,
  lamped,
  toLetters,
  layered,
  Role,
  sizesOf,
  type Art,
  type Drawn,
  type Figure,
  type FigureName,
  type Lamps,
  type Stamp,
  type Worn,
} from './stamps';
import { marksDrawn } from './streets';
import {
  directingFigure,
  isDirecting,
  isEnforcer,
  LIT_WAND,
  SIGNS,
  type Directing,
} from './enforcers';
import { tarpDraw } from './tarps';
import {
  between,
  BUCKET,
  CREW,
  FIRE_CREW,
  isTool,
  TOSS,
  WORK,
  WORKS_TALL,
  worksStamp,
} from './works';
import { deepIn, wades, WADING, Wash, type Ripple } from './wading';
import {
  BED,
  bedAt,
  burstMarks,
  cableMarks,
  crushed,
  type Colored,
  flashing,
  HELD,
  highAt,
  OFFICER,
  SHARDS,
  steamMarks,
  TOW_COLORS,
  TOW_FRAME,
  VAPOR,
  winchAt,
} from './wreck';

/** Whether an agent is a kite or its string. */
export const isKite = ({ kite, line }: VisibleAgent) => !!(kite || line?.layer?.string);
/** Whether it is parked like the others, which make room for each other: not where it was hit, nor a tow truck at work. */
export const isPut = ({ parked, tow, wreck }: VisibleAgent) => !!parked && !tow && !wreck;
/**
 * Numbers an instance: its place (2), its stamp (4), its three paints and its flags, and its place on
 * the tray (2) and what of it is hidden (glide.ts).
 */
const PARTS = [2, 4, 4, 3] as const;
const STRIDE = 13;
/** The stamps' texture. */
const WIDTH = 1024,
  HEIGHT = 1024;
/**
 * The characters of vehicles drawn anew in a frame, at most. While the map zooms the rest keep the
 * size they had, or wait a frame, so no frame has to draw a whole street of them.
 */
const FRESH = 4000;
/** How much of a parked one its neighbors may have, 0-1. */
const PACKED = 0.25;
/** What it may step aside to keep clear of them, in characters. */
const ASIDE = [
  [0, 0],
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
] as const;
/**
 * Up to which of the `SIZES` blinkers show beside a vehicle, and its smoke behind it; and up to
 * which it has them at its rear too, and tail lamps where its drawing has none.
 */
const LAMPED = 3,
  TAILED = 2;
/** From how much fog on all have their lamps on, and with how much each burns as at night. */
const HAZY = [0.05, 0.15] as const;
/** How many ways the road before blinking headlights is drawn. */
const GLARES = 32,
  GLARING = [0xffffff, 0xffeecc] as const;
const burning = (lamps?: Lamps) =>
  lamps
    ? `/${+!!lamps.left}${+!!lamps.right}${lamps.ends ?? 2}${lamps.brake ? 'b' : lamps.reverse ? 'r' : (lamps.tails ?? 0)}${lamps.flash ? 'f' : ''}`
    : '';
/** Smoke, from fresh to thin: it swells as it goes, a thick puff up close to as much as a car is wide. */
const SMOKE: readonly Art[] = [
  [['o', 'p']],
  [['oO', 'lp']],
  [
    [' oO ', ' lp '],
    ["'Oo.", 'dppd'],
  ],
  [
    [' .-. ', ' llp '],
    ['(  o)', 'l  pd'],
    [" '-' ", ' pdd '],
  ],
  [
    [' . : ', ' l p '],
    [':   .', 'p   d'],
    ["  '  ", '  d  '],
  ],
];
/** The same from further away, and a thin puff: never an `o`, which there is somebody walking. */
const CLOUD: readonly Art[] = [
  [['~', 'p']],
  [['(~)', 'plp']],
  [['(~)', 'plp']],
  [["~ '", 'p p']],
  [['.', 'd']],
];
const WISP: readonly Art[] = [[['.', 'p']], [['~', 'p']], ...CLOUD.slice(2)];
/** That of a train which is itself only a few characters wide. */
const HAZE: readonly Art[] = [[['~', 'p']], [['~', 'p']], [["'", 'p']], [['.', 'd']]];
/**
 * Water off a wheel, as it leaves it and as it falls, s and m/s; and how many a second. That is all there
 * is of it where a screen goes without the tails (spray.ts).
 */
const SPRAY = { drops: [':', "'", '.'], color: 0xa9c0d4, rate: 1.8, share: 0.75, reach: 0.3 };
/** On a speed hump: how far a body leans over its wheels, and how far it is off its shadow, m. */
const BUMP = { leans: 0.22, lifts: 0.35 };
/**
 * A locomotive's smoke: how many puffs, for how long, s, where along its hood they leave, m, how
 * fast a wind of strength 1 carries them, m/s, how far apart they end up, m, and how often it is
 * noted where it is, s.
 */
const PLUME = { puffs: 16, life: 5, stack: 0.7, drift: 1.6, spread: 5, every: 0.15 };
/** What each of `PUFF_KINDS` looks like when fresh, and just before it is gone. */
const SMOKES = [
  [0x9a938c, 0x55524e],
  [0x9db4e0, 0x4f5d7c],
  [0xb4b8bc, 0x5c6066],
  [0xd9ccb2, 0x756b5a],
] as const;
/** The color `at` 0-1 of the way between two. */
const mixed = (from: number, to: number, at: number) => {
  const part = (by: number) =>
    Math.round(((from >> by) & 255) * (1 - at) + ((to >> by) & 255) * at) << by;
  return part(16) + part(8) + part(0);
};

/** What is drawn by hand: two wheels, animals and stalls. */
const BY_HAND: Partial<Record<CraftType, FigureName>> = {
  tricycle: 'tricycle',
  motorcycle: 'motorcycle',
  bicycle: 'bicycle',
  cart: 'cart',
  carabao: 'carabao',
  'hand-tractor': 'hand-tractor',
};
/**
 * Which of its facings a drawing takes for each step of a turn it heads, clockwise from facing
 * right, and how turned (`artStamp`), by how many facings it has (`facingsOf`).
 */
const TURNS: Readonly<Record<number, readonly string[]>> = {
  3: '00 23 12 22 02 21 10 20'.split(' '),
  5: '00 33 23 43 12 42 22 32 02 31 21 41 10 40 20 30'.split(' '),
  8: '00 72 62 52 12 42 22 32 02 70 60 50 10 40 20 30'.split(' '),
};
/** How far from the middle of a stall its vendor stands, in columns or rows, for each of `SIZES`. */
const STALL_ROOM = [
  [7, 5],
  [6, 4],
  [5, 3],
  [3, 2],
  [2, 1],
] as const;
/** And how far ahead of its vendor the middle of a cart is, or it would cover them. */
const CART_ROOM = [
  [5.5, 3],
  [3.5, 2],
  [2, 1],
  [1, 1],
  [1, 1],
] as const;
/** Under the noon sun it is a warm yellow (theme.ts `noon`). */
const MANGO = 0xff9c2e;
/**
 * A cart's parasol: how far ahead of the vendor its middle is, as `CART_ROOM` has it, so that it covers
 * neither them nor all of the cart; and the pairs of colors it comes in.
 */
const PARASOL = {
  room: [[8.5, 5.5], [5.5, 4.5], [4, 2.5], [1, 1]], // prettier-ignore
  colors: [[0xff2a36, MANGO], [0x1f8cff, MANGO], [0xff3f9a, 0x3fd08c]], // prettier-ignore
} as const;
/**
 * The light round a vendor's lamp, and what an enforcer's wand throws on the street: how far it falls,
 * m, and how many characters across and down at least.
 */
const LAMPLIGHT = { reach: 4.2, least: [17, 9], colors: [0xffd98a, 0xd08434] } as const;
const WANDLIGHT = { reach: 2.6, least: [9, 5], colors: [0xc87416, 0x8a4a0c] } as const;
/**
 * What steams from a vendor's goods: how many wisps at a time, and while they serve; for how long, s;
 * how many characters they get in still air, and how many more in a wind of strength 1 or above.
 */
const STEAM = {
  wisps: [3, 5],
  life: 2.6,
  drift: [3, 6],
  marks: ["'", '~', '~', ',', '.'],
  colors: [0xe9eef2, 0x4c5258],
  /** Where the goods are, in characters to the vendor's right, and ahead once they are set down. */
  from: [[4, 3], [3, 2], [2, 2]], // prettier-ignore
} as const;
/** What a procession carries (life/procession-glyphs.ts). */
const PROPS: Readonly<Record<string, FigureName>> = {
  [ProcessionGlyph.andas]: 'andas',
  [ProcessionGlyph.flag]: 'flag',
  [ProcessionGlyph.drum]: 'drum',
  [ProcessionGlyph.bugle]: 'bugle',
};
/** How many of their drawings a second those go through that move by themselves. */
const RATES: Partial<Record<FigureName, number>> = {
  andas: 2,
  flag: 3,
  drum: 3.5,
  bugle: 0.6,
  ball: 4,
  parasol: 0.5,
  cart: 1.2,
};
/** The third color of a stall by what it sells: greens, fish, bread, or skewers off the grill. */
const STOCKS = [0x7fbf4d, 0xb9cbd6, 0xc98a4b, 0xd0553a];
/** The flowers of a shrine. */
const FLOWERS = 0xf08fb0;
/** What a dog or a cat may have patches of; one in four is all one color. */
const COATS = [0x6b5140, 0xece4d4, 0xb98a5a];
/** The drawing of a dog for each `flap`: a foot ahead, the other one, and in between. */
const GAIT = [0, 2, 1, 1];
/** How many of their drawings a second a cat that grooms goes through, and one that purrs. */
const PET_RATES: Partial<Record<NonNullable<VisibleAgent['rest']>, number>> = {
  groom: 1.6,
  purr: 3,
};
/** The color their eyes shine in. */
const EYES = { cat: 0xd2ff6e, dog: 0xffdf8c };
/** Wings down, half way, up and half way again. */
const WINGS = [0, 1, 2, 1];
/**
 * Bodies and heads of a flock that is fed (wildlife/flock.ts): blues and grays with a green or violet
 * sheen on their necks, and a white or a brown one among them.
 */
const PLUMES = [
  [0x6a8fe0, 0x48dca0],
  [0x5877cc, 0xbd96ff],
  [0x8aa6e4, 0x48dca0],
  [0x6086d4, 0x5fd8d0],
  [0x7c98d8, 0xbd96ff],
  [0x6a8fe0, 0x5fd8d0],
  [0xf4f4ec, 0xffe9d0],
  [0xc07848, 0xf0c49c],
] as const;
/** Those that have a way of their own of standing around. */
const SITS: Partial<Record<BirdSpecies, FigureName>> = {
  pigeon: 'pigeon-sits',
  egret: 'egret-sits',
  duck: 'duck-sits',
};
/**
 * A carabao that lies in the water or the mud (figures/animals.ts `carabao-bath`): its wet coat, browner
 * than that of one that walks, so it is not the light on the water, and its horns. And the steps in which
 * it looks to its left and to its right: in a mirror each is the other.
 */
const BATH = {
  coat: 0x6e665f,
  horns: 0xcfc4a8,
} as const;
const LOOKS = [3, 4];
const RIDER = { species: 'egret', pose: BirdPose.perched } as const;
/** A rooster's golden hackles, and every chicken's comb. */
const FOWL = { hackles: 0xf0b040, comb: 0xff4436 } as const;
/** Steps a second of an egret that walks, and drawings of a bat, or a bird that beats its wings hard. */
const STALK = 2.4,
  FLUTTER = 10;
/** A slow walker takes this long to be seen to move, s. */
const HALT = 0.6;
/** Second colors that mean something; any other goes with the first. */
const ACCENTS: Partial<Record<CraftType, number>> = {
  ambulance: Paint.red,
  police: Paint.white,
  firetruck: Paint.yellow,
  garbagetruck: Paint.orange,
  roller: Paint.graphite,
  linetruck: Paint.orange,
  towtruck: Paint.orange,
  // Its hooves, nose and tail.
  carabao: Paint.graphite,
};

/**
 * What trucks carry, by their looks (life/vehicle-plans.ts): wood, a tarp, nothing, sacks, fruit. One
 * that brings something (`agent.loading`) has sacks.
 */
const LOADS = [0xb98a58, 0, 0xb98a58, 0xd9c9a3, 0xb9c84a, 0xc9b163];
const TARPS = [Paint.blue, Paint.green, Paint.orange];

/** Where a drawing is on the sheet, what it is made of, and for characters of which size. */
type Slot = Stamp & { x: number; y: number; scale: number };
type Sheet = {
  texture: WebGLTexture;
  buffer: WebGLBuffer;
  vao: WebGLVertexArrayObject;
  bytes: number;
  /** Those that glide in this frame, from which instance on and how many, once they are laid out. */
  tray?: Tray;
  gliding: { from: number; count: number };
  /** Which of those are printed under the map's names and which over them, and what is parked. */
  prints: Record<'under' | 'over' | 'parked', Span[]>;
  /** Every drawing made so far, and where the next one goes. */
  slots: Map<string, Slot>;
  next: { x: number; y: number; tallest: number };
};
/**
 * The shadow under whom the visitor carries: how many columns, on foot and on wheels, for each of
 * `SIZES`, and how many more for each one of a family. It has two rows in the closest.
 */
const SHADOW = { foot: [5, 4, 3, 1, 1], wheels: [9, 6, 4, 2, 1], more: [6, 4, 4, 2, 2] } as const;
const SHADE = 0x3a4048;
/** How many times a second whoever hangs there or is dizzy turns or swings, and which way in turn. */
const SWING = 3,
  WOBBLE = [0, 1, 0, -1] as const;
/** Stars round the head of whoever is dizzy: how far, in columns and rows, for each of `SIZES`. */
const STARS = {
  marks: ['*', '+', "'"],
  color: 0xffe08a,
  turns: 0.8,
  round: [[4, 1.6], [3, 1.3], [3, 1], [2, 1], [2, 1]], // prettier-ignore
} as const;
/** A kite's string, bright enough to be followed from hand to kite; and how much of it is left out where its holder is, characters. */
const STRING = { color: 0xe4e9ee, hand: [2, 2, 1, 1, 1] } as const;
/**
 * How many columns or rows a kite is from the middle of the child who has it, for each of `SIZES`: in
 * the hand, right beside them, and from where on a whole one leaves all of them to be seen.
 */
const KITE_ROOM = [
  { hand: [3.5, 2], whole: [7, 5] },
  { hand: [3.5, 2], whole: [6, 4] },
  { hand: [2.5, 2], whole: [4, 4] },
  { hand: [1.5, 1], whole: [2.5, 2.5] },
  { hand: [1.5, 1], whole: [2.5, 2] },
] as const;
/** How many times a second one that has torn off is seen from another side. */
const TUMBLES = 6;
/** So many characters of a row in a shadow in the visitor's flashlight. Black, they keep out of the light (shaders/ascii.ts). */
const unlit = (cols: number): Stamp => ({
  cols,
  rows: 1,
  cells: Uint8Array.from({ length: cols * 2 }, (_, i) => (i & 1 ? Role.paint : 46)),
});
/** The brackets round whom the camera follows. */
const FOLLOWED = 0xffd35c;
/** Goes with the program, and so with the context. */
const sheets = new WeakMap<ProgramInfo, Sheet>();
const sheetOf = (gl: GL, info: ProgramInfo): Sheet => {
  let sheet = sheets.get(info);
  if (sheet) return sheet;
  const [buffer, vao] = [gl.createBuffer(), gl.createVertexArray()];
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  PARTS.forEach((_, i) => {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribDivisor(i, 1);
  });
  const texture = createTexture(gl, gl.RG8, gl.RG, WIDTH, HEIGHT);
  sheet = {
    texture,
    buffer,
    vao,
    bytes: 0,
    gliding: { from: 0, count: 0 },
    prints: { under: [], over: [], parked: [] },
    slots: new Map(),
    next: { x: 0, y: 0, tallest: 0 },
  };
  sheets.set(info, sheet);
  return sheet;
};
/** Puts a drawing on the sheet, after the last one. */
function place(gl: GL, { texture, next }: Sheet, stamp: Stamp, scale: number): Slot {
  const { cols, rows, cells } = stamp;
  if (next.x + cols > WIDTH) {
    next.y += next.tallest;
    next.x = next.tallest = 0;
  }
  toLetters(cells);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage2D(gl.TEXTURE_2D, 0, next.x, next.y, cols, rows, gl.RG, gl.UNSIGNED_BYTE, cells);
  const { x, y } = next;
  next.x += cols;
  next.tallest = Math.max(next.tallest, rows);
  return { cols, rows, cells, x, y, scale };
}

/** A paint as one number: fuller than it is, and bright enough to stand out of the ground. */
const vivid = (paints: ArrayLike<number>, at: number) => {
  const color = [paints[at]!, paints[at + 1]!, paints[at + 2]!];
  const [most, least] = [Math.max(...color, 0.01), Math.min(...color)];
  // Grays only as far as they stay apart from white.
  const gain =
    1 + (Math.min(1.8, Math.max(1, 1 / most)) - 1) * Math.min(1, 0.4 + 1.2 * (1 - least / most));
  return color.reduce((all, c) => {
    const full = (most - (most - c) * 1.2) * gain;
    return all * 256 + Math.round(Math.min(1, Math.max(0, 0.05 + 0.95 * full)) * 255);
  }, 0);
};
const CREAM = 0xe9dcb8;
const HAIR = 0x9a7a62;

/** Whose an agent's own ways are: what it is known by, or else what it was made from. */
const idOf = ({ inspectionId, drawSeed }: VisibleAgent) => inspectionId ?? drawSeed;
/**
 * How long each agent has stood where it is, s, so whoever waits can shift their weight and look
 * around, and what is parked or perched can stir. Without an id nobody idles.
 */
type Rest = { lng: number; lat: number; flap: number; since: number; frame: number };
const rests = new Map<number, Rest>();
let frames = 0;
/**
 * Closer than this is standing still, degrees: about a hand. People also sway where they stand, and
 * a step gives away that they walk.
 */
const STILL = 1e-6,
  SWAY = 8e-6;
function restOf(agent: VisibleAgent, time: number): number {
  const id = idOf(agent);
  if (id === undefined) return 0;
  const { lng, lat, kind, flap } = agent;
  let rest = rests.get(id);
  if (!rest) rests.set(id, (rest = { lng, lat, flap, since: time, frame: frames }));
  rest.frame = frames;
  const off = Math.abs(lng - rest.lng) + Math.abs(lat - rest.lat);
  const person = kind === 'person';
  // A clock set back starts over.
  if (time < rest.since || off > (person ? SWAY : STILL) || (person && flap !== rest.flap)) {
    rest.lng = lng;
    rest.lat = lat;
    rest.flap = flap;
    rest.since = time;
  }
  return time - rest.since;
}
/** How each vehicle was drawn last: heading which of so many `ways`, and whether without its margin. */
type Course = {
  ways: number;
  way: number;
  frame: number;
  bare?: boolean;
  /** Since when it has kept that, and since when it has been off it by enough to change, s. */
  since: number;
  off?: number;
};
const courses = new Map<number, Course>();
/**
 * How far past the half that parts two drawings a vehicle keeps the one it has, of a step it turns.
 * Its way is never quite steady, and it would flicker between the two.
 */
const HOLD = 0.15;
/**
 * One that has kept its way for so long, s, and swings off it is passing somebody or changing lanes,
 * and soon back on it. Down here its drawing would grow or shrink by whole rows meanwhile, so it
 * keeps it: for so long, s, and so far past the half, by how many ways it is drawn. Larger ones, with
 * more ways than that, change by a character at a time.
 */
const SWERVE: { after: number; seconds: number; far: Partial<Record<number, number>> } = {
  after: 0.8,
  seconds: 1.8,
  far: { 8: 0.35, 16: 0.6 },
};
/** Whoever was gone for so many frames starts over. */
const GONE = 30;
function courseOf(agent: VisibleAgent): Course | undefined {
  const id = idOf(agent);
  // The cars of a train all go by one id.
  if (id === undefined || agent.kind === 'train') return undefined;
  let course = courses.get(id);
  if (!course) courses.set(id, (course = { ways: 0, way: 0, frame: frames, since: 0 }));
  if (course.frame < frames - GONE) course.ways = 0;
  course.frame = frames;
  return course;
}
/**
 * What each traffic enforcer in view does with their arms, and since when, s: a turn begins with its
 * first wave.
 */
const signing = new Map<number, { work: Directing; since: number; frame: number }>();
function signingFor(who: number, work: Directing, time: number): number {
  const known = signing.get(who);
  const goes = known?.work === work && known.frame >= frames - GONE && time >= known.since;
  const since = goes ? known.since : time;
  signing.set(who, { work, since, frame: frames });
  return time - since;
}
/** How far aside each vehicle is drawn for whoever is beside it (beside.ts), px. */
type Aside = { x: number; y: number; time: number; frame: number };
const moved = new Map<number, Aside>();
/** Where the stack of each locomotive has been lately, for its smoke to stay there: when, s, lng and lat. */
type Stack = [time: number, lng: number, lat: number];
const trails = new Map<number, { stacks: Stack[]; frame: number }>();
/** Forgets who has left the view, now and then. */
function forget() {
  if (++frames % 256) return;
  for (const known of [rests, courses, moved, signing, trails])
    for (const [id, { frame }] of known) if (frame < frames - 256) known.delete(id);
}
/** What all who go through the flood have stirred up in it. */
const wash = new Wash();
/** Something of an agent's own that never changes, 0-1: `tag` says what it is for. */
const ownOf = (id: number | undefined, tag: number) => (id === undefined ? 0 : sample(id, tag, 11));

/** Hair: nearly black, reddish and brown, only as light as the night needs. */
const HAIRS = [0x5c4640, 0x5c4640, 0x6e5140, 0x7a4636, 0x8a6240];
const GRAY = 0xb8bcc4;
const STRAW = 0xf0c040;
/** Caps and headscarves. */
const CAPS = [Paint.red, Paint.blue, Paint.green, Paint.orange, Paint.pink];
/** Trousers and skirts: denim, khaki, gray, brown, wine, green. */
const LEGS = [0x86a8dc, 0x86a8dc, 0xd6bf94, 0xaab0ba, 0xb08a68, 0xd08a94, 0x9dbb8e];
/** What people wear or hold: a bit each, laid over them in this order. */
const WORN = {
  hat: 1,
  backpack: 2,
  bag: 4,
  cane: 8,
  phone: 16,
  candle: 32,
  'pole-buckets': 64,
  basket: 128,
  'head-tray': 256,
  'chest-tray': 512,
  cup: 1024,
  cone: 2048,
  stick: 4096,
  /** A vendor's, set down. */
  buckets: 8192,
  egg: 16384,
  sack: 32768,
  /** Round a firefighter's coat. */
  bands: 65536,
} as const satisfies Record<Worn, number>;
/** What can still be told from further away. */
const TELLING = ~(WORN.candle - 1);
/** What someone has in their hands, or has just set down before them: a vendor on foot, a lamp. */
const handOf = ({ holds, torch, peddler, bag }: VisibleAgent): Worn | undefined =>
  peddler?.stand?.ready && peddler.prop === 'pole-buckets'
    ? 'buckets'
    : peddler?.lamp && !isPeddlerCart(peddler.prop)
      ? 'candle'
      : bag
        ? 'sack'
        : (holds ?? (torch ? 'phone' : undefined));
/**
 * `drawing` with what is `worn` over it, and what they have that is their own, for one of the `SIZES`
 * and `FACINGS`.
 */
const dressed = (
  drawing: Art,
  worn: number,
  size: number,
  facing: number,
  step: number,
  own: readonly Figure[] = [],
) =>
  layered([
    drawing,
    ...[...(Object.keys(WORN) as Worn[]).filter((name) => worn & WORN[name]), ...own].flatMap(
      (name) => {
        const over = sizesOf(name)[size];
        if (!over) return [];
        const steps = over.length < FACINGS ? over.length : over.length / FACINGS;
        return [over[(over.length < FACINGS ? 0 : facing * steps) + (step % steps)]!];
      },
    ),
  ]);

/**
 * What whoever stays where they are does, as steps of `idle` (figures/people.ts): rests (0), looks
 * left (1) and right (2), scratches (3), claps (4), cheers (5), talks with their hands (6, 7), hails
 * (8), holds something (10). As often as it is listed.
 */
const IDLE = {
  alone: [0, 0, 0, 0, 0, 1, 1, 2, 2, 3],
  attentive: [0, 0, 1, 2, 6, 7],
  gesture: [6, 7, 6, 7, 10, 0],
  hail: [8],
  /** Of `seated`: rests (0), swings a foot (1), eats (2), fans (3). */
  seated: [0, 0, 0, 1, 1, 2, 3],
};
/** Which of them has a hand to their head. */
const HOLDS_ON = 3;
/** And in which they reach out with both arms, one and then the other, and how often a second. */
const HAULS = [4, 5] as const,
  HAUL_RATE = 3;
/**
 * A hat on the wind: how far ahead of whoever runs after it it gets, m and at least so many
 * characters, how many times it hops on its way, and how high, characters.
 */
const HAT = { farM: 3, far: 2.5, hops: 3, high: 1 } as const;
/** How far from its middle someone's drawing shades the ground, as a share of how large it is. */
const SHADES = 0.4;
/**
 * How tall what is drawn is, m, how long and wide unless that is as its drawing, how far up it is, how
 * many characters its drawing keeps clear all round, and whether it only dims the ground.
 */
type Casting = Partial<Record<'length' | 'width' | 'up' | 'rim', number>> & {
  height: number;
  dims?: boolean;
};
/** How tall whoever has no height of their own is, m, and how high up birds fly. */
const TALL = {
  dog: 0.6,
  cat: 0.35,
  bird: 0.2,
  canopy: 2.4,
  stage: 0.9,
  flies: 8,
  hen: 0.45,
  rooster: 0.5,
  chick: 0.15,
  thin: 0.1,
  /** Up over a cart, and in a hand. */
  parasol: 2,
  hand: 1,
  tarp: 2.2,
  flutters: 0.5,
} as const;
/** What a step goes back and forth with: hands that clap, wave or fan. */
const THERE: Partial<Record<number, number>> = { 4: 10, 8: 9 };
const SEATED_THERE: typeof THERE = { 1: 0, 2: 0, 3: 4 };
/** What somebody does with their hands: whose tool they hold, or a bag. */
type Held = Partial<Pick<VisibleAgent, 'worked' | 'throws' | 'flap'>> & {
  work?: Exclude<keyof typeof WORK, 'carry'> | undefined;
  carries?: keyof typeof WORK | undefined;
};
/** A line that way. */
const LEAN = '-\\|/';
/** How long someone has to stand still before they are waiting, not walking, s. */
const WAITS = 0.7;
/**
 * For how many beats somebody waves one way: up to so often with `both` arms, from then on with one,
 * and from `holds` on they hold both up.
 */
const WAVES = { beats: 5, both: 0.6, holds: 0.88 };
/** The same by a child, whose head is smaller and whose hands are too small to be seen. */
const childish = (name: 'wave' | 'wave-one'): Figure => ({
  key: `child-${name}`,
  sizes: [1, 1, 2, 3, 4].map((size) =>
    sizesOf(name)[size]!.map((art) =>
      art.map(([text, roles]) => [
        [...text].map((c, i) => (roles[i] === 's' ? ' ' : c === '@' ? 'o' : c)).join(''),
        roles.replaceAll('s', ' '),
      ]),
    ),
  ),
});
const CHILD_WAVES = [childish('wave'), childish('wave-one')] as const;
/** Which step `who` is on: another one every few seconds, each in their own time. */
function actOf(who: number, time: number, among: readonly number[]): number {
  if (!time) return among[0]!;
  const pace = among === IDLE.gesture ? 0.7 : 1.8 + 1.6 * ownOf(who, 6);
  const turn = Math.floor(time / pace + 97 * ownOf(who, 7));
  const step = among[Math.floor(sample(who, turn, 12) * among.length)]!;
  const back = Math.floor(time / 0.45 + 2 * ownOf(who, 7)) & 1;
  return back ? ((among === IDLE.seated ? SEATED_THERE : THERE)[step] ?? step) : step;
}

/** The frame's instances, what each draws, the order to draw them in, and them in that order. */
const drawn: Slot[] = [];
/** Which of them people can't be seen under: vehicles and stalls. */
const solid: boolean[] = [];
/** And which of them people climb in and out of, and are always over. */
const opens: boolean[] = [];
/** Which one it rides on, or -1: it stays on top of that. */
const rides: number[] = [];
/** Whether it is only the lamps of the one before it: whoever is where they shine stands before them. */
const lights: boolean[] = [];
/** Which of them are part of the ground, and keep to its characters: what is parked, and stages. */
const stands: boolean[] = [];
/** And which of those everybody else is over. */
const lowest: boolean[] = [];
/** Whether each stays whole where it meets another of them (glide.ts `Mover`). */
const mixes: boolean[] = [];
/** Where what answers a click is seen (touches.ts `TouchLayer`). */
const LAID = {
  water: CellBit.boat,
  ground: CellBit.person,
  flood: CellBit.vehicle | CellBit.person,
  over: CellBit.bird,
} as const;
/** And how long a shadow each has in the visitor's flashlight (flashlight.ts `Stander`), if any. */
const longs: number[] = [];
/** Whom each of them belongs to, by what they are known by, or -1. */
const owners: number[] = [];
/** The frame's vehicles, and which of the instances each is. */
const abreast: Beside[] = [];
/** And which of them are drops that fell off somebody (drips.ts). */
const dripped: number[] = [];
const vehicles: number[] = [];
/** Those on foot who are there for a while: whose they are, and which instances of the frame's they are. */
const folk: { id: number; from: number; end: number }[] = [];
const lingers = (one: number) => folk.some(({ from, end }) => one >= from && one < end);
/** The steam of damaged cars. */
const vapor: number[] = [];
/** What birds are drawn after, and by how many rows whoever is over all vehicles is before them. */
const OVER_ALL = 1 << 12,
  OVER_CARS = 1000;
/**
 * Two parts of one mover that are exactly half a character apart are always rounded the same way,
 * wherever it is, by this much of one.
 */
const TIE = 1e-3;
let list = new Float32Array(512 * STRIDE);
let order = new Float64Array(512);
let sorted = new Float32Array(0);
let count = 0;
/** Whether these are the flags of a parked vehicle. */
const isParkedCar = (flags: number) => !!(flags & Flag.off) && !!(flags & CellBit.vehicle);
/** The characters of the screen that are somebody's (2), with a margin round them (1). */
let taken = new Uint8Array(0);
/** What `taken` has of one: a character of the margin round it, or of its own. */
const MARGIN = 1,
  OWN = 2;
/**
 * Takes the ground a drawing covers; `own`, only counts how much of it somebody has, 0-1, with their
 * margins or, from 2, without.
 */
function covered(
  { cols, rows, cells }: Slot,
  col: number,
  row: number,
  [wide, tall]: readonly [number, number],
  own = 0,
): number {
  let [all, lost] = [0, 0];
  for (let at = 0; at < cols * rows; at++) {
    const role = cells[at * 2 + 1]!;
    const [c, r] = [col + (at % cols), row + Math.floor(at / cols)];
    if (role === Role.none || c < 0 || r < 0 || c >= wide || r >= tall) continue;
    if (!own) taken[r * wide + c]! |= role === Role.clear ? MARGIN : OWN;
    else if (role !== Role.clear) {
      all++;
      lost += +(taken[r * wide + c]! >= own);
    }
  }
  return lost / Math.max(1, all);
}

/** Whether a drawing there would keep the ground clear right where somebody already is. */
function wipes({ cols, rows, cells }: Slot, col: number, row: number, wide: number, tall: number) {
  for (let at = 0; at < cols * rows; at++) {
    const [c, r] = [col + (at % cols), row + Math.floor(at / cols)];
    if (cells[at * 2 + 1] !== Role.clear || c < 0 || r < 0 || c >= wide || r >= tall) continue;
    if (taken[r * wide + c]! & OWN) return true;
  }
  return false;
}
/** Makes room for one more. */
function grow() {
  if (count < order.length) return;
  const [shorter, less] = [list, order];
  (list = new Float32Array(shorter.length * 2)).set(shorter);
  (order = new Float64Array(less.length * 2)).set(less);
}
/**
 * On a full lot the margin of one is right where the next one's own characters are. Of the first `most`
 * that are laid out, whoever is parked and has lost some that way is drawn once more, over all margins.
 */
function again(most: number, [wide, tall]: readonly [number, number]) {
  for (let one = 0; one < most; one++) {
    const from = one * STRIDE;
    if (!isParkedCar(list[from + 9]!) || list[from + 9]! & Flag.bare) continue;
    const { cols, rows, cells } = drawn[one]!;
    const [col, row] = [list[from]!, list[from + 1]!];
    let met = false;
    for (let at = 0; at < cols * rows && !met; at++) {
      const [c, r] = [col + (at % cols), row + Math.floor(at / cols)];
      if (cells[at * 2 + 1]! <= Role.clear || c < 0 || r < 0 || c >= wide || r >= tall) continue;
      met = !!(taken[r * wide + c]! & MARGIN);
    }
    if (!met) continue;
    grow();
    order[count] = count;
    drawn[count] = drawn[one]!;
    solid[count] = stands[count] = true;
    lowest[count] = false;
    rides[count] = -1;
    longs[count] = 0;
    [owners[count], opens[count]] = [owners[one]!, opens[one]!];
    list.copyWithin(count * STRIDE, from, from + STRIDE);
    list[count++ * STRIDE + 9]! |= Flag.bare;
  }
}

/**
 * Lays the frame's agents out in characters into `list`, those who glide between the ground's own if
 * `gliding`. Returns whether all of them are as they should be, or some have to wait for the next
 * frame.
 */
function layOut(
  gl: GL,
  sheet: Sheet,
  targets: CellTargets,
  frame: DrawingFrame,
  gliding: boolean,
  poles: boolean,
) {
  const { placement, grid, view, box, offset, slots, metersPerPx, focused, puffs = [] } = frame;
  const { paints: colors, birds: feathers } = frame.theme.uniforms;
  // Rounded, so a slow zoom doesn't draw everything again every frame.
  const wide = 2 ** (Math.round(Math.log2(box[0] * metersPerPx) * 12) / 12);
  const tall = (wide * box[1]) / box[0];
  let size: number = SIZES.filter((from) => wide >= from).length;
  /** That of the children, where the kites are larger. */
  let holder = size;
  // The tail of the sheet is for what a frame can still add; then it starts over.
  let fresh = FRESH;
  if (sheet.next.y > HEIGHT * 0.75) {
    sheet.slots.clear();
    sheet.next = { x: 0, y: 0, tallest: 0 };
    fresh = Infinity;
  }
  let late = false;
  /** Stays 0 where nothing may move by itself. */
  const time = frame.time ?? 0;
  const paints = Array.from({ length: PAINT_COUNT }, (_, i) => vivid(colors, i * 3));
  const paintOf = (paint: number | undefined) => paints[paint ?? PAINT_NONE] ?? CREAM;
  const held = (group: LifeFocus) => (focused && frame.heldLife.has(group) ? Flag.held : 0);
  count = abreast.length = vehicles.length = dripped.length = folk.length = vapor.length = 0;
  const parasols = parasolsOn(targets);
  parasols.clear();
  let flags = 0,
    body = false,
    open = false,
    riding = false,
    /** Whether it lies under all who move; and if it stands, whether they go by over it. */
    below = false,
    /** How many rows further down it counts as, when those on foot are in each other's way. */
    nearer = 0,
    flat = false,
    /** Whether it is part of the ground, and whether it glides over it. */
    standing = false,
    glides = false,
    /** Whether it passes others like it whole. */
    mingles = false,
    /** Whether the camera follows it. */
    followed = false,
    /** Whether it turns into a bay of a lot or out of one, right between those that are parked. */
    squeezes = false,
    /** How long its shadow is in the visitor's flashlight. */
    long = 0,
    /**
     * Where the first thing drawn of a mover is, in characters: as it should be (2), and in whole px
     * (2). The rest of it is whole characters from there, so that its parts never rub on each other.
     */
    anchor: [number, number, number, number] | undefined,
    /** How it was drawn last, if it is a vehicle. */
    course: Course | undefined,
    /** What it is known by, or -1. */
    owner = -1,
    /** Whether it is the lamps of the parked one just laid out, which shine right where that is. */
    alarmed = false,
    /** The one the visitor carries, while they are laid out. */
    aloft: CarriedLook | undefined,
    /** Whether somebody is laid out only for their size. */
    measured = false,
    /** What the next drawing casts a shadow as (shade.ts), if it does. */
    casting: Casting | undefined,
    /** How a vehicle was turned as it was last drawn, radians, and how high up on another it is, m. */
    drawnAt = 0,
    raised = 0,
    /** How many rows up in the hand the last one was, and what goes up with it as far, if it is a part of that. */
    lifted = 0,
    carried: number | undefined;

  /** Where a place is on the canvas, px. */
  const pxOf = (lng: number, lat: number): [number, number] => {
    const [col, row] = placement.toCell(lng, lat);
    return [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY];
  };
  // How far a degree east and one north are, from a step off the middle of the view: all a
  // heading needs.
  const { lng: lng0, lat: lat0 } = view.camera;
  const [origin, corner] = [pxOf(lng0, lat0), pxOf(lng0 + 1e-3, lat0 + 1e-3)];
  const east = (corner[0] - origin[0]) * 1e3,
    south = (corner[1] - origin[1]) * 1e3;

  /** The middle of so many characters from one on, canvas px. */
  const middleOf = (col: number, row: number, cols: number, rows: number) =>
    [(col + cols / 2) * box[0] - offset[0]!, (row + rows / 2) * box[1] - offset[1]!] as const;

  /**
   * A place in characters, on the nearest px of the ground, which itself moves by whole ones. Whom
   * the camera follows goes by the screen's, or the two would take turns and it would shiver.
   */
  const inPx = (at: number, axis: 0 | 1) => {
    const [size, off] = [box[axis], offset[axis]!];
    return (
      (followed ? Math.round(at * size - off) + Math.floor(off + 0.5) : Math.round(at * size)) /
      size
    );
  };

  /** Whether what is laid out casts a shadow now. */
  let shines = sunShade(view.camera, frame) > 0;
  /** What a drawing there shades, and which of the instances it is, if it is on the screen. */
  const cast = (casts: Casting, col: number, row: number, cols: number, rows: number, one = -1) => {
    const { height, length, width = 0, up = 0, rim = 1, dims } = casts;
    // Whoever rides is in the shadow of what they ride on, but for what is up over it.
    if (!shines || aloft || alarmed || (riding && !up)) return;
    const [ahead, side] = [(length ?? 0) / 2, width / 2];
    const plain = length === undefined;
    casters.add(
      one,
      dims ? DIMS : flags & Flag.whole ? flags : 0,
      col + cols / 2,
      row + rows / 2,
      plain ? Math.max(cols - 2 * rim, 1) * SHADES : (fx * ahead) / box[0],
      plain ? 0 : (fy * ahead) / box[1],
      plain ? 0 : (rx * side) / box[0],
      plain ? Math.max(rows - 2 * rim, 1) * SHADES : (ry * side) / box[1],
      up,
      up + height,
    );
  };
  const add = (
    key: string,
    draw: () => Stamp,
    x: number,
    y: number,
    paint: number,
    accent: number,
    crown: number,
    /** For drawings that are made for the size of the characters. */
    scale = 0,
    /** Whose it is, if it is drawn anew as it gets on: it is as it was until there is time for that. */
    whose = '',
  ) => {
    const casts = casting;
    casting = undefined;
    let slot = sheet.slots.get(key);
    if (slot?.scale !== scale) {
      if (scale && fresh <= 0) {
        late = true;
        slot ??= sheet.slots.get(whose);
        if (!slot || Math.abs(Math.log2(slot.scale / scale)) > 0.4) return;
      } else {
        sheet.slots.set(key, (slot = place(gl, sheet, draw(), scale)));
        if (scale) fresh -= slot.cells.length / 2;
      }
    }
    if (whose) sheet.slots.set(whose, slot);
    const { cols, rows } = slot;
    // Up in the hand it stands clear of its shadow, however tall it is.
    const up = aloft
      ? (carried ?? aloft.up * ((rows + 1) / 2 + (aloft.clear * view.dpr) / box[1]))
      : 0;
    lifted = up;
    const u = (x + offset[0]!) / box[0] - cols / 2,
      v = (y + offset[1]!) / box[1] - rows / 2 - up;
    let col = Math.round(u),
      row = Math.round(v);
    if (glides) {
      anchor ??= [u, v, inPx(u, 0), inPx(v, 1)];
      col = anchor[2] + Math.round(u - anchor[0] + TIE);
      row = anchor[3] + Math.round(v - anchor[1] + TIE);
    }
    if (col >= slots[0] || row >= slots[1] || col + cols <= 0 || row + rows <= 0) {
      if (casts) cast(casts, col, row, cols, rows);
      return;
    }
    const parked = isParkedCar(flags);
    if (alarmed) {
      const under = (count - 1) * STRIDE;
      col = list[under]! - ((cols - list[under + 4]!) >> 1);
      row = list[under + 1]! - ((rows - list[under + 5]!) >> 1);
    } else if (parked) {
      // On a full lot they share the clear ground between them, and each stays where it is while most of
      // it is to be seen; from afar they step aside, and the ones that find no room are left out.
      const by = ASIDE.find(([dx, dy]) => covered(slot, col + dx, row + dy, slots, OWN) <= PACKED);
      // Never one with its beacon on.
      if (!by && wide > 0.4 && !((flags >> Flag.beacon) & 15)) return;
      col += by?.[0] ?? 0;
      row += by?.[1] ?? 0;
      covered(slot, col, row, slots);
    }
    if (casts) cast(casts, col, row, cols, rows, count);
    // Its margin would take the sides off the cars it squeezes in between. Once it has met one, it goes
    // without to the end of its turn: a blinker makes it wider, and the ground would blink with it.
    const bare =
      squeezes && (course?.bare || wipes(slot, Math.round(col), Math.round(row), ...slots));
    if (course) course.bare = bare;
    grow();
    // What moves over what is parked, and people after both, always in the same order: each clears
    // a margin round itself, so the last is whole.
    const over =
      tied ?? (flags & CellBit.bird ? OVER_ALL : body ? (parked && !alarmed ? 0 : 1 + nearer) : flags & Flag.whole ? row + rows + 1 + nearer : below ? 0 : 1); // prettier-ignore
    if (tying) tied = over;
    order[count] = Math.floor(over) * 65536 + count;
    drawn[count] = slot!;
    solid[count] = body;
    opens[count] = open;
    rides[count] = riding || alarmed ? count - 1 : -1;
    lights[count] = alarmed;
    stands[count] = standing;
    lowest[count] = flat;
    mixes[count] = mingles;
    longs[count] = flags & (Flag.bare | CellBit.bird) ? 0 : long;
    owners[count] = owner;
    let at = count++ * STRIDE;
    list[at++] = col;
    list[at++] = row;
    list[at++] = slot.x;
    list[at++] = slot.y;
    list[at++] = cols;
    list[at++] = rows;
    list[at++] = paint;
    list[at++] = accent;
    list[at++] = crown;
    list[at++] = bare ? flags | Flag.bare : flags;
    list[at++] = list[at++] = 0;
    list[at] = -1;
  };
  /** While the parts of one agent are laid out: they lie over each other in turn, all as deep as the first. */
  let tying = false,
    tied: number | undefined;
  /** A meter ahead of the agent being laid out, and a meter to its right, canvas px. */
  let fx = 0,
    fy = 0,
    rx = 0,
    ry = 0;
  /** Faces it the way it looks, or up the screen if it looks nowhere. */
  const face = ({ lng, lat, ahead, side }: VisibleAgent) => {
    fx = ahead ? (ahead[0] - lng) * east : 0;
    fy = ahead ? (ahead[1] - lat) * south : -1 / metersPerPx;
    rx = side ? (side[0] - lng) * east : -fy;
    ry = side ? (side[1] - lat) * south : fx;
  };
  /** Faces it so many radians clockwise from the right of the screen. */
  const turnTo = (angle: number) => {
    const far = Math.hypot(fx, fy);
    [fx, fy] = [far * Math.cos(angle), far * Math.sin(angle)];
    [rx, ry] = [-fy, fx];
  };
  /** The way it heads, turns clockwise from facing right. */
  const heading = () => Math.atan2(fy, fx) / (2 * Math.PI) + 1;
  /** Which of so many `ways` it is drawn heading, clockwise from facing right. */
  const wayOf = (ways: number) => {
    const turn = heading() * ways;
    let way = Math.round(turn) % ways;
    if (course) {
      // How far it has turned from where it was drawn heading, either way round.
      let off = turn - course.way;
      off -= Math.round(off / ways) * ways;
      const same = course.ways === ways;
      if (same && Math.abs(off) < 0.5 + HOLD) {
        way = course.way;
        course.off = undefined;
      } else if (same && time && time >= course.since) {
        course.off ??= time;
        if (
          course.off - course.since >= SWERVE.after &&
          time - course.off < SWERVE.seconds &&
          Math.abs(off) < 0.5 + (SWERVE.far[ways] ?? 0)
        )
          way = course.way;
      }
      if (!same || way !== course.way || time < course.since) {
        course.since = time;
        course.off = undefined;
      }
      course.ways = ways;
      course.way = way;
    }
    return way;
  };
  /** How many eighths of a turn whoever is being laid out has turned aside from where they head. */
  let aside = 0;
  /** The same for whoever is dizzy, and a vehicle that swings from the visitor's hand. */
  let spin = 0;
  /** In the visitor's gust (life/blown.ts): how far through its flight their hat is; they hold on. */
  let hatAt: number | undefined, braced: boolean | undefined;
  /** How wet whoever is laid out is from a pothole (`VisibleAgent.soaked`): it shows on what they wear. */
  let soaked = 0;
  const damp = (color: number) =>
    soaked ? mixed(color, DRIPS.wet, DRIPS.dark * Math.min(1, 2 * soaked)) : color;
  /** What an animal's eyes are drawn with while they shine (stamps.ts `eyed`). */
  let eyes: string | undefined;
  /** What whoever fishes from a boat does (`VisibleAgent.fishes`). */
  let fishes: number | undefined;
  /** A vendor's arms, one step and the other, while they are at their tarp. */
  let hauls: number | undefined;
  /**
   * One drawn by hand, turned the way it heads, or as `turn` says; `step` picks among its steps, and
   * `worn` (`WORN`) goes over it.
   */
  const figure = (
    name: FigureName | Figure,
    step: number,
    x: number,
    y: number,
    paint: number,
    accent = CREAM,
    turn = 0,
    crown = HAIR,
    worn = 0,
    as = size,
    lamps?: Lamps,
    wears: readonly Figure[] = [],
  ) => {
    const drawings = sizesOf(name)[as] ?? sizesOf(name).at(-1)!;
    const facings = facingsOf(name);
    let steps = drawings.length,
      facing = 0,
      angle = 0;
    // A stall looks the same whichever way it faces: its many drawings are what it sells.
    if (steps >= facings && name !== 'cart') {
      const turns = TURNS[facings]!;
      const ways = turns.length;
      const way = wayOf(ways) + ((aside + spin) * ways) / 8;
      const looks = turns[((way % ways) + ways) % ways]!;
      steps /= facings;
      facing = +looks[0]!;
      turn += +looks[1]!;
      angle = (way / ways) * 2 * Math.PI;
    }
    step %= steps;
    const drawing = drawings[facing * steps + step]!;
    const own = () =>
      artStamp(
        worn || wears.length ? dressed(drawing, worn, as, facing, step, wears) : drawing,
        turn,
      );
    if (lamps && casting) casting.rim = 2;
    const shining = eyes;
    const plain = shining ? () => eyed(own(), shining) : own;
    const [key, over] = [typeof name === 'string' ? name : name.key, wears.map(({ key }) => key)];
    add(
      `${key}${as}/${facing * steps + step}/${turn}/${worn}${over.join('')}${burning(lamps)}${eyes ?? ''}`,
      () => (lamps ? lamped(plain(), angle, box[1] / box[0], lamps) : plain()),
      x,
      y,
      paint,
      accent,
      crown,
    );
  };

  /**
   * One person; `who` picks what never changes about them, `rest` is how long they have stood there,
   * s, and `hand` what they hold for all to see.
   */
  const person = (
    look: PersonLook,
    x: number,
    y: number,
    who: number,
    rest: number,
    stroke = 0,
    hand?: Worn,
    at?: VisibleAgent,
  ) => {
    const { work, wand = false } = at ?? {};
    const { canopy, flap, pose, kind, wears = [] } = look;
    if (!(flags & CellBit.boat)) casting = { height: FIGURE_HEIGHT_M[look.figure] };
    // An umbrella hardly open yet is still whoever carries it, and half open it is a small one.
    const open = canopy?.open ?? 1;
    const [crew, officer, fights] = [kind === 'crew', kind === 'officer', kind === 'firefighter'];
    const enforcer = kind === 'enforcer';
    const { figure: name, paint } = canopy && (aloft || open < 0.35) ? canopy : look;
    if (name === 'umbrella' && !aloft) {
      const spun = Math.floor(time / 2.4 + 8 * ownOf(who, 7));
      figure(name, spun, x, y, paintOf(paint), CREAM, 0, HAIR, 0, size + (open < 0.75 ? 1 : 0));
      return;
    }
    // Among cars that stand there they would be lost under one, so they are over all of them.
    if (enforcer && !aloft) [body, nearer] = [true, OVER_CARS];
    if (enforcer && !aloft && size < 3 && isDirecting(work)) {
      const way = (wayOf(8) + spin) & 7;
      const since = time && signingFor(who, work, time);
      const signs = directingFigure(work, since, !!(+TURNS[FACINGS]![way]![1]! & 1), wand);
      flags |= Flag.bare;
      casting = {
        height: FIGURE_HEIGHT_M.adult,
        length: 2 * tall,
        width: SIGNS.spans[size]! * tall,
      };
      figure(signs, 0, x, y, ENFORCER.vest, ENFORCER.sleeves, 0, ENFORCER.cap);
      [body, nearer] = [false, 0];
      return;
    }
    const child = name === 'child',
      seated = name === 'seated',
      aboard = name === 'rower';
    const load = name in WORN && hand !== 'buckets' ? WORN[name as Worn] : 0;
    let worn: number = load | (flags & Flag.candle ? WORN.candle : 0) | (hand ? WORN[hand] : 0);
    let crown = HAIRS[Math.floor(ownOf(who, 1) * HAIRS.length)]!;
    const legs = fights ? FIRE_CREW.band : LEGS[Math.floor(ownOf(who, 5) * LEGS.length)];
    if (aloft) {
      const kicks = Math.floor(aloft.age * SWING + 2 * ownOf(who, 7));
      figure('hang', kicks, x, y, paintOf(paint), legs, 0, crown, 0, size + +child);
      return;
    }
    const hat = officer ? undefined : headwear(name, kind, who);
    const pack = ownOf(who, 3);
    // Never the color of the shirt.
    let which = Math.floor(ownOf(who, 1) * CAPS.length);
    if (CAPS[which] === paint) which = (which + 1) % CAPS.length;
    const cap = paintOf(CAPS[which]);
    if (kind === 'elder') {
      crown = GRAY;
      worn |= WORN.cane;
    } else if (hat && hatAt === undefined) {
      crown = hat === 'straw' ? STRAW : cap;
      if (hat === 'straw' && load !== WORN['head-tray']) worn |= WORN.hat;
    }
    if (crew) crown = CREW.hat;
    else if (enforcer) crown = ENFORCER.cap;
    else if (officer) crown = OFFICER.cap;
    else if (fights) [crown, worn] = [FIRE_CREW.helmet, worn | WORN.bands];
    else if (kind === 'worker') worn |= WORN.bag;
    else if (
      !load &&
      !enforcer &&
      hand !== 'buckets' &&
      hand !== 'sack' &&
      !seated &&
      !aboard &&
      fishes === undefined &&
      kind !== 'farmer' &&
      kind !== 'home'
    )
      worn |= pack < (child ? 0.3 : 0.1) ? WORN.backpack : !child && pack < 0.25 ? WORN.bag : 0;

    let drawn: FigureName | Figure = child ? 'child' : seated || aboard ? name : 'adult',
      step = aboard ? stroke : flap;
    const waits = rest > WAITS;
    if (fishes !== undefined) [drawn, step] = ['fisher', fishes];
    else if (seated) step = waits ? actOf(who, time, IDLE.seated) : 0;
    else if (work === 'haul' || work === 'push') drawn = child || aboard ? drawn : 'haul';
    // They may take a step to the side meanwhile.
    else if (isTool(work) && !flap) {
      // Who lets the traffic go beckons with the other arm, and rests it now and then.
      const beckons = work === 'go' && time * 1.3 + ownOf(who, 20) * 97;
      [drawn, step] = ['idle', beckons && beckons % 5 < 3 && beckons % 1 < 0.5 ? 6 : WORK[work].pose]; // prettier-ignore
    } else if (pose === 'wave') {
      // Arms up and out by turns, each in their own time: both or one of them, for a few beats, or
      // they hold them up.
      const beat = time * (2 + ownOf(who, 6)) + 9 * ownOf(who, 7);
      const how = sample(who, Math.floor(beat / WAVES.beats), 14);
      const one = +(how > WAVES.both && how < WAVES.holds);
      drawn = child ? CHILD_WAVES[one]! : one ? 'wave-one' : 'wave';
      step = how < WAVES.holds ? Math.floor(beat) : 0;
    } else if (braced) {
      drawn = child ? 'child-idle' : 'idle';
      step = load ? 0 : HOLDS_ON;
    } else if (hauls !== undefined) [drawn, step] = ['idle', HAULS[hauls]!];
    else if (!aboard && (pose || waits)) {
      drawn = child ? 'child-idle' : 'idle';
      step = actOf(who, time, IDLE[pose ?? 'alone']);
      if (load) step = step > 2 ? 0 : step;
      // A child hops where a grown-up would use their hands.
      else if (child) step = step > 6 && step !== 8 ? 0 : Math.min(step, 3);
      else if (!pose && !enforcer && kind !== 'farmer' && (hand || ownOf(who, 4) < 0.2)) {
        step = 10;
        if (!hand) worn |= WORN.phone;
      }
      // Now and then whoever waits turns a little.
      const turned = sample(who, Math.floor(time / 6 + 97 * ownOf(who, 6)), 13);
      if (waits && !pose) aside = turned < 0.2 ? -1 : turned < 0.4 ? 1 : 0;
    }
    if (size > 1) worn &= TELLING;
    const [, ...colors] = SERVED[hand as PeddlerServing] ?? [];
    if (colors.length)
      flags |=
        SERVED_COLORS.indexOf(colors[Math.floor(ownOf(who, 8) * colors.length)]!) << Flag.beacon;
    // Down to a character, a hard hat is all there is to see of one of a crew, and so is a helmet.
    const shirt = crew
      ? size > 2
        ? CREW.hat
        : CREW.vests[+(ownOf(who, 9) > 0.7)]!
      : enforcer
        ? ENFORCER.vest
        : officer
          ? OFFICER.shirt
          : fights
            ? FIRE_CREW[size > 2 ? 'helmet' : 'coat']
            : damp(paintOf(paint));
    // A margin round each of a crew would wipe out the pit they stand in; and none is left out for
    // being close to another, or to the roller.
    // Who pushes or drags something is right up against it, and who pushes leans over a car
    // (life/stalled.ts). A hose runs on into the hands of who holds it.
    const leans = work === 'push';
    if (crew || officer || enforcer || leans || work === 'haul' || work === 'hose')
      flags |= Flag.bare;
    const single = size > 2 && (hand === 'sack' || work === 'lift');
    const tool = isTool(work) ? work : undefined;
    const { carries, worked, throws } = at ?? {};
    const held: Held | undefined = single
      ? { carries: 'carry' }
      : tool || carries
        ? { work: tool, carries, worked, throws, flap: at?.flap }
        : undefined;
    const does = held && labor(held, who, x, y, crew);
    if (leans) [body, nearer] = [true, 1];
    const own = [
      ...(officer ? [HELD.cap] : []),
      ...(work === 'phone' ? [HELD.call] : work === 'hook' ? [HELD.bent] : []),
      ...(enforcer && wand && size < 3 ? [LIT_WAND] : []),
    ];
    const all = own.length ? [...(wears ?? []), ...own] : wears;
    figure(drawn, step, x, y, shirt, officer ? OFFICER.legs : legs, 0, crown, worn, size, undefined, all); // prettier-ignore
    if (leans) [body, nearer] = [false, 0];
    does?.();
    if (enforcer) [body, nearer] = [false, 0];
    aside = 0;
    if (!hat || hatAt === undefined) return;
    // It hops along ahead of them, until they have it again.
    const before = flags;
    const far = Math.max(HAT.farM, HAT.far * wide) * Math.sin(Math.PI * hatAt);
    const up = HAT.high * Math.abs(Math.sin(HAT.hops * Math.PI * hatAt)) * box[1];
    const theirs = anchor;
    anchor = undefined;
    mark('O', x + fx * far, y + fy * far - up, hat === 'straw' ? STRAW : cap);
    anchor = theirs;
    flags = before;
  };
  /**
   * Turns whoever works on the street to what they do just now, and returns what draws the tool in
   * their hands over them, in the same characters.
   */
  const labor = (
    { work, carries, worked, throws, flap }: Held,
    who: number,
    x: number,
    y: number,
    crew: boolean,
  ) => {
    const { rate, pose, does, strays = 0, flies, once } = WORK[work ?? carries!];
    const steps = does.length;
    const strokes = !work
      ? 0
      : once && worked !== undefined
        ? Math.min(worked * rate, steps - 1) / steps
        : (worked ?? (time * rate) / steps + (time && ownOf(who, 20) * 97));
    const stroke = Math.floor(strokes),
      at = (strokes - stroke) * steps;
    const way = Math.atan2(fy, fx);
    /** How far they swing round, rad: an eighth of a turn a step, or half the way to where they throw. */
    let swing = Math.PI / 4,
      far = 0;
    if (throws) {
      const [tx, ty] = pxOf(...throws.to);
      far = Math.hypot(tx - x, ty - y);
      const by = (Math.atan2(ty - y, tx - x) - way) / (2 * Math.PI);
      swing = Math.PI * (by - Math.round(by));
    }
    // Each stroke goes a little to one side of the last, as they reach out for it.
    const stray = (of: number) => strays * (2 * sample(who, of, 21) - 1);
    const strayed = strays && stray(stroke - 1) + (stray(stroke) - stray(stroke - 1)) * Math.min(1, at); // prettier-ignore
    const by = between(does, at, 0) * swing + strayed;
    // Whoever carries a tool has it beside them. A bag that one of a crew takes from somebody stays on
    // the side it is on, where both are single characters.
    const side = size > 2 && crew && (work === 'load' || carries === 'carry') ? -1 : 1;
    const to = way + side * (work ? by : 1.9);
    const [dx, dy] = [Math.cos(to), Math.sin(to)];
    const eighths = (of: number) => Math.round((of * 4) / Math.PI);
    if (pose && work) aside = eighths(to) - eighths(way);
    /** A character that way, px; whoever is a single one has one more for what they hold. */
    const one = 1 / Math.max(Math.abs(dx) / box[0], Math.abs(dy) / box[1]);
    const reach = work ? between(does, at, 1) / metersPerPx : 0;
    // From afar a jackhammer shakes less than one can see, so it does a little more.
    const long =
      (size > 2 ? one : Math.max((work ? 1.1 : 1.6) * one, reach)) +
      (work === 'drill' && at >= 1 ? 0.2 * one : 0);
    // They move by themselves, whatever character of theirs they are next to.
    const put = (glyph: string, px: number, color: number, more = 0) => {
      const theirs = anchor;
      anchor = undefined;
      mark(glyph, x + dx * px + more * box[0], y + dy * px, color, !pose);
      anchor = theirs;
    };
    const line = LEAN[eighths(to) & 3]!;
    return () => {
      if (size > 3 && pose) return;
      const before = flags;
      nearer = 9;
      const [, , shown, color = CREW.steel, water = []] = does[Math.floor(at)]!;
      if (work && shown && !once)
        for (let px = long - one; px > (pose ? 1.2 : 1.5) * one; px -= one)
          put(line, px, CREW.steel);
      // A sign that turns shows its edge.
      const end = !pose && worked !== undefined && worked < 0.6 ? line : shown;
      const clod =
        throws?.what === 'gravel' ? (['o', WORKS.gravel] as const) : (['%', color] as const);
      [...end].slice(0, size > 1 ? 1 : 2).forEach(
        (glyph, i) =>
          glyph === '%'
            ? put(clod[0], long, clod[1])
            : put(glyph === 'T' ? LEAN[(eighths(to) + 2) & 3]! : glyph, long, color, dx < 0 ? -i : i), // prettier-ignore
      );
      if (flies && throws && size < 3 && at >= flies[0] && at < flies[1]) {
        const share = (at - flies[0]) / (flies[1] - flies[0]);
        put(clod[0], long + Math.max(0, far - long) * share, throws.what === 'gravel' ? WORKS.gravel : WORKS.soil); // prettier-ignore
      }
      // Chips of the street fly off it.
      if (work === 'drill' && size < 2 && time && !flap)
        for (const i of [0, 1]) {
          const age = strokes / 2.5 + i / 2,
            aside = 2 * Math.PI * sample(who, Math.floor(age) + i * 7, 22);
          const off = (0.3 + 0.6 * (age % 1)) / metersPerPx;
          const theirs = anchor;
          anchor = undefined;
          mark(age % 1 < 0.5 ? "'" : '.', x + dx * long + Math.cos(aside) * off, y + dy * long + Math.sin(aside) * off, WORKS.soil); // prettier-ignore
          anchor = theirs;
        }
      const flown = work === 'load' ? ((worked ?? 0) - TOSS.from) / TOSS.lasts : 0;
      if (flown > 0 && flown < 1) {
        // From clear of whoever throws it.
        const clear = 1.1 / Math.max(Math.abs(fx) / box[0], Math.abs(fy) / box[1]),
          far = Math.max(TOSS.ahead, clear) + TOSS.far * flown,
          up = TOSS.high * Math.sin(Math.PI * flown) * box[1],
          theirs = anchor;
        anchor = undefined;
        mark('&', x + fx * far, y + fy * far - up, CREW.bag);
        anchor = theirs;
      }
      nearer = 0;
      flags = CellBit.bird | (before & Flag.held);
      // A character to its side.
      const next = 1 / Math.max(Math.abs(dy) / box[0], Math.abs(dx) / box[1]);
      for (const [far, drops] of water)
        [...drops].forEach((drop, i) => {
          const out = i - (drops.length - 1) / 2;
          if (out && size > 2) return;
          // Its middle is ahead of its ends.
          const on = Math.max(long + one, (far - Math.abs(out) * 0.2) / metersPerPx),
            theirs = anchor;
          anchor = undefined;
          mark(drop, x + dx * on - dy * out * next, y + dy * on + dx * out * next, BUCKET.water);
          anchor = theirs;
        });
      flags = before;
    };
  };
  /**
   * The drops off whoever is soaked, who was laid out as `one`: they fall right beside them, or off the
   * rim of their umbrella, and lie where they fell, on the ground's own characters and under everybody.
   */
  const drip = (agent: VisibleAgent, member: number, x: number, y: number, one: number) => {
    const id = idOf(agent);
    if (!agent.soaked || !time || id === undefined || one >= count) return;
    const theirs = [flags, anchor, standing, glides] as const;
    const at = [lng0 + (x - origin[0]) / east, lat0 + (y - origin[1]) / south] as const;
    // As far as the margin round them goes, where there is a drop between two characters.
    const [cols, rows] = [4, 5].map((n) => Math.max(1.5, list[one * STRIDE + n]! / 2));
    const edge = [(cols! * box[0]) / east, (rows! * box[1]) / south] as const;
    const drops = dripsOf(8 * id + member, agent.soaked, at, edge, time, size);
    standing = below = flat = true;
    glides = false;
    for (const { glyph, lng, lat, age } of drops) {
      flags = theirs[0];
      const next = count;
      mark(glyph, ...pxOf(lng, lat), mixed(...DRIPS.colors, age));
      if (count > next) dripped.push(next);
    }
    [flags, anchor, standing, glides] = theirs;
    below = flat = false;
  };
  /** How deep in the flood it goes or stands, m; dry from 0 down. On foot, only who wades has a speed. */
  const depthOf = ({ lng, lat, kind, speed }: VisibleAgent) =>
    time && frame.flooded && !measured && !aloft
      ? deepIn(frame.flooded(lng, lat), kind === 'vehicle' || speed !== undefined)
      : 0;
  /** Marks on the water round somebody at a place, under everyone. */
  const float = (marks: readonly Ripple[], x: number, y: number, glows = false) => {
    const before = flags;
    flags &= ~Flag.whole;
    below = true;
    for (const { glyph, across, down, color } of marks)
      mark(glyph, x + across * box[0], y + down * box[1], color, glows);
    below = false;
    flags = before;
  };
  /** The way it looks, a meter long, m east and south. */
  const looks = () => [fx * metersPerPx, fy * metersPerPx] as const;
  /** The water round the legs of whoever is drawn there as the one instance `at`, if that shows. */
  const ripple = (
    agent: VisibleAgent,
    id: number | undefined,
    at: number,
    x: number,
    y: number,
    flap: number,
  ) => {
    if (size > WADING.whole || at >= count || id === undefined || agent.aboard) return;
    const deep = depthOf(agent);
    if (!wades(deep)) return;
    const [ax, ay] = pxOf(agent.lng, agent.lat);
    const place = { lng: agent.lng + (x - ax) / east, lat: agent.lat + (y - ay) / south };
    const walks = agent.speed === undefined ? restOf(agent, time) < WAITS : agent.speed > 0;
    wash.treads({ id, ...place, deep, ahead: looks() }, drawn[at]!, walks ? flap : undefined, ownOf(id, 27)); // prettier-ignore
  };
  const people = (agent: VisibleAgent, x: number, y: number, beside = false) => {
    flags |= Flag.whole;
    // The margin round whoever leads an animal would wipe it out where it is a single character.
    if (beside && size === 4) flags |= Flag.bare;
    const looks: readonly PersonLook[] = agent.people ?? [
      { figure: 'adult', paint: agent.paint ?? PAINT_NONE, lateral: 0, back: 0, flap: agent.flap },
    ];
    // Side by side with a character between them, if that is further than they really walk.
    let least = 0;
    for (const look of looks) least = Math.max(least, FIGURE_SIZE_M[look.figure]);
    const far = Math.hypot(fx, fy) || 1;
    const apart = (x: number, y: number, [cols, rows]: readonly [number, number]) =>
      Math.max(
        least,
        Math.min((cols * wide * far) / Math.abs(x), (rows * tall * far) / Math.abs(y)),
      );
    const room = size > 2 ? ([2, 1] as const) : size ? ([4, 3] as const) : ([6, 4] as const);
    const [across, along] = [apart(rx, ry, room), apart(fx, fy, room)];
    const rest = restOf(agent, time);
    looks.forEach((look, i) => {
      // A vendor stands clear of the cart's side.
      const right = beside
        ? Math.sign(look.lateral) * apart(rx, ry, STALL_ROOM[size]!)
        : look.lateral * across;
      const back = look.back * along;
      const [px, py] = [x + rx * right - fx * back, y + ry * right - fy * back];
      hatAt = agent.hat?.of === i ? agent.hat.at : undefined;
      braced = agent.brace;
      soaked = agent.soaked ?? 0;
      fishes = agent.fishes;
      if (beside && agent.tarp && agent.tarp.open < 1 && size < 3) {
        hauls = beat(agent, HAUL_RATE) & 1;
        // To the street and its goods.
        aside = -2 * Math.sign(look.lateral);
      }
      const [who, first] = [whoIs(agent, look, i), count];
      person(look, px, py, who, rest, agent.stroke, handOf(agent), agent);
      ripple(agent, who, first, px, py, look.flap);
      drip(agent, i, px, py, first);
    });
    hatAt = braced = fishes = hauls = undefined;
    soaked = 0;
  };

  /** What is over a stall in the rain, and its vendor under it. */
  const tarp = (agent: VisibleAgent, look: TarpLook, x: number, y: number, over: boolean) => {
    const { strength = 0 } = frame.weather.wind ?? {};
    const id = idOf(agent);
    const side = Math.sign(agent.people?.[0]?.lateral ?? 0) || 1;
    const sheet = tarpDraw(
      look,
      size,
      [rx * side, ry * side],
      STALL_ROOM[size]!,
      box[1] / box[0],
      time
        ? {
            ripple: time * (0.35 + 0.8 * Math.min(1, strength)) + ownOf(id, 31),
            wind: strength,
            // Now and then what has gathered on it is pushed off from below.
            gush: whim(agent, 1.4) < 0.07,
            night: frame.daylight < 0.4,
          }
        : { night: frame.daylight < 0.4 },
    );
    const { blue, orange, blueUp } = TARP_SIDES;
    const [top, under] = ownOf(id, 32) < blueUp ? [blue, orange] : [orange, blue];
    body = true;
    riding = over;
    const { off, length, depth } = sheet;
    casting = { height: TALL.thin, up: TALL.tarp, length: length * wide, width: depth * wide };
    add(sheet.key, sheet.draw, x + off[0] * box[0], y + off[1] * box[0], top, under, SPRAY.color);
    body = riding = false;
  };

  /** What is drawn from figures of its own, from the lowest to the top. */
  const parts = (agent: VisibleAgent, drawn: readonly Drawn[], x: number, y: number) => {
    const { kind } = agent;
    if (kind === 'person' && !agent.prop) flags |= Flag.whole;
    const terrain = flags;
    // The first of them is somebody's body, unless one says how tall it is itself.
    const own = kind === 'person' && !agent.prop && !drawn.some(({ tall }) => tall);
    if (own) casting = { height: FIGURE_HEIGHT_M.adult };
    tying = true;
    for (const {
      figure: one,
      step = 0,
      colors,
      at: [ahead, right] = [0, 0],
      bare,
      tall,
    } of drawn) {
      if (tall) casting = { height: tall };
      const [paint, accent = paint, crown = paint] = colors;
      flags = terrain | (bare ? Flag.bare : 0);
      const [px, py] = [x + fx * ahead + rx * right, y + fy * ahead + ry * right];
      figure(one, step, px, py, paint, accent, 0, crown);
    }
    tying = false;
    tied = undefined;
    flags = terrain;
  };

  /** One character, right on the ground: with a margin, those of a rope would rub each other out. */
  const mark = (glyph: string, x: number, y: number, paint: number, glows = false) => {
    flags |= Flag.bare;
    const role = glows ? 'G' : 'p';
    add(`${glyph}${glows ? role : ''}`, () => artStamp([[glyph, role]]), x, y, paint, paint, paint);
  };
  /**
   * A puff of smoke, `age` 0-1 of the way from its `fresh` color to its `thin` one. That of a `train`
   * is over everyone, but where little would be left of the train then.
   */
  const smoke = (
    x: number,
    y: number,
    age: number,
    fresh: number,
    thin: number,
    thick: boolean,
    train = false,
  ) => {
    const [name, puff] = !thick
      ? (['wisp', WISP] as const)
      : size < 2
        ? (['smoke', SMOKE] as const)
        : train && size > 2
          ? (['haze', HAZE] as const)
          : (['cloud', CLOUD] as const);
    const stage = Math.min(puff.length - 1, Math.max(0, Math.floor(age * puff.length)));
    const paint = mixed(fresh, thin, age);
    flags = Flag.bare | (train && size < 3 ? CellBit.bird : CellBit.vehicle | CellBit.person);
    body = standing = followed = false;
    glides = gliding && GLIDES.vehicles;
    anchor = undefined;
    add(`${name}${stage}`, () => artStamp(puff[stage]!), x, y, paint, paint, paint);
  };
  /** A rope, a pole, a barrier: a character for each column or row it runs through. */
  const line = ({ points, paints: along, short }: NonNullable<VisibleAgent['line']>) => {
    let n = 0;
    let from = pxOf(...points[0]!);
    for (const point of points.slice(1)) {
      const to = pxOf(...point);
      const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
      const [ax, ay] = [Math.abs(dx) / box[0], Math.abs(dy) / box[1]];
      const long = Math.max(ax, ay);
      const steps = short ? Math.round(long) : Math.max(1, Math.round(long));
      // Those of a barrier keep their places while it comes down.
      const by = short ? 1 / Math.max(1, long) : 1 / steps;
      // The barrier of a crossing is a bar.
      const lean = short
        ? '#'
        : ay < ax * 0.25
          ? '-'
          : ax < ay * 0.6
            ? '|'
            : dx * dy < 0
              ? '/'
              : '\\';
      for (let i = n ? 1 : 0; i <= steps; i++) {
        const paint = paintOf(along[n++ % along.length]);
        const [x, y] = [from[0] + dx * i * by, from[1] + dy * i * by];
        // Each where the rope is, whoever pulls at its ends.
        anchor = undefined;
        mark(lean, x, y, paint);
      }
      from = to;
    }
  };

  /** It goes along with the hand that holds it, wherever that is between the ground's characters. */
  const kiteString = ({ points }: NonNullable<VisibleAgent['line']>) => {
    const [x, y] = pxOf(...points[0]!);
    const fromHand = points.map((point): [number, number] => {
      const at = pxOf(...point);
      return [(at[0] - x) / box[0] + 0.5, (at[1] - y) / box[1] + 0.5];
    });
    for (const { glyph, col, row } of stringMarks(fromHand).slice(STRING.hand[size]))
      mark(glyph, x + col * box[0], y + row * box[1], STRING.color);
  };
  /**
   * It hangs downwind of its holder, and its tail downwind of it. Where that would cover them it is at
   * its smallest, without a tail, and beside them.
   */
  const kite = (
    { off = Infinity, held, form = 'diamond', trim, bend = 0, high = 1, loose }: NonNullable<VisibleAgent['kite']>, // prettier-ignore
    x: number,
    y: number,
    paint: number,
  ) => {
    const [{ hand }, { whole }] = [KITE_ROOM[Math.min(holder, 2)]!, KITE_ROOM[size]!];
    const accent = trim === undefined ? CREAM : paintOf(trim);
    /** How far off that many columns or rows are, m. */
    const clear = ([cols, rows]: readonly [number, number]) =>
      Math.min((cols * box[0]) / Math.abs(fx), (rows * box[1]) / Math.abs(fy));
    if ((held && loose !== 'lies') || off < clear(whole)) {
      const by = Math.max(0, clear(hand) - off);
      // Whoever has it clears the ground round them, but not of that.
      flags |= Flag.bare;
      nearer = 6;
      casting = { height: TALL.thin, up: TALL.hand };
      figure(KITE_FORMS[form], 0, x + fx * by, y + fy * by, paint, accent, 0, paint, 0, 3);
      nearer = 0;
      return;
    }
    // As it tumbles it turns its edge up time and again.
    const as = size + +(loose === 'falls' && Math.floor(time * TUMBLES) % 3 === 2);
    tying = true;
    // Its nose is away from its tail.
    aside = 4;
    casting = { height: TALL.thin, up: loose === 'lies' ? 0 : high * BIRD_SHADOW.kite };
    figure(KITE_FORMS[form], 0, x, y, paint, accent, 0, paint, 0, as);
    aside = 0;
    const along = [fx / box[0], fy / box[1]] as const;
    for (const { glyph, col, row } of kiteTail(as, along, loose === 'lies' ? 0 : time, bend * wide))
      mark(glyph, x + col * box[0], y + row * box[1], paint);
    tying = false;
    tied = undefined;
  };

  /** Where the middle of an instance is that keeps to the ground's characters, canvas px. */
  const centerOf = (one: number) => {
    const [col, row, , , cols, rows] = list.subarray(one * STRIDE);
    return middleOf(col!, row!, cols!, rows!);
  };
  /** Which step an agent is at of what it does by itself; nobody is in time with another. */
  const beat = (agent: VisibleAgent, rate = 0) =>
    time ? Math.floor(time * rate + ownOf(idOf(agent), 20) * 97) : 0;
  /** 0-1, new every beat: for what it does only now and then. */
  const whim = (agent: VisibleAgent, rate: number) =>
    time && idOf(agent) !== undefined ? ownOf(idOf(agent), 64 + beat(agent, rate)) : 1;

  /** The way from a place to the middle of the visitor's flashlight, canvas px, if that lights it. */
  const litFrom = (x: number, y: number): [number, number] | undefined => {
    const { light } = frame;
    if (!light || light.strength < 0.5) return;
    const [dx, dy] = [light.at[0] - x, light.at[1] - y];
    return Math.hypot(dx, dy) < light.reach ? [dx, dy] : undefined;
  };
  /** A dog trots, then stands wagging its tail, sits and lies down; a cat grooms and curls up. */
  const pet = (agent: VisibleAgent, name: 'dog' | 'cat', x: number, y: number) => {
    const { flap } = agent;
    const id = idOf(agent);
    soaked = agent.soaked ?? 0;
    const paint = damp(paintOf(agent.paint));
    const own = ownOf(id, 21);
    const rest = restOf(agent, time);
    const does = agent.rest;
    const stares = does === 'stare' || does === 'hop';
    const lit = (stares || (name === 'dog' && does !== 'purr')) && litFrom(x, y);
    // One that keeps still looks into the light.
    if (lit && does && Math.hypot(...lit) > 2 * box[0]) [fx, fy] = lit;
    const [dog, left] = [name === 'dog', fx < 0 ? 1 : 0];
    let pose: FigureName = name;
    let step = dog && !size ? GAIT[flap & 3]! : flap;
    const shake = agent.shakes && time ? beat(agent, 7) : undefined;
    if (stares) {
      step = 0;
      if (does === 'hop' && size < SIZES.length) y -= box[1];
    } else if (does && shake !== undefined) step = 3 + (shake & 1);
    else if (does && (does !== 'groom' || !dog))
      [pose, step] =
        does === 'sniff'
          ? [name, dog ? 1 : 0]
          : [
              `${name}-${does}` as FigureName,
              PET_RATES[does] ? beat(agent, PET_RATES[does]) : +(whim(agent, 1.2) < 0.2),
            ];
    else if (rest > HALT) {
      // The simulation says when a dog lies down (2) and a cat grooms (3).
      if (dog ? flap === 2 || rest > 40 : flap !== 3 && rest > 8 + 15 * own)
        [pose, step] = [`${name}-lie`, +(whim(agent, 1.2) < 0.2)];
      else if (!dog)
        [pose, step] = flap === 3 ? ['cat-groom', beat(agent, 1.6)] : ['cat-sit', beat(agent, 0.7)];
      else if (rest > 3 + 8 * own) [pose, step] = ['dog-sit', +(whim(agent, 0.8) < 0.35)];
      else step = whim(agent, 0.5) < 0.7 ? 3 + (beat(agent, 5) & 1) : 1;
    }
    // One above the other where the head is at its side, as in most of the drawings.
    if (lit) eyes = pose !== name || Math.abs(fx) > 2 * Math.abs(fy) ? ':' : '"';
    const [accent, crown] = [lit ? EYES[name] : CREAM, damp(COATS[(own * 4) | 0] ?? paint)];
    const first = count;
    casting = { height: TALL[name] };
    figure(pose, step, x, y, paint, accent, pose === name ? 0 : left, crown);
    eyes = undefined;
    soaked = 0;
    ripple(agent, id, first, x, y, flap);
    drip(agent, 0, x, y, first);
    if (shake === undefined) return;
    // The rain flies off to one side and then the other.
    for (let i = 0; i < 4; i++) {
      const aside = (0.4 / wide + 1 + 0.6 * i) * (shake & 1 ? 1 : -1);
      mark("'.,:"[(shake + i) & 3]!, x + aside * box[0], y + ((i & 1) - 0.5) * box[1], SPRAY.color);
    }
  };
  const birdLook = (agent: VisibleAgent, x: number, y: number) => {
    const { species, pose } = agent.bird ?? { species: 'maya', pose: agent.flap };
    const at = Math.max(0, BIRD_SPECIES_ORDER.indexOf(species)) * 6;
    const { flap } = BIRD_SPECIES[species];
    // Down to a mark, the margin round an egret would wipe out the animal it goes with, and that
    // round a bat, or a pigeon among others that peck, those it is with. That of an egret that flies
    // off a back is wider, and would sooner.
    const { flees, flutters, afoot, head, mark: flocking } = agent.bird ?? {};
    if (flocking) {
      const { glyph, color } = flocking;
      const looks = size < 2 ? FLOCKING[glyph] : undefined;
      if (!looks) return mark(glyph, x, y, color, true);
      const look = agent.flap % looks.length;
      const draw = () => artStamp(looks[look]!.map((row) => [row, row.replace(/\S/g, 'G')]));
      flags |= Flag.bare;
      add(`flocking${glyph}${look}`, draw, x, y, color, color, color);
      return;
    }
    const leaves = species === 'egret' && (flees || flutters);
    const close =
      species === 'bat' ||
      head !== undefined ||
      leaves ||
      (species === 'egret' && pose === BirdPose.perched);
    if (close && size > (head === undefined ? +!leaves : -1)) flags |= Flag.bare;
    let name: FigureName = species === 'duck' ? 'pigeon' : species;
    let step: number = pose;
    if (pose === BirdPose.perched) {
      name = SITS[species] ?? 'maya-sits';
      // It stands, and at times it turns its head, pecks or preens.
      const does = whim(agent, flap * 0.4);
      step = does > 0.45 ? 0 : does > 0.3 ? 1 : does > 0.1 ? 2 : 3;
      // An egret draws in its neck at each step, but for one that is carried.
      if (species === 'egret' && !riding && time && restOf(agent, time) < HALT)
        step = beat(agent, STALK) & 1;
      // From further away it is a mark, and another one with its head down.
      if (head !== undefined) step = size > 1 ? +(head === 2) : head;
      if (afoot) flags = (flags & ~CellBit.bird) | CellBit.person;
    } else if (time && (species === 'bat' || flutters)) step = WINGS[beat(agent, FLUTTER) & 3]!;
    else if (time && idOf(agent) !== undefined)
      // Between beats it glides, the longer the slower its wings.
      step =
        whim(agent, 0.5) < 0.15 + 0.5 / flap ? 0 : WINGS[beat(agent, Math.min(6, flap * 1.5)) & 3]!;
    const [body, neck] =
      head === undefined
        ? [vivid(feathers, at), vivid(feathers, at + 3)]
        : PLUMES[Math.floor(ownOf(idOf(agent), 30) * PLUMES.length)]!;
    casting = {
      height: TALL.bird,
      up: pose === BirdPose.perched ? 0 : flutters ? TALL.flutters : TALL.flies,
    };
    figure(name, step, x, y, body, neck);
  };

  /** A chicken beside a house (touch/chickens.ts), turned the way it faces. */
  const fowlLook = (agent: VisibleAgent, { who, does }: Fowl, x: number, y: number) => {
    let name: FigureName = who,
      step = 0;
    if (who === 'chick') {
      if (does === 'walks') step = beat(agent, 4);
      else if (does !== 'sleeps') step = +(whim(agent, 1.5) < 0.4);
    }
    // Its head bobs as it walks, and it scratches with one foot and the other: steps of its own.
    else if (does === 'walks') step = 1 + (beat(agent, 4) & 1);
    else if (does === 'scratches') step = whim(agent, 0.5) < 0.6 ? 3 + (beat(agent, 6) & 1) : 0;
    // It looks up between pecks, and now and then a rooster lifts its head in the night to listen.
    else if (does === 'pecks' && whim(agent, 2.5) > 0.45) name = `${who}-pecks`;
    else if (does === 'sleeps' && (who === 'hen' || whim(agent, 0.25) > 0.12))
      name = `${who}-sleeps`;
    else if (does === 'crows' && who === 'rooster')
      [name, step] = ['rooster-crows', beat(agent, 6)];
    else if (does === 'bathes')
      [name, step] = beat(agent, 3) & 1 ? ['hen-flaps', 1] : ['hen-sleeps', 0]; // prettier-ignore
    else if (does === 'flaps' && who === 'hen') [name, step] = ['hen-flaps', beat(agent, FLUTTER)];
    // A rooster is never under his hens, nor a chick under hers from close by: it clears no ground
    // round itself, so she stays whole. Further apart than so many rows, none of them touch.
    // Up in the air she is over him.
    nearer = who === 'rooster' ? 10 : does === 'flaps' ? 20 : who === 'chick' && size < 2 ? 6 : 0; // prettier-ignore
    if (who === 'chick') flags |= Flag.bare;
    casting = { height: TALL[who], up: does === 'flaps' ? TALL.flutters : 0 };
    figure(name, step, x, y, coatOf(who, idOf(agent)), FOWL.hackles, 0, FOWL.comb);
    nearer = 0;
  };

  /** The boat in the flooded streets, and whoever is in it (drawings/rescue-boat.ts). */
  const rescueBoat = (agent: VisibleAgent, look: RescueLook, x: number, y: number) => {
    const way = wayOf(32),
      angle = (way / 32) * 2 * Math.PI,
      cell = [wide, tall] as const;
    flags |= CellBit.vehicle;
    // No body that people go under: whoever stands at its side or climbs in is over it.
    open = tying = true;
    const before = flags;
    const { hull, white } = RESCUE_COLORS;
    // It comes and goes by characters, each at a time of its own.
    const shown = Math.round((look.shown ?? 1) * 16);
    if (!isSmall(size) && shown) {
      const { height, length, width } = VEHICLES.rescueboat;
      if (shown === 16) casting = { height, length, width };
      add(`rescueboat/${way}/${shown}`, () => hullStamp(angle, cell, shown / 16), x, y, hull, white, white, wide + tall); // prettier-ignore
    }
    const own = ownOf(idOf(agent), 23);
    const more = { angle, cell, time, own, dark: frame.daylight < 0.5, paintOf };
    const marks = isSmall(size) ? smallMarks(look, { ...more, size }) : aboardMarks(look, more);
    marks.forEach(({ glyph, col, row, color, glows }, i) => {
      if (isThere(i, 0, shown / 16)) mark(glyph, x + col * box[0], y + row * box[1], color, glows);
    });
    flags = before;
    open = tying = false;
    tied = undefined;
  };

  const craft = (agent: VisibleAgent, name: CraftType, x: number, y: number) => {
    if (agent.rescue) {
      rescueBoat(agent, agent.rescue, x, y);
      return;
    }
    const { paint = 0, lamps, turnSignal, beacon, wreck, tow } = agent;
    const id = idOf(agent);
    const tows = name === 'towtruck';
    let lit: Lamps | undefined;
    if (agent.kind === 'vehicle') {
      flags |= CellBit.vehicle;
      if (isPut(agent)) flags |= Flag.off;
      // A parked one's flash only while its alarm goes.
      if (hasTurnSignals(name) && (!agent.parked || lamps)) {
        const [left, right] = (['left', 'right'] as const).map((side) =>
          lamps?.kind === 'hazard' ? lamps.on : !!turnSignal?.on && turnSignal.side === side,
        );
        if (left) flags |= Flag.left;
        if (right) flags |= Flag.right;
        const brake = lamps?.kind === 'brake',
          reverse = lamps?.kind === 'reverse',
          flash = !agent.parked && flashLit(agent.flash);
        // Seen from further away, what burns behind it is all it has room for.
        const near = size <= LAMPED;
        if (brake || reverse || flash || (near && (left || right)))
          lit = {
            left: near && left,
            right: near && right,
            brake,
            reverse,
            ...(flash && { flash }),
            ...(size > TAILED && { ends: 1 }),
          };
      }
      if (agent.backs && size <= LAMPED) lit = { ...lit, brake: false, reverse: true };
      if (beacon && !tows)
        flags |= (beacon.colors[beacon.half] + 1) << (Flag.beacon + 2 * beacon.half);
    } else if (agent.kind === 'train') flags |= CellBit.train | (agent.parked ? Flag.off : 0);
    // A character or two are there or not, never half.
    if (size === 4 && agent.kind !== 'train') flags |= Flag.whole;
    body = agent.kind !== 'boat';
    const { height, length, width, fine } = VEHICLES[name];
    // From afar a fire truck is red all over, but for its ladder: so are its lamps while they are dark.
    const accent = paintOf(
      name === 'firetruck' && size > 2 ? paint : (ACCENTS[name] ?? (paint + 3) % PAINT_COUNT),
    );
    const byHand = BY_HAND[name];
    const own = ownOf(id, 22);
    if (byHand && (size < 4 || agent.kind !== 'vehicle')) {
      // Nobody rides a parked one.
      const left = agent.parked && (byHand === 'motorcycle' || byHand === 'bicycle');
      const rider = agent.empty ? 12 : left ? 4 : 0;
      let [step, crown] = [0, HAIR];
      if (name === 'cart') {
        const stock = Math.floor(own * 4);
        step = stock * 2 + (beat(agent, RATES.cart) & 1);
        crown = STOCKS[stock]!;
      }
      const grazes = name === 'carabao' && (!time || restOf(agent, time) > HALT);
      // Some take a passenger or a box along; pedals and tracks turn while they move.
      if (byHand === 'motorcycle') step = +(own > 0.55) + +(own > 0.85);
      if (byHand === 'bicycle' || byHand === 'hand-tractor')
        step = agent.parked || restOf(agent, time) > HALT ? 0 : beat(agent, 5);
      if (agent.kind === 'vehicle') crown = paintOf(Math.floor(own * 97) % PAINT_COUNT);
      // It plods, or stands and swishes its tail.
      if (grazes) step = whim(agent, 1) < 0.4 ? (size ? 1 : 2) : 0;
      else if (name === 'carabao') step = beat(agent, 1.6) & 1;
      if (agent.bathes !== undefined) {
        const mirrored = +TURNS[FACINGS]![wayOf(8)]![1]! & 1;
        const look = LOOKS.indexOf(agent.bathes);
        step = look >= 0 && mirrored ? LOOKS[1 - look]! : agent.bathes;
      }
      casting = { height, ...(agent.bump && { up: BUMP.lifts * Math.max(...agent.bump) }) };
      // Its drawing has a lamp in front only.
      if (size <= LAMPED && hasTurnSignals(name)) {
        flags &= ~(Flag.left | Flag.right);
        if (size <= TAILED) lit = { ...lit, tails: name === 'tricycle' ? 2 : 1 };
      }
      const at = count * STRIDE;
      // The mud is right round it; the water stands off, but not so far away that one would clear another.
      if (agent.bathes !== undefined && (agent.kind !== 'boat' || size > 1)) flags |= Flag.bare;
      if (agent.bathes !== undefined)
        figure('carabao-bath', step, x, y, BATH.coat, BATH.horns, 0, BATH.horns);
      else figure(byHand, step, x, y, paintOf(paint), accent, rider, crown, 0, size, lit);
      // An egret on its back, unless that is a character or two. One that steps is where the animal is
      // drawn, or the two would step at different times; one that glides keeps to its anchor.
      if (agent.rider && size < (agent.bathes === undefined ? 4 : 3) && count * STRIDE > at) {
        const { lng, lat, flap } = agent;
        const { drawSeed, back } = agent.rider;
        const middle = glides ? ([x, y] as const) : centerOf(at);
        flags |= Flag.bare;
        riding = true;
        // It has a way of its own.
        course = undefined;
        birdLook(
          { kind: 'bird', lng, lat, flap, drawSeed, bird: RIDER },
          middle[0] - fx * back,
          middle[1] - fy * back,
        );
        riding = false;
      }
      return;
    }
    // The longer it is, the finer it turns: its ends then move a character or so at a time.
    // One that was hit stands a little askew, and what is on a tow truck reaches far behind that.
    const ways = raised || wreck || tow || length > 24 * wide ? 64 : length > 8 * wide ? 32 : 16;
    const way = wayOf(ways);
    drawnAt = (way / ways) * 2 * Math.PI;
    const look =
      name === 'garbagetruck' || name === 'linetruck'
        ? +!!(agent.loading ?? agent.boom)
        : name === 'roller'
          ? +!!agent.parked
          : agent.loading
            ? 3
            : id === undefined
              ? 0
              : lookOf(id) % (fine?.length ?? 1);
    const wake = (agent.wake ?? 0) > 0.25;
    const stroke = name === 'rowboat' && wake ? Math.floor(time * 1.2 + own) & 1 : 0;
    // It is up on the bed of a tow truck, or a wheel of it is up from a pothole.
    const up = raised || (agent.bump && BUMP.lifts * Math.max(...agent.bump));
    casting = { height, length, width, ...(up && { up }) };
    // Its bed is drawn by itself while it is off the frame, and each half of its lamps flashes in turn.
    const [bare, half] = [!!tow?.bed, tows ? beacon?.half : undefined];
    const dent = wreck && Math.floor(ownOf(id, 26) * 16);
    const load =
      name === 'garbagetruck' || name === 'roller'
        ? CREW[agent.loading ? 'bag' : 'hat']
        : name === 'firetruck'
          ? FIRE_CREW.reels
          : LOADS[name === 'truck' ? look : Math.floor(own * LOADS.length)];
    add(
      `${name}/${(way / ways) * 64}/${look}/${wake}/${stroke}${burning(lit)}${wreck ? wreck.end + dent : ''}${bare || ''}${half ?? ''}`,
      () => {
        const [angle, cell] = [(way / ways) * 2 * Math.PI, [wide, tall] as const];
        let plain = craftStamp(name, look, angle, cell, wake, stroke, bare ? TOW_FRAME : undefined);
        if (wreck) plain = crushed(plain, angle, cell, VEHICLES[name], wreck.end, dent!);
        if (half !== undefined) plain = flashing(plain, half, angle, cell);
        return lit ? lamped(plain, angle, tall / wide, lit) : plain;
      },
      x,
      y,
      paintOf(paint),
      accent,
      load || paintOf(TARPS[Math.floor(own * TARPS.length)]),
      wide + tall,
    );
  };

  /** What lies where the city works: on the ground's own characters, under all who move. */
  const works = (
    { lng, lat }: VisibleAgent,
    thing: WorksThing,
    x: number,
    y: number,
    id?: number,
  ) => {
    const { kind, amount = 1, stage, high = 0, gate } = thing;
    const site = kind === 'lot' || kind === 'building';
    const lies = !['cone', 'sack', 'mixer'].includes(kind);
    // From afar only what fills some of the street; from z17.5 on, all of it.
    if (wide > 2.85 && kind !== 'pit' && kind !== 'crane' && !site) return;
    flags |= CellBit.vehicle | CellBit.person | Flag.bare;
    const hole = kind === 'pothole';
    const left = kind === 'skid' || kind === 'shards';
    if (kind === 'lot' || kind === 'pit' || hole || left) flags |= Flag.lies;
    if (kind === 'lot' || stage === 'pit') flags |= Flag.beside;
    // A bag between two people who take it from each other isn't lost under them.
    if (kind === 'sack') {
      flags |= Flag.whole;
      nearer = 9;
    }
    if (kind === 'crane') {
      crane(thing, x, y, !frame.unpowered?.([lng, lat]));
      return;
    }
    // A heap grows all the time, and isn't drawn anew for each grain.
    const [length, width, much] = [thing.length, thing.width, amount].map(
      (of) => Math.ceil(of * 4) / 4,
    ) as [number, number, number];
    const before = count;
    // How full one is, and how far a building is, come in steps already.
    const step = site || hole ? amount : much;
    const [paint, accent, crown] =
      kind === 'building'
        ? buildingColors(thing)
        : [WORKS[kind], ...(left ? [SHARDS.red, SHARDS.amber] : [WORKS.hut, hole ? MUDDY : CREAM])];
    // Another of the bits catches the light now and then.
    const look = kind === 'shards' ? Math.floor(time * 0.7) & 3 : thing.look;
    // What is large has more ways to lie, and a long strip most of all, or its ends would leave the
    // lane. All but a site look the same from both ends.
    const ways = site ? 128 : length > 12 ? 256 : 32;
    const way = lies ? wayOf(ways) % (site ? ways : ways / 2) : 0;
    below = lies;
    const height = kind === 'building' ? high : (WORKS_TALL[kind] ?? 0) * amount;
    // A building's is as those of the mapped ones are.
    if (height > 0.1)
      casting = { height, length: thing.length, width: thing.width, dims: kind === 'building' };
    const key = lies
      ? `${kind}${way}/${length}/${width}/${step}/${stage}${high}${gate}${hole ? shapeOf(thing) : left ? look : ''}`
      : `${kind}${size}`;
    // On the way to another month it gets on with each frame, however much else is drawn anew.
    if (kind === 'building' && !sheet.slots.has(key)) fresh = Math.max(fresh, 1);
    add(
      key,
      () =>
        worksStamp(
          { ...thing, length, width, amount: step, ...(left && { look }) },
          size,
          (way / ways) * 2 * Math.PI,
          [wide, tall],
        ),
      x,
      y,
      paint!,
      accent!,
      crown!,
      lies ? wide + tall : 0,
      lies && id !== undefined ? `${kind}${id}` : '',
    );
    if (hole && time && count > before) stir(thing, x, y);
    below = false;
    nearer = 0;
  };
  /** How hard it rains on a place, with the visitor's own little clouds. */
  const rainAt = (x: number, y: number) =>
    (frame.weather.bursts ?? []).reduce((most, { at, radiusM, rain }) => {
      const [bx, by] = pxOf(...at);
      const under = Math.hypot(x - bx, y - by) * metersPerPx < radiusM;
      return under ? Math.max(most, rain) : most;
    }, frame.weather.rain);
  /** Water in the air, for when those it comes down on are laid out. */
  const flung: [flags: number, drop: readonly [string, number, number, number]][] = [];
  /** What moves in and out of the pothole just laid out: rings on its water, and what a wheel throws up. */
  const stir = (thing: WorksThing, x: number, y: number) => {
    const { look = 0, hit } = thing;
    const at = (count - 1) * STRIDE;
    const [stamp, col, row] = [drawn[count - 1]!, list[at]!, list[at + 1]!];
    const age = hit && (frame.clock.drawn ?? frame.clock.at) - hit.at;
    const since = age !== undefined && age >= 0 ? age : undefined;
    if (wide < SIZES[2])
      ringsOn(stamp, look, time, rainAt(x, y), since, (glyph, dx, dy, fades) =>
        mark(glyph, ...middleOf(col + dx, row + dy, 1, 1), mixed(RIPPLES.color, MUDDY, fades)),
      );
    if (!hit || since === undefined) return;
    below = false;
    flags &= ~Flag.lies;
    glides = gliding && GLIDES.vehicles;
    // It goes with the wheel, whichever way that went.
    const { way } = hit;
    const angle = Math.atan2(fy * way, fx * way);
    for (const [glyph, ahead, right, paint, up] of splashAt(thing, since, look, angle, wide)) {
      const drop = [
        glyph,
        x + (fx * ahead + rx * right) * way,
        y + (fy * ahead + ry * right) * way,
        mixed(...paint),
      ] as const;
      anchor = undefined;
      if (up) flung.push([flags, drop]);
      else mark(...drop);
    }
    glides = false;
  };
  /** A tower crane: its mast, the jib that swings over everything, what hangs from it, and its lamps if they are `powered`. */
  const crane = (
    { amount = 1, high = JIB.up, load }: WorksThing,
    x: number,
    y: number,
    powered: boolean,
  ) => {
    const { crane: paint, blocks } = WORKS;
    const [cols, rows] = [Math.abs(fx) / box[0], Math.abs(fy) / box[1]];
    const step = 1 / Math.max(cols, rows),
      level = cols >= rows;
    const hook = amount * JIB.out,
      [tall, off, from, by] = level ? [box[1], offset[1]!, y, fy] : [box[0], offset[0]!, x, fx];
    // Its shadow goes round over the ground with it, and that of its load comes nearer as it is let
    // down.
    const casts = (far: number, length: number, width: number, up: number) =>
      cast(
        { height: width, length, width, up },
        (x + fx * far + offset[0]!) / box[0],
        (y + fy * far + offset[1]!) / box[1],
        0,
        0,
      );
    casts((JIB.out - JIB.back) / 2, JIB.back + JIB.out, JIB.thick, JIB.up);
    if (load) casts(hook, 1.5, 1.5, high);
    /** Which row it is in there, or column. So it leans over bit by bit as it swings, not at once. */
    const lane = (i: number) => Math.round((from + by * i * step + off) / tall - 0.5);
    const rail = (i: number) =>
      lane(i) !== lane(i + 1) ? (fx * fy < 0 ? '/' : '\\') : level ? '=' : '|';
    /** `far` m along the jib from its mast, and characters beside it. */
    const put = (
      glyph: string,
      far: number,
      color: number,
      beside = 0,
      glows = false,
      rows = level,
    ) => {
      flags = (flags & (Flag.held | Flag.still)) | CellBit.bird;
      const [dx, dy] = rows ? [0, beside * box[1]] : [beside * box[0], 0];
      mark(glyph, x + fx * far + dx, y + fy * far + dy, color, glows);
    };
    const [back, out] = [Math.round(JIB.back / step), Math.round(JIB.out / step)];
    // Close up its two chords show, and the braces between them.
    const near = wide < 0.75,
      sides = near ? [-1, 0, 1] : [0];
    for (let i = -back; i <= out; i++)
      for (const beside of sides) {
        const brace = near ? (i & 1 ? '\\' : '/') : i & 1 ? 'X' : rail(i);
        // Its counterweights are at its short end.
        if (i < -back * 0.55) put('#', i * step, blocks, beside);
        else if (Math.abs(i) < sides.length / 2) put('#', i * step, paint, beside);
        else if (beside) put(rail(i), i * step, paint, beside);
        else put(brace, i * step, near ? mixed(paint, 0, 0.35) : paint);
      }
    // Its hook runs along it, with what hangs there sticking out on both sides, smaller on its way down.
    const glyph = high > JIB.up * 0.6 ? '#' : high > JIB.up * 0.25 ? '%' : ':';
    for (const beside of !load ? [] : near ? [-2, -1, 1, 2] : [-1, 1])
      put(glyph, hook, WORKS[load as keyof typeof WORKS], beside, false, false);
    put('0', hook, CREW.steel);
    if (!powered || frame.daylight >= 0.5) return;
    put('*', out * step, CREW.stop, 0, true);
    // The yard is lit from its mast.
    put('*', 0, 0xffe0a0, 0, true);
  };

  /** What a storm broke off a tree, drier by and by; its crown hides what hasn't come out from under it. */
  const limb = (agent: VisibleAgent, branch: FallenBranch, x: number, y: number) => {
    const { seed, withered } = branch;
    const dried = witheredIn(withered);
    course = courseOf(agent);
    const way = wayOf(32);
    course = undefined;
    // Everybody else goes over it.
    below = true;
    add(
      `branch${seed}/${way}/${dried}`,
      () => branchStamp(branch, (way / 32) * 2 * Math.PI, [wide, tall], dried),
      x,
      y,
      ...branchColors(withered),
      wide + tall,
    );
    below = false;
  };

  /** The light on a line truck's roof, which turns (storm/crew.ts), and the cones that are out round it. */
  const atWork = ({ lng, lat, cones }: VisibleAgent) => {
    const [x, y] = pxOf(lng, lat);
    const { lamp } = BOOM_COLORS;
    flags = CellBit.vehicle | held('traffic') | Flag.high;
    nearer = 2000;
    mark('*', x + fx * BOOM.lamp, y + fy * BOOM.lamp, lamp, true);
    nearer = 0;
    if (size > LAMPED) return;
    flags = CellBit.vehicle | CellBit.person | held('traffic');
    CONES.forEach(([along, across], i) => {
      if (cones![i]) mark('o', x + fx * along + rx * across, y + fy * along + ry * across, BOOM_COLORS.cone); // prettier-ignore
    });
  };
  /** Its boom, over whoever is on the street, and who works in its basket. */
  const boom = (agent: VisibleAgent, { to, works }: NonNullable<VisibleAgent['boom']>) => {
    const [x, y] = pxOf(agent.lng, agent.lat);
    const { arm, joint: hinge, basket, hat, vest } = BOOM_COLORS;
    const over = CellBit.vehicle | CellBit.person | held('traffic') | Flag.high;
    // It counts as a body, which people go under, and comes after all the others. It keeps to its
    // truck's own characters.
    body = true;
    const put = (glyph: string, px: number, py: number, color: number) => {
      flags = over;
      mark(glyph, px, py, color);
    };
    nearer = OVER_CARS;
    const [left, top] = [x + fx * BOOM.turns, y + fy * BOOM.turns];
    const [tipX, tipY] = pxOf(...to);
    const reach = [(tipX - left) / box[0], (tipY - top) / box[1]] as const;
    for (const { glyph, col, row, joint } of armMarks(reach, size))
      put(glyph, left + col * box[0], top + row * box[1], joint ? hinge : arm);
    // Bare, or its margin would cut the arm off it.
    flags = over | Flag.bare;
    nearer++;
    add(`basket${size}`, () => artStamp(BASKETS[size]!), tipX, tipY, basket, hat, vest);
    nearer = 0;
    if (!works || !time) return;
    for (const { glyph, col, row, color } of arcMarks(time, idOf(agent) ?? 0, BASKETS[size]!)) {
      flags = CellBit.bird;
      mark(glyph, tipX + col * box[0], tipY + row * box[1], color, true);
    }
  };

  /**
   * The sparks as two vehicles touch, and the steam from under a crushed hood, which goes with the wind:
   * over everyone, and in the characters of the one just laid out, or they would hide some beside them.
   */
  const bumped = (
    vehicle: CraftType,
    { end, since, steam = 0 }: Wreck,
    id: number,
    x: number,
    y: number,
  ) => {
    // Once for the two of them.
    if (end === 'tail' || !time || aloft || measured) return;
    const before = flags;
    const { length } = VEHICLES[vehicle];
    const cell = [wide, tall] as const;
    const put = (marks: readonly Colored[], ahead: number, glows: boolean) => {
      for (const { glyph, col, row, color } of marks) {
        flags = CellBit.bird;
        const from = count;
        mark(glyph, x + fx * ahead + col * box[0], y + fy * ahead + row * box[1], color, glows);
        if (!glows && count > from) vapor.push(from);
      }
    };
    body = false;
    put(burstMarks(since, id, cell), length / 2, true);
    if (steam && size <= LAMPED) {
      const way = [fx * metersPerPx, fy * metersPerPx] as const;
      const wind = frame.weather.wind ?? undefined;
      put(steamMarks(time, id, steam, cell, way, wind), length / 2 - VAPOR.hood, false);
    }
    flags = before;
  };

  /** Where a car is that a tow truck has, canvas px from where that is. */
  const loaded = ({ back, right }: Pick<Towed, 'back' | 'right'>, x: number, y: number) =>
    [x - fx * back + rx * right, y - fy * back + ry * right] as const;
  /**
   * What a tow truck has behind its cab: its bed while that is off the frame, the cable from the winch,
   * and the car it takes away, which looks as it did on the street. They are where they are, however the
   * truck's drawing had to be turned, or the car would jump as it is hooked on; but they lie as that does.
   */
  const towing = (
    agent: VisibleAgent,
    { bed, hook, winds, load }: Towing,
    first: number,
    x: number,
    y: number,
  ) => {
    const { lng, lat } = agent;
    const on = flags | Flag.bare;
    const by = (back: number, right = 0) => loaded({ back, right }, x, y);
    // Its marks lie on its bed, and beyond that on the street, where whoever is there is over them.
    const put = (glyph: string, px: number, py: number, color: number, onBed = true) => {
      flags = on;
      body = onBed;
      mark(glyph, px, py, color);
    };
    /** All of this goes with the truck, if that is on the screen: up in the hand, and over people. */
    const goes = () => (riding = count > first);
    if (aloft) carried = lifted;
    const middle = by(bedAt(bed));
    if (anchor) {
      // The car keeps its place on the bed as that slides, and doesn't step when the bed doesn't.
      const [left, top, col, row] = anchor;
      const [u, v] = [(middle[0] - x) / box[0], (middle[1] - y) / box[1]];
      anchor = [left + u, top + v, col + Math.round(u + TIE), row + Math.round(v + TIE)];
    }
    flags = on;
    if (bed) {
      const { length, width } = BED;
      const angle = drawnAt;
      goes();
      casting = { height: 0.3, length, width, up: highAt(bedAt(bed), bed) };
      add(
        `bed/${angle}`,
        () => craftStamp('towtruck', 0, angle, [wide, tall], false, 0, BED),
        ...middle,
        ...([paintOf(agent.paint), CREAM, CREAM] as const),
        wide + tall,
      );
    }
    goes();
    const winch = by(winchAt(bed));
    if (size < 3 && winds) put('%#'[Math.floor(time * 3) & 1]!, ...winch, TOW_COLORS.winch);
    if (hook) {
      const [px, py] = by(hook.back, hook.right);
      const marks = cableMarks((px - winch[0]) / box[0], (py - winch[1]) / box[1]);
      const ends = Math.hypot(
        ...by(bedAt(bed) + BED.length / 2).map((at, i) => at - winch[i as 0 | 1]),
      );
      for (const { glyph, col, row } of marks.slice(1))
        put(
          glyph,
          winch[0] + col * box[0],
          winch[1] + row * box[1],
          TOW_COLORS.cable,
          Math.hypot(col * box[0], row * box[1]) < ends,
        );
    }
    if (load) {
      const { vehicle, paint, look: drawSeed, lamps, wreck, back, turn } = load;
      body = true;
      flags = on;
      // No shadow would do for one that lies right on the street.
      raised = Math.max(0.01, highAt(back, bed));
      course = undefined;
      const at = loaded(load, x, y);
      turnTo(drawnAt + turn);
      goes();
      craft(
        { kind: 'vehicle', lng, lat, flap: 0, vehicle, paint, drawSeed, lamps, wreck },
        vehicle,
        ...at,
      );
      raised = 0;
      if (wreck) bumped(vehicle, wreck, drawSeed ?? 0, ...at);
    }
    riding = false;
    carried = undefined;
  };
  /** What its rear wheels throw back off a wet street: a drop or two that come and go. */
  const spray = (agent: VisibleAgent, name: CraftType, x: number, y: number, speed: number) => {
    const { length, width } = VEHICLES[name];
    const own = ownOf(idOf(agent), 23);
    // Two drops a wheel, or in all behind one that is only a character or two across.
    for (let i = 0; i < (width > wide + tall ? 4 : 2); i++) {
      const side = width > wide + tall ? (i & 1) * 2 - 1 : 0;
      const beat = time * SPRAY.rate + own * 97 + i * 0.37 + (i >> 1) * 0.13;
      const flown = (beat % 1) / SPRAY.share;
      if (flown >= 1) continue;
      const back = length / 2 + wide * 0.6 + flown * speed * SPRAY.reach;
      const out = side * width * 0.35;
      const drop = SPRAY.drops[Math.floor(flown * SPRAY.drops.length)]!;
      mark(drop, x - fx * back + rx * out, y - fy * back + ry * out, SPRAY.color);
    }
  };
  /** What it does to the flood it goes or stands in. */
  const wade = (agent: VisibleAgent, name: CraftType, deep: number, x: number, y: number) => {
    const id = idOf(agent);
    const { lng, lat, lamps } = agent;
    const hull = agent.rescue ? hullOf(Math.atan2(fy, fx), [wide, tall]) : VEHICLES[name];
    if (size <= WADING.hint && id !== undefined)
      float(wash.drives({ id, lng, lat, deep, ahead: looks() }, hull, size > WADING.whole), x, y);
    if (lamps?.kind !== 'hazard' || !lamps.on) return;
    const [ahead, right] = [[fx / box[0], fy / box[1]] as const, [rx / box[0], ry / box[1]] as const]; // prettier-ignore
    float(hazardGlints(VEHICLES[name], ahead, right, { size, night: frame.daylight < 0.5, time }), x, y, true); // prettier-ignore
  };
  /** The smoke a locomotive leaves over its train: it stays where that was, but for what the wind does. */
  const plume = (agent: VisibleAgent) => {
    const { lng, lat, ahead = [lng, lat], speed = 0 } = agent;
    face(agent);
    const { dir, strength } = frame.weather.wind ?? { dir: [0, 0], strength: 0 };
    const id = idOf(agent),
      own = ownOf(id, 24);
    const [east, north] = [ahead[0] - lng, ahead[1] - lat];
    const now: Stack = [time, lng - east * PLUME.stack, lat - north * PLUME.stack];
    let trail = id === undefined ? undefined : trails.get(id);
    if (!trail || (trail.stacks.at(-1)?.[0] ?? 0) > time) trail = { stacks: [], frame: frames };
    trail.frame = frames;
    if (id !== undefined) trails.set(id, trail);
    const { stacks } = trail;
    while (stacks.length && stacks[0]![0] < time - PLUME.life - 1) stacks.shift();
    /** Where its stack was at a time; from before it was first seen, straight behind it. */
    const stackAt = (then: number) => {
      let next = now;
      for (let i = stacks.length - 1; i >= 0; i--) {
        const one = stacks[i]!;
        if (one[0] <= then) {
          const share = (then - one[0]) / (next[0] - one[0] || 1);
          return pxOf(one[1] + (next[1] - one[1]) * share, one[2] + (next[2] - one[2]) * share);
        }
        next = one;
      }
      const far = (next[0] - then) * speed;
      return pxOf(next[1] - east * far, next[2] - north * far);
    };
    for (let i = 0; i < PLUME.puffs; i++) {
      const turn = time / PLUME.life + own + (i + 0.7 * ownOf(id, 60 + i)) / PLUME.puffs;
      const age = turn % 1;
      const [x, y] = stackAt(time - age * PLUME.life);
      // Each a little to one side as it goes, or they are beads on a string.
      const out =
        (ownOf(id, 80 + i + PLUME.puffs * (Math.floor(turn) % 64)) - 0.5) * PLUME.spread * age;
      const blown = (age * PLUME.life * PLUME.drift * strength) / metersPerPx;
      smoke(
        x + rx * out + dir[0] * blown,
        y + ry * out + dir[1] * blown,
        age,
        ...SMOKES[0],
        true,
        true,
      );
    }
    if (time >= (stacks.at(-1)?.[0] ?? 0) + PLUME.every) stacks.push(now);
  };

  /** The ground round a lamp: it lies on the map's own characters, under everybody. */
  const lamplight = (
    x: number,
    y: number,
    glow: number,
    { reach, least, colors }: typeof LAMPLIGHT | typeof WANDLIGHT = LAMPLIGHT,
  ) => {
    const [cols, rows] = [wide, tall].map(
      (size, i) => Math.max(least[i]!, Math.round((2 * reach) / size)) | 1,
    ) as [number, number];
    const before = [flags, standing, glides] as const;
    flags = CellBit.person | CellBit.vehicle | Flag.bare | (flags & Flag.held);
    standing = below = flat = true;
    glides = false;
    const [near, far] = colors.map((color) => mixed(0, color, glow));
    add(`pool${cols}x${rows}`, () => pool(cols, rows), x, y, near!, far!, far!);
    [flags, standing, glides] = before;
    below = flat = false;
  };
  /** The road in headlights that blink: it lies on the map's own characters as well. */
  const glare = (name: CraftType, x: number, y: number) => {
    const { length, width } = VEHICLES[name];
    const way = Math.round(heading() * GLARES) % GLARES,
      middle = (length + GLARE.length) / 2;
    const before = [flags, standing, glides] as const;
    flags = CellBit.vehicle | Flag.bare | (flags & Flag.held);
    standing = below = flat = true;
    glides = false;
    add(
      `glare${name}${way}`,
      () => glareStamp((way / GLARES) * 2 * Math.PI, width, [wide, tall]),
      x + fx * middle,
      y + fy * middle,
      GLARING[0],
      GLARING[1],
      GLARING[1],
      wide + tall,
    );
    [flags, standing, glides] = before;
    below = flat = false;
  };
  /** What rises from a vendor's buckets or basket, and goes with the wind. */
  const steam = (agent: VisibleAgent, x: number, y: number) => {
    const { prop, stand } = agent.peddler!;
    const { dir, strength } = frame.weather.wind ?? { dir: [1, 0], strength: 0 };
    const [cols, rows] = STEAM.from[size]!;
    const far = Math.hypot(fx, fy) || 1;
    const reach = (x: number, y: number) =>
      Math.min((cols * wide * far) / Math.abs(x), (rows * tall * far) / Math.abs(y));
    const [right, ahead] = [reach(rx, ry), stand?.ready && prop !== 'basket' ? reach(fx, fy) : 0];
    const wisps = STEAM.wisps[+!!stand?.ready]!;
    const before = flags;
    for (const side of prop === 'basket' ? [1] : [-1, 1])
      for (let i = 0; i < wisps; i++) {
        const turn = time / STEAM.life + ownOf(idOf(agent), 41 + side) + i / wisps;
        const age = turn % 1;
        const out = age * (STEAM.drift[0] + STEAM.drift[1] * Math.min(1, strength)) * box[0];
        // It wavers as it goes, each its own way.
        const aside = Math.sin(5 * age + 6 * sample(i, Math.floor(turn), 29)) * age * box[0];
        mark(
          STEAM.marks[Math.floor(age * STEAM.marks.length)]!,
          x + rx * right * side + fx * ahead + dir[0] * out - dir[1] * aside,
          y + ry * right * side + fy * ahead + dir[1] * out + dir[0] * aside,
          mixed(...STEAM.colors, age),
        );
      }
    flags = before;
  };

  const one = (agent: VisibleAgent) => {
    // A street vendor, or a child with a kite, who would be a mark among others is larger, to be told
    // from afar, and the kite itself is large from everywhere.
    const own = (holder = size);
    if (own > 1 && agent.kite) size = 1;
    else if (own > 2 && agent.kiting) size = 2;
    // What an enforcer's hands say has to be read from wherever the jam is.
    else if (own > 2 && wide < SIGNS.far && isEnforcer(agent)) size = 2;
    else if (own > 2 && agent.peddler) size = own - 1;
    lay(agent);
    size = own;
  };
  const lay = (agent: VisibleAgent) => {
    const { vehicle, kind, peddler } = agent;
    long = shadowOf(agent);
    owner = agent.inspectionId ?? -1;
    flags = held(lifeFocusOf(agent)) | (aloft ? CellBit.bird : 0);
    // One with its beacon on only stands there: its crew is at work, and its lamps are its own.
    if (agent.works || agent.branch || (agent.parked && !agent.beacon)) flags |= Flag.still;
    body = false;
    // A stall stays where it is as well, with its vendor, and so does an animal in its mud.
    const stuck = agent.bathes !== undefined && kind !== 'boat';
    standing =
      !aloft &&
      !!(
        isPut(agent) ||
        agent.eventFootprint ||
        (agent.line?.layer && !agent.line.layer.string) ||
        vehicle === 'cart' ||
        stuck
      );
    glides = gliding && !standing && GLIDES[gliderOf(agent)];
    followed =
      agent.inspectionId !== undefined && agent.inspectionId === frame.followed?.inspectionId;
    // A boat's crew is laid out right after it, and keeps to its seats.
    if (!agent.aboard) anchor = undefined;
    const swung = aloft || agent.dizzy ? Math.floor((aloft?.age ?? time) * SWING) : 0;
    // On foot they turn round and round, on wheels it only rocks.
    spin = vehicle ? WOBBLE[swung & 3]! : swung;
    if (agent.line) {
      flags |= agent.line.layer?.bit ?? CellBit.boat;
      if (agent.line.layer?.string) kiteString(agent.line);
      else {
        // Its ends are under the boats it is tied to.
        below = true;
        line(agent.line);
        below = false;
      }
      return;
    }
    let [x, y] = pxOf(agent.lng, agent.lat);
    face(agent);
    if (agent.bump) {
      // The body leans back as its front wheels go up, and then forward.
      const lean = (agent.bump[1] - agent.bump[0]) * BUMP.leans;
      x += fx * lean;
      y += fy * lean;
    }
    if (agent.works) {
      glides = false;
      works(agent, agent.works, x, y, idOf(agent));
      return;
    }
    const paint = paintOf(agent.paint);
    if (isAloft(agent)) {
      const { afoot, pose } = agent.bird ?? {};
      flags |= agent.drawn && afoot && pose === BirdPose.perched ? CellBit.person : CellBit.bird;
      if (agent.kite) kite(agent.kite, x, y, paint);
      else if (agent.drawn) parts(agent, agent.drawn, x, y);
      else birdLook(agent, x, y);
      return;
    }
    if (agent.branch) {
      // On the road or beside it, as people are; a crown hides only what is under it. Not a
      // vehicle's bit: its leaves don't shine like glass.
      flags |= CellBit.person;
      limb(agent, agent.branch, x, y);
      return;
    }
    // Whoever is aboard has the boat right around them.
    flags |= agent.aboard
      ? CellBit.boat | Flag.bare
      : kind === 'boat'
        ? CellBit.boat
        : CellBit.person;
    if (agent.candle) flags |= Flag.candle;
    if (agent.drawn) {
      parts(agent, agent.drawn, x, y);
      return;
    }
    if (agent.eventFootprint) {
      const { length, width } = agent.eventFootprint;
      const cols = Math.round((Math.abs(fx) * length + Math.abs(rx) * width) / box[0]) || 1;
      const rows = Math.round((Math.abs(fy) * length + Math.abs(ry) * width) / box[1]) || 1;
      const { glyph } = agent;
      const now = Math.floor(time * 1.5) % 3;
      casting = { height: glyph === ProcessionGlyph.canopy ? TALL.canopy : TALL.stage };
      add(
        `${cols}x${rows}${glyph}${now}`,
        () => stage(cols, rows, glyph, now),
        x,
        y,
        paint,
        CREAM,
        FLOWERS,
      );
      return;
    }
    if (vehicle) {
      const terrain = flags,
        before = count;
      course = courseOf(agent);
      const { lamps, parking } = agent;
      squeezes = !agent.parked && (parking === 'turns' || parking === 'backs');
      const stays = isPut(agent) || agent.wreck || agent.tow;
      const alarm =
        lamps?.kind === 'hazard'
          ? stays && size <= LAMPED && lamps.on
          : agent.parked && lamps?.kind === 'reverse';
      // It finds its room as if its lamps were off, or it and its neighbors would move each time they
      // go on, and whoever stands beside it would be gone; and then they shine over all of them.
      // All of a stall is under its tarp, once that is out.
      if (agent.tarp?.open !== 1)
        craft(alarm ? { ...agent, lamps: undefined } : agent, vehicle, x, y);
      if (kind === 'vehicle' && !aloft && count > before && (glides || agent.parked)) {
        const far = Math.hypot(fx, fy) || 1;
        const at = before * STRIDE;
        vehicles.push(before);
        abreast.push({
          stamp: drawn[before]!,
          x: list[at]! * box[0],
          y: list[at + 1]! * box[1],
          way: [fx / far, fy / far],
          reach: (far * VEHICLES[vehicle].length) / 2,
          stands: !glides,
        });
      }
      if (alarm && count > before) {
        flags = terrain | Flag.bare;
        alarmed = true;
        craft(agent, vehicle, x, y);
        alarmed = false;
      }
      flags = terrain;
      body = squeezes = false;
      course = undefined;
      if (agent.wreck) bumped(vehicle, agent.wreck, idOf(agent) ?? 0, x, y);
      if (agent.tow) {
        flags = terrain | CellBit.vehicle;
        body = true;
        towing(agent, agent.tow, before, x, y);
        face(agent);
        flags = terrain;
        body = false;
      }
      if (agent.cones) {
        body = true;
        atWork(agent);
        flags = terrain;
        body = false;
      }
      if (agent.boom) {
        boom(agent, agent.boom);
        flags = terrain;
        body = false;
      }
      if (count > before && !agent.parked && size <= LAMPED && flashLit(agent.flash))
        glare(vehicle, x, y);
      if (kind === 'vehicle' && time) {
        const deep = depthOf(agent);
        flags = CellBit.vehicle | held('traffic') | (flags & Flag.still);
        if (wades(deep)) wade(agent, vehicle, deep, x, y);
        // Drops would be as large as itself behind one that is hardly a character.
        else if (
          agent.speed &&
          !frame.weather.waterFeatures &&
          VEHICLES[vehicle].length >= 2 * wide
        )
          spray(agent, vehicle, x, y, agent.speed);
        flags = terrain;
      }
      if (agent.tarp) tarp(agent, agent.tarp, x, y, count > before);
      if (agent.people) people(agent, x, y, true);
      return;
    }
    flags |= Flag.whole;
    if (peddler?.lamp && !aloft && wide < SIZES[3]) lamplight(x, y, peddler.lamp);
    if (agent.wand && !aloft && wide < SIGNS.far) {
      // Under the wand where they hold it out, and else round their feet, wherever their arms are.
      const ahead = agent.work === 'halt' ? Math.max(WAND.ahead, 1.5 * tall) : 0;
      lamplight(x + fx * ahead, y + fy * ahead, 1, WANDLIGHT);
    }
    if (peddler && isPeddlerCart(peddler.prop)) {
      const far = Math.hypot(fx, fy) || 1;
      const least = peddlerCartOffset(peddler.prop);
      const ahead = ([cols, rows]: readonly [number, number]) => {
        const by = Math.max(
          least,
          Math.min((cols * wide * far) / Math.abs(fx), (rows * tall * far) / Math.abs(fy)),
        );
        return [x + fx * by, y + fy * by] as const;
      };
      body = true;
      casting = { height: VEHICLES[peddler.prop].height };
      figure(peddler.prop, 0, ...ahead(CART_ROOM[size]!), paint, MANGO, 0, SERVED.cone[1]);
      if (peddler.parasol > 0.5) {
        flags |= Flag.bare | Flag.high;
        riding = true;
        const [cloth, between] = PARASOL.colors[Math.floor(ownOf(idOf(agent), 27) * PARASOL.colors.length)]!; // prettier-ignore
        const before = count;
        casting = { height: TALL.thin, up: TALL.parasol };
        figure('parasol', beat(agent, RATES.parasol), ...ahead(PARASOL.room[size]!), cloth, between); // prettier-ignore
        if (count > before && agent.inspectionId !== undefined) {
          const [col, row, , , cols, rows] = list.subarray(before * STRIDE);
          // Without the margin, but for half a character.
          const reach = [((cols! - 1) / 2) * box[0], ((rows! - 1) / 2) * box[1]] as const;
          parasols.set(agent.inspectionId, { at: middleOf(col!, row!, cols!, rows!), reach });
        }
        riding = false;
        flags &= ~(Flag.bare | Flag.high);
      }
      body = false;
    }
    const prop = PROPS[agent.glyph ?? ''] ?? (agent.prop === 'ball' && 'ball');
    if (prop) figure(prop, beat(agent, RATES[prop]), x, y, paint, CREAM, 0, FLOWERS);
    else if (kind === 'dog' || kind === 'cat') pet(agent, kind, x, y);
    else if (agent.fowl) fowlLook(agent, agent.fowl, x, y);
    else if (agent.kite) kite(agent.kite, x, y, paint);
    else {
      const id = agent.inspectionId ?? agent.drawSeed,
        from = count;
      people(agent, x, y);
      if (agent.stays && !measured && id !== undefined && glides && count > from) folk.push({ id, from, end: count }); // prettier-ignore
    }
    if (agent.dropped) {
      const [scoop, ...colors] = SERVED.cone;
      const of = Math.floor(ownOf(whoIs(agent, agent.people![0]!, 0), 8) * colors.length);
      // It lies on the ground, whoever dropped it walks on.
      standing = true;
      glides = false;
      mark(scoop[0]!, ...pxOf(...agent.dropped), colors[of]!);
    }
    if (peddler?.steams && time && !aloft && wide < SIZES[2]) steam(agent, x, y);
  };
  /** Brackets round whom the camera follows, clear of what is drawn of them. */
  const bracket = (agent: VisibleAgent) => {
    // Laid out once more, for its size only: without the drops its wheels throw up, a hat ahead, or
    // the light and the steam round a vendor; and as if it drove, for its bay is taken: by itself.
    const [from, sunny] = [count, shines];
    shines = false;
    const peddler = agent.peddler && { ...agent.peddler, lamp: 0, steams: undefined };
    measured = true;
    one({
      ...agent,
      peddler,
      parked: false,
      speed: 0,
      hat: undefined,
      dropped: undefined,
      soaked: 0,
    });
    measured = false;
    shines = sunny;
    let left = Infinity,
      right = -Infinity;
    for (let at = from * STRIDE; at < count * STRIDE; at += STRIDE) {
      left = Math.min(left, list[at]!);
      right = Math.max(right, list[at]! + list[at + 4]!);
    }
    count = from;
    if (left > right) return;
    const y = pxOf(agent.lng, agent.lat)[1];
    flags = agent.kind === 'bird' ? CellBit.bird : CellBit.person | Flag.whole;
    mark('[', (left - 0.5) * box[0] - offset[0]!, y, FOLLOWED);
    mark(']', (right + 0.5) * box[0] - offset[0]!, y, FOLLOWED);
  };
  /** What answers the visitor's clicks: right on the ground, or `over` everyone. */
  const touched = (over: boolean) => {
    long = 0;
    owner = -1;
    for (const touch of frame.touches ?? []) {
      if (!touch.draw || (touch.layer === 'over') !== over) continue;
      const foot = pxOf(...touch.at);
      const [x, y] = seenAt(frame.tilt, foot, touch.high);
      const on = LAID[touch.layer];
      const at = (across: number, down: number) =>
        [x + across * box[0], y + down * box[1]] as const;
      const slides = !!touch.glides && gliding && GLIDES.touches;
      // They are part of the ground, or lie over whoever moves; but for those that go somewhere, only
      // their birds glide.
      body = followed = false;
      below = !!touch.under;
      mingles = !!touch.mingles;
      anchor = undefined;
      const lie = () => {
        flags = on;
        glides = slides;
        standing = !over && !slides;
        flat = standing && below;
      };
      touch.draw({
        age: touch.age,
        wide,
        tall,
        night: 1 - frame.daylight,
        mark(glyph, across, down, color, glows) {
          lie();
          if (touch.glides === 'apart') anchor = undefined;
          mark(glyph, ...at(across, down), color, glows);
        },
        art({ key, art, bare }, across, down, [paint, accent = paint, crown = paint]) {
          lie();
          if (bare) flags |= Flag.bare;
          add(`art/${key}`, () => artStamp(art()), ...at(across, down), paint, accent, crown);
        },
        bird(across, down, [east, south], wings) {
          flags = CellBit.bird;
          glides = gliding && GLIDES.birds;
          const theirs = anchor;
          anchor = undefined;
          [fx, fy] = [east / metersPerPx, south / metersPerPx];
          const maya = BIRD_SPECIES_ORDER.indexOf('maya') * 6;
          const paints = [vivid(feathers, maya), vivid(feathers, maya + 3)] as const;
          figure('maya', WINGS[wings & 3]!, ...at(across, down), ...paints);
          anchor = theirs;
        },
      });
    }
    below = flat = mingles = false;
  };
  const stars = (agent: VisibleAgent) => {
    if (wide > TINY.foot) return;
    const [x, y] = pxOf(agent.lng, agent.lat);
    const wider = agent.vehicle ? 1.5 : 1;
    const [cols, rows] = STARS.round[size]!;
    body = standing = followed = false;
    glides = gliding && GLIDES[gliderOf(agent)];
    STARS.marks.forEach((star, i) => {
      const turn = 2 * Math.PI * (time * STARS.turns + i / STARS.marks.length);
      const [across, down] = [Math.cos(turn) * cols * wider, Math.sin(turn) * rows * wider];
      flags = CellBit.bird;
      anchor = undefined;
      mark(star, x + across * box[0], y + down * box[1], STARS.color, true);
    });
  };
  /** Until they are down again, the one in the hand is drawn from there, and not where the frame has them. */
  const isCarried = ({ inspectionId }: VisibleAgent) =>
    !!frame.carried && inspectionId === frame.carried.id;
  /** Whoever the visitor carries, over everything, and under them the shadow where they would land. */
  const inHand = (look: CarriedLook) => {
    const { agent } = look;
    const [x, y] = pxOf(agent.lng, agent.lat);
    const cols =
      (agent.vehicle ? SHADOW.wheels : SHADOW.foot)[size]! +
      ((agent.people?.length ?? 1) - 1) * SHADOW.more[size]!;
    const rows = size ? 1 : 2;
    flags = CellBit.bird | Flag.bare;
    body = standing = followed = false;
    glides = gliding && GLIDES[gliderOf(agent)];
    anchor = undefined;
    // Its first row is where they stand.
    const down = y + ((rows - 1) / 2) * box[1];
    add(`shadow${cols}/${rows}`, () => shadow(cols, rows), x, down, SHADE, SHADE, SHADE);
    aloft = look;
    one(agent);
    aloft = undefined;
  };
  /**
   * In the visitor's flashlight water glitters, whatever stands there has its shadow on the ground, and
   * a vehicle shines at the back while the light is behind it.
   */
  const inLight = (light: NonNullable<DrawingFrame['light']>) => {
    const all = count;
    const casts = (stander: Stander) =>
      shade(light, stander, frame, (col, row, cols) => {
        const [x, y] = middleOf(col, row, cols, 1);
        flags = CellBit.person | CellBit.vehicle | CellBit.boat | Flag.bare;
        add(`unlit${cols}`, () => unlit(cols), x, y, 0, 0, 0);
      });
    body = glides = followed = false;
    below = flat = standing = true;
    glints(light, frame, time, (glyph, col, row) => {
      flags = CellBit.boat;
      mark(glyph, ...middleOf(col, row, 1, 1), GLINT, true);
    });
    const [lx, ly] = light.at;
    const under = [lng0 + (lx - origin[0]) / east, lat0 + (ly - origin[1]) / south] as const;
    treesNear(frame.layers.tiles, under, light.reach * metersPerPx, (at, radius) =>
      casts({ at: pxOf(...at), reach: () => radius / metersPerPx, long: CROWN }),
    );
    if (poles && wide <= FITS.standing)
      for (const fixture of frame.fixtures) {
        const foot = footOf(fixture, frame.clock);
        if (foot)
          casts({ at: pxOf(...foot), reach: () => POLE.thick / metersPerPx, long: POLE.long });
      }
    for (let one = 0; one < all; one++)
      if (longs[one]) {
        const { cols, rows } = drawn[one]!;
        const at = middleOf(list[one * STRIDE]!, list[one * STRIDE + 1]!, cols, rows);
        casts({ at, reach: reachOf(drawn[one]!, box), long: longs[one]! });
      }
    below = flat = false;
    body = true;
    for (let one = 0; one < all; one++) {
      if (!solid[one] || !longs[one]) continue;
      const { cols, rows, cells } = drawn[one]!;
      const [col, row] = [list[one * STRIDE]!, list[one * STRIDE + 1]!];
      const [mx, my] = middleOf(col, row, cols, rows);
      for (let i = 0; i < cols * rows; i++) {
        if ((cells[i * 2 + 1]! & ~1) !== Role.tail) continue;
        const [x, y] = middleOf(col + (i % cols), row + Math.floor(i / cols), 1, 1);
        const [dx, dy] = [light.at[0] - x, light.at[1] - y];
        if (dx * (x - mx) + dy * (y - my) < 0 || Math.hypot(dx, dy) > light.reach) continue;
        // Right where that is, whichever way the vehicle has been rounded.
        standing = stands[one]!;
        glides = gliding && GLIDES.vehicles && !standing;
        anchor = [col, row, col, row];
        flags = CellBit.person | CellBit.vehicle;
        mark('*', x, y, REFLECTOR, true);
      }
    }
    body = glides = standing = false;
  };
  if (taken.length < slots[0] * slots[1]) taken = new Uint8Array(slots[0] * slots[1]);
  forget();
  taken.fill(0);
  if (time && frame.flooded) {
    wash.begin(time, {
      degrees: [1 / (east * metersPerPx), 1 / (south * metersPerPx)],
      cell: [box[0] * metersPerPx, box[1] * metersPerPx],
    });
    // First, so that whatever goes, stands or floats there is over them.
    glides = gliding && GLIDES.touches;
    below = true;
    const { flooded } = frame;
    wash.each((glyph, lng, lat, color) => {
      // It runs up no shore, and over no kerb that is out of the water.
      const deep = flooded(lng, lat);
      if (deep <= 0) return;
      flags = deep > FLOOD.kerb ? LAID.flood : CellBit.vehicle;
      anchor = undefined;
      mark(glyph, ...pxOf(lng, lat), color);
    });
    glides = below = false;
  } else wash.clear();
  // Always in the same order, or who gives way to whom would change as the map pans. One with its
  // beacon on gives way to nobody.
  frame.agents
    .filter((agent) => isPut(agent) && wide <= TINY.parked)
    .sort((a, b) => +!!b.beacon - +!!a.beacon || (a.inspectionId ?? 0) - (b.inspectionId ?? 0))
    .forEach(one);
  again(count, slots);
  const afoot = (agent: VisibleAgent) => !['vehicle', 'boat', 'train'].includes(agent.kind);
  for (const agent of frame.agents)
    if (
      !isPut(agent) &&
      !isAloft(agent) &&
      (wide <= TINY.foot || agent.event || !afoot(agent)) &&
      !isCarried(agent) &&
      !((agent.event || agent.eventGround) && frame.staged?.(agent))
    )
      one(agent);

  // Nothing from here on belongs to the one before it.
  owner = -1;
  if (time && frame.weather.waterFeatures) {
    // It lies on the ground, under everybody, and beside the road where a puddle was thrown there.
    long = 0;
    body = glides = followed = false;
    below = flat = standing = true;
    flags = CellBit.vehicle | CellBit.person | held('traffic');
    layTrails(frame, { lng: lng0, lat: lat0, x: origin[0], y: origin[1], east, south }, mark);
    below = flat = standing = false;
  }

  body = standing = followed = false;
  glides = gliding && GLIDES.vehicles;
  tied = OVER_ALL;
  for (const [as, drop] of flung) {
    [flags, anchor] = [as, undefined];
    mark(...drop);
  }
  tied = undefined;
  glides = false;
  // The smoke of what is close enough to have a tailpipe, and of fires in the fields.
  for (let at = 0; at + PUFF_STRIDE <= puffs.length; at += PUFF_STRIDE) {
    if (size > LAMPED && puffs[at] !== -1) continue;
    const look = puffs[at + 4]!;
    const [fresh, thin] = SMOKES[look % PUFF_KINDS.length]!;
    smoke(
      ...pxOf(puffs[at + 1]!, puffs[at + 2]!),
      puffs[at + 3]!,
      fresh,
      thin,
      look >= PUFF_KINDS.length,
    );
  }

  // Over the whole train, which is laid out by now.
  if (time && size <= LAMPED)
    for (const agent of frame.agents)
      if (agent.vehicle === 'locomotive' && agent.speed !== undefined) plume(agent);

  // Whoever was laid out last may be dizzy.
  spin = 0;
  const { followed: leader } = frame;
  if (leader && leader.kind !== 'bird' && !isCarried(leader)) bracket(leader);
  touched(false);
  // Under the birds: some take off right where the leaves fall.
  touched(true);
  for (const agent of frame.agents)
    if (isAloft(agent)) {
      if (wide <= TINY.foot || !isKite(agent)) one(agent);
    } else if (agent.dizzy && !isCarried(agent)) stars(agent);
  if (leader?.kind === 'bird') bracket(leader);
  if (frame.carried) inHand(frame.carried);
  if (frame.light && frame.light.strength >= 0.5) inLight(frame.light);
  if (gliding) stepAside(box, time);
  return !late;
}

/**
 * Moves the vehicles that are beside each other apart, with all that goes with them, so both are
 * whole (beside.ts). They part and close up bit by bit, on whole px as whoever glides.
 */
function stepAside(box: readonly [number, number], time: number) {
  const by = asides(abreast, box);
  /** How far one is moved by now, on its way to where it is to be. */
  const eased = (id: number, x: number, y: number): Aside | undefined => {
    let now = moved.get(id);
    if (!now) {
      if (!x && !y) return;
      moved.set(id, (now = { x, y, time, frame: frames }));
    }
    // Whoever has just come into view is where it should be, and so is everybody where nothing moves.
    const seconds = now.frame < frames - 1 || !time ? Infinity : Math.max(0, time - now.time);
    const share = seconds === Infinity ? 1 : 1 - Math.exp(-seconds / BESIDE.seconds);
    now.x += (x - now.x) * share;
    now.y += (y - now.y) * share;
    now.time = time;
    now.frame = frames;
    if (x || y || Math.hypot(now.x, now.y) >= 0.5) return now;
    moved.delete(id);
    return;
  };
  const shift = (one: number, aside: Aside) => {
    const [x, y] = [Math.round(aside.x) / box[0], Math.round(aside.y) / box[1]];
    list[one * STRIDE]! += x;
    list[one * STRIDE + 1]! += y;
    casters.shift(one, x, y);
  };
  const at = new Map<number, Aside>();
  for (const [i, one] of vehicles.entries()) {
    const owner = owners[one]!;
    if (owner < 0 || abreast[i]!.stands) continue;
    const now = eased(owner, by[i * 2]!, by[i * 2 + 1]!);
    if (now) at.set(owner, now);
    abreast[i]!.x += now ? Math.round(now.x) : 0;
    abreast[i]!.y += now ? Math.round(now.y) : 0;
  }
  if (at.size)
    for (let one = 0; one < count; one++) {
      const aside = at.get(owners[one]!);
      if (aside) shift(one, aside);
    }
  for (const { id, from, end } of folk) {
    const place = from * STRIDE;
    const who = { stamp: drawn[from]!, x: list[place]! * box[0], y: list[place + 1]! * box[1] };
    const now = eased(id, ...stepOut(who, abreast, box));
    for (let one = from; now && one < end; one++) shift(one, now);
  }
}

/** What light someone up in the air takes: `cols` wide, round at its ends. */
const shadow = (cols: number, rows: number): Stamp =>
  artStamp(
    ['.', "'"].slice(0, rows).map((end) => {
      const line = cols > 2 ? end + ':'.repeat(cols - 2) + end : end.repeat(cols);
      return [line, 'p'.repeat(cols)];
    }),
  );

/** Ground in the light of a lamp at its middle, the brighter the nearer (`Role.pool`). */
const pool = (cols: number, rows: number): Stamp =>
  artStamp(
    Array.from({ length: rows }, (_, row) => {
      const near = Array.from(
        { length: cols },
        (_, col) => 1 - Math.hypot((2 * col + 1) / cols - 1, (2 * row + 1) / rows - 1),
      );
      return [
        near.map((at) => LETTERS[Math.max(0, Math.min(9, Math.floor(10 * at)))]).join(''),
        near.map((at) => (at > 0 ? 'o' : ' ')).join(''),
      ];
    }),
  );

/** The same in a cone ahead of a vehicle `width` m wide, whose lamps are at the middle of its near end. */
const glareStamp = (angle: number, width: number, [wide, tall]: readonly [number, number]) => {
  const { length, spread } = GLARE;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const broad = width + 2 * spread * length;
  const [cols, rows] = [
    [cos, sin, wide],
    [sin, cos, tall],
  ].map(([a, b, size]) => Math.ceil((Math.abs(a!) * length + Math.abs(b!) * broad) / size!) | 1);
  const near = (col: number, row: number) => {
    const x = (col - (cols! - 1) / 2) * wide,
      y = (row - (rows! - 1) / 2) * tall;
    const along = (x * cos + y * sin) / length + 0.5,
      across = (y * cos - x * sin) / (width / 2 + spread * length * along);
    return along <= 0 || along >= 1 || Math.abs(across) >= 1
      ? 0
      : (1 - 0.8 * along) * (1 - across ** 2);
  };
  return artStamp(
    Array.from({ length: rows! }, (_, row) => {
      const line = Array.from({ length: cols! }, (_, col) => near(col, row));
      return [
        line.map((at) => LETTERS[Math.min(9, Math.floor(10 * at))]).join(''),
        line.map((at) => (at > 0 ? 'o' : ' ')).join(''),
      ];
    }),
  );
};

/**
 * A canopy hung with bunting and lights, a table with candles and flowers, or the boards of a stage,
 * from above; `now`, 0-2, is which of the lights are bright.
 */
const stage = (cols: number, rows: number, glyph: string | undefined, now: number): Stamp => {
  // A character and what it is, one after the other.
  const at = (col: number, row: number) => {
    const [end, side] = [!row || row === rows - 1, !col || col === cols - 1];
    if (glyph === ProcessionGlyph.table) return ['*L', '=p', '%c', '=l'][(col + row * 2) & 3]!;
    if (end && side) return '+t';
    if (glyph !== ProcessionGlyph.canopy) return end ? '-p' : side ? '|p' : '=r';
    if (!end && !side && row !== rows >> 1) return '  ';
    return (col + row) % 2
      ? ['vp', 'va', 'vc'][(col >> 1) % 3]!
      : (col + row) % 3 === now
        ? '*b'
        : '.a';
  };
  return artStamp(
    Array.from({ length: rows }, (_, row) => {
      const cells = Array.from({ length: cols }, (_, col) => at(col, row));
      return [cells.map((cell) => cell[0]).join(''), cells.map((cell) => cell[1]).join('')];
    }),
  );
};

/** Their program, once it has linked. */
export const linkAgents = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'agents', agentVertex, agentFragment);

/** The instance whose vehicle or stall each character of the screen is, plus one. */
let bodies = new Uint32Array(0);
/** The nearest character of the ground to where an instance is. */
const placeOf = (one: number) =>
  [Math.round(list[one * STRIDE]!), Math.round(list[one * STRIDE + 1]!)] as const;
const flagsOf = (one: number) => list[one * STRIDE + 9]!;
/** Whether it is a parked vehicle, or a train that waits. */
const isParked = (one: number) =>
  !!(flagsOf(one) & Flag.off) && !!(flagsOf(one) & (CellBit.vehicle | CellBit.train));
/**
 * Who of the frame's instances shows, in the order to draw them; and the vehicles to draw once more
 * `over` the people who are partly under them, or who crowd round one with its beacon on. Whoever has
 * their middle under one is not to be seen, and nor is who would be only scraps between others.
 */
function shown(slots: readonly [number, number]) {
  const [wide, tall] = slots;
  if (bodies.length < taken.length) bodies = new Uint32Array(taken.length);
  bodies.fill(0);
  const gone = new Set<number>(),
    over = new Set<number>();
  const front = Array.from(order.subarray(0, count), (at) => at % 65536).reverse();
  const apart = new Set(folk.map(({ from }) => from));
  /** Each character of an instance that is on the screen, by its place there. */
  const each = (one: number, visit: (place: number) => void) => {
    const { cols, rows, cells } = drawn[one]!;
    const [col, row] = placeOf(one);
    for (let at = 0; at < cols * rows; at++) {
      const [c, r] = [col + (at % cols), row + Math.floor(at / cols)];
      if (cells[at * 2 + 1]! <= Role.clear || c < 0 || r < 0 || c >= wide || r >= tall) continue;
      // Nobody is under a blinker, or they would come and go with it.
      if (!isBlinker(drawn[one]!, at)) visit(r * wide + c);
    }
  };
  for (const vehicles of [true, false]) {
    taken.fill(0);
    for (const one of front) {
      const flags = flagsOf(one);
      // Birds are over everybody, and what lies flat is under them.
      if (solid[one] !== vehicles || flags & CellBit.bird || lowest[one]) continue;
      if (flags & Flag.whole && !(flags & Flag.bare)) {
        const { cols, rows } = drawn[one]!;
        const [col, row] = placeOf(one);
        const who = [drawn[one]!, col, row, slots] as const;
        const [c, r] = [col + (cols >> 1), row + (rows >> 1)];
        const under = !vehicles && c >= 0 && r >= 0 && c < wide && r < tall && bodies[r * wide + c];
        // A vehicle beside another one is told from it without a margin (glide.ts `hide`), and so
        // are those who stand together for a while.
        const beside = vehicles && !stands[one] && flags & CellBit.vehicle;
        const alone = beside || apart.has(one) || isParkedCar(flags) ? OWN : MARGIN;
        if (under || covered(...who, alone) >= 0.5) {
          gone.add(one);
          continue;
        }
        covered(...who);
      }
      if (vehicles) {
        if (!lights[one]) each(one, (place) => (bodies[place] ||= one + 1));
      } else each(one, (place) => bodies[place] && over.add(bodies[place] - 1));
    }
  }
  // It is over everybody, but for those who are there for a while.
  const middle = (one: number, i: 0 | 1) =>
    list[one * STRIDE + i]! + list[one * STRIDE + 4 + i]! / 2;
  for (const one of vapor)
    if (
      folk.some(
        ({ from }) =>
          !gone.has(from) &&
          Math.abs(middle(one, 0) - middle(from, 0)) < 1 &&
          Math.abs(middle(one, 1) - middle(from, 1)) < 1,
      )
    )
      // prettier-ignore
      gone.add(one);
  const kept = front.filter((one) => !gone.has(one)).reverse();
  // From afar the margins of the people around it would leave little of one with its beacon on.
  const lit = (one: number) => solid[one] && !!((flagsOf(one) >> Flag.beacon) & 15);
  const twice = (one: number) => over.has(one) || over.has(rides[one]!) || lit(one);
  return { gone, kept, over: kept.filter(twice) };
}

/** Who of the frame's own shows, once they are laid out: what they shade is drawn before them. */
let laid: ReturnType<typeof shown> | undefined;
/** Lays out whoever moves, and what they shade (shade.ts), ahead of `drawMoving`. */
export const layMoving: Drawing = (gl, programs, targets, frame) => {
  casters.clear();
  laid = undefined;
  const info = linkAgents(gl, programs);
  if (!info) return;
  const [glides, poles] = [!!linkGlide(gl, programs), marksDrawn(programs)];
  if (!layOut(gl, sheetOf(gl, info), targets, frame, glides, poles)) programs.waiting = true;
  order.subarray(0, count).sort();
  laid = shown(frame.slots);
  casters.drop(laid.gone);
};

/**
 * Drops show in the margin round people too, which would blank them there: only those that somebody's
 * own characters are on stay under everybody. No two of them ever share a place, so nobody has to
 * give way to a drop.
 */
function seeDrips(kept: readonly number[]) {
  const bodies = kept.filter((one) => !lowest[one]);
  const at = (one: number, n: number) => list[one * STRIDE + n]!;
  for (const drop of dripped)
    lowest[drop] = bodies.some((one) =>
      [0, 1].every((axis) => {
        const [size, own] = [at(one, 4 + axis), at(drop, 4 + axis)];
        const apart = Math.abs(at(one, axis) + size / 2 - at(drop, axis) - own / 2);
        return apart < Math.max(1, (size - 1) / 2);
      }),
    );
}

/**
 * The water and the mud over what lies on the ground. From afar only the streets are under water, and
 * no mud is drawn (streets.ts `drawFarStreets`).
 */
function waterUniforms({ weather: { flood }, view }: DrawingFrame) {
  const far = isFar(view.camera);
  const shown = far && flood ? { ...flood, mire: undefined } : flood;
  return { ...floodUniforms(shown), u_kerb: far ? 9 : FLOOD.kerb };
}

/** Whoever moves, under the trees, and the birds over them. */
export const drawMoving: Drawing = (gl, programs, targets, frame) => {
  const info = linkAgents(gl, programs);
  if (!info) return;
  const sheet = sheetOf(gl, info);
  sheet.gliding.count = 0;
  const glide = linkGlide(gl, programs);
  if (!laid) layMoving(gl, programs, targets, frame);
  const { kept, over } = laid!;
  laid = undefined;
  if (!count) return;
  if (dripped.length) seeDrips(kept);
  const flies = (one: number) => !!(flagsOf(one) & CellBit.bird);
  const birds = kept.filter(flies);
  // In the order they are drawn: each group goes over the one before. Those who don't glide come
  // first, what lies flat on the ground, bodies and then people and the `over` once more.
  const stays = (one: number) => !glide || stands[one]!;
  const lies = (one: number) => lowest[one]! && !flies(one);
  const groups = [
    kept.filter(lies),
    kept.filter((one) => stays(one) && !lies(one) && !flies(one)),
    over.filter(stays),
  ];
  if (glide)
    for (const body of [false, true])
      groups.push(kept.filter((one) => !stands[one] && solid[one] === body && !flies(one)));
  // A vehicle that somebody has lifted is as high up as a bird, and as much over the names as others.
  groups.push(
    birds.filter((one) => !solid[one]),
    birds.filter((one) => solid[one]),
  );
  // Vehicles that are parked have their places already, but names lie over those.
  if (glide) groups.push(kept.filter((one) => stands[one] && isParked(one)));
  if (glide) seat(gl, sheet, groups, frame);
  const total = groups.reduce((sum, group) => sum + group.length, 0) * STRIDE;
  if (sorted.length < total) sorted = new Float32Array(Math.max(total, list.length));
  let at = 0;
  for (const group of groups)
    for (const one of group) {
      sorted.set(list.subarray(one * STRIDE, (one + 1) * STRIDE), at);
      // Those drawn once more leave their margin to the people there.
      if (group === groups[2]) sorted[at + 9]! |= Flag.bare;
      at += STRIDE;
    }
  gl.bindVertexArray(sheet.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, sheet.buffer);
  if (sheet.bytes < sorted.byteLength)
    gl.bufferData(gl.ARRAY_BUFFER, (sheet.bytes = sorted.byteLength), gl.DYNAMIC_DRAW);
  gl.bufferSubData(gl.ARRAY_BUFFER, 0, sorted.subarray(0, total));

  const paint = (group: number, u_apart = false, last = group) => {
    const [from, end] = [spanOf(groups, group).from, spanOf(groups, last).end];
    if (from === end) return;
    gl.useProgram(info.program);
    setChangedUniforms(
      info,
      {
        ...drawingUniforms(targets, frame),
        u_stamps: sheet.texture,
        ...coverUniforms(targets, frame),
        u_ground: frame.groundPicks,
        u_apart,
        u_hidden: sheet.tray?.hidden ?? sheet.texture,
        u_slots: u_apart ? [TRAY, sheet.tray!.rows] : frame.slots,
        u_daylight: frame.daylight,
        u_lampDay: frame.weather.lampDay ?? frame.daylight,
        u_haze: ramp(frame.weather.fogLies?.amount ?? 0, HAZY),
        u_noonLift: frame.theme.uniforms.noonLift,
        u_rain: frame.weather.gloom ?? frame.weather.rain,
        ...showerUniforms(frame),
        ...cloudUniforms(frame),
        ...waterUniforms(frame),
        ...blackoutUniforms(targets, frame),
        ...feetUniforms(frame, sheet.texture),
        // Wrapped, or a shader's own numbers would be too coarse for it.
        u_time: (frame.time ?? 0) % 3600,
      },
      programs.fullUniforms,
    );
    drawFrom(gl, from, end - from);
  };
  /** Whoever moves in these clears the ground, and what is parked, from under them. */
  const clear = (group: number) => {
    const { from, end } = spanOf(groups, group);
    if (from === end) return;
    const movers = sheet.tray!.texture;
    gl.useProgram(glide!.program);
    setChangedUniforms(
      glide!,
      {
        u_clears: true,
        u_movers: movers,
        // What the print reads and this does not: the picks themselves are what is drawn into.
        ...{ u_picks: movers, u_letters: movers, u_overlay: movers, u_labels: movers },
        ...{ u_beams: movers, u_beamed: 0, u_wash: movers, u_washed: 0 },
        ...feetUniforms(frame, movers),
        u_slots: frame.slots,
        u_box: frame.box,
        u_offset: frame.offset,
      },
      programs.fullUniforms,
    );
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ZERO, gl.SRC_COLOR);
    drawFrom(gl, from, end - from);
    gl.disable(gl.BLEND);
  };

  if (sheet.gliding.count) {
    paint(3, true, 7);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
    gl.viewport(0, 0, ...frame.slots);
  }
  // Trees are over all but birds.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  // What lies flat keeps off what stands in the street too; whoever moves goes over that.
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees | Marked.stands);
  paint(0);
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees);
  // People go by behind what stands and its vendor, and leave it whole; one that drives by does not.
  if (glide) clear(3);
  paint(1, false, 2);
  if (glide) clear(4);
  gl.disable(gl.STENCIL_TEST);
  if (glide) {
    clear(5);
    clear(6);
  } else paint(3, false, 4);
};

type Span = { from: number; end: number };
/** From which instance on one of the groups is, and where it ends. */
const spanOf = (groups: readonly (readonly number[])[], group: number): Span => {
  const from = groups.slice(0, group).reduce((sum, { length }) => sum + length, 0);
  return { from, end: from + groups[group]!.length };
};
/**
 * Those of a group in turn, from one instance on, by whether they go over the names: those of a boat
 * one climbs into do, and whoever stays at something in the street.
 */
function runs(group: readonly number[], from: number) {
  const found: (Span & { above: boolean })[] = [];
  group.forEach((one, i) => {
    const above = opens[one]! || lingers(one);
    const last = found.at(-1);
    if (last?.above === above) last.end++;
    else found.push({ above, from: from + i, end: from + i + 1 });
  });
  return found;
}
/** Draws so many of the instances, which are bound. */
function drawFrom(gl: GL, from: number, count: number) {
  let at = from * STRIDE * 4;
  PARTS.forEach((size, i) => {
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, at);
    at += size * 4;
  });
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
}

/** Gives those that glide their places on the tray, and finds who of them hides whom. */
function seat(gl: GL, sheet: Sheet, groups: readonly number[][], { box, slots }: DrawingFrame) {
  const [, still = [], , others = [], vehicles = [], birds = [], lifted = [], parked = []] = groups;
  const from = spanOf(groups, 3).from;
  const all = [...others, ...vehicles, ...birds, ...lifted, ...parked];
  sheet.gliding = { from, count: all.length };
  const spans = (...which: number[]) => which.map((group) => spanOf(groups, group));
  // The rescue boat is no body, nor is anyone on foot, but as much over the names as vehicles are.
  const loose = runs(others, from);
  sheet.prints = {
    under: [...loose.filter(({ above }) => !above), ...spans(5)],
    over: [...loose.filter(({ above }) => above), ...spans(4, 6)],
    parked: spans(7),
  };
  if (!all.length) return;
  // Front to back.
  const front = [lifted, birds, vehicles, still, others].flatMap((group) => [...group].reverse());
  const movers = front.map((one): Mover => {
    const at = one * STRIDE,
      bare = !!(flagsOf(one) & Flag.bare);
    return {
      stamp: drawn[one]!,
      x: Math.round(list[at]! * box[0]),
      y: Math.round(list[at + 1]! * box[1]),
      solid: solid[one]!,
      bare,
      open: opens[one]!,
      stands: stands[one]!,
      mingles: mixes[one]!,
      airy: bare && !!(flagsOf(one) & CellBit.bird),
      whole: !!(flagsOf(one) & Flag.whole),
    };
  });
  const starts: number[] = [];
  const behind = hide(movers, box, slots, starts);
  front.forEach((one, i) => (list[one * STRIDE + 12] = starts[i]!));
  const places: [number, number][] = [];
  const rows = pack(
    all.map((one) => drawn[one]!),
    places,
  );
  all.forEach((one, i) => list.set(places[i]!, one * STRIDE + 10));
  sheet.tray = readyTray(gl, sheet.tray, rows, behind);
}

/**
 * Those that glide, over the printed map: their characters are in between the ground's. Vehicles go
 * `over` its names, and so do those who stay with some of them; all the others go under them.
 */
export const printMoving: Printing = (gl, programs, frame, given, over) => {
  const info = programs.optional?.get('agents')?.info;
  const glide = programs.optional?.get('glide')?.info;
  const sheet = info && sheets.get(info);
  if (!glide || !sheet?.gliding.count) return;
  gl.bindVertexArray(sheet.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, sheet.buffer);
  gl.useProgram(glide.program);
  gl.enable(gl.BLEND);
  gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  for (const which of over ? (['parked', 'over'] as const) : (['under'] as const)) {
    const spans = sheet.prints[which].filter(({ from, end }) => end > from);
    if (!spans.length) continue;
    setChangedUniforms(
      glide,
      {
        ...given,
        u_clears: false,
        u_over: over,
        u_stands: which === 'parked',
        u_movers: sheet.tray!.texture,
        ...beamUniforms(sheet.tray!.texture),
        u_canvas: [frame.view.width, frame.view.height],
      },
      programs.fullUniforms,
    );
    for (const { from, end } of spans) drawFrom(gl, from, end - from);
  }
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
};
