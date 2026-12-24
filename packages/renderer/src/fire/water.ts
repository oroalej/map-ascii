/** The water that puts a fire out: the hoses on the street, the jets over the roof, and what runs off. */
import type { Meters } from '../life/sky';
import { sample } from '../life/random';
import { noise } from '../scenes/noise';
import { leanOf } from '../scenes/stage';
import { strokes } from '../storm/wire';
import { between } from '../touch/ink';
import type { Stream } from './blaze';
import { mixed, Over, type Cells } from './cells';
import type { View } from './view';

export const WATER = {
  /** From this zoom on the jets show, and the hoses. */
  jets: 16.6,
  hoses: 17.3,
  /** Whoever holds one sweeps it so far to each side, m, so fast, radians/s; its far end is so much behind, s. */
  sweeps: 0.8,
  turns: 1.3,
  lags: 0.7,
  /** For so much of its way a jet holds together; then it breaks into drops, so far to each side in the end, m. */
  holds: 0.55,
  broad: [0.75, 2.1],
  thick: 0.85,
  /** It pulses, so far from one to the next, m, and so many a second: with each of them a place gets brighter once, and never may more than twice (WCAG 2.3.1). */
  wave: 4.5,
  beat: 1.4,
  /** How far it splashes, m. */
  splash: 1.9,
  /** How far a hose bends to each side of its way, m, and how far it is from one bend to the next but one, m. */
  slack: 1.1,
  bends: 9,
  /** How far the puddle reaches from its middle, m. */
  pool: 3,
} as const;
/** A hose with water in it, from its brightest on, and one that lies flat. */
const HOSE = [0xff7a5c, 0xff4a32, 0xb83a2a] as const;
/** The puddle's glints, and the rest of it. */
const POOL = [0x3c76b0, 0x234f80] as const;
/** The water, from where it shines most. */
const BRIGHT = 0xd2f1ff,
  CLEAR = 0x86ccff,
  SPRAY = 0x2f80d2;

const wrap = (value: number) => value - Math.floor(value);

/** The jets over the roof, each from its nozzle to where it comes down. */
export function drawJets(cells: Cells, streams: readonly Stream[], { time, zoom }: View) {
  if (zoom < WATER.jets) return;
  const { wide, tall } = cells;
  streams.forEach(({ from, to }, i) => {
    const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (long < 1) return;
    const [ux, uy] = [(to[0] - from[0]) / long, (to[1] - from[1]) / long];
    /** How far aside it is there, m: straight on from the nozzle, and late in the end. */
    const aside = (s: number) =>
      s * WATER.sweeps * Math.sin(WATER.turns * (time - WATER.lags * s) + 2.4 * i);
    const place = (s: number): Meters => [
      from[0] + ux * long * s - uy * aside(s),
      from[1] + uy * long * s + ux * aside(s),
    ];
    const lean = leanOf(ux, uy);
    const line = lean === '-' ? '=' : lean;
    // How thick it is at first; one character at least.
    const thin = Math.max(WATER.thick, Math.abs(ux) * tall, Math.abs(uy) * wide) / 2;
    const [[x, y], [lx, ly]] = [place(0.5), place(1)];
    const reach = long / 2 + WATER.sweeps + WATER.splash;
    const [cols, rows] = [Math.ceil(reach / wide), Math.ceil(reach / tall)];
    const [mx, my] = [Math.round(x / wide), Math.round(y / tall)];
    for (let row = my - rows; row <= my + rows; row++)
      for (let col = mx - cols; col <= mx + cols; col++) {
        const [px, py] = [col * wide - from[0], row * tall - from[1]];
        const s = (px * ux + py * uy) / long;
        const off = py * ux - px * uy - aside(Math.min(1, Math.max(0, s)));
        const far = Math.hypot(col * wide - lx, row * tall - ly) / WATER.splash;
        const broad = between(WATER.broad, s);
        const [lands, flies] = [far < 1, s > 0 && s <= 1 && Math.abs(off) < Math.max(thin, broad)];
        if (!lands && !flies) continue;
        const core = Math.abs(off) <= thin;
        const loose = lands ? 1 : Math.max(0, (s - WATER.holds) / (1 - WATER.holds));
        // How long ago the last pulse came by, 0-1: its middle is ahead, and no drop is in line. Where
        // it comes down it bursts apart, all the way round.
        const way = lands && s > 1 ? 1 + (far * WATER.splash) / long : s - (0.6 * off * off) / long;
        const on = wrap(WATER.beat * time - (way * long) / WATER.wave + 0.35 * loose * sample(col, row, 5)); // prettier-ignore
        // Its rim comes and goes with every pulse.
        if (!core && on > 0.5 && (lands ? far > 0.6 : Math.abs(off) > 0.7 * broad)) continue;
        const bright = Math.max(0, 1 - on - (lands ? far : core ? 0 : 0.5));
        const glyph = core && on > 0.6 * loose ? line : on < 0.3 * loose ? (far < 0.5 ? '%' : '*') : on < 0.45 ? ':' : on < 0.7 ? "'" : '.'; // prettier-ignore
        const color = bright > 0.5 ? mixed(CLEAR, BRIGHT, 2 * bright - 1) : mixed(SPRAY, CLEAR, 2 * bright); // prettier-ignore
        cells.set(col, row, glyph, core && !lands ? mixed(color, CLEAR, 0.6) : color, Over.water, true); // prettier-ignore
      }
  });
}

/** What lies on the ground, m east and south of the house. */
export type Laid = {
  hoses: readonly { way: readonly Meters[]; runs: boolean }[];
  /** What runs off: where they stand who bring it, and how much of it there is, 0-1. */
  pool: { at: Meters; share: number };
};

/** The hoses, which lie on the ground under whoever walks over them, and the puddle there. */
export function layWater(cells: Cells, { hoses, pool }: Laid, view: View) {
  const { time, zoom, night } = view;
  if (zoom < WATER.hoses) return;
  const { wide, tall } = cells;
  puddle(cells, pool, view);
  for (const { way, runs } of hoses)
    strokes(curved(way), wide, tall).forEach(({ glyph, col, row }, n) => {
      const on = 1 - wrap((n * wide) / WATER.wave - WATER.beat * time);
      const color = runs ? mixed(HOSE[0], HOSE[1], on) : HOSE[2];
      // The fire and the truck's lamps are on them.
      cells.set(col, row, glyph, mixed(color, 0, 0.3 * night), Over.water, night > 0);
    });
}

function puddle(cells: Cells, { at: [x, y], share }: Laid['pool'], { time, night }: View) {
  if (share <= 0) return;
  const { wide, tall } = cells;
  // Between them and the wall, and longer along it.
  const [mx, my] = [0.75 * x, 0.75 * y];
  const long = Math.hypot(x, y) || 1;
  const size = WATER.pool * Math.sqrt(share);
  const [cols, rows] = [Math.ceil((2 * size) / wide), Math.ceil((2 * size) / tall)];
  for (let r = -rows; r <= rows; r++)
    for (let c = -cols; c <= cols; c++) {
      const [ex, ey] = [c * wide, r * tall];
      const out = (ex * x + ey * y) / long;
      const along = (ey * x - ex * y) / long;
      const ragged = noise(along / 1.3 + 99, out / 1.3 + 99, 3) - 0.5;
      const far = Math.hypot(along / 1.7, out) / size + 1.1 * ragged;
      if (far > 1) continue;
      const [col, row] = [Math.round(mx / wide) + c, Math.round(my / tall) + r];
      // It glints here and there, each place in its own time.
      const own = sample(col, row, 7);
      const glint = far < 0.8 && Math.floor(time / 1.4 + own * 9) % 5 === 0;
      cells.set(
        col,
        row,
        far > 0.8 ? '.' : glint ? '~' : '-',
        glint ? POOL[0] : POOL[1],
        Over.ash,
        night > 0,
      );
    }
}

/**
 * A hose lies in curves round the places they have dragged it to (life/fire-crew.ts), never in corners
 * and never tight. The curves count from the truck: they stay where they are while its end moves on.
 */
export function curved(way: readonly Meters[]): Meters[] {
  const line = way.flatMap((b, i) => {
    const [a, c, d] = [way[i - 1] ?? b, way[i + 1], way[i + 2] ?? way[i + 1]];
    if (!c || !d) return [b];
    const count = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) / 0.25);
    // A Catmull-Rom spline.
    return Array.from({ length: count }, (_, n): Meters => {
      const t = n / count;
      const at = (axis: 0 | 1) => {
        const [p, q, r, s] = [a[axis], b[axis], c[axis], d[axis]];
        return q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)));
      };
      return [at(0), at(1)];
    });
  });
  let gone = 0;
  const far = line.map(([x, y], i) => (gone += i ? Math.hypot(x - line[i - 1]![0], y - line[i - 1]![1]) : 0)); // prettier-ignore
  return line.map(([x, y], i): Meters => {
    const [[ax, ay], [bx, by]] = [line[Math.max(0, i - 1)]!, line[Math.min(line.length - 1, i + 1)]!]; // prettier-ignore
    const long = Math.hypot(bx - ax, by - ay) || 1;
    // Its ends are where they are held.
    const loose = WATER.slack * Math.min(1, far[i]! / 3, (gone - far[i]!) / 3);
    const off = loose * Math.sin((2 * Math.PI * far[i]!) / WATER.bends);
    return [x - ((by - ay) / long) * off, y + ((bx - ax) / long) * off];
  });
}
