/** The boats of the scenes, and what they do to the water (crafts.ts draws them at any angle). */
import type { SceneBoat } from '@atlas/shared';
import { carve, crew, placeOn, poseOn, sizeOf, type Pose } from './crafts';
import { clamp, dimmed, mix, On, type Ink, type Route, type Stage } from './stage';

/** The colors of water that is thrown up, and of the waves it goes over to. */
const FOAM = 0xf2fbff,
  WAVE = 0x4f9ad8;

/** The two crests behind a boat that spread and die away, and the churned water between them. */
export function wake(stage: Stage, route: Route, stern: number, half: number, pace: number) {
  if (pace <= 0) return;
  const { wide, tall } = stage;
  const step = Math.min(wide, tall) * 0.7;
  const trail = half * 8 * pace;
  for (let back = 0; back < trail; back += step) {
    const { x, y, angle } = route.after(stern - back);
    if (!stage.sees(x, y, half * 4)) continue;
    const old = back / trail;
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const spread = half * 0.6 + back * 0.22;
    const lay = (v: number, crest: boolean) => {
      const [col, row] = [Math.floor((x - sin * v) / wide), Math.floor((y + cos * v) / tall)];
      const grain = stage.grain(col, row, 3 + stage.beat(3));
      if (grain < old * (crest ? 0.8 : 1.1) + (crest ? 0 : 0.35)) return;
      const glyph = crest ? (old < 0.3 ? '%' : '=') : grain > 0.8 ? 'o' : '~';
      stage.set(col, row, glyph, mix(FOAM, WAVE, crest ? old : 0.35 + old / 2), On.water);
    };
    for (let v = wide - spread; v < spread; v += wide) lay(v, false);
    lay(-spread, true);
    lay(spread, true);
  }
}

/** The water a bow pushes aside: a curl on either side of it, `half` as wide as the hull. */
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

const GALLEY = { length: 36, beam: 9, oars: 6 };
/** Oars down both sides of a long hull, a castle at the stern, and two square sails before the wind. */
function galley(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, beam, oars } = GALLEY;
  const size = sizeOf(stage, length, BOATS.galley.least);
  const pose = poseOn(route, gone, length, size);
  if (!stage.sees(pose.x, pose.y, length * size * 2)) return;
  const half = beam / 2;
  bowWave(stage, pose, length / 2 - 1, half, pace);
  lee(stage, pose, length + 5, beam + oars * 2 + 2);
  const every = 2.6;
  // Oars are a character apart at least, or they would be a fence.
  const apart = Math.max(3, (stage.wide * 1.7) / size);
  const stroke = pace > 0.1 ? strokeOf(stage, every, own * 0.37) : 0.25;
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
      if (off > 0.62) return ['#', WOOD];
      return ['=', DECK];
    },
    { rim: true },
  );
  // Soldiers on deck, their helmets catching the light.
  for (const [u, v] of [
    [-9, -1],
    [-7.5, 1.4],
    [1.5, -1.2],
    [2.8, 1.3],
    [11, 0],
    [9, 1],
  ] as const)
    stage.mark(...placeOn(pose, u, v), '@', 0xe4ebf5);
  // The bowsprit.
  stage.line(placeOn(pose, length / 2, 0), placeOn(pose, length / 2 + 4, 0), 0xd49a58);
  const breath = stage.still ? 1 : 0.9 + 0.1 * Math.sin(stage.time * 1.7 + own * 3);
  sail(stage, pose, 5, 6.5, pace * breath);
  sail(stage, pose, -8, 8.5, pace * breath);
  flag(stage, pose, -length / 2 - 1, own);
}

/** A square sail from yard to yard that bellies ahead, or is furled on its yard. */
function sail(stage: Stage, pose: Pose, mast: number, half: number, full: number) {
  const belly = 0.6 + 5.6 * full,
    thick = 0.8 + 3.8 * full;
  const reach = 2 * (Math.abs(mast) + belly + 2);
  carve(
    stage,
    pose,
    [reach, half * 2 + 1],
    (u, v) => {
      const off = Math.abs(v) / half;
      if (off > 1) return undefined;
      const curve = 1 - off * off;
      const [back, front] = [mast + (belly - thick) * curve - 1, mast + belly * curve + 1];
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

/** A red saltire on white, the ensign of Spanish ships from the 16th century on. */
const ENSIGN = ['\\##/', '#XX#', '/##\\'];
/** It flies aft of the stern, and folds of shade run along it. */
function flag(stage: Stage, pose: Pose, u: number, own: number) {
  const [x, y] = placeOn(pose, u, 0);
  const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
  const wide = ENSIGN[0]!.length;
  const aft = Math.cos(pose.angle) < 0 ? 0 : 1 - wide;
  ENSIGN.forEach((stripe, down) => {
    for (let i = 0; i < wide; i++) {
      const fold = 0.2 + 0.2 * Math.sin(stage.time * 6 + (aft ? i : -i) * 1.3 + own);
      const ink = dimmed(stripe[i] === '#' ? 0xf4f0e6 : 0xff4430, fold);
      stage.set(col + aft + i, row + down - 1, stripe[i]!, ink);
    }
  });
}

/** The colors of what blooms on a barge: roses, lilies, marigolds. */
const BLOOMS = [0xff6fa3, 0xffffff, 0xffd23f, 0xff4d5e, 0xffa8d0];
const GOLD = 0xffcf4a,
  FLAME = 0xffe58a;

const PAGODA = { length: 18, width: 13 };
/**
 * A barge with tiers of flowers round a golden canopy, candles all round it, and the image of Our
 * Lady in the middle. Rows of paddlers ahead pull it by ropes.
 */
function pagoda(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, width } = PAGODA;
  const size = sizeOf(stage, length, BOATS.pagoda.least);
  const pose = poseOn(route, gone, length, size);
  const tow = sizeOf(stage, TOW.length, 9);
  const boats = Array.from({ length: 6 }, (_, n) => {
    const [row, side] = [n >> 1, n & 1 ? 1 : -1];
    const ahead = gone + (length / 2) * size + TOW.length * (0.9 + row * 1.25) * tow;
    const boat = poseOn(route, ahead, TOW.length, tow);
    const [x, y] = placeOn(boat, 0, side * (2.6 + (row & 1) * 0.6));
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
    paddled(stage, boat, TOW.length, 4, [0xffd23f, 0xff6b4a, 0xffffff][n >> 1]!, own * 8 + n, pace),
  );
  lee(stage, pose, length + 3, width + 3);
  const { x, y } = pose;
  stage.glow(x, y, length * size * 1.7, 0xffb838, 0.75);
  /** The same flower always blooms at the same place of the barge. */
  const flower = (u: number, v: number) =>
    BLOOMS[Math.floor(stage.dice(Math.round(u * 1.7) * 64 + Math.round(v * 1.7), 7) * BLOOMS.length)]!; // prettier-ignore
  carve(
    stage,
    pose,
    [length, width],
    (u, v) => {
      const out = ((2 * Math.abs(u)) / length) ** 3 + ((2 * Math.abs(v)) / width) ** 3;
      if (out > 1) return undefined;
      if (out > 0.62) return ['#', WOOD];
      if (out > 0.3) return [stage.dice(Math.round(u * 1.7) * 64 + Math.round(v * 1.7), 8) < 0.5 ? '@' : '%', flower(u, v)]; // prettier-ignore
      if (out > 0.09) return ['#', GOLD];
      return ['=', mix(GOLD, 0xffffff, 0.45)];
    },
    { flat: true },
  );
  // Candles along the deck, each flickering by itself.
  const flames = Math.max(10, Math.round((length * size) / stage.wide));
  for (let i = 0; i < flames; i++) {
    const turn = (i / flames) * 2 * Math.PI;
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    const far = 0.93 / (Math.abs(cos) ** 3 + Math.abs(sin) ** 3) ** (1 / 3);
    const at = placeOn(pose, (cos * far * length) / 2, (sin * far * width) / 2);
    const flick = stage.dice(i + own * 64, stage.beat(5, i / 9));
    stage.mark(...at, flick < 0.5 ? 'i' : '!', mix(FLAME, 0xff9a2e, flick * 0.6), On.lit);
  }
  image(stage, x, y);
}

/** A small crowned figure in a wide mantle, upright whichever way her barge heads. */
const IMAGE = [
  ['*+*', 'bbb'],
  ['(@)', 'csc'],
  ['/#M#\\', 'cpapc'],
  ['/##M##\\', 'cppappc'],
] as const;
function image(stage: Stage, x: number, y: number) {
  const inks: Readonly<Record<string, Ink>> = {
    b: 0xfff3b0,
    c: 0xffd75a,
    s: 0xf0b088,
    p: 0x6fa0ff,
    a: 0xffffff,
  };
  const col = Math.floor(x / stage.wide),
    row = Math.floor(y / stage.tall) - 2;
  IMAGE.forEach(([glyphs, parts], down) => {
    const left = col - Math.floor(glyphs.length / 2);
    for (let i = 0; i < glyphs.length; i++)
      if (glyphs[i] !== ' ') stage.set(left + i, row + down, glyphs[i]!, inks[parts[i]!]!, On.lit);
  });
}

const TOW = { length: 9 };
/** A slender boat, and `heads` paddlers one behind the other who dip together. */
function paddled(
  stage: Stage,
  pose: Pose,
  length: number,
  heads: number,
  shirt: Ink,
  own: number,
  pace: number,
) {
  const width = 2.4;
  const stroke = pace > 0.1 ? strokeOf(stage, 1.5, own * 0.13) : 0.25;
  lee(stage, pose, length + 2, width + 4);
  carve(
    stage,
    pose,
    [length, width],
    (u, v) => (((2 * u) / length) ** 2 + ((2 * v) / width) ** 2 < 1 ? ['=', WOOD] : undefined),
    { rim: true },
  );
  for (let i = 0; i < heads; i++) {
    const u = ((i + 0.5) / heads - 0.5) * length * 0.78;
    oar(stage, pose, u, (i & 1 ? 1 : -1) * width * 0.4, 1.8, stroke);
    stage.mark(...placeOn(pose, u, 0), i % 2 ? '@' : '0', shirt);
  }
}

const SAMPAN = { length: 13, beam: 4 };
/** A flat boat with an arched roof of mats, and one man who sculls it from the stern. */
function sampan(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, beam } = SAMPAN;
  const size = sizeOf(stage, length, BOATS.sampan.least);
  const pose = poseOn(route, gone, length, size);
  bowWave(stage, pose, length / 2, beam / 2, pace);
  lee(stage, pose, length + 3, beam + 3);
  carve(
    stage,
    pose,
    [length, beam],
    (u, v) => {
      const s = u / length + 0.5;
      const broad = s < 0.12 ? 0.75 : s < 0.75 ? 1 : 1 - (s - 0.75) * 1.7;
      return Math.abs(v) < (beam / 2) * broad ? ['=', WOOD] : undefined;
    },
    { rim: true },
  );
  // Mats of woven leaves over hoops, the ridge in the light.
  carve(
    stage,
    pose,
    [7, beam * 1.12],
    (u, v) => {
      if (u < -2.4 || u > 3.2) return undefined;
      const hoop = Math.abs(((u + 20) % 2.8) - 1.4) < 0.6;
      const lit = 1 - Math.abs(2 * v) / beam;
      return [hoop ? '%' : '#', mix(hoop ? 0x8a6a34 : 0xb08f4c, 0xf0d58a, lit)];
    },
    { flat: true },
  );
  const sway = pace > 0.1 && !stage.still ? Math.sin(stage.time * 3.2 + own) : 0.3;
  stage.line(placeOn(pose, -4.4, 0.4), placeOn(pose, -length / 2 - 4, sway * 2.2), 0xe2bb82, {
    on: On.water,
  });
  crew(stage, pose, -4.2, 0, 0x4f86c8, 0xf5d98a);
}

const RAFT = { length: 7.5, width: 5 };
/** An inflated boat, low in the water, with people in life vests and two who paddle. */
function raft(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, width } = RAFT;
  const size = sizeOf(stage, length, BOATS.raft.least);
  const pose = poseOn(route, gone, length, size);
  lee(stage, pose, length + 2.4, width + 2.4);
  const stroke = pace > 0.1 ? strokeOf(stage, 1.7, own * 0.31) : 0.25;
  for (const [u, side] of [
    [1.7, -1],
    [-0.8, 1],
  ] as const)
    oar(stage, pose, u, side * width * 0.45, 1.7, stroke);
  carve(
    stage,
    pose,
    [length, width],
    (u, v) => {
      const out = ((2 * Math.abs(u)) / length) ** 3 + ((2 * Math.abs(v)) / width) ** 3;
      return out > 1 ? undefined : [out > 0.45 ? 'O' : ' ', 0xe8622c];
    },
    { rim: true },
  );
  [
    [2.2, 0],
    [0.2, -1],
    [0, 1.1],
    [-2.2, 0],
  ].forEach(([u, v], i) => crew(stage, pose, u!, v!, 0xffa030, i === 2 ? 0xf0c090 : 0xd99a68));
}

/** The colors a small wooden boat is painted. */
const PAINTS = [0xe8d8b0, 0xe07a4a, 0xf2c23a, 0xf0f0f0];
const paintOf = (stage: Stage, own: number) =>
  PAINTS[Math.floor(stage.dice(own, 3) * PAINTS.length)]!;

const ROWBOAT = { length: 6, beam: 3 };
/** A rounded hull with thwarts, and one rower between two oars. */
function rowboat(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, beam } = ROWBOAT;
  const size = sizeOf(stage, length, BOATS.rowboat.least);
  const pose = poseOn(route, gone, length, size);
  lee(stage, pose, length + 2, beam + 4);
  const stroke = pace > 0.1 ? strokeOf(stage, 1.8, own * 0.29) : 0.25;
  for (const side of [-1, 1]) oar(stage, pose, 0.4, side * beam * 0.4, 2.2, stroke);
  carve(
    stage,
    pose,
    [length, beam],
    (u, v) => {
      const s = (2 * u) / length;
      const broad = (beam / 2) * (s > 0 ? 1 - s ** 2.4 : 1 - 0.35 * s ** 2);
      if (Math.abs(v) > broad) return undefined;
      return [Math.abs(u) < 0.5 || Math.abs(u) > 1.7 ? '=' : '#', mix(paintOf(stage, own), WOOD, 0.4)]; // prettier-ignore
    },
    { rim: true },
  );
  crew(stage, pose, 0, 0, 0xf2f2f2, 0xc98a5a);
}

const BANCA = { length: 10, beam: 1.9, floats: 3 };
/** A slender hull between two bamboo floats, on two booms; two people paddle. */
function banca(stage: Stage, { route, gone, pace, own }: Sailing) {
  const { length, beam, floats } = BANCA;
  const size = sizeOf(stage, length, BOATS.banca.least);
  const pose = poseOn(route, gone, length, size);
  lee(stage, pose, length + 2, floats * 2 + 2);
  for (const u of [-2, 2])
    stage.line(placeOn(pose, u, -floats), placeOn(pose, u, floats), 0xd2b06a);
  for (const side of [-1, 1])
    stage.line(placeOn(pose, -3.4, side * floats), placeOn(pose, 3.4, side * floats), 0xf0d58a);
  const paint = paintOf(stage, own);
  carve(
    stage,
    pose,
    [length, beam],
    (u, v) => (Math.abs(v) < (beam / 2) * (1 - Math.abs((2 * u) / length) ** 3) ? ['#', paint] : undefined), // prettier-ignore
    { rim: true },
  );
  const stroke = pace > 0.1 ? strokeOf(stage, 1.6, own * 0.31) : 0.25;
  [2.6, -2.6].forEach((u, i) => {
    oar(stage, pose, u, (i ? 1 : -1) * beam * 0.4, 1.8, stroke);
    crew(stage, pose, u, 0, 0xf2f2f2, 0xc98a5a);
  });
}

type Boat = {
  draw: (stage: Stage, sailing: Sailing) => void;
  /** m, and how many characters it takes at least. */
  length: number;
  least: number;
  /** How far to either side its wake begins, m. */
  wake: number;
};
export const BOATS: Readonly<Record<SceneBoat, Boat>> = {
  galley: { draw: galley, length: GALLEY.length, least: 21, wake: 4 },
  sampan: { draw: sampan, length: SAMPAN.length, least: 13, wake: 1.6 },
  rowboat: { draw: rowboat, length: ROWBOAT.length, least: 8, wake: 1.3 },
  banca: { draw: banca, length: BANCA.length, least: 12, wake: 1.8 },
  pagoda: { draw: pagoda, length: PAGODA.length, least: 17, wake: 4 },
  raft: { draw: raft, length: RAFT.length, least: 11, wake: 1.4 },
};
