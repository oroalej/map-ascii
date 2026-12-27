import { describe, expect, it } from 'vitest';
import type { View, GridPlacement } from './grid';
import { labelCandidate } from './label-candidates';
import { layoutLabels } from './label-layout';
import { boardGround, CLEAR_ZOOMS, LATER_SETTLED, nameRules } from './label-names';
import { labelSlots, type PlaceStability } from './label-stability';
import { createOverlay, LabelRank, repeatDistance, type LabelCandidate } from './labels';
import type { TileLabel } from './raster/geometry';

const landmarks = new Map([
  [1, 'landmark/plaza'],
  [2, 'landmark/bakery'],
]);
const rules = nameRules(
  {
    first: ['landmark/plaza'],
    clear: [{ landmark: 'landmark/plaza', area: [10, 10, 30, 20] }, { area: [40, 0, 50, 5] }],
  },
  (id) => landmarks.get(id),
);

const label = (over: Partial<TileLabel> = {}): TileLabel => ({
  id: 1,
  text: 'Plaza',
  rank: LabelRank.landmark,
  lng: 20,
  lat: 15,
  band: { min: 16 },
  ...over,
});
const view = (zoom: number): View => ({
  camera: { lng: 0, lat: 0, zoom },
  dpr: 1,
  width: 1000,
  height: 1000,
  labelDev: { w: 10, h: 18 },
  cellDev: { w: 5, h: 9 },
  detailZoom: zoom,
});
/** A cell a degree, north up. */
const placement: GridPlacement = {
  grid: { originCol: 0, originRow: 0, shiftX: 0, shiftY: 0 },
  toCell: (lng, lat) => [lng, 40 - lat],
  tileMatrix: () => [],
};
const candidate = (of: TileLabel, zoom: number) =>
  labelCandidate(of, view(zoom), placement, undefined, rules);

describe('which names show first', () => {
  it('leaves out, at the first view, the landmarks that are not main and the small places', () => {
    const bakery = label({ id: 2, text: 'Bakery' });
    const zone = label({ id: 3, text: 'Zone 1', rank: LabelRank.place, band: { min: 13.5 } });
    for (const waiting of [bakery, zone]) {
      expect(candidate(waiting, 17)).toMatchObject({ vis: 0, selectedVis: 1 });
      expect(candidate(waiting, 17.75)).toMatchObject({ vis: 0 });
      expect(candidate(waiting, 17.9)!.vis).toBeCloseTo(0.5);
      expect(candidate(waiting, 18)).toMatchObject({ vis: 1 });
    }
    // Placed after the streets, which are already there when they arrive.
    expect(candidate(bakery, 18)!.rank).toBe(LabelRank.landmarkLater);
    expect(candidate(bakery, LATER_SETTLED)!.rank).toBe(LabelRank.landmark);
    expect(candidate(zone, 18)!.rank).toBe(LabelRank.place);
  });

  it('keeps the main places, the streets, and places without a landmark as they were', () => {
    const street = label({ id: 4, rank: LabelRank.street, band: { min: 15.5 } });
    const unknown = label({ id: 5 });
    for (const shown of [label(), street, unknown]) {
      expect(candidate(shown, 17)).toMatchObject({ vis: 1, rank: shown.rank });
      expect(candidate(shown, 17)!.selectedVis).toBeUndefined();
    }
  });

  it('leaves the small places of the district view alone', () => {
    const zone = label({ id: 3, rank: LabelRank.place, band: { min: 13.5 } });
    expect(candidate(zone, 14)).toMatchObject({ vis: 1 });
  });

  it("hangs a place's own name at the south edge of its ground, and glides it back closer in", () => {
    expect(candidate(label(), 17)).toMatchObject({ col: 20, row: 30 });
    expect(candidate(label(), 18)).toMatchObject({ col: 20, row: 27 });
    expect(candidate(label(), CLEAR_ZOOMS.none)).toMatchObject({ col: 20, row: 25 });
    // Another landmark inside the same ground stays where it is.
    expect(candidate(label({ id: 2 }), 17)).toMatchObject({ col: 20, row: 25 });
    expect(rules.clear(17)).toHaveLength(2);
    expect(rules.clear(CLEAR_ZOOMS.none)).toEqual([]);
  });
});

describe('placing around waiting names and clear ground', () => {
  const area = { left: 0, top: 0, right: 40, bottom: 20 };
  const name = (over: Partial<LabelCandidate> = {}): LabelCandidate => ({
    id: 1,
    text: 'ABCDE',
    rank: LabelRank.landmark,
    col: 20,
    row: 10,
    ...over,
  });
  const place = (names: LabelCandidate[], stability: PlaceStability = {}) =>
    layoutLabels(createOverlay(40, 20), names, area, 1.8, stability, repeatDistance);
  const below = { left: 15, top: 11, right: 25, bottom: 12 };

  it('gives a waiting name no room, unless its place is selected', () => {
    const waiting = name({ id: 2, vis: 0, selectedVis: 1 });
    expect(place([waiting], {})).toEqual([]);
    expect(place([waiting], { selected: 1 })).toEqual([]);
    const [shown] = place([waiting], { selected: 2 });
    expect(shown!.label).toMatchObject({ id: 2, vis: 1 });
    // It takes no name's place while it waits.
    expect(place([waiting, name({ id: 3 })]).map((l) => [l.label.id, l.slot])).toEqual([[3, 0]]);
  });

  it('places a landmark that waited after the streets, and as a landmark once it shows', () => {
    const late = name({ id: 4, rank: LabelRank.landmarkLater });
    const street = name({ id: 5, rank: LabelRank.street });
    const first = (memory = new Map()) => place([late, street], { memory })[0]!.label.id;
    expect(first()).toBe(5);
    expect(first(new Map([[4, { slot: 0 as const, visible: true }]]))).toBe(4);
  });

  it('takes a free side that is off the clear ground, or lies on it if none is', () => {
    expect(place([name()], { clear: [below] })[0]!.slot).toBe(1);
    expect(place([name()], { clear: [area] })[0]!.slot).toBe(labelSlots(undefined)[0]);
  });

  it('keeps a name where it is when the ground under it is clear ground now', () => {
    const memory = new Map([[1, { slot: 0 as const, visible: true }]]);
    expect(place([name()], { memory, clear: [below] })[0]!.slot).toBe(0);
  });
});

it('keeps names off billboards and screens at every zoom', () => {
  const [west, south, east, north] = boardGround([{ id: 'a', at: [123.19, 13.62], facing: 180, width: 12 }])[0]!; // prettier-ignore
  // It faces south, so it is long from west to east.
  expect(west).toBeLessThan(123.19 - 5 / 111_320);
  expect(east).toBeGreaterThan(123.19 + 5 / 111_320);
  expect(north - south).toBeLessThan((east - west) / 2);
  const boards = boardGround(undefined, [{ id: 'b', at: [123.2, 13.62], facing: 90 }]);
  expect(boards[0]![3] - boards[0]![1]).toBeGreaterThan(boards[0]![2] - boards[0]![0]);
  const kept = nameRules({ first: [], clear: [{ area: [0, 0, 1, 1] }] }, () => undefined, boards);
  expect(kept.clear(18)).toHaveLength(2);
  expect(kept.clear(20)).toEqual(boards);
});
