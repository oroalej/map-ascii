/**
 * The people of a scene: the map's own figures (drawings/figures/people.ts), dressed for their time
 * and place (dress.ts). They are as large as anyone else on the map, from however far one looks, and
 * at last a mark each, which has nothing left to tell but the color of a shirt.
 */
import type { ScenePerson } from '@atlas/shared';
import { TINY } from '../characters';
import {
  ARTS,
  artStamp,
  FACINGS,
  type Figure,
  layered,
  type Art,
  type Walks,
} from '../drawings/stamps';
import { FLAP_PASSING } from '../life/people';
import { DRESS, type Dress } from './dress';
import { leanOf, mix, On, scaleOf, type Ink, type Paints, type Stage } from './stage';

/** Which of its facings a drawing takes for each eighth of a turn, and how turned (drawings/movers/facing.ts). */
const EIGHTHS = ['00', '23', '12', '22', '02', '21', '10', '20'];
/** How many characters one of each size takes with room round them, across the screen and down. */
const ROOMS = [
  [7, 4],
  [6, 4],
  [4, 2],
  [2, 1],
] as const;
/** The size that is a mark: nothing worn or carried shows, but a light. */
const MARK = 3;
/**
 * The size where a character is as tall as shoulders are broad: whoever heads to a side has all of
 * them in one row, or a crowd of them would fall apart into its strokes.
 */
const FLAT = 2;

/** The map's drawings of people, and those of the scenes. */
const DRAWN = { ...ARTS, ...DRESS };
/** What someone has on them besides their clothes: some of it is the map's own. */
export type Carried = Dress | 'basket' | 'candle' | 'umbrella';
type Drawn = Carried | 'adult' | 'child' | 'idle' | 'child-idle';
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
  /** What they have with them if they carry nothing else. */
  with?: Carried;
  child?: true;
};
const STEEL = 0xd5dbe5,
  STRAW = 0xe0b04a;
export const SKIN = 0xe69e70;
const LOOKS: Readonly<Record<ScenePerson, Look>> = {
  villager: { shirts: [0xd98a4a, 0xc9b27a, 0xb5653f, 0xa8a05a], legs: 0xb07a52, hats: 0.2 },
  settler: { shirts: [0xf0e4c8, 0xc8543e, 0x6f8fc8, 0xb8925c, 0x8aa86a], legs: 0x7a6a5a, hair: 0xb88a5a, head: 'O' }, // prettier-ignore
  conquistador: { shirts: [0xc8ced8, 0xb9c1cf], legs: 0xd0483a, hair: STEEL, head: 'O', arms: ['lance', 'lance', 'rifle'] }, // prettier-ignore
  friar: { shirts: [0xa8713f, 0x9a6a42], hair: 0xd9a06a, head: '0', robe: true },
  priest: { shirts: [0xf4f0e6], legs: 0x5a5a66, robe: true },
  bishop: { shirts: [0xb06adf], hair: 0xffe9a8, head: '8', robe: true, with: 'crozier' },
  nun: { shirts: [0x6f86d0], hair: 0xf5f7ff, robe: true, worn: ['cornette'] },
  student: { shirts: [0xf2f4f8], legs: 0x5f86d0 },
  guard: { shirts: [0x6f86c8], legs: 0xc8ced8, hair: 0x8fa0d8, head: 'O', worn: ['rifle'] },
  guerrilla: { shirts: [0xb59a6a, 0x9fae72, 0xc7b48a], legs: 0x8a7a58, hair: STRAW, head: 'O', worn: ['rifle'] }, // prettier-ignore
  'soldier-japanese': { shirts: [0xc2ad68], legs: 0xa08f58, hair: 0xd8c47c, head: 'O', worn: ['rifle'] }, // prettier-ignore
  worker: { shirts: [0xffa040, 0xd9c08a, 0xd98a4a], legs: 0x86a8dc, hair: STRAW, head: 'O' },
  porter: { shirts: [0xc9b27a, 0xb5653f, 0xa8a05a], legs: STRAW, with: 'loads' },
  pilgrim: { shirts: [0xd8ccb4, 0xe8c060, 0xf0a0b8, 0x8ec5f0, 0xd89a6a, 0xc8a8f0, 0xb8d090], legs: 0x86a8dc, hats: 0.12 }, // prettier-ignore
  // Barefoot, a cloth round the head.
  voyador: { shirts: [0xf2c23a, 0xf5d870, 0xe8553f, 0xffffff], legs: SKIN, hair: 0xff6a50 },
  townsfolk: {
    shirts: [0xffffff, 0xe8604a, 0x5f9ae0, 0xf2d24a, 0x6fc07a, 0xf08fb0, 0xc9a07a, 0x9a8fe0],
    legs: 0x86a8dc,
    hats: 0.08,
  },
  child: {
    shirts: [0xffffff, 0xf2d24a, 0xf08fb0, 0x6fc07a],
    legs: 0x86a8dc,
    head: 'o',
    child: true,
  },
  mourner: { shirts: [0xf2d24a, 0xf2d24a, 0xf5e08a, 0xf2f4f8, 0x8a90a0], legs: 0x5a6070 },
  stranger: { shirts: [0x767d8e], legs: 0x5a6070, hair: 0x565c6a },
  teacher: { shirts: [0xf6f8fc, 0xeef2f8], legs: 0xc9d2e2 },
  musician: { shirts: [0xf4f6fa], legs: 0x5f7fe0, hair: 0x7f9cff, head: 'O' },
  'soldier-american': { shirts: [0x5c86e0, 0x5278d0], legs: 0xc8ae70, hair: 0xd8b878, worn: ['brim', 'rifle'] }, // prettier-ignore
  marcher: { shirts: [0xf4f6fa, 0xf2d24a, 0x6fb0f0, 0xf08fb0, 0x7fcf8a], legs: 0x86a8dc, hair: 0xffffff, head: '0' }, // prettier-ignore
};
const HAIR = [0x86665a, 0x6a524a, 0x9a7458];

/** How far what someone holds lights the ground, m, and how strongly. */
const LIGHTS: Partial<Record<Carried, readonly [reach: number, strength: number]>> = {
  torch: [6, 0.5],
  candle: [2.6, 0.36],
};
/** What moves by itself as it is held, so many times a second. */
const STIRS: Partial<Record<Carried, number>> = { flag: 3, torch: 7, pennant: 2.5 };

/** Steps of `idle` (figures/people.ts) with the hands apart, together, held out, and drawn back. */
const CLAP = [10, 4],
  POINT = 9,
  BLOW = [3, 4] as const;
/** How often they clap, and swing a hammer, a second. */
const CLAPS = 5,
  BLOWS = 1.7;

/** What they are doing: a drawing of theirs, and which of its steps. */
export type Doing = {
  /** `walks`: 0-3 through a stride; else a step of `idle` (figures/people.ts). */
  walks?: number;
  stands?: number;
  /** On their knees, waving a handkerchief, and so on. */
  does?: 'kneels' | 'kerchief' | 'claps' | 'points' | 'hammers';
  with?: Carried;
  /** They are close to something, and keep no ground clear round them. */
  bare?: boolean;
  /** A raincoat of a color over all they wear. */
  coat?: Ink;
  on?: number;
};

/** Whether whoever is on foot, and animals, are too small to be drawn. */
export const isGone = ({ wide }: Pick<Stage, 'wide'>) => wide > TINY.foot;
/** Which of their drawings people get: 0 is the closest, `MARK` the last. */
const sizeOf = (stage: Stage) => Math.min(MARK, scaleOf(stage));
/** Whether each of them is a mark. */
export const isMark = (stage: Stage) => sizeOf(stage) === MARK;
/** How far apart they stand so that nobody is drawn over another, m across the screen and down. */
export function roomOf(stage: Stage): readonly [number, number] {
  const [wide, tall] = ROOMS[sizeOf(stage)]!;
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

/** Someone who heads to a side, in one row: no shoulders above and below their head, but beside it. */
const flattened = (drawing: Art): Art =>
  drawing.map(([glyphs, roles], row) => {
    const middle = glyphs.length >> 1;
    const own = row === drawing.length >> 1 && glyphs[middle] === '@';
    const put = (text: string, by: string, as: string) =>
      [...text]
        .map((at, col) => {
          if (own) return Math.abs(col - middle) === 1 && glyphs[col] === ' ' ? as : at;
          return col === middle && 'pld'.includes(roles[col]!) ? by : at;
        })
        .join('');
    return [put(glyphs, ' ', '8'), put(roles, ' ', 'p')] as const;
  });

const figures = new Map<string, Figure>();
/** Somebody of one of the sizes, all the ways that they face, for the map to draw. */
function figureOf(
  key: string,
  size: number,
  drawn: (facing: number) => Art,
  walks: Figure['walks'],
) {
  let figure = figures.get(key);
  if (!figure) {
    const all = Array.from({ length: FACINGS }, (_, facing) => drawn(facing));
    figures.set(key, (figure = { key: `stage:${key}`, sizes: Array<Art[]>(size + 1).fill(all), walks })); // prettier-ignore
  }
  return figure;
}

/** Whether whoever is on this ground is seen over roofs too. */
const isHigh = ({ aloft }: Stage, on: number) => aloft || !on || !!(on & On.roofs);

/**
 * Has the map draw something that goes along with whoever walks, between its characters. It says if it
 * can't; then that belongs on the stage.
 */
export function glides(
  stage: Stage,
  who: string,
  x: number,
  y: number,
  drawing: Art,
  { paint, accent = paint, crown = paint }: Paints,
  on = 0,
  /** Which row of it is seen last of all, from its middle: what covers that has all of them under it. */
  rise = 0,
  /** Somebody's body, whose hands and feet go by themselves. */
  walks?: Walks,
): boolean {
  const { walkers } = stage;
  if (!walkers?.takes) return false;
  const key = drawing.map((row) => row.join()).join('|');
  const own = walks ? `${key}/${walks.leans?.way}/${walks.leans?.head.join()}` : key;
  let figure = figures.get(own);
  if (!figure) figures.set(own, (figure = { key: `stage:${key}`, sizes: [[drawing]], walks }));
  walkers.add(who, { x, y, angle: 0, figure, colors: [paint, accent, crown], high: isHigh(stage, on), lit: !!(on & On.lit), rise }); // prettier-ignore
  leaves(stage, `stage:${key}`, drawing, x, y, on);
  return true;
}
/** Leaves the room of something blank, for the map to draw it there. */
export const leaves = (stage: Stage, key: string, drawing: Art, x: number, y: number, on = 0, turn = 0) => // prettier-ignore
  stage.stamp(stage.stampOf(`${key}/${turn}`, () => artStamp(drawing, turn)), x, y, { paint: 0 }, { on, bare: true, blank: true }); // prettier-ignore
/** A character that goes along with whoever `who` tells: the map draws it if it can, or else it is on the stage. */
export function alongside(
  stage: Stage,
  who: string | undefined,
  x: number,
  y: number,
  glyph: string,
  ink: Ink,
  on = 0,
) {
  const role = on & On.lit ? 'G' : 'p';
  if (
    who === undefined ||
    !stage.sees(x, y, stage.wide) ||
    !glides(stage, who, x, y, [[glyph, role]], { paint: ink }, on)
  )
    // prettier-ignore
    stage.mark(x, y, glyph, ink, on);
}
/** Something longer than that from one place to another, `glyph` all along or as it leans. */
export function rod(
  stage: Stage,
  who: string | undefined,
  [ax, ay]: readonly [number, number],
  [bx, by]: readonly [number, number],
  ink: Ink,
  { glyph = leanOf(bx - ax, by - ay), on = 0 }: { glyph?: string; on?: number } = {},
) {
  const [dx, dy] = [bx - ax, by - ay];
  const steps = Math.max(1, Math.round(Math.max(Math.abs(dx) / stage.wide, Math.abs(dy) / stage.tall))); // prettier-ignore
  for (let i = 0; i <= steps; i++)
    alongside(stage, who && `${who}/${i}`, ax + (dx * i) / steps, ay + (dy * i) / steps, glyph, ink, on); // prettier-ignore
}

/** One person, the `n`th of theirs, with their middle at a place in m, facing `angle`. */
export function person(
  stage: Stage,
  who: ScenePerson,
  n: number,
  x: number,
  y: number,
  angle: number,
  { walks, stands = 0, does, with: carried = LOOKS[who].with, bare, coat, on = 0 }: Doing = {},
) {
  if (isGone(stage) || !stage.sees(x, y, stage.wide * 5)) return;
  const size = sizeOf(stage);
  // The map may draw whoever is on their way between its characters; or else they take turns at four steps.
  const slides = walks !== undefined && !!stage.walkers?.takes;
  const light = carried && LIGHTS[carried];
  if (light) {
    const [reach, strength] = light;
    stage.glow(x + Math.cos(angle) * 0.6, y + Math.sin(angle) * 0.6, reach, 0xff9a3a, strength + 0.05 * Math.sin(stage.time * 9 + n)); // prettier-ignore
  }
  // All one sees of whoever is under it, as on the map.
  if (carried === 'umbrella' && size < MARK) return parasol(stage, n, x, y, on, slides ? `${who}${n}` : undefined); // prettier-ignore
  const [own, head] = dressOf(stage, who, n);
  const paints = coat ? { paint: coat, accent: coat, crown: mix(coat, 0, 0.3) } : own;
  if (size === MARK)
    return stage.whole(x, y, () => {
      const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
      const goes = slides && glides(stage, `${who}${n}`, x, y, SINGLE, paints, on);
      mark(stage, col, row, goes ? undefined : paints.paint, on);
      if (light) flame(stage, n, col + (Math.cos(angle) < 0 ? -1 : 1), row, on);
    });

  const look = LOOKS[who];
  const [facing, turn] = facingOf(angle);
  /** Drawn back, down, or down with a spark: each hammers in their own time. */
  const swing = (stage.time * BLOWS + stage.dice(n, 28)) % 1;
  const blow = swing < 0.6 ? 0 : swing < 0.75 ? 2 : 1;
  const step =
    (slides ? FLAP_PASSING : walks) ??
    (does === 'claps'
      ? CLAP[stage.beat(CLAPS, stage.dice(n, 29)) & 1]!
      : does === 'points'
        ? POINT
        : does === 'hammers'
          ? BLOW[blow && 1]
          : stands);
  const body: Drawn =
    does === 'kneels'
      ? does
      : look.robe
        ? 'robe'
        : walks === undefined
          ? look.child ? 'child-idle' : 'idle' // prettier-ignore
          : look.child ? 'child' : 'adult'; // prettier-ignore
  /** What goes over that, and which step of it: some have their own. */
  const over: (readonly [Carried, number])[] = (look.worn ?? []).map((name) => [name, step]);
  // Whoever has a sack on their back has no hand free for a weapon.
  if (look.arms && carried !== 'bundle')
    over.push([look.arms[Math.floor(stage.dice(n, 2) * look.arms.length)]!, step]);
  if (carried) {
    const stirs = STIRS[carried];
    over.push([carried, stirs ? stage.beat(stirs, stage.dice(n, 4)) % 3 : step]);
  }
  if (does === 'kerchief') over.push([does, step]);
  if (does === 'hammers') over.push(['hammer', blow]);

  const looks = `${size}${head}/${body}${step}/${over.join()}`;
  const drawn = (facing: number) => {
    const pick = ([name, at]: readonly [Drawn, number]) => {
      const drawings = (DRAWN as Record<Drawn, readonly (readonly Art[])[]>)[name];
      const steps = stepsOf(drawings[size] ?? drawings.at(-1)!, facing);
      const drawing = steps[at % steps.length]!;
      return size === FLAT && !facing ? flattened(drawing) : drawing;
    };
    return layered([
      pick([body, step]).map(([glyphs, roles]) => [glyphs.replace('@', head), roles] as const),
      ...over.map(pick),
    ]);
  };
  const stamp = stage.stampOf(`${looks}/${facing}${turn}`, () => artStamp(drawn(facing), turn));
  if (slides) {
    // A robe hides their feet, and whoever has something with them has no hand free.
    const gait = !look.robe && { child: !!look.child, busy: over.length > 0 };
    const figure = figureOf(looks, size, drawn, gait);
    const { paint, accent = paint, crown = paint } = paints;
    stage.walkers!.add(`${who}${n}`, { x, y, angle, figure, colors: [paint, accent, crown], high: isHigh(stage, on), lit: !!(on & On.lit) }); // prettier-ignore
  }
  // Shoulder to shoulder nobody blots out who is beside them.
  stage.whole(x, y, () =>
    stage.stamp(stamp, x, y, paints, { on, bare, spares: size === FLAT, blank: slides }),
  );
}

/** Someone from so far that they are a character, the ground clear round them unless others are there. */
function mark(stage: Stage, col: number, row: number, ink: Ink | undefined, on: number) {
  for (let down = -1; down <= 1; down++)
    for (let along = -1; along <= 1; along++)
      if (stage.isFree(col + along, row + down)) stage.clear(col + along, row + down, on);
  // The map itself draws whoever walks.
  if (ink !== undefined) stage.set(col, row, 'o', ink, on);
}
const SINGLE: Art = [['o', 'p']];

/** A flame of a character, that licks. */
export function flame(stage: Stage, n: number, col: number, row: number, on = 0) {
  const lick = stage.dice(n, 900 + (stage.beat(6, stage.dice(n, 35)) & 255));
  stage.set(col, row, lick < 0.6 ? '*' : '^', mix(0xffb040, 0xfff2c0, lick), on | On.lit);
}

const PARASOLS: readonly Ink[] = [0xf4d8a0, 0xe88a7a, 0x8fc8e8, 0xf0eadc, 0xb0d890, 0xd8a8e0];
/** The `n`th of them, as large as an umbrella on the map, over whoever is at a place; `who`, if they walk. */
export function parasol(stage: Stage, n: number, x: number, y: number, on = 0, who?: string) {
  const size = sizeOf(stage);
  if (size === MARK) return;
  const paint = PARASOLS[Math.floor(stage.dice(n, 26) * PARASOLS.length)]!;
  const steps = ARTS.umbrella[size]!;
  // It turns a little on its shoulder.
  const step = stage.beat(0.4, stage.dice(n, 27)) % steps.length;
  if (who !== undefined && glides(stage, who, x, y, steps[step]!, { paint }, on)) return;
  stage.whole(x, y, () => stage.art(`umbrella${size}/${step}`, steps[step]!, x, y, { paint }, { on, bare: true })); // prettier-ignore
}

/** How someone in the thick of a crowd holds their shoulders and arms, left and right. */
export type Shoulders = '##' | '()' | '#)' | '/#' | '#\\' | '\\/' | '#/' | '\\#';
/**
 * Someone in the thick of a crowd: a head between two shoulders, three characters in a row, and their
 * arms in the row above once they are up; and from further off only a mark, which is brighter then.
 */
export function bust(
  stage: Stage,
  who: ScenePerson,
  n: number,
  col: number,
  row: number,
  shoulders: Shoulders,
  on = 0,
  /** Where they are if they walk, m: then they go on evenly, and hold their arms still. */
  walks?: readonly [x: number, y: number],
) {
  if (isGone(stage) || row < 0 || row >= stage.rows || col < -1 || col > stage.cols) return;
  const [{ paint, crown = 0 }, head] = dressOf(stage, who, n);
  const up = shoulders === '\\/' || shoulders === '#/' || shoulders === '\\#';
  const over = up ? undefined : BUSTS[who];
  const glyphs = over ?? `8${BUSTS[who]?.[1] ?? head}8`;
  const [x, y] = walks ?? [(col + 0.5) * stage.wide, (row + 0.5) * stage.tall];
  stage.whole((col + 0.5) * stage.wide, (row + 0.5) * stage.tall, () => {
    const goes = walks && glides(stage, `${who}${n}`, x, y, isMark(stage) ? SINGLE : [[glyphs, over ? 'ccc' : 'lcd']], { paint, crown }, on); // prettier-ignore
    if (isMark(stage))
      return mark(stage, col, row, goes ? undefined : up ? mix(paint, 0xffffff, 0.6) : paint, on);
    if (goes) return;
    stage.set(col - 1, row, glyphs[0]!, over ? crown : mix(paint, 0xffffff, 0.12), on);
    stage.set(col, row, glyphs[1]!, crown, on);
    stage.set(col + 1, row, glyphs[2]!, over ? crown : mix(paint, 0, 0.22), on);
  });
  if (!up || isMark(stage)) return;
  // An arm goes on from its shoulder, ahead of them, where it hides nobody.
  for (const [side, arm] of [[-1, shoulders[0]], [1, shoulders[1]]] as const) // prettier-ignore
    if (arm !== '#' && stage.isFree(col + side, row - 1))
      alongside(stage, walks && `${who}${n}/${arm}`, x + side * stage.wide, y - stage.tall, arm!, mix(paint, side < 0 ? 0xffffff : 0, 0.15), on); // prettier-ignore
}
/** Whose headdress hides their shoulders. */
const BUSTS: Partial<Record<ScenePerson, string>> = { nun: '<O>' };
