/**
 * The big LED screens at a city's main streets (the city pack's `screens`, SPEC.md §4 "LED
 * screens"): where each stands, which way it shines and when it is on. What it shows is made up by the
 * renderer. Zod-free, like `constants.ts`: `Screen` in `schemas.ts` validates it.
 */

/** The most screens a city can have: each lights the streets round it in every frame. */
export const MOST_SCREENS = 12;
/** How wide and how tall one is, and how high up its middle, m, where the pack doesn't say. */
export const SCREEN = { width: 9, tall: 5, high: 9 } as const;

export type ScreenLook = {
  id: string;
  at: readonly [lng: number, lat: number];
  /** Which way it shines, degrees clockwise from north. */
  facing: number;
  width?: number | undefined;
  tall?: number | undefined;
  high?: number | undefined;
  /** How high up its steel begins, m: on that roof, or on the ground. */
  foot?: number | undefined;
  /** From when to when it is on, `HH:MM`, over midnight too; without it, day and night. */
  hours?: readonly [from: string, to: string] | undefined;
};

/** The screens without what only a reader of the pack needs. */
export const runtimeScreens = (screens: readonly ScreenLook[]): ScreenLook[] =>
  screens.map(({ id, at, facing, width, tall, high, foot, hours }) => ({
    id,
    at,
    facing,
    ...(width && { width }),
    ...(tall && { tall }),
    ...(high && { high }),
    ...(foot && { foot }),
    ...(hours && { hours }),
  }));
