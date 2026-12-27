/** The boats round the barge, from straight above: those who tow it, and those who come along. */
import { placeOn, seated, type Pose } from '../../scenes/crafts';
import { leanOf, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { round } from '../round';
import { RAINCOATS, raincoatsOf, UMBRELLAS, umbrellasOf, type FestiveWeather } from '../weather';
import { AFLOAT, BANDS, floating, FLAME, GOLD, WHITE, within } from './glim';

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
  private wide = 0;
  private tall = 0;

  private shape(stage: Stage, key: string, angle: number, plan: () => Plan): readonly Dot[] {
    const { wide, tall } = stage;
    const same = Math.abs(wide - this.wide) + Math.abs(tall - this.tall) < 1e-4;
    if (!same) [this.wide, this.tall] = [wide, tall];
    if (!same || this.shapes.size > 3000) this.shapes.clear();
    const name = `${key}/${Math.round(angle * 100)}`;
    const known = this.shapes.get(name);
    if (known) return known;
    const { length, width, lee, hull, load } = plan();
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
  private launch(
    stage: Stage,
    key: string,
    lies: Pose,
    { length, width }: { length: number; width: number },
    plan: () => Plan,
  ): Pose {
    const pose = seated(stage, lies, [length, width]);
    const { wide, tall } = stage;
    const from = seated(stage, { ...pose, x: 0, y: 0 }, [length, width]);
    const on = floating(stage);
    const [left, top] = [Math.round((pose.x - from.x) / wide), Math.round((pose.y - from.y) / tall)]; // prettier-ignore
    for (const [col, row, glyph, ink] of this.shape(stage, key, pose.angle, plan))
      stage.set(left + col, top + row, glyph, ink, glyph === ' ' ? AFLOAT : on);
    return pose;
  }

  /**
   * A long, slender boat with a lamp at its bow, and paddlers in pairs all down it who pull as one,
   * in the shirts of their `file` and so many ranks ahead of the barge.
   */
  voyador(
    stage: Stage,
    lies: Pose,
    file: number,
    rank: number,
    since: number,
    weather: FestiveWeather,
  ) {
    // prettier-ignore
    if (!stage.sees(lies.x, lies.y, LONG.length)) return;
    const up = isUp(since);
    const team = up ? WHITE : TEAMS[file % TEAMS.length]!;
    const { length, width } = LONG;
    const close = within(stage, 0.5);
    const coats = up ? 0 : coatsOf(file * 31 + rank * 7, weather);
    const { stand } = stage;
    const key = stand ? 'hull' : `v${file % TEAMS.length}${+up}${coats}`;
    const pose = this.launch(stage, key, lies, LONG, () => (stand ? { ...LONG, lee: [0.7, 0.5], hull: bare } : close ? crewed(stage, team, up, coats) : filed(stage, team, coats))); // prettier-ignore
    const lamp = placeOn(pose, length / 2 - 0.3, 0);
    if (stand) stand.relief.at(...lamp).dot(0.9, '*', FLAME, AFLOAT);
    else stage.mark(...lamp, '*', FLAME, AFLOAT);
    const stroke = strokeAt(stage.time * (greets(since) ? 1.5 : 1), rank);
    if (stand)
      stand.crew(stand.relief, pose, { from: -length * 0.4, to: length * 0.36, pairs: true, shirts: [TEAMS[file % TEAMS.length]!], up, coats, bands: true, lean: Math.cos(stroke * 2 * Math.PI) }); // prettier-ignore
    if (!within(stage, 1.3)) return;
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

  /** One of the small boats that come along: who paddles it, and the candles they hold. */
  small(stage: Stage, lies: Pose, n: number, glim: number, since: number, weather: FestiveWeather) {
    const kind: Kind = n % 3 === 1 ? 'dugout' : 'banca';
    const { length } = KINDS[kind];
    if (!stage.sees(lies.x, lies.y, length)) return;
    const flare = flareOf(since);
    const paint = HULLS[n % HULLS.length]!;
    /** They flicker by their color alone, each on its own. */
    const flame = (i: number) => mix(0xffb040, FLAME, Math.min(1, stage.dice(n * 8 + i, stage.beat(3, n * 0.37 + i * 0.21) & 255) + flare)); // prettier-ignore
    if (stage.wide * 2.6 > length) {
      // A flame on the water, with a hull behind it if there is room for one.
      if (stage.wide * 1.2 < length) stage.mark(...placeOn(lies, -length / 3, 0), '=', paint, floating(stage)); // prettier-ignore
      stage.mark(lies.x, lies.y, '*', flame(0), floating(stage));
      return;
    }
    const greeted = isUp(since);
    const crew = n % TEAMS.length;
    const { stand } = stage;
    const key = `${kind}${n % HULLS.length}${crew}${stand ? 'hull' : +greeted}`;
    const pose = this.launch(stage, key, lies, KINDS[kind], () => laden(stage, kind, paint, crew, greeted, !!stand)); // prettier-ignore
    if (stand) {
      const shirts = [TEAMS[crew]!, TEAMS[(crew + 1) % TEAMS.length]!];
      stand.crew(stand.relief, pose, { from: -length * 0.24, to: length * 0.2, pairs: false, shirts, up: greeted, coats: 0, bands: false }); // prettier-ignore
    }
    // All of them once it is dark, and one or two by day.
    // In the rain but one, behind a hand or in a glass.
    const lit = Math.max(1, Math.round((3 + (n % 3)) * (0.2 + 0.8 * glim) * (1 - 0.85 * weather.cover))); // prettier-ignore
    for (let i = 0; i < lit; i++) {
      const side = i ? (i & 1 ? 1 : -1) : 0;
      const u = i ? length * (0.28 - 0.17 * i) : length / 2 - 0.4;
      const [x, y] = placeOn(pose, u, side * (KINDS[kind].width / 2 + 0.25));
      if (stand) stand.relief.at(x, y).dot(1, '*', flame(i), AFLOAT);
      else stage.mark(x, y, '*', flame(i), AFLOAT);
    }
    if (!weather.cover) return;
    // Whoever comes along sits under an umbrella, one at the stern and in some boats one ahead.
    for (const [i, u] of [-0.24, 0.2].entries())
      if (stage.dice(n * 2 + i, 151) < umbrellasOf(i ? 0.35 : 0.85, weather)) {
        const [x, y] = placeOn(pose, u * length, 0);
        if (stand) stand.shade(stand.relief, x, y, UMBRELLAS[(n * 3 + i) % 8]!);
        else round(stage, n * 3 + i, x, y, AFLOAT);
      }
    if (stage.dice(n, 152) < 0.45 * weather.gale) bails(stage, pose, n, length);
  }
}

/** Somebody bails the boat out: a splash over its side, once in so many s. */
const BAILS = 1.9;
function bails(stage: Stage, pose: Pose, n: number, length: number) {
  const turn = (stage.time / BAILS + n * 0.37) % 1;
  if (turn > 0.5) return;
  const side = n & 1 ? 1 : -1;
  const off = Math.max(1, reachOf(stage, pose.angle)) * (1 + 1.6 * turn);
  for (const k of [-1, 0, 1]) stage.mark(...placeOn(pose, -length * 0.1 + k * (0.3 + turn) * stage.wide * 1.4, side * off), turn < 0.25 ? "'" : '.', FOAM, AFLOAT); // prettier-ignore
}

/** Which of a long boat's crew have raincoats on: nobody, every other one, or all; one boat after the other. */
function coatsOf(own: number, weather: FestiveWeather) {
  if (!weather.cover) return 0;
  const share = 1.25 * raincoatsOf(weather) + 0.15 * weather.cover;
  const dice = ((own * 0.618) % 1) * 0.85;
  return share > dice + 0.3 ? 2 : share > dice ? 1 : 0;
}
const COAT: Ink = RAINCOATS[0]!;

/** How far a character reaches across the way something heads, m. */
const reachOf = ({ wide, tall }: Stage, angle: number) =>
  Math.abs(Math.sin(angle)) * wide + Math.abs(Math.cos(angle)) * tall;

/** The shirts of the paddlers, a color for each group; here each file of boats is one. */
const TEAMS: readonly Ink[] = [0x6cc4ff, 0x86dc7c, 0xffd21f, 0xfff6dc, 0xff7448, 0xff9ac4, 0xb8a4ff]; // prettier-ignore
const LONG = { length: 12, width: 1.6, pairs: 10 };
/** One with nobody in it: they sit up in it (festive/stand/crews.ts). */
const bare = (u: number, v: number) =>
  isLong(u, v) ? (['=', Math.abs(v) > LONG.width * 0.3 ? WOOD : mix(WOOD, 0, 0.35)] as const) : undefined; // prettier-ignore
const isLong = (u: number, v: number) =>
  Math.abs(v) < (LONG.width / 2) * (1.05 - Math.abs((2 * u) / LONG.length) ** 5);
/** From some way off it is a file of heads. */
const filed = (stage: Stage, team: Ink, coats: number): Plan => {
  const broad = Math.max(LONG.width, reachOf(stage, 0.8) * 0.95);
  const each = Math.max(1, stage.wide);
  return {
    ...LONG,
    lee: [0.8, within(stage, 1.3) ? 1.3 : 0.4],
    hull: (u, v) =>
      Math.abs(u) < LONG.length / 2 && Math.abs(v) < broad / 2
        ? [Math.floor(u / each + 64) & 1 ? '@' : '0', coats && (coats > 1 || Math.floor(u / each / 2 + 64) & 1) ? mix(team, COAT, 0.45) : team] // prettier-ignore
        : undefined,
  };
};
/** From close by they sit in it two and two. */
const crewed = (stage: Stage, team: Ink, up: boolean, coats: number): Plan => ({
  ...LONG,
  lee: [0.7, 0.5],
  hull: (u, v) => (isLong(u, v) ? ['=', WOOD] : undefined),
  load(put) {
    const pitch = Math.max((LONG.length * 0.8) / (LONG.pairs - 1), stage.wide * 3);
    const count = Math.floor((LONG.length - 1.6) / pitch) + 1;
    for (let i = 0; i < count; i++)
      for (const v of stage.tall < LONG.width / 2 ? [-0.42, 0.42] : [0]) {
        const u = (i - (count - 1) / 2) * pitch - 0.3;
        // Bent forward under a hood, thin enough to see the team's color through it.
        const coat = coats && (coats > 1 || (i + +(v > 0)) & 1);
        const shirt = coat ? mix(team, COAT, 0.4) : team;
        put(u, v, up ? '\\' : coat ? '(' : '8', shirt, -1);
        put(u, v, up ? '/' : coat ? ')' : '8', mix(shirt, 0, 0.22), 1);
        put(u, v, coat ? 'o' : '@', coat ? COAT : BANDS[(i * 2 + +(v > 0)) % BANDS.length]!);
      }
  },
});

/** What a small boat is painted. */
const HULLS: readonly Ink[] = [0xc89858, 0xb06a34, 0xe0cda0, 0xa87840];
type Kind = 'banca' | 'dugout';
const KINDS: Readonly<Record<Kind, { length: number; width: number }>> = {
  banca: { length: 6, width: 1.1 },
  dugout: { length: 4.5, width: 1 },
};
/** How far a banca's floats are from its middle, m. */
const FLOATS = 1.9;

const laden = (
  stage: Stage,
  kind: Kind,
  paint: Ink,
  crew: number,
  greeted: boolean,
  bare = false,
): Plan => {
  const { length, width } = KINDS[kind];
  const close = within(stage, 0.5);
  const broad = Math.max(width, reachOf(stage, 0.8) * 0.95);
  return {
    ...{ length, width },
    lee: [0.8, 0.9],
    hull(u, v) {
      const share = Math.abs((2 * u) / length);
      const out = Math.abs(v) / ((broad / 2) * (1.08 - share ** 4));
      return out > 1 || share > 1 ? undefined : ['#', paint];
    },
    load(put) {
      if (kind === 'banca' && close)
        for (const side of [-1, 1]) {
          for (let u = -2.2; u <= 2.2; u += stage.wide * 0.7) put(u, side * FLOATS, '-', 0xa88440);
          for (const u of [-1.4, 1.4]) put(u, side * 1.2, '|', 0x7a5a2c);
        }
      if (bare) return;
      for (const i of [0, 1]) {
        const u = (i - 0.5) * length * 0.34 - 0.4;
        const shirt = TEAMS[(crew + i) % TEAMS.length]!;
        if (close) {
          put(u, 0, greeted ? '\\' : '8', mix(shirt, 0xffffff, 0.12), -1);
          put(u, 0, greeted ? '/' : '8', mix(shirt, 0, 0.22), 1);
        }
        put(u, 0, close ? '@' : greeted ? '*' : '0', close ? HAIR : shirt);
      }
    },
  };
};

/** What the candles in a boat shed on the water. */
export const candleLight = (glim: number, since: number, { cover }: FestiveWeather) => {
  const flare = flareOf(since);
  return [5 + 4 * flare, 0.6 * (0.4 + 0.6 * glim) * (1 - 0.45 * cover) + 0.8 * flare] as const;
};
