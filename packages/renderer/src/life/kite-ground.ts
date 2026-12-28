/**
 * Where a kite can fly (SPEC.md §4 "Kites"): open land of a tile, looked over on a small grid once
 * there is wind for it. Whoever flies one stands clear of streets, water, houses and trees, off a crop
 * that is standing, and with open ground downwind for the whole string (life/kites.ts).
 */
import { metersPerUnit, TILE_EXTENT, tileToLngLat, type TileAddress } from '@atlas/shared';
import type { Standing } from '../fields/bare';
import type { TilePoint } from '../raster/geometry';
import { areasOf } from './areas';
import { LifeLine, unpackFootprints, type LifeGeometry } from './geometry';

export const KITE_GROUND = {
  /** Only the deepest tiles are looked over: some 600 m a side in the tropics. */
  zoom: 16,
  /** Cells along a tile's side, 4 to 5 m each. */
  cells: 128,
  /** The least open land in one piece, hectares. */
  hectares: 1,
  /** How far nobody stands from a street's edge and from a path's or a track's middle, m. */
  street: 8,
  track: 6,
  path: 1,
  /** Those who launch a kite run so far upwind with it, m, or less where there is less room. */
  runs: [9, 5],
  /** The ground under a string, m downwind and radians aside: how open it is, and how much stands there. */
  along: [12, 20, 28, 36, 44, 52, 60, 68],
  aside: [-0.44, 0, 0.44],
  open: 0.7,
  tall: 0.1,
  /** Where somebody asks for one (`kiteSpotNear`), a string of half the length does too, over so many of `along`. */
  short: 4,
  /** Nobody flies one so near a tile's side, m: the next tile has kites of its own. */
  side: 70,
  /** The way home is looked for so far around, m, in so many directions. */
  home: 110,
  ways: 16,
} as const;

/** What a cell is. */
const Cell = {
  /** Field or lawn, of a piece that is large enough. */
  open: 1,
  farmland: 2,
  /** Houses and crowns, which a string would catch on. */
  tall: 4,
  /** Water, walls, streets and tracks, where nobody stands either. */
  barred: 8,
  /** Streets and paths, which people come by. */
  way: 16,
  /** Farmland with a crop on it, or people at work (fields/bare.ts). */
  crop: 32,
} as const;

/** Somewhere to fly a kite, in tile units, and how far upwind one can run to get there, m. */
export type KiteSpot = TilePoint & { run: number; open: boolean; short?: true };
type Ground = {
  cells: Uint8Array;
  perMeter: number;
  /** What `spots` were looked for with. */
  wind?: readonly [number, number];
  crops?: string;
  spots: KiteSpot[];
};

const N = KITE_GROUND.cells,
  UNIT = TILE_EXTENT / N;
const cellOf = (x: number, y: number) =>
  x < 0 || y < 0 || x >= TILE_EXTENT || y >= TILE_EXTENT
    ? -1
    : Math.floor(y / UNIT) * N + Math.floor(x / UNIT);

/** Gives each cell with its middle in a polygon this `bit`. */
function fill(cells: Uint8Array, rings: readonly (readonly TilePoint[])[], bit: number) {
  let top = Infinity,
    bottom = -Infinity;
  for (const { y } of rings[0] ?? []) {
    top = Math.min(top, y);
    bottom = Math.max(bottom, y);
  }
  const cuts: number[] = [];
  const last = Math.min(N - 1, Math.floor(bottom / UNIT));
  for (let row = Math.max(0, Math.floor(top / UNIT)); row <= last; row++) {
    const y = (row + 0.5) * UNIT;
    cuts.length = 0;
    for (const ring of rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [a, b] = [ring[i]!, ring[j]!];
        if (a.y > y !== b.y > y) cuts.push(a.x + ((y - a.y) * (b.x - a.x)) / (b.y - a.y));
      }
    cuts.sort((a, b) => a - b);
    for (let k = 0; k + 1 < cuts.length; k += 2)
      for (
        let col = Math.max(0, Math.ceil(cuts[k]! / UNIT - 0.5));
        col < N && (col + 0.5) * UNIT < cuts[k + 1]!;
        col++
      )
        cells[row * N + col]! |= bit;
  }
}

/** Gives each cell with its middle within `reach` of a line this `bit`. */
function trace(
  cells: Uint8Array,
  coords: ArrayLike<number>,
  first: number,
  end: number,
  reach: number,
  bit: number,
) {
  const far = Math.max(reach, UNIT / 2);
  for (let v = first; v + 1 < end; v++) {
    const [ax, ay] = [coords[v * 2]!, coords[v * 2 + 1]!];
    const [dx, dy] = [coords[v * 2 + 2]! - ax, coords[v * 2 + 3]! - ay];
    const from = (a: number, d: number) =>
      Math.max(0, Math.floor((Math.min(a, a + d) - far) / UNIT));
    const to = (a: number, d: number) =>
      Math.min(N - 1, Math.floor((Math.max(a, a + d) + far) / UNIT));
    for (let row = from(ay, dy); row <= to(ay, dy); row++)
      for (let col = from(ax, dx); col <= to(ax, dx); col++) {
        const [px, py] = [(col + 0.5) * UNIT - ax, (row + 0.5) * UNIT - ay];
        const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)));
        if (Math.hypot(px - dx * t, py - dy * t) <= far) cells[row * N + col]! |= bit;
      }
  }
}

/** Leaves only pieces of so many cells open. */
function dropSmall(cells: Uint8Array, least: number) {
  const seen = new Uint8Array(cells.length);
  for (let start = 0; start < cells.length; start++) {
    if (seen[start] || !(cells[start]! & Cell.open)) continue;
    const piece = [start];
    seen[start] = 1;
    // Grows while it is gone through.
    for (const at of piece)
      for (const next of [at % N && at - 1, (at + 1) % N && at + 1, at - N, at + N]) {
        if (next <= 0 || next >= cells.length || seen[next] || !(cells[next]! & Cell.open))
          continue;
        seen[next] = 1;
        piece.push(next);
      }
    if (piece.length < least) for (const at of piece) cells[at]! &= ~Cell.open;
  }
}

const grounds = new WeakMap<LifeGeometry, Ground | null>();
/** A tile's grid, made once; nothing for one with too little open land. */
function groundOf(tile: TileAddress, geo: LifeGeometry): Ground | null {
  const known = grounds.get(geo);
  if (known !== undefined) return known;
  const perMeter = 1 / metersPerUnit(tile);
  const cells = new Uint8Array(N * N);
  // Graves are on a lawn too.
  const graves = new Set(geo.cemeteryAreas?.map(({ id }) => id));
  for (const { id, kind, rings } of unpackFootprints(geo.fields))
    if (!graves.has(id)) fill(cells, rings, Cell.open | (kind === 'farmland' ? Cell.farmland : 0));
  const least = (KITE_GROUND.hectares * 10_000 * perMeter * perMeter) / (UNIT * UNIT);
  let ground: Ground | null = null;
  if (cells.reduce((sum, cell) => sum + (cell & Cell.open), 0) >= least) {
    for (const { kind, rings, water } of areasOf(geo) ?? [])
      if (kind === 'blocked') fill(cells, rings, water ? Cell.barred : Cell.tall);
      else if (kind === 'parking-exclusion' || kind === 'grove') fill(cells, rings, Cell.tall);
    const { coords, starts, kinds, widths, obstacles, obstacleStarts } = geo;
    for (let line = 0; line < kinds.length; line++) {
      const kind = kinds[line]!;
      if (kind === LifeLine.plaza) continue;
      const [first, end] = [starts[line]!, starts[line + 1]!];
      const street = kind <= LifeLine.roadMinor;
      const clear =
        (widths[line] ?? 0) / 2 +
        KITE_GROUND[street ? 'street' : kind === LifeLine.path ? 'path' : 'track'];
      trace(cells, coords, first, end, clear * perMeter, kind === LifeLine.path ? Cell.way : street ? Cell.way | Cell.barred : Cell.barred); // prettier-ignore
    }
    for (let i = 0; i + 1 < obstacleStarts.length; i++)
      trace(cells, obstacles, obstacleStarts[i]!, obstacleStarts[i + 1]!, 0, Cell.barred);
    for (let at = 0; at < cells.length; at++)
      if (cells[at]! & (Cell.tall | Cell.barred)) cells[at]! &= ~Cell.open;
    dropSmall(cells, least);
    if (cells.some((cell) => cell & Cell.open)) ground = { cells, perMeter, spots: [] };
  }
  grounds.set(geo, ground);
  return ground;
}

/** Marks the crops in a tile's grid; other crops make other spots. */
function plant(ground: Ground, tile: TileAddress, crops: Standing) {
  if (ground.crops === crops.key) return;
  const { cells } = ground;
  for (let i = 0; i < cells.length; i++) {
    if (!(cells[i]! & Cell.farmland)) continue;
    const middle = { x: ((i % N) + 0.5) * UNIT, y: (Math.floor(i / N) + 0.5) * UNIT };
    if (crops.at(tileToLngLat(tile, middle))) cells[i]! |= Cell.crop;
    else cells[i]! &= ~Cell.crop;
  }
  ground.crops = crops.key;
  delete ground.wind;
}
/** Whether a string of the lengths `along` has open ground under it, from a place on. */
function coneOver(
  { cells, perMeter }: Ground,
  wind: readonly [number, number],
  along: readonly number[],
) {
  const cone = KITE_GROUND.aside.flatMap((turn) => {
    const [cos, sin] = [Math.cos(turn) * perMeter, Math.sin(turn) * perMeter];
    const [dx, dy] = [wind[0] * cos - wind[1] * sin, wind[0] * sin + wind[1] * cos];
    return along.map((far) => [dx * far, dy * far] as const);
  });
  return (x: number, y: number) => {
    let [open, tall] = [0, 0];
    for (const [dx, dy] of cone) {
      const under = cells[cellOf(x + dx, y + dy)] ?? Cell.barred;
      if (under & Cell.open) open++;
      if (under & Cell.tall) tall++;
    }
    return open >= cone.length * KITE_GROUND.open && tall <= cone.length * KITE_GROUND.tall;
  };
}
/** How far upwind of a place there is room to run, m. */
const runFrom = (
  geo: LifeGeometry,
  perMeter: number,
  { x, y }: TilePoint,
  wind: readonly [number, number],
): number =>
  KITE_GROUND.runs.find((far) =>
    [far / 2, far].every((m) =>
      standsClear(geo, { x: x + wind[0] * m * perMeter, y: y + wind[1] * m * perMeter }),
    ),
  ) ?? 0;

/**
 * Where one can fly nearest to a place that somebody asks for, no further off than `reach`, m, and that
 * is `free`: anywhere with room for a string, if need be a shorter one.
 */
export function kiteSpotNear(
  tile: TileAddress,
  geo: LifeGeometry,
  wind: readonly [number, number],
  crops: Standing,
  to: TilePoint,
  reach: number,
  free: (spot: KiteSpot) => boolean,
): (KiteSpot & { off: number }) | undefined {
  const ground = tile.z === KITE_GROUND.zoom ? groundOf(tile, geo) : null;
  if (!ground) return;
  plant(ground, tile, crops);
  const { cells, perMeter } = ground;
  const [long, short] = [KITE_GROUND.along.length, KITE_GROUND.short].map((n) =>
    coneOver(ground, wind, KITE_GROUND.along.slice(0, n)),
  ) as [ReturnType<typeof coneOver>, ReturnType<typeof coneOver>];
  const near: { x: number; y: number; off: number }[] = [];
  const cell = (v: number) => Math.min(N - 1, Math.max(0, Math.floor(v / UNIT)));
  const far = reach * perMeter;
  for (let row = cell(to.y - far); row <= cell(to.y + far); row++)
    for (let col = cell(to.x - far); col <= cell(to.x + far); col++) {
      const [x, y] = [(col + 0.5) * UNIT, (row + 0.5) * UNIT];
      const off = Math.hypot(x - to.x, y - to.y) / perMeter;
      if (off <= reach && standsClear(geo, { x, y })) near.push({ x, y, off });
    }
  near.sort((a, b) => a.off - b.off);
  for (const { x, y, off } of near) {
    const tight = !long(x, y);
    if (tight && !short(x, y)) continue;
    const open = !!(cells[cellOf(x, y)]! & Cell.open);
    const spot = { x, y, open, run: runFrom(geo, perMeter, { x, y }, wind), ...(tight && { short: true as const }) }; // prettier-ignore
    if (free(spot)) return { ...spot, off };
  }
  return;
}

/**
 * Where in a tile kites fly while the wind blows along `wind` (a unit vector, x east and y south):
 * on lawns and bare fields, or else at the edge of a crop that stands.
 */
export function kiteSpots(
  tile: TileAddress,
  geo: LifeGeometry,
  wind: readonly [number, number],
  crops: Standing,
): readonly KiteSpot[] {
  if (tile.z !== KITE_GROUND.zoom) return [];
  const ground = groundOf(tile, geo);
  if (!ground) return [];
  if (ground.wind?.[0] === wind[0] && ground.wind[1] === wind[1] && ground.crops === crops.key)
    return ground.spots;
  const { cells, perMeter } = ground;
  plant(ground, tile, crops);
  const flies = coneOver(ground, wind, KITE_GROUND.along);
  const spots: KiteSpot[] = [];
  const side = KITE_GROUND.side * perMeter;
  for (let row = 0; row < N; row += 2)
    for (let col = 0; col < N; col += 2) {
      const own = cells[row * N + col]!;
      const [x, y] = [(col + 0.5) * UNIT, (row + 0.5) * UNIT];
      if (!standsClear(geo, { x, y })) continue;
      if (Math.min(x, TILE_EXTENT - x, y, TILE_EXTENT - y) < side) continue;
      if (!flies(x, y)) continue;
      spots.push({ x, y, run: runFrom(geo, perMeter, { x, y }, wind), open: !!(own & Cell.open) });
    }
  ground.wind = wind;
  // Out in the open if they can, then where they get home from, and then with room for a run.
  const best = [
    ({ open }: KiteSpot) => open,
    (spot: KiteSpot) => homeOf(geo, spot).way,
    ({ run }: KiteSpot) => run > 0,
  ].reduce((left, good) => {
    const some = left.filter(good);
    return some.length ? some : left;
  }, spots);
  return (ground.spots = best);
}

/** Whether someone can stand at a place of a tile that has kites. */
export function standsClear(geo: LifeGeometry, { x, y }: TilePoint): boolean {
  const cell = grounds.get(geo)?.cells[cellOf(x, y)] ?? Cell.barred;
  return !(cell & (Cell.tall | Cell.barred | Cell.crop));
}

/**
 * Whether a kite can come down at `to`, where one can stand all around, and whoever runs after it from
 * `from` gets there past water, streets, houses and trees; through a crop, if they have to.
 */
export function landsClear(geo: LifeGeometry, from: TilePoint, to: TilePoint): boolean {
  const { cells } = grounds.get(geo) ?? {};
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const steps = Math.ceil(Math.hypot(dx, dy) / UNIT);
  for (let n = 1; n < steps; n++) {
    const cell = cells?.[cellOf(from.x + (dx * n) / steps, from.y + (dy * n) / steps)];
    if ((cell ?? Cell.barred) & (Cell.tall | Cell.barred)) return false;
  }
  const around = [-UNIT, 0, UNIT];
  return around.every((x) => around.every((y) => standsClear(geo, { x: to.x + x, y: to.y + y })));
}

/**
 * Where whoever flies one comes from and goes back to: a `way` near by, which is a street or a path,
 * or else some way off. They go round a crop if they can, and if not they cross it as the people of
 * the farms do, rather along its rows than aslant.
 */
export function homeOf(geo: LifeGeometry, spot: TilePoint): TilePoint & { way: boolean } {
  const ground = grounds.get(geo);
  if (!ground) return { ...spot, way: false };
  const { cells, perMeter } = ground;
  const [across, aslant, lost] = [100, 200, 1000];
  let home: TilePoint = spot,
    best = Infinity;
  for (let i = 0; i < KITE_GROUND.ways; i++) {
    const turn = (2 * Math.PI * i) / KITE_GROUND.ways;
    const [dx, dy] = [Math.cos(turn) * UNIT, Math.sin(turn) * UNIT];
    let trod = 0;
    for (let n = 1; n * UNIT <= KITE_GROUND.home * perMeter; n++) {
      const p = { x: spot.x + dx * n, y: spot.y + dy * n };
      const cell = cells[cellOf(p.x, p.y)];
      if (cell === undefined || cell & Cell.tall || (cell & Cell.barred && !(cell & Cell.way)))
        break;
      // A path or a street that is mapped over farmland is no crop.
      if ((cell & (Cell.crop | Cell.way)) === Cell.crop) trod = i % 4 ? aslant : across;
      // A way near by, and without one as far off as there is room.
      const cost = cell & Cell.way ? trod + n : trod ? Infinity : lost - n;
      if (cost < best) [home, best] = [p, cost];
      if (cell & Cell.way) break;
    }
  }
  return { x: home.x, y: home.y, way: best < lost / 2 };
}
