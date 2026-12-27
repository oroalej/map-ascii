/**
 * The street round a parade: kept free for it between two ropes, with small flags along them,
 * confetti in the air over it, and the stand where it is saluted.
 */
import { STAND } from '../../life/reviewing-stand';
import type { WindNow } from '../../life/wind';
import { hasShoulders } from '../../scenes/crafts';
import { clamp, dimmed, ease, mix, On, type Ink } from '../../scenes/stage';
import { DRY, type FestiveWeather } from '../weather';
import { looksUp } from './ranks';
import type { Track } from './track';

const WHITE: Ink = 0xffffff,
  ROPE: Ink = 0x7a6c48,
  HAIR: Ink = 0xc98a54;
/** The small flags the spectators have with them, and the paper that is thrown. */
export const FLAGS: readonly Ink[] = [0xff4a3e, 0xffffff, 0x5a8cff, 0xffd23f];
const PAPER: readonly Ink[] = [0xff5f8a, 0xffe05a, 0x6fd0ff, 0x8cf08a, 0xffffff];
/** How many of those at the rope have a flag. */
const WAVERS = 0.3;
/** Of how many characters of the wet road a drop jumps up at once, in a downpour. */
const HITS = 0.05,
  WET: Ink = 0x5c87a6;

/** How fast a cheer runs along the street, m/s, how far, m, and how long it lasts anywhere, s. */
export const CHEER = { speed: 16, reach: 55, lasts: 1.6 } as const;
export type Cheer = { s: number; from: number };
/** How high the flags are thrown up `s` m along, 0-1. */
function cheered(cheers: readonly Cheer[], s: number, time: number) {
  let most = 0;
  for (const { s: at, from } of cheers) {
    const far = Math.abs(s - at);
    if (far > CHEER.reach) continue;
    const age = time - from - far / CHEER.speed;
    most = Math.max(most, ease(0, 0.15, age) * (1 - ease(CHEER.lasts * 0.6, CHEER.lasts, age)) * (1 - 0.5 * (far / CHEER.reach))); // prettier-ignore
  }
  return most;
}
export const isOver = ({ from }: Cheer, time: number) =>
  time - from > CHEER.reach / CHEER.speed + CHEER.lasts;

/** From where on what hangs over the road for the season (fiesta/banderitas.ts) stays in sight, m a character. */
const HANGS = 1.6;
/**
 * Clears the road from rope to rope: whoever marches there stands out against it. Returns whether any
 * of those at the ropes are on the screen.
 */
export function lane(
  track: Track,
  cheers: readonly Cheer[],
  { rain, cover, gale }: FestiveWeather = DRY,
) {
  const { stage } = track;
  const { time } = stage;
  // Drops jump on the bare road.
  const hits = rain > 0.2 && stage.wide < 1.6 ? HITS * rain : 0;
  const hit = stage.beat(16);
  const wavers = WAVERS * (1 - 0.6 * cover);
  let watched = false;
  for (let i = 0; i < track.length; i++) {
    if (!track.sees(i, 16)) continue;
    const { width_m, verge_m } = track.segment(i);
    const half = width_m / 2;
    const [from, count] = track.span(i, half, -half);
    for (let k = from; k < from + count; k++)
      if (stage.wide > HANGS || !stage.isAloft(...track.cell(i, k))) {
        const own = hits > 0 ? stage.dice(i * 97 + k, (hit + ((i * 5 + k * 3) & 7)) >> 3) : 1;
        if (own < hits) track.put(i, k, own < hits / 2 ? "'" : '.', WET);
        else track.put(i, k, ' ', 0);
      }
    if (stage.wide > 3) continue;
    const s = track.s[i]!;
    const up = cheers.length ? cheered(cheers, s, time) : 0;
    const flip = track.out[i]! < 0;
    for (const side of ['left', 'right'] as const) {
      // Where houses stand right at the road, nobody has room to watch.
      if ((verge_m?.[side] ?? 0) < 1) continue;
      watched = true;
      const beside = (side === 'left') === flip ? from - 1 : from + count;
      const own = Math.round(s / Math.max(1, track.each(i))) * 2 + (flip ? 1 : 0);
      const waver = stage.dice(own, side === 'left' ? 11 : 12) < wavers;
      if (!waver && up < 0.3) {
        track.put(i, beside, track.upright[i] ? '|' : '-', ROPE);
        continue;
      }
      const ink = FLAGS[Math.floor(stage.dice(own, 13) * FLAGS.length)]!;
      const flaps = stage.beat(up || gale > 0.5 ? 6 : 2.4, stage.dice(own, 14)) & 1;
      // Wet ones hang from their sticks, but for a storm.
      const hangs = up <= 0.3 && cover * (1 - gale) > 0.5;
      const [glyph, color] = [hangs ? '|' : up > 0.3 ? (flaps ? '*' : '#') : flaps ? '/' : '\\', mix(ink, WHITE, 0.6 * up)]; // prettier-ignore
      if (stage.stand) {
        // Held up over the rope, and over their heads as they cheer.
        track.put(i, beside, track.upright[i] ? '|' : '-', ROPE);
        stage.stand.relief.stand(...track.cell(i, beside)).dot(up > 0.3 ? 2.4 : 1.8, glyph, color, On.land); // prettier-ignore
        continue;
      }
      track.put(i, beside, glyph, color);
      // With all their might they reach out over the rope.
      if (up > 0.45 && stage.dice(own, 15) < 0.7) track.put(i, beside + (beside < from ? 1 : -1), flaps ? "'" : '^', ink); // prettier-ignore
    }
  }
  return watched;
}

/** Where paper flies: about so many m round a place along the way, and how thick. */
export type Burst = { s: number; reach: number; thick: number };
/** What is thrown over the street as bands come by; it sinks slowly and drifts with the wind. */
export function confetti(track: Track, bursts: readonly Burst[], wind: WindNow) {
  const { stage } = track;
  const { wide, tall, time } = stage;
  if (wide > 3 || !bursts.length) return;
  const [dx, dy] = [Math.round((wind.dir[0] * 1.1 * time) / wide), Math.round((wind.dir[1] * 1.1 * time) / tall)]; // prettier-ignore
  stage.aloft = true;
  for (let i = 0; i < track.length; i++) {
    if (!track.sees(i, 16)) continue;
    const s = track.s[i]!;
    let thick = 0;
    for (const burst of bursts) {
      const off = Math.abs(s - burst.s) / burst.reach;
      if (off < 1) thick = Math.max(thick, burst.thick * (1 - off * off));
    }
    if (thick < 0.004) continue;
    const half = track.segment(i).width_m / 2 + 3;
    const [from, count] = track.span(i, half, -half);
    for (let k = from; k < from + count; k++) {
      const [col, row] = track.cell(i, k);
      const which = stage.grain(col - dx, row - dy, 77);
      if (which >= thick) continue;
      const own = which / thick;
      // Each piece turns over as it falls: now its face, now its edge.
      const face = stage.beat(3, own) % 3;
      stage.set(col, row, face === 0 ? '.' : face === 1 ? "'" : own < 0.4 ? '*' : ',', PAPER[Math.floor(own * PAPER.length)]!, On.lit); // prettier-ignore
    }
  }
  stage.aloft = false;
}

/** How long the colors at the head of a parade take up, with the large flag, m. */
const COLORS = 40;
export const CANOPY: readonly Ink[] = [0xf6f8ff, 0xe04038, 0xf6f8ff, 0x3f6be8];
/** Suits, uniforms and dresses of those who are asked to sit there. */
export const GUESTS: readonly Ink[] = [0xffffff, 0xf0d8a8, 0x9fc0ff, 0xd6e89a, 0xffb0c8];
/** The stand: striped cloth over rows of chairs. Whoever sits in front stands up as the colors and officers pass. */
export function stand(track: Track, head: number, { cover, gale }: FestiveWeather = DRY) {
  const { stage, layout } = track;
  const place = layout.stand;
  if (!place) return false;
  const up = stage.stand;
  let seen = false;
  const ripples = gale > 0.5 ? 3.6 : 1.1;
  const salutes =
    (head > place.from - 15 && head < place.to + COLORS) ||
    layout.contingents.some(({ back }) => looksUp(place, head - back));
  const [first, last] = [track.sliceAt(place.to), track.sliceAt(place.from)];
  for (let i = first; i > last; i--) {
    if (!track.sees(i, 20)) continue;
    seen = true;
    const inner = track.segment(i).width_m / 2 + 1.2;
    const [near, far] = [inner, inner + STAND.depth - 1];
    const [from, count] = place.side === 'left' ? track.span(i, far, near) : track.span(i, -near, -far); // prettier-ignore
    /** Whether its street side is the first character of the slice. */
    const facesFirst = (place.side === 'left') === track.out[i]! > 0;
    const n = first - i;
    const end = i === first || i === last + 1;
    for (let k = 0; k < count; k++) {
      const row = facesFirst ? k : count - 1 - k;
      const put = (glyph: string, ink: Ink) => track.put(i, from + k, glyph, ink);
      if (up) {
        up.tribune(up.relief, track.cell(i, from + k), { row, n, end, count, salutes, upright: track.upright[i]! }); // prettier-ignore
        continue;
      }
      // In the rain its roof is let down over those in front as well, who look out from under it.
      const roofed = row === 1 && count > 2 && stage.dice(n >> 2, 23) < cover;
      if (roofed && !(salutes && n % 3 === 0)) {
        put('#', mix(CANOPY[(n >> (stage.wide > 1.5 ? 0 : 1)) % CANOPY.length]!, WHITE, 0.12));
      } else if (row === 0 && cover > 0.5 && count > 1 && n % 2 === 0) {
        // Water runs off it.
        put(stage.beat(3, stage.dice(n, 24)) & 1 ? "'" : ',', 0x9cc8e4);
      } else if (row === 0 && count > 1) {
        // Bunting along its front, and a rail.
        put(n % 2 ? 'v' : track.upright[i] ? '|' : '-', n % 2 ? FLAGS[(n >> 1) % FLAGS.length]! : ROPE); // prettier-ignore
      } else if (row === 1 && count > 2) {
        // From close by each has shoulders. Along a road that goes up the screen they share them.
        const close = hasShoulders(stage);
        const each = close && !track.upright[i] ? 4 : 2;
        const [who, part] = [Math.floor(n / each), n % each];
        const guest = GUESTS[Math.floor(stage.dice(who, 21) * GUESTS.length)]!;
        const up = salutes && stage.dice(who, 22) < 0.8;
        if (part === 3) put(' ', guest);
        else if (part === 1 && each === 4) put('@', HAIR);
        else if (part === 0 && each === 2) put('@', close ? HAIR : guest);
        else if (up && part) put(each === 4 ? '/' : '"', guest);
        else put(close ? '8' : 'h', dimmed(guest, close ? (part ? 0.22 : 0) : 0.35));
      } else {
        const stripe = CANOPY[(n >> (stage.wide > 1.5 ? 0 : 1)) % CANOPY.length]!;
        const billow = Math.sin(stage.time * ripples + n * 0.5 + k);
        const rim = end || row === count - 1;
        put(rim || billow > -0.6 ? '#' : '=', mix(stripe, billow > 0 ? WHITE : 0, 0.18 * clamp(Math.abs(billow)) + (rim ? 0.1 : 0))); // prettier-ignore
      }
    }
  }
  return seen;
}
