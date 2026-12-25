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

/** The most letters of a building's own sign. */
export const FACADE_SIGN = 12;

/** The most buildings a city can describe: the shader looks each of them up. */
export const MOST_FACADES = 32;

export type FacadeLook = {
  /** The building, by its OSM id. */
  building: string;
  /** Its walls, and their ledges and frames, as `#rrggbb`. */
  color?: string | undefined;
  trim?: string | undefined;
  material?: FacadeMaterial | undefined;
  style?: FacadeStyle | undefined;
  storeys?: number | undefined;
  /** What is written high up on it, in capitals. */
  sign?: string | undefined;
};

/** The looks without what only a reader of the pack needs. */
export const runtimeFacades = (facades: readonly FacadeLook[]): FacadeLook[] =>
  facades.map(({ building, color, trim, material, style, storeys, sign }) => ({
    building,
    ...(color && { color }),
    ...(trim && { trim }),
    ...(material && { material }),
    ...(style && { style }),
    ...(storeys && { storeys }),
    ...(sign && { sign }),
  }));
