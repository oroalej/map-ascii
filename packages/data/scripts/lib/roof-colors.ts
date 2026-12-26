/**
 * Reads the color of a city's roofs off its satellite picture (roof-picture.ts). A pixel is 10 m
 * wide and holds a bit of several roofs and of the ground between them, so the roofs' colors are
 * worked out together: those that, spread over the pixels as their outlines lie, make the picture.
 * A large roof's color is its own. A small one's is too uncertain for that, and only counts toward
 * the mix of its block.
 */
import {
  blockAt,
  mixLetter,
  MOST_BLOCKS,
  ROOF_COLORS,
  roofNumber,
  type BBox,
  type LngLat,
  type RoofColor,
  type RoofColorsFile,
} from '@atlas/shared';
import type { Position } from 'geojson';
import { BAND_COUNT, PIXEL_M, type RoofPicture } from './roof-picture';
import { toUtm } from './utm';

export type RoofHouse = { id: string; polygons: readonly (readonly Position[][])[] };

/** From so many m² a roof has a color of its own: three pixels, most of it in them. */
export const LARGE = 300;
/** What is smaller than this, m², shows in no pixel. */
const LEAST = 25;
/** Outlines are laid over the pixels in cells so wide, so many to a pixel. */
const CELLS = 5;
const CELL_M = PIXEL_M / CELLS;
/** The satellite sees a pixel's surroundings too: this far, as the spread of a bell curve, m. */
const BLUR_M = 4.5;
/** Pixels to each side of its own that a cell shows in. */
const SPREAD = 2;
/** How far to trust the picture over what the roofs round about look like. */
const TRUST = 0.25;
/** Blocks, m; how far round one its houses are counted, as a bell curve's spread; and how much the whole city's mix counts there, in houses that are seen well. */
const BLOCK = { size: 120, reach: 75, city: 1 } as const;
/** As many mixes, the whole city's among them. */
const MIXES = 14;

const at = (v: number) => {
  // The normal distribution's integral, after Abramowitz and Stegun 26.2.17.
  const t = 1 / (1 + 0.2316419 * Math.abs(v));
  const tail = Math.exp((-v * v) / 2) * t * (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + t * 1.330274429)))) / Math.sqrt(2 * Math.PI); // prettier-ignore
  return v > 0 ? 1 - tail : tail;
};
/** What share of a pixel's light comes from the cell at `cell` of its row, in the pixel `off` further on. */
const WEIGHTS = Array.from({ length: CELLS }, (_, cell) =>
  Array.from({ length: 2 * SPREAD + 1 }, (_, i) => {
    const off = (cell - (CELLS - 1) / 2) * CELL_M - (i - SPREAD) * PIXEL_M;
    return (at((off + PIXEL_M / 2) / BLUR_M) - at((off - PIXEL_M / 2) / BLUR_M)) / CELLS;
  }),
);

/** The cells whose middles lie in an outline, holes left out. */
function* cellsIn(rings: readonly (readonly LngLat[])[]): Generator<[number, number]> {
  const ys = rings[0]!.map(([, y]) => y);
  for (let row = Math.ceil(Math.min(...ys) - 0.5); row + 0.5 < Math.max(...ys); row++) {
    const y = row + 0.5;
    const cuts: number[] = [];
    for (const ring of rings)
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [[ax, ay], [bx, by]] = [ring[j]!, ring[i]!];
        if (ay > y !== by > y) cuts.push(ax + ((y - ay) / (by - ay)) * (bx - ax));
      }
    cuts.sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2)
      for (let col = Math.ceil(cuts[i]! - 0.5); col + 0.5 < cuts[i + 1]!; col++) yield [col, row];
  }
}

/** A blur by a bell curve so many cells wide, of `depth` values to a cell. */
function blur(
  values: Float32Array,
  width: number,
  height: number,
  depth: number,
  spread: number,
): Float32Array {
  const reach = Math.ceil(3 * spread);
  const kernel = Array.from({ length: reach + 1 }, (_, i) =>
    Math.exp((-i * i) / (2 * spread ** 2)),
  );
  const sum = 2 * kernel.reduce((all, k) => all + k, 0) - 1;
  let from = values;
  for (const [length, step] of [
    [width, 1],
    [height, width],
  ] as const) {
    const to = new Float32Array(from.length);
    for (let i = 0; i < width * height; i++) {
      const own = Math.floor(i / step) % length;
      for (let k = Math.max(-reach, -own); k <= reach && own + k < length; k++) {
        const weight = kernel[Math.abs(k)]! / sum;
        for (let d = 0; d < depth; d++) to[i * depth + d]! += weight * from[(i + k * step) * depth + d]!; // prettier-ignore
      }
    }
    from = to;
  }
  return from;
}

export type SeenRoof = {
  id: string;
  /** m². */
  area: number;
  /** Its middle. */
  at: LngLat;
  /** Red, green, blue and near infrared, in ten-thousandths of the light that falls on it. */
  color: readonly number[];
  /** What the roofs round it look like. */
  around: readonly number[];
  /** How much of `color` is its own: 0 none, 1 all. */
  sure: number;
};

/** The middle of an outline, by its area. */
function middleOf(ring: readonly Position[]): LngLat {
  const [ox, oy] = ring[0]! as LngLat;
  let [twice, x, y] = [0, 0, 0];
  ring.forEach((to, i) => {
    const from = ring[(i || ring.length) - 1]!;
    const [ax, ay, bx, by] = [from[0]! - ox, from[1]! - oy, to[0]! - ox, to[1]! - oy];
    const cross = ax * by - bx * ay;
    twice += cross;
    x += (ax + bx) * cross;
    y += (ay + by) * cross;
  });
  return twice ? [ox + x / (3 * twice), oy + y / (3 * twice)] : [ox, oy];
}

/** What each roof looks like in the picture. `shift` is how far east and north the map has to go to lie on it, m. */
export function seeRoofs(
  houses: readonly RoofHouse[],
  picture: RoofPicture,
  shift: readonly [number, number],
): SeenRoof[] {
  const { width, height, values, west, north, zone } = picture;
  const cell = (place: Position): LngLat => {
    const [x, y] = toUtm(place, zone);
    return [(x + shift[0] - west) / CELL_M, (north - y - shift[1]) / CELL_M];
  };
  /** For each roof: which pixels it is in, and how much of each it is. */
  const roofs = houses.flatMap(({ id, polygons }) => {
    const shares = new Map<number, number>();
    let count = 0;
    for (const rings of polygons)
      for (const [cx, cy] of cellsIn(rings.map((ring) => ring.map(cell)))) {
        const [px, py] = [Math.floor(cx / CELLS), Math.floor(cy / CELLS)];
        count++;
        const [across, down] = [WEIGHTS[cx - px * CELLS]!, WEIGHTS[cy - py * CELLS]!];
        for (let j = -SPREAD; j <= SPREAD; j++)
          for (let i = -SPREAD; i <= SPREAD; i++) {
            const [x, y] = [px + i, py + j];
            if (x < 0 || y < 0 || x >= width || y >= height) continue;
            const pixel = y * width + x;
            shares.set(pixel, (shares.get(pixel) ?? 0) + across[i + SPREAD]! * down[j + SPREAD]!);
          }
      }
    if (!shares.size) return [];
    return [{ id, area: count * CELL_M ** 2, at: middleOf(polygons[0]![0]!), pixels: Int32Array.from(shares.keys()), shares: Float32Array.from(shares.values()) }]; // prettier-ignore
  });

  const built = new Float32Array(width * height);
  for (const { pixels, shares } of roofs)
    pixels.forEach((pixel, i) => (built[pixel]! += shares[i]!));
  /** The picture's colors round each pixel, of those with most of `weight`. */
  const among = (weight: (built: number) => number, spread: number) => {
    const weights = new Float32Array(built.length);
    const weighed = new Float32Array(values.length);
    built.forEach((share, i) => {
      weights[i] = weight(Math.min(1, share)) + 1e-6;
      for (let b = 0; b < BAND_COUNT; b++) weighed[i * BAND_COUNT + b] = values[i * BAND_COUNT + b]! * weights[i]; // prettier-ignore
    });
    const all = blur(weights, width, height, 1, spread);
    return blur(weighed, width, height, BAND_COUNT, spread).map((v, i) => v / all[Math.floor(i / BAND_COUNT)]!); // prettier-ignore
  };
  const ground = among((share) => (1 - share) ** 4, 2.5);
  const roofed = among((share) => share ** 4, 8);

  const seen = roofs.map(({ id, area, at, shares }) => {
    const own = shares.reduce((sum, share) => sum + share * share, 0);
    return { id, area, at, color: [0, 0, 0, 0], around: [0, 0, 0, 0], sure: own / (own + TRUST) };
  });
  for (let band = 0; band < BAND_COUNT; band++) {
    /** What a pixel shows of all roofs in it, from their colors. */
    const shownOf = (colors: Float64Array) => {
      const shown = new Float64Array(built.length);
      roofs.forEach(({ pixels, shares }, r) => {
        for (let i = 0; i < pixels.length; i++) shown[pixels[i]!]! += shares[i]! * colors[r]!;
      });
      return shown;
    };
    const gathered = (shown: ArrayLike<number>, every = 1) =>
      Float64Array.from(roofs, ({ pixels, shares }) => {
        let sum = 0;
        for (let i = 0; i < pixels.length; i++) sum += shares[i]! * shown[pixels[i]! * every + (every > 1 ? band : 0)]!; // prettier-ignore
        return sum;
      });
    const around = gathered(roofed, BAND_COUNT).map((sum, r) => sum / roofs[r]!.shares.reduce((all, share) => all + share, 0)); // prettier-ignore
    const left = Float64Array.from(built, (share, i) => values[i * BAND_COUNT + band]! - ground[i * BAND_COUNT + band]! * (1 - Math.min(1, share))); // prettier-ignore
    // Conjugate gradients for the least squares, held to the colors round about by `TRUST`.
    const colors = Float64Array.from(around);
    const pulled = (of: Float64Array) =>
      gathered(shownOf(of)).map((sum, r) => sum + TRUST * of[r]!);
    const now = pulled(colors);
    const residual = gathered(left).map((sum, r) => sum + TRUST * around[r]! - now[r]!);
    let way = Float64Array.from(residual);
    let size = residual.reduce((sum, v) => sum + v * v, 0);
    const enough = size * 1e-8;
    for (let round = 0; round < 200 && size > enough; round++) {
      const pull = pulled(way);
      const step = size / way.reduce((sum, v, r) => sum + v * pull[r]!, 0);
      for (let r = 0; r < colors.length; r++) {
        colors[r]! += step * way[r]!;
        residual[r]! -= step * pull[r]!;
      }
      const next = residual.reduce((sum, v) => sum + v * v, 0);
      way = way.map((v, r) => residual[r]! + (next / size) * v);
      size = next;
    }
    seen.forEach((roof, r) => {
      roof.color[band] = colors[r]!;
      roof.around[band] = around[r]!;
    });
  }
  return seen;
}

/** What to call a color, or nothing where leaves hide the roof. */
export function roofColorOf(color: readonly number[]): RoofColor | undefined {
  const [red, green, blue, infrared] = color.map((v) => Math.max(v, 30)) as [number, number, number, number]; // prettier-ignore
  const light = 0.3 * red + 0.59 * green + 0.11 * blue;
  const [warm, cool] = [red / green, blue / green];
  if (blue > 1.12 * red && cool > 1.04) return blue > 1.75 * red && cool > 1.3 ? 'cobalt' : 'blue';
  if ((infrared - red) / (infrared + red) > 0.33 && light < 1500) return undefined;
  if (warm < 0.88) return 'green';
  if (warm > 1.6) return 'red';
  if (warm > 1.32) return 'rust';
  const tinted = warm > 1.16;
  if (light > 2350) return tinted ? 'pale' : 'white';
  return tinted ? 'tan' : light > 1550 ? 'pale' : 'gray';
}

/** Sorts the blocks' mixes into few, the first of them the whole city's, and each block to the nearest. */
function fewMixes(
  blocks: readonly { mix: readonly number[]; houses: number }[],
  city: readonly number[],
) {
  // By the roots of the shares, so that a rare color weighs as much as a common one.
  const roots = blocks.map(({ mix }) => mix.map(Math.sqrt));
  const apart = (a: readonly number[], b: readonly number[]) => a.reduce((sum, v, i) => sum + (v - b[i]!) ** 2, 0); // prettier-ignore
  // Begin with the city's own and those farthest from all before them.
  let centers = [city.map(Math.sqrt)];
  while (centers.length < MIXES) {
    const far = roots.map((root) => Math.min(...centers.map((center) => apart(root, center))));
    centers.push(roots[far.indexOf(Math.max(...far))]!);
  }
  let nearest: number[] = [];
  for (let round = 0; round < 40; round++) {
    nearest = roots.map((root) => {
      const far = centers.map((center) => apart(root, center));
      return far.indexOf(Math.min(...far));
    });
    centers = centers.map((center, c) => {
      let houses = 0;
      const all = center.map(() => 0);
      roots.forEach((root, i) => {
        if (nearest[i] !== c) return;
        houses += blocks[i]!.houses;
        root.forEach((v, k) => (all[k]! += v * blocks[i]!.houses));
      });
      return c && houses ? all.map((v) => v / houses) : center;
    });
  }
  const used = centers.flatMap((_, c) => (!c || nearest.includes(c) ? [c] : []));
  return { mixes: used.map((c) => centers[c]!.map((v) => v * v)), nearest: nearest.map((c) => used.indexOf(c)) }; // prettier-ignore
}

const hundredths = (mix: readonly number[]) => {
  const all = mix.reduce((sum, v) => sum + v, 0);
  return mix.map((v) => Math.round((100 * v) / all));
};

/** How many blocks there are across a box and down it. */
export function gridOver([west, south, east, north]: BBox, zone: RoofPicture['zone']) {
  const [lng, lat] = [(west + east) / 2, (south + north) / 2];
  const far = (from: LngLat, to: LngLat) => {
    const [[ax, ay], [bx, by]] = [toUtm(from, zone), toUtm(to, zone)];
    return Math.ceil(Math.hypot(bx - ax, by - ay) / BLOCK.size);
  };
  const [cols, rows] = [far([west, lat], [east, lat]), far([lng, south], [lng, north])];
  if (cols * rows > MOST_BLOCKS)
    throw new Error(`roof colors: ${cols} × ${rows} blocks of ${BLOCK.size} m are more than ${MOST_BLOCKS}; the region is too large`); // prettier-ignore
  return { cols, rows };
}

/** The file: the large roofs by color, and which mix the small ones of each block have. */
export function roofColorsFrom(
  seen: readonly SeenRoof[],
  zone: RoofPicture['zone'],
  bounds: BBox,
): RoofColorsFile {
  const own = new Map<RoofColor, number[]>();
  const taken = new Set<number>();
  for (const { id, area, color } of seen) {
    const name = area >= LARGE ? roofColorOf(color) : undefined;
    const number = roofNumber(id);
    if (!name || taken.has(number)) continue;
    taken.add(number);
    own.set(name, [...(own.get(name) ?? []), number]);
  }

  const { cols, rows } = gridOver(bounds, zone);
  const blockOf = ({ at }: SeenRoof) => {
    const [col, row] = blockAt(bounds, cols, rows, at);
    return col >= 0 && row >= 0 && col < cols && row < rows ? row * cols + col : undefined;
  };
  const counts = new Float32Array(cols * rows * ROOF_COLORS.length);
  const houses = new Uint16Array(cols * rows);
  for (const roof of seen) {
    const block = roof.area >= LEAST ? blockOf(roof) : undefined;
    if (block === undefined) continue;
    houses[block]!++;
    if (roof.area >= LARGE) continue;
    // Held to its neighbors' colors, it is duller than it is: half of that is taken back.
    const color = roof.color.map((v, b) => roof.around[b]! + (v - roof.around[b]!) / Math.sqrt(roof.sure)); // prettier-ignore
    const name = roofColorOf(color);
    if (name) counts[block * ROOF_COLORS.length + ROOF_COLORS.indexOf(name)]! += roof.sure;
  }
  const city = ROOF_COLORS.map((_, c) => counts.reduce((sum, v, i) => (i % ROOF_COLORS.length === c ? sum + v : sum), 0)); // prettier-ignore
  const total = city.reduce((sum, v) => sum + v, 0);
  if (!total) throw new Error('roof colors: no small roof is seen in the picture');
  const near = blur(counts, cols, rows, ROOF_COLORS.length, BLOCK.reach / BLOCK.size);
  const settled = [...houses.keys()].filter((block) => houses[block]);
  const blocks = settled.map((block) => {
    const own = ROOF_COLORS.map((_, c) => near[block * ROOF_COLORS.length + c]! + (BLOCK.city * city[c]!) / total); // prettier-ignore
    const all = own.reduce((sum, v) => sum + v, 0);
    return { mix: own.map((v) => v / all), houses: houses[block]! };
  });
  const { mixes, nearest } = fewMixes(blocks, city.map((v) => v / total)); // prettier-ignore
  const letters = new Array<string>(cols * rows).fill('.');
  settled.forEach((block, i) => (letters[block] = mixLetter(nearest[i]!)));
  return {
    bounds,
    own: Object.fromEntries(
      ROOF_COLORS.flatMap((color) => {
        const ids = own.get(color)?.sort((a, b) => a - b);
        return ids ? [[color, ids.map((id, i) => (id - (ids[i - 1] ?? 0)).toString(36)).join(' ')]] : []; // prettier-ignore
      }),
    ),
    mixes: mixes.map(hundredths),
    rows: Array.from({ length: rows }, (_, row) => letters.slice(row * cols, (row + 1) * cols).join('')), // prettier-ignore
  };
}
