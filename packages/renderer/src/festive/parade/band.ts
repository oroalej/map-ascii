/** The marching bands: majorettes, a drum major, brass that shines, and the drums behind it. */
import type { FormationBand } from '../../life/formation-layout';
import { PROCESSION } from '../../life/procession';
import type { Art } from '../../drawings/stamps';
import { alongside, glides } from '../../scenes/people';
import { dimmed, ease, mix, On, type Ink } from '../../scenes/stage';
import { BARE, isSideways, ROOMY, soldier, TEMPO, TURNS } from './ranks';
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
  // The map draws the players between its characters, and on the stage is only the road under them.
  const slides = !!stage.walkers?.takes;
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
    if (slides) {
      for (let k = 0; k < count; k++) track.put(i, from + k, ...BARE);
      if (r) continue;
      const s = front - bandLead - rank * rows * track.each(i);
      const who = `band${part.index}/${rank}`;
      players(
        track,
        i,
        s - lead * track.each(i),
        { who, count, each, coat, cap, step, single: rows === 1 },
        (file, share) =>
          // prettier-ignore
          instrumentOf(plays, file, share, step, stage.beat(9), note, cover),
      );
      continue;
    }
    for (let k = 0; k < count; k++) {
      const middle = each < 3 ? k % each === 0 : k % each === 1;
      const file = Math.floor(k / each);
      let dot: readonly [string, Ink] | undefined;
      if (r === lead) dot = middle ? instrumentOf(plays, file, k / count, step, stage.beat(9), note, cover) : undefined; // prettier-ignore
      else if (r === lead + 1) dot = middle ? ['@', cap] : ['8', k % each ? dimmed(coat, 0.22) : mix(coat, SHINE, 0.12)];
      else if (r === lead + 2)
        dot = upright
          ? [(k + step) & 1 ? '/' : '\\', dimmed(coat, 0.2)]
          : middle ? ['8', coat] : undefined; // prettier-ignore
      else if (r < lead && plays === 'slide' && middle && !upright && (step + file) & 1) dot = ['-', GOLD]; // prettier-ignore
      // From far up a rank is its players' caps between their instruments.
      if (rows === 1 && k & 1) dot = ['@', cap];
      track.put(i, from + k, ...(dot ?? BARE), On.land | On.lit);
    }
  }
  if (age !== undefined && age < FANFARE.lasts) sounds(track, front, part.length, age);
  return ahead(track, part.index, front, age, weather) || seen;
}

/** A rank of a band: caps between two shoulders, a leg ahead, and what each of them plays before them. */
function players(
  track: Track,
  i: number,
  s: number,
  { who, count, each, coat, cap, step, single }: { who: string; count: number; each: number; coat: Ink; cap: Ink; step: number; single: boolean }, // prettier-ignore
  plays: (file: number, share: number) => readonly [string, Ink],
) {
  const { stage, layout } = track;
  const off = layout.across(s, 0);
  const [bodies, hands] = [track.place(s - track.each(i) * (single ? 0 : 1.5), off), track.place(s, off)]; // prettier-ignore
  if (!bodies || !hands) return;
  const upright = track.upright[i]!;
  const middle = (k: number) => (each < 3 ? k % each === 0 : k % each === 1);
  const all = Array.from({ length: count }, (_, k) => k);
  if (!single) {
    const caps = all.map((k): readonly [string, string] => (middle(k) ? ['@', 'c'] : ['8', k % each ? 'd' : 'l'])); // prettier-ignore
    const legs = all.map((k): readonly [string, string] => (upright ? [(k + step) & 1 ? '/' : '\\', 'u'] : middle(k) ? ['8', 'p'] : [' ', ' '])); // prettier-ignore
    const lines = [caps, legs];
    if ((upright ? Math.sin(bodies.angle) : Math.cos(bodies.angle)) > 0) lines.reverse();
    const rows = upright ? lines : all.map((k) => lines.map((line) => line[k]!));
    const drawing: Art = rows.map((row) => [row.map(([glyph]) => glyph).join(''), row.map(([, role]) => role).join('')]); // prettier-ignore
    glides(stage, who, bodies.x, bodies.y, drawing, { paint: coat, accent: coat, crown: cap }, On.land); // prettier-ignore
  }
  const [wide, tall] = upright ? [stage.wide, 0] : [0, stage.tall];
  for (const k of all) {
    const at = k - (count - 1) / 2;
    const dot = single && k & 1 ? (['@', cap] as const) : middle(k) ? plays(Math.floor(k / each), k / count) : undefined; // prettier-ignore
    if (dot) alongside(stage, `${who}/${k}`, hands.x + at * wide, hands.y + at * tall, ...dot, On.land | On.lit); // prettier-ignore
  }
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
    if (stage.wide < 2.6) {
      const who = `major${index}`;
      soldier(track, major, [cap, coat, coat], who);
      const up = angle * 2;
      const aside = Math.abs(Math.cos(up)) >= 0 && Math.abs(Math.sin(angle)) < 0.7;
      const [bx, by] = aside ? [Math.sign(Math.cos(angle)) * stage.wide, 0] : [0, Math.sign(Math.sin(angle)) * stage.tall]; // prettier-ignore
      // The mace goes out and in with the step.
      const beat = stage.beat(TEMPO);
      const out = aside && stage.wide <= 1.5 && !isSideways(stage, angle) ? 2 : 1;
      alongside(stage, `mace${who}`, x + bx * out, y + by, beat & 1 ? '/' : '\\', beat % 4 === 0 ? SHINE : GOLD, On.land | On.lit); // prettier-ignore
    } else stage.mark(x, y, '@', cap, On.land);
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
  const who = `majorette${own}`;
  const level = Math.abs(Math.cos(angle)) > 0.7;
  if (wide > 1.5) alongside(stage, who, x, y, '@', skirt, On.land);
  else {
    // Dark hair between two shoulders, and behind them the skirt, which swings from side to side.
    const swings = beat & 1 ? '%' : '#';
    const back = level && Math.cos(angle) > 0;
    const body: Art = level
      ? [[' 8 ', ' l '], [back ? `${swings}@ ` : ` @${swings}`, back ? 'pc ' : ' cp'], [' 8 ', ' d ']] // prettier-ignore
      : Math.sin(angle) > 0
        ? [[` ${swings} `, ' p '], ['8@8', 'lcd']] // prettier-ignore
        : [['8@8', 'lcd'], [` ${swings} `, ' p ']]; // prettier-ignore
    const paints = { paint: skirt, crown: HAIR };
    // From where a rank has no room for three characters each, they are a head and a skirt.
    const drawing = wide > ROOMY ? body.filter((_, row) => !level || row === 1).map(([glyphs, roles]) => glyphs.includes('8') && !level ? ([` ${glyphs[1]} `, ` ${roles[1]} `] as const) : ([glyphs, roles] as const)) : body; // prettier-ignore
    if (!glides(stage, who, x, y, drawing, paints, On.land))
      stage.art(`majorette${wide > ROOMY}${level}${back}${Math.sin(angle) > 0}${swings}`, drawing, x, y, paints, { on: On.land, bare: true }); // prettier-ignore
  }
  const thrown = THROWS.find((from) => age !== undefined && age > from && age < from + FLIGHT);
  if (thrown === undefined) {
    const glyph = TURNS[(stage.beat(8) + Math.round(own)) & 3]!;
    const [bx, by] = level ? [Math.sign(Math.cos(angle)) * wide, 0] : [wide > ROOMY ? -wide : -2 * wide, 0]; // prettier-ignore
    alongside(stage, `baton${who}`, x + bx, y + by, glyph, mix(GOLD, SHINE, 0.5), On.land | On.lit);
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
