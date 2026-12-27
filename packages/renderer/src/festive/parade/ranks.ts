/** The contingents of schools: cadet officers, and platoons in uniform who march in step. */
import type { FormationBlock } from '../../life/formation-layout';
import type { ReviewingStand } from '../../life/reviewing-stand';
import type { Art } from '../../drawings/stamps';
import { alongside, glides, isMark } from '../../scenes/people';
import { shouldered } from '../../scenes/ranks';
import { clamp, dimmed, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { WindNow } from '../../life/wind';
import { DRY, type FestiveWeather } from '../weather';
import { cadetsOf, caped, colorsOf, isYoung, womenOf, type Uniform } from './schools';
import type { Track } from './track';

/** Steps a second: quick time, as the drums beat it. */
export const TEMPO = 2;
/** From one rank to the next, m, as the formation has them, and half as far as the files reach. */
const RANK = 2,
  FILES = 2;

/** Road between those who march. */
export const BARE = [' ', 0] as const;
const WHITE: Ink = 0xffffff,
  STEEL: Ink = 0xe4ecf6,
  SPLASH: Ink = 0x9cc8e4;
/** How many of the places between two ranks a foot throws water up at, in a downpour. */
const SPLASHES = 0.34;
/** What is spun by hand, by eighths of a turn. */
export const TURNS = '-\\|/';

/**
 * A salute, in s: the officer calls it, and after that the hands go up, one rank behind the other;
 * at the next call all of them drop at once, and the block stamps.
 */
export const SALUTE = { calls: 0.5, runs: 1.2, drops: 3.7, stamps: 4.4, lasts: 5.2 } as const;
/** How far up a rank's hands are, 0-1, `share` of the way to the back of the block. */
export function saluted(age: number | undefined, share: number) {
  if (age === undefined) return 0;
  const up = ease(0, 0.18, age - SALUTE.calls - share * SALUTE.runs);
  return up * (1 - ease(0, 0.25, age - SALUTE.drops));
}

/** How far ahead of its first rank a platoon's leader goes, m. */
export const LEADER = 2.4;

/** Where along the stand a contingent does what, in m from the start of it. */
export const EYES = { from: -5, to: 10 } as const;
export const DRILL = { from: 10, to: 26 } as const;
/** Whether one `s` m along has the eyes on those in the stand, or spins a rifle for them. */
export const isIn = (
  { from, to }: { from: number; to: number },
  at: ReviewingStand | undefined,
  s: number,
) => !!at && s > at.from + from && s < at.from + to;
export const looksUp = (at: ReviewingStand | undefined, s: number) => isIn(EYES, at, s);

/**
 * One platoon whose first rank is `front` m along. `age`: how long ago it was told to salute, s.
 * Returns whether any of it is on the screen.
 */
export function platoon(
  track: Track,
  block: FormationBlock,
  front: number,
  age?: number,
  { rain, cover, gale }: FestiveWeather = DRY,
) {
  const { stage, layout } = track;
  if (stage.stand) return stage.stand.platoon(stage.stand.relief, track, block, front, age, { cover, gale }); // prettier-ignore
  const first = track.sliceAt(front);
  const last = track.sliceAt(front - block.length);
  const uniform = (block.women ? womenOf : cadetsOf)(block.contingent);
  const cape = caped(block.contingent, uniform);
  const young = gale > 0 && isYoung(block.contingent, layout.bands);
  const step = stage.beat(TEMPO);
  const stamps = age !== undefined && age > SALUTE.stamps && age < SALUTE.stamps + 0.35;
  let seen = false;
  // The map draws each rank whole, between its characters; on the stage is only the road under them.
  const slides = !!stage.walkers?.takes;
  for (let i = first; i > last; i--) {
    if (!track.sees(i, 12)) continue;
    seen = true;
    const rows = Math.max(1, Math.round(RANK / track.each(i)));
    const behind = first - i;
    const [rank, r] = [Math.floor(behind / rows), behind % rows];
    // Capes go on, and the youngest go home, rank by rank.
    const own = stage.dice(block.back * 3 + rank, 95);
    if (young && own < gale) continue;
    const wears = own < cover ? cape : uniform;
    // Nobody of a rank that has no room for its legs.
    if (r === 0 && rows > 2 && i - last < rows - 1) break;
    // At the stand they do it rank by rank as they come to it, without being asked.
    const s = track.s[i + r] ?? track.s[i]!;
    const hands = Math.max(+looksUp(layout.stand, s), saluted(age, behind / Math.max(1, first - last))); // prettier-ignore
    const drills = isIn(DRILL, layout.stand, s);
    const of = { rank, r, rows, step, hands, drills, wears, stamps, rain };
    rankOf(track, i, of, slides);
    // All of a rank go by its first, wherever between two slices that is.
    if (slides && r === 0) marchers(track, i, of, front - rank * rows * track.each(i), `${block.back}/${rank}`); // prettier-ignore
  }
  if (young && gale > 0.5) return seen;
  const raised = isRaised(track, front + LEADER, age);
  return officer(track, front + LEADER, 0, [WHITE, uniform[1], uniform[2]], raised, `leads${block.back}`) || seen; // prettier-ignore
}

/** Whether an officer `s` m along has the sword up. */
export const isRaised = ({ layout }: Track, s: number, age?: number) =>
  looksUp(layout.stand, s) || (age !== undefined && age < SALUTE.lasts - 1);

/** One officer with a sword. */
function officer(
  track: Track,
  s: number,
  off: number,
  wears: Uniform,
  raised: boolean,
  who: string,
) {
  const { stage } = track;
  const at = track.place(s, track.layout.across(s, off));
  if (!at || !stage.sees(at.x, at.y, 12)) return false;
  if (stage.wide >= 2.6) return true;
  const { x, y, angle } = at;
  const ahead = Math.sign(Math.round(Math.cos(angle))) * stage.wide;
  const down = Math.sign(Math.round(Math.sin(angle))) * stage.tall;
  soldier(track, at, wears, who);
  // Past their shoulder, where there is one.
  const out = down || isMark(stage) || isSideways(stage, angle) ? 1 : 2;
  alongside(stage, `sword${who}`, x + ahead * out, y + down, raised ? '|' : '/', raised ? WHITE : STEEL, On.land); // prettier-ignore
  return true;
}
/** Up to so many m a character those who march abreast have room for three rows each. */
export const ROOMY = 0.6;
/** Whether one who heads to a side of the screen has their shoulders above and below their cap. */
export const isSideways = ({ wide }: Pick<Stage, 'wide'>, angle: number) =>
  wide <= ROOMY && Math.abs(Math.cos(angle)) > 0.7;
const SIDEWAYS: Art = [
  ['8', 'l'],
  ['@', 'c'],
  ['8', 'd'],
];
/** Somebody by themselves in it, on their way: a cap between two shoulders, and from afar the cap. */
export function soldier(
  { stage }: Track,
  { x, y, angle }: { x: number; y: number; angle: number },
  [cap, coat, swing]: Uniform,
  who: string,
) {
  if (stage.wide > 1.5) alongside(stage, who, x, y, '@', cap, On.land);
  else if (isSideways(stage, angle)) {
    const paints = { paint: coat, crown: cap };
    if (!glides(stage, who, x, y, SIDEWAYS, paints, On.land))
      stage.art('soldier-sideways', SIDEWAYS, x, y, paints, { on: On.land, bare: true });
  } else shouldered(stage, [coat, swing, cap], x, y, stage.beat(TEMPO) & 1, On.land, who);
}

/** Who leads a contingent, its front `front` m along: its flag, and three cadet officers behind it. */
export function officers(
  track: Track,
  contingent: number,
  front: number,
  age?: number,
  { cover, gale }: FestiveWeather = DRY,
  wind?: WindNow,
) {
  const { stage } = track;
  if (gale > 0.5 && isYoung(contingent, track.layout.bands)) return false;
  if (stage.stand) return stage.stand.officers(stage.stand.relief, track, contingent, front, age, { cover, gale }, wind); // prettier-ignore
  const [color, other] = colorsOf(contingent);
  let seen = false;
  const s = front - 4.4;
  for (const off of [-1.6, 0, 1.6]) {
    const raised = isRaised(track, s, age);
    const [cap, coat, swing] = cadetsOf(contingent);
    seen = officer(track, s, off, [off ? cap : WHITE, coat, swing], raised, `${contingent}/${off}`) || seen; // prettier-ignore
  }
  const bearer = track.place(front - 1.2, track.layout.across(front - 1.2, 0));
  if (!bearer || !stage.sees(bearer.x, bearer.y, 8)) return seen;
  const { x, y } = bearer;
  const bears = `bears${contingent}`;
  const [, coat, swing] = cadetsOf(contingent);
  if (stage.wide < 2.6) soldier(track, bearer, [WHITE, coat, swing], bears);
  // The school's colors fly back over whoever carries them, one above the other.
  // Wet through they hang from their pole, until a storm tears at them.
  const hangs = cover * (1 - gale);
  const long = Math.max(1, Math.round((2.8 * (1 - 0.55 * hangs + 0.3 * gale)) / stage.wide));
  const side = gale > 0.5 && wind && wind.dir[0] < 0 ? -1 : 1;
  const beats = hangs > 0.5 ? 1.6 : gale > 0.5 ? 10 : 6;
  for (const [row, ink] of (stage.wide < 0.9 ? [color, other] : [color]).entries())
    for (let n = 0; n < long; n++) {
      const wave = Math.sin(stage.time * beats - n * 1.1 + contingent);
      alongside(stage, `${bears}/${row}/${n}`, x + stage.wide * (n + 1) * side, y - stage.tall * (1 - row), wave > -0.5 ? '#' : '=', mix(ink, WHITE, clamp(0.15 + 0.25 * wave - 0.2 * hangs)), On.land); // prettier-ignore
    }
  return true;
}

type Rank = {
  rank: number;
  /** Which of the slices of this rank it is, from its front, and how many it has. */
  r: number;
  rows: number;
  step: number;
  hands: number;
  /** Whether they spin their rifles. */
  drills: boolean;
  wears: Uniform;
  stamps: boolean;
  rain: number;
};

/** A character of a rank: what it is, its color, and which of the colors of a figure that is (drawings/stamps.ts). */
type Dot = readonly [glyph: string, ink: Ink, role: string];
/** What there is of a rank in the `k`th character of `count` across one of its slices. */
function dotsOf(
  track: Track,
  i: number,
  { rank, r, rows, step, hands, drills, wears, stamps }: Rank,
  steady: boolean,
) {
  // prettier-ignore
  const [cap, coat, swing] = wears;
  const upright = track.upright[i]!;
  const each = Math.max(1, Math.round((Math.abs(track.out[i]!) * 6.2) / 5.4));
  /** Every other rank has the other foot ahead, so the steps ripple through the block. */
  const odd = (rank + step) & 1;
  const head = mix(cap, WHITE, 0.55 * hands),
    body = mix(odd || steady ? coat : mix(coat, swing, 0.6), WHITE, 0.55 * hands + (stamps ? 0.35 : 0)), // prettier-ignore
    leg = dimmed(mix(coat, swing, 0.5), 0.25);
  /** One shoulder has the light on it, the other none. */
  const shoulder = (file: number): Dot =>
    each < 3 || file === 1
      ? ['8', body, 'p']
      : file ? ['8', dimmed(body, 0.22), 'd'] : ['8', mix(body, WHITE, 0.12), 'l']; // prettier-ignore
  const dotOf = (k: number): Dot | undefined => {
    const file = k % each;
    if (upright) {
      // Their shoulders lie along the row, a cap between two of them.
      if (r === 0) return each > 3 && file === 3 ? undefined : (each < 3 ? k % 2 === 0 : file === 1) ? ['@', head, 'c'] : shoulder(file); // prettier-ignore
      const steps = r === 1 && (each < 3 ? ((k + step) & 1) === 0 : file === (odd ? 0 : 2));
      return steps ? [odd ? '/' : '\\', leg, 'a'] : undefined;
    }
    if (each > 2 ? file > 2 : file) return undefined;
    const middle = each < 3 || file === 1;
    const lead = rows > 3 ? 1 : 0;
    if (r === lead && rows === 1) return rank & 1 ? ['8', body, 'p'] : ['@', head, 'c'];
    if (r === lead) return middle ? ['@', head, 'c'] : shoulder(file);
    if (r === lead + 1) return middle ? ['8', body, 'p'] : undefined;
    const steps = middle && ((r < lead && odd) || (r === lead + 2 && (rows < 4 ? odd : !odd)));
    return steps ? ['-', leg, 'a'] : undefined;
  };
  return {
    colors: { paint: body, accent: leg, crown: head },
    at: (k: number): Dot | undefined => {
      const dot = dotOf(k);
      if (!dot || dot[0] === '@') return dot;
      // Rifles turn before them all along a rank, each a little after the one beside it.
      if (drills) return [TURNS[(track.stage.beat(8) + Math.floor(k / each) + rank) & 3]!, STEEL, 'h']; // prettier-ignore
      // The white gloves at their caps, one rank after the other.
      return hands > 0.5 ? [upright ? "'" : '"', WHITE, 'h'] : dot;
    },
  };
}

/** A slice of a block: caps, coats, or the legs that swing between two ranks; or only the road they are on. */
function rankOf(track: Track, i: number, rank: Rank, road: boolean) {
  const { r, rain, step } = rank;
  const [from, count] = track.ranks(i, FILES);
  const dots = dotsOf(track, i, rank, false);
  for (let k = 0; k < count; k++) {
    let dot = dots.at(k);
    // Water jumps up round their feet, on the beat.
    if (
      !dot &&
      rain > 0.2 &&
      track.stage.dice(rank.rank * 61 + k * 7 + r * 3, step & 63) < SPLASHES * rain
    )
      dot = [(k + rank.rank) & 1 ? "'" : ',', SPLASH, 'h'];
    else if (road) dot = undefined;
    // Between them is bare road, whatever hangs over it.
    track.put(i, from + k, dot?.[0] ?? BARE[0], dot?.[1] ?? BARE[1]);
  }
}

/** All of a rank, for the map to draw between its characters: slice `i` is its first, which is `s` m along. */
function marchers(track: Track, i: number, rank: Rank, s: number, who: string) {
  const [, count] = track.ranks(i, FILES);
  const at = track.place(s - ((rank.rows - 1) / 2) * track.each(i), track.layout.across(s, 0));
  if (!at) return;
  const slices = Array.from({ length: rank.rows }, (_, r) => dotsOf(track, i, { ...rank, r }, true)); // prettier-ignore
  const upright = track.upright[i]!;
  // The first of them is at the end that they are on their way to.
  if ((upright ? Math.sin(at.angle) : Math.cos(at.angle)) > 0) slices.reverse();
  const lines = upright
    ? slices.map((slice) => Array.from({ length: count }, (_, k) => slice.at(k)))
    : Array.from({ length: count }, (_, k) => slices.map((slice) => slice.at(k)));
  const drawing: Art = lines.map((line) => [line.map((dot) => dot?.[0] ?? ' ').join(''), line.map((dot) => dot?.[2] ?? ' ').join('')]); // prettier-ignore
  glides(track.stage, who, at.x, at.y, drawing, slices[0]!.colors, On.land);
}
