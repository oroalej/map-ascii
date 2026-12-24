/**
 * Where frogs sit (wildlife/frogs.ts): a lattice over the whole world, each cell of it with one
 * place at most that suits a frog, always the same one. So they stay where they are however the map
 * is moved or zoomed; coming closer only shows more of them.
 */
import { localMetricProjection } from '@atlas/shared';
import { project, unproject } from '../camera';
import { classId, type RenderClass } from '../classes';
import { cellHash } from '../glyphs/select';
import type { ClassRead } from '../in-view';
import { sample } from '../life/exhaust';
import { puddleAt } from '../life/puddles';
import { MERCATOR_METERS } from '../raster/tile-space';
import type { LngLat, WildScene } from './scene';

export type Home = 'field' | 'bank' | 'puddle';
export const SITES = {
  /** A px of the map at this zoom is a cell of the lattice, about 9.3 m a side in the tropics. */
  zoom: 13,
  /** How many places in its cell a frog looks at, and how far they keep from the cell's rim. */
  tries: 6,
  rim: 0.15,
  /**
   * How many there are in a view of so many `characters`, and fewer in a smaller one: where it is
   * all field, along water that runs right through it, and how many look for a puddle where it is
   * all paved, which few of them find.
   */
  count: { field: 7, bank: 6, puddle: 90 },
  characters: 25_000,
  /** The most of the cells that have one, so they keep apart in the closest view. */
  share: { field: 0.2, bank: 0.4, puddle: 0.9 },
  /** How far from the water's edge a bank reaches, on land and in the water, m. */
  bank: 1.6,
  /** How far from a kerb it still sits on a street, where nobody drives, m. */
  kerb: 0.9,
  /** How deep a puddle has to be for one (life/puddles.ts). */
  deep: 0.05,
  most: 14,
} as const;

/** What a frog makes of the ground: `none` is where it can't go. */
export type Ground = 'field' | 'soft' | 'water' | 'paved' | 'street' | 'none';
const GROUNDS: readonly (readonly [Ground, readonly RenderClass[]])[] = [
  ['field', ['farmland']],
  ['soft', ['terrain', 'grass', 'park', 'planting', 'pitch', 'river_bed']],
  // No frog lives in the sea.
  ['water', ['water_river', 'water_stream', 'water_area']],
  ['paved', ['paving', 'path', 'parking']],
  ['street', ['road_major', 'road_mid', 'road_minor']],
];
const grounds = new Map<number, Ground>([
  [0, 'soft'],
  ...GROUNDS.flatMap(([ground, names]) => names.map((name) => [classId(name), ground] as const)),
]);

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const; // prettier-ignore

/** The ground on screen, by meters east and south of `from`. */
export class Underfoot {
  private readonly from: readonly [number, number];
  /** Cells of the read in a meter. */
  private readonly per: readonly [number, number];
  constructor(
    private readonly read: ClassRead,
    from: LngLat,
  ) {
    const [col, row] = read.toCell(...from);
    const [right, down] = read.toCell(...localMetricProjection([...from]).from([100, -100]));
    this.from = [col, row];
    this.per = [(right - col) / 100, (down - row) / 100];
  }
  /** The class there (classes.ts): undefined off the screen, where nothing is known. */
  classAt(east: number, south: number): number | undefined {
    const { texels, left, top, width, height } = this.read;
    const x = Math.floor(this.from[0] + east * this.per[0]) - left,
      y = Math.floor(this.from[1] + south * this.per[1]) - top;
    if (x < 0 || y < 0 || x >= width || y >= height) return undefined;
    return texels[4 * (y * width + x)];
  }
  /** What a frog makes of that. */
  at(east: number, south: number): Ground | undefined {
    const cls = this.classAt(east, south);
    return cls === undefined ? undefined : (grounds.get(cls) ?? 'none');
  }
  /** Whether some of what lies `far` meters round there is like that. */
  near(east: number, south: number, far: number, is: (ground: Ground) => boolean): boolean {
    return AROUND.some(([x, y]) => {
      const ground = this.at(east + x * far, south + y * far);
      return ground !== undefined && is(ground);
    });
  }
  /** How deep the water stands in a hollow of the paving, on streets this `wet`: dry from 0 down. */
  puddle(east: number, south: number, wet: number): number {
    const ground = this.at(east, south);
    if (ground !== 'paved' && ground !== 'street') return -1;
    // As the look around does (in-view.ts `puddlesShow`): more stands by the kerbs.
    const kerb = ground === 'street' && this.near(east, south, SITES.kerb, (g) => g !== 'street');
    return this.hollow(east, south, wet, kerb);
  }
  /** The same whatever the cell there is taken for, by a kerb or not. */
  hollow(east: number, south: number, wet: number, kerb: boolean): number {
    if (!this.read.ground) return -1;
    const { meterOrigin: from, meterStep: step } = this.read.ground;
    const [x, y] = [0, 1].map(
      (i) => from[i]! + (this.from[i]! + [east, south][i]! * this.per[i]!) * step[i]!,
    ) as [number, number];
    return puddleAt([x, y], kerb ? 0.5 : 1, wet);
  }
  /** Who could sit there, if anyone. */
  home(east: number, south: number, wet: number): Home | undefined {
    const ground = this.at(east, south);
    if (ground === 'water')
      return this.near(east, south, SITES.bank, (g) => g === 'soft' || g === 'field')
        ? 'bank'
        : undefined;
    if (ground === 'soft' || ground === 'field')
      return this.near(east, south, SITES.bank, (g) => g === 'water')
        ? 'bank'
        : ground === 'field'
          ? 'field'
          : undefined;
    if (ground === 'street' && !this.near(east, south, SITES.kerb, (g) => g !== 'street')) return;
    return this.puddle(east, south, wet) > SITES.deep ? 'puddle' : undefined;
  }
}

export type Site = {
  /** Its cell of the lattice. */
  key: number;
  seed: number;
  lng: number;
  lat: number;
  home: Home;
};

/**
 * Whether what is there now still suits it; undefined where nothing is known. As the map is zoomed,
 * the cells of a kerb are other ones, so a puddle is one for as long as there is water in it.
 */
export function suits(site: Site, read: ClassRead, wet: number): boolean | undefined {
  const under = new Underfoot(read, [site.lng, site.lat]);
  const ground = under.at(0, 0);
  if (ground === undefined) return undefined;
  if (site.home === 'puddle') return ground !== 'none' && under.hollow(0, 0, wet, true) > 0;
  return ground === 'field' || ground === 'soft' || ground === 'water';
}

/**
 * The places on screen where there would be a frog, those that show from furthest first. One that
 * `lives` there stays where it is for as long as that suits it.
 */
export function sitesIn(
  { read, bounds: [west, south, east, north], wide, tall, crowd }: WildScene,
  wet: number,
  lives?: ReadonlyMap<number, { site: Site }>,
): Site[] {
  if (!read) return [];
  const [x0, y0] = project(west, north, SITES.zoom),
    [x1, y1] = project(east, south, SITES.zoom);
  const middle: LngLat = [(west + east) / 2, (south + north) / 2];
  const [mx, my] = project(...middle, SITES.zoom);
  /** Meters in a cell. */
  const cell = (MERCATOR_METERS * Math.cos((middle[1] * Math.PI) / 180)) / (512 * 2 ** SITES.zoom);
  const cells = (x1 - x0) * (y1 - y0);
  const { count, share: most } = SITES;
  const many = crowd * Math.sqrt((cells * cell * cell) / (wide * tall * SITES.characters));
  const shares: Record<Home, number> = {
    field: Math.min(most.field, (many * count.field) / cells),
    // Both banks of water as long as the view is wide.
    bank: Math.min(most.bank, (many * count.bank) / (2 * (x1 - x0))),
    puddle: wet > 0 ? Math.min(most.puddle, (many * count.puddle) / cells) : 0,
  };
  const least = Math.max(...Object.values(shares));
  const under = new Underfoot(read, middle);
  const found: (Site & { late: number })[] = [];
  for (let row = Math.floor(y0); row < y1; row++)
    for (let col = Math.floor(x0); col < x1; col++) {
      const seed = cellHash(col, row);
      const rank = sample(seed, 0, 1);
      if (rank >= least) continue;
      const key = row * 2 ** 23 + col;
      const own = lives?.get(key)?.site;
      if (own && rank < shares[own.home] && suits(own, read, wet)) {
        found.push({ ...own, late: rank / shares[own.home] });
        continue;
      }
      for (let i = 0; i < SITES.tries; i++) {
        const [x, y] = [col, row].map(
          (at, k) => at + SITES.rim + (1 - 2 * SITES.rim) * sample(seed, i, 2 + k),
        ) as [number, number];
        const [right, down] = [(x - mx) * cell, (y - my) * cell];
        const home = under.home(right, down, wet);
        if (!home || rank >= shares[home]) continue;
        const [lng, lat] = unproject(x, y, SITES.zoom);
        found.push({
          key,
          seed,
          lng,
          lat,
          home,
          late: rank / shares[home],
        });
        break;
      }
    }
  return found.sort((a, b) => a.late - b.late).slice(0, SITES.most);
}
