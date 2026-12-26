/** Where things are in a school's yard (DATA.md `gatherings`): meters east and south of its middle. */
import { MERCATOR_METERS, utilitySeed, type SchoolYard } from '@atlas/shared';
import type { LegacyStreetFixture } from './life/fixtures';

export type Meters = readonly [east: number, south: number];
/** The way to the flag by `SchoolYard.faces`, east and south. */
const WAYS = [[0, -1], [1, 0], [0, 1], [-1, 0]] as const; // prettier-ignore
export const wayOf = ({ faces }: SchoolYard): Meters => WAYS[faces];

export function lngLatOf(
  { at }: Pick<SchoolYard, 'at'>,
  [east, south]: Meters,
): [lng: number, lat: number] {
  const degree = MERCATOR_METERS / 360;
  return [at[0] + east / (degree * Math.cos((at[1] * Math.PI) / 180)), at[1] - south / degree];
}
export function metersOf(
  { at }: Pick<SchoolYard, 'at'>,
  [lng, lat]: readonly [number, number],
): Meters {
  const degree = MERCATOR_METERS / 360;
  return [(lng - at[0]) * degree * Math.cos((at[1] * Math.PI) / 180), (at[1] - lat) * degree];
}

/** How far a yard goes toward its flag, and across that, m. */
export const spanOf = ({ size, faces }: SchoolYard): readonly [deep: number, broad: number] =>
  faces & 1 ? size : [size[1], size[0]];
/** Where its flagpole is. */
export const poleAt = ({ pole }: SchoolYard): Meters => pole;
/** The pole as one of the street's things, which are drawn, named in the legend and clicked as such. */
export function poleOf(yard: SchoolYard): LegacyStreetFixture {
  const [x, y] = poleAt(yard);
  const tip = lngLatOf(yard, [x, y - 1]);
  return {
    kind: 'flagpole',
    flag: 'PH',
    base: lngLatOf(yard, [x, y]),
    tip,
    forward: tip,
    right: lngLatOf(yard, [x + 1, y]),
    school: yard.school,
    seed: utilitySeed(yard.school),
  };
}
