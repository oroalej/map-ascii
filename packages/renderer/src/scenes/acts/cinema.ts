import type { Act } from '../act';
import { film, type Seen } from '../film';
import { person } from '../people';
import { sprite } from '../sprite';
import { clamp, dimmed, ease, mix, On, type Ink, type Plan, type Stage } from '../stage';

/** So many characters from wall to wall at least, or nobody could follow the film. */
const LEAST = 40;
/** How wide a curtain is, and each lamp's part of a wall, in characters. */
const DRAPE = 5,
  LAMP_ROWS = 6;
/** Rows of seats, how many rows each takes, and how many characters each seat. */
const ROWS = 5,
  SEAT = [5, 2] as const;
/** Seconds the lamps take to go out and the curtain to open, and then until the film begins. */
const DARKENS = 1.8,
  STARTS = 0.7;

const WALL: Ink = 0xb07a58,
  VELVET: Ink = 0xd03a40,
  GOLD: Ink = 0xffc65c,
  WARM: Ink = 0xffb050,
  BEAM: Ink = 0xe8f0ff;
/** Seen from behind: hair, and what they wear. */
const HAIR: readonly Ink[] = [0x7a5a48, 0x64483c, 0x8a6a50];
const SHIRTS: readonly Ink[] = [0xf0eee6, 0xd8b088, 0x8fb0d8, 0xe0a0a8, 0xc8cca0, 0xb8a8d8];

/** On its stand, with its lens to the screen; its two reels turn. */
const PROJECTOR: Plan = {
  glyphs: ['   ||   ', ' [####] ', '(O)##(O)', '  /##\\  '],
  parts: ['   ll   ', ' bbbbbb ', 'rrrbbrrr', '  ssss  '],
  inks: { l: 0xffffff, b: 0x9aa4b8, r: 0xd8dfec, s: 0x6a7080 },
};
const SPOKES = ['|', '/', '-', '\\'];

type Hall = {
  /** The column in its middle, how far its walls are from there, and its first row. */
  middle: number;
  half: number;
  top: number;
  /** The screen's columns and rows. */
  screen: readonly [number, number];
  /** The first row of seats, the projector's, and the front of the house. */
  seats: number;
  booth: number;
  front: number;
};
function hallOf(stage: Stage, x: number, y: number, wide: number): Hall {
  const half = Math.round(Math.max(LEAST, wide / stage.wide) / 2);
  const cols = 2 * (half - DRAPE - 1) + 1;
  // As wide as a film is for its height.
  const rows = Math.round((cols * stage.wide) / stage.tall / 1.62);
  const deep = 2 + rows + 1 + ROWS * SEAT[1] + PROJECTOR.glyphs.length + 7;
  const top = Math.floor(y / stage.tall - deep / 2);
  const seats = top + rows + 4;
  const booth = seats + ROWS * SEAT[1];
  return { middle: Math.floor(x / stage.wide), half, top, screen: [cols, rows], seats, booth, front: booth + PROJECTOR.glyphs.length }; // prettier-ignore
}

export const cinema: Act<'cinema'> = (stage, { at, wide, holds, sign }, time, seed) => {
  const [x, y] = stage.spot(at);
  if (!stage.sees(x, y, wide * 1.5)) return;
  const hall = hallOf(stage, x, y, wide);
  const { middle, half, top, screen, booth, front } = hall;
  const since = stage.still ? Math.max(time, holds + DARKENS + STARTS + 2) : time;
  /** How dark the hall is by now, and how far the curtain has opened, 0-1. */
  const dark = ease(holds, holds + DARKENS, since);
  const runs = since - holds - DARKENS - STARTS;

  // Bare floor within the walls.
  for (let row = top; row < front; row++)
    for (let col = middle - half; col <= middle + half; col++) {
      const wall = row === top || Math.abs(col - middle) === half;
      if (wall) stage.set(col, row, row === top ? '#' : '|', dimmed(WALL, 0.25 + 0.4 * dark));
      else stage.clear(col, row);
    }
  const left = middle - (screen[0] >> 1);
  const seen: Seen = runs > 0 ? film(stage, runs, [left, top + 2], screen) : { light: 0, at: 0 };
  drapes(stage, hall, dark, seen.light);
  lamps(stage, hall, 1 - dark);
  if (runs > 0) beam(stage, hall, seen.light);
  audience(stage, hall, since, holds, seen, seed);

  // Whoever turns the crank stands beside it.
  const reel = SPOKES[stage.beat(runs > 0 ? 9 : 0.01) & 3]!;
  const glyphs = PROJECTOR.glyphs.map((line) => line.replaceAll('O', reel));
  sprite(stage, { ...PROJECTOR, glyphs }, middle - 4, booth, 0);
  person(stage, 'townsfolk', seed * 64 + 1, (middle + 8.5) * stage.wide, (booth + 2) * stage.tall, Math.PI, { stands: runs > 0 ? stage.beat(5) & 1 : 0 }); // prettier-ignore
  if (runs > 0) stage.set(middle, booth, '*', 0xffffff, On.lit);
  house(stage, hall, sign);
};

/** What a fold of a curtain is made of, from its ridge to its hollow. */
const FOLDS = '#H|:';
/** Folds of velvet to both sides of the screen, and over it until they open; a fringe above. */
function drapes(
  stage: Stage,
  { middle, half, top, screen: [cols, rows] }: Hall,
  open: number,
  light: number,
) {
  // prettier-ignore
  const covers = Math.round((1 - open) * (cols / 2 + 0.5));
  for (let row = top + 1; row <= top + rows + 1; row++)
    for (let off = 0; off < half; off++)
      for (const side of [-1, 1]) {
        const cloth = off > cols / 2 || off > cols / 2 - covers;
        const fringe = row === top + 1;
        if (!cloth && !fringe) continue;
        const fold = off % FOLDS.length;
        const shine = 0.62 - 0.3 * open + 0.5 * light * clamp(1 - (off - cols / 2) / DRAPE);
        const ink = dimmed(VELVET, clamp(1 - shine - (fold === 1 ? 0.25 : fold ? 0 : -0.15)));
        if (fringe)
          stage.set(middle + side * off, row, off % 2 ? '#' : 'W', mix(ink, GOLD, 0.45), On.lit); // prettier-ignore
        else stage.set(middle + side * off, row, FOLDS[fold]!, ink, On.lit);
      }
  for (let off = -half + 1; off < half; off++)
    stage.set(middle + off, top + rows + 2, '=', mix(0x4a3a30, BEAM, 0.55 * light), On.lit);
}

/** Lamps down both walls, as bright as `on`, 0-1. */
function lamps(stage: Stage, { middle, half, seats, booth }: Hall, on: number) {
  if (on <= 0.02) return;
  for (let row = seats; row < booth + 2; row += LAMP_ROWS)
    for (const side of [-1, 1]) {
      const col = middle + side * (half - 1);
      stage.set(col, row, '*', dimmed(0xffe0a0, 1 - on), On.lit);
      stage.set(col, row + 1, '"', dimmed(GOLD, 1 - on), On.lit);
      stage.glow(col * stage.wide, row * stage.tall, stage.wide * 22, WARM, 0.75 * on);
    }
}

/** The light from the projector: its edges, and the dust that drifts through it. */
function beam(stage: Stage, { middle, top, screen: [cols, rows], booth }: Hall, light: number) {
  // prettier-ignore
  const from = top + rows + 3;
  const high = booth - from;
  for (let row = from; row < booth; row++) {
    const share = (booth - row) / (high + 1);
    const half = (cols / 2) * share;
    const reach = Math.round(half);
    for (let off = -reach; off <= reach; off++) {
      const edge = Math.abs(off) === reach && reach > 0;
      const near = 1 - share * 0.5;
      const strength = near * (0.6 + 0.4 * light);
      if (edge) {
        stage.set(middle + off, row, off < 0 ? '\\' : '/', dimmed(BEAM, 1 - strength), On.lit); // prettier-ignore
        continue;
      }
      // Motes, and more of them where the light is the closest.
      const mote = stage.dice((row & 63) * 256 + off + 128, stage.beat(3, stage.dice(off + 128, 84)) & 1023); // prettier-ignore
      if (mote > 0.3 + 0.7 * near ** 3) continue;
      stage.set(middle + off, row, mote < 0.05 ? "'" : mote < 0.3 ? '.' : ':', dimmed(BEAM, mote < 0.05 ? 0.15 : 1 - 0.65 * strength), On.lit); // prettier-ignore
    }
  }
}

/** From behind, a head over two shoulders; they come in and sit down until the lamps go out. */
function audience(
  stage: Stage,
  { middle, half, seats }: Hall,
  time: number,
  holds: number,
  { light, moves, at }: Seen,
  seed: number,
) {
  // prettier-ignore
  const aisle = 2;
  const each = Math.floor((half - 3 - aisle) / SEAT[0]);
  for (let row = 0; row < ROWS; row++)
    for (let n = 0; n < each * 2; n++) {
      const own = seed * 1024 + row * 64 + n;
      // One in ten seats stays empty, and half of them are taken already.
      const comes = stage.dice(own, 85) * 1.9 - 0.9;
      if (stage.dice(own, 86) < 0.1 || time < comes * holds) continue;
      const side = n < each ? -1 : 1;
      const off = aisle + 2 + (n % each) * SEAT[0] + (row & 1) * 2;
      let col = middle + side * off,
        top = seats + row * SEAT[1];
      const beat = stage.beat(5, stage.dice(own, 87)) & 1;
      const laughs = moves === 'laughs' && at > 0.15 && stage.dice(own, 88) < 0.7;
      const ducks = moves === 'ducks' && at > 0.72 && stage.dice(own, 88) < 0.75;
      // The film's light is on their hair and shoulders, the most on those in front.
      const near = 1 - (row / ROWS) * 0.55;
      const lit = (ink: Ink, share: number) =>
        dimmed(mix(ink, BEAM, 0.45 * light * near), clamp(1 - 0.34 - share * (0.25 * (1 - ease(holds, holds + DARKENS, time)) + 0.7 * light * near))); // prettier-ignore
      const shirt = SHIRTS[Math.floor(stage.dice(own, 89) * SHIRTS.length)]!;
      const hair = HAIR[Math.floor(stage.dice(own, 90) * HAIR.length)]!;
      if (laughs && beat) col += stage.dice(own, 91) < 0.5 ? 1 : -1;
      if (ducks) top++;
      else stage.set(col, top, stage.dice(own, 92) < 0.25 ? '8' : '@', lit(hair, 1), On.lit);
      const arms = laughs && beat ? ['/', '\\'] : ['(', ')'];
      const body = ducks ? '@' : '#';
      stage.set(col - 1, top + (ducks ? 0 : 1), arms[0]!, lit(shirt, 0.9), On.lit);
      stage.set(col, top + (ducks ? 0 : 1), body, lit(ducks ? hair : shirt, 0.8), On.lit);
      stage.set(col + 1, top + (ducks ? 0 : 1), arms[1]!, lit(shirt, 0.9), On.lit);
    }
}

/** How far its doors are from the middle, as a share of the half, and how wide each is. */
const DOORS = 0.6,
  DOOR = 3;
/** Its front on the street: a row of bulbs, the sign, and two open doors full of light. */
function house(stage: Stage, { middle, half, front }: Hall, sign?: string) {
  const { wide, tall } = stage;
  const on = stage.beat(5);
  for (let off = -half - 1; off <= half + 1; off++) {
    const col = middle + off;
    // Every fourth bulb is the brightest, and it runs along them.
    const bulb = (off & 1) === 0;
    const bright = (((off >> 1) + on) & 3) === 0;
    for (const row of [front, front + 3])
      stage.set(col, row, bulb ? (bright ? '*' : 'o') : '=', bulb ? (bright ? 0xfff4c8 : 0xe0953c) : 0x8a5a3c, On.lit); // prettier-ignore
    for (const row of [front + 1, front + 2]) stage.clear(col, row);
    const fromDoor = Math.abs(Math.abs(off) - Math.round(half * DOORS));
    for (let down = 4; down <= 6; down++)
      if (fromDoor <= DOOR) stage.set(col, front + down, down === 4 ? '#' : '=', mix(0xffe6a0, 0xb06a24, (down - 4) * 0.35), On.lit); // prettier-ignore
      else stage.set(col, front + down, fromDoor === DOOR + 1 ? 'H' : '#', fromDoor === DOOR + 1 ? 0xf0d8a8 : dimmed(0xd89a6a, 0.1 * down)); // prettier-ignore
  }
  const name = [...(sign ?? '')];
  const from = middle - name.length * 2 + 2;
  name.forEach((letter, i) => {
    if (letter === ' ') return;
    // Each letter in a frame of its own light.
    stage.set(from + i * 4, front + 1, letter, 0xffffff, On.lit);
    stage.set(from + i * 4, front + 2, '"', 0xffa040, On.lit);
    stage.set(from + i * 4 - 1, front + 1, '[', 0xff9a40, On.lit);
    stage.set(from + i * 4 + 1, front + 1, ']', 0xff9a40, On.lit);
  });
  for (const side of [-1, 1])
    stage.glow((middle + side * half * DOORS) * wide, (front + 7) * tall, wide * 24, WARM, 0.6);
}
