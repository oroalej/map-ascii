/**
 * A parade on a map that leans: whoever marches in it from their boots to their caps, flags on poles
 * over their heads, drum majors who tower over their bands with a mace, and batons that are thrown as
 * high as a house. What each of them wears and when they salute is as from above (festive/parade);
 * how high a baton flies, and how tall a shako is, is illustrative.
 */
import type { FormationBand, FormationBlock } from '../../life/formation-layout';
import { PROCESSION } from '../../life/procession';
import type { WindNow } from '../../life/wind';
import { dimmed, ease, mix, On, scaleOf, type Ink } from '../../scenes/stage';
import { FLIGHT, instrumentOf, noteAt, playsOf, THROWS } from '../parade/band';
import { DRILL, isIn, isRaised, LEADER, looksUp, saluted, TEMPO, TURNS } from '../parade/ranks';
import { cadetsOf, caped, CLEAR, colorsOf, isYoung, womenOf } from '../parade/schools';
import { CANOPY, FLAGS, GUESTS } from '../parade/street';
import type { Track } from '../parade/track';
import { BATONS, whistleOf } from '../parade/whistle';
import type { FestiveWeather } from '../weather';
import { figure, type Head, hold, overhead, SKIN } from './figure';
import type { Relief } from './relief';
import { cloth, stick } from './solid';

const WHITE: Ink = 0xffffff,
  STEEL: Ink = 0xe4ecf6,
  GOLD: Ink = 0xffc22e,
  HAIR: Ink = 0x6e4a34;
const LAND = On.land,
  SHINES = On.land | On.lit;
/** Half of how far the files reach from the middle, m, and how far apart they and the ranks are. */
const FILES = 2.3,
  APART = { file: 1.15, rank: 2 } as const;

/** Which foot is ahead: every other rank has the other one, so the steps ripple through them. */
const strides = (track: Track, rank: number) => ((track.stage.beat(TEMPO) + rank) & 1 ? 1 : 2);

/** Where all of a rank stand, `s` m along: as many as there is room for, and each apart from the next. */
function* ranked(track: Track, s: number) {
  const i = track.sliceAt(s);
  if (i < 0 || !track.sees(i, 16)) return;
  const each = Math.abs(track.out[i]!);
  const least = track.upright[i] ? (scaleOf(track.stage) <= 2 ? 3 : 2) : 1;
  const pitch = Math.max(least, Math.round(APART.file * each));
  const count = Math.floor((2 * FILES * each) / pitch) + 1;
  const first = track.place(s, track.layout.across(s, 0));
  if (!first) return;
  // By whole characters from the middle one, so a rank stays as it is while it marches.
  const { wide, tall } = track.stage;
  for (let file = 0; file < count; file++) {
    const off = (file - ((count - 1) >> 1)) * pitch;
    const { x, y, angle } = first;
    yield track.upright[i] ? { x: x + off * wide, y, angle, file, count } : { x, y: y + off * tall, angle, file, count }; // prettier-ignore
  }
}
/** How far from one rank to the next, m: as it is, but for those who would stand on each other's feet. */
function rankPitch(track: Track, s: number, as: number) {
  const i = Math.min(track.length - 1, Math.max(0, track.sliceAt(s)));
  const least = track.upright[i] ? 2 : scaleOf(track.stage) <= 2 ? 3 : 2;
  return Math.max(as, least * track.each(i));
}

/** See `platoon` of parade/ranks.ts. */
export function platoon(
  relief: Relief,
  track: Track,
  block: FormationBlock,
  front: number,
  age: number | undefined,
  { cover, gale }: Pick<FestiveWeather, 'cover' | 'gale'>,
) {
  const { stage, layout } = track;
  const uniform = (block.women ? womenOf : cadetsOf)(block.contingent);
  const cape = caped(block.contingent, uniform);
  const young = gale > 0 && isYoung(block.contingent, layout.bands);
  const pitch = rankPitch(track, front, APART.rank);
  const ranks = Math.max(1, Math.floor(block.length / pitch));
  let seen = false;
  for (let rank = 0; rank < ranks; rank++) {
    const own = stage.dice(block.back * 3 + rank, 95);
    if (young && own < gale) continue;
    const [cap, coat, swing] = own < cover ? cape : uniform;
    const s = front - (rank + 0.5) * pitch;
    const hands = Math.max(+looksUp(layout.stand, s), saluted(age, rank / ranks));
    const drills = isIn(DRILL, layout.stand, s);
    for (const { x, y, angle, file } of ranked(track, s)) {
      seen = true;
      const faces = relief.at(x, y).faces(Math.cos(angle), Math.sin(angle)) > 0.2;
      const up = hands > 0.5;
      const head = figure(relief, {
        coat: mix(coat, WHITE, 0.35 * hands),
        legs: dimmed(swing, 0.1),
        hair: cap,
        face: faces ? SKIN : undefined,
        hat: block.women ? undefined : ['_', cap],
        arms: up ? 'right' : 'down',
        sleeves: WHITE,
        step: strides(track, rank),
        on: LAND,
        goes: [`${block.back}/${rank}/${file}`, x, y],
      });
      // The men have rifles at their shoulders, which they spin overhead for those in the stand.
      if (drills) overhead(relief, head, 0.6, 0, TURNS[(stage.beat(8) + file + rank) & 3]!, STEEL, SHINES); // prettier-ignore
      else if (!block.women && !up && scaleOf(stage) <= 1) overhead(relief, head, 0.1, -1, '|', STEEL, LAND); // prettier-ignore
    }
  }
  if (young && gale > 0.5) return seen;
  return officer(relief, track, front + LEADER, 0, WHITE, isRaised(track, front + LEADER, age)) || seen; // prettier-ignore
}

/** One officer with a sword, which flashes up in a salute. */
function officer(relief: Relief, track: Track, s: number, off: number, cap: Ink, raised: boolean) {
  const { stage } = track;
  const at = track.place(s, track.layout.across(s, off));
  if (!at || !stage.sees(at.x, at.y, 12)) return false;
  const faces = relief.at(at.x, at.y).faces(Math.cos(at.angle), Math.sin(at.angle)) > 0.2;
  const head = figure(relief, { coat: 0xe8ecf4, legs: 0x4a5a86, hair: cap, face: faces ? SKIN : undefined, hat: ['_', cap], arms: raised ? 'right' : 'down', sleeves: WHITE, step: strides(track, 0), on: LAND, goes: [`leads${off}`, at.x, at.y] }); // prettier-ignore
  if (raised)
    for (const more of [0.4, 1]) overhead(relief, head, more, 1, '|', WHITE, SHINES); // prettier-ignore
  else overhead(relief, head, 0.1, 1, '/', STEEL, LAND);
  return true;
}

/** See `officers` of parade/ranks.ts: three of them behind the flag of their school. */
export function officers(
  relief: Relief,
  track: Track,
  contingent: number,
  front: number,
  age: number | undefined,
  { cover, gale }: Pick<FestiveWeather, 'cover' | 'gale'>,
  wind?: WindNow,
) {
  let seen = false;
  const s = front - 4.4;
  for (const off of [-1.9, 0, 1.9])
    seen = officer(relief, track, s, off, off ? cadetsOf(contingent)[0] : WHITE, isRaised(track, s, age)) || seen; // prettier-ignore
  const bearer = track.place(front - 1.2, track.layout.across(front - 1.2, 0));
  if (!bearer || !track.stage.sees(bearer.x, bearer.y, 12)) return seen;
  const { angle } = bearer;
  const [wx, wy] = wind ? wind.dir : [0, 0];
  const pulls = (0.45 + 1.4 * gale) * (wind?.strength ?? 0);
  const way = Math.atan2(-Math.sin(angle) + pulls * wy, -Math.cos(angle) + pulls * wx);
  colors(relief, bearer, { way, inks: colorsOf(contingent), own: contingent, down: 0, hangs: cover * (1 - gale), gale }); // prettier-ignore
  return true;
}

/** How high a flag's pole is held from and reaches, m, and how large its cloth is. */
const POLE = { from: 1.1, to: 4, hoist: 1.3, long: 2.7, out: 3 } as const;
/** Somebody with a flag that streams over the heads of all; dipped, 0-1, its pole points ahead of them. */
export function colors(
  relief: Relief,
  { x, y, angle }: { x: number; y: number; angle: number },
  { way, inks, own, down, hangs, gale }: { way: number; inks: readonly Ink[]; own: number; down: number; hangs: number; gale: number }, // prettier-ignore
) {
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const faces = relief.at(x, y).faces(cos, sin) > 0.2;
  figure(relief, { coat: 0xf0f2f8, legs: 0x4a5a86, hair: HAIR, face: faces ? SKIN : undefined, hat: ['_', WHITE], arms: 'right', sleeves: WHITE, step: relief.stage.beat(TEMPO) & 1 ? 1 : 2, on: LAND, goes: [`colors${own}`, x, y] }); // prettier-ignore
  const top = POLE.to - (POLE.to - 2) * down;
  const tip = [x + cos * POLE.out * down, y + sin * POLE.out * down] as const;
  stick(relief, [x, y, POLE.from], [...tip, top + 0.25], 0xd8b060, SHINES);
  cloth(relief, {
    at: tip,
    top,
    // Heavy with rain it hangs down along its pole.
    hoist: POLE.hoist * (1 + 0.4 * hangs),
    long: POLE.long * (1 - 0.55 * hangs + 0.25 * gale),
    way,
    inks,
    own,
    beats: hangs > 0.5 ? 1.5 : gale > 0.5 ? 10 : 5.5,
    shine: down,
    on: SHINES,
  });
}

/** See `band` of parade/band.ts. */
export function band(
  relief: Relief,
  track: Track,
  part: FormationBand,
  front: number,
  age: number | undefined,
  { cover, gale }: FestiveWeather,
) {
  const { stage } = track;
  const { bandLead, bandRank } = PROCESSION.street;
  const young = gale > 0 && isYoung(part.index, track.layout.bands);
  const [color, cap] = colorsOf(part.index);
  const coat = mix(color, CLEAR, 0.42 * cover);
  const pitch = rankPitch(track, front - bandLead, bandRank);
  const ranks = Math.max(1, Math.round((part.length - bandLead) / pitch));
  let seen = false;
  for (let rank = 0; rank < ranks; rank++) {
    if (young && stage.dice(part.back * 3 + rank, 95) < gale) continue;
    const s = front - bandLead - (rank + 0.5) * pitch;
    const plays = playsOf(rank, ranks);
    const note = noteAt(front - s, age);
    for (const { x, y, angle, file, count } of ranked(track, s)) {
      seen = true;
      const front = relief.at(x, y).faces(Math.cos(angle), Math.sin(angle));
      const head = figure(relief, { coat, legs: WHITE, hair: cap, face: front > 0.2 ? SKIN : undefined, hat: ['n', cap], arms: plays === 'horn' && file & 1 ? 'up' : 'down', sleeves: WHITE, step: strides(track, rank), on: LAND, goes: [`band${part.index}/${rank}/${file}`, x, y] }); // prettier-ignore
      const [glyph, ink] = instrumentOf(plays, file, file / count, stage.beat(TEMPO), stage.beat(9), note, cover); // prettier-ignore
      if (plays === 'horn' && file & 1) overhead(relief, head, 0.35, 0, glyph, ink, SHINES);
      // Brass is held up beside the face, and drums hang before the belly: from behind they are hidden.
      else if (plays === 'slide' || plays === 'horn') beside(relief, head, 1.5, glyph, ink);
      else if (front > -0.4) {
        const { dc, dr } = relief.look(1);
        hold(relief, head.goes, dc, dr, 1.4, glyph, ink, SHINES);
      }
    }
  }
  return ahead(relief, track, part.index, front, age, { cover, gale }) || seen;
}
/** Puts what somebody holds beside their face, as high up as it is. */
function beside(
  relief: Relief,
  { across, down, goes }: Head,
  high: number,
  glyph: string,
  ink: Ink,
) {
  hold(relief, goes, across + 1, down, high + 0.2, glyph, ink, SHINES);
}

/** How tall a drum major is, m, with a shako and a plume over that; and how long the mace is held up. */
const MAJOR = { tall: 1.9, shako: 0.35, plume: 0.8, holds: 2 } as const;
/** How high the hands are from which a baton goes up, and how far it flies over those, m. */
const HANDS = 2,
  FLIES = 7;

/** The drum major, and before them two ranks of majorettes. */
function ahead(
  relief: Relief,
  track: Track,
  index: number,
  front: number,
  age: number | undefined,
  { cover, gale }: Pick<FestiveWeather, 'cover' | 'gale'>,
) {
  const { stage } = track;
  const { across } = track.layout;
  const [color, cap] = colorsOf(index);
  const coat = mix(color, CLEAR, 0.42 * cover);
  /** How long ago the drum major whistled, s, as one hears it. */
  const whistled = whistleOf(stage.time, index).age;
  let seen = false;
  const s = front - 9.6;
  const major = track.place(s, across(s, 0));
  const home = gale > 0.5 && isYoung(index, track.layout.bands);
  if (major && !home && stage.sees(major.x, major.y, 8)) {
    seen = true;
    const faces = relief.at(major.x, major.y).faces(Math.cos(major.angle), Math.sin(major.angle)) > 0.2; // prettier-ignore
    const beat = stage.beat(TEMPO);
    const up = whistled < MAJOR.holds || (age !== undefined && age < MAJOR.holds);
    const head = figure(relief, { coat, legs: WHITE, hair: HAIR, face: faces ? SKIN : undefined, arms: 'right', sleeves: WHITE, step: beat & 1 ? 1 : 2, on: SHINES, goes: [`major${index}`, major.x, major.y] }, 0, MAJOR.tall); // prettier-ignore
    // Whoever is behind them is kept a character off, so all of them stands out.
    if (!head.above) for (const side of [-1, 1]) for (const least of [1, 2]) overhead(relief, head, MAJOR.shako, side, ' ', 0, LAND, least); // prettier-ignore
    // From above it covers their head.
    const over = head.above ? 0 : 1;
    overhead(relief, head, MAJOR.shako, 0, 'H', cap, SHINES, over);
    overhead(relief, head, MAJOR.plume, 0, head.x ? '-' : '|', WHITE, SHINES, over + 1);
    // The mace goes up and down with the step, and is held high at the whistle.
    const lift = up ? 1.7 : beat & 1 ? 0.35 : 0;
    const side = Math.max(stage.wide * 2, 0.8);
    const [mx, my] = [major.x + side, major.y];
    stick(relief, [mx, my, 0.7 + lift], [mx, my, 2.1 + lift], mix(GOLD, 0, 0.15), SHINES);
    const [tx, ty] = relief.seen(mx, my, 2.35 + lift);
    relief.put(Math.floor(tx / stage.wide) - relief.col, Math.floor(ty / stage.tall) - relief.row, 2.35 + lift, up || beat % 4 === 0 ? '*' : '0', mix(GOLD, WHITE, up ? 0.7 : 0.3), SHINES); // prettier-ignore
  }
  const level = !track.upright[Math.max(0, track.sliceAt(front - 1.6))];
  // As many abreast as there is room for.
  const room = level ? stage.tall : 3 * stage.wide;
  const files = room * 3 > 2 * FILES * 1.2 ? [-1, 1] : [-1.5, -0.5, 0.5, 1.5];
  for (const rank of [0, 1])
    for (const file of files) {
      const s = front - 1.6 - rank * 3.6;
      const sway = 0.35 * Math.sin(stage.time * Math.PI * (TEMPO / 2) + rank * Math.PI);
      const at = track.place(s, across(s, file * 1.35) + sway);
      if (!at || !stage.sees(at.x, at.y, 14)) continue;
      const own = index * 16 + rank * 4 + file;
      if (stage.dice(Math.round(own * 2), 96) < gale) continue;
      seen = true;
      const late = rank * 0.12;
      // By themselves they throw them once at each whistle, and not in the rain.
      const thrown =
        age !== undefined ? THROWS.map((from) => age - late - from).find((since) => since > 0 && since < FLIGHT) // prettier-ignore
          : cover < 0.5 ? whistled - BATONS - late : undefined; // prettier-ignore
      majorette(relief, at, rank ? cap : coat, own, thrown);
    }
  return seen;
}

/** One of them, in a short skirt; `since` they threw their baton, s, while it is in the air. */
function majorette(
  relief: Relief,
  { x, y, angle }: { x: number; y: number; angle: number },
  skirt: Ink,
  own: number,
  since: number | undefined,
) {
  const { stage } = relief;
  const flies = since !== undefined && since > 0 && since < FLIGHT;
  const faces = relief.at(x, y).faces(Math.cos(angle), Math.sin(angle)) > 0.2;
  const beat = stage.beat(TEMPO);
  // They look up and reach for it.
  const head = figure(relief, { coat: skirt, legs: 0xf4e0cc, hair: HAIR, face: faces ? SKIN : undefined, hat: ['^', WHITE], arms: flies ? 'up' : 'right', sleeves: SKIN, step: beat & 1 ? 1 : 2, on: LAND, goes: [`baton${own}`, x, y] }); // prettier-ignore
  const turn = (stage.beat(flies ? 11 : 8) + Math.round(own * 2)) & 3;
  const share = flies ? since / FLIGHT : 0;
  const high = 4 * share * (1 - share);
  const ink = mix(GOLD, WHITE, 0.4 + 0.6 * high);
  if (!flies) return overhead(relief, head, 0.45, 1, TURNS[turn]!, ink, SHINES);
  const up = HANDS + FLIES * high;
  relief.look(up);
  const { dc, dr } = relief;
  // The higher it is the nearer it is to whoever looks down, and the longer.
  const reach = high > 0.35 ? 1 : 0;
  const [dx, dy] = [[1, 0], [1, 1], [0, 1], [1, -1]][turn]!; // prettier-ignore
  for (let n = -reach; n <= reach; n++)
    relief.put(dc + n * dx!, dr + n * dy!, up, n ? TURNS[turn]! : reach ? '*' : TURNS[turn]!, ink, SHINES); // prettier-ignore
}

/** What there is to know about a character of the stand: which row of it, from the street, and where along it. */
export type Seat = { row: number; n: number; end: boolean; count: number; salutes: boolean; upright: boolean }; // prettier-ignore
/** How high its roof is over the street and at the back, m. */
const ROOF = { front: 3.3, back: 3, rail: 1 } as const;
/** See `stand` of parade/street.ts: guests on their feet or in their chairs under a striped roof. */
export function tribune(relief: Relief, [col, row]: readonly [number, number], seat: Seat) {
  const { stage } = relief;
  const { n, end, count, salutes, upright } = seat;
  relief.stand(col, row);
  if (seat.row === 0) {
    // Bunting along the rail before them.
    relief.dot(ROOF.rail, n % 2 ? 'v' : upright ? '|' : '-', n % 2 ? FLAGS[(n >> 1) % FLAGS.length]! : 0xb8a070, LAND); // prettier-ignore
    if (n % 6 === 0 || end) stick(relief, [(col + 0.5) * stage.wide, (row + 0.5) * stage.tall, 0], [(col + 0.5) * stage.wide, (row + 0.5) * stage.tall, ROOF.front], 0xd8dce6, LAND); // prettier-ignore
    return;
  }
  if (seat.row <= 2) {
    const guest = GUESTS[Math.floor(stage.dice(n * 3 + seat.row, 21) * GUESTS.length)]!;
    const stands = salutes && stage.dice(n, 22) < 0.8;
    if ((n + seat.row * 2) % (scaleOf(stage) <= 2 ? 4 : 2) === 0)
      figure(relief, { coat: guest, legs: 0x5a6070, hair: HAIR, face: SKIN, arms: stands ? 'right' : 'down', sleeves: WHITE, on: LAND }, stands ? 0.3 : 0, stands ? 1.65 : 1.25); // prettier-ignore
  }
  if (seat.row === 1 && count > 3) return;
  const stripe = CANOPY[(n >> (stage.wide > 1.5 ? 0 : 1)) % CANOPY.length]!;
  const billow = Math.sin(stage.time * 1.1 + n * 0.5 + seat.row);
  const high = ROOF.front + ((ROOF.back - ROOF.front) * seat.row) / Math.max(1, count - 1);
  relief.sheet(high, end || billow > -0.6 ? '#' : '=', mix(stripe, billow > 0 ? WHITE : 0, 0.12 * ease(0, 1, Math.abs(billow))), LAND); // prettier-ignore
}
