/**
 * Which names wait for a closer look and which ground names keep off, from the city pack's `names`
 * (SPEC.md §4 "Labels"): the first view names only the main places and the main streets.
 */
import { BILLBOARD, SCREEN, type BillboardLook, type CityNames, type GroundBox, type ScreenLook, type ZoomBand } from '@atlas/shared'; // prettier-ignore
import { LabelRank } from './labels';
import type { TileLabel } from './raster/geometry';

/** When the other landmarks and the small places are named. */
export const LATER_NAMES: ZoomBand = { min: 18 };
/**
 * Names keep off open ground until `full`. A plaza's own name then glides back to the middle, and by
 * `none` it sits there again: a plaza that fills the screen would carry its name out of sight.
 */
export const CLEAR_ZOOMS = { full: 17.5, none: 18.5 } as const;
/** Until here a landmark that waited is placed after what showed before it; then as any landmark. */
export const LATER_SETTLED = 18.5;

export type NameRules = {
  /** Whether this name is left out until `LATER_NAMES`. */
  waits(label: TileLabel): boolean;
  /** Where the name hangs: a place's own name moves to the south edge of its open ground. */
  anchor(label: TileLabel, zoom: number): readonly [number, number];
  /** The ground that names keep off at `zoom`, where they can. */
  clear(zoom: number): readonly GroundBox[];
};

/** How far around the middle of a board the ground is that it takes on the screen, as a share of its width. */
const BOARD = 0.75;
const M_PER_DEGREE = 111_320;
/** The ground of the billboards and the LED screens, which a name would hide. */
export const boardGround = (
  billboards: readonly BillboardLook[] = [],
  screens: readonly ScreenLook[] = [],
): GroundBox[] =>
  [
    ...billboards.map(({ at, facing, width = BILLBOARD.width }) => ({ at, facing, width })),
    ...screens.map(({ at, facing, width = SCREEN.width }) => ({ at, facing, width })),
  ].map(({ at: [lng, lat], facing, width }) => {
    const turn = (facing * Math.PI) / 180;
    const [across, up] = [Math.cos(turn), Math.sin(turn)].map((by) => (Math.max(0.4, Math.abs(by)) * BOARD * width) / M_PER_DEGREE) as [number, number]; // prettier-ignore
    const wide = across / Math.cos((lat * Math.PI) / 180);
    return [lng - wide, lat - up, lng + wide, lat + up];
  });

/** `landmarkOf` gives the landmark a label's feature is, if it is one. */
export function nameRules(
  { first, clear = [] }: CityNames,
  landmarkOf: (id: number) => string | undefined,
  boards: readonly GroundBox[] = [],
): NameRules {
  const main = new Set(first);
  const own = new Map(clear.flatMap((c) => (c.landmark ? [[c.landmark, c.area] as const] : [])));
  const all = [...clear.map((c) => c.area), ...boards];
  return {
    waits(label) {
      if (label.rank === LabelRank.place) return true;
      if (label.rank !== LabelRank.landmark) return false;
      const landmark = landmarkOf(label.id);
      return landmark !== undefined && !main.has(landmark);
    },
    anchor(label, zoom) {
      const at = [label.lng, label.lat] as const;
      if (zoom >= CLEAR_ZOOMS.none || label.rank !== LabelRank.landmark) return at;
      const area = own.get(landmarkOf(label.id) ?? '');
      if (!area) return at;
      const [west, south, east, north] = area;
      const inside = at[0] >= west && at[0] <= east && at[1] >= south && at[1] <= north;
      if (!inside) return at;
      const back = (zoom - CLEAR_ZOOMS.full) / (CLEAR_ZOOMS.none - CLEAR_ZOOMS.full);
      return [label.lng, south + Math.max(0, back) * (label.lat - south)];
    },
    clear: (zoom) => (zoom < CLEAR_ZOOMS.none ? all : boards),
  };
}
