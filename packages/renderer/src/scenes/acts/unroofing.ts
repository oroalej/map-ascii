/**
 * Roofs that a storm tears open. Where a gust strikes, sheets of iron lift off the windward edge of
 * a house, tumble away with the wind and come down somewhere behind it; what they leave are bare
 * rafters over dark rooms.
 */
import type { HistoryPosition, SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { strip } from '../crafts';
import { homeOf, strikesAt, windAt } from '../gusts';
import { within } from '../outline';
import { clamp, dimmed, leanOf, mix, On, type Ink, type Stage } from '../stage';

/** How hard it has to blow for roofs to go. */
const HARD = 0.6;
/** A few sheets that hold together, along the roof and down it, m. */
const PIECE = [2.6, 2.3] as const;
/** How much of a roof is torn off that isn't torn off whole, at least and at most. */
const PART = [0.2, 0.62] as const;
/** For how long a piece flaps before it goes, s, and how much later than its neighbor it does. */
const FLAPS = 1.1;
const LATER = 0.07;
/** How long it flies, s, and how far, m, at least and at most. */
const FLIES = [1.6, 3.4] as const;
const FAR = [18, 95] as const;
/** What share of the pieces breaks up, so nothing of them is left lying where they come down. */
const LOST = 0.35;
/** How long the streak behind it is at most, characters. */
const STREAK = 3;

const WOOD: Ink = 0xe0a662;
/** Iron as it is bare, painted and rusty, seen from above and from below. */
const IRON: readonly Ink[] = [0xd4dee8, 0xb4c4d4, 0xe08850, 0xc8d4dc, 0x7fb0d8];

type Cell = { col: number; row: number; piece: number; glyph: string; ink: Ink };
type Piece = {
  /** Its middle, m from the first character of the ground. */
  x: number;
  y: number;
  /** When it goes, s; never if that is infinite. */
  leaves: number;
};
type House = { cells: Cell[]; pieces: Piece[]; angle: number };

const worked = new WeakMap<SceneActOf<'unroofing'>, { key: string; houses: House[] }>();

export const unroofing: Act<'unroofing'> = (stage, act, time, seed) => {
  const [homeX, homeY] = homeOf(stage);
  // The camera stands still for most of a scene: then the houses needn't be worked out anew.
  const key = [stage.wide, stage.cols, stage.rows, homeX, homeY].join();
  let known = worked.get(act);
  if (known?.key !== key) {
    const houses = act.rings.map((ring, n) => houseOf(stage, act, ring, n, seed));
    worked.set(act, (known = { key, houses }));
  }
  for (const { cells, pieces } of known.houses)
    for (const { col, row, piece, glyph, ink } of cells) {
      const { leaves } = pieces[piece]!;
      if (time >= leaves) stage.set(col, row, glyph, ink, On.roofs);
      // It lifts and falls back at its edge before it goes.
      else if (time > leaves - FLAPS && stage.dice(piece, stage.beat(9)) < 0.55)
        stage.set(col, row, '=', 0xf4f8fc, On.roofs);
    }
  known.houses.forEach(({ pieces, angle }, n) =>
    pieces.forEach((piece, i) => {
      if (time >= piece.leaves) blown(stage, act, piece, angle, time - piece.leaves, (seed * 64 + n) * 256 + i); // prettier-ignore
    }),
  );
};

/** A house by its outline: what is under each character of its roof, and when that comes to light. */
function houseOf(
  stage: Stage,
  { whole, seconds, winds, rings }: SceneActOf<'unroofing'>,
  ring: readonly HistoryPosition[],
  n: number,
  seed: number,
): House {
  const { wide, tall } = stage;
  const corners = ring.map((at) => stage.spot(at));
  const sides = corners.map(([x, y], i) => {
    const [toX, toY] = corners[(i + 1) % corners.length]!;
    return [toX - x, toY - y] as const;
  });
  // Its ridge runs along its longest side.
  const [dx, dy] = sides.reduce((a, b) => (Math.hypot(...b) > Math.hypot(...a) ? b : a));
  const long = Math.hypot(dx, dy) || 1;
  const [cos, sin] = [dx / long, dy / long];
  const us = corners.map(([x, y]) => x * cos + y * sin),
    vs = corners.map(([x, y]) => y * cos - x * sin);
  const [u0, v0] = [Math.min(...us), Math.min(...vs)];
  const [length, breadth] = [Math.max(...us) - u0, Math.max(...vs) - v0];
  const across = Math.max(1, Math.round(length / PIECE[0])),
    down = Math.max(1, Math.round(breadth / PIECE[1]));

  // One house after the other, and each from the side the wind comes from.
  const blows = winds.find(({ strength }) => strength > HARD)?.from ?? 0;
  const begins = blows + ((seconds - blows) * (n + 0.5 * stage.dice(n, seed + 21))) / (rings.length + 1); // prettier-ignore
  const [windX, windY] = windAt(winds, begins);
  const hard = Math.hypot(windX, windY) || 1;
  const wind = [windX / hard, windY / hard] as const;
  const all = Array.from({ length: across * down }, (_, i) => {
    const u = u0 + (((i % across) + 0.5) / across) * length,
      v = v0 + ((Math.floor(i / across) + 0.5) / down) * breadth;
    const [x, y] = [u * cos - v * sin, u * sin + v * cos];
    const own = (seed * 64 + n) * 256 + i;
    return { i, x, y, own, at: x * wind[0] + y * wind[1] + 2.4 * stage.dice(own, 22) };
  });
  const order = [...all].sort((a, b) => a.at - b.at);
  const share = n < whole ? 1 : PART[0] + (PART[1] - PART[0]) * stage.dice(n, seed + 23);
  const goes = Math.round(share * all.length);
  const pieces: Piece[] = all.map(({ x, y }) => ({ x, y, leaves: Infinity }));
  // A gust takes a third of what is to go.
  const each = Math.max(1, Math.ceil(goes / 3));
  order.slice(0, goes).forEach(({ i, x, y }, turn) => {
    const strikes = strikesAt(stage, wind, x, y, begins);
    const gusts = Math.floor(turn / each) * (strikesAt(stage, wind, x, y, strikes + 0.1) - strikes);
    pieces[i]!.leaves = strikes + gusts + (turn % each) * LATER;
  });

  const [ridge, rafter] = [leanOf(cos, sin), leanOf(-sin, cos)];
  // Every other line of characters across the roof is a rafter, so each is unbroken.
  const laneOf = (col: number, row: number) =>
    rafter === '-' ? row : rafter === '|' ? col : rafter === '/' ? col + row : col - row;
  const cells: Cell[] = [];
  const xs = corners.map(([x]) => x),
    ys = corners.map(([, y]) => y);
  const [left, right] = [Math.max(0, Math.floor(Math.min(...xs) / wide)), Math.min(stage.cols - 1, Math.ceil(Math.max(...xs) / wide))]; // prettier-ignore
  const [top, bottom] = [Math.max(0, Math.floor(Math.min(...ys) / tall)), Math.min(stage.rows - 1, Math.ceil(Math.max(...ys) / tall))]; // prettier-ignore
  for (let row = top; row <= bottom; row++)
    for (let col = left; col <= right; col++) {
      const [x, y] = [(col + 0.5) * wide, (row + 0.5) * tall];
      if (!within(corners, x, y)) continue;
      const [u, v] = [x * cos + y * sin - u0, y * cos - x * sin - v0];
      const piece = Math.min(down - 1, Math.floor((v / breadth) * down)) * across + Math.min(across - 1, Math.floor((u / length) * across)); // prettier-ignore
      const own = stage.dice(col * 131 + row, seed + 24);
      const wood = mix(WOOD, 0xf0d0a0, own * 0.4);
      const wall = [-1, 1].some((side) => !within(corners, x + side * wide, y) || !within(corners, x, y + side * tall)); // prettier-ignore
      const [glyph, ink] =
        Math.abs(v - breadth / 2) < tall / 2
          ? [ridge === '-' ? '=' : ridge, mix(wood, 0xffffff, 0.2)]
          : wall
            ? ['#', dimmed(wood, 0.35)]
            : laneOf(col, row) & 1
              ? [rafter, wood]
              : [own < 0.15 ? '.' : ' ', dimmed(wood, 0.6)];
      cells.push({ col, row, piece, glyph, ink });
    }
  return { cells, pieces, angle: Math.atan2(sin, cos) };
}

/** A piece of roof on its way: it turns over and over, slows down, and stays where it falls. */
function blown(
  stage: Stage,
  { winds }: SceneActOf<'unroofing'>,
  { x, y, leaves }: Piece,
  angle: number,
  since: number,
  own: number,
) {
  const lasts = FLIES[0] + (FLIES[1] - FLIES[0]) * stage.dice(own, 25);
  const lies = since >= lasts;
  if (lies && stage.dice(own, 26) < LOST) return;
  const share = clamp(since / lasts);
  const far = (FAR[0] + (FAR[1] - FAR[0]) * stage.dice(own, 27) ** 1.6) * (1 - (1 - share) ** 1.8);
  const [windX, windY] = windAt(winds, leaves);
  const drifts = Math.atan2(windY, windX) + (stage.dice(own, 28) - 0.5) * 0.5;
  const atX = x + Math.cos(drifts) * far,
    atY = y + Math.sin(drifts) * far;
  if (!stage.sees(atX, atY, PIECE[0])) return;
  const ink = IRON[Math.floor(stage.dice(own, 29) * IRON.length)]!;
  // As fast as it goes at first, one sees a streak of it.
  for (let n = 1; n <= STREAK * (1 - share) && !lies; n++) {
    const back = n * PIECE[0] * 0.7;
    if (back < far)
      stage.mark(atX - Math.cos(drifts) * back, atY - Math.sin(drifts) * back, leanOf(windX, windY), dimmed(ink, 0.25 + 0.2 * n), On.over); // prettier-ignore
  }
  const spins = Math.min(since, lasts) * (5 + 6 * stage.dice(own, 30));
  const turn = angle + spins * 0.35;
  // On its edge there is only a line of it; flat it flashes.
  const flat = lies ? 0.4 + 0.5 * stage.dice(own, 31) : Math.abs(Math.cos(spins));
  const rows = Math.max(1, Math.round((PIECE[1] * flat) / stage.tall));
  const paint = lies ? dimmed(ink, 0.3) : mix(ink, 0xffffff, 0.75 * flat ** 4);
  const long = PIECE[0] * (lies ? 0.6 + 0.4 * stage.dice(own, 32) : 1);
  for (let side = 0; side < rows; side++) {
    const aside = (side - (rows - 1) / 2) * stage.tall;
    strip(stage, [atX - Math.sin(turn) * aside, atY + Math.cos(turn) * aside], turn, long, flat < 0.3 ? '-' : side ? '==' : '#=#', dimmed(paint, side * 0.25), lies ? 0 : On.over); // prettier-ignore
  }
}
