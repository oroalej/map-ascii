import type { Act } from '../act';
import { person, roomOf } from '../people';
import { sprite } from '../sprite';
import { mix, On, type Ink, type Plan, type Stage } from '../stage';
import { marched } from './walk';

/** They march three abreast, two beats a second, at a stroll of so many m a second. */
const ABREAST = 3,
  TEMPO = 2,
  STROLL = 2.6;
/** Steps of their walk to a beat. */
const STEPS = 2;
/** From how many meters a character on there is no more to an instrument than its shine. */
const FAR = 2.9;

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
const BELLS: ReadonlySet<Plays> = new Set(['horn', 'slide', 'tuba']);

/** What the `n`th of so many plays: the leader is the first of them. */
function playsOf(n: number, count: number): Plays {
  if (!n) return 'baton';
  const [rank, file] = [Math.floor((n - 1) / ABREAST), (n - 1) % ABREAST];
  const last = Math.floor((count - 2) / ABREAST);
  if (rank < last) return RANKS[rank % RANKS.length]![file]!;
  // Two of them, or one, are the drum and whoever is beside it.
  return DRUMS[count - 1 - last * ABREAST < 2 ? 1 : file]!;
}

/** The big drum as it is known, its head to us. */
const DRUM: Plan = {
  glyphs: ['/###\\', '#####', '\\###/'],
  parts: ['hsssh', 'hsssh', 'hsssh'],
  inks: { h: HOOP, s: SKIN },
};
const HIT: Plan = { ...DRUM, glyphs: ['/###\\', '##*##', '\\###/'], inks: { h: 0xff8a70, s: SHINE } }; // prettier-ignore
const SNARE: Plan = { glyphs: ['(=)'], parts: ['hsh'], inks: { h: 0x6f94ff, s: SKIN } };

/** The way a horn runs from the lips and its bell, by eighths of a turn from facing right. */
const HORNS: readonly (readonly [tube: string, bell: string])[] = [
  ['=', '<'],
  ['\\', '@'],
  ['|', 'A'],
  ['/', '@'],
  ['=', '>'],
  ['\\', '@'],
  ['|', 'V'],
  ['/', '@'],
];

/** An instrument in the hands of whoever stands in a column and a row, facing an eighth of a turn. */
function instrument(
  stage: Stage,
  plays: Plays,
  col: number,
  row: number,
  eighth: number,
  n: number,
) {
  // prettier-ignore
  const beat = stage.beat(TEMPO);
  const [dx, dy] = [Math.round(Math.cos((eighth * Math.PI) / 4)), Math.round(Math.sin((eighth * Math.PI) / 4))]; // prettier-ignore
  // Up the screen a character is nearly twice as far as across it.
  const at = (far: number): readonly [number, number] =>
    dy ? [col + dx * (far + 1), row + dy * far] : [col + dx * (far + 1), row];
  const put = (far: number, glyph: string, ink: Ink) => stage.set(...at(far), glyph, ink, On.lit);
  const glints = (beat + n) % 3 === 0;
  const brass = glints ? mix(BRASS, SHINE, 0.75) : BRASS;
  switch (plays) {
    case 'baton': {
      // Up on one beat and down on the next, as tall as he is.
      const up = beat & 1;
      const side = col + (dx < 0 ? -3 : 3);
      if (up) for (let i = 1; i < 4; i++) stage.set(side, row - i, i > 2 ? 'O' : '|', i > 2 ? BRASS : SKIN, On.lit); // prettier-ignore
      else for (let i = 0; i < 3; i++) stage.set(side + (dx < 0 ? -i : i), row - i, i > 1 ? 'O' : dx < 0 ? '\\' : '/', i > 1 ? BRASS : SKIN, On.lit); // prettier-ignore
      return;
    }
    case 'horn':
    case 'slide': {
      const [tube, bell] = HORNS[eighth]!;
      put(1, tube, brass);
      if (!dy) {
        put(0, tube, BRASS);
        put(2, tube, brass);
      }
      const mouth = dy ? 2 : 3;
      put(mouth, bell, glints ? SHINE : brass);
      if (plays === 'horn') return;
      // Its slide goes out past the bell and back.
      put(mouth + 1, tube, dy ? brass : BRASS);
      if ((beat + n) & 1 && !dy) put(mouth + 2, tube, BRASS);
      return;
    }
    case 'tuba': {
      // Its bell stands up over the left shoulder.
      const [x, y] = dx ? [col - dx, row - 2] : [col + (dy < 0 ? -4 : 4), row - 1];
      ['(', 'O', ')'].forEach((glyph, i) => stage.set(x + i - 1, y, glyph, i === 1 && glints ? SHINE : brass, On.lit)); // prettier-ignore
      stage.set(x, y + 1, '#', mix(BRASS, 0, 0.25));
      return;
    }
    case 'drum': {
      const [x, y] = dy ? [col + dx * 5, row + dy * (dx ? 2 : 3)] : [col + dx * 5, row];
      const struck = (stage.time * TEMPO) % 1 < 0.3;
      sprite(stage, struck ? HIT : DRUM, x - 2, y - 1, On.lit);
      const { wide, tall } = stage;
      if (struck) stage.glow(x * wide, y * tall, wide * 9, 0xffd890, 0.45);
      return;
    }
    case 'snare': {
      const [x, y] = at(dy ? 2 : 3);
      sprite(stage, SNARE, x - 1, y, On.lit);
      // His sticks, one after the other, much faster than the beat.
      stage.set(x + (stage.beat(9) & 1 ? 1 : -1), y - 1, "'", SKIN, On.lit);
      return;
    }
    case 'cymbals': {
      const [x, y] = at(dy ? 2 : 3);
      const clash = beat % 4 === 3;
      stage.set(x - (clash ? 0 : 1), y, '(', brass, On.lit);
      stage.set(x + 1, y, ')', brass, On.lit);
      if (clash) stage.set(x + 1, y - 1, '*', SHINE, On.lit);
    }
  }
}

/** Notes, as they are written. */
const NOTES: readonly Plan[] = [
  { glyphs: [' |==|', '@| @|'], parts: [' nnnn', 'nn nn'], inks: {} },
  { glyphs: [' |\\', '@| '], parts: [' nn', 'nn '], inks: {} },
];
/** So many are in the air at once, each for so many s, and rise so many rows a second. */
const AIR = 3,
  LASTS = 3.4,
  RISES = 1.9;

export const band: Act<'band'> = (
  stage,
  { path, count, speed = STROLL, start = 0, stops },
  time,
  seed,
) => {
  // prettier-ignore
  const route = stage.route(path);
  if (!route.length) return;
  const far = stage.wide >= FAR;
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
  const { wide: w, tall: t } = stage;
  for (let n = 0; n < count; n++) {
    const at = placeOf(n, time);
    if (!at || !stage.sees(at.x, at.y, w * 8)) continue;
    // Once they stand still the leader turns to them.
    const angle = halted && !n ? at.angle + Math.PI : at.angle;
    const own = seed * 512 + n;
    person(stage, 'musician', own, at.x, at.y, angle, halted ? { stands: 0 } : { walks: stage.beat(TEMPO * STEPS) & 3 }); // prettier-ignore
    const [col, row] = [Math.floor(at.x / w), Math.floor(at.y / t)];
    const eighth = (Math.round((angle * 4) / Math.PI) + 16) & 7;
    const plays = playsOf(n, count);
    if (!far) instrument(stage, plays, col, row, eighth, n);
    else if (BELLS.has(plays) || plays === 'drum')
      stage.set(col + Math.round(Math.cos(angle) * 2), row + Math.round(Math.sin(angle)), plays === 'drum' ? 'O' : '<', plays === 'drum' ? SKIN : BRASS, On.lit); // prettier-ignore
  }

  const brass = Array.from({ length: count }, (_, n) => n).filter((n) => BELLS.has(playsOf(n, count))); // prettier-ignore
  for (let i = 0; i < AIR && brass.length; i++) {
    const clock = time + (i * LASTS) / AIR;
    const [turn, age] = [Math.floor(clock / LASTS), clock % LASTS];
    // Not before they have begun, and in one picture all at different heights anyway.
    if (age > time && !stage.still) continue;
    const own = seed * 512 + turn * AIR + i;
    const from = placeOf(brass[Math.floor(stage.dice(own, 34) * brass.length)]!, time - age);
    if (!from) continue;
    const share = age / LASTS;
    const sway = Math.sin(age * 2.2 + stage.dice(own, 35) * 6) * 1.6 + age * 1.3;
    const ink = mix(mix(0xffe9a8, 0xffb0d0, stage.dice(own, 36) > 0.6 ? 0.8 : 0), 0x3a3020, share ** 2); // prettier-ignore
    sprite(
      stage,
      { ...NOTES[stage.dice(own, 37) < 0.5 ? 0 : 1]!, inks: { n: ink } },
      Math.round(from.x / w + Math.cos(from.angle) * 4 + sway),
      Math.round(from.y / t - 3 - age * RISES),
    );
  }
};
