/** The boats of the scenes, and what they do to the water (crafts.ts draws them at any angle). */
import type { SceneBoat } from '@atlas/shared';
import {
  carve,
  craft,
  crew,
  hasShoulders,
  isFar,
  placeOn,
  poseOn,
  seated,
  trail,
  type Pose,
  type Size,
} from './crafts';
import { alongside } from './people';
import { clamp, dimmed, mix, On, type Ink, type Route, type Stage } from './stage';

/** The colors of water that is thrown up, and of the waves it goes over to. */
const FOAM = 0xf2fbff,
  WAVE = 0x4f9ad8;

/** The two crests behind a boat that spread and die away, and the churned water between them. */
export function wake(stage: Stage, route: Route, stern: number, half: number, pace: number) {
  if (pace <= 0) return;
  const { wide, tall } = stage;
  const step = Math.min(wide, tall) * 0.7;
  const long = half * 9 * pace;
  for (let back = 0; back < long; back += step) {
    const { x, y, angle } = route.after(stern - back);
    if (!stage.sees(x, y, half * 4)) continue;
    const old = back / long;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const spread = half * 0.6 + back * 0.22;
    const lay = (v: number, crest: boolean) => {
      const [col, row] = [Math.floor((x - sin * v) / wide), Math.floor((y + cos * v) / tall)];
      const grain = stage.grain(col, row, 3 + stage.beat(3));
      if (grain < old * (crest ? 0.8 : 1.1) + (crest ? 0 : 0.35)) return;
      const glyph = crest ? (old < 0.3 ? '=' : '~') : grain > 0.8 ? 'o' : '~';
      stage.set(col, row, glyph, mix(FOAM, WAVE, crest ? old : 0.35 + old / 2), On.water);
    };
    for (let v = wide - spread; v < spread; v += wide) lay(v, false);
    lay(-spread, true);
    lay(spread, true);
  }
}

/** The water a bow pushes aside: a curl on either side of a hull that is `half` as wide as twice this. */
function bowWave(stage: Stage, pose: Pose, bow: number, half: number, pace: number) {
  if (pace < 0.15) return;
  for (const side of [-1, 1])
    for (let i = 0; i < 5; i++) {
      const [x, y] = placeOn(pose, bow - i * half * 0.6, side * half * (0.45 + i * 0.28));
      const dice = stage.grain(Math.floor(x / stage.wide), Math.floor(y / stage.tall), stage.beat(5)); // prettier-ignore
      if (dice > 0.25 + i * 0.05)
        stage.mark(x, y, i < 2 ? '%' : i < 4 ? '~' : '-', mix(FOAM, WAVE, i / 7), On.water);
    }
}

/** How far through its stroke an oar is; it is in the water during the first half. */
const strokeOf = (stage: Stage, every: number, own = 0) =>
  stage.still ? 0.2 : (stage.time / every + own) % 1;

/**
 * An oar from `u`, `v` on a boat's side, `long` m out from it: it reaches ahead, pulls aft through
 * the water, and swings back above it.
 */
function oar(stage: Stage, pose: Pose, u: number, v: number, long: number, stroke: number) {
  const lean = 0.6 * Math.cos(stroke * 2 * Math.PI);
  const pulls = stroke < 0.5;
  const reach = pulls ? long : long * 0.82;
  const side = Math.sign(v);
  const from = placeOn(pose, u, v),
    to = placeOn(pose, u + Math.sin(lean) * reach, v + side * Math.cos(lean) * reach);
  stage.line(from, to, pulls ? 0xe2bb82 : 0xb08a58, { on: On.water });
  if (pulls) stage.mark(...to, 'o', FOAM, On.water);
}

const WOOD = 0xb06a34,
  DECK = 0xcf8f4c,
  SAIL = 0xfff8e8;

/** A boat under way: how fast, 0-1 of its full speed, and which one it is. */
type Sailing = { route: Route; gone: number; pace: number; own: number };

/** Dark, still water close round a hull, so it and its oars stand apart from the river. */
function lee(stage: Stage, pose: Pose, length: number, width: number) {
  carve(
    stage,
    pose,
    [length, width],
    (u, v) => (((2 * u) / length) ** 4 + ((2 * v) / width) ** 4 < 1 ? [' ', 0] : undefined),
    { on: On.water },
  );
}

const GALLEY = { length: 36, beam: 7, oars: 5 };
/** m from one oar to the next on a side, and from one rope or thwart to the next. */
const BENCH = 2.4;
/** Oars down both sides of a long hull, a castle at the stern, and two square sails before the wind. */
function galley(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, beam, oars } = GALLEY;
  const pose = seated(stage, poseOn(route, gone, length), [length, beam]);
  const half = beam / 2;
  bowWave(stage, pose, length / 2 - 1, half, pace);
  lee(stage, pose, length + 3, beam + oars * 2);
  // Oars are a character apart at least, or they would be a fence.
  const apart = Math.max(BENCH, stage.wide * 1.7);
  const stroke = pace > 0.1 ? strokeOf(stage, 2.6, own * 0.37) : 0.25;
  if (stage.wide < oars / 2)
    for (let u = -length * 0.3; u < length * 0.3; u += apart)
      for (const side of [-1, 1]) oar(stage, pose, u, side * half * 0.8, oars, stroke);
  /** Half its width `s` of the way from stern to bow. */
  const broad = (s: number) =>
    half * (s < 0.18 ? 0.72 + s * 1.55 : s < 0.62 ? 1 : 1 - ((s - 0.62) / 0.38) ** 2);
  carve(
    stage,
    pose,
    [length, beam],
    (u, v) => {
      const s = u / length + 0.5;
      const off = Math.abs(v) / broad(s);
      if (s < 0 || s > 1 || off > 1) return undefined;
      if (s < 0.17) return ['#', off < 0.55 ? 0xd9a94a : 0xa8582c];
      return off > 0.62 ? ['#', WOOD] : ['=', DECK];
    },
    { rim: true },
  );
  // Soldiers on deck, their helmets catching the light.
  if (stage.wide < 2)
    for (const [u, v] of [
      [-9, -1],
      [-7.5, 1.4],
      [1.5, -1.2],
      [2.8, 1.3],
      [11, 0],
      [9, 1],
    ] as const)
      crew(stage, pose, u, v, 0xb9c1cf, 0xe4ebf5);
  // The bowsprit.
  stage.line(placeOn(pose, length / 2, 0), placeOn(pose, length / 2 + 4, 0), 0xd49a58);
  const breath = stage.still ? 1 : 0.9 + 0.1 * Math.sin(stage.time * 1.7 + own * 3);
  sail(stage, pose, 5, 5, pace * breath);
  sail(stage, pose, -8, 6.5, pace * breath);
  // The ensign of Spanish ships from the 16th century on: red on white.
  streamer(stage, placeOn(pose, -length / 2, 0), pose.angle + Math.PI, 3, [0xff4430, 0xf4f0e6], own); // prettier-ignore
}

/** A square sail from yard to yard that bellies ahead, or is furled on its yard. */
function sail(stage: Stage, pose: Pose, mast: number, half: number, full: number) {
  const belly = 0.4 + 4 * full,
    thick = 0.6 + 2.6 * full;
  const reach = 2 * (Math.abs(mast) + belly + 2);
  // It is a character thick at least, or there would be gaps in it.
  const more = stage.wide * 0.5;
  carve(
    stage,
    pose,
    [reach, half * 2 + 0.6],
    (u, v) => {
      const off = Math.abs(v) / half;
      if (off > 1) return undefined;
      const curve = 1 - off * off;
      const [back, front] = [mast + (belly - thick) * curve - more, mast + belly * curve + more];
      if (u < back || u > front) return undefined;
      // The cloth is the brightest where it swells.
      const share = (u - back) / (front - back);
      return [
        share > 0.55 ? 'M' : share > 0.25 ? '#' : '=',
        mix(0xa89878, SAIL, clamp(share * 1.6)),
      ];
    },
    { flat: true },
  );
}

/**
 * A flag from above, `long` m from where it is held: a narrow strip of its colors one after the
 * other, that snakes on the wind the way `angle` goes.
 */
export function streamer(
  stage: Stage,
  [x, y]: readonly [number, number],
  angle: number,
  long: number,
  inks: readonly Ink[],
  own: number,
  on = 0,
  /** Who walks with it, if somebody does. */
  who?: string,
) {
  const step = Math.min(stage.wide, stage.tall) * 0.8;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  for (let out = 0; out < long; out += step) {
    const wave = Math.sin(stage.time * 6 - out * 2.6 + own);
    const aside = wave * 0.22 * Math.min(1, out);
    const ink = inks[Math.min(inks.length - 1, Math.floor((out / long) * inks.length))]!;
    alongside(stage, who && `${who}/${out.toFixed(2)}`, x + cos * out - sin * aside, y + sin * out + cos * aside, wave > 0.3 ? '#' : wave > -0.4 ? '=' : '~', mix(ink, wave > 0 ? 0xffffff : 0, Math.abs(wave) * 0.2), on); // prettier-ignore
  }
}

/** The colors of what blooms on a barge: roses, lilies, marigolds. */
export const BLOOMS: readonly Ink[] = [0xff6fa3, 0xffffff, 0xffd23f, 0xff4d5e, 0xffa8d0];
const GOLD = 0xffcf4a,
  FLAME = 0xffe58a;

const PAGODA = { length: 14, width: 7 };
/** The boats ahead of it: how long, how broad, and how many people paddle each. */
const TOW = { length: 9, width: 1.2, heads: 4 };
/** m from one of its candles to the next. */
const CANDLES = 2.2;
/**
 * A barge with tiers of flowers round a golden canopy, candles all round it, and the image of Our
 * Lady in the middle. Rows of paddlers ahead pull it by ropes.
 */
function pagoda(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, width } = PAGODA;
  const pose = seated(stage, poseOn(route, gone, length), [length, width]);
  const boats = Array.from({ length: 6 }, (_, n) => {
    const [row, side] = [n >> 1, n & 1 ? 1 : -1];
    const boat = poseOn(route, gone + length / 2 + TOW.length * (0.9 + row * 1.25), TOW.length);
    const [x, y] = placeOn(boat, 0, side * (1.9 + (row & 1) * 0.6));
    return { ...boat, x, y };
  });
  // The ropes first, so the boats lie over them.
  boats.forEach((boat, n) =>
    stage.line(
      placeOn(pose, length * 0.47, (n & 1 ? 1 : -1) * width * 0.2),
      placeOn(boat, -TOW.length / 2, 0),
      0xc2b48c,
    ),
  );
  boats.forEach((boat, n) =>
    paddled(stage, boat, [TOW.length, TOW.width], TOW.heads, own * 8 + n, pace),
  );
  lee(stage, pose, length + 1.6, width + 1.6);
  stage.glow(pose.x, pose.y, length * 1.3, 0xffb838, 0.75);
  /** The same flower always blooms at the same place of the barge. */
  const flower = (u: number, v: number) => Math.round(u * 1.7) * 64 + Math.round(v * 1.7);
  carve(
    stage,
    pose,
    [length, width],
    (u, v) => {
      const out = ((2 * Math.abs(u)) / length) ** 3 + ((2 * Math.abs(v)) / width) ** 3;
      if (out > 1) return undefined;
      if (out > 0.72) return ['#', WOOD];
      if (out > 0.16) return [stage.dice(flower(u, v), 8) < 0.5 ? '@' : '%', BLOOMS[Math.floor(stage.dice(flower(u, v), 7) * BLOOMS.length)]!]; // prettier-ignore
      return out > 0.01 ? ['#', GOLD] : ['=', mix(GOLD, 0xffffff, 0.45)];
    },
    { flat: true },
  );
  // Candles along the deck, each flickering by itself.
  const flames = Math.round((length + width) * 1.6 / Math.max(CANDLES, stage.wide * 1.5)); // prettier-ignore
  for (let i = 0; i < flames; i++) {
    const turn = (i / flames) * 2 * Math.PI;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const far = 0.93 / (Math.abs(cos) ** 3 + Math.abs(sin) ** 3) ** (1 / 3);
    const at = placeOn(pose, (cos * far * length) / 2, (sin * far * width) / 2);
    const flick = stage.dice(i + own * 64, stage.beat(5, i / 9));
    stage.mark(...at, flick < 0.5 ? '*' : "'", mix(FLAME, 0xff9a2e, flick * 0.6), On.lit);
  }
  image(stage, pose);
}

/** The image from above: a crown, in the middle of a wide blue mantle with a golden hem. */
export function image(stage: Stage, { x, y }: Pose) {
  carve(
    stage,
    { x, y, angle: 0 },
    [2.4, 2],
    (u, v) => {
      const far = Math.hypot(u / 1.2, v);
      return far > 1.05 ? undefined : far > 0.75 ? ['#', GOLD] : ['#', 0x6fa0ff];
    },
    { flat: true, on: On.lit },
  );
  stage.mark(x, y, '@', 0xfff3b0, On.lit);
}

/** What those who paddle wear. */
const SHIRTS: readonly Ink[] = [0xffd23f, 0xff6b4a, 0xffffff, 0xf2e2b8, 0x8fc0f0];
/** Some of them have a straw hat on. */
const STRAW = 0xf5d978,
  HAIR = 0xe0a070;
/** A slender boat, and `heads` paddlers one behind the other who dip together, now left, now right. */
export function paddled(
  stage: Stage,
  lies: Pose,
  [length, width]: Size,
  heads: number,
  own: number,
  pace: number,
) {
  const pose = seated(stage, lies, [length, width]);
  if (!stage.sees(pose.x, pose.y, length)) return;
  const stroke = pace > 0.1 ? strokeOf(stage, 1.5, own * 0.13) : 0.25;
  lee(stage, pose, length + 1.2, width + 2.6);
  carve(
    stage,
    pose,
    [length, width],
    (u, v) => (((2 * u) / length) ** 4 + ((2 * v) / width) ** 2 < 1.05 ? [Math.abs(u) > length * 0.4 ? '#' : '=', WOOD] : undefined), // prettier-ignore
    { rim: true },
  );
  // From so far that their heads would touch, only some of them can be told apart.
  const shown = Math.min(heads, Math.floor((length * 0.8) / (stage.wide * 1.8)));
  for (let i = 0; i < shown; i++) {
    const u = ((i + 0.5) / shown - 0.5) * length * 0.8;
    const side = i & 1 ? 1 : -1;
    if (stage.wide < 1.6) oar(stage, pose, u, side * width * 0.4, 1.3, stroke);
    const shirt = SHIRTS[(own + i) % SHIRTS.length]!;
    if (hasShoulders(stage)) crew(stage, pose, u, 0, shirt, i % 2 ? STRAW : HAIR);
    else stage.mark(...placeOn(pose, u, 0), i % 2 ? '@' : '0', shirt);
  }
}

const SAMPAN = { length: 10, beam: 2.6 };
/** A flat boat with an arched roof of mats, and one man who sculls it from the stern. */
function sampan(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, beam } = SAMPAN;
  const pose = seated(stage, poseOn(route, gone, length), [length, beam]);
  bowWave(stage, pose, length / 2, beam / 2, pace);
  lee(stage, pose, length + 1.6, beam + 1.6);
  carve(
    stage,
    pose,
    [length, beam],
    (u, v) => {
      const s = u / length + 0.5;
      const broad = s < 0.12 ? 0.75 : s < 0.75 ? 1 : 1 - (s - 0.75) * 1.7;
      if (Math.abs(v) > (beam / 2) * broad) return undefined;
      // Mats of woven leaves over hoops, the ridge in the light.
      if (u < -2.1 || u > 2.4) return ['=', WOOD];
      const hoop = Math.abs(((u + 20) % 1.5) - 0.75) < 0.35;
      const lit = 1 - Math.abs(2 * v) / beam;
      return [hoop ? '%' : '#', mix(hoop ? 0x8a6a34 : 0xb08f4c, 0xf0d58a, lit)];
    },
    { rim: true },
  );
  const sway = pace > 0.1 && !stage.still ? Math.sin(stage.time * 3.2 + own) : 0.3;
  stage.line(placeOn(pose, -3.6, 0.3), placeOn(pose, -length / 2 - 2.6, sway * 1.4), 0xe2bb82, {
    on: On.water,
  });
  crew(stage, pose, -3.4, 0, 0x4f86c8, 0xf5d98a);
}

const RAFT = { length: 5, width: 2.4 };
/** An inflated boat, low in the water, with people in life vests and two who paddle. */
function raft(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, width } = RAFT;
  const pose = seated(stage, poseOn(route, gone, length), [length, width]);
  lee(stage, pose, length + 1.4, width + 1.4);
  const stroke = pace > 0.1 ? strokeOf(stage, 1.7, own * 0.31) : 0.25;
  for (const [u, side] of [
    [1.1, -1],
    [-0.8, 1],
  ] as const)
    oar(stage, pose, u, side * width * 0.45, 1.2, stroke);
  carve(
    stage,
    pose,
    [length, width],
    (u, v) => {
      const out = ((2 * Math.abs(u)) / length) ** 4 + ((2 * Math.abs(v)) / width) ** 4;
      return out > 1.1 ? undefined : [out > 0.3 ? 'O' : ' ', 0xff6a2c];
    },
    { rim: true },
  );
  if (stage.wide > 1) return;
  [
    [1.4, 0],
    [0.2, -0.5],
    [-0.4, 0.5],
    [-1.5, 0],
  ].forEach(([u, v], i) => crew(stage, pose, u!, v!, 0xffa030, i === 2 ? 0xf0c090 : 0xffc23a));
}

/** The colors a small wooden boat is painted. */
const PAINTS = [0xe8d8b0, 0xe07a4a, 0xf2c23a, 0xf0f0f0];
const paintOf = (stage: Stage, own: number) =>
  PAINTS[Math.floor(stage.dice(own, 3) * PAINTS.length)]!;

/** How long the map's own rowing boat is, m (life/vehicles.ts). */
const ROWBOAT = 3.5;
/** The map's own rowing boat, with its rower between two oars. */
function rowboat(stage: Stage, { route, gone, pace, own }: Sailing) {
  const pose = poseOn(route, gone, ROWBOAT);
  const pulls = pace > 0.1 && strokeOf(stage, 1.8, own * 0.29) < 0.5;
  craft(stage, 'rowboat', pose, { paint: paintOf(stage, own), accent: 0xf2f2f2 }, { stroke: +pulls }); // prettier-ignore
}

const BANCA = { length: 9, beam: 1, floats: 1.7 };
/** How far a banca's floats are from its middle: a character off the hull at least, m. */
const floatsOf = ({ wide, tall }: Stage, { angle }: Pose) =>
  Math.max(BANCA.floats, Math.abs(Math.cos(angle)) * tall + Math.abs(Math.sin(angle)) * wide);
/** A slender hull between two bamboo floats, on two booms. */
function hull(stage: Stage, pose: Pose, paint: Ink) {
  const { length, beam, floats } = BANCA;
  const off = floatsOf(stage, pose);
  if (stage.wide < floats) {
    for (const side of [-1, 1])
      stage.line(placeOn(pose, -2.9, side * off), placeOn(pose, 2.9, side * off), 0xf0d58a);
    for (const u of [-1.7, 1.7])
      stage.line(placeOn(pose, u, -off), placeOn(pose, u, off), 0xd2b06a);
  }
  carve(
    stage,
    pose,
    [length, beam],
    (u, v) => (Math.abs(v) < (beam / 2) * (1.1 - Math.abs((2 * u) / length) ** 4) ? ['#', paint] : undefined), // prettier-ignore
    { rim: true },
  );
}
/** A banca on its way, which two people paddle. */
function banca(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, beam } = BANCA;
  const pose = seated(stage, poseOn(route, gone, length), [length, beam]);
  lee(stage, pose, length + 1.4, BANCA.floats * 2 + 1.6);
  hull(stage, pose, paintOf(stage, own));
  const stroke = pace > 0.1 ? strokeOf(stage, 1.6, own * 0.31) : 0.25;
  if (stage.wide < 1.6)
    [2.9, -2.9].forEach((u, i) => {
      oar(stage, pose, u, (i ? 1 : -1) * beam * 0.4, 1.5, stroke);
      crew(stage, pose, u, 0, 0xf2f2f2, i ? STRAW : HAIR);
    });
}
/** One drawn up on the bank, empty, dark inside. */
export function ashore(stage: Stage, lies: Pose, own: number) {
  const pose = seated(stage, lies, [BANCA.length, BANCA.beam]);
  hull(stage, pose, dimmed(paintOf(stage, own), 0.2));
  for (const u of [-1, 0, 1]) stage.mark(...placeOn(pose, u, 0), '=', 0x9a6e40);
}

type Boat = {
  draw: (stage: Stage, sailing: Sailing) => void;
  /** m. */
  length: number;
  beam: number;
};
const BOATS: Readonly<Record<SceneBoat, Boat>> = {
  galley: { draw: galley, ...GALLEY },
  sampan: { draw: sampan, ...SAMPAN },
  rowboat: { draw: rowboat, length: ROWBOAT, beam: 1.3 },
  banca: { draw: banca, ...BANCA },
  pagoda: { draw: pagoda, length: PAGODA.length, beam: PAGODA.width },
  raft: { draw: raft, length: RAFT.length, beam: RAFT.width },
};
export const boatOf = (craft: SceneBoat): Boat => BOATS[craft];

/** The bow of a boat by the way it heads: right, down, left and up the screen. */
const BOWS = '>v<^';
/** What a small boat leaves on the water behind it, which never lies still. */
const WAKES = ['~-', '-~', '=~'];
/** One of these boats on its way: from far up a hull of a few characters with a bow, and its wake. */
export function launch(stage: Stage, { draw, length }: Boat, sailing: Sailing) {
  if (!isFar(stage, length)) return draw(stage, sailing);
  const { route, gone, pace, own } = sailing;
  const paint = mix(paintOf(stage, own), 0xffffff, 0.2);
  const foam = pace > 0.2 ? WAKES[stage.beat(2, own / 9) % WAKES.length]! : '';
  trail(
    stage,
    route,
    gone + length / 2,
    length,
    (i, count, angle) => {
      if (!i) return [BOWS[Math.round((angle * 2) / Math.PI + 4) & 3]!, mix(paint, 0xffffff, 0.45)];
      if (i < count) return ['#', paint];
      const back = i - count;
      return back < foam.length ? [foam[back]!, dimmed(0xc4e8ff, 0.25 + back * 0.25)] : undefined;
    },
    On.water,
  );
}
