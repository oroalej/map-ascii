import { expect, it } from 'vitest';
import { billboardPlaces, screenPlaces, signAreas } from './label-boards';

import { layoutLabels } from './label-layout';
import { labelSlots, type PlaceStability } from './label-stability';
import { createOverlay, LabelRank, repeatDistance, type LabelCandidate } from './labels';
import type { GridPlacement } from './grid';

const M = 1 / 111_320;
/** A label cell is 2 m by 4 m, and 10 by 20 px; the middle of the screen is at cell 50, 50. */
const view = { labelDev: { w: 10, h: 20 }, width: 1000, height: 2000 };
const placement = {
  toCell: (lng: number, lat: number) => [50 + lng / M / 2, 50 - lat / M / 4],
  grid: { shiftX: 0, shiftY: 0 },
} as unknown as GridPlacement;
const small = [0.5, 1] as const;
const areaOf = (facing: number, tilt?: Parameters<typeof signAreas>[4], east = 0) =>
  signAreas(billboardPlaces([{ id: 'a', at: [east * M, 0], facing, width: 12, low: 6, top: 17 }]), view, placement, small, tilt)[0]!; // prettier-ignore

it('is as long and as deep as the board is drawn, whichever way it faces', () => {
  const south = areaOf(180);
  expect(south.right - south.left).toBeCloseTo(6);
  expect(south.bottom - south.top).toBeCloseTo(1);
  const east = areaOf(90);
  expect(east.right - east.left).toBeCloseTo(2);
  expect(east.bottom - east.top).toBeCloseTo(3);
  const [screen] = signAreas(screenPlaces([{ id: 'b', at: [0, 0], facing: 0, width: 12 }]), view, placement, small, undefined); // prettier-ignore
  expect(screen).toEqual(areaOf(0));
  // Twice its length at most, where characters are large.
  const [far] = signAreas(billboardPlaces([{ id: 'a', at: [0, 0], facing: 0, width: 4 }]), view, placement, [5, 9], undefined); // prettier-ignore
  expect(far!.right - far!.left).toBeCloseTo(4);
});

it('goes outward with a board where the map leans, and is not asked for far off the screen', () => {
  const tilt = { middle: [500, 1000] as const, each: 0.01 };
  const [flat, leans] = [areaOf(180, undefined, 80), areaOf(180, tilt, 80)];
  expect(leans.left).toBeGreaterThan(flat.left);
  expect(leans.right - flat.right).toBeGreaterThan(leans.left - flat.left);
  expect(areaOf(180, tilt)).toEqual(areaOf(180));
  expect(areaOf(180, undefined, 5000)).toBeUndefined();
});

const name = (over: Partial<LabelCandidate> = {}) =>
  ({ id: 1, text: 'Plaza', rank: LabelRank.landmark, col: 50, row: 50, vis: 1, ...over }) as LabelCandidate; // prettier-ignore
const place = (names: LabelCandidate[], stability: PlaceStability) =>
  layoutLabels(createOverlay(100, 100), names, { left: 0, top: 0, right: 100, bottom: 100 }, 1.8, stability, repeatDistance); // prettier-ignore

it('moves a name off a board even from where it hung before', () => {
  const memory = new Map([[1, { slot: 0 as const, visible: true }]]);
  const [first] = labelSlots(undefined);
  expect(place([name()], { memory })[0]!.slot).toBe(first);
  const board = { left: 45, top: 51, right: 55, bottom: 52 };
  expect(place([name()], { memory, signs: [board] })[0]!.slot).not.toBe(0);
  // Where there is no other place it is still named.
  expect(place([name()], { signs: [{ left: 0, top: 0, right: 100, bottom: 100 }] })).toHaveLength(
    1,
  );
});

it('leaves out a street name that lies over a board, unless it is asked for', () => {
  const street = name({ mode: 'rotated', angle: 0, rank: LabelRank.street, text: 'Burgos Street' });
  expect(place([street], {})).toHaveLength(1);
  const signs = [{ left: 48, top: 49, right: 52, bottom: 51 }];
  expect(place([street], { signs })).toHaveLength(0);
  expect(place([street], { signs: [{ left: 48, top: 60, right: 52, bottom: 61 }] })).toHaveLength(
    1,
  );
  expect(place([street], { signs, focus: [1] })).toHaveLength(1);
});
