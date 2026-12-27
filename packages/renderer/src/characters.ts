/**
 * The characters the map is made of, and what each class of the map is made of. The passes that
 * print the map (ascii.ts, shaders/ascii.ts) and the legend (legend.ts) both read them here, so the
 * legend shows the map's own. The legend loads before the canvas: nothing here brings in a shader.
 */
import type { CameraState, PeddlerServing } from '@atlas/shared';
import { markerClasses, type RenderClass } from './classes';
import { metersPerCssPx } from './grid';

/** What a cell is made of, in the order of `RAMPS`. */
export const Stuff = {
  earth: 0,
  grass: 1,
  tree: 2,
  road: 3,
  paving: 4,
  roof: 5,
  water: 6,
  crop: 7,
  thing: 8,
  lane: 9,
  /** Grass that has dried (life/year.ts). */
  straw: 10,
  /** A river's bed that stands out of the water. */
  bed: 11,
} as const;

/** Each one's characters, from dark to light. */
export const RAMPS: readonly (readonly string[])[] = [
  [' ', '.', '.', ',', '`', ':', ';', '~', '+'],
  ['.', ',', "'", '/', '"', 'v', '|', 'y', 'w', 'W'],
  ['.', ':', ':', '"', '"', '%', '%', '%', '&', '@'],
  ['.', '.', ':', ':', '-', '=', '+', '*', '#', '#'],
  ['.', '.', ':', ':', '+', '+', 'x', '#', '#', '#'],
  ['.', '-', '=', '=', '+', 'x', 'X', 'H', '#', '@'],
  ['.', '-', '~', '-', '~', '~', '=', '~', '%', '#'],
  ['.', '.', ',', "'", "'", '"', '"', '"', '"', '"'],
  ['.', ':', 'o', 'x', '%', '&', '#', '8', '@', '@'],
  ['.', '.', ':', ':', '-', '=', '+', '*', '#', '#'],
  ['.', ',', "'", ':', ';', '"', ';', '"', 'v', '"'],
  ['.', ':', '.', ':', ';', ':', ';', '%', ':', '%'],
];
/** What draws the border of a road, a roof or water, by the way it runs. */
export const LINES = { upright: '|', under: '_', over: '-', rising: '/', falling: '\\' } as const;
/**
 * From how far away (`u_far`) a character covers more than one thing, and what it is then: a street
 * between its lines, a house, and whoever moves.
 */
export const FAR = { from: 0.4, road: '+', roof: '#', agent: 'o' } as const;

/**
 * A river from so far that its banks and waves are too small to draw (`bandShows`): rows of the same
 * two characters, in stretches so many characters long, and one color, which by day is brighter than
 * the roofs beside it: `tint` and how far the water leans to it, at night and by day, and its `light`.
 * Of what the season washes down only so much is seen, `silt`, and where it runs brown the light of the
 * `sky` still lies on what `moves`: brown alone it would be one more row of roofs.
 */
export const BAND = {
  still: '=',
  moves: '~',
  long: 3,
  among: 0.3,
  tint: [0.34, 0.74, 1],
  leans: [0.55, 0.9],
  light: [0.75, 1],
  silt: 0.5,
  sky: [0.6, 0.76, 0.9],
} as const;

/**
 * What people walk off with from a vendor, from straight above: a cup and what is in it, a ball of ice
 * cream, an egg, and a stick along the way they face. Each as it is for whoever faces right, up, and
 * between the two, and its colors, one a person.
 */
export const SERVED: Readonly<Record<PeddlerServing, readonly [string, ...number[]]>> = {
  cup: ['OOO', 0xf6e6c0],
  // Purple yam, mango and cheese.
  cone: ['%%%', 0xb58ae0, 0xffb43c, 0xffe97a],
  stick: ['-|/', 0xd08c3c],
  egg: ['000', 0xc4e8dc],
};
/** All of those colors (shaders/drawings/agents.ts). */
export const SERVED_COLORS = Object.values(SERVED).flatMap(([, ...colors]) => colors);

/** What lies or stands where a street is dug up, or a building goes up (life/street-works.ts). */
export const WORKS = {
  pit: 0x8c7060,
  soil: 0xc8985c,
  gravel: 0xa3a9b3,
  patch: 0x5d6b8c,
  pothole: 0x957a60,
  cone: 0xff7a1c,
  sack: 0x808594,
  dump: 0xb9b2a4,
  skid: 0x4a4d54,
  shards: 0xdfe8f0,
  lot: 0xb89468,
  sand: 0xe0bc78,
  blocks: 0x9aa2ae,
  bars: 0xd0583a,
  hut: 0x4f9ad8,
  mixer: 0xe8662c,
  building: 0xb4bcc8,
  crane: 0xffc62e,
  rubble: 0xb4ab98,
  bed: 0x9c917c,
  mesh: 0x9c917c,
  slab: 0xf4efe0,
  barrier: 0xff4a3c,
  floodlight: 0x8f98a6,
  poles: 0xd8ccb4,
  reels: 0xc9813f,
  transformers: 0x8fc4b8,
} as const;
/** The wire on a reel. */
export const WIRE = 0x6d7488;
/** Concrete that has just been poured, dark and wet, and the joints between its slabs. */
export const WET_SLAB = 0x6d7a86;
export const JOINT = 0x5c5650;
/** The lamp on a cone, which burns all night. */
export const CONE_LAMP = 0xffa62e;
/** What a traffic enforcer wears (drawings/enforcers.ts), and the legend shows of them. */
export const ENFORCER = {
  vest: 0xc8f04a,
  sleeves: 0x8fb4ec,
  cap: 0x5a72b8,
  gloves: 0xe6ede6,
} as const;
/** The water in a pothole: as muddy as the street, with some of the sky in it. */
export const MUDDY = 0x748b90;
/** How far a crane's jib sticks out behind its mast, and over the site, how high up and how thick it is, m. */
export const JIB = { back: 6, out: 20, up: 22, thick: 1.4 } as const;
/** How many columns a building has along a side of so many m, but for the first, and how far apart. */
export const columnsOf = (length: number) => {
  const many = Math.round(length / 4.5);
  return [many, (length - 0.8) / many] as const;
};
/**
 * From how many meters a character on whoever moves is drawn with less in it, smaller, as a mark of
 * a character or two, and as one: what the drawings by hand (drawings/stamps.ts `ARTS`) have in turn.
 */
export const SIZES = [0.34, 0.55, 0.9, 1.6] as const;
/** The same for low plants: one of a meter is five characters across, or three, or one. */
export const PLANTS = [0.36, 0.7] as const;
/**
 * From how many meters a character those on foot are left out, and what is parked: a mark each would
 * hide the houses and streets they stand between. Whoever is part of an event stays. A kite goes with
 * the child who flies it.
 */
export const TINY = { foot: 5, parked: 9 };

export const ASCII = {
  /** A character's width, CSS px, at `zoom` and below; it grows by `grow` a level to `most`. */
  char: { width: 5.6, zoom: 16, grow: 0.4, most: 7.6 },
  /** From where houses and lanes are too small for an outline, to where none has one: m a character. */
  far: [2.6, 4.4],
  /**
   * From where houses start to run together into blocks, and small streets and whoever drives there to
   * go, to where only blocks and the main streets are left: m a character, some z16.9 to z16.4.
   */
  calm: [3.7, 5.2],
  /** From where a hard rain is a veil over the city more than single drops, to where it is all of one. */
  veil: [2.6, 5.2],
  /** From where a river's waves and banks begin to give way to one band, some z17.6, to where it is only that. */
  band: [2.2, 4.4],
  /** From where roofs begin to wear their quarter's tone (some z18.1), to where they all but do: m a character. */
  toned: [1.7, 4.2],
  /** From where lanes and traffic start to step aside for the blocks they run through, to where they are gone. */
  wide: [18, 36],
  /** Its height, in widths. */
  tall: 1.64,
  /** What shows between the characters. */
  paper: [0.02, 0.022, 0.03] as const,
  /** Gain, gamma and colorfulness for each stuff, in the order of `Stuff`. */
  tone: [
    [1.5, 1.4, 1.3],
    [2.3, 1.25, 1.5],
    [1.65, 1.15, 1.5],
    [1.7, 1.3, 1.1],
    [1.5, 1.3, 1.2],
    [1.08, 1.3, 2.3],
    [2.3, 1.5, 1.4],
    [1.3, 1.3, 1.5],
    [1.4, 0.9, 1.6],
    [1.6, 1.3, 1.1],
    [2.3, 1.25, 1.3],
    [1.6, 1.2, 1.1],
  ],
  /** The color each leans to, and how far. */
  tint: [
    [0.72, 0.56, 0.38, 0.4],
    [0.36, 0.85, 0.3, 0.45],
    [0.4, 0.95, 0.35, 0.15],
    [0.55, 0.68, 0.95, 0.6],
    [0.95, 0.78, 0.55, 0.45],
    [1, 0.7, 0.45, 0],
    [0.3, 0.7, 1, 0.55],
    [0.7, 0.95, 0.3, 0.3],
    [1, 1, 1, 0],
    [0.55, 0.68, 0.95, 0.6],
    [0.94, 0.72, 0.36, 0.75],
    [0.86, 0.7, 0.5, 0.4],
  ],
  columns: 16,
} as const;

/** What each class is made of; the ground and the lines drawn on it are earth. */
export const STUFFS: Partial<Record<RenderClass, number>> = {
  ...Object.fromEntries(markerClasses.map((name) => [name, Stuff.thing])),
  tree: Stuff.tree,
  tree_crown: Stuff.tree,
  trees: Stuff.tree,
  shrubs: Stuff.tree,
  grass: Stuff.grass,
  park: Stuff.grass,
  planting: Stuff.grass,
  pitch: Stuff.grass,
  farmland: Stuff.crop,
  road_major: Stuff.road,
  road_mid: Stuff.road,
  road_minor: Stuff.lane,
  rail: Stuff.road,
  path: Stuff.paving,
  paving: Stuff.paving,
  parking: Stuff.paving,
  seating: Stuff.paving,
  water_river: Stuff.water,
  water_stream: Stuff.water,
  water_area: Stuff.water,
  water_sea: Stuff.water,
  river_bed: Stuff.bed,
  building: Stuff.roof,
  building_daytime: Stuff.roof,
  building_religious: Stuff.roof,
  building_school: Stuff.roof,
  building_hospital: Stuff.roof,
  building_market: Stuff.roof,
  building_station: Stuff.roof,
  building_part: Stuff.roof,
  building_woodwork: Stuff.roof,
  monument: Stuff.thing,
  furniture: Stuff.thing,
  barrier: Stuff.thing,
  entrance: Stuff.thing,
};

export const ramp = (at: number, [from, to]: readonly [number, number]) =>
  Math.min(1, Math.max(0, (at - from) / (to - from)));

/** A character's width, CSS px. */
export function characterWidth(zoom: number): number {
  const { width, zoom: from, grow, most } = ASCII.char;
  return Math.min(most, width + grow * Math.max(0, zoom - from));
}

/** How much ground a character covers, m. */
export const characterMeters = (camera: CameraState) =>
  metersPerCssPx(camera) * characterWidth(camera.zoom);

/** Whether houses, streets and whoever moves are down to a character each (`FAR`). */
export const isFar = (camera: CameraState) => ramp(characterMeters(camera), ASCII.far) > FAR.from;
/** 0-1: how far the town is down to its blocks and main streets (drawings/blocks.ts). */
export const calmOf = (camera: CameraState) => ramp(characterMeters(camera), ASCII.calm);
/** 0-1: how far roofs wear the tone of their quarter, on the way to being its blocks. */
export const tonedOf = (camera: CameraState) => ramp(characterMeters(camera), ASCII.toned);
/** 0-1: how far a river is one band without banks of its own (shaders/band.ts). */
export const bandOf = (camera: CameraState) => ramp(characterMeters(camera), ASCII.band);
/** Whether it is all that, so that nothing on the water is drawn by itself. */
export const bandShows = (camera: CameraState) => bandOf(camera) >= 1;

/**
 * Up to how much ground a character covers, m, there is room for: what stands in the streets; their
 * kerbs and sidewalks, and what hangs over them; the arrows on them; the awnings of shops; and each
 * plant of a field.
 */
export const FITS = {
  standing: 1.5,
  kerbs: 1.25,
  arrows: 1.1,
  awnings: 0.85,
  crops: 0.65,
} as const;

/** Up to this many m to a character each tree is drawn, at least as a mark, after all else is ground. */
const TREES = 6.6;
/** Whether the trees draw themselves at this zoom, rather than the cells their crowns. */
export const treesShow = (camera: CameraState) => characterMeters(camera) <= TREES;

/**
 * A color as the characters of a stuff wear it (`pickFragment`), 0xRRGGBB in and out, for a sample
 * of them: lit by the color itself, and at least half way, so it reads on a dark panel.
 */
export function inked(stuff: number, hex: number): number {
  const [gain, gamma, colorful] = ASCII.tone[stuff]!;
  const [r, g, b, lean] = ASCII.tint[stuff]!;
  const color = [16, 8, 0].map((shift) => ((hex >> shift) & 255) / 255) as [number, number, number];
  const peak = Math.max(...color, 0.001);
  const mean = Math.max(0.32 * color[0] + 0.55 * color[1] + 0.13 * color[2], 0.7 * peak);
  const light = Math.max(0.5, Math.min(1, mean * gain) ** gamma);
  const grey = (0.33 * (color[0] + color[1] + color[2])) / peak;
  return [r, g, b].reduce((out, tint, i) => {
    const hue = Math.min(1, Math.max(0, grey + (color[i]! / peak - grey) * colorful));
    const share = (hue + (tint - hue) * lean) * (0.4 + 0.6 * light);
    return out * 256 + Math.round(share * 255);
  }, 0);
}
