/**
 * Who is among the graves, and what they have brought: each family round its own, from above heads and
 * shoulders in a small ring; awnings, mats and food; whoever comes and goes along the alley; the priest
 * who blesses the graves; and at the gate those who sell candles and flowers.
 */
import { sample } from '../../life/random';
import type { WindNow } from '../../life/wind';
import { parasol, person } from '../../scenes/people';
import { mix, On, type Ink, type Plan, type Stage } from '../../scenes/stage';
import { along, alleyOf, type Alley } from './alley';
import { groundOf, type Field } from './field';
import type { Place, Yard } from './ground';
import type { Hour } from './hours';

/** From where on each is only a mark, and until where they are drawn as large as on the map, m a character. */
const MARK = 0.9,
  CLOSE = 0.36;
/** From how far up people are still seen, and what they brought. */
const SEEN = 3.6;
export const THINGS = 1.8;
/** And only every other family. */
const FEW = 1.3;
/** And from where on what is behind them would drown them, so that they have the ground to themselves. */
const ROOM = 1.25;

const SHIRTS: readonly Ink[] = [0xf6f4ec, 0xf6f4ec, 0x86b0f2, 0xee6a5a, 0x92d6a4, 0xf2cc58];
const HAIR: Ink = 0xa07c62,
  SKIN: Ink = 0xe6a274,
  STRAW: Ink = 0xd8b46a;
export const PETALS: readonly Ink[] = [0xffffff, 0xffd23e, 0xff5148, 0xc88cf2, 0xff8fb4];
const CLOTHS: readonly Ink[] = [0x3f82ee, 0x3f82ee, 0xf0903a, 0x3fae78, 0xe8e6dc];
const LAMP: Ink = 0xffdca0;
/** Whoever is there has a light along: in so many steps of it (`Field.stepAt`) at least. */
const OWN = 8;

/** Where on the stage, what hour, and who prays: all of these need it. */
export type Scene = {
  stage: Stage;
  field: Field;
  hour: Hour;
  wind: WindNow;
  /** Where they show, by the yard they are in (`groundOf`). */
  on: number;
  /** 0-1: how deep whoever is there bows, after a click. */
  prays: (x: number, y: number) => number;
};
/** All of that but the yard. */
export type Around = Omit<Scene, 'on'>;
type Doing = {
  child?: boolean;
  bowed?: boolean;
  kneels?: boolean;
  angle?: number;
  ink?: Ink;
  /** 0-1: how much light of a prayer is on them. */
  shines?: number;
};

/** One of them. */
export function soul(
  { stage, field, hour, on }: Scene,
  x: number,
  y: number,
  own: number,
  { child, bowed, kneels, angle = 0, ink, shines = 0 }: Doing = {},
) {
  const { wide, tall, time } = stage;
  // They shift from one foot to the other.
  const px = x + 0.17 * Math.sin(time * 0.7 + own);
  if (!stage.sees(px, y, 1)) return;
  if (wide < CLOSE)
    return person(stage, child ? 'child' : 'townsfolk', own, px, y, angle, { on: on & ~On.lit, ...(kneels && { does: 'kneels' }) }); // prettier-ignore
  const lit = (color: Ink) =>
    mix(field.shade(color, Math.max(OWN, field.stepAt(stage, px, y)), hour), mix(color, 0xffe2b0, 0.4), shines); // prettier-ignore
  const shirt = lit(ink ?? SHIRTS[own % SHIRTS.length]!);
  const [col, row] = [Math.floor(px / wide), Math.floor(y / tall)];
  if (wide >= MARK) return stage.set(col, row, child ? 'c' : 'o', shirt, on);
  const hair = lit(bowed ? HAIR : mix(HAIR, SKIN, 0.4));
  // Nothing of the graves shows between their arms.
  for (const side of child ? [1] : [-2, 2]) stage.clear(col + side, row);
  stage.set(col - 1, row, child ? '(' : bowed ? '(' : '#', shirt, on);
  stage.set(col, row, bowed || child ? 'o' : '@', hair, on);
  if (!child) stage.set(col + 1, row, bowed ? ')' : '#', shirt, on);
}

/** An awning, dark along its ridge's far side. */
const awning = (cloth: Ink): Plan => ({
  glyphs: ['##########', '==========', '##########', '%%%%%%%%%%'],
  parts: ['llllllllll', 'rrrrrrrrrr', 'cccccccccc', 'dddddddddd'],
  inks: { l: mix(cloth, 0xffffff, 0.25), r: mix(cloth, 0xffffff, 0.6), c: cloth, d: mix(cloth, 0, 0.3) }, // prettier-ignore
});
const MAT: Plan = {
  glyphs: ['::::::::', '::::::::', '::::::::'],
  parts: ['mmmmmmmm', 'mmmmmmmm', 'mmmmmmmm'],
  inks: { m: STRAW },
};

const AWNINGS = CLOTHS.map(awning);

/** What each looks like by how light it is, kept until the night is darker or lighter. */
const shown = new WeakMap<Plan, { night: number; by: Plan[] }>();
/** Something as large as it is, in the light of the place. */
function thing(
  { stage, field, hour, on }: Scene,
  plan: Plan,
  x: number,
  y: number,
  size: readonly [number, number],
  angle: number,
) {
  let known = shown.get(plan);
  if (known?.night !== hour.night) shown.set(plan, (known = { night: hour.night, by: [] }));
  const step = Math.max(OWN, field.stepAt(stage, x, y));
  const lit = (known.by[step] ??= {
    ...plan,
    inks: Object.fromEntries(Object.entries(plan.inks).map(([part, ink]) => [part, field.shade(ink, step, hour)])), // prettier-ignore
  });
  stage.plan(lit, x, y, size, angle, on);
}

/** Bare ground round a group, `half` m to both sides of a place and from `from` to `to` below it. */
function clears(
  { stage, on }: Scene,
  [x, y]: Place,
  [dx, dy]: Place,
  half: number,
  from: number,
  to: number,
) {
  const { wide, tall } = stage;
  const reach = Math.hypot(half, Math.max(to, -from));
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      const [px, py] = [(col + 0.5) * wide - x, (row + 0.5) * tall - y];
      const out = py * dx - px * dy;
      if (Math.abs(px * dx + py * dy) < half && out > from && out < to) stage.clear(col, row, on);
    }
}

/** Every family of a yard that is there at this hour. */
function families(scene: Scene, yard: Yard) {
  const { stage, field, hour, on, prays } = scene;
  const { wide, tall, time } = stage;
  if (wide > THINGS) return;
  const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
  const day = hour.night < 0.3;
  const there = yard.sites.filter((n) => {
    const grave = yard.graves[n]!;
    return stage.sees(ox + grave.x, oy + grave.y, 5) && comes(grave, hour) && isShown(grave.own, wide); // prettier-ignore
  });
  // Before any of them is there, all have their room: from the foot of the grave on.
  if (yard.each === 1 && wide < ROOM)
    for (const n of there) {
      const { x, y, dx, dy, own } = yard.graves[n]!;
      const sits = ['camps', 'eats', 'plays'].includes(doingOf(own, hour));
      clears(scene, [ox + x, oy + y], [dx, dy], Math.max(2.6, 5 * wide), 0.55 * tall, sits ? Math.max(4.9, 4 * tall) : Math.max(2.9, 2.6 * tall)); // prettier-ignore
    }
  // Whoever stands further down the screen stands over the others.
  for (const n of there) {
    const grave = yard.graves[n]!;
    const [x, y] = [ox + grave.x, oy + grave.y];
    const { own, dx, dy } = grave;
    const at = (a: number, o: number) => [x + dx * a - dy * o, y + dy * a + dx * o] as const;
    const angle = Math.atan2(dy, dx);
    const doing = doingOf(own, hour);
    const deep = prays(x, y);
    // Near enough to each other to be a family, and apart enough to be told from each other.
    const a = Math.max(0.85, (wide >= MARK ? 1.05 : 3.1) * wide),
      o = Math.max(0.75, tall * 0.98);
    if (doing === 'paints' || doing === 'sweeps') {
      cleans(scene, at, own, doing === 'paints');
      continue;
    }
    if (doing === 'camps') {
      if (!day) stage.glow(...at(0, 1.6), 3.2, LAMP, 0.34 * hour.night);
      thing(scene, AWNINGS[own % AWNINGS.length]!, ...at(0, 3.1), [3.4, 2.4], angle);
      for (let k = 0; k < 2 + (own % 2); k++) soul(scene, ...at((k - 1) * a * 1.15, 1.5), own + 7 * k, { bowed: k === 1 || deep > 0, shines: deep }); // prettier-ignore
      continue;
    }
    if (doing === 'eats' || doing === 'plays') {
      // They sit round a mat with what they brought to eat; now and then with a guitar.
      const [mx, my] = at(0, 1.2 + o * 1.5);
      thing(scene, MAT, mx, my, [2.2, Math.max(1.2, tall * 1.1)], angle);
      for (const [glyph, ink, off] of [['0', 0xf0eee4, -0.5], ['o', 0xf0a850, 0.2], ['*', 0x8fd070, 0.7]] as const) // prettier-ignore
        if (wide < 0.8 || off < 0) stage.mark(mx + dx * off, my + dy * off, glyph, field.lit(stage, ink, mx, my, hour), on); // prettier-ignore
      soul(scene, ...at(-a * 1.4, 1.2 + o * 1.5), own, { bowed: true, shines: deep });
      soul(scene, ...at(a * 1.4, 1.2 + o * 1.5), own + 5, { bowed: deep > 0, shines: deep });
      soul(scene, ...at(0, 1.2 + o * 2.6), own + 9, { child: !!(own & 2), shines: deep });
      if (doing === 'plays' && wide < 0.8) {
        const [gx, gy] = at(a * 1.4, 1.2 + o * 2.4);
        const strums = Math.floor(time * 3 + own) & 1;
        stage.mark(gx, gy, '8', field.lit(stage, 0xd8843a, gx, gy, hour), on);
        stage.mark(gx - wide, gy, strums ? '=' : '-', field.lit(stage, 0xb87038, gx, gy, hour), on); // prettier-ignore
      }
      continue;
    }
    // Round the grave: at its foot, and to both sides of it.
    const many = 2 + (own % 3);
    const kneels = doing === 'kneels';
    const places: Place[] = [[0, 1.2 + o * 0.6], [-a, 1.0 + o * 0.35], [a, 1.0 + o * 0.35], [a * 1.6, 0.1]]; // prettier-ignore
    for (let k = 0; k < many; k++) {
      const [px, py] = at(places[k]![0], places[k]![1]);
      const child = k === many - 1 && many > 2 && !!(own & 8);
      // The head sinks now and then, and stays down in a prayer.
      const bowed = deep > 0 || Math.sin(time * 0.23 + own + k) > -0.2;
      if (day && k === 0 && own % 3 === 0 && wide < MARK) parasol(stage, own, px, py, on & ~On.lit);
      else soul(scene, px, py, own + 7 * k, { child, bowed, kneels: (kneels || deep > 0) && k < 2, angle: angle - Math.PI / 2, shines: deep }); // prettier-ignore
    }
    if (own % 7 === 0) gathersWax(scene, yard, n, ox, oy);
  }
}

/** Whether a family is drawn at a scale, m a character: from farther up only every other one. */
export const isShown = (own: number, wide: number) => wide <= FEW || (wide <= THINGS && !(own & 1));
/** Whether anybody is at the stands: they pack up for the small hours. */
export const sells = ({ minutes, night }: Hour) => minutes >= 5 * 60 || night <= 0.5;
/** Whether a family is there: more of them where more candles are. */
export const comes = ({ own, warm }: Yard['graves'][number], { folk }: Hour) =>
  sample(own, 11, 631) < folk * (0.4 + 0.85 * warm);
/** How far from a grave's middle its family is, m, on the side where its row has room. */
export const SITE = 1.4;
/** What they are doing there. */
export function doingOf(own: number, { eve, night }: Hour) {
  const kind = sample(own, 21, 631);
  if (eve && kind < 0.6) return kind < 0.4 ? 'paints' : 'sweeps';
  // In the shade by day, for the night a roof over the mats.
  if (kind > (night < 0.3 ? 0.8 : 0.7)) return 'camps';
  if (kind > 0.46 && kind < 0.62) return own % 3 ? 'eats' : 'plays';
  return kind < 0.2 ? 'kneels' : 'stands';
}

/** On the eve: one paints the tomb white with a bucket beside them, or sweeps round it. */
function cleans(
  scene: Scene,
  at: (a: number, o: number) => readonly [number, number],
  own: number,
  paints: boolean,
) {
  const { stage, field, hour, on } = scene;
  const { wide, time } = stage;
  const turn = Math.floor(time * 1.7 + own) & 1;
  const side = Math.max(1.1, 3 * wide);
  soul(scene, ...at(side, 0.2), own, { bowed: true });
  if (own & 1) soul(scene, ...at(-side, 0.6), own + 5);
  const [bx, by] = at(side - Math.max(0.5, 2 * wide), turn ? 0.3 : -0.3);
  if (paints) {
    stage.mark(bx, by, turn ? '=' : '-', field.lit(stage, 0xffffff, bx, by, hour), on);
    if (wide < MARK) stage.mark(...at(side, 1.3), 'u', field.lit(stage, 0xc8d4dc, bx, by, hour), on); // prettier-ignore
    return;
  }
  stage.mark(bx, by, turn ? '/' : '\\', field.lit(stage, STRAW, bx, by, hour), on);
  if (wide < MARK) stage.mark(...at(side - 1.6, 0.9), turn ? ',' : "'", field.lit(stage, 0x9a8a60, bx, by, hour), on); // prettier-ignore
}

/** How long a child is about it, s, and at one grave. */
const WAX = { ball: 48, stay: 2.4 };
/** A child goes from grave to grave for the wax that has run down, and rolls it into a ball. */
function gathersWax(scene: Scene, yard: Yard, n: number, ox: number, oy: number) {
  const { stage, field, hour, on } = scene;
  if (stage.wide >= MARK) return;
  const { own } = yard.graves[n]!;
  const turn = stage.time / WAX.stay + own;
  const next = (k: number) => {
    // Graves lie in the order of their numbers, not of their places: those close by are looked for.
    const near = yard.near(n);
    return yard.graves[near[Math.abs(Math.floor(k)) % near.length]!]!;
  };
  const [from, to] = [next(turn), next(turn + 1)];
  const gone = Math.max(0, (turn % 1) * 2 - 1);
  const x = ox + from.x + (to.x - from.x) * gone + 0.3,
    y = oy + from.y + (to.y - from.y) * gone + 1.3;
  soul(scene, x, y, own + 1, { child: true });
  const size = ((stage.time + own) % WAX.ball) / WAX.ball;
  stage.mark(x + 2 * stage.wide, y, size < 0.25 ? '.' : size < 0.5 ? 'o' : size < 0.8 ? '0' : '@', field.lit(stage, 0xfff0c4, x, y, hour), on); // prettier-ignore
}

/** How far apart those on their way are, m, and how fast they walk, m/s. */
const GOERS = { apart: 3.4, pace: 0.75 };
/** Visitors on their way in with flowers, and out without. */
function goers(scene: Scene, yard: Yard, alley: Alley) {
  const { stage, field, hour, on } = scene;
  const { wide } = stage;
  if (wide > SEEN) return;
  const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
  const lap = 2 * alley.length;
  const count = Math.floor((lap / GOERS.apart) * Math.min(1, hour.folk * 1.1));
  for (let k = 0; k < count; k++) {
    const own = yard.own + k * 131;
    const pace = GOERS.pace * (0.8 + 0.4 * sample(own, 1, 651));
    const gone = (stage.time * pace + sample(k, yard.own, 652) * lap) % lap;
    const back = gone > alley.length;
    const side = 0.5 + 1.1 * sample(own, 2, 651);
    const { x, y, dx, dy } = along(alley, back ? lap - gone : gone, back ? -side : side);
    const [px, py] = [ox + x, oy + y];
    if (!stage.sees(px, py, 3)) continue;
    const ahead = back ? -1 : 1;
    if (wide > THINGS) {
      if (k & 1) soul(scene, px, py, own);
      continue;
    }
    if (hour.night < 0.3 && own % 4 === 0 && wide < MARK) parasol(stage, own, px, py, on & ~On.lit);
    else soul(scene, px, py, own, { angle: Math.atan2(dy * ahead, dx * ahead) });
    if (back || own % 5 > 2) continue;
    const reach = wide < MARK ? 2 * wide : wide;
    stage.mark(px + reach * (dx < 0 ? -1 : 1), py, own & 1 ? '%' : '@', field.lit(stage, PETALS[own % PETALS.length]!, px, py, hour), on); // prettier-ignore
  }
}

/** How fast the priest goes, m/s, and between which hours, minutes past midnight. */
const PRIEST = { pace: 0.4, hours: [[8 * 60, 11 * 60], [15 * 60, 19.5 * 60]] } as const; // prettier-ignore
export const blesses = ({ eve, minutes }: Hour) =>
  !eve && PRIEST.hours.some(([from, to]) => minutes >= from && minutes < to);
/** Where the priest is on the alley now. */
export function priestAt({ time }: Pick<Stage, 'time'>, { length }: Alley) {
  const lap = 2 * (length - 12);
  const gone = (time * PRIEST.pace) % lap;
  return { gone: 6 + Math.min(gone, lap - gone), ahead: gone < lap / 2 ? 1 : -1 };
}

/** A cross and two candles go before the priest, who sprinkles the graves; a few pray behind them. */
function blessing(scene: Scene, yard: Yard, alley: Alley) {
  const { stage, hour, on } = scene;
  const { wide, time } = stage;
  if (wide > THINGS || !blesses(hour)) return;
  const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
  const { gone, ahead } = priestAt(stage, alley);
  const step = Math.max(1.5, 1.2 * stage.tall, wide < MARK ? 2.4 * wide : 0);
  const aside = Math.max(0.8, wide >= MARK ? 1.1 * wide : 3.1 * wide);
  const put = (behind: number, side: number) => {
    const { x, y, dx, dy } = along(alley, gone - ahead * behind * step, side * aside);
    return [ox + x, oy + y, Math.atan2(dy * ahead, dx * ahead)] as const;
  };
  for (let k = 9; k >= 0; k--) {
    const [x, y, angle] = put(2.4 + Math.floor(k / 2), (k & 1 ? 0.5 : -0.5) + 0.3 * (sample(k, 3, 653) - 0.5)); // prettier-ignore
    soul(scene, x, y, yard.own + k * 17, { bowed: true, angle });
    if (k % 3 === 0) stage.mark(x + 2 * wide, y, "'", 0xffc35a, on);
  }
  const [x, y, angle] = put(1, 0);
  stage.glow(x, y, 4.5, 0xffc070, 0.3 + 0.3 * hour.night);
  soul(scene, x, y, yard.own, { ink: 0xffffff, angle });
  if (wide < MARK && wide >= CLOSE) stage.mark(x, y + stage.tall, '"', 0xb478f0, on);
  for (const side of [-1, 1]) {
    const [cx, cy] = put(-0.2, side);
    soul(scene, cx, cy, yard.own + side, { ink: 0xffffff, child: true, angle });
    stage.mark(cx, cy - stage.tall, '*', 0xffd070, on);
  }
  const [kx, ky] = put(-1.2, 0);
  soul(scene, kx, ky, yard.own + 3, { ink: 0xffffff, angle });
  stage.mark(kx, ky - stage.tall, '+', 0xffe08a, on);
  // Holy water falls over the graves to one side, and then to the other.
  const turn = time / 3.4;
  const thrown = turn % 1;
  if (thrown > 0.5) return;
  const side = Math.floor(turn) & 1 ? 1 : -1;
  for (let k = 0; k < 7; k++) {
    const far = (1.4 + 7 * thrown) * (0.75 + 0.35 * sample(k, Math.floor(turn), 654));
    const way = angle + (side * Math.PI) / 2 + (k - 3) * 0.16;
    stage.mark(x + Math.cos(way) * far, y + Math.sin(way) * far, k & 1 ? "'" : '.', 0xc4ecff, on); // prettier-ignore
  }
}

/** The stands: how far apart and from the middle of the alley, and how large, m. */
const STANDS = { count: 8, first: 5, apart: 4.6, aside: 3.4, size: [4, 2.7] } as const;
const STAND: Plan = {
  glyphs: ['========', '%@%&%@%&', "'*''*''*"],
  parts: ['tttttttt', 'wyrvpwyr', 'cccccccc'],
  inks: {
    t: 0xe8604a,
    w: 0xffffff,
    y: 0xffd23e,
    r: 0xff5148,
    v: 0xc88cf2,
    p: 0xff8fb4,
    c: 0xffd070,
  },
};
export type Stand = { x: number; y: number; own: number };
/** Where on a yard the stands are, in its meters. */
export function standsOf(yard: Yard, alley: Alley): Stand[] {
  const count = Math.min(STANDS.count, 2 * Math.floor(alley.length / 14));
  return Array.from({ length: count }, (_, k) => {
    const side = k & 1 ? 1 : -1;
    const at = along(alley, STANDS.first + (k >> 1) * STANDS.apart, side * STANDS.aside);
    return { x: at.x, y: at.y, own: yard.own + k * 37 };
  });
}

/** Candles and flowers in buckets, by the light of a bulb at night. */
function stands(scene: Scene, yard: Yard, alley: Alley) {
  const { stage, hour, on } = scene;
  const { wide, tall } = stage;
  if (wide > THINGS || !sells(hour)) return;
  const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
  for (const { x, y, own } of standsOf(yard, alley)) {
    const [px, py] = [ox + x, oy + y];
    if (!stage.sees(px, py, 4)) continue;
    clears(scene, [px, py], [1, 0], STANDS.size[0] / 2 + 1.5 * wide, -STANDS.size[1] / 2 - tall, STANDS.size[1] / 2 + 2 * tall); // prettier-ignore
    stage.glow(px, py, 4.6, LAMP, 0.5 * hour.night);
    const lit = Object.fromEntries(Object.entries(STAND.inks).map(([part, ink]) => [part, mix(ink, 0x402810, 0.25 * hour.night)])); // prettier-ignore
    // Level, whichever way the alley runs: turned, its rows would fall apart.
    stage.plan({ ...STAND, inks: lit }, px, py, STANDS.size, 0, on);
    const out = 2 + 0.6 * stage.tall;
    soul(scene, px, py + out, own, { ink: 0x92d6a4 });
  }
  // Beside them the police and the nurses have a tent each.
  for (const [k, cloth, sign] of [
    [0, 0x4a7ce8, '='],
    [1, 0xf6f8fa, '+'],
  ] as const) {
    const at = along(alley, STANDS.first + (STANDS.count / 2) * STANDS.apart + 2, k ? 3.4 : -3.4);
    const [px, py] = [ox + at.x, oy + at.y];
    if (!stage.sees(px, py, 4) || alley.length < 60) continue;
    clears(scene, [px, py], [1, 0], 1.6 + 1.5 * wide, -1.5 - tall, 1.5 + tall);
    stage.glow(px, py, 4, LAMP, 0.3 * hour.night);
    const lit = mix(cloth, 0x14161c, 0.4 * hour.night);
    stage.plan({ glyphs: ['######', '######', '######'], parts: ['llllll', 'cccccc', 'dddddd'], inks: { l: mix(lit, 0xffffff, 0.2), c: lit, d: mix(lit, 0, 0.25) } }, px, py, [3.2, 3], 0, on); // prettier-ignore
    stage.mark(px, py, sign, k ? 0xff4a40 : 0xffffff, on);
  }
}

/** What rises from the candles by day, when no flame shows from far, and thins out down the wind. */
function smoke({ stage, hour, wind }: Scene, yard: Yard) {
  const { wide, time } = stage;
  if (wide > THINGS || hour.night > 0.5) return;
  const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
  stage.aloft = true;
  for (const n of yard.sites) {
    const { x, y, own } = yard.graves[n]!;
    if (own % 3 || !stage.sees(ox + x, oy + y, 6) || !comes(yard.graves[n]!, hour)) continue;
    for (let k = 0; k < 3; k++) {
      const age = (time / 5 + k / 3 + (own & 255) / 256) % 1;
      const gone = 0.6 + age * (2 + 4 * wind.strength);
      const px = ox + x + wind.dir[0] * gone + 0.4 * Math.sin(time * 0.9 + k * 2 + own) * age;
      const py = oy + y + 0.8 + wind.dir[1] * gone - age;
      stage.mark(px, py, age < 0.35 ? '~' : age < 0.7 ? '-' : '.', mix(0xb4b8c0, 0x3a3d44, age), 0);
    }
  }
  stage.aloft = false;
}

/** The yards on the screen, and the way through each. */
function seenOf({ stage }: Around, yards: readonly Yard[]) {
  return yards.flatMap((yard) => {
    const [ox, oy] = stage.spot([yard.at[0], yard.at[1]]);
    if (ox > stage.width + 8 || oy > stage.height + 8) return [];
    if (ox + yard.east < -8 || oy + yard.south < -8) return [];
    return [[yard, alleyOf(yard)] as const];
  });
}
/** Whoever stays where they are, and what they have with them. */
export function resting(scene: Around, yards: readonly Yard[]) {
  for (const [yard, alley] of seenOf(scene, yards)) {
    const here = { ...scene, on: groundOf(yard) };
    if (alley) stands(here, yard, alley);
    families(here, yard);
    smoke(here, yard);
  }
}
/** And whoever walks, over them. */
export function moving(scene: Around, yards: readonly Yard[]) {
  for (const [yard, alley] of seenOf(scene, yards)) {
    if (!alley) continue;
    const here = { ...scene, on: groundOf(yard) };
    goers(here, yard, alley);
    blessing(here, yard, alley);
  }
}
