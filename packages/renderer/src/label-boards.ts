/**
 * Where the billboards and the LED screens are seen, in label cells: no name of a street goes over one,
 * and any other name only where it has no other place (label-layout.ts).
 */
import { BILLBOARD, SCREEN, type BillboardLook, type ScreenLook } from '@atlas/shared';
import { boxOf, type Character } from './drawings/board-top';
import type { GridPlacement, View } from './grid';
import type { LabelArea } from './labels';
import { liftOf, raisedOf, type Tilt } from './tilt';

const M_PER_DEGREE = 111_320;

export type SignPlace = {
  at: readonly [lng: number, lat: number];
  /** Half its length, m, and which way that runs. */
  half: number;
  along: readonly [east: number, north: number];
  /** Between which heights it hangs, m. */
  hangs: readonly [low: number, top: number];
};

const placeOf = (
  at: SignPlace['at'],
  facing: number,
  width: number,
  hangs: SignPlace['hangs'],
): SignPlace => {
  const way = (facing * Math.PI) / 180;
  return { at, half: width / 2, along: [Math.cos(way), -Math.sin(way)], hangs };
};

export const billboardPlaces = (looks: readonly BillboardLook[] = []) =>
  looks.map(({ at, facing, width = BILLBOARD.width, low = BILLBOARD.low, top = BILLBOARD.top }) =>
    placeOf(at, facing, width, [low, top]),
  );
export const screenPlaces = (looks: readonly ScreenLook[] = []) =>
  looks.map(({ at, facing, width = SCREEN.width, tall = SCREEN.tall, high = SCREEN.high }) =>
    placeOf(at, facing, width, [high - tall / 2, high + tall / 2]),
  );

/** What those on the screen take there, for characters that are so large; where the map leans, down to their lower edge. */
export function signAreas(
  places: readonly SignPlace[],
  { labelDev: { w, h }, width, height }: Pick<View, 'labelDev' | 'width' | 'height'>,
  { toCell, grid: { shiftX, shiftY } }: GridPlacement,
  character: Character,
  tilt: Tilt | undefined,
): LabelArea[] {
  const areas: LabelArea[] = [];
  for (const { at, half: own, along, hangs } of places) {
    const [col, row] = toCell(...at);
    const on = [col * w - shiftX, row * h - shiftY] as const;
    if (on[0] < -width || on[1] < -height || on[0] > 2 * width || on[1] > 2 * height) continue;
    const { half, deep } = boxOf(own, character);
    // The colored row of a screen is before its steel: on either side, for all this knows.
    const off = deep + character[1];
    const [east, north] = [Math.abs(along[0]), Math.abs(along[1])];
    const lat = (north * half + east * off) / M_PER_DEGREE;
    const lng = (east * half + north * off) / M_PER_DEGREE / Math.cos((at[1] * Math.PI) / 180);
    const [left, top] = toCell(at[0] - lng, at[1] + lat);
    const [right, bottom] = toCell(at[0] + lng, at[1] - lat);
    const lifts = tilt ? hangs.map((high) => liftOf(tilt, on, raisedOf(high))) : [[0, 0] as const];
    const [x, y] = [lifts.map((by) => by[0] / w), lifts.map((by) => by[1] / h)];
    areas.push({
      left: left + Math.min(...x),
      top: top + Math.min(...y),
      right: right + Math.max(...x),
      bottom: bottom + Math.max(...y),
    });
  }
  return areas;
}
