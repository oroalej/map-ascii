/**
 * What whoever goes through a flooded street does to the water (SPEC.md §4 "Storms"), seen from
 * straight above: the wave a vehicle pushes and the wake it trails, the water that laps over the
 * edges of its drawing where that is deep, and the rings round people's and animals' legs. All of it
 * follows from who it is and the time, so nothing is kept between frames, and each mark is a single
 * character so many columns and rows from the middle of whoever it belongs to (drawings/agents.ts).
 */
import { cellHash } from '../glyphs/select';
import { FLOOD, FOAM, WADE } from '../life/flood';
import { ramp } from '../life/sky';
import { Role, type Stamp } from './stamps';

export type Ripple = { glyph: string; across: number; down: number; color: number };
/** Columns to the right and rows down. */
type Way = readonly [number, number];

export const WADING = {
  /** Up to which of the drawings' sizes (agents.ts `SIZES`) there is room for all of it, and for a mark or two. */
  whole: 2,
  hint: 3,
  /** The most marks in a frame: past that whoever is left goes through quietly. */
  most: 600,
  /** Slower than this it stirs up nothing, m/s; and how fast something goes that moves, if nobody says. */
  still: 0.3,
  unknown: 1.5,
  /** How far a wake reaches behind, m, and for each m/s in the shallowest water and in 1 m of it; and at most. */
  trail: { from: 0.9, shallow: 0.45, deeper: 2.4, most: 8 },
  /** How many characters each of its two arms has at most, and how fast they part, m a meter. */
  arm: 7,
  spread: 0.4,
  /** How many times a second its crests move back by one of them. */
  crests: 3,
  /** Water laps over a drawing from this deep on, m; how much of its edge at most, and how often a second it is elsewhere. */
  laps: { from: 0.12, share: 0.24, rate: 0.7 },
  /** Whoever stands is in the middle of a ring every so many s, for so long, and it opens so far, characters. */
  ring: { every: 4.2, lasts: 1.9, opens: 2.2 },
} as const;

/** The color `at` 0-1 of the way from fresh foam to the water it settles into. */
const settled = (at: number) => {
  const part = (by: number) =>
    Math.round(((FOAM.crest >> by) & 255) * (1 - at) + ((FOAM.water >> by) & 255) * at) << by;
  return part(16) + part(8) + part(0);
};
/** Whole steps, so that a mark doesn't shimmer through a hundred colors. */
const FADES = [0, 0.2, 0.38, 0.55].map(settled);
const fade = (at: number) => FADES[Math.min(FADES.length - 1, Math.floor(at * FADES.length))]!;

/** What a crest looks like so far from the middle of what made it: an arc of a ring round that. */
export function crestAt(across: number, down: number): string {
  const [x, y] = [Math.abs(across), Math.abs(down) * 1.8];
  if (y < 0.5 * x) return across < 0 ? '(' : ')';
  return x < 0.6 * y ? '~' : down < 0 ? '.' : "'";
}

/** How deep somebody is in it, m, where it stands `depth` deep on the street: sidewalks are higher. */
export const deepIn = (depth: number, street: boolean) => (street ? depth : depth - FLOOD.kerb);
export const wades = (deep: number) => deep > WADE.wet;

/** What a vehicle goes by: how large it is, m, how fast and how deep it goes, and what is its own, 0-1. */
type Course = {
  length: number;
  width: number;
  speed: number;
  deep: number;
  own: number;
  time: number;
};
/**
 * The bow wave and the wake of a vehicle: `ahead` and `right` are a meter that way. The wake is as
 * long as it is fast and the water is deep, and its two arms start beside its rear wheels.
 */
export function wakeOf(
  { length, width, speed, deep, own, time }: Course,
  ahead: Way,
  right: Way,
  size: number,
): Ripple[] {
  if (speed < WADING.still || size > WADING.hint) return [];
  const { trail, arm, spread, crests } = WADING;
  const at = (along: number, out: number) =>
    [ahead[0] * along + right[0] * out, ahead[1] * along + right[1] * out] as const;
  // A character along it, and across it, m.
  const [step, aside] = [ahead, right].map(
    (way) => 1 / Math.max(Math.abs(way[0]), Math.abs(way[1])),
  ) as [number, number];
  const reach = Math.min(trail.most, trail.from + speed * (trail.shallow + trail.deeper * deep));
  const flow = Math.floor(time * crests + own * 97);
  const marks: Ripple[] = [];
  const put = (glyph: string, [across, down]: Way, age: number) =>
    marks.push({ glyph, across, down, color: fade(age) });
  // Right behind it the water is stirred up, and from far off that is all of it.
  const off = size > WADING.whole ? 0 : (flow & 1 ? 0.2 : -0.2) * width;
  put(flow & 1 ? '~' : '-', at(-length / 2 - 0.6 * step, off), 0.3);
  if (reach > 1.6 * step) put(flow & 2 ? "'" : '-', at(-length / 2 - 1.6 * step, -off), 0.7);
  if (size > WADING.whole) return marks;
  // Up or down the screen its arms are strokes beside it, and otherwise waves.
  const upright = Math.abs(ahead[1]) > 1.3 * Math.abs(ahead[0]);
  const gap = Math.max(step, reach / arm);
  const count = Math.max(2, Math.round(reach / gap));
  for (const side of [-1, 1])
    for (let i = 0; i < count; i++) {
      // Every fourth is a trough, and the troughs run back.
      const crest = (((i - flow + (side > 0 ? 2 : 0)) % 4) + 4) % 4;
      if (i && !crest) continue;
      const back = i * gap;
      const place = at(-0.42 * length - back, side * (width / 2 + 0.4 * aside + spread * back));
      const ends = i > 0.65 * count;
      const wave = upright ? (crest === 2 ? '~' : place[0] < 0 ? '(' : ')') : crest === 2 ? '-' : '~'; // prettier-ignore
      put(ends ? (place[1] < 0 ? "'" : '.') : wave, place, i / count);
    }
  // What it pushes ahead of itself, right across it and a little round its corners.
  const broad = Math.max(1, Math.round((width + 0.6 * aside) / aside));
  for (let i = 0; i < broad; i++) {
    const out = (i - (broad - 1) / 2) * aside;
    const bent = broad > 2 && (!i || i === broad - 1);
    const push = 0.35 * step + (bent ? 0 : 0.5 * step * ramp(speed, 0.5, 2.5));
    const place = at(length / 2 + push, out);
    put(crestAt(...place), place, (i + flow) % 3 ? 0 : 0.3);
  }
  return marks;
}

/** What of a drawing no water covers: its lamps, or one would seem to blink. */
const shines = (role: Role) =>
  (role >= Role.head && role < Role.crown) || role === Role.signal || role === Role.brake;
/**
 * The water over a vehicle's own edges, here and there and elsewhere the next moment, more the
 * deeper it stands: characters from the middle of its drawing.
 */
export function lapsOver({ cols, rows, cells }: Stamp, deep: number, who: number, time: number) {
  const { from, share, rate } = WADING.laps;
  const most = share * ramp(deep, from, FLOOD.deepest);
  const marks: Ripple[] = [];
  if (most <= 0) return marks;
  const role = (col: number, row: number) => cells[(row * cols + col) * 2 + 1]!;
  // Its margin is all round it, so a neighbor is never past the end of a row.
  for (let row = 1; row < rows - 1; row++)
    for (let col = 1; col < cols - 1; col++) {
      const own = role(col, row);
      if (own <= Role.clear || shines(own)) continue;
      const rim = [role(col - 1, row), role(col + 1, row), role(col, row - 1), role(col, row + 1)];
      if (rim.every((next) => next > Role.clear)) continue;
      const seed = cellHash(col * 31 + row, who);
      const turn = Math.floor(time * rate + (seed & 255) / 256);
      if ((cellHash(seed, turn) & 1023) / 1024 >= most) continue;
      const [across, down] = [col - (cols - 1) / 2, row - (rows - 1) / 2];
      marks.push({ glyph: seed & 256 ? '~' : '-', across, down, color: fade(0.6) });
    }
  return marks;
}

/** `turn` 0-1 clockwise from facing right: how far out a ring round a drawing is there, `wider` than it. */
function around({ cols, rows }: Pick<Stamp, 'cols' | 'rows'>, turn: number, wider: number): Way {
  const [x, y] = [Math.cos(turn * 2 * Math.PI), Math.sin(turn * 2 * Math.PI)];
  // Its margin counts as part of it, so the ring is right beside it at first.
  const far = Math.min(
    ((cols - 1) / 2 + wider) / Math.max(1e-6, Math.abs(x)),
    ((rows - 1) / 2 + wider / 1.8) / Math.max(1e-6, Math.abs(y)),
  );
  return [x * far, y * far];
}
/**
 * The rings round someone's legs. One goes out from the foot that has just come down (`flap`,
 * life/people.ts `walkFlap`), on its side and behind, as wide again half a step later; `flap` is
 * undefined for whoever stands, round whom one opens now and then. `heading` is their way, turns.
 */
export function ripplesOf(
  drawing: Pick<Stamp, 'cols' | 'rows'>,
  { flap, heading, own, time }: { flap?: number; heading: number; own: number; time: number },
): Ripple[] {
  if (flap !== undefined) {
    const [side, passing] = [flap & 1 ? 1 : -1, flap & 2 ? 1 : 0];
    const color = fade(passing ? 0.6 : 0.2);
    return [0.22, 0.36].map((turn) => {
      const [across, down] = around(drawing, heading + side * turn, passing);
      return { glyph: crestAt(across, down), across, down, color };
    });
  }
  const { every, lasts, opens } = WADING.ring;
  const age = (((time / every + own) % 1) * every) / lasts;
  if (age >= 1) return [];
  const wider = Math.floor(age * (opens + 1));
  return Array.from({ length: 8 }, (_, i) => i)
    .filter((i) => wider < 2 || i % 4 !== 1)
    .map((i) => {
      const [across, down] = around(drawing, i / 8, wider);
      return { glyph: crestAt(across, down), across, down, color: fade(0.3 + 0.6 * age) };
    });
}
