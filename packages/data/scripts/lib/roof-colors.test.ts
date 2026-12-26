import { packRoofColors, readRoofColors, roofNumber, type LngLat } from '@atlas/shared';
import { CityRoofs } from '@atlas/shared/schemas';
import { describe, expect, it } from 'vitest';
import { gridOver, roofColorOf, roofColorsFrom, seeRoofs, type RoofHouse } from './roof-colors';
import { BAND_COUNT, type RoofPicture } from './roof-picture';
import { toUtm } from './utm';

const zone = { zone: 51, south: false };
const HOME: LngLat = [123.19, 13.62];
const [EAST, NORTH] = toUtm(HOME, zone);
/** So many m east and south of the picture's corner. Over a few hundred meters the grid is straight enough. */
const STEP = 1e-4;
const [[ax, ay], [bx, by]] = [
  toUtm([HOME[0] + STEP, HOME[1]], zone),
  toUtm([HOME[0], HOME[1] + STEP], zone),
].map(([x, y]) => [(x - EAST) / STEP, (y - NORTH) / STEP]) as [LngLat, LngLat];
const place = (x: number, y: number): LngLat => {
  const area = ax * by - bx * ay;
  return [HOME[0] + (x * by + y * bx) / area, HOME[1] + (-y * ax - x * ay) / area];
};

const PALETTE = {
  ground: [900, 1000, 700, 2600],
  white: [3600, 3500, 3300, 3700],
  cobalt: [500, 900, 1700, 2600],
  red: [2200, 1000, 800, 2500],
  green: [900, 1500, 1200, 1500],
} as const;
type Color = keyof typeof PALETTE;
type Box = { id: string; x: number; y: number; wide: number; high: number; color: Color };
const SIZE = 60;

/** What the satellite would see of these roofs, m from the corner: each pixel the light of its surroundings. */
function pictureOf(boxes: readonly Box[], [east, south] = [0, 0]): RoofPicture {
  const values = new Uint16Array(SIZE * SIZE * BAND_COUNT);
  // Every 2 m, as step 15 counts.
  const seen = (x: number, y: number) =>
    PALETTE[boxes.find((b) => x > b.x && y > b.y && x < b.x + b.wide && y < b.y + b.high)?.color ?? 'ground']; // prettier-ignore
  for (let i = 0; i < SIZE * SIZE; i++) {
    const sum = [0, 0, 0, 0];
    let all = 0;
    for (let dy = -14; dy <= 14; dy += 2)
      for (let dx = -14; dx <= 14; dx += 2) {
        const weight = Math.exp(-(dx * dx + dy * dy) / (2 * 5.3 ** 2));
        all += weight;
        const color = seen((i % SIZE) * 10 + 5 + dx - east, Math.floor(i / SIZE) * 10 + 5 + dy - south); // prettier-ignore
        color.forEach((v, b) => (sum[b]! += weight * v));
      }
    sum.forEach((v, b) => (values[i * BAND_COUNT + b] = v / all));
  }
  return { zone, west: EAST, north: NORTH, width: SIZE, height: SIZE, values };
}
const houseOf = ({ id, x, y, wide, high }: Box): RoofHouse => ({
  id,
  polygons: [[[place(x, y), place(x + wide, y), place(x + wide, y + high), place(x, y + high), place(x, y)]]], // prettier-ignore
});

/** Four halls, and rows of small houses: red ones in the west, green ones in the east. */
const HALLS: Box[] = (['white', 'cobalt', 'red', 'green'] as const).map(
  (color, i) => ({ id: `osm:way/${color}`, x: 60 + 130 * i, y: 60, wide: 34, high: 26, color }), // prettier-ignore
);
const HOMES: Box[] = Array.from({ length: 160 }, (_, i) => {
  const [col, row] = [i % 16, Math.floor(i / 16)];
  return { id: `osm:way/${i}`, x: 40 + col * 34, y: 180 + row * 36, wide: 12, high: 10, color: col < 8 ? 'red' : 'green' }; // prettier-ignore
});
const TOWN = [...HALLS, ...HOMES];
const BOUNDS = [...place(0, 600), ...place(600, 0)] as [number, number, number, number];

describe('the roofs in a picture', () => {
  it("tells a large roof's own color, and the mix of each block's small ones", () => {
    const picture = pictureOf(TOWN);
    const seen = seeRoofs(TOWN.map(houseOf), picture, [0, 0]);
    expect(seen).toHaveLength(TOWN.length);
    expect(seen[0]!.area).toBeCloseTo(34 * 26, -1.5);
    const file = roofColorsFrom(seen, zone, BOUNDS);
    CityRoofs.parse(packRoofColors(file));
    const roofs = readRoofColors(JSON.parse(JSON.stringify(file)))!;
    for (const { id, color } of HALLS) expect(roofs.own(roofNumber(id))).toBe(color);
    // A small one is not named.
    expect(roofs.own(roofNumber('osm:way/3'))).toBeUndefined();
    const often = (x: number, color: Color) =>
      Array.from({ length: 50 }, (_, i) => roofs.among((i + 0.5) / 50, place(x, 400))).filter((c) => c === color).length / 50; // prettier-ignore
    expect(often(120, 'red')).toBeGreaterThan(0.8);
    expect(often(480, 'green')).toBeGreaterThan(0.8);
    expect(often(480, 'red')).toBeLessThan(0.25);
  });

  it('lays the map over a picture that lies aside of it', () => {
    const picture = pictureOf(TOWN, [8, -4]);
    const look = (shift: [number, number]) =>
      seeRoofs(TOWN.map(houseOf), picture, shift)[0]!.color[0]!;
    expect(look([8, 4])).toBeGreaterThan(look([0, 0]) + 100);
    expect(look([8, 4]) / PALETTE.white[0]).toBeGreaterThan(0.85);
  });

  it('counts a house in the block that the map reads for it, however the grid is turned', () => {
    // Two degrees from the middle of its zone, north on the grid is half a degree off.
    const far: [number, number, number, number] = [120.94, 14.45, 121.12, 14.75];
    const { cols, rows } = gridOver(far, zone);
    const corner: LngLat = [far[0] + (2.5 / cols) * (far[2] - far[0]), far[3] - (3.5 / rows) * (far[3] - far[1])]; // prettier-ignore
    const roof = (id: string, at: LngLat, color: Color) => ({ id, area: 100, at, color: PALETTE[color], around: PALETTE[color], sure: 1 }); // prettier-ignore
    const seen = Array.from({ length: 60 }, (_, i) => i < 30 ? roof(`a/${i}`, corner, 'white') : roof(`b/${i}`, [121.1, 14.46], 'red')); // prettier-ignore
    const roofs = readRoofColors(roofColorsFrom(seen, zone, far))!;
    expect(roofs.among(0.5, corner)).toBe('white');
    expect(roofs.among(0.5, [121.1, 14.46])).toBe('red');
    expect(() => gridOver([120, 14, 121, 15], zone)).toThrow('the region is too large');
  });

  it('says so where there is no roof', () => {
    expect(() => roofColorsFrom([], zone, BOUNDS)).toThrow('no small roof');
  });
});

it('calls colors by their names', () => {
  for (const [name, color] of [
    ['white', [3500, 3400, 3200, 3500]],
    ['pale', [2000, 1950, 1800, 2200]],
    ['gray', [1200, 1200, 1100, 1700]],
    ['tan', [1900, 1500, 1200, 2300]],
    ['rust', [1800, 1250, 1000, 2300]],
    ['red', [2200, 1100, 900, 2500]],
    ['blue', [1200, 1500, 1900, 2300]],
    // Bright in infrared as leaves are, but blue.
    ['cobalt', [500, 900, 1700, 2900]],
    ['green', [900, 1500, 1200, 1700]],
    // Leaves.
    [undefined, [500, 800, 450, 3000]],
  ] as const)
    expect(roofColorOf(color)).toBe(name);
});
