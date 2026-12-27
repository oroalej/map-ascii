/** The colors at the head of a parade: flags on poles, and a large one carried flat by its edges. */
import type { FormationPart } from '../../life/formation-layout';
import { ProcessionGlyph } from '../../life/procession-glyphs';
import { clamp, ease, mix, On, type Ink } from '../../scenes/stage';
import type { WindNow } from '../../life/wind';
import { DRY, type FestiveWeather } from '../weather';
import { soldier, TEMPO } from './ranks';
import type { Track } from './track';

const BLUE: Ink = 0x3a6cf0,
  RED: Ink = 0xe8382f,
  WHITE: Ink = 0xffffff,
  GOLD: Ink = 0xffd23f;
/** The national colors go first, then those of who marches. */
export const FLAGS: readonly (readonly Ink[])[] = [
  [WHITE, BLUE, RED],
  [GOLD, WHITE, GOLD],
  [BLUE, WHITE, BLUE],
  [0x36b060, GOLD, 0x36b060],
  [RED, WHITE, RED],
  [WHITE, GOLD, BLUE],
];
/** How long a flag on a pole is, m, and how far ahead of who carries it a dipped one points. */
const LONG = 4.4,
  DIPS = 4;

/** A salute of the colors: they dip, stay down and rise again, s. */
export const DIP = { down: 0.7, stays: 1.6, up: 1, lasts: 3.6 } as const;
/** How far they are down, 0-1. */
export const dipped = (age: number | undefined) =>
  age === undefined ? 0 : ease(0, DIP.down, age) * (1 - ease(0, DIP.up, age - DIP.down - DIP.stays)); // prettier-ignore

/** Whoever carries the flags, `head` m along; `age`: how long ago they were told to dip them, s. */
export function guard(
  track: Track,
  head: number,
  wind: WindNow,
  age?: number,
  { cover, gale }: FestiveWeather = DRY,
) {
  const { stage, layout } = track;
  const down = dipped(age);
  // Heavy with rain they hang down; a storm tears them out to their full length, wherever it blows.
  const hangs = cover * (1 - gale);
  const pulls = 0.45 + 1.4 * gale;
  let seen = false;
  const heart = down ? track.place(head - 6, 0) : undefined;
  if (heart) stage.glow(heart.x, heart.y, 24, 0xffe2a0, 0.55 * down);
  layout.actors.forEach(({ glyph, back, off }, n) => {
    if (glyph !== ProcessionGlyph.flag) return;
    const s = head - back;
    const at = track.place(s, layout.across(s, off));
    if (!at || !stage.sees(at.x, at.y, LONG + 3)) return;
    seen = true;
    const { x, y, angle } = at;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const { stand } = stage;
    // It streams back over their shoulder, as far to the side as the wind takes it.
    const [wx, wy] = wind.dir;
    const flies = Math.atan2(-sin + pulls * wind.strength * wy, -cos + pulls * wind.strength * wx);
    if (stand) {
      stand.colors(stand.relief, at, { way: flies, inks: FLAGS[n % FLAGS.length]!, own: n, down, hangs, gale }); // prettier-ignore
      return;
    }
    // Dipped, the pole points ahead and the cloth hangs from it, before whoever carries it.
    const top = Math.max(stage.wide * Math.abs(cos), stage.tall * Math.abs(sin)) - DIPS * down;
    if (down > 0.3) stage.line([x, y], [x + cos * DIPS * down, y + sin * DIPS * down], GOLD, { on: On.land }); // prettier-ignore
    pennon(track, x - cos * top, y - sin * top, flies, LONG * (1 - 0.2 * down - 0.5 * hangs + 0.25 * gale), FLAGS[n % FLAGS.length]!, n, down, hangs > 0.5 ? 1.5 : gale > 0.5 ? 10 : 5.5); // prettier-ignore
    soldier(track, x, y, [WHITE, 0xdfe6f2, 0x5a6880], `colors${n}`);
  });
  return seen;
}

/** A flag on a pole as it streams on the wind: stripes along it, two characters broad up close. */
function pennon(
  { stage }: Track,
  x: number,
  y: number,
  way: number,
  long: number,
  inks: readonly Ink[],
  own: number,
  shine: number,
  beats: number,
) {
  const [cos, sin] = [Math.cos(way), Math.sin(way)];
  const step = Math.min(stage.wide / Math.max(0.3, Math.abs(cos)), stage.tall / Math.max(0.3, Math.abs(sin))); // prettier-ignore
  const across = Math.abs(cos) * stage.tall + Math.abs(sin) * stage.wide;
  const broad = Math.max(1, Math.round(1.2 / across));
  stage.aloft = true;
  for (let out = 0; out <= long; out += step) {
    const wave = Math.sin(stage.time * beats - out * 1.5 + own);
    const aside = wave * 0.35 * Math.min(1, out / 3);
    for (let row = 0; row < broad; row++) {
      const v = (row - (broad - 1) / 2) * across + aside;
      const ink = broad > 1 ? inks[Math.floor((row / broad) * inks.length)]! : inks[Math.min(inks.length - 1, Math.floor((out / LONG) * inks.length))]!; // prettier-ignore
      const glyph = wave > 0 ? '#' : wave > -0.7 ? '=' : '~';
      stage.mark(x + cos * out - sin * v, y + sin * out + cos * v, glyph, mix(ink, wave > 0 ? WHITE : 0, 0.25 * Math.abs(wave) + 0.25 * shine), On.lit); // prettier-ignore
    }
  }
  stage.aloft = false;
}

/** The large flag, `front` m along, whom many hold by its edges: the wind runs under it in waves. */
export function banner(
  track: Track,
  { length }: FormationPart,
  front: number,
  age?: number,
  { cover, gale }: FestiveWeather = DRY,
) {
  const { stage } = track;
  const [first, last] = [track.sliceAt(front), track.sliceAt(front - length)];
  const lift = age === undefined ? 0 : Math.sin(Math.PI * clamp(age / DIP.lasts));
  // Light runs along it, from who goes first to who goes last, and back as it rises.
  const shines = age === undefined ? -9 : (length + 6) * (1 - Math.abs(1 - (2 * age) / DIP.lasts)) - 3; // prettier-ignore
  const runs = gale > 0.5 ? 6.5 : cover > 0.5 ? 1.8 : 3.4;
  let seen = false;
  const { stand } = stage;
  /** Those who hold it stand, and it is as high as their hands. */
  const put = (i: number, k: number, glyph: string, ink: Ink, wave: number) => {
    if (!stand) return track.put(i, k, glyph, ink);
    const { relief } = stand;
    relief.stand(...track.cell(i, k));
    if (glyph !== '@') return relief.sheet(1.2 + 0.2 * wave, glyph, ink, On.land);
    track.put(i, k, ' ', 0);
    stand.figure(relief, { coat: 0xdfe6f2, legs: 0x5a6880, hair: ink, step: (i + stage.beat(TEMPO)) & 1 ? 1 : 2, on: On.land }); // prettier-ignore
  };
  for (let i = first; i > last; i--) {
    if (!track.sees(i, 12)) continue;
    seen = true;
    const u = front - track.s[i]!;
    const [from, count] = track.ranks(i, 2);
    const flip = track.out[i]! < 0;
    for (let k = 0; k < count; k++) {
      const v = count > 1 ? (2 * (flip ? count - 1 - k : k)) / (count - 1) - 1 : 0;
      // Whoever holds it sees where to go over its edge.
      if (count > 3 && Math.abs(v) === 1 && (first - i) % 2 === 0) {
        put(i, from + k, '@', WHITE, 0);
        continue;
      }
      const wave = Math.sin(u * 0.85 - stage.time * runs + v * 0.8) * (1 + lift + 0.4 * gale); // prettier-ignore
      const hoist = Math.abs(v) < 1 - u / (length * 0.52);
      const sun = hoist && Math.abs(v) < 0.34 && Math.abs(u - length * 0.17) < Math.max(0.7, track.each(i) * 0.55); // prettier-ignore
      const ink = sun ? GOLD : hoist ? WHITE : v > 0 || (v === 0 && (first - i) & 1) ? BLUE : RED;
      const glyph = sun ? '*' : wave > -0.2 ? '#' : wave > -0.85 ? '=' : '~';
      const lit = Math.abs(u - shines) < 1.6;
      // Rain gathers in the middle of it, where it hangs lowest.
      const pool = cover * (1 - gale) > ((u / length - 0.5) / 0.3) ** 2 + (v / 0.6) ** 2;
      if (pool && !lit) {
        put(i, from + k, wave > 0.2 ? '~' : '=', mix(ink, 0x9cc8e4, 0.45), wave);
        continue;
      }
      put(i, from + k, lit ? '*' : glyph, mix(ink, lit || wave > 0 ? WHITE : 0, lit ? 0.75 : clamp(0.3 * Math.abs(wave), 0, 0.6)), wave); // prettier-ignore
    }
  }
  return seen;
}
