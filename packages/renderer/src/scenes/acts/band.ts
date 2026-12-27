import type { Act } from '../act';
import { alongside, isGone, isMark, person, rod, roomOf } from '../people';
import { handsOf } from '../ranks';
import { mix, On, type Ink, type Stage } from '../stage';
import { marched } from './walk';

/** They march three abreast, two beats a second, at a stroll of so many m a second. */
const ABREAST = 3,
  TEMPO = 2,
  STROLL = 2.6;
/** Steps of their walk to a beat. */
const STEPS = 2;
const BRASS: Ink = 0xffc23c;
const SHINE: Ink = 0xffffff;
const SKIN: Ink = 0xfff4e0;
const HOOP: Ink = 0xf0503c;

type Plays = 'baton' | 'horn' | 'slide' | 'tuba' | 'snare' | 'drum' | 'cymbals';
/** The melody goes ahead, the bass behind it, and the drums last with the big one in the middle. */
const RANKS: readonly (readonly Plays[])[] = [
  ['slide', 'horn', 'slide'],
  ['horn', 'tuba', 'horn'],
];
const DRUMS: readonly Plays[] = ['snare', 'drum', 'cymbals'];

/** What the `n`th of so many plays: the leader is the first of them. */
function playsOf(n: number, count: number): Plays {
  if (!n) return 'baton';
  const [rank, file] = [Math.floor((n - 1) / ABREAST), (n - 1) % ABREAST];
  const last = Math.floor((count - 2) / ABREAST);
  if (rank < last) return RANKS[rank % RANKS.length]![file]!;
  // Two of them, or one, are the drum and whoever is beside it.
  return DRUMS[count - 1 - last * ABREAST < 2 ? 1 : file]!;
}

/** The bell of a horn, by eighths of a turn from facing right. */
const MOUTHS = '<@^@>@v@';
/** How broad a big drum is and how long a slide, m, and how far a stroke lights the ground. */
const DRUM = 0.8,
  SLIDE = 0.9,
  FLASH = 4;

/** An instrument in the hands of whoever stands at a place, facing `angle`. */
export function instrument(
  stage: Stage,
  plays: Plays,
  x: number,
  y: number,
  angle: number,
  n: number,
  /** Who walks with it, if they do. */
  who?: string,
) {
  const beat = stage.beat(TEMPO);
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const glints = (beat + n) % 3 === 0;
  const brass = glints ? mix(BRASS, SHINE, 0.75) : BRASS;
  const hands = handsOf(stage, x, y, angle);
  const put = (glyph: string, ink: Ink, [px, py] = hands) => alongside(stage, who, px, py, glyph, ink, On.lit); // prettier-ignore
  switch (plays) {
    case 'baton':
      // To one side on one beat and to the other on the next.
      return put(beat & 1 ? '/' : '\\', glints ? SHINE : SKIN);
    case 'horn':
    case 'slide': {
      const eighth = (Math.round((angle * 4) / Math.PI) + 16) & 7;
      // Its slide goes out past the bell and back.
      const out = plays === 'slide' && (beat + n) & 1 ? SLIDE : SLIDE / 2;
      if (plays === 'slide') rod(stage, who, hands, [hands[0] + cos * out, hands[1] + sin * out], BRASS, { on: On.lit }); // prettier-ignore
      return put(MOUTHS[(eighth + 4) & 7]!, glints ? SHINE : brass);
    }
    case 'tuba':
      // Its bell opens to the sky over the left shoulder, where there is room to tell that.
      return put('O', glints ? SHINE : brass, isMark(stage) ? hands : handsOf(stage, x, y, angle - Math.PI / 2)); // prettier-ignore
    case 'drum': {
      const struck = (stage.time * TEMPO) % 1 < 0.3;
      const half = DRUM / 2;
      const [from, to] = [-1, 1].map((side) => [hands[0] - sin * side * half, hands[1] + cos * side * half] as const); // prettier-ignore
      rod(stage, who, from!, to!, struck ? 0xff8a70 : HOOP, {
        glyph: struck ? '@' : '#',
        on: On.lit,
      });
      if (struck) stage.glow(...hands, FLASH, 0xffd890, 0.35);
      return;
    }
    case 'snare':
      // The sticks go much faster than the beat.
      return put(stage.beat(9) & 1 ? 'o' : 'O', SKIN);
    case 'cymbals':
      return beat % 4 === 3 ? put('*', SHINE) : put('=', brass);
  }
}

export const band: Act<'band'> = (
  stage,
  { path, count, speed = STROLL, start = 0, stops },
  time,
  seed,
) => {
  const route = stage.route(path);
  if (!route.length || isGone(stage)) return;
  const [wide, tall] = roomOf(stage);
  const [first, last] = [route.after(0), route.after(route.length)];
  const chord = Math.hypot(last.x - first.x, last.y - first.y);
  /** Whether they go round and round. */
  const round = chord < 1;
  const along = round ? 0.7 : Math.abs(last.x - first.x) / chord,
    up = round ? 0.7 : Math.abs(last.y - first.y) / chord;
  // Horns reach ahead of them, and the drum further.
  const behind = along * wide * 1.6 + up * tall * 1.35;
  const ranks = Math.ceil((count - 1) / ABREAST);
  const long = (ranks + 0.7) * behind;

  /** Where the `n`th of them is at a second, and the way ahead there, if they are on the path. */
  const placeOf = (n: number, when: number) => {
    const lead = start + when * speed;
    const rank = n && Math.floor((n - 1) / ABREAST) + 1;
    // The leader has room before them, and the drums have some of their own.
    const back = n && rank * behind + (rank === ranks ? 0.7 : 0.3) * behind;
    const all = route.length + (round ? 0 : long);
    const gone = stops ? Math.min(lead, route.length) - back : (((lead - back) % all) + all) % all;
    if (gone < 0 || gone > route.length) return undefined;
    const at = marched(stage, route, gone, behind);
    if (!n) return at;
    const files = Math.min(ABREAST, count - 1 - (rank - 1) * ABREAST);
    const file = ((n - 1) % ABREAST) - (files - 1) / 2;
    const [cos, sin] = [Math.cos(at.angle), Math.sin(at.angle)];
    const aside = file * (Math.abs(sin) * wide * 1.35 + Math.abs(cos) * tall * 1.05);
    return { x: at.x - sin * aside, y: at.y + cos * aside, angle: at.angle };
  };

  const halted = !!stops && start + time * speed >= route.length;
  for (let n = 0; n < count; n++) {
    const at = placeOf(n, time);
    if (!at || !stage.sees(at.x, at.y, wide * 2)) continue;
    // Once they stand still the leader turns to them.
    const angle = halted && !n ? at.angle + Math.PI : at.angle;
    const own = seed * 512 + n;
    person(stage, 'musician', own, at.x, at.y, angle, halted ? { stands: 0 } : { walks: stage.beat(TEMPO * STEPS) & 3 }); // prettier-ignore
    instrument(stage, playsOf(n, count), at.x, at.y, angle, n, halted ? undefined : `plays${own}`);
  }
};
