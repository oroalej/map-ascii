/**
 * A river's banks: how far the water's edge goes from the mapped one through the year, a strip of
 * quads along each. The tile worker works them out (raster/geometry.ts) for the cell pass, which
 * draws as much of them as the river's level asks for (shaders/cell.ts), and for Life, which asks
 * the same quads (life/river-level.ts).
 *
 * At its lowest a river leaves an uneven edge of mud, and bars here and there: on the inner side of
 * its bends, and elsewhere by a smooth field of noise that points to one of its two banks at a time,
 * so that no two bars ever meet and the channel stays open. Where they lie is an impression.
 */
import { cellHash } from '../glyphs/select';
import { BANK_STRIDE, FLOOD_REACH, RiverPart } from '../life/river-level';
import { classId } from '../classes';
import type { GeometryArrays, TileAddress } from './geometry';
import { EXTENT, insidePolygon, MERCATOR_METERS, signedArea, type TilePoint } from './tile-space';

/** Meters, or shares of the river's width there. */
export const BANKS = {
  /** From one sample of a bank to the next, at most: m, and tile units where those are more. */
  step: [8, 40],
  /** The mud along every bank, and a bar at its widest. */
  mud: 0.075,
  bar: 0.36,
  /** How large the field is that places the bars, m. */
  field: 190,
  /** A river this much wider than its bend is round has a full bar inside it. */
  bend: 0.42,
  /** Where a bar starts to show, and where it is at its widest. */
  from: 0,
  full: 0.85,
  /** What is left between a bar and the river's middle line, m and as a share. */
  channel: [2.5, 0.1],
  /** How far a river at its fullest of the year goes over its banks: at least, at most, and as a share. */
  over: [2, 6, 0.1],
  /** From where a river's bars are sand and not mud, to where they are all pale: its width. */
  sand: [36, 54],
  widest: 110,
  /** A water that runs out of a tile is a river's if it is this many times as long as wide. */
  long: 4,
} as const;

/** One bank: `BANK_STRIDE` numbers a sample, the water on the same side of all of it. */
export type Bank = { id: number; samples: number[] };
export type River = { id: number; polygon: readonly (readonly TilePoint[])[] };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const smooth = (v: number, lo: number, hi: number) => {
  const t = clamp((v - lo) / (hi - lo), 0, 1);
  return t * t * (3 - 2 * t);
};

/** Smooth noise over the world, −1 to 1, by whole numbers of its own lattice. */
function noise(x: number, y: number, seed: number): number {
  const [ix, iy] = [Math.floor(x), Math.floor(y)];
  const at = (dx: number, dy: number) =>
    (cellHash(ix + dx, (iy + dy) ^ seed) & 0xffff) / 0x7fff - 1;
  const [u, v] = [x - ix, y - iy].map((t) => t * t * (3 - 2 * t)) as [number, number];
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(mix(at(0, 0), at(1, 0), u), mix(at(0, 1), at(1, 1), u), v);
}

type Piece = { a: TilePoint; b: TilePoint; kind: 'bank' | 'cut' | 'seam' };

/** A ring's edges in short pieces, with the water on the side (−dy, dx) of each. */
function pieces(ring: readonly TilePoint[], outer: boolean, step: number): Piece[] {
  const points = signedArea(ring) > 0 === outer ? ring : [...ring].reverse();
  return points.flatMap((a, i): Piece[] => {
    const b = points[(i + 1) % points.length]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    if (length === 0) return [];
    // Where the tile's margin cut the river: the bank that is really there is another tile's.
    const cut = (from: number, to: number) => from === to && (from < 0 || from > EXTENT);
    if (cut(a.x, b.x) || cut(a.y, b.y)) return [{ a, b, kind: 'cut' }];
    const count = Math.ceil(length / step);
    const at = (k: number) => ({
      x: a.x + ((b.x - a.x) * k) / count,
      y: a.y + ((b.y - a.y) * k) / count,
    });
    return Array.from({ length: count }, (_, k) => ({ a: at(k), b: at(k + 1), kind: 'bank' }));
  });
}

/** The runs of bank in a closed ring of pieces, each as its points, one after another. */
function runs(ring: readonly Piece[]): TilePoint[][] {
  const start = ring.findIndex(({ kind }) => kind !== 'bank');
  if (start < 0) return ring.length ? [[...ring.map(({ a }) => a), ring[0]!.a]] : [];
  const out: TilePoint[][] = [];
  let run: TilePoint[] | undefined;
  for (let k = 1; k <= ring.length; k++) {
    const { a, b, kind } = ring[(start + k) % ring.length]!;
    if (kind !== 'bank') run = undefined;
    else if (run) run.push(b);
    else out.push((run = [a, b]));
  }
  return out;
}

/** How far from `p` along the unit vector `d` the segment is, or Infinity. */
function hit(p: TilePoint, d: TilePoint, { a, b }: Piece): number {
  const ex = b.x - a.x,
    ey = b.y - a.y,
    cross = d.x * ey - d.y * ex;
  if (cross === 0) return Infinity;
  const cx = a.x - p.x,
    cy = a.y - p.y;
  const t = (cx * ey - cy * ex) / cross,
    u = (cx * d.y - cy * d.x) / cross;
  return t > 0 && u >= 0 && u <= 1 ? t : Infinity;
}

function distanceTo(p: TilePoint, lines: readonly (readonly TilePoint[])[]): number {
  let best = Infinity;
  for (const line of lines)
    for (let i = 1; i < line.length; i++) {
      const a = line[i - 1]!,
        b = line[i]!;
      const dx = b.x - a.x,
        dy = b.y - a.y;
      const t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      best = Math.min(best, (p.x - a.x - t * dx) ** 2 + (p.y - a.y - t * dy) ** 2);
    }
  return Math.sqrt(best);
}

/** Four times as long as wide and more, by its way around against its area, as a strip has them. */
function isLong(ring: readonly TilePoint[]): boolean {
  const around = ring.reduce((sum, a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    return sum + Math.hypot(b.x - a.x, b.y - a.y);
  }, 0);
  // `signedArea` is twice the area.
  return around ** 2 * BANKS.long >= 2 * (1 + BANKS.long) ** 2 * Math.abs(signedArea(ring));
}

/**
 * Whether a mapped water is a river: its middle line runs through it, or it runs out of the tile and
 * is mapped as one, or is as long as only a river is. A tile knows no more of it than that: a pond
 * may lie across its edge as well, and a river's line may be missing.
 */
export const isRiver = (
  polygon: readonly (readonly TilePoint[])[],
  kind: unknown,
  lines: readonly (readonly TilePoint[])[],
): boolean =>
  lines.some((line) =>
    line.some((p, i) => {
      const q = line[i + 1] ?? p;
      return (
        insidePolygon(polygon, p) ||
        insidePolygon(polygon, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 })
      );
    }),
  ) ||
  ((/^waterway=river/.test(String(kind)) || (kind === 'natural=water' && isLong(polygon[0]!))) &&
    pieces(polygon[0]!, true, Infinity).some((piece) => piece.kind === 'cut'));

/** The banks of a tile's rivers, whose middle lines are `lines`. */
export function riverBanks(
  rivers: readonly River[],
  lines: readonly (readonly TilePoint[])[],
  tile: TileAddress,
  unitMeters: number,
): Bank[] {
  const units = (meters: number) => meters / unitMeters;
  const step = Math.max(units(BANKS.step[0]), BANKS.step[1]);
  const rings = rivers.flatMap(({ id, polygon }) =>
    polygon.map((ring, r) => ({ id, pieces: pieces(ring, r === 0, step) })),
  );
  // Rivers are mapped in polygons that meet or overlap: there is no bank where water goes on.
  for (const { pieces: ring } of rings)
    for (const piece of ring) {
      if (piece.kind !== 'bank') continue;
      const { a, b } = piece;
      const out = units(0.6) / Math.hypot(b.x - a.x, b.y - a.y);
      const beyond = {
        x: (a.x + b.x) / 2 + (b.y - a.y) * out,
        y: (a.y + b.y) / 2 - (b.x - a.x) * out,
      };
      if (rivers.some(({ polygon }) => insidePolygon(polygon, beyond))) piece.kind = 'seam';
    }
  // By squares as large as a river is wide at most: what a sample sees is in its own or next to it.
  const sight = units(BANKS.widest);
  const walls = new Map<string, Piece[]>();
  const square = (v: number) => Math.floor(v / sight);
  for (const { pieces: ring } of rings)
    for (const piece of ring) {
      if (piece.kind === 'seam') continue;
      const { a, b } = piece;
      for (let x = square(Math.min(a.x, b.x)); x <= square(Math.max(a.x, b.x)); x++)
        for (let y = square(Math.min(a.y, b.y)); y <= square(Math.max(a.y, b.y)); y++) {
          const held = walls.get(`${x}/${y}`);
          if (held) held.push(piece);
          else walls.set(`${x}/${y}`, [piece]);
        }
    }
  const wallsNear = (p: TilePoint) =>
    [-1, 0, 1].flatMap((x) =>
      [-1, 0, 1].flatMap((y) => walls.get(`${square(p.x) + x}/${square(p.y) + y}`) ?? []),
    );
  /** Across the world, m, on the scale of the equator: the same in every tile and at every zoom. */
  const world = (p: TilePoint) => {
    const size = MERCATOR_METERS / 2 ** tile.z;
    return [(tile.x + p.x / EXTENT) * size, (tile.y + p.y / EXTENT) * size] as const;
  };

  const banks = rings.flatMap(({ id, pieces: ring }) =>
    runs(ring).map((points) => ({ id, ...sampled(points) })),
  );
  const known = banks.flatMap(({ widths }) => widths.filter(({ sure }) => sure).map((w) => w.wide));
  const usual = known.length ? known.reduce((a, b) => a + b, 0) / known.length : undefined;

  function sampled(points: TilePoint[]) {
    const closed = points.length > 3 && points[0] === points.at(-1);
    const along = [0];
    for (let i = 1; i < points.length; i++)
      along.push(
        along[i - 1]! +
          Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y),
      );
    const total = along.at(-1)!;
    /** The point this far along it; past its ends, the end, or round again. */
    const at = (s: number): TilePoint => {
      s = closed ? ((s % total) + total) % total : clamp(s, 0, total);
      let i = 1;
      while (i < points.length - 1 && along[i]! < s) i++;
      const t = (s - along[i - 1]!) / (along[i]! - along[i - 1]! || 1);
      const a = points[i - 1]!,
        b = points[i]!;
      return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
    };
    /** Which way it runs around there, by the chord of this reach. */
    const way = (s: number, reach: number): TilePoint => {
      const a = at(s - reach),
        b = at(s + reach);
      const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      return { x: (b.x - a.x) / length, y: (b.y - a.y) / length };
    };
    const inward = along.map((s) => {
      const { x, y } = way(s, units(10));
      return { x: -y, y: x };
    });
    // How wide the river is there: to the nearest bank ahead, or a little to either side of it.
    const widths = points.map((p, i) => {
      const n = inward[i]!;
      const from = { x: p.x + n.x * units(0.5), y: p.y + n.y * units(0.5) };
      let wide = sight,
        sure = false;
      const near = wallsNear(from);
      for (const turn of [-0.45, 0, 0.45]) {
        const [c, s] = [Math.cos(turn), Math.sin(turn)];
        const d = { x: n.x * c - n.y * s, y: n.x * s + n.y * c };
        for (const wall of near) {
          const t = hit(from, d, wall);
          if (t < wide) [wide, sure] = [t, wall.kind === 'bank'];
        }
      }
      return { wide: wide * unitMeters, sure };
    });
    return { points, along, total, closed, way, inward, widths };
  }

  const all = banks.map(({ id, points, along, total, closed, way, inward, widths }) => {
    /** No steeper along the bank than so many meters a meter. */
    const eased = (values: number[], slope: number) => {
      const steps = along.slice(1).map((s, i) => (s - along[i]!) * unitMeters * slope);
      for (let i = 1; i < values.length; i++)
        values[i] = Math.min(values[i]!, values[i - 1]! + steps[i - 1]!);
      for (let i = values.length - 2; i >= 0; i--)
        values[i] = Math.min(values[i]!, values[i + 1]! + steps[i]!);
      return values;
    };
    const wide = eased(
      widths.map(({ wide, sure }, i) => {
        if (sure) return wide;
        for (let k = 1; k < widths.length; k++)
          for (const other of [widths[i - k], widths[i + k]])
            if (other?.sure) return Math.max(wide, other.wide);
        return Math.max(wide, usual ?? 0, 2 * unitMeters * distanceTo(points[i]!, lines));
      }),
      0.6,
    );
    const reaches = points.map((p, i) => {
      const w = Math.min(wide[i]!, BANKS.widest),
        n = inward[i]!;
      const [x, y] = world({ x: p.x + n.x * units(w / 2), y: p.y + n.y * units(w / 2) });
      const field = (seed: number) =>
        0.75 * noise(x / BANKS.field, y / BANKS.field, seed) +
        0.35 * noise((x * 2.7) / BANKS.field, (y * 2.7) / BANKS.field, seed + 2);
      const pull = 1.5 * (n.x * field(0x51) + n.y * field(0x9d));
      // Land that juts into the water is the inner side of a bend.
      const reach = units(clamp(1.2 * w, 25, 70));
      const s = along[i]!;
      const a = way(s - reach / 2, reach / 2),
        b = way(s + reach / 2, reach / 2);
      const turn = Math.atan2(a.x * b.y - a.y * b.x, a.x * b.x + a.y * b.y);
      // At a tile's edge the next one sees other parts of a bend: there neither counts it.
      const edge = Math.min(p.x, p.y, EXTENT - p.x, EXTENT - p.y) + units(12);
      const seen = smooth(
        Math.min(edge, closed ? edge : s, closed ? edge : total - s) / reach,
        0.2,
        0.9,
      );
      const bend = (-seen * turn * w) / (reach * unitMeters) / BANKS.bend;
      const bar = smooth(pull + clamp(bend, -1, 1), BANKS.from, BANKS.full);
      const uneven = 1 + 0.45 * noise(x / 23, y / 23, 0x33);
      const [least, share] = BANKS.channel;
      const open = unitMeters * distanceTo(p, lines) - Math.max(least, share * w);
      const mud = BANKS.mud * w * uneven;
      const [low, high, part] = BANKS.over;
      return {
        low: Math.min(mud + BANKS.bar * w * bar * (0.85 + 0.15 * uneven), Math.max(open, mud)),
        // And as far as rain from the mountain can take it.
        high: FLOOD_REACH * clamp(part * w, low, high) * uneven,
        sand: bar * smooth(w, ...BANKS.sand),
      };
    });
    const lows = eased(
      reaches.map(({ low }) => low),
      0.45,
    );
    // The tile that a bank is in draws it. Out in the margin this one may see no other bank and no
    // middle line, so what it makes of the river there is a guess.
    const outside = points.map(({ x, y }) => x < 0 || y < 0 || x > EXTENT || y > EXTENT);
    const apart = (i: number) => outside[i - 1] !== false && outside[i] !== false;
    return {
      id,
      samples: points.flatMap((p, i) => {
        if (apart(i) && apart(i + 1)) return [];
        const n = inward[i]!;
        const { high, sand } = reaches[i]!;
        const [l, h] = [units(lows[i]!), units(high)];
        return [p.x, p.y, p.x + n.x * l, p.y + n.y * l, p.x - n.x * h, p.y - n.y * h]
          .map(Math.round)
          .concat(sand, Number(i === 0 || apart(i)));
      }),
    };
  });
  return all.filter(({ samples }) => samples.length);
}

/** All of them as Life asks for them (`LifeGeometry.banks`). */
export const packBanks = (banks: readonly Bank[]): Float32Array | undefined =>
  banks.length ? Float32Array.from(banks.flatMap(({ samples }) => samples)) : undefined;

/** The strips on the GPU: first those of the bed, with this many of the indices, then high water's. */
export type BankMesh = GeometryArrays & { indices: Uint32Array; bed: number };

/** Two triangles to each sample from the one before (life/river-level.ts `across` has the same). */
export function bankMesh(banks: readonly Bank[], unitMeters: number): BankMesh {
  const positions: number[] = [],
    meta: number[] = [],
    ids: number[] = [],
    surface: number[] = [],
    indices: number[] = [];
  let bed = 0;
  for (const [cls, variant, far] of [
    [classId('river_bed'), 0, 2],
    [classId('water_area'), RiverPart.flood, 4],
  ] as const) {
    for (const { id, samples } of banks)
      for (let b = 0; b < samples.length; b += BANK_STRIDE) {
        const [x, y, tx, ty] = [0, 1, far, far + 1].map((i) => samples[b + i]!) as [
          number,
          number,
          number,
          number,
        ];
        const base = ids.length;
        const reach = Math.hypot(tx - x, ty - y) * unitMeters;
        positions.push(x, y, tx, ty);
        for (const share of [0, 1]) {
          meta.push(cls, 0, 0, variant);
          ids.push(id);
          surface.push(share, reach, samples[b + 6]!, 0);
        }
        if (!samples[b + 7]) indices.push(base - 2, base - 1, base, base, base - 1, base + 1);
      }
    bed ||= indices.length;
  }
  return {
    positions: Int16Array.from(positions),
    meta: Uint8Array.from(meta),
    ids: Uint32Array.from(ids),
    ridge: new Int16Array(ids.length),
    surface: Float32Array.from(surface),
    surfaceSize: 4,
    indices: Uint32Array.from(indices),
    bed,
  };
}
