import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { evenly, noise } from '../noise';
import { person, roomOf } from '../people';
import { clamp, mix, On, type Ink, type Stage } from '../stage';

/** Water shows on the ground and on the river; roofs and the crowns of trees stay above it. */
const WET = On.land | On.water | On.under;
/** Brown with mud: from the troughs of its ripples to their crests. */
const SHADES = 12;
const MUD: readonly Ink[] = Array.from({ length: SHADES }, (_, i) =>
  mix(0x4e3820, 0xc8a26c, i / (SHADES - 1)),
);
/** Its surface, from the troughs to the crests. */
const RIPPLES = '-~~==~~=%';
const FOAM = 0xfff6e4;
const FOAMS = ':*o%';
/** How far it flows in a second, characters. */
const CURRENT = 5;
/** How wide the foam is at its edge, characters. */
const FRINGE = 4;
/** How far apart eddies can be, characters. */
const WHIRL = 20;
/** How many things float by. */
const FLOTSAM = 90;

export const flood: Act<'flood'> = (stage, act, time, seed) => {
  const { along, reach, seconds, refuges = [] } = act;
  const { cols, rows, wide, tall, rules } = stage;
  const [homeX, homeY] = stage.spot(along[0]!);
  const [home, line] = [Math.floor(homeX / wide), Math.floor(homeY / tall)];
  const [endX, endY] = stage.spot(along.at(-1)!);
  const long = Math.hypot(endX - homeX, endY - homeY) || 1;
  // It all goes the way the river goes, however that winds.
  const [flowX, flowY] = [(endX - homeX) / long, (endY - homeY) / long];
  const [goneX, goneY] = [flowX * CURRENT * time, (flowY * CURRENT * time * wide) / tall];
  // It comes fast at first, and slower as it spreads.
  const risen = reach * (1 - (1 - clamp(time / seconds)) ** 1.7);
  const bank = banksOf(stage, along);
  // Low ground goes under first: how far in the water a place is, m; below 0 if it is dry.
  const deep = evenly(cols, rows, (col, row) => {
    const low = noise((col - home) * 0.05, (row - line) * 0.09, 61);
    return risen * (0.35 + 1.3 * low) - bank(col, row);
  });
  const edge = FRINGE * wide;
  for (let row = 0; row < rows; row++) {
    const v = row - line - goneY;
    const eddyRow = Math.floor(((row - line) * 2) / WHIRL);
    let eddy = NaN;
    let turns = false;
    for (let col = 0; col < cols; col++) {
      let under = deep(col, row);
      // Its edge is ragged.
      if (under < edge * 2) under += (stage.grain(col, row, 62) - 0.5) * edge;
      if (under <= 0) continue;
      if (stage.taken(col, row)) {
        // What the scene has put on the river floats here too.
        const i = row * cols + col;
        if (rules[i]! & On.water) rules[i] = rules[i]! | WET;
        continue;
      }
      // The pattern of its ripples goes down with the current.
      const u = col - home - goneX;
      let swell = noise(u * 0.11, v * 0.26, 63) * 0.6 + noise(u * 0.31 - time * 0.4, v * 0.7, 64) * 0.4; // prettier-ignore
      // Here and there it turns round on itself.
      const eddyCol = Math.floor((col - home) / WHIRL);
      if (eddyCol !== eddy) {
        eddy = eddyCol;
        turns = stage.dice(eddyCol * 211 + eddyRow, 69) < 0.4;
      }
      if (turns) {
        const dx = col - home - (eddyCol + 0.5) * WHIRL;
        const dy = (row - line) * 2 - (eddyRow + 0.5) * WHIRL;
        const off = Math.hypot(dx, dy) / (WHIRL / 2);
        if (off < 1) {
          const arms = 0.5 + 0.5 * Math.sin(2 * Math.atan2(dy, dx) - off * 7 - time * 2.6);
          swell += (0.22 + 0.62 * arms - swell) * (1 - off * off);
        }
      }
      if (under < edge) {
        const foam = mix(FOAM, MUD[SHADES - 1]!, clamp(under / edge) * 0.8);
        stage.set(col, row, FOAMS[Math.floor(clamp(swell * 1.6 - 0.3) * 3.99)]!, foam, WET);
        continue;
      }
      const lift = clamp((swell - 0.2) * 1.65);
      const ripple = RIPPLES[Math.floor(lift * (RIPPLES.length - 0.01))]!;
      stage.set(col, row, ripple, MUD[Math.floor(lift * (SHADES - 0.01))]!, WET);
    }
  }
  flotsam(stage, [flowX, flowY], deep, time, seed);
  refuges.forEach((at, n) => stranded(stage, stage.spot(at), seed * 64 + n * PARTY));
};

/** How many people wait on a roof together. */
const PARTY = 3;
/** They stand close to each other, and take turns to wave a cloth. */
function stranded(stage: Stage, [x, y]: readonly [number, number], first: number) {
  const [broad, high] = roomOf(stage);
  for (let n = 0; n < PARTY; n++) {
    const own = first + n;
    const waves = stage.dice(own, 70 + stage.beat(0.3, stage.dice(own, 71))) < 0.6;
    person(stage, 'townsfolk', own, x + (n - 1) * broad, y + (n & 1) * high * 0.4, Math.PI / 2, {
      stands: waves ? stage.beat(3, stage.dice(own, 72)) & 1 : 0,
      ...(waves && { does: 'kerchief' }),
    });
  }
}

/** What it has carried off, each `share` of the way through them all. */
const LOOSE: readonly { share: number; look: string; ink: Ink }[] = [
  { share: 0.4, look: '=#=', ink: 0xd9b27a },
  { share: 0.6, look: '%', ink: 0x6fae4a },
  { share: 0.8, look: '[]', ink: 0xe07a4a },
  { share: 1, look: '@', ink: 0xb8d8f0 },
];

/** Boards, branches, crates and barrels that go down on the current. */
function flotsam(
  stage: Stage,
  [flowX, flowY]: readonly [number, number],
  deep: (col: number, row: number) => number,
  time: number,
  seed: number,
) {
  const [homeX, homeY] = stage.spot([0, 0]);
  const [across, down] = [stage.width + stage.wide * 20, stage.height + stage.tall * 20];
  for (let n = 0; n < FLOTSAM; n++) {
    const own = seed * 128 + n;
    const gone = time * stage.wide * CURRENT * (0.8 + 0.4 * stage.dice(own, 65));
    const bob = Math.sin(time * 0.8 + own) * stage.wide * 1.5;
    const x = wrap(homeX + stage.dice(own, 66) * across + flowX * gone - flowY * bob, across);
    const y = wrap(homeY + stage.dice(own, 67) * down + flowY * gone + flowX * bob, down);
    const [col, row] = [Math.floor(x / stage.wide) - 10, Math.floor(y / stage.tall) - 10];
    if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) continue;
    if (deep(col, row) < stage.wide * 4) continue;
    const { look, ink } = LOOSE.find(({ share }) => stage.dice(own, 68) < share)!;
    [...look].forEach((glyph, i) => stage.set(col + i, row, glyph, ink, WET));
  }
}
const wrap = (at: number, size: number) => ((at % size) + size) % size;

/** How far a character is from the river, m. */
function banksOf(stage: Stage, along: SceneActOf<'flood'>['along']) {
  const { wide, tall } = stage;
  const points = along.map((at) => stage.spot(at));
  return (col: number, row: number) => {
    const x = col * wide;
    const y = row * tall;
    let least = Infinity;
    for (let i = 1; i < points.length; i++) {
      const from = points[i - 1]!;
      const dx = points[i]![0] - from[0];
      const dy = points[i]![1] - from[1];
      const offX = x - from[0];
      const offY = y - from[1];
      const share = clamp((offX * dx + offY * dy) / (dx * dx + dy * dy || 1));
      least = Math.min(least, (offX - dx * share) ** 2 + (offY - dy * share) ** 2);
    }
    return Math.sqrt(least);
  };
}
