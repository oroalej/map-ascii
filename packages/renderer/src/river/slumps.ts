/**
 * Banks that give way (SPEC.md §4 "Water"): water that stood high has soaked the steep cuts on the outer
 * side of the bends, and as it drops a piece of one slides into the river now and then, with a splash.
 * It leaves a bite in the edge and a heap of clods at its foot, which the water carries off; after some
 * minutes grass has closed it. The river's course on the map never changes by it: where it ran in other
 * years nobody has drawn, so none of this goes with the year slider.
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import { sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import { BANK_KIND, BANK_STRIDE, BankKind, risen } from '../life/river-look';
import type { LifeTile } from '../life/simulate';
import { ramp } from '../life/sky';
import { clamp } from '../math';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import type { LiveTouch, Pen } from '../touch/touches';
import { inside } from '../wildlife/plane';
import type { LngLat } from '../wildlife/scene';

export const SLUMPS = {
  /** How long banks soak until they are as soft as they get, s, and how long after the water they stay so. */
  soaks: 60,
  dries: 260,
  /** Over which level a river stands on its banks, and none is seen to go. */
  over: 1.15,
  /** From one to the next in a view, s, where all is soaked, and no more than so many lie there. */
  every: 11,
  most: 7,
  /** How wide a bite is along the bank, and how deep it goes into it, m. */
  wide: [5, 9],
  deep: [1.6, 2.8],
  /** How long the slide itself takes, until its heap is gone, and until it has all closed, s. */
  slides: 1.3,
  heap: 150,
  closes: 420,
  /** From how much ground a character covers, m, there are none to be told. */
  far: 1.5,
} as const;

/** A steep cut that may go: where the bank is, m a step east and south to the water, and how far high water comes, m. */
type Cut = { at: LngLat; east: number; south: number; high: number; seed: number };
export type Slump = Cut & { born: number; wide: number; deep: number };

/** Of the tile's banks alone, so they are looked up once. */
const known = new WeakMap<Float32Array, readonly Cut[]>();
/** The places on a tile's banks that are cut steep. */
export function cutsOf({ tile, life: { banks } }: LifeTile): readonly Cut[] {
  if (!banks) return [];
  let cuts = known.get(banks);
  if (cuts) return cuts;
  const found: Cut[] = [];
  for (let b = 0; b < banks.length; b += BANK_STRIDE) {
    if (banks[b + BANK_KIND] !== BankKind.cut) continue;
    const at = (part: number) => tileToLngLat(tile, { x: banks[b + part]!, y: banks[b + part + 1]! }); // prettier-ignore
    const [bank, low, high] = [at(0), at(2), at(4)];
    const perLng = METERS_PER_DEGREE * Math.cos((bank[1] * Math.PI) / 180);
    const off = (to: LngLat) => [(to[0] - bank[0]) * perLng, (bank[1] - to[1]) * METERS_PER_DEGREE] as const; // prettier-ignore
    const [x, y] = off(low),
      long = Math.hypot(x, y);
    if (!long) continue;
    const seed = Math.abs(Math.round(bank[0] * 1e6) * 31 + Math.round(bank[1] * 1e6)) % 65_521;
    found.push({ at: bank, east: x / long, south: y / long, high: Math.hypot(...off(high)), seed });
  }
  known.set(banks, (cuts = found));
  return cuts;
}

export class Slumps {
  private tiles: readonly LifeTile[] = [];
  private lying: Slump[] = [];
  private soaked = 0;
  private wait: number = SLUMPS.every;
  private count = 0;

  update(tiles: readonly LifeTile[]) {
    this.tiles = tiles;
  }

  /** Whether any bank of a river is within these bounds, for the legend. */
  banked([west, south, east, north]: LngLatBounds): boolean {
    return this.tiles.some(({ tile, life: { banks } }) => {
      if (!banks) return false;
      const [a, b] = [lngLatToTile(tile, west, north), lngLatToTile(tile, east, south)];
      for (let i = 0; i < banks.length; i += BANK_STRIDE) {
        const [x, y] = [banks[i]!, banks[i + 1]!];
        if (x > a.x && x < b.x && y > a.y && y < b.y) return true;
      }
      return false;
    });
  }

  /**
   * On to this frame, `dt` s later: `high` is how much water there is, 0-1, and `river` the level that
   * it stands at. The one that goes just now, if any does.
   */
  step(
    clock: number,
    dt: number,
    high: number,
    river: number,
    seen: { bounds: LngLatBounds; wide: number },
  ): Slump | undefined {
    // prettier-ignore
    this.soaked = clamp(this.soaked + (high > this.soaked ? dt / SLUMPS.soaks : -dt / SLUMPS.dries));
    if (this.lying.length) this.lying = this.lying.filter(({ born }) => clock >= born && clock - born < SLUMPS.closes); // prettier-ignore
    if (this.soaked < 0.3 || river > SLUMPS.over || seen.wide > SLUMPS.far) return undefined;
    this.wait -= dt * this.soaked;
    if (this.wait > 0) return undefined;
    this.wait = SLUMPS.every * (0.6 + 0.8 * sample(this.count, 3, 611));
    if (this.lying.filter(({ at }) => inside(seen.bounds, at)).length >= SLUMPS.most)
      return undefined;
    const cuts = this.tiles
      .flatMap(cutsOf)
      .filter(({ at, seed }) => inside(seen.bounds, at) && !this.lying.some((one) => near(one.at, at) || one.seed === seed)); // prettier-ignore
    if (!cuts.length) return undefined;
    const cut = cuts[Math.floor(sample(++this.count, cuts.length, 612) * cuts.length)]!;
    const size = sample(cut.seed, 1, 613);
    const mix = ([least, most]: readonly [number, number]) => least + (most - least) * size;
    // It breaks at the water's edge, which high water has taken up the land.
    const at = moved(cut.at, cut, -cut.high * risen(river));
    const slump = { ...cut, at, born: clock, wide: mix(SLUMPS.wide), deep: mix(SLUMPS.deep) };
    this.lying.push(slump);
    return slump;
  }

  /** What there is to be seen of them. */
  touches(clock: number, { bounds, wide }: { bounds: LngLatBounds; wide: number }): LiveTouch[] {
    if (wide > SLUMPS.far) return [];
    return this.lying.flatMap((slump) => {
      if (!inside(bounds, slump.at, 12)) return [];
      const age = clock - slump.born;
      const one = { at: slump.at, age, seconds: SLUMPS.closes, under: true };
      return (['ground', 'water'] as const).map((layer, i) => ({
        ...one,
        ...{ id: 0x7000_0000 + slump.seed * 2 + i, layer },
        draw: (pen: Pen) => drawSlump(pen, slump, age, layer === 'water'),
      }));
    });
  }

  clear() {
    this.lying = [];
    this.soaked = 0;
  }
}

const near = (a: LngLat, b: LngLat) =>
  Math.hypot(a[0] - b[0], a[1] - b[1]) * METERS_PER_DEGREE < 14;
/** So many m toward the water. */
function moved([lng, lat]: LngLat, { east, south }: Cut, by: number): LngLat {
  const north = by / METERS_PER_DEGREE;
  return [lng + (east * north) / Math.cos((lat * Math.PI) / 180), lat - south * north];
}

const EARTH = [0x4f331d, 0x6f4a2a, 0x8d653c] as const;
const LIP = 0x9a7648,
  GRASS = 0x587a30,
  FOAM = 0xe8f4f6,
  MUD = 0x805a30;

/** The bite in the bank, or, `wet`, what lies of it in the water, `age` seconds after it went. */
export function drawSlump({ wide, tall, mark }: Pen, slump: Slump, age: number, wet: boolean) {
  const { east, south, seed, deep } = slump;
  const slid = clamp(age / SLUMPS.slides),
    washed = ramp(age, SLUMPS.heap * 0.35, SLUMPS.heap),
    closed = ramp(age, SLUMPS.closes * 0.45, SLUMPS.closes);
  const half = slump.wide / 2;
  const reach = Math.ceil((half + deep + 3) / wide),
    rows = Math.ceil((half + deep + 3) / tall);
  for (let row = -rows; row <= rows; row++)
    for (let col = -reach; col <= reach; col++) {
      const [x, y] = [col * wide, row * tall];
      // Out into the river, and along the bank.
      const out = x * east + y * south,
        along = (y * east - x * south) / half;
      if (Math.abs(along) > 1.15) continue;
      // Most of the square round it has nothing of it.
      if (wet ? out < -0.4 * tall || out > deep + 5.5 : out > 0.4 * tall || -out > deep) continue;
      const round = Math.max(0, 1 - along * along);
      const dice = sample(seed, (row + 32) * 64 + col + 32, 614),
        other = sample(seed, (row + 32) * 64 + col + 32, 615);
      if (!wet) {
        const back = deep * Math.sqrt(round) * slid;
        if (-out > back || dice < closed) continue;
        // Its upper edge is fresh and bright, the face below it dark.
        const lip = -out > back - 0.75 * Math.max(wide, Math.abs(south) * tall);
        if (closed > 0 && other < 1.6 * closed) mark(other < 0.5 ? '"' : ',', col, row, GRASS);
        else if (lip) mark(dice < 0.3 ? '#' : '=', col, row, LIP);
        else mark(dice < 0.5 ? ':' : dice < 0.72 ? ';' : '%', col, row, EARTH[other < 0.6 ? 0 : 1]);
        continue;
      }
      const heap = (0.5 + 0.9 * deep * Math.sqrt(round) * slid) * (1 - washed);
      const splash = age - 0.35 * SLUMPS.slides;
      if (out < heap) {
        if (dice > 0.12 + washed) mark(dice < 0.4 ? '%' : dice < 0.62 ? 'o' : dice < 0.8 ? '@' : ':', col, row, EARTH[Math.floor(other * 3)]!); // prettier-ignore
      } else if (splash > 0 && splash < 1.4 && Math.abs(out - heap - 1.6 * splash) < 0.6 * tall) {
        if (dice > 0.25 + 0.4 * splash)
          mark(dice < 0.6 ? '*' : dice < 0.8 ? 'o' : "'", col, row, FOAM);
      } else if (
        out < heap + 1.8 + 2.2 * clamp(age / 8) &&
        dice < 0.75 * (1 - ramp(age, 12, 45)) * clamp(splash)
      )
        mark(other < 0.6 ? '~' : '-', col, row, MUD);
    }
}
