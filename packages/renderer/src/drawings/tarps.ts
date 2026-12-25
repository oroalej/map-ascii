/**
 * A market stall's tarp from above (life/tarps.ts), in characters: a sheet that lies square to its
 * street, from the curb over the goods to behind the vendor, who draws it back over their own head.
 */
import type { TarpLook } from '../life/tarps';
import { artCells, type Stamp } from './stamps';

/** How large a stall is, in characters, for each of `SIZES`: a sheet covers all of it. */
const STALL = [
  [9, 5],
  [7, 3],
  [5, 2],
  [3.6, 2],
  [2, 1],
] as const;
/** Up to which size it has a hem, a ridge and ripples, up to which it drips, and has ropes. */
const FINE = 2,
  ROPED = 1;
/** How many ways it lies, how many steps it goes out in, and in how many a ripple crosses it. */
const WAYS = 32,
  STEPS = 10,
  RIPPLES = 4;
/** How far past its vendor it goes, characters. */
const PAST = 1.8;

/** What a tarp looks like at a moment; equal keys are equal drawings. */
export type TarpDraw = {
  key: string;
  /** Its middle from the stall's, and how long and deep it is now, all in characters across. */
  off: readonly [number, number];
  length: number;
  depth: number;
  draw: () => Stamp;
};

/**
 * The tarp of a stall whose vendor stands `room` characters (columns, rows) off in the direction `to`,
 * px on the screen; a character is `aspect` times as tall as it is wide.
 */
export function tarpDraw(
  { open, folds }: TarpLook,
  size: number,
  to: readonly [number, number],
  room: readonly [number, number],
  aspect: number,
  /** How many ripples have crossed it by now, how strong the wind is, 0-1, and whether water runs off. */
  { ripple = 0, wind = 0, gush = false, night = false } = {},
): TarpDraw {
  const way = ((Math.round((Math.atan2(to[1], to[0]) / (2 * Math.PI)) * WAYS) % WAYS) + WAYS) % WAYS; // prettier-ignore
  const angle = (way / WAYS) * 2 * Math.PI;
  /** Away from the street, and along it. */
  const [sx, sy] = [Math.cos(angle), Math.sin(angle)];
  const [ax, ay] = [-sy, sx];
  const [cols, rows] = STALL[size]!;
  const across = (x: number, y: number) => (Math.abs(x) * cols + Math.abs(y) * rows * aspect) / 2;
  const half = across(ax, ay);
  const front = across(sx, sy);
  const back =
    PAST + Math.min(room[0] / Math.max(1e-6, Math.abs(sx)), (room[1] * aspect) / Math.max(1e-6, Math.abs(sy))); // prettier-ignore
  const depth = front + back;
  /** Half a character, along the street and away from it. */
  const [cu, cv] = [Math.abs(ax) + Math.abs(ay) * aspect, Math.abs(sx) + Math.abs(sy) * aspect].map((one) => one / 2) as [number, number]; // prettier-ignore
  const step = Math.max(1, Math.round(open * STEPS));
  // Never less than a strip of it, while there is any.
  const out = Math.max((step / STEPS) * depth, 2 * cv);
  const moves = step < STEPS;
  const still = size > FINE;
  const waves = still ? 0 : ((Math.floor(ripple * RIPPLES) % RIPPLES) + RIPPLES) % RIPPLES;
  const flaps = wind > 0.5 && !still;
  const drips = size <= FINE && (!folds || open > 0.55) ? (gush || folds ? 2 : 1) : 0;
  const middle = (back - front) / 2;
  return {
    key: `tarp${size}/${way}/${step}/${waves}/${+flaps}${drips}${+night}`,
    off: [sx * middle, sy * middle],
    length: 2 * half,
    depth: out,
    draw: () => {
      const lean = (x: number, y: number) =>
        Math.abs(y) < 0.4 * Math.abs(x) ? '-' : Math.abs(x) < 0.4 * Math.abs(y) ? '|' : x * y < 0 ? '/' : '\\'; // prettier-ignore
      const [hem, brim] = [lean(ax, ay), lean(sx, sy)];
      /** Which of its two slopes is turned to the light, up the screen and to the left. */
      const sunny = sx + 2 * sy > 0;
      const spare = size <= ROPED ? 2 : size <= FINE ? 1 : 0;
      const wide = 2 * Math.ceil(Math.abs(ax) * half + (Math.abs(sx) * depth) / 2 + spare) + 1;
      const tall = 2 * Math.ceil((Math.abs(ay) * half + (Math.abs(sy) * depth) / 2) / aspect + spare / 2) + 1; // prettier-ignore
      const cells = Array.from({ length: tall }, () => Array.from({ length: wide }, () => '  '));
      const phase = (waves / RIPPLES) * 2 * Math.PI;
      /** Where a character is on the sheet: along the street, from the hem over it, and from its rims. */
      const on = (col: number, row: number) => {
        const [x, y] = [col - (wide - 1) / 2, (row - (tall - 1) / 2) * aspect];
        const u = x * ax + y * ay;
        const v = x * sx + y * sy + depth / 2;
        const lift = flaps ? 0.7 * Math.sin(0.8 * v + 1.1 * u - 2 * phase) : 0;
        const [side, far] = [half + lift - Math.abs(u), out + (moves ? 0 : lift) - v];
        return { u, v, side, far, ridge: v - depth * 0.46, is: side >= 0 && far >= 0 && v >= 0 };
      };
      /** The next character across a line along the street: that is one character thick. */
      const next = Math.abs(ay) > Math.abs(ax) * aspect ? [1, 0] : [0, 1];
      for (let row = 0; row < tall; row++)
        for (let col = 0; col < wide; col++) {
          const { u, v, side, far, ridge, is } = on(col, row);
          if (!is) {
            // What runs off it, on to the street.
            const falls = drips && v < 0 && v > -2 * cv * drips && Math.abs(u) < half;
            if (!falls) continue;
            const lane = Math.round(u / (2 * cu));
            if (drips < 2 && (lane + waves) % 3) continue;
            cells[row]![col] = (["'", '.', ':', "'"][(lane * 7 + row + waves) & 3] ?? "'") + 'c';
            continue;
          }
          // What is still rolled up shows the sheet's other side.
          if (moves && far < 2 * cv) {
            cells[row]![col] = `${still ? '#' : hem === '-' ? '=' : hem}a`;
            continue;
          }
          const lit = u * ax + (v - depth / 2) * sx + 2 * (u * ay + (v - depth / 2) * sy) < 0;
          if (
            !still &&
            [
              [1, 0],
              [-1, 0],
              [0, 1],
              [0, -1],
            ].some(([c, r]) => !on(col + c!, row + r!).is)
          ) {
            // prettier-ignore
            cells[row]![col] = (Math.min(v, far) / cv < side / cu ? hem : brim) + (lit ? 'l' : 'd');
            continue;
          }
          if (!still && ridge >= 0 !== on(col + next[0]!, row + next[1]!).ridge >= 0) {
            cells[row]![col] = `${hem === '-' ? '=' : hem}l`;
            continue;
          }
          const wave = Math.sin((still ? 1.9 : 0.75) * u + 0.45 * v - phase);
          const near = ridge > 0 === sunny;
          const glows = night && Math.hypot(u / half, (v - depth * 0.42) / (depth * 0.6)) < 0.75;
          cells[row]![col] =
            wave > 0.6
              ? `${still ? '#' : '%'}l`
              : `${wave < -0.75 ? '%' : '#'}${glows ? 'G' : near ? 'p' : 'r'}`;
        }
      // It is tied down at its corners.
      if (size <= ROPED && !moves)
        for (const [du, dv] of [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ] as const)
          // prettier-ignore
          for (const more of [0.9, 1.9]) {
            const [u, v] = [du * (half + more), dv * (depth / 2 + more)];
            const [x, y] = [u * ax + v * sx, u * ay + v * sy];
            const at = cells[Math.round(y / aspect + (tall - 1) / 2)];
            const col = Math.round(x + (wide - 1) / 2);
            if (at?.[col]?.[1] === ' ' || at?.[col]?.[1] === 'c')
              at[col] = `${lean(du * ax + dv * sx, du * ay + dv * sy)}h`;
          }
      return artCells(cells);
    },
  };
}
