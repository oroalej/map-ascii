/** What a sports complex is drawn with where nobody is: its lanes, its field and its tiers. */
import type { RuntimeVenue } from '@atlas/shared';
import { leanOf, mix, On, type Ink, type Stage } from '../scenes/stage';
import { frameAt, outOf, ovalOf, standSide, type Frame } from './oval';

/** A running track's rubber and its lines; mown grass in two shades, dry and in the wet months. */
const INK = {
  rubber: [0xf0704e, 0xc9533a],
  line: 0xf0d9cc,
  finish: 0xffffff,
  green: [0x8fd46a, 0x4d8a3c],
  straw: [0xd6b765, 0x8d7a40],
  chalk: 0xe6efe0,
  tier: [0xcfc3a6, 0xa89d84],
  aisle: 0x7d7565,
  rail: 0xe9e2cf,
  wall: 0x8f8671,
} as const;
/** From so many m a character on a complex is too small to be told apart. */
export const VENUE_WIDE = 13;
/** How wide a mown stripe is, and how far apart the aisles between the tiers are, m. */
const STRIPE = 9.7;
const AISLE = 13;
/** The tiers and lanes are drawn one by one from this many characters each on. */
const APART = 1.7;

/** Characters of the ground one could lie on, on the screen, round a middle and so far out. */
function each(
  stage: Stage,
  [x, y]: readonly [number, number],
  reach: number,
  draw: (col: number, row: number, x: number, y: number) => void,
) {
  const { wide, tall, cols, rows } = stage;
  const [left, right] = [Math.max(0, Math.floor((x - reach) / wide)), Math.min(cols, Math.ceil((x + reach) / wide))]; // prettier-ignore
  const [top, bottom] = [Math.max(0, Math.floor((y - reach) / tall)), Math.min(rows, Math.ceil((y + reach) / tall))]; // prettier-ignore
  for (let row = top; row < bottom; row++)
    for (let col = left; col < right; col++) draw(col, row, (col + 0.5) * wide, (row + 0.5) * tall);
}
/** What a character covers of a line across the way (`dx`, `dy`), m. */
const across = ({ wide, tall }: Stage, dx: number, dy: number) => {
  const long = Math.hypot(dx, dy) || 1;
  return (Math.abs(dy) * wide + Math.abs(dx) * tall) / long;
};

/** The lines of a pitch: how far a place is from the nearest, m, and which way that runs. */
function pitchLine(x: number, y: number, wide: number, long: number) {
  const [ax, ay] = [Math.abs(x), Math.abs(y)];
  const [half, end] = [wide / 2, long / 2];
  let near = Infinity;
  let level = false;
  const try_ = (off: number, on: boolean, flat: boolean) => {
    if (on && off < near) [near, level] = [off, flat];
  };
  try_(Math.abs(ax - half), ay <= end, false);
  try_(Math.abs(ay - end), ax <= half, true);
  try_(ay, ax <= half, true);
  // The area before each goal, as wide and deep as the rules have it.
  try_(Math.abs(ax - 20.15), ay >= end - 16.5 && ay <= end, false);
  try_(Math.abs(ay - (end - 16.5)), ax <= 20.15, true);
  return { near, level };
}

/** The track and the field within it; `dry` is how far its grass has turned to straw, 0-1. */
export function drawTrack(stage: Stage, venue: RuntimeVenue, dry: number) {
  const { track, field } = venue;
  const middle = stage.spot(track.center);
  const oval = ovalOf(track);
  const reach = oval.half + oval.radius;
  if (!stage.sees(...middle, reach)) return;
  const frame = frameAt(middle, track.bearing);
  const pitch = frame.back(...stage.spot(field.center));
  const side = standSide(venue);
  const grass = INK.green.map((ink, i) => mix(ink, INK.straw[i]!, dry));
  const { wide } = stage;
  const inner = oval.radius - oval.ring;
  // The line at which every race ends, right across the lanes before the stand.
  const finish = side * -oval.half;
  // What runs along the straights and right across them, everywhere the same.
  const [ends, sides] = [lineOf(stage, frame, 1, 0), lineOf(stage, frame, 0, 1)];
  const largest = Math.max(wide, stage.tall);
  each(stage, middle, reach, (col, row, px, py) => {
    const [x, y] = frame.back(px, py);
    const out = outOf(oval, x, y);
    if (out > oval.radius) return;
    if (out >= inner) {
      // The way its lanes run there.
      const past = Math.max(0, Math.abs(y) - oval.half) * Math.sign(y);
      const { size, lean } = past ? lineOf(stage, frame, -past, x) : sides;
      if (x * side > 0 && Math.abs(y - finish) < ends.size / 2) {
        stage.set(col, row, ends.lean === '-' ? '=' : 'H', INK.finish);
        return;
      }
      const at = (oval.radius - out) / oval.lane;
      const line = Math.abs(at - Math.round(at)) * oval.lane < size / 2;
      if (oval.lane >= APART * size) {
        // Close up each line is seen, with bare rubber between them.
        if (line) stage.set(col, row, lean, INK.line);
        else stage.set(col, row, stage.grain(col, row, 5) < 0.3 ? '.' : ':', INK.rubber[0]);
        return;
      }
      const edge = oval.ring > 3 * size && (oval.radius - out < size || out - inner < size);
      const shade = Math.floor(at / Math.max(1, size / oval.lane)) & 1;
      stage.set(col, row, lean, edge ? INK.line : INK.rubber[shade]!);
      return;
    }
    const [fx, fy] = [x - pitch[0], y - pitch[1]];
    if (wide < 4) {
      const { near, level } = pitchLine(fx, fy, field.width_m, field.length_m);
      const way = level ? ends : sides;
      if (near < way.size / 2) {
        stage.set(col, row, way.lean, INK.chalk);
        return;
      }
      const round = Math.abs(Math.hypot(fx, fy) - 9.15);
      if (round < largest / 2) {
        const { size, lean } = lineOf(stage, frame, -fy, fx);
        if (round < size / 2) {
          stage.set(col, row, lean, INK.chalk);
          return;
        }
      }
    }
    const stripe = Math.floor((fy + 500) / STRIPE) & 1;
    const own = stage.grain(col, row, 7);
    const blade = stripe ? (own < 0.5 ? '"' : "'") : own < 0.45 ? "'" : own < 0.8 ? ',' : '.';
    stage.set(col, row, blade, grass[stripe ? 0 : 1]!);
  });
}
/** A direction of the venue on the stage. */
const turned = ({ turn }: Frame, x: number, y: number): [number, number] => {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  return [x * cos - y * sin, x * sin + y * cos];
};

/** What a line that runs that way on the venue is drawn with, and how much of it a character covers, m. */
const lineOf = (stage: Stage, frame: Frame, x: number, y: number) => {
  const [dx, dy] = turned(frame, x, y);
  return { lean: leanOf(dx, dy), size: across(stage, dx, dy) };
};

/** Its stand, from above: tiers all along it, stairs between their blocks, and a rail in front. */
export function drawStand(stage: Stage, venue: RuntimeVenue) {
  const { stand, track } = venue;
  const middle = stage.spot(stand.center);
  const reach = Math.hypot(stand.length_m, stand.depth_m) / 2;
  if (!stage.sees(...middle, reach + 60)) return;
  const frame = frameAt(middle, track.bearing);
  const side = standSide(venue);
  // Seen from where the map leans its roof is farther out, and that much larger (tilt.ts).
  const from = stage.roofAt(0, 0, stand.height_m);
  const grown = stage.roofAt(1, 0, stand.height_m)[0] - from[0];
  const seen = stage.roofAt(...middle, stand.height_m);
  const { lean, size } = lineOf(stage, frame, 0, 1);
  const level = lineOf(stage, frame, 1, 0).size;
  const tier = Math.max(0.85, size);
  each(stage, seen, reach * grown, (col, row, px, py) => {
    const [x, y] = frame.back((px - from[0]) / grown, (py - from[1]) / grown);
    if (Math.abs(x) > stand.depth_m / 2 || Math.abs(y) > stand.length_m / 2) return;
    // From the rail in front up to its wall.
    const up = stand.depth_m / 2 + x * side;
    let glyph = lean;
    let ink: Ink = INK.tier[Math.floor(up / tier) & 1]!;
    if (up < size) ink = INK.rail;
    else if (stand.depth_m - up < size) [glyph, ink] = ['#', INK.wall];
    else {
      const block = (y + stand.length_m / 2) % AISLE;
      if (block < Math.max(1.2, level)) [glyph, ink] = [lean === '|' ? '=' : 'H', INK.aisle];
    }
    stage.set(col, row, glyph, ink, On.roofs);
  });
}
