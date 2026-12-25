/** The marching bands: majorettes, a drum major, brass that shines, and the drums behind it. */
import type { FormationBand } from '../../life/formation-layout';
import { PROCESSION } from '../../life/procession';
import { dimmed, ease, mix, On, type Ink } from '../../scenes/stage';
import { BARE, TEMPO, TURNS } from './ranks';
import { DRY, type FestiveWeather } from '../weather';
import { CLEAR, colorsOf, isYoung } from './schools';
import type { Track } from './track';

const GOLD: Ink = 0xffc22e,
  SHINE: Ink = 0xffffff,
  SKIN: Ink = 0xf6f1e4,
  HOOP: Ink = 0xff5a44;
const HAIR: Ink = 0xc98a54;

/** A fanfare: how often its notes run through the ranks, s and m/s, and how long it lasts, s. */
export const FANFARE = { every: 1, runs: 26, lasts: 4.6 } as const;
/** When the majorettes throw their batons in it, s, and how long those are in the air. */
export const THROWS = [0.25, 2.3] as const,
  FLIGHT = 1.7;

export type Plays = 'slide' | 'horn' | 'snare' | 'drum';
/** The melody goes ahead and the drums go last. */
export const playsOf = (rank: number, ranks: number): Plays =>
  rank === ranks - 1 ? 'drum' : rank === ranks - 2 ? 'snare' : rank & 1 ? 'horn' : 'slide';

/** How bright the notes that run through a band are `d` m behind its front, 0-1. */
export function noteAt(d: number, age: number | undefined) {
  if (age === undefined || age > FANFARE.lasts) return 0;
  const wave = Math.floor(age / FANFARE.every);
  let most = 0;
  for (const k of [wave, wave - 1]) {
    if (k < 0) continue;
    const off = Math.abs((age - k * FANFARE.every) * FANFARE.runs - d);
    most = Math.max(most, 1 - ease(0.8, 3, off));
  }
  return most;
}

/** One band whose majorettes are `front` m along; `age`: how long ago it struck up its fanfare, s. */
export function band(
  track: Track,
  part: FormationBand,
  front: number,
  age?: number,
  weather: FestiveWeather = DRY,
) {
  const { stage } = track;
  const { bandLead, bandRank } = PROCESSION.street;
  const { cover, gale } = weather;
  const { stand } = stage;
  if (stand) {
    if (age !== undefined && age < FANFARE.lasts) sounds(track, front, part.length, age);
    return stand.band(stand.relief, track, part, front, age, weather);
  }
  const young = gale > 0 && isYoung(part.index, track.layout.bands);
  const [color, cap] = colorsOf(part.index);
  // Clear capes, through which their school's color shows.
  const coat = mix(color, CLEAR, 0.42 * cover);
  const [first, last] = [track.sliceAt(front - bandLead), track.sliceAt(front - part.length)];
  const step = stage.beat(TEMPO);
  const deep = Math.round((part.length - bandLead) / bandRank);
  let seen = false;
  for (let i = first; i > last; i--) {
    if (!track.sees(i, 12)) continue;
    seen = true;
    const rows = Math.max(1, Math.round(bandRank / track.each(i)));
    const [rank, r] = [Math.floor((first - i) / rows), (first - i) % rows];
    if (young && stage.dice(part.back * 3 + rank, 95) < gale) continue;
    const plays = playsOf(Math.min(deep - 1, rank), deep);
    const note = noteAt(front - track.s[i]!, age);
    const [from, count] = track.ranks(i, 2);
    const each = Math.max(1, Math.round(Math.abs(track.out[i]!) * 1.15));
    const upright = track.upright[i]!;
    /** Where their instruments are, and their caps behind those. */
    const lead = rows > 4 ? 1 : 0;
    for (let k = 0; k < count; k++) {
      const middle = each < 3 ? k % each === 0 : k % each === 1;
      const file = Math.floor(k / each);
      let dot: readonly [string, Ink] | undefined;
      if (r === lead) dot = middle ? instrumentOf(plays, file, k / count, step, stage.beat(9), note, cover) : undefined; // prettier-ignore
      else if (r === lead + 1) dot = middle ? ['@', cap] : ['#', coat];
      else if (r === lead + 2)
        dot = upright
          ? [(k + step) & 1 ? '/' : '\\', dimmed(coat, 0.2)]
          : middle ? ['#', coat] : undefined; // prettier-ignore
      else if (r < lead && plays === 'slide' && middle && !upright && (step + file) & 1) dot = ['-', GOLD]; // prettier-ignore
      // From far up a rank is its players' caps between their instruments.
      if (rows === 1 && k & 1) dot = ['@', cap];
      track.put(i, from + k, ...(dot ?? BARE), On.land | On.lit);
    }
  }
  if (age !== undefined && age < FANFARE.lasts) sounds(track, front, part.length, age);
  return ahead(track, part.index, front, age, weather) || seen;
}

/** What one of them holds before them: brass, a snare drum, or the big drum and the cymbals. */
export function instrumentOf(
  plays: Plays,
  file: number,
  share: number,
  step: number,
  roll: number,
  note: number,
  cover: number,
): readonly [string, Ink] {
  if (note > 0.4) return ['*', mix(GOLD, SHINE, note)];
  // Under a bag of clear plastic brass has no glint, but for that of the wet bag.
  const bagged = (file * 0.37 + 0.1) % 1 < cover;
  if (bagged && plays !== 'snare' && plays !== 'drum')
    return [(step + file) % 7 === 0 ? '/' : file & 1 ? 'o' : '0', mix(GOLD, CLEAR, 0.6)];
  const glints = (step + file * 2) % 5 === 0;
  switch (plays) {
    case 'slide':
      return [(step + file) & 1 ? '=' : '*', glints ? SHINE : GOLD];
    case 'horn':
      // Every other one a tuba, whose bell opens to the sky.
      return [file & 1 ? 'o' : 'O', glints ? SHINE : GOLD];
    case 'snare':
      // The sticks go much faster than the step.
      return [(roll + file) & 1 ? 'O' : '0', SKIN];
    case 'drum': {
      if (Math.abs(share - 0.4) < 0.17) return [step & 1 ? '@' : 'O', step & 1 ? SHINE : HOOP];
      const crash = step % 4 === 0;
      return crash ? ['*', SHINE] : ['=', GOLD];
    }
  }
}

/** Two ranks of majorettes who twirl their batons, and behind them the drum major with a mace. */
function ahead(
  track: Track,
  index: number,
  front: number,
  age: number | undefined,
  { cover, gale }: FestiveWeather,
) {
  const [color, cap] = colorsOf(index);
  const coat = mix(color, CLEAR, 0.42 * cover);
  const { stage } = track;
  const { across } = track.layout;
  const major = track.place(front - 9.6, across(front - 9.6, 0));
  let seen = false;
  const home = gale > 0.5 && isYoung(index, track.layout.bands);
  if (major && !home && stage.sees(major.x, major.y, 4)) {
    seen = true;
    const { x, y, angle } = major;
    stage.mark(x, y, '@', cap, On.land);
    if (stage.wide < 2.6) {
      const up = angle * 2;
      const aside = Math.abs(Math.cos(up)) >= 0 && Math.abs(Math.sin(angle)) < 0.7;
      const [bx, by] = aside ? [Math.sign(Math.cos(angle)) * stage.wide, 0] : [0, Math.sign(Math.sin(angle)) * stage.tall]; // prettier-ignore
      stage.mark(x - bx, y - by, '#', coat, On.land);
      // The mace goes out and in with the step.
      const beat = stage.beat(TEMPO);
      stage.mark(x + bx, y + by, beat & 1 ? '/' : '\\', beat % 4 === 0 ? SHINE : GOLD, On.land | On.lit); // prettier-ignore
    }
  }
  if (stage.wide > 4) return seen;
  const files = stage.wide > 1.5 ? [-1, 1] : [-1.5, -0.5, 0.5, 1.5];
  for (const rank of [0, 1])
    for (const file of files) {
      const s = front - 1.6 - rank * 3.6;
      // They dance: half a step to one side and to the other, one rank against the other.
      const sway = 0.35 * Math.sin(stage.time * Math.PI * (TEMPO / 2) + rank * Math.PI);
      const at = track.place(s, across(s, file * 1.35) + sway);
      if (!at || !stage.sees(at.x, at.y, 6)) continue;
      const own = index * 16 + rank * 4 + file;
      // In a storm they go home, one after the other; their place stays free.
      if (stage.dice(Math.round(own * 2), 96) < gale) continue;
      majorette(track, at, rank ? cap : coat, own, age === undefined ? undefined : age - rank * 0.12); // prettier-ignore
    }
  return seen;
}

function majorette(
  { stage }: Track,
  { x, y, angle }: { x: number; y: number; angle: number },
  skirt: Ink,
  own: number,
  age?: number,
) {
  const { wide, tall } = stage;
  const beat = stage.beat(TEMPO);
  stage.mark(x, y, '@', wide > 1.5 ? skirt : HAIR, On.land);
  const level = Math.abs(Math.cos(angle)) > 0.7;
  if (wide < 1.5) {
    if (level)
      stage.mark(x - Math.sign(Math.cos(angle)) * wide, y, beat & 1 ? '%' : '#', skirt, On.land); // prettier-ignore
    else stage.mark(x + wide, y, beat & 1 ? '%' : '#', skirt, On.land);
  }
  const thrown = THROWS.find((from) => age !== undefined && age > from && age < from + FLIGHT);
  if (thrown === undefined) {
    const glyph = TURNS[(stage.beat(8) + Math.round(own)) & 3]!;
    const [bx, by] = level ? [Math.sign(Math.cos(angle)) * wide, 0] : [-wide, 0];
    stage.mark(x + bx, y + by, glyph, mix(GOLD, SHINE, 0.5), On.land | On.lit);
    return;
  }
  // High up it is nearer to whoever looks down, so it is longer, and it catches the sun.
  const share = (age! - thrown) / FLIGHT;
  const high = 4 * share * (1 - share);
  const turn = (stage.beat(11) + Math.round(own * 2)) & 3;
  const [dx, dy] = [[1, 0], [1, 1], [0, 1], [1, -1]][turn]!; // prettier-ignore
  const reach = high > 0.45 ? 1 : 0;
  const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
  stage.aloft = true;
  for (let n = -reach; n <= reach; n++)
    stage.set(col + n * dx!, row + n * dy!, n ? TURNS[turn]! : reach ? '*' : TURNS[turn]!, mix(GOLD, SHINE, 0.4 + 0.6 * high), On.lit); // prettier-ignore
  stage.aloft = false;
}

/** The fanfare as it goes out from the brass: light on the street, and notes of it over the crowd. */
function sounds(track: Track, front: number, length: number, age: number) {
  const { stage } = track;
  const s = front - PROCESSION.street.bandLead - 2;
  const at = track.place(s, 0) ?? track.place(front - length, 0);
  if (!at || !stage.sees(at.x, at.y, 40)) return;
  const fades = 1 - ease(FANFARE.lasts - 1, FANFARE.lasts, age);
  stage.glow(at.x, at.y, 26, 0xffb63c, 0.5 * fades);
  stage.aloft = true;
  for (let wave = 0; wave * FANFARE.every < age; wave++) {
    const since = age - wave * FANFARE.every;
    const far = 4 + 13 * Math.sqrt(since / 1.6);
    if (since > 1.7) continue;
    const notes = 26;
    for (let n = 0; n < notes; n++) {
      const turn = ((n + (wave & 1) / 2 + 0.3 * stage.dice(n, wave + 70)) / notes) * 2 * Math.PI;
      const out = far * (0.9 + 0.2 * stage.dice(n, wave + 90));
      const [x, y] = [at.x + Math.cos(turn) * out * 1.25, at.y + Math.sin(turn) * out * 0.85];
      const glyph = since < 0.7 ? '*' : since < 1.2 ? '+' : "'";
      stage.mark(x, y, glyph, mix(GOLD, SHINE, stage.dice(n, 71) * 0.6), On.lit);
    }
  }
  stage.aloft = false;
}
