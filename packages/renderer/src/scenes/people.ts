/**
 * The people of a scene: the map's own figures (drawings/figures/people.ts), dressed for their time
 * and place (dress.ts). They are drawn larger than life, or from as far as a story is told each
 * would be a dot.
 */
import type { ScenePerson } from '@atlas/shared';
import { ARTS, artStamp, FACINGS, layered, type Art } from '../drawings/stamps';
import { DRESS, type Dress, type Held } from './dress';
import { sprite } from './sprite';
import { mix, On, type Ink, type Paints, type Plan, type Stage } from './stage';

/** From how many meters a character on they are a size smaller, and at last a mark each. */
const SIZES = [1.8, 2.9, 6];
/** Which of its facings a drawing takes for each eighth of a turn, and how turned (agents.ts). */
const EIGHTHS = ['00', '23', '12', '22', '02', '21', '10', '20'];
/** How many characters one of each size takes with room round them, across the screen and down. */
const ROOMS = [
  [7, 4],
  [6, 4],
  [4, 3],
  [2, 1],
] as const;

type Look = {
  shirts: readonly Ink[];
  legs?: Ink;
  hair?: Ink;
  /** Another character for the head, for who wears something on it. */
  head?: string;
  /** What share of them has a straw hat on. */
  hats?: number;
  /** Down to the ground, so no legs show. */
  robe?: true;
  worn?: readonly Dress[];
  /** One or the other of these. */
  arms?: readonly Dress[];
  held?: Held;
  child?: true;
};
const STEEL = 0xd5dbe5,
  STRAW = 0xe0b04a,
  SKIN = 0xe69e70;
const LOOKS: Readonly<Record<ScenePerson, Look>> = {
  villager: { shirts: [0xd98a4a, 0xc9b27a, 0xb5653f, 0xa8a05a], legs: 0xb07a52, hats: 0.2 },
  settler: { shirts: [0xf0e4c8, 0xc8543e, 0x6f8fc8, 0xb8925c, 0x8aa86a], legs: 0x7a6a5a, hair: 0xb88a5a, head: 'O' }, // prettier-ignore
  conquistador: { shirts: [0xc8ced8, 0xb9c1cf], legs: 0xd0483a, hair: STEEL, head: 'O', arms: ['lance', 'lance', 'rifle'] }, // prettier-ignore
  friar: { shirts: [0xa8713f, 0x9a6a42], hair: 0xd9a06a, head: '0', robe: true },
  priest: { shirts: [0xf4f0e6], legs: 0x5a5a66, robe: true },
  bishop: { shirts: [0xb06adf], hair: 0xffe9a8, head: 'A', robe: true, held: 'crozier' },
  nun: { shirts: [0x6f86d0], hair: 0xf5f7ff, robe: true, worn: ['cornette'] },
  student: { shirts: [0xf2f4f8], legs: 0x5f86d0 },
  guard: { shirts: [0x6f86c8], legs: 0xc8ced8, hair: 0x8fa0d8, head: 'O', worn: ['rifle'] },
  guerrilla: { shirts: [0xb59a6a, 0x9fae72, 0xc7b48a], legs: 0x8a7a58, hair: STRAW, head: 'O', worn: ['rifle'] }, // prettier-ignore
  'soldier-japanese': { shirts: [0xc2ad68], legs: 0xa08f58, hair: 0xd8c47c, head: 'O', worn: ['rifle'] }, // prettier-ignore
  worker: { shirts: [0xffa040, 0xd9c08a, 0xd98a4a], legs: 0x86a8dc, hair: STRAW, head: 'O' },
  porter: { shirts: [0xc9b27a, 0xb5653f, 0xa8a05a], legs: STRAW, worn: ['loads'] },
  pilgrim: { shirts: [0xd8ccb4, 0xe8c060, 0xf0a0b8, 0x8ec5f0, 0xd89a6a, 0xc8a8f0, 0xb8d090], legs: 0x86a8dc, hats: 0.12 }, // prettier-ignore
  // Barefoot, a cloth round the head.
  voyador: { shirts: [0xf2c23a, 0xf5d870, 0xe8553f, 0xffffff], legs: SKIN, hair: 0xff6a50 },
  townsfolk: {
    shirts: [0xffffff, 0xe8604a, 0x5f9ae0, 0xf2d24a, 0x6fc07a, 0xf08fb0, 0xc9a07a, 0x9a8fe0],
    legs: 0x86a8dc,
    hats: 0.08,
  },
  graduate: { shirts: [0x7a8cf0], hair: 0xa8b4ff, robe: true, worn: ['cap', 'tassel'] },
  child: { shirts: [0xffffff, 0xf2d24a, 0xf08fb0, 0x6fc07a], legs: 0x86a8dc, child: true },
  mourner: { shirts: [0xf2d24a, 0xf2d24a, 0xf5e08a, 0xf2f4f8, 0x8a90a0], legs: 0x5a6070 },
  stranger: { shirts: [0x767d8e], legs: 0x5a6070, hair: 0x565c6a },
  teacher: { shirts: [0xf6f8fc, 0xeef2f8], legs: 0xc9d2e2 },
  musician: { shirts: [0xf4f6fa], legs: 0x5f7fe0, hair: 0x7f9cff, head: 'O' },
  'soldier-american': { shirts: [0x5c86e0, 0x5278d0], legs: 0xc8ae70, hair: 0xd8b878, worn: ['brim', 'rifle'] }, // prettier-ignore
};
const HAIR = [0x86665a, 0x6a524a, 0x9a7458];
/** A flag of no one's: white and gold. */
const FLAG: Paints = { paint: 0xfff6dc, accent: 0xffcf4a };

/** What they have in their hands, on their head or over it: seen the same whichever way they go. */
export type Kept = 'books' | 'flowers' | 'basket' | 'umbrella' | 'hammer' | 'candle' | 'desk';
const KEPT: Readonly<
  Record<Exclude<Kept, 'umbrella' | 'candle'>, readonly [near: Plan, far: Plan]>
> = {
  books: [
    { glyphs: ['[#]'], parts: ['cpc'], inks: { c: 0x5f8fe8, p: 0xf6f0dc } },
    { glyphs: ['#'], parts: ['p'], inks: { p: 0xf6f0dc } },
  ],
  flowers: [
    { glyphs: ['%*&'], parts: ['pwg'], inks: { p: 0xff8fb4, w: 0xffffff, g: 0x6fc07a } },
    { glyphs: ['%*'], parts: ['pw'], inks: { p: 0xff8fb4, w: 0xffffff } },
  ],
  basket: [
    { glyphs: ['{&}'], parts: ['rfr'], inks: { r: 0xd8a050, f: 0x9fd06a } },
    { glyphs: ['&'], parts: ['r'], inks: { r: 0xd8a050 } },
  ],
  // Upside down on their head, its legs in the air.
  desk: [
    { glyphs: ['|   |', '[###]'], parts: ['l___l', 'dwwwd'], inks: { l: 0xb07a40, d: 0xc88a48, w: 0xe8b46c } }, // prettier-ignore
    { glyphs: ['[#]'], parts: ['dwd'], inks: { d: 0xc88a48, w: 0xe8b46c } },
  ],
  hammer: [
    { glyphs: ['T'], parts: ['s'], inks: { s: 0xe4e8f0 } },
    { glyphs: ['T'], parts: ['s'], inks: { s: 0xe4e8f0 } },
  ],
};
/** A parasol, or the paper umbrella that came before it, from above. */
const PARASOL: Art = [
  ['/=#=\\', 'lplpl'],
  ['#(*)#', 'phhhp'],
  ['\\=#=/', 'dpdpd'],
];
const PARASOLS: readonly Ink[] = [0xf4d8a0, 0xe88a7a, 0x8fc8e8, 0xf0eadc, 0xb0d890, 0xd8a8e0];
/** The `n`th of them, over whoever is at a place. */
export function parasol(stage: Stage, n: number, x: number, y: number, on = 0) {
  const paint = PARASOLS[Math.floor(stage.dice(n, 26) * PARASOLS.length)]!;
  stage.art('parasol', PARASOL, x, y, { paint, crown: 0xffffff }, { on, bare: true });
}

/** Steps of `idle` (figures/people.ts) with the hands apart, together, and held out. */
const CLAP = [10, 4],
  POINT = 9;
/** How often they clap, and swing a hammer, a second. */
const CLAPS = 5,
  BLOWS = 1.7;

/** What they are doing: a drawing of theirs, and which of its steps. */
export type Doing = {
  /** `walks`: 0-3 through a stride; else a step of `idle` (figures/people.ts). */
  walks?: number;
  stands?: number;
  /** On their knees, carrying with both hands up, or waving a handkerchief. */
  does?: 'kneels' | 'bears' | 'kerchief' | 'claps' | 'points' | 'hammers';
  keeps?: Kept;
  /** One of a crowd: a size smaller. */
  small?: boolean;
  /** Something else they wear or carry, and something they hold up. */
  with?: Dress;
  holds?: Held;
  on?: number;
};

/** Which of their drawings people get: 0 is the closest, 3 a mark. */
const sizeOf = (stage: Stage, small = false) =>
  Math.min(3, SIZES.filter((from) => stage.wide >= from).length + (small ? 1 : 0));
/** How far apart they stand so that nobody is drawn over another, m across the screen and down. */
export function roomOf(stage: Stage, small = false): readonly [number, number] {
  const [wide, tall] = ROOMS[sizeOf(stage, small)]!;
  return [wide * stage.wide, tall * stage.tall];
}

/** What the `n`th of them wears: its colors, and the character of its head. */
function dressOf(stage: Stage, who: ScenePerson, n: number): readonly [Paints, string] {
  const { shirts, legs = 0x86a8dc, hair, head = '@', hats = 0 } = LOOKS[who];
  const pick = <T>(list: readonly T[], tag: number) =>
    list[Math.floor(stage.dice(n, tag) * list.length)]!;
  const straw = stage.dice(n, 5) < hats;
  return [
    { paint: pick(shirts, 1), accent: legs, crown: straw ? STRAW : (hair ?? pick(HAIR, 3)) },
    straw ? 'O' : head,
  ];
}

/** Which of a drawing's facings to take for a way to head, and how to turn that (`artStamp`). */
export function facingOf(angle: number): readonly [facing: number, turn: number] {
  const eighth = EIGHTHS[(Math.round((angle * 4) / Math.PI) + 16) & 7]!;
  return [+eighth[0]!, +eighth[1]!];
}
/** A drawing's steps for a facing, or all of them if it has none. */
export const stepsOf = (drawings: readonly Art[], facing: number) => {
  if (drawings.length < FACINGS) return drawings;
  const each = drawings.length / FACINGS;
  return drawings.slice(facing * each, (facing + 1) * each);
};

/** One person, the `n`th of theirs, with their middle at a place in m, facing `angle`. */
export function person(
  stage: Stage,
  who: ScenePerson,
  n: number,
  x: number,
  y: number,
  angle: number,
  { walks, stands = 0, does: doing, keeps, small, with: also, holds, on = 0 }: Doing = {},
) {
  if (!stage.sees(x, y, stage.wide * 5)) return;
  const look = LOOKS[who];
  const size = sizeOf(stage, small);
  /** Up, down, and how far through a blow: each hammers in their own time. */
  const blow = (stage.time * BLOWS + stage.dice(n, 28)) % 1;
  const raised = blow < 0.6;
  const does = doing === 'hammers' ? (raised ? 'bears' : undefined) : doing;
  const [paints, crown] = dressOf(stage, who, n);
  const [facing, turn] = facingOf(angle);
  const step =
    walks ??
    (does === 'claps'
      ? CLAP[stage.beat(CLAPS, stage.dice(n, 29)) & 1]!
      : does === 'points'
        ? POINT
        : stands);
  // Whoever has a sack on their back has no hand free for a weapon.
  const armed =
    also === 'bundle' ? undefined : look.arms?.[Math.floor(stage.dice(n, 2) * look.arms.length)];
  const key = `${who}${size}${crown}/${facing}${turn}/${walks === undefined ? 's' : 'w'}${step}/${does}/${armed}/${also}`;
  const stamp = stage.stampOf(key, () => {
    const stays = walks === undefined;
    const body =
      does === 'kneels' || does === 'bears'
        ? DRESS[does]
        : look.robe
          ? DRESS.robe
          : ARTS[look.child ? (stays ? 'child-idle' : 'child') : stays ? 'idle' : 'adult'];
    const over = [
      ...(look.worn ?? []),
      ...(armed ? [armed] : []),
      ...(also ? [also] : []),
      ...(does === 'kerchief' ? [does] : []),
    ].map((name) => DRESS[name]);
    const pick = (drawings: readonly (readonly Art[])[]) => {
      const steps = stepsOf(drawings[size] ?? drawings.at(-1)!, size > 2 ? 0 : facing);
      return steps[step % steps.length]!;
    };
    // Upright, whichever way up the drawing will be.
    const head = crown === 'A' && turn & 2 ? 'V' : crown;
    const all = layered([pick(body), ...(size > 2 ? [] : over.map(pick))]);
    return artStamp(all.map(([glyphs, roles]) => [glyphs.replace('@', head), roles]), turn); // prettier-ignore
  });
  stage.stamp(stamp, x, y, paints, { on });
  const held = holds ?? look.held;
  if (held && size < 3) {
    const steps = DRESS[held][size]!;
    const at = (stage.beat(held === 'torch' ? 7 : 3, stage.dice(n, 4)) & 0xffff) % steps.length;
    stage.art(`${held}${size}/${at}`, steps[at]!, x, y, held === 'flag' ? FLAG : paints, {
      on,
      bare: true,
    });
  }
  if (doing === 'hammers' && size < 3)
    hammer(stage, x, y, angle, raised, blow > 0.6 && blow < 0.75, on);
  if (keeps && size < 3) keep(stage, keeps, n, size, x, y, angle, on);
  if (held === 'torch') stage.glow(x, y - stage.tall * 2, 14, 0xff9a3a, 0.35 + 0.05 * Math.sin(stage.time * 9 + n)); // prettier-ignore
}

/** Puts what someone at a place has where they have it. */
function keep(
  stage: Stage,
  what: Kept,
  n: number,
  size: number,
  x: number,
  y: number,
  angle: number,
  on: number,
) {
  // An umbrella hides their head, but leaves their feet to be seen.
  if (what === 'umbrella') return parasol(stage, n, x, y - stage.tall, on);
  if (what === 'candle') return candle(stage, n, size, x, y, angle, on);
  const plan = KEPT[what][size ? 1 : 0];
  const wide = plan.glyphs[0]!.length;
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const [ahead, down] = what === 'basket' ? [0, 0] : what === 'desk' ? [0, 1 - plan.glyphs.length] : handsOf(size, angle); // prettier-ignore
  sprite(stage, plan, col + ahead - (wide >> 1), row + down, on);
}
/** How many characters across and down from someone's head their hands are. */
const handsOf = (size: number, angle: number): readonly [number, number] => {
  const across = Math.cos(angle) * (size ? 2 : 3);
  return [Math.round(across), Math.round(Math.sin(angle) * 1.4)];
};

/** A lit candle in someone's hands: its flame, and a little light round it. */
function candle(
  stage: Stage,
  n: number,
  size: number,
  x: number,
  y: number,
  angle: number,
  on: number,
) {
  // prettier-ignore
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const [ahead, down] = handsOf(size, angle);
  const lick = stage.dice(n, 900 + (stage.beat(5, stage.dice(n, 35)) & 255));
  stage.set(col + ahead, row + down - 1, lick < 0.6 ? '*' : '^', mix(0xffc050, 0xfff4c8, lick), on | On.lit); // prettier-ignore
  stage.set(col + ahead, row + down, 'i', 0xf4e6c8, on | On.lit);
  stage.glow(x + ahead * stage.wide, y, stage.wide * 7, 0xffa040, 0.34 + 0.1 * lick);
}

/** A hammer up over their hands, or down with a spark. */
function hammer(
  stage: Stage,
  x: number,
  y: number,
  angle: number,
  up: boolean,
  hit: boolean,
  on: number,
) {
  // prettier-ignore
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const [ahead, down] = handsOf(0, angle);
  if (up) sprite(stage, KEPT.hammer[0], col + ahead, row + down - 1, on);
  else if (hit) {
    stage.set(col + ahead, row + down, '*', 0xfff0b0, on | On.lit);
    stage.set(col + ahead + 1, row + down - 1, "'", 0xffc860, on | On.lit);
  } else sprite(stage, KEPT.hammer[0], col + ahead, row + down, on);
}

/** How someone in the thick of a crowd holds their shoulders and arms, left and right. */
export type Shoulders = '##' | '()' | '/#' | '#\\' | '\\/';
/** Someone in the thick of a crowd: a head between two shoulders, three characters in a row. */
export function bust(
  stage: Stage,
  who: ScenePerson,
  n: number,
  col: number,
  row: number,
  shoulders: Shoulders,
  on = 0,
) {
  if (row < 0 || row >= stage.rows || col < -1 || col > stage.cols) return;
  const [{ paint, crown = 0 }, head] = dressOf(stage, who, n);
  const over = BUSTS[who];
  // Even so their arms go up.
  const glyphs =
    over && shoulders !== '\\/' ? over : shoulders[0]! + (over?.[1] ?? head) + shoulders[1]!;
  stage.set(col - 1, row, glyphs[0]!, over ? crown : mix(paint, 0xffffff, 0.12), on);
  stage.set(col, row, glyphs[1]!, crown, on);
  stage.set(col + 1, row, glyphs[2]!, over ? crown : mix(paint, 0, 0.22), on);
}
/** Whose headdress hides their shoulders. */
const BUSTS: Partial<Record<ScenePerson, string>> = { nun: '<O>', graduate: '[#]' };
