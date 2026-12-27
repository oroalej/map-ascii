/**
 * What the walls of some of a city's buildings look like, as somebody described them (the city pack's
 * `facades`, SPEC.md §3 "Tilt"). Every other building's walls go by its class and height. Zod-free,
 * like `constants.ts`: `Facade` in `schemas.ts` validates it.
 */

/** How the storeys of a building are laid out (packages/renderer/src/shaders/drawings/facades.ts). */
export const FACADE_STYLES = [
  'house',
  'block',
  'balcony',
  'ribbon',
  'curtain',
  'blank',
  'school',
  'hospital',
  'church',
  'arcade',
  'hall',
] as const;
export type FacadeStyle = (typeof FACADE_STYLES)[number];

export const FACADE_MATERIALS = ['plaster', 'stone', 'brick', 'wood'] as const;
export type FacadeMaterial = (typeof FACADE_MATERIALS)[number];

/** What is on the ground floor, where that isn't as the floors over it. */
export const FACADE_GROUNDS = ['shops', 'arcade', 'glass', 'gates', 'windows', 'wall'] as const;
export type FacadeGround = (typeof FACADE_GROUNDS)[number];

/** How a shop's front looks under its board: open to the street, of glass, or behind a roller shutter. */
export const SHOP_FRONTS = ['open', 'glass', 'shut'] as const;
export type ShopFront = (typeof SHOP_FRONTS)[number];

/** What a sign can be written with: capitals, digits and a few marks, with single spaces between words. */
export const SIGN_LETTERS = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789&-'.";
/** The most letters of a building's own sign, and of a shop's. */
export const FACADE_SIGN = 15;
/** The most ways a building's fronts can face, and the most shops along one. */
export const FACADE_FACES = 4;
export const FACADE_SHOPS = 8;

/** The most buildings a city can describe. */
export const MOST_FACADES = 1024;

/** One of the shops along a front: what is on its board, the board's color and that of its letters. */
export type FacadeShop = {
  sign?: string | undefined;
  color?: string | undefined;
  ink?: string | undefined;
  front?: ShopFront | undefined;
};

export type FacadeLook = {
  /** The building, by the id it has on the map: its OSM id, or that of the landmark drawn in its place. */
  building: string;
  /** Its walls, and their ledges and frames, as `#rrggbb`. */
  color?: string | undefined;
  trim?: string | undefined;
  /** The wall of its ground floor, and its window panes, where they are of another color. */
  base?: string | undefined;
  glass?: string | undefined;
  material?: FacadeMaterial | undefined;
  style?: FacadeStyle | undefined;
  ground?: FacadeGround | undefined;
  storeys?: number | undefined;
  /** How high it is in meters, where the tiles have it too low for its floors. */
  height?: number | undefined;
  /** Which ways its fronts face, in degrees from north: its other walls are bare. Without any, all are fronts. */
  faces?: readonly number[] | undefined;
  /** It has looked so in all the years that the map has it. Without it, in past years it goes by its class. */
  old?: boolean | undefined;
  /** What is written high up on it, in capitals. */
  sign?: string | undefined;
  /** The shops along its front, from the left as one stands before it. */
  shops?: readonly FacadeShop[] | undefined;
};

/** The looks without what only a reader of the pack needs, and without the heights (`facadeHeights`). */
export const runtimeFacades = (
  facades: readonly (FacadeLook & { name?: unknown; source?: unknown })[],
): FacadeLook[] =>
  facades.map(({ name: _name, source: _source, height: _height, ...look }) => look);

/** How high each building is that the tiles have too low, in meters: the tiles are read with it. */
export const facadeHeights = (facades: readonly FacadeLook[]): Record<string, number> =>
  Object.fromEntries(
    facades.flatMap(({ building, height }) => (height === undefined ? [] : [[building, height]])),
  );
