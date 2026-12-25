import { expect, it } from 'vitest';
import { packAreas } from '../life/areas';
import { LifeLine } from '../life/geometry';
import { lngLatToTile } from '../raster/tile-space';
import { riverOn } from './fishing-testing';
import { metersTo, placeAt } from './frog-testing';
import { Shore } from './shore';

const shoreOf = (...tiles: ReturnType<typeof riverOn>['tile'][]) => {
  const shore = new Shore();
  shore.update(tiles);
  return shore;
};

it('knows where the water is and how far it reaches', () => {
  const { tile } = riverOn({ wide: 30 });
  const shore = shoreOf(tile);
  expect(shore.wet(placeAt(5, 14))).toBe(true);
  expect(shore.wet(placeAt(5, 16))).toBe(false);
  // North over the river, from 4 m south of its middle.
  const [behind, ahead] = shore.reach(placeAt(0, 4), [0, 1], 90)!;
  expect(behind).toBeCloseTo(-11, 1);
  expect(ahead).toBeCloseTo(19, 1);
  expect(shore.reach(placeAt(0, 40), [0, 1], 90)).toBeUndefined();
  // Along it there is no end within so many meters.
  expect(shore.reach(placeAt(0, 4), [1, 0], 25)).toEqual([-25, 25]);
  expect(shore.knows(placeAt(0, 0))).toBe(true);
  expect(shore.knows(placeAt(5000, 0))).toBe(false);
});

it('says where in a view there is water at all', () => {
  const { tile } = riverOn({ wide: 30 });
  const shore = shoreOf(tile);
  const view = (north: number, south: number) => {
    const [[west, top], [east, bottom]] = [placeAt(-20, north), placeAt(20, south)];
    return [west, bottom, east, top] as const;
  };
  // As wide as the view, and some 30 m further than the banks.
  const [west, south, east, north] = shore.around(view(-200, 200))!;
  expect([west, east]).toEqual([view(0, 1)[0], view(0, 1)[2]]);
  expect(metersTo([west, north])[1]).toBeCloseTo(-15 - 33, -1);
  expect(metersTo([west, south])[1]).toBeCloseTo(15 + 33, -1);
  expect(shore.around(view(-300, -100))).toBeUndefined();
  expect(shoreOf().around(view(-200, 200))).toBeUndefined();
});

it('takes water that a tile cuts in two for one, keeps off islands, and reads packed tiles alike', () => {
  const { tile } = riverOn({ wide: 30 });
  const units = (spot: readonly [number, number]) => {
    const { x, y } = lngLatToTile(tile.tile, ...placeAt(...spot));
    return { x, y };
  };
  const box = (west: number, north: number, east: number, south: number) =>
    ([[west, north], [east, north], [east, south], [west, south]] as const).map(units); // prettier-ignore
  tile.life.areas = [
    { kind: 'blocked', water: true, rings: [box(-60, -15, 0, 15), box(-40, -3, -30, 3)] },
    { kind: 'blocked', water: true, rings: [box(0.1, -15, 60, 15)] },
    { kind: 'blocked', rings: [box(60, -15, 200, 15)] },
  ];
  const packed = { ...tile, life: { ...tile.life } };
  packAreas(packed.life);
  for (const shore of [shoreOf(tile), shoreOf(packed)]) {
    const [behind, ahead] = shore.reach(placeAt(-10, 0), [1, 0], 90)!;
    expect(behind).toBeCloseTo(-20, 1);
    expect(ahead).toBeCloseTo(70, 1);
    expect(shore.wet(placeAt(-35, 0))).toBe(false);
    expect(shore.wet(placeAt(-35, 8))).toBe(true);
    // A house is no water.
    expect(shore.wet(placeAt(100, 0))).toBe(false);
  }
});

it('finds the bridges over it', () => {
  const shore = shoreOf(riverOn({ bridges: [50] }).tile);
  expect(shore.bridged(placeAt(40, 5), 12)).toBe(true);
  expect(shore.bridged(placeAt(30, 5), 12)).toBe(false);
  expect(shoreOf(riverOn().tile).bridged(placeAt(50, 5), 12)).toBe(false);
  // One in many pieces, of which some lie over the water from end to end; and a road along the bank.
  const { tile } = riverOn({ wide: 40 });
  const { life } = tile;
  const piers = [-60, -8, 0, 8, 60].map((south) => [-30, south] as const);
  const bank = [-28, -27].map((south) => [70 * (south + 27.5), south] as const);
  const lines = [piers, bank].map((line) =>
    line.flatMap((spot) => {
      const { x, y } = lngLatToTile(tile.tile, ...placeAt(...spot));
      return [x, y];
    }),
  );
  life.coords = Float32Array.from(lines.flat());
  life.starts = Uint32Array.from([0, 5, 7]);
  life.kinds = Uint8Array.from([LifeLine.path, LifeLine.roadMinor]);
  const long = shoreOf(tile);
  for (const south of [-19, -4, 0, 4, 19])
    expect(long.bridged(placeAt(-24, south), 7), `${south} m south`).toBe(true);
  expect(long.bridged(placeAt(-14, 0), 7)).toBe(false);
  expect(long.bridged(placeAt(0, -18), 12)).toBe(false);
});

it('says whether its tiles are others', () => {
  const [one, two] = [riverOn().tile, riverOn().tile];
  const shore = new Shore();
  expect(shore.update([one])).toBe(true);
  expect(shore.update([one])).toBe(false);
  expect(shore.update([one, two])).toBe(true);
  expect(shore.update([])).toBe(true);
});

it('goes by the bed that a low river leaves dry, and tells what a high one covers', () => {
  const river = riverOn({ wide: 40 });
  const shore = new Shore();
  expect(shore.update([river.tile])).toBe(true);
  expect(shore.update([river.tile], -1)).toBe(true);
  expect(shore.update([river.tile], -1)).toBe(false);
  const drawn = river.landAt(-1);
  const seen = { water_river: 0, river_bed: 0, grass: 0 };
  for (let i = 0; i < 400; i++) {
    // The tile ends some 70 m to the east, and what is there is the next one's to say.
    const [east, south] = [-125.3 + ((i * 37) % 190), -24.2 + ((i * 7) % 48)];
    const is = drawn(east, south) as keyof typeof seen;
    seen[is]++;
    expect(shore.wet(placeAt(east, south))).toBe(is === 'water_river');
    expect(shore.bare(placeAt(east, south))).toBe(is === 'river_bed');
    // Across it, from the water to where that ends.
    const across = shore.reach(placeAt(east, south), [0, 1], 90);
    expect(!!across).toBe(is === 'water_river');
    if (!across) continue;
    for (const [end, out] of [
      [across[0], -1],
      [across[1], 1],
    ] as const) {
      expect(drawn(east, south - end + 0.05 * out)).toBe('water_river');
      expect(drawn(east, south - end - 0.15 * out)).toBe('river_bed');
    }
  }
  for (const count of Object.values(seen)) expect(count).toBeGreaterThan(20);

  // Over its banks it is no place for anybody, though there is water.
  shore.update([river.tile], 1);
  expect(shore.wet(placeAt(0, 19))).toBe(true);
  expect(shore.wet(placeAt(0, 21))).toBe(false);
  expect(shore.floods(placeAt(0, 21))).toBe(true);
  expect(shore.floods(placeAt(0, 32))).toBe(false);
  expect(shore.reach(placeAt(0, 4), [0, 1], 90)![0]).toBeCloseTo(-16, 1);
});
