/**
 * What is let off down in the streets, from straight above and as large as it is: fountains, ground
 * wheels, sparklers and strings of firecrackers. From far up each of them is one bright character
 * with its light round it.
 */
import { noise } from '../../scenes/noise';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';

const TURN = Math.PI * 2;
const HOT = 0xfff8dc,
  GOLD = 0xffc24a,
  EMBER = 0xf0702a;
/** From how far up on, m a character, one of them is no more than a character. */
const DOT = 2.6;
/** Everything flickers softly, some 2 times a second. */
const flicker = (stage: Stage, own: number) => 0.72 + 0.56 * (noise(stage.time * 2.2, 3, own & 63) - 0.5); // prettier-ignore

/** Light on the ground; from far up it is only that of a character and those next to it. */
export function gleam(
  stage: Stage,
  x: number,
  y: number,
  reach: number,
  color: Ink,
  strength: number,
  high = 0,
) {
  const { wide, tall, cols, rows, light } = stage;
  if (reach > wide * 2.2) return stage.glow(x, y, reach, color, strength, high);
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  for (let n = 0; n < 5; n++) {
    const [c, r] = [col + NEXT[n * 2]!, row + NEXT[n * 2 + 1]!];
    if (c < 0 || r < 0 || c >= cols || r >= rows) continue;
    const share = n ? strength * 0.22 : strength * 0.6;
    const i = (r * cols + c) * 4;
    light[i] = light[i]! + (color >> 16) * share;
    light[i + 1] = light[i + 1]! + ((color >> 8) & 255) * share;
    light[i + 2] = light[i + 2]! + (color & 255) * share;
  }
}
/** Itself, and the four beside it. */
const NEXT = [0, 0, -1, 0, 1, 0, 0, -1, 0, 1];

/** One seen from far up: a star in the street that twinkles. */
export function twinkle(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  color: Ink,
  power: number,
) {
  const bright = flicker(stage, own) * power;
  stage.mark(x, y, bright > 0.78 ? '*' : '+', mix(dimmed(color, 0.35), HOT, clamp(bright - 0.2)), On.lit); // prettier-ignore
}

/** How a burning thing comes and goes, 0-1, `age` s into the `lasts` it burns. */
export const burning = (age: number, lasts: number) =>
  ease(0, 0.7, age) * (1 - ease(lasts - 1.4, lasts, age));

/** Gold, but for one in four, which is silver. */
const FLOWERS: readonly (readonly [Ink, Ink])[] = [
  [GOLD, EMBER],
  [GOLD, EMBER],
  [GOLD, EMBER],
  [0xe8f2ff, 0x86a4e8],
];
/**
 * Every character of a round patch of ground `radius` m wide each way, with how far out it is, 0-1,
 * and the way there: what is on them is worked out anew each time, as sparks have no gaps to hide.
 */
function patch(
  stage: Stage,
  x: number,
  y: number,
  radius: number,
  each: (col: number, row: number, out: number, angle: number) => void,
) {
  const { wide, tall } = stage;
  const [left, right] = [Math.floor((x - radius) / wide), Math.floor((x + radius) / wide)];
  const [top, bottom] = [Math.floor((y - radius) / tall), Math.floor((y + radius) / tall)];
  for (let row = Math.max(0, top); row <= Math.min(stage.rows - 1, bottom); row++)
    for (let col = Math.max(0, left); col <= Math.min(stage.cols - 1, right); col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const out = Math.sqrt(dx * dx + dy * dy) / radius;
      if (out < 1) each(col, row, out, Math.atan2(dy, dx) / TURN + 0.5);
    }
}
/** The light of something that burns: a pool of it on the ground, with sparks that have come down. */
function pool(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  radius: number,
  color: Ink,
  power: number,
) {
  gleam(stage, x, y, radius * 3.2, color, 0.7 * power * flicker(stage, own), 1);
  if (stage.wide > DOT) return;
  const turn = stage.beat(1.9, stage.dice(own, 405)) & 63;
  patch(stage, x, y, radius * 1.9, (col, row, out) => {
    if (out < 0.5 || stage.taken(col, row)) return;
    if (stage.grain(col, row, 460 + turn) < 0.1 * (1 - out) * power)
      stage.set(col, row, out < 0.7 ? "'" : '.', dimmed(color, 0.25 + 0.4 * out), On.lit);
  });
}

const CALM = [0, 0] as const;
/** How fast sparks run outward, m/s, and at most, characters a second; and how far apart those of one ray are. */
const FLIES = 2.1,
  RUNS = 2.4,
  GAP = 3;
/**
 * A cone on the ground that throws sparks: from above a white heart with even rays round it, which
 * run outward all together, so that it is one thing and not a scatter.
 */
export function fountain(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  radius: number,
  power: number,
  /** How the wind blows its sparks: so much of its own reach farther that way, and less far against it. */
  [lx, ly]: readonly [number, number] = CALM,
) {
  if (power <= 0.02 || !stage.sees(x, y, radius * 4)) return;
  const [ink, edge] = FLOWERS[own % FLOWERS.length]!;
  pool(stage, own, x, y, radius, 0xffa648, power);
  if (stage.wide > DOT) return twinkle(stage, own, x, y, ink, power);
  const { wide, tall, time } = stage;
  const far = radius * (0.4 + 0.6 * power);
  const across = far / wide;
  // Between its sparks it is dark: lit ground there would blink as they go by.
  const blown = 1 + Math.hypot(lx, ly);
  patch(stage, x, y, radius * blown + 0.3 * wide, (col, row) => stage.clear(col, row, On.lit));
  const ways = across < 5 ? 8 : across < 9 ? 12 : 16;
  const gone = time * Math.min(RUNS, FLIES / wide);
  for (let way = 0; way < ways; way++) {
    const angle = (way / ways) * TURN;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const step = 1 / Math.max(Math.abs(cos) / wide, Math.abs(sin) / tall);
    const flies = far * Math.max(0.45, 1 + cos * lx + sin * ly);
    for (let n = 1; n * step < flies + 0.3 * wide; n++) {
      const out = Math.min(1, (n * step) / flies);
      // Every other ray is half a step behind.
      const run = (n - gone + (way & 1) * (GAP / 2)) % GAP;
      const gap = (run + GAP) % GAP < 1;
      if (gap && out > 0.35) continue;
      const glyph = out < 0.4 ? '*' : out < 0.75 ? '+' : "'";
      stage.mark(x + cos * n * step, y + sin * n * step, glyph, mix(out < 0.4 ? HOT : ink, edge, clamp(out * 0.9 - 0.2)), On.lit); // prettier-ignore
    }
  }
  if (wide < 0.9) for (const by of [-1, 1]) stage.mark(x + by * wide, y, '#', HOT, On.lit);
  stage.mark(x, y, '@', HOT, On.lit);
}

/** How often it goes round, a second. */
const SPINS = 0.3;
const WHEELS: readonly (readonly [Ink, Ink])[] = [
  [0xffb84a, 0xfff2c8],
  [0xff8068, 0xffe0a0],
];
/** A trumpillo: it spins on the ground, and its sparks wind out of it in arms. */
export function wheel(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  radius: number,
  power: number,
) {
  if (power <= 0.02 || !stage.sees(x, y, radius * 4)) return;
  const inks = WHEELS[own % WHEELS.length]!;
  pool(stage, own, x, y, radius, mix(inks[0], 0xffa040, 0.6), power);
  if (stage.wide > DOT) return twinkle(stage, own, x, y, inks[0], power);
  const way = own & 1 ? 1 : -1;
  // It grows from its middle, and what is out already stays as it is.
  const grown = 0.35 + 0.65 * power;
  const arms = radius > 2.4 ? 4 : 3;
  const spun = stage.time * SPINS;
  patch(stage, x, y, radius, (col, row, out, angle) => {
    if (out > grown) return stage.clear(col, row, On.lit);
    // The farther out, the longer ago it left.
    const at = ((((angle * way - spun + out * 0.42) * arms) % arms) + arms) % arms;
    const [arm, along] = [Math.floor(at), at % 1];
    // Between them it is dark: lit ground there would blink as they go by.
    if (along > 0.56 && out > 0.2) return stage.clear(col, row, On.lit);
    const glyph = out < 0.2 ? '#' : along < 0.3 ? '*' : out < 0.75 ? '+' : "'";
    const ink = mix(inks[arm & 1]!, HOT, out < 0.35 ? 0.6 : 0.2);
    stage.set(col, row, glyph, dimmed(ink, 0.3 * out + 0.5 * along), On.lit);
  });
  stage.mark(x, y, '0', HOT, On.lit);
}

/** A sparkler in a child's hand, who draws circles with it: a small ring of sparks. */
export function sparkler(stage: Stage, own: number, x: number, y: number, power = 1) {
  if (power <= 0.05) return;
  const { wide, tall, time } = stage;
  if (wide > 5) return;
  gleam(stage, x, y, 3.4, 0xffd890, 0.42 * power * flicker(stage, own), 1.1);
  if (wide > 1.3) return twinkle(stage, own, x, y, 0xffe8a8, power);
  const spin = time * (4.4 + stage.dice(own, 411)) * (own & 1 ? 1 : -1);
  const ring = Math.max(0.55, wide * 0.8);
  for (let n = 4; n >= 0; n--) {
    const angle = spin - n * 0.75 * Math.sign(spin);
    const glyph = n === 0 ? '*' : n < 3 ? '+' : "'";
    stage.mark(x + Math.cos(angle) * ring, y + Math.sin(angle) * Math.max(ring, tall * 0.7), glyph, mix(HOT, 0xff9a40, n / 5), On.lit); // prettier-ignore
  }
  // What flies off it.
  for (let n = 0; n < 3; n++) {
    const angle = stage.dice(own * 3 + n, 420 + (stage.beat(1.9) & 255)) * TURN;
    stage.mark(x + Math.cos(angle) * (ring + wide), y + Math.sin(angle) * (ring + tall), '.', 0xffc870, On.lit); // prettier-ignore
  }
}

/** How fast a string burns along, m/s. */
export const BURNS = 1.5;
/** How long one of so many m takes until its last spark, s. */
export const stringLasts = (length: number) => length / BURNS + 1.6;
const PAPER = 0xe03a34;
/** How often a second one cracks at the same place. */
const CRACKS = 1.1;
/**
 * A string of firecrackers laid along the street: it crackles from one end to the other, and where
 * it has been there is red paper (`scraps`).
 */
export function firecrackers(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  length: number,
  age: number,
  /** How far it gets, m: in the rain not always to its end (wet.ts). */
  stops = length,
) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const place = (along: number, aside = 0): [number, number] => [
    x + cos * (along - length / 2) - sin * aside,
    y + sin * (along - length / 2) + cos * aside,
  ];
  const gone = Math.min(stops, age * BURNS);
  const { wide, tall } = stage;
  const step = Math.min(wide / Math.max(0.2, Math.abs(cos)), tall / Math.max(0.2, Math.abs(sin)));
  if (gone < length) stage.line(place(gone), place(length), PAPER, { glyph: wide > DOT ? '-' : '=' }); // prettier-ignore
  const power = ease(0, 0.4, age) * (1 - ease(stops, stops + 1.6 * BURNS, age * BURNS));
  if (power <= 0.02) return;
  const [hx, hy] = place(Math.min(gone, length));
  gleam(stage, hx, hy, 8, 0xffc070, 0.6 * power * flicker(stage, own), 0.6);
  if (wide > DOT) return twinkle(stage, own, hx, hy, 0xfff0b0, power);
  // Round its end each character cracks in its own time, there for a moment and then dark for longer.
  const [headCol, headRow] = [Math.floor(hx / wide), Math.floor(hy / tall)];
  patch(stage, hx, hy, Math.max(1.7, step * 2), (col, row, out) => {
    const turn = stage.time * CRACKS + stage.grain(col, row, 431);
    // Those next to where it burns are dark, so that it stands out.
    const near = Math.abs(col - headCol) < 2 && row === headRow;
    if (stage.isFree(col, row) || near) stage.clear(col, row, On.lit);
    if (near) return;
    if (turn % 1 > 0.4 || stage.dice((Math.floor(turn) * 7 + col * 13 + row * 57 + own) & 0xffff, 432) < 0.9 * out) return; // prettier-ignore
    const fresh = turn % 1 < 0.2;
    stage.set(col, row, fresh ? '*' : '+', fresh ? HOT : 0xff9a48, On.lit);
  });
  stage.mark(hx, hy, '#', HOT, On.lit);
}

const REDS: readonly Ink[] = [0xff4a40, 0xe03238, 0xff7a62, 0xf04458, 0xffb4a4];
/** Dense ones among them, or a paved plaza would show through. */
const SCRAPS = ',%"~*;%\'';
const SODDEN = '%#;%&~';
/**
 * Red paper that firecrackers leave, thick in the middle, `reach` m along the street and across it;
 * swept away as far as `clean` of its length. A little of it stirs in the wind.
 */
export function scraps(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  [long, broad]: readonly [number, number],
  dense: number,
  clean = 0,
  /** 0-1: how wet it is, and so in clumps, and darker. */
  wet = 0,
) {
  if (dense <= 0.02 || !stage.sees(x, y, long)) return;
  const { wide, tall } = stage;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const left = Math.max(0, Math.floor((x - long) / wide)),
    right = Math.min(stage.cols - 1, Math.floor((x + long) / wide));
  const top = Math.max(0, Math.floor((y - long) / tall)),
    bottom = Math.min(stage.rows - 1, Math.floor((y + long) / tall));
  // From farther up each character has more of it under it, down to what is still a trace.
  const thick = dense * clamp(0.75 + wide * 0.12, 0.8, 1.15);
  const stirred = stage.beat(0.8, stage.dice(own, 440));
  for (let row = top; row <= bottom; row++)
    for (let col = left; col <= right; col++) {
      const [dx, dy] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const [u, v] = [(dx * cos + dy * sin) / long, (dy * cos - dx * sin) / broad];
      const off = u * u + v * v;
      if (off >= 1 || (clean && (u + 1) / 2 < clean)) continue;
      const grain = stage.grain(col, row, 441 + (own & 7));
      if (grain > thick * (1 - off) ** 0.7) continue;
      const clump = wet > 0 ? noise(dx / 1.7 + (own & 63), dy / 1.9, 14) : 1;
      if (clump < 0.46 * wet) continue;
      const kind = stage.grain(col, row, grain < 0.05 ? 442 + (stirred & 31) : 450);
      const ink = REDS[Math.floor(kind * 97) % REDS.length]!;
      if (wet > 0.3)
        stage.set(col, row, SODDEN[Math.floor(kind * SODDEN.length)]!, dimmed(ink, wet * (0.18 + 0.3 * kind)), On.land); // prettier-ignore
      else stage.set(col, row, SCRAPS[Math.floor(kind * SCRAPS.length)]!, ink, On.land);
    }
}
