/**
 * Where a tile has light at night, for the city's glow from afar (drawings/glow.ts): what is built
 * and lit in each cell of a coarse grid on the ground, by whose hours it keeps. The tile worker
 * writes it. The grid is the same at every tile zoom, so a place has the same light in all of them.
 */
import { EXTENT, insidePolygon, type TilePoint } from './tile-space';

/** Its cells have the size of a tile at this zoom: some 37 m in the tropics. */
export const GLOW_ZOOM = 20;
/** Coarser tiles have no buildings. */
const GLOW_TILE_ZOOM = 14;
/** How many cells a tile has a side. */
export const glowCells = (z: number) => 2 ** (GLOW_ZOOM - z);

/** Whose hours a light keeps. */
export const Lit = {
  home: 0,
  /** A shop, a restaurant or a hotel, each until an hour of its own. */
  shop: 1,
  /** A market or a mall, and another roof as large as one. */
  market: 2,
  /** A school, an office or a town hall. */
  day: 3,
  /** A hospital, a terminal, a fuel station: all night. */
  always: 4,
  major: 5,
  mid: 6,
  minor: 7,
} as const;
/** Which column and row of its tile's, whose hours, how much, and a number of its own for a shop. */
export const GLOW_STRIDE = 5;

/** How much light, in cells full of it, there is to a m² of each and to each one. */
const HALL = 1500;
const TRADE =
  /^(shop=|tourism=(hotel|motel|hostel)|amenity=(restaurant|fast_food|cafe|bar|pub|food_court|cinema|nightclub|casino|marketplace)|building=(retail|commercial|supermarket|hotel))/;
const OPEN_ALL_NIGHT =
  /^amenity=(fuel|bus_station|hospital|clinic|police|fire_station|ferry_terminal)$/;
const BY_DAY =
  /^(amenity=(townhall|library|courthouse|kindergarten|school|college|university)|building=(school|college|university|office|public|industrial|government))/;
const HOMES = /^building=(house|residential|apartments|terrace|detached|dormitory)$/;

/** Whose hours a building keeps, and how brightly it is lit, or undefined: a ruin, or a church by night. */
export function litBy(
  className: string,
  kind: string,
  front: boolean,
  area: number,
): readonly [lit: number, light: number] | undefined {
  if (
    className === 'building_hospital' ||
    className === 'building_station' ||
    OPEN_ALL_NIGHT.test(kind)
  )
    return [Lit.always, 1.2];
  if (className === 'building_market') return [Lit.market, 1.3];
  if (className === 'building_school' || BY_DAY.test(kind)) return [Lit.day, 0.4];
  if (className === 'building_religious') return [Lit.day, 0.5];
  if (className !== 'building') return undefined;
  if (area < HALL && (front || TRADE.test(kind))) return [Lit.shop, 1];
  if (HOMES.test(kind) || area < HALL) return [Lit.home, 0.6];
  return [Lit.market, front || TRADE.test(kind) ? 1.2 : 0.6];
}

/** How much light a cell's width of a street gives. */
const STREETS: Partial<Record<number, number>> = {
  [Lit.major]: 0.5,
  [Lit.mid]: 0.32,
  [Lit.minor]: 0.07,
};
/** What stands for less than so much of a cell, by itself, lights as much. */
const LEAST: Partial<Record<number, number>> = {
  [Lit.shop]: 0.9,
  [Lit.market]: 1,
  [Lit.always]: 1.2,
};

export class GlowBuilder {
  private readonly cells: number;
  /** Cell and kind → how much. */
  private readonly sums = new Map<number, number>();
  private readonly shops: number[] = [];

  /** `unitMeters`: a tile unit, m. */
  constructor(
    z: number,
    private readonly unitMeters: number,
  ) {
    this.cells = z >= GLOW_TILE_ZOOM ? glowCells(z) : 0;
  }

  private cellOf({ x, y }: TilePoint): [number, number] | undefined {
    if (!(x >= 0 && y >= 0 && x < EXTENT && y < EXTENT) || this.cells < 1) return undefined;
    return [Math.floor((x / EXTENT) * this.cells), Math.floor((y / EXTENT) * this.cells)];
  }
  private add(p: TilePoint, lit: number, light: number) {
    const cell = this.cellOf(p);
    if (!cell) return;
    const at = (cell[1] * this.cells + cell[0]) * 8 + lit;
    this.sums.set(at, (this.sums.get(at) ?? 0) + light);
  }

  /** A building, or a place that is only a point: its middle, m², and its outline if it is a large one. */
  place(
    [lit, light]: readonly [lit: number, light: number],
    middle: TilePoint,
    area: number,
    seed: number,
    polygon?: readonly (readonly TilePoint[])[],
  ) {
    const step = EXTENT / this.cells;
    const full = (step * this.unitMeters) ** 2;
    if (lit === Lit.shop) {
      const cell = this.cellOf(middle);
      if (cell) this.shops.push(...cell, lit, light * Math.max(LEAST[lit]!, area / full), seed);
      return;
    }
    // A large one lights every cell it covers, whichever tile that is in.
    let covered = 0;
    if (polygon && area > full) {
      const xs = polygon[0]!.map((p) => p.x);
      const ys = polygon[0]!.map((p) => p.y);
      const first = (all: number[]) => Math.max(0, Math.floor(Math.min(...all) / step));
      const last = (all: number[]) => Math.min(this.cells - 1, Math.floor(Math.max(...all) / step));
      for (let row = first(ys); row <= last(ys); row++)
        for (let column = first(xs); column <= last(xs); column++) {
          const p = { x: (column + 0.5) * step, y: (row + 0.5) * step };
          if (!insidePolygon(polygon, p)) continue;
          covered++;
          this.add(p, lit, light);
        }
    }
    if (!covered)
      this.add(middle, lit, light * Math.max(LEAST[lit] ?? 0, Math.min(1, area / full)));
  }

  /** A street: as much light as there is of it in each cell. */
  street(line: readonly TilePoint[], lit: number) {
    const step = EXTENT / this.cells;
    for (let i = 1; i < line.length; i++) {
      const [a, b] = [line[i - 1]!, line[i]!];
      const long = Math.hypot(b.x - a.x, b.y - a.y) / step;
      const parts = Math.max(1, Math.ceil(long * 2));
      for (let k = 0; k < parts; k++) {
        const t = (k + 0.5) / parts;
        this.add(
          { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t },
          lit,
          (STREETS[lit]! * long) / parts,
        );
      }
    }
  }

  finish(): Float32Array | undefined {
    if (!this.sums.size && !this.shops.length) return undefined;
    const out = [...this.shops];
    for (const [at, light] of this.sums) {
      const cell = Math.floor(at / 8);
      out.push(cell % this.cells, Math.floor(cell / this.cells), at % 8, light, 0);
    }
    return Float32Array.from(out);
  }
}
