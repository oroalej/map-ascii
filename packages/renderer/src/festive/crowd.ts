/**
 * The crowd of any event as one sees it from above, so close that hardly any ground shows between
 * them: heads and shoulders up close, a dark and bright grain from farther up. Where they may stand
 * is the simulation's to say (life/throng.ts `crowdGround`), and how thick they stand; here they sway,
 * walk along behind the image, put their arms up as it comes by, and wave their handkerchiefs in
 * waves that run through all of them. Nobody of them is simulated.
 */
import type { ProcessionRoute } from '@atlas/shared';
import { formationLayout } from '../life/formation-layout';
import { PROCESSION } from '../life/procession';
import { crowdGround, movingDensity, type CrowdSpot } from '../life/throng';
import {
  clamp,
  ease,
  MIDDLE,
  mix,
  NUMBERS,
  On,
  scaleOf,
  type Ink,
  type Stage,
} from '../scenes/stage';
import { isUpright } from '../tilt';
import { pushers, SHIRTS } from './street/voyadores';
import type { Arms } from './stand/figure';
import type { FestiveFrame } from './types';
import { canopyAt, canopyRoom, RAINCOATS, raincoatsOf, tipOf, umbrellasOf } from './weather';

export type Mood = ProcessionRoute['kind'];

/** Something that runs through them outward from a place on the stage, m. */
export type Wave = {
  x: number;
  y: number;
  /** When it set out, on the frame's clock, s. */
  from: number;
  /** How fast it runs, m/s, how far it gets, m, and how long each of them takes part, s. */
  speed: number;
  reach: number;
  lasts: number;
  /** They raise their handkerchiefs, or light their candles. */
  does: 'kerchief' | 'candle';
};

export type CrowdLook = {
  mood: Mood;
  /** What they have come to see, on the stage, m: they are thickest there, with their arms up. */
  sights: readonly { x: number; y: number }[];
  waves: readonly Wave[];
  /** How far those on the street have walked, m, and how far the push at the image throws them. */
  walked?: number;
  pushed?: number;
  /** The share of them with a lit candle in their hand. */
  candles?: number;
  /** Who is still there: nobody farther than so many m from a place on the stage. */
  within?: { x: number; y: number; far: number } | undefined;
  /** Leaves an aisle or a platform free: whether nobody stands at a place, for as long as the event goes on. */
  clear?: ((x: number, y: number) => boolean) | undefined;
};

/** What share of them opens an umbrella in the rain: fewer where they walk close together, or need their hands. */
const COVERS: Readonly<Record<Mood, number>> = {
  procession: 0.75,
  mass: 0.98,
  fluvial: 0.8,
  parade: 0.96,
};
/** How many of them stay home in the rain, and how many more in a storm. */
const HOME = { rain: 0.14, storm: 0.26 } as const;
/** Nobody holds an umbrella so near the image, m: it would hide that from those behind, and the hands are full. */
const BARE = 8;
/** Umbrellas turn on their shoulders so many times a second, and much faster as they are waved. */
const TURNS = 0.5,
  WHIRLS = 4;

/** How many of 16 wear what: calm, and of the event, which the first eleven of them are the most. */
const CLOTHES: Readonly<Record<Mood, readonly Ink[]>> = {
  // "A sea of yellow" with white in it (Daily Tribune 2026-09-14); the groups in it have their own.
  procession: [
    ...[0xffd23c, 0xffd23c, 0xf4c430, 0xffdc5e, 0xffd23c, 0xf4c430, 0xffe27a],
    ...[0xf4f0e8, 0xf4f0e8, 0xece6da, 0xf4f0e8],
    ...[0xe8a84c, 0x8f98aa, 0xc7a98a, 0xa8b4c8, 0xffd23c],
  ],
  mass: [
    ...[0xf0eade, 0xe2dccf, 0xf0eade, 0xd9cdb8],
    ...[0x9fb4d0, 0x8aa0c0, 0xc79a9a, 0xb98a94],
    ...[0xa9b89a, 0xc8b487, 0x8d8f9c, 0x7c8494],
    ...[0xd8b8a0, 0xa592b0, 0xe6d9a8, 0x958a80],
  ],
  // White, and the yellow of the ribbons.
  fluvial: [
    ...[0xf4f0e8, 0xe8e2d6, 0xf4f0e8, 0xdcd6ca, 0xf4f0e8],
    ...[0xf0c83c, 0xe6b434, 0xf0d468],
    ...[0x8fb0dc, 0x7f9cc8, 0xc06a60, 0xa8b89c],
    ...[0x8d8f9c, 0xc7a98a, 0xa88a94, 0x9aa4b4],
  ],
  // Quiet and dark: whoever marches past them is what one is to see.
  parade: [
    ...[0x8d8a84, 0x7d7a76, 0x86827a, 0x94908a],
    ...[0x62728a, 0x6b7a90, 0x586880, 0x8a7a5c, 0x7c5a56],
    ...[0x6c7460, 0x80705f, 0x6e667a, 0x64666e, 0x5c6370, 0x7a6456, 0x767064],
  ],
};
/** Hair, and a white or a yellow cloth round some heads. */
const HAIR: Readonly<Record<Mood, readonly Ink[]>> = {
  procession: [0x7a5c4c, 0x6c5146, 0x86665a, 0x745848, 0xf2eee6, 0xe8e2d8, 0xe8c050, 0x7a5c4c],
  mass: [0x7a5c4c, 0x6c5146, 0x86665a, 0x745848, 0x8a7060, 0xc9c2b8, 0x7a5c4c, 0x6c5146],
  fluvial: [0x7a5c4c, 0x6c5146, 0x86665a, 0x745848, 0xf0c83c, 0xf2eee6, 0x7a5c4c, 0xd8b070],
  parade: [0x5c483e, 0x54423a, 0x645046, 0x5a463c, 0x7a6a52, 0x7c776e, 0x5c483e, 0x54423a],
};
const SKIN: Ink = 0xe69e70,
  CLOTH: Ink = 0xffffff,
  WARM: Ink = 0xffa64a;

/**
 * Who has which characters of eight side by side, once each has more than one: a shoulder, a head and
 * a shoulder, or less of whoever stands behind another. Lines of them shift, so nothing lines up.
 */
const RUNS = ['[@][@][@', ']@][@][@', '[@]@][@]', '@][@][@]', '[@][@ [@', ' @][@][@', '[@][@]@]', '@][@]@][']; // prettier-ignore
/** The part of a person a character of those is: none, a left or a right shoulder, a head. */
const enum Part {
  none,
  left,
  right,
  head,
}
const PARTS = RUNS.map((run) =>
  [...run].map((at) =>
    at === '@' ? Part.head : at === '[' ? Part.left : at === ']' ? Part.right : Part.none,
  ),
);
/** Which of the run's people it belongs to. */
const WHOSE = PARTS.map((run) => {
  let who = 0;
  return run.map((part, i) => {
    const before = run[i - 1];
    if (i && (part === Part.left || (part === Part.head && before !== Part.left) || before === Part.right)) who++; // prettier-ignore
    return who;
  });
});
/** One for each character, and those that stand for several people each: nothing that a roof is made of. */
const ONES = ['@', '0', '@', 'o', '8', '@', '0', '&'],
  MANY = ['@', '8', '&', '%', '@', '0', '&', '8'],
  HEADS = ['@', '@', '0', '@', 'O', '@', '0', '@'];
/** A white cloth that flutters overhead, and a flame that licks. */
const FLUTTERS = ['%', '*', '&', '"'],
  FLAMES = ['*', '*', '*', "'"];

/** From so many characters off the screen an umbrella still reaches onto it. */
const EDGE = 4;
/** Characters of the ground that are worked out at once. */
const WIDE = 32,
  TALL = 16;
/** How much of a character has to be ground of theirs, and how many places in it are looked at. */
const SHARE = 0.34,
  LOOKS = 4;
/** Thicker and thinner patches of them, m, and how much that takes from the thinnest. */
const CLUMP = 9,
  THINS = 0.34;
/** How near the image all have their arms up, and are pushed along with it, m. */
const ARMS = 10,
  PUSH = 26;
/** Those who push it, all in the shirt of their group, are right round it, m. */
const BEARERS = 7;
/** About how large a group in one shirt is, m, and the share of it that has it on. */
const GROUP = { long: 13, frays: 4, share: 0.86 } as const;

/** Of a block of characters, those where they may stand. */
type Block = {
  count: number;
  at: Uint16Array;
  ground: Uint8Array;
  flags: Uint8Array;
  along: Float32Array;
  heading: Uint8Array;
  /** How thick they stand by themselves there, 0-255, and when the swaying reaches them, 0-255. */
  clump: Uint8Array;
  phase: Uint8Array;
  known: boolean;
  version: number;
  terrain: number;
};

const hash = (x: number, y: number) => {
  let h = Math.imul(x, 0x1f123bb5) ^ Math.imul(y, 0x5f356495);
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  return (h ^ (h >>> 16)) >>> 0;
};
/** 0-1, smooth from one square to the next. */
function noise(x: number, y: number) {
  const [i, j] = [Math.floor(x), Math.floor(y)];
  const [u, v] = [x - i, y - j].map((at) => at * at * (3 - 2 * at)) as [number, number];
  const at = (a: number, b: number) => (hash(i + a, j + b) & 0xffff) / 65536;
  return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
}
const SINES = Float32Array.from({ length: 256 }, (_, i) => Math.sin((i / 128) * Math.PI));
const COSINES = Float32Array.from({ length: 256 }, (_, i) => Math.cos((i / 128) * Math.PI));

export class Crowd {
  /** How many characters of them there were in the last picture. */
  drawn = 0;
  /** And how many of an umbrella or a raincoat. */
  covered = 0;
  /** Which characters of the last picture are theirs, for umbrellas to lie over: 1, or 2 where one is. */
  private theirs = new Uint8Array(0);
  private blocks = new Map<number, Block>();
  private key: readonly number[] = [];
  private of: ProcessionRoute | undefined;

  /** What has to be worked out again: everything, once the map is at another scale. */
  private refresh(stage: Stage, event: ProcessionRoute, key: readonly number[]) {
    const same =
      this.of === event && key.every((value, i) => Math.abs(value - this.key[i]!) < 1e-3);
    if (same && this.blocks.size < 900) return;
    this.blocks.clear();
    this.key = key;
    this.of = event;
  }

  /** Puts them on the stage, wherever nothing else is yet. */
  draw(stage: Stage, frame: FestiveFrame, look: CrowdLook) {
    this.drawn = this.covered = 0;
    const event = frame.event?.route;
    const ground = event && crowdGround(event);
    if (!event || !ground) return;
    const { cols, rows, wide, tall } = stage;
    const [left, top] = stage.corner;
    // From characters of the ground to squares of theirs.
    const [x0, y0] = stage.spot([...ground.place(0, 0)]);
    const [x1, y1] = stage.spot([...ground.place(1024, 1024)]);
    const [perCol, perRow] = [(1024 * wide) / (x1 - x0), (1024 * tall) / (y1 - y0)];
    const [i0, j0] = [(-x0 / wide - left) * perCol, (-y0 / tall - top) * perRow];
    this.refresh(stage, event, [perCol * 1000, perRow * 1000, i0, j0]);

    if (this.theirs.length !== cols * rows) this.theirs = new Uint8Array(cols * rows);
    else this.theirs.fill(0);
    const { paint, open } = painter(stage, frame, look, event, this.theirs);
    const spot: CrowdSpot = { known: true, ground: 0, flags: 0, along: 0, heading: 0 };
    const [bx0, bx1] = [Math.floor((left - EDGE) / WIDE), Math.floor((left + cols - 1 + EDGE) / WIDE)]; // prettier-ignore
    const [by0, by1] = [Math.floor((top - EDGE) / TALL), Math.floor((top + rows - 1 + EDGE) / TALL)]; // prettier-ignore
    for (let by = by0; by <= by1; by++)
      for (let bx = bx0; bx <= bx1; bx++) {
        const key = by * 0x1000000 + bx;
        let block = this.blocks.get(key);
        if (
          !block ||
          block.terrain !== ground.terrain ||
          (!block.known && block.version !== ground.version)
        ) {
          const start = [i0 + bx * WIDE * perCol, j0 + by * TALL * perRow] as const;
          const corner = [(bx * WIDE - left) * wide, (by * TALL - top) * tall] as const;
          const free = look.clear;
          const clear = free && ((x: number, y: number) => free(corner[0] + x, corner[1] + y));
          block = blockAt(ground, spot, bx, by, start, [perCol, perRow], [wide, tall], clear);
          this.blocks.set(key, block);
        }
        if (!block.count) continue;
        const [drawn, covered] = paint(block, bx * WIDE - left, by * TALL - top);
        this.drawn += drawn;
        this.covered += covered;
      }
    this.covered += open();
  }

  clear() {
    this.blocks.clear();
    this.of = undefined;
    this.drawn = this.covered = 0;
  }
}

/** Finds out where they may stand in a block, whose first character starts at square `i0`, `j0`. */
function blockAt(
  ground: NonNullable<ReturnType<typeof crowdGround>>,
  spot: CrowdSpot,
  bx: number,
  by: number,
  [i0, j0]: readonly [number, number],
  [perCol, perRow]: readonly [number, number],
  [wide, tall]: readonly [number, number],
  /** Whether a place is to stay free, by how far it is from the block's corner, m. */
  clear?: (x: number, y: number) => boolean,
): Block {
  const block: Block = { count: 0, known: true, version: ground.version, terrain: ground.terrain } as Block; // prettier-ignore
  if (!ground.any(i0, j0, i0 + WIDE * perCol, j0 + TALL * perRow)) return block;
  const size = WIDE * TALL;
  const at = new Uint16Array(size),
    kinds = new Uint8Array(size),
    flags = new Uint8Array(size),
    along = new Float32Array(size),
    heading = new Uint8Array(size),
    clump = new Uint8Array(size),
    phase = new Uint8Array(size);
  // A character of less than two squares is where its middle is.
  const across = clamp(Math.ceil(perCol / 1.6), 1, LOOKS),
    down = clamp(Math.ceil(perRow / 1.6), 1, LOOKS);
  let count = 0;
  for (let row = 0; row < TALL; row++)
    for (let col = 0; col < WIDE; col++) {
      if (clear?.((col + 0.5) * wide, (row + 0.5) * tall)) continue;
      let found = 0,
        near = Infinity;
      for (let b = 0; b < down; b++)
        for (let a = 0; a < across; a++) {
          const u = (a + 0.5) / across,
            v = (b + 0.5) / down;
          ground.read(
            Math.floor(i0 + (col + u) * perCol),
            Math.floor(j0 + (row + v) * perRow),
            spot,
          );
          if (!spot.known) block.known = false;
          if (!spot.ground) continue;
          found++;
          const off = Math.abs(u - 0.5) + Math.abs(v - 0.5);
          if (off >= near) continue;
          near = off;
          kinds[count] = spot.ground;
          flags[count] = spot.flags;
          along[count] = spot.along;
          heading[count] = spot.heading;
        }
      if (found < SHARE * across * down) continue;
      const [x, y] = [(bx * WIDE + col) * wide, (by * TALL + row) * tall];
      at[count] = row * WIDE + col;
      clump[count] = 255 * noise(x / CLUMP, y / CLUMP);
      phase[count] = ((x * 0.1 + y * 0.06) * 41 + 90 * noise(x / 6 + 500, y / 6)) & 255;
      count++;
    }
  if (!count) return block;
  const cut = <T extends { slice(from: number, to: number): T }>(list: T) => list.slice(0, count);
  return Object.assign(block, {
    count,
    at: cut(at),
    ground: cut(kinds),
    flags: cut(flags),
    along: cut(along),
    heading: cut(heading),
    clump: cut(clump),
    phase: cut(phase),
  });
}

/** What is known of one of them who is to stand up. */
type Rising = {
  dice: number;
  /** How far the image is, m, and which way. */
  near: number;
  toX: number;
  toY: number;
  wields: boolean;
  holds: boolean;
  carries: boolean;
  own: number;
  shirt: Ink;
  rule: number;
};
/** Their faces, over shoulders in the shade of all those heads, and yet less bright than what they came to see. */
const FACE: Ink = 0xd0946c;
/** How tall they are, m, to tell whether any of it shows. */
const REACH = 1.6;

/** What paints a block of them in this picture: where its first character is on the stage. */
function painter(
  stage: Stage,
  frame: FestiveFrame,
  look: CrowdLook,
  event: ProcessionRoute,
  theirs: Uint8Array,
) {
  const { cols, rows, wide, tall, marks, light, time } = stage;
  const { mood, sights, walked = 0, pushed = 0, candles = 0, within } = look;
  const [left, top] = stage.corner;
  const size = scaleOf(stage);
  const busts = size <= 2;
  const street = event.kind === 'procession' || event.kind === 'parade';
  const layout = street ? formationLayout(event) : undefined;
  const progress = frame.event!.progress;
  const head = layout?.head(progress) ?? 0;
  const thick = event.kind === 'mass' ? PROCESSION.throng.mass : PROCESSION.throng.bank;
  const [clothes, hair] = [CLOTHES[mood], HAIR[mood]];
  const waves = look.waves.filter(({ from }) => time >= from);
  const swings = (time * 0.17 * 256) & 255;
  const flutter = Math.floor(time * 5),
    lick = Math.floor(time * 6);
  const lit = ease(0.25, 0.8, frame.night);
  // The ushers keep those at a Mass in close blocks.
  const thins = event.kind === 'mass' ? THINS / 3 : THINS;
  // So small that they are but a grain, they are as bright as the sun makes them, or their candles.
  const glows = !busts && lit > 0 && candles > 0;
  // The yellow of the feast is as bright as it is by day up close too.
  const bright = busts ? mood === 'procession' && !lit : (mood !== 'parade' && !lit) || glows;
  const grain = bright ? On.land | On.lit : On.land;
  // One of several holds one sooner than each of them does.
  const several = size === 3 ? 1.5 : size > 3 ? 2.2 : 1;
  const { cover, gale, wet } = frame.weather;
  const umbrellas = umbrellasOf(COVERS[mood], frame.weather),
    coats = raincoatsOf(frame.weather);
  const stays = 1 - HOME.rain * cover - HOME.storm * gale;
  // Rain and wind put out what no umbrella or hand is held over.
  const burns = candles * (1 - 0.35 * cover) * (1 - 0.55 * gale);
  const [wr, wg, wb] = [WARM >> 16, (WARM >> 8) & 255, WARM & 255];
  /** Fewer handkerchiefs go up in the rain. */
  const waved = 1 - 0.55 * cover;
  /** The tips of the open umbrellas, by where they are and which they are, and how much each is swung. */
  const tips: number[] = [];
  const thin = mood === 'parade';
  const strays = new Map<number, [off: number, col: number, row: number, c: number, r: number, share: number]>(); // prettier-ignore
  const [roomy, high] = canopyRoom(size);
  /** How far whoever is at a place takes part in what runs through them, 0-1. */
  const taking = (x: number, y: number, does: Wave['does']) => {
    let most = 0;
    for (const wave of waves) {
      if (wave.does !== does) continue;
      const [dx, dy] = [wave.x - x, wave.y - y];
      const off = Math.sqrt(dx * dx + dy * dy);
      const age = time - wave.from - off / wave.speed;
      if (off > wave.reach || age < 0 || age > wave.lasts) continue;
      const share = 1 - 0.6 * (off / wave.reach) ** 2;
      most = Math.max(most, does === 'kerchief' ? share : share * Math.min(1, (wave.lasts - age) / 4)); // prettier-ignore
    }
    return most;
  };
  /** Warm light of theirs on a character and what is round it. */
  const warmed = (m: number, warm: number) => {
    light[m] = light[m]! + wr * warm;
    light[m + 1] = light[m + 1]! + wg * warm;
    light[m + 2] = light[m + 2]! + wb * warm;
  };

  /** Opens the umbrellas over them: whole ones, over whoever stands there but nothing else. */
  const open = () => {
    let covered = 0;
    for (const [, ...stray] of strays.values()) tips.push(...stray);
    for (let n = 0; n < tips.length; n += 5) {
      const [col, row, c, r, share] = [tips[n]!, tips[n + 1]!, tips[n + 2]!, tips[n + 3]!, tips[n + 4]!]; // prettier-ignore
      // Not where another one is already.
      if (strays.size && col >= 0 && row >= 0 && col < cols && row < rows)
        if ([-1, 1].some((by) => theirs[row * cols + clamp(col + by, 0, cols - 1)] === 2)) continue;
      const [x, y] = [(col + 0.5) * wide, (row + 0.5) * tall];
      const swung = taking(x, y, 'kerchief');
      const own = hash(c, r);
      const turned = Math.floor(time * (swung > 0.4 ? WHIRLS : TURNS));
      // Whoever has a candle under it lights it up from below, and no rain puts that out.
      const burns = lit && (own & 0xff) / 256 < Math.max(candles, taking(x, y, 'candle')) ? lit : 0;
      const gust = 0.16 * gale * Math.max(0, SINES[(c * 5 + r * 3 - Math.floor(time * 90)) & 255]!);
      relief?.stand(col, row).look(CANOPY);
      for (let j = -(high >> 1); j <= high >> 1; j++)
        for (let i = -((roomy - 1) >> 1); i <= roomy >> 1; i++) {
          const [a, b] = [col + i, row + j];
          if (a < 0 || b < 0 || a >= cols || b >= rows) continue;
          const at = b * cols + a;
          if (!relief && marks[at * 4 + 3] && !theirs[at]) continue;
          const over = canopyAt(size, c + i, r + j, share, turned, gale);
          if (!over) continue;
          let { ink } = over;
          if (swung) ink = mix(ink, CLOTH, 0.4 * swung);
          else if (gust) ink = mix(ink, CLOTH, gust);
          // In the dark they are but shapes, except for those with a light under them.
          if (lit) ink = burns ? mix(ink, WARM, 0.5 * lit) : mix(ink, 0, 0.36 * lit);
          if (relief) {
            relief.put(relief.dc + i, relief.dr + j, CANOPY, over.glyph, ink, On.land | On.lit);
            theirs[at] = 2;
            covered++;
            const lies = burns ? inStage(col + relief.dc + i, row + relief.dr + j) : -1;
            if (lies >= 0) warmed(lies * 4, 0.16 * lit);
            continue;
          }
          mark(at, over.glyph, ink, On.land | On.lit);
          theirs[at] = 2;
          // A tree over its tip hides all of it.
          stage.hearts[at * 2] = MIDDLE - i;
          stage.hearts[at * 2 + 1] = MIDDLE - j;
          covered++;
          if (burns) warmed(at * 4, 0.16 * lit);
        }
    }
    return covered;
  };
  /** How high up umbrellas are held, m. */
  const CANOPY = 2.15;
  const { stand } = stage;
  const relief = stand?.relief;
  /**
   * Somebody in full, on a map that leans: their head over the shoulders of whoever stands in front of
   * them, their hands and what those hold over their head, and here and there a child on their back.
   * Returns where their head is seen, as a character of the stage, or -1.
   */
  const rise = (who: Rising) => {
    const { dice, near, wields, holds, carries, shirt, own, rule, toX, toY } = who;
    const { figure, overhead } = stand!;
    const reaches = near < ARMS && near > 3 && own < (carries ? 0.15 : 0.34);
    // Most who hold up a cloth do it with one hand, and those round the image reach out for it.
    const arms: Arms = reaches ? (own < 0.1 ? 'up' : dice & 1 ? 'left' : 'right') : wields ? (dice & 1 ? 'left' : 'right') : carries ? 'out' : 'down'; // prettier-ignore
    const hairs = hair[(dice >> 6) & 7]!;
    const facing = !toX && !toY ? 0 : relief!.faces(toX, toY);
    const head = figure(
      relief!,
      { coat: mix(shirt, 0, carries ? 0.5 : 0.28), hair: hairs, face: facing > 0.5 ? FACE : undefined, sleeves: SKIN, arms, pressed: true, on: rule }, // prettier-ignore
      0,
      // No two rows of heads are as high.
      1.5 + 0.06 * ((dice >> 9) & 3),
    );
    if (wields)
      overhead(relief!, head, 0.55, arms === 'left' ? -1 : 1, FLUTTERS[(flutter + (dice >> 2)) & 3]!, CLOTH, rule | On.lit); // prettier-ignore
    else if (holds) {
      const at = (lick + dice) & 3;
      overhead(relief!, head, 0.1, 1, FLAMES[at]!, at & 1 ? 0xffb63c : 0xffe48a, rule | On.lit);
    } else if (((dice >> 5) & 63) === 7 && near > ARMS) {
      const child = { coat: clothes[(dice >> 11) & 15]!, hair: hairs, slim: true, on: rule };
      figure(relief!, child, 1.3, 0.9);
    }
    return inStage(relief!.col + head.across, relief!.row + head.down);
  };
  const inStage = (col: number, row: number) =>
    col < 0 || row < 0 || col >= cols || row >= rows ? -1 : row * cols + col;
  const mark = (i: number, glyph: string, ink: Ink, rule: number) => {
    const m = i * 4;
    marks[m] = ink >> 16;
    marks[m + 1] = (ink >> 8) & 255;
    marks[m + 2] = ink & 255;
    marks[m + 3] = NUMBERS[glyph.charCodeAt(0)]!;
    stage.rules[i] = rule;
    theirs[i] = 1;
  };

  const paint = (block: Block, col0: number, row0: number) => {
    let drawn = 0,
      covered = 0;
    for (let n = 0; n < block.count; n++) {
      const place = block.at[n]!;
      const col = col0 + (place % WIDE),
        row = row0 + Math.floor(place / WIDE);
      const inside = col >= 0 && row >= 0 && col < cols && row < rows;
      if (!inside && !(umbrellas && size < 4)) continue;
      if (col < -EDGE || row < -EDGE || col >= cols + EDGE || row >= rows + EDGE) continue;
      const i = row * cols + col;
      if (inside && marks[i * 4 + 3]) continue;
      const x = (col + 0.5) * wide,
        y = (row + 0.5) * tall;
      if (within && (x - within.x) ** 2 + (y - within.y) ** 2 > within.far ** 2) continue;

      let near = Infinity,
        nearest = 0,
        toX = 0,
        toY = 0;
      for (let k = 0; k < sights.length; k++) {
        const sight = sights[k]!;
        const [dx, dy] = [sight.x - x, sight.y - y];
        const off = Math.sqrt(dx * dx + dy * dy);
        if (off >= near) continue;
        near = off;
        nearest = k;
        toX = dx;
        toY = dy;
      }
      const flags = block.flags[n]!;
      // Whoever marches in a parade is drawn with it.
      if (mood === 'parade' && flags & 2) continue;
      let density = street ? movingDensity(event, head - block.along[n]!, flags, layout) : thick;
      if (!density) continue;
      // Thick round the image and ragged elsewhere.
      if (near < ARMS * 1.5) density = 0.98;
      else density *= (1.04 - thins * (1 - block.clump[n]! / 255)) * stays;
      // Of the several that a character stands for there is nearly always one.
      if (!busts) density = Math.sqrt(density);

      // Those on the street walk, and all rock from foot to foot as a slow wave goes through them.
      const angle = block.heading[n]!;
      if (umbrellas && size < 4 && near > BARE && density > 0.3) {
        // They don't sway, nor are they pushed, or one would be torn apart.
        const on = flags & 2 ? walked : 0;
        const c = left + col - Math.round((on * COSINES[angle]!) / wide),
          r = top + row + Math.round((on * SINES[angle]!) / tall);
        const share = umbrellas * Math.min(1, density * 1.6);
        const [tc, tr] = tipOf(size, c, r);
        if (tc === c && tr === r) {
          if (canopyAt(size, c, r, share)) tips.push(col, row, c, r, share);
        } else if (thin && canopyAt(size, tc, tr, share)) {
          // Where only a row or two of them stand, whoever is nearest to where it would be has it.
          const key = tr * 0x100000 + tc;
          const off = Math.abs(tc - c) + 4 * Math.abs(tr - r);
          const [was] = strays.get(key) ?? [Infinity];
          if (off < was) strays.set(key, [off, col, row, tc, tr, share]);
        }
      }
      if (!inside) continue;
      const walks = flags & 2 ? walked + pushed * Math.max(0, 1 - near / PUSH) : 0;
      const sway = SINES[(block.phase[n]! + swings) & 255]!;
      const shift = size < 4 && sway > 0.55 ? 1 : 0;
      const c = left + col - shift - Math.round((walks * COSINES[angle]!) / wide),
        r = top + row + Math.round((walks * SINES[angle]!) / tall);

      let who: number,
        part = Part.head,
        /** Which of those of their run they are. */
        whose = 0;
      if (busts) {
        const along = c + (hash(r, 77) & 7);
        const run = along >> 3;
        const kind = hash(run, r) & 7;
        part = PARTS[kind]![along & 7]!;
        whose = WHOSE[kind]![along & 7]!;
        who = hash(run * 8 + whose, r);
      } else who = hash(c, r);
      // From far up one is a character, like any of them.
      const over =
        umbrellas && size > 3 && near > BARE && density > 0.3
          ? canopyAt(size, c + shift, r, umbrellas)
          : undefined;
      if (!over && (who & 0xffff) / 65536 >= density) continue;
      const dice = who >>> 16;
      const carries = near < BEARERS && mood === 'procession';
      let shirt = clothes[size < 4 ? dice & 15 : ((dice & 15) * 11) >> 4]!;
      if (mood === 'procession' && (dice & 0xff) < GROUP.share * 256) {
        // Those on the street keep to their groups, which walk along with them.
        const frays = ((dice >> 8) & 7) * (GROUP.frays / 8);
        if (carries) shirt = pushers(nearest);
        else if (flags & 2)
          shirt = SHIRTS[hash(Math.floor((c * wide + frays) / GROUP.long), Math.floor((r * tall + frays) / GROUP.long)) % SHIRTS.length]!; // prettier-ignore
      }

      // Whose hands are up, and with what.
      let cloth = near < 40 && near > ARMS && mood !== 'mass' ? 0.2 * (1 - near / 40) : 0;
      if (!carries) cloth = Math.max(cloth, taking(x, y, 'kerchief'));
      const swung = over ? cloth : 0;
      cloth *= waved;
      const flame = Math.max(burns, taking(x, y, 'candle'));
      const own = ((dice >> 4) & 0xff) / 256;
      if (own < coats) shirt = RAINCOATS[dice & 3]!;
      // What is wet through is darker.
      else if (cover) shirt = mix(shirt, 0, 0.3 * wet * cover);
      // Not all of them all the time.
      const wields = cloth > 0 && (own * 7 + flutter * 0.11 + (dice & 7) * 0.31) % 1 < cloth;
      const holds =
        !wields &&
        lit > 0 &&
        ((dice >> 3) & 0xff) / 256 <
          (flame < 0.5 && several > 1 ? 1 - (1 - flame * lit) ** several : flame * lit);

      if (relief) {
        const { dc, dr } = relief.stand(col, row).look(REACH);
        // Right below the eye they are as on a flat map.
        if (dc || dr) {
          if (part !== Part.head) continue;
          // Somebody and the shoulders under their head take two rows: they stand like bricks.
          // From above there is room for one in every row, as on a flat map.
          if (busts ? isUpright(dc, dr) && (whose + r) & 1 : (c + r) & 1) continue;
          const dims = lit * 0.18 * (1 - flame);
          const lies = rise({ dice, near, wields, holds, carries, own, rule: grain, toX, toY, shirt: dims ? mix(shirt, 0, dims) : shirt }); // prettier-ignore
          theirs[i] = 1;
          drawn++;
          if (lies >= 0 && lit && flame)
            for (const beside of [-1, 0, 1])
              if (theirs[lies + beside] !== undefined) warmed((lies + beside) * 4, lit * (0.1 + 0.42 * flame)); // prettier-ignore
          continue;
        }
      }
      let glyph: string,
        ink: Ink,
        rule: number = grain;
      if (over) {
        ({ glyph, ink } = over);
        if (swung > 0.4) ink = mix(ink, CLOTH, 0.4 * swung);
        // A candle under it lights it up from below; without one it keeps its color, but darker.
        if (lit) ink = own < Math.max(candles, flame) ? mix(ink, WARM, 0.5 * lit) : mix(ink, 0, 0.12 * lit); // prettier-ignore
        // They are the brightest of all under a dark sky.
        rule |= On.lit;
        covered++;
      } else if (part === Part.none) {
        if (!wields) continue;
        glyph = FLUTTERS[(flutter + dice) & 3]!;
        ink = CLOTH;
      } else if (wields) {
        glyph = part === Part.head && busts ? '@' : FLUTTERS[(flutter + (dice >> 2)) & 3]!;
        ink = part === Part.head && busts ? hair[(dice >> 6) & 7]! : CLOTH;
        rule |= On.lit;
      } else if (holds && part !== Part.left && (part === Part.right || !busts)) {
        const at = (lick + dice) & 3;
        glyph = FLAMES[at]!;
        ink = at & 1 ? 0xffb63c : 0xffe48a;
        rule |= On.lit;
      } else if (busts) {
        if (part === Part.head) {
          glyph = HEADS[(dice >> 6) & 7]!;
          // A raincoat has a hood.
          ink = own < coats ? mix(shirt, CLOTH, 0.35) : hair[(dice >> 6) & 7]!;
        } else if (near < ARMS && near > 4 && own < (carries ? 0.2 : 0.45)) {
          glyph = toX * toY < 0 ? '/' : '\\';
          ink = SKIN;
        } else {
          glyph = '#';
          ink = part === Part.left ? mix(shirt, CLOTH, 0.12) : mix(shirt, 0, 0.3);
        }
      } else {
        // From farther up some are but the dark of their hair, or the ground between them.
        const shade = ((dice >> 8) & 0xff) / 256;
        glyph = (size === 3 ? ONES : MANY)[(dice >> 5) & 7]!;
        ink =
          shade < (size < 4 ? 0.26 : 0.18) || (carries && shade < 0.4)
            ? mix(hair[(dice >> 3) & 7]!, 0, 0.2)
            : mix(shirt, 0, size < 4 ? 0.36 * (1 - shade) : 0.2 * (1 - shade) + 0.08 * (1 - sway));
      }
      // After dark what is lit stands out from those who hold it.
      if (lit && glyph !== '*' && glows && !over)
        ink = mix(mix(ink, WARM, 0.3 * lit), 0, 0.22 * lit);
      else if (lit && !(rule & On.lit)) ink = mix(ink, 0, 0.18 * lit * (1 - flame));
      mark(i, glyph, ink, rule);
      drawn++;
      // By candlelight all of them glow a little, and more so where more are lit.
      if (lit && flame)
        warmed(i * 4, lit * (0.1 + 0.42 * flame) * (0.8 + 0.2 * SINES[(block.phase[n]! * 3 + lick * 9) & 255]!)); // prettier-ignore
    }
    return [drawn, covered] as const;
  };
  return { paint, open };
}
