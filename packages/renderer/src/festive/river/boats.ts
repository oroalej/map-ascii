/** The boats round the barge, from straight above: those who tow it, and those who come along. */
import { placeOn, seated, type Pose } from '../../scenes/crafts';
import { leanOf, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { AFLOAT, bulb, floating, EMBER, FLAME, GOLD, WHITE, within } from './glim';

const WOOD: Ink = 0x9a5c28,
  HAIR: Ink = 0xb8805c,
  FOAM: Ink = 0xbfe2ff,
  WAVE: Ink = 0x3f7fc8;

/** All paddle to one drum: how long a stroke takes, s, there as in what is heard of it. */
export const STROKE = 1.4;
/** How far through its stroke a paddle is: it is in the water during the first part of it. */
export const strokeAt = (time: number, rank = 0) => (((time / STROKE - rank * 0.05) % 1) + 1) % 1;
const PULLS = 0.45;

/** How long whoever is greeted salutes, and with their paddles up at first, s. */
const SALUTE = 6,
  RAISED = 3;
export const greets = (since: number) => since >= 0 && since < SALUTE;
const flareOf = (since: number) => (greets(since) ? 1 - since / SALUTE : 0);
/** Up and down, but slowly enough to be seen as that. */
const isUp = (since: number) =>
  greets(since) && since < RAISED && Math.floor(since * 2.5) % 2 === 0;

/** Two crests that open behind a hull `half` m broad to a side, for `long` m, from `u` m on it. */
export function wake(
  stage: Stage,
  pose: Pose,
  u: number,
  half: number,
  long: number,
  opens = 0.32,
) {
  if (!stage.sees(pose.x, pose.y, long * 2)) return;
  const { wide, tall } = stage;
  const [cos, sin] = [Math.abs(Math.cos(pose.angle)), Math.abs(Math.sin(pose.angle))];
  const step = 1 / Math.max(cos / wide, sin / tall);
  const beat = stage.beat(3);
  for (const side of [-1, 1]) {
    const lean = pose.angle - side * Math.atan(opens);
    const glyph = leanOf(Math.cos(lean), Math.sin(lean));
    for (let back = 0; back < long; back += step) {
      const old = back / long;
      const [x, y] = placeOn(pose, u - back, side * (half + back * opens));
      const [col, row] = [Math.floor(x / wide), Math.floor(y / tall)];
      if (stage.grain(col, row, 30 + beat) < old * 0.75) continue;
      stage.set(col, row, old < 0.55 ? glyph : '~', mix(FOAM, WAVE, 0.25 + old * 0.75), On.water);
    }
  }
}

/** A character of a boat, so many columns and rows from its middle. */
type Dot = readonly [col: number, row: number, glyph: string, ink: Ink];
type Put = (u: number, v: number, glyph: string, ink: Ink, more?: number) => void;
type Plan = {
  length: number;
  width: number;
  /** How much still, dark water there is round it, m: it stands apart from all else that floats. */
  lee: readonly [ahead: number, beside: number];
  /** What its hull is made of `u` m ahead of its middle and `v` m aside. */
  hull: (u: number, v: number) => readonly [string, Ink] | undefined;
  /** What is on it: `more` columns beside the place. */
  load?: (put: Put) => void;
};

/** The boats as they look from here: each kind is worked out once for every way it may head. */
export class Shipyard {
  private readonly shapes = new Map<string, readonly Dot[]>();
  private scale = '';

  private shape(stage: Stage, key: string, angle: number, plan: Plan): readonly Dot[] {
    const { wide, tall } = stage;
    const scale = `${wide.toFixed(4)}/${tall.toFixed(4)}`;
    if (scale !== this.scale || this.shapes.size > 3000) this.shapes.clear();
    this.scale = scale;
    const name = `${key}/${angle.toFixed(2)}`;
    const known = this.shapes.get(name);
    if (known) return known;
    const { length, width, lee, hull, load } = plan;
    // With its middle where `seated` puts it: on a character, or between two of them.
    const at = seated(stage, { x: 0, y: 0, angle }, [length, width]);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const [long, broad] = [length / 2 + lee[0], width / 2 + lee[1]];
    const reach = Math.hypot(long, broad);
    const dots = new Map<number, Dot>();
    const set = (col: number, row: number, glyph: string, ink: Ink) =>
      dots.set(row * 4096 + col, [col, row, glyph, ink]);
    for (let row = Math.floor((at.y - reach) / tall); row <= (at.y + reach) / tall; row++)
      for (let col = Math.floor((at.x - reach) / wide); col <= (at.x + reach) / wide; col++) {
        const [dx, dy] = [(col + 0.5) * wide - at.x, (row + 0.5) * tall - at.y];
        const [u, v] = [dx * cos + dy * sin, dy * cos - dx * sin];
        const dot = hull(u, v);
        if (dot) set(col, row, ...dot);
        else if ((u / long) ** 4 + (v / broad) ** 4 < 1) set(col, row, ' ', 0);
      }
    load?.((u, v, glyph, ink, more = 0) => {
      const [x, y] = placeOn(at, u, v);
      set(Math.floor(x / wide) + more, Math.floor(y / tall), glyph, ink);
    });
    const made = [...dots.values()];
    this.shapes.set(name, made);
    return made;
  }

  /** Draws one, and says where its middle has come to lie. */
  private launch(stage: Stage, key: string, lies: Pose, plan: Plan): Pose {
    const pose = seated(stage, lies, [plan.length, plan.width]);
    const { wide, tall } = stage;
    const from = seated(stage, { ...pose, x: 0, y: 0 }, [plan.length, plan.width]);
    const on = floating(stage);
    const [left, top] = [Math.round((pose.x - from.x) / wide), Math.round((pose.y - from.y) / tall)]; // prettier-ignore
    for (const [col, row, glyph, ink] of this.shape(stage, key, pose.angle, plan))
      stage.set(left + col, top + row, glyph, ink, glyph === ' ' ? AFLOAT : on);
    return pose;
  }

  /**
   * A long, slender boat with a lamp at its bow, and paddlers in pairs all down it who pull as one,
   * so many `ranks` ahead of the barge.
   */
  voyador(stage: Stage, lies: Pose, n: number, rank: number, since: number) {
    if (!stage.sees(lies.x, lies.y, LONG.length)) return;
    const up = isUp(since);
    const team = up ? WHITE : TEAMS[n % TEAMS.length]!;
    const { length, width } = LONG;
    const close = within(stage, 0.5);
    const key = `v${n % TEAMS.length}${+up}`;
    const pose = this.launch(stage, key, lies, close ? crewed(stage, team, up) : filed(stage, team)); // prettier-ignore
    stage.mark(...placeOn(pose, length / 2 - 0.3, 0), '*', FLAME, AFLOAT);
    if (!within(stage, 1.3)) return;
    const stroke = strokeAt(stage.time * (greets(since) ? 1.5 : 1), rank);
    const pulls = stroke < PULLS;
    if (!close && !up && stroke > 0.25) return;
    // They reach ahead, pull aft, and swing back over the water.
    const lean = 0.65 * Math.cos(stroke * 2 * Math.PI);
    const pitch = Math.max((length * 0.8) / (LONG.pairs - 1), stage.wide * (close ? 3 : 2));
    const count = Math.floor((length - 1.6) / pitch) + 1;
    const off = width / 2 + Math.max(0.7, reachOf(stage, pose.angle) * 0.9);
    for (let i = 0; i < count; i++)
      for (const side of [-1, 1]) {
        const u = (i - (count - 1) / 2) * pitch - 0.3;
        if (!close) {
          // All that shows of the paddles is the water they throw up, both sides at once.
          stage.mark(...placeOn(pose, u - stroke * 1.5, side * off), up ? '*' : "'", up ? GOLD : FOAM, AFLOAT); // prettier-ignore
          continue;
        }
        const reach = up ? 0.8 : 1.5;
        const blade = placeOn(pose, u + Math.sin(lean) * reach, side * (width * 0.5 + Math.cos(lean) * reach)); // prettier-ignore
        if (!up) stage.line(placeOn(pose, u, side * width * 0.5), blade, pulls ? 0xe2bb82 : 0x8a6838, { on: On.water }); // prettier-ignore
        if (up || pulls) stage.mark(...blade, up ? '*' : stroke < 0.2 ? 'o' : "'", up ? WHITE : FOAM, AFLOAT); // prettier-ignore
      }
  }

  /** One of the small boats: a hull with a lantern at its bow, flowers along it, and who paddles it. */
  small(stage: Stage, lies: Pose, n: number, glim: number, since: number) {
    const kind = smallOf(n);
    const { length, width, band } = KINDS[kind];
    if (!stage.sees(lies.x, lies.y, length)) return;
    const flare = flareOf(since);
    const lamp = mix(LANTERNS[n % LANTERNS.length]!, FLAME, 0.2 * glim + 0.6 * flare);
    const paint = HULLS[n % HULLS.length]!;
    if (stage.wide * 2.6 > length) {
      // A lantern on the water, with a hull behind it if there is room for one.
      if (stage.wide * 1.2 < length) stage.mark(...placeOn(lies, -length / 3, 0), '=', paint, floating(stage)); // prettier-ignore
      stage.mark(lies.x, lies.y, band ? '#' : '*', lamp, floating(stage));
      return;
    }
    const greeted = isUp(since);
    const close = within(stage, 0.5);
    const crew = n % TEAMS.length;
    const plan = laden(stage, kind, paint, crew, greeted);
    const pose = this.launch(stage, `${kind}${n % HULLS.length}${crew}${+greeted}`, lies, plan);
    // Paper lanterns on a string over it.
    if (close || band)
      for (let i = 0; i < 5; i++) bulb(stage, ...placeOn(pose, (i / 4 - 0.5) * length * 0.86, band ? (i & 1 ? 1 : -1) * width * 0.42 : 0), n + i, 0.5 + flare, AFLOAT); // prettier-ignore
    stage.mark(...placeOn(pose, length / 2 - 0.4, 0), '*', lamp, AFLOAT);
  }

  /** Those who watch over it all: a rubber boat, orange, with a lamp that goes on and off slowly. */
  rescue(stage: Stage, lies: Pose, n: number) {
    if (!stage.sees(lies.x, lies.y, RAFT.length)) return;
    const on = stage.beat(1.1, n / 5) & 1;
    const lamp: Ink = n & 1 ? 0xff5a4a : 0x5aa8ff;
    if (stage.wide * 2.2 > RAFT.length) {
      stage.mark(lies.x, lies.y, on ? '*' : 'o', on ? lamp : ORANGE, AFLOAT);
      return;
    }
    const pose = this.launch(stage, 'raft', lies, RAFT);
    stage.mark(...placeOn(pose, -RAFT.length / 2 + 0.4, 0), on ? '*' : '.', on ? lamp : EMBER, AFLOAT); // prettier-ignore
  }
}

/** How far a character reaches across the way something heads, m. */
const reachOf = ({ wide, tall }: Stage, angle: number) =>
  Math.abs(Math.sin(angle)) * wide + Math.abs(Math.cos(angle)) * tall;

/** What the paddlers of a boat wear, the same for all of a file of boats: yellow, white and red. */
const TEAMS: readonly Ink[] = [0xffd21f, 0xfff6dc, 0xff7448];
const LONG = { length: 12, width: 1.6, pairs: 10 };
const isLong = (u: number, v: number) =>
  Math.abs(v) < (LONG.width / 2) * (1.05 - Math.abs((2 * u) / LONG.length) ** 5);
/** From some way off it is a file of heads. */
const filed = (stage: Stage, team: Ink): Plan => {
  const broad = Math.max(LONG.width, reachOf(stage, 0.8) * 0.95);
  const each = Math.max(1, stage.wide);
  return {
    ...LONG,
    lee: [0.8, within(stage, 1.3) ? 1.3 : 0.4],
    hull: (u, v) =>
      Math.abs(u) < LONG.length / 2 && Math.abs(v) < broad / 2
        ? [Math.floor(u / each + 64) & 1 ? '@' : '0', team]
        : undefined,
  };
};
/** From close by they sit in it two and two. */
const crewed = (stage: Stage, team: Ink, up: boolean): Plan => ({
  ...LONG,
  lee: [0.7, 0.5],
  hull: (u, v) => (isLong(u, v) ? ['=', WOOD] : undefined),
  load(put) {
    const pitch = Math.max((LONG.length * 0.8) / (LONG.pairs - 1), stage.wide * 3);
    const count = Math.floor((LONG.length - 1.6) / pitch) + 1;
    for (let i = 0; i < count; i++)
      for (const v of stage.tall < LONG.width / 2 ? [-0.42, 0.42] : [0]) {
        const u = (i - (count - 1) / 2) * pitch - 0.3;
        put(u, v, up ? '\\' : '#', team, -1);
        put(u, v, up ? '/' : '#', mix(team, 0, 0.22), 1);
        put(u, v, '@', HAIR);
      }
  },
});

/** What a small boat is painted, and its paper lanterns. */
const HULLS: readonly Ink[] = [0xc89858, 0xb06a34, 0xe0cda0, 0xa87840];
const LANTERNS: readonly Ink[] = [0xffc640, 0xff9a5c, 0xfff0b8];
type Kind = 'banca' | 'dugout' | 'sail' | 'band';
const KINDS: Readonly<Record<Kind, { length: number; width: number; heads: number; band?: true }>> =
  {
    banca: { length: 6, width: 1.1, heads: 2 },
    dugout: { length: 4.5, width: 1, heads: 2 },
    sail: { length: 5, width: 2, heads: 0 },
    band: { length: 9, width: 3.2, heads: 5, band: true },
  };
/** How far a banca's floats are from its middle, m. */
const FLOATS = 1.9;
/** Which of those that follow it carry who sings and plays: a few, the first close behind the barge. */
const SINGERS: ReadonlySet<number> = new Set([4, 16, 31, 55, 88]);
export const sings = (n: number) => SINGERS.has(n);
const smallOf = (n: number): Kind =>
  sings(n) ? 'band' : n % 11 === 3 ? 'sail' : n % 3 === 1 ? 'dugout' : 'banca';

const laden = (stage: Stage, kind: Kind, paint: Ink, crew: number, greeted: boolean): Plan => {
  const { length, width, heads, band } = KINDS[kind];
  const close = within(stage, 0.5);
  const across = reachOf(stage, 0.8) * 0.95;
  const broad = Math.max(width, across);
  return {
    ...{ length, width },
    lee: [0.8, 0.9],
    hull(u, v) {
      const share = Math.abs((2 * u) / length);
      const out = Math.abs(v) / ((broad / 2) * (1.08 - share ** 4));
      if (out > 1 || share > 1) return undefined;
      if (kind === 'sail' && Math.abs(u) < 1.6) return ['#', Math.round(v * 1.3) & 1 ? 0xffb8d0 : 0xf4e6c4]; // prettier-ignore
      if (band) return out > 0.6 ? ['%', Math.round(u * 1.5) & 1 ? 0xff6fa8 : WHITE] : ['=', WOOD];
      // Flowers along both its sides.
      if (close && out > 0.55) return ['*', Math.round(u * 2) & 1 ? 0xff6fa8 : WHITE];
      return ['#', paint];
    },
    load(put) {
      if (kind === 'banca' && close)
        for (const side of [-1, 1]) {
          for (let u = -2.2; u <= 2.2; u += stage.wide * 0.7) put(u, side * FLOATS, '-', 0xa88440);
          for (const u of [-1.4, 1.4]) put(u, side * 1.2, '|', 0x7a5a2c);
        }
      for (let i = 0; i < heads; i++)
        for (const v of band ? [-0.6, 0.6] : [0]) {
          const u = (i - (heads - 1) / 2) * (band ? 1.5 : length * 0.34) - 0.4;
          const shirt = band ? 0xffffff : TEAMS[(crew + i) % TEAMS.length]!;
          if (close) {
            put(u, v, greeted ? '\\' : '(', shirt, -1);
            put(u, v, greeted ? '/' : ')', shirt, 1);
          }
          put(u, v, close ? '@' : greeted ? '*' : '0', close ? HAIR : shirt);
        }
    },
  };
};

const ORANGE: Ink = 0xff7a2c;
const RAFT: Plan = {
  ...{ length: 5, width: 2.6 },
  lee: [0.8, 0.8],
  hull(u, v) {
    const out = (u / 2.5) ** 4 + (v / 1.3) ** 4;
    return out > 1.1 ? undefined : out > 0.25 ? ['O', ORANGE] : [' ', 0];
  },
  load(put) {
    for (const u of [-1, 0.9]) put(u, 0, '@', 0xffd21f);
  },
};

/** The light of a boat's lantern on the water, or of all those of a greater one. */
export const lanternLight = (n: number | undefined, glim: number, since: number) => {
  const flare = flareOf(since);
  const [reach, strength] = n !== undefined && sings(n) ? [8, 1.1] : [5, 0.85];
  return [reach + 4 * flare, strength * (0.4 + 0.6 * glim) + 0.8 * flare] as const;
};
