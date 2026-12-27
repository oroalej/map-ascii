/**
 * Children who go from gate to gate in the evening and sing for coins: tambourines of flattened bottle
 * caps, a drum of a milk can, and a star on a stick before them. At each gate the door light comes
 * on, and somebody comes out to give. They keep to a stretch of a few gates, to and fro.
 */
import type { LifeTile } from '../../life/simulate';
import { isGone, isMark, person, roomOf } from '../../scenes/people';
import { clamp, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import { goer } from '../shelter';
import type { FestiveFrame, LngLat } from '../types';
import { GOLD, GREEN, RED, shine, WARM, WHITE } from './light';
import { parol } from './parol';
import { gatesOf, ontoStage, placeOf, type Gates, type Onto } from './places';

/** One in so many gates of the small streets has a group near it, and over how many gates it goes. */
const RARE = 10,
  STOPS = 4;
/** How long they sing at a gate, and walk to the next, s. */
const SINGS = 17,
  WALKS = 9;
/** How many there are in a group. */
const SIZE = 6;
/** How long a click has them sing with all their might, s. */
export const CHEERS = 8;
/** What lies between the street and the gate, and how far behind that the door is, m. */
const GATE = 1.4,
  DOOR = 5;

export type Group = {
  /** Which it is, for as long as its tile is there. */
  id: number;
  x: number;
  y: number;
  at: LngLat;
  /** The way to the gate they face, and how far they are from it, m. */
  nx: number;
  ny: number;
  gate: number;
  /** Since when they are at it, s, or undefined on the way; and the way they go then. */
  sings?: number | undefined;
  way: number;
  /** Seconds since somebody clicked them, while that shows. */
  since?: number | undefined;
  /** Without power no door has a light over it. */
  dark?: boolean;
};

/** The groups that are anywhere near the screen, where they are now. */
export function groupsIn(
  stage: Stage,
  tiles: readonly LifeTile[],
  time: number,
  clicked: ReadonlyMap<number, number>,
): Group[] {
  const groups: Group[] = [];
  for (const tile of tiles) {
    const gates = gatesOf(tile);
    const onto = ontoStage(stage, tile);
    for (let i = 1; i + 2 * (STOPS - 1) < gates.count; i += 2) {
      const own = gates.own[i]! >> 1;
      if (own % RARE || gates.large[i]) continue;
      const [x, y] = [onto.x + gates.x[i]! * onto.by, onto.y + gates.y[i]! * onto.down];
      if (!stage.sees(x, y, 60)) continue;
      // Along one line, or they would have to fly.
      let stops = 1;
      while (stops < STOPS && gates.goes[i + 2 * (stops - 1)]) stops++;
      if (stops < 2) continue;
      groups.push(groupAt(gates, onto, tile, i, stops, own, time, clicked.get(own)));
    }
  }
  return groups;
}
function groupAt(
  gates: Gates,
  { x, y, by, down }: Onto,
  tile: LifeTile,
  first: number,
  stops: number,
  own: number,
  time: number,
  clicked?: number,
): Group {
  const at = time / (SINGS + WALKS) + (own % 101) / 101;
  // Down one side and back on the other.
  const round = Math.floor(at) % (2 * stops),
    into = (at % 1) * (SINGS + WALKS);
  /** The gate of a stop: its number among all, and the group's place before it. */
  const stop = (n: number) => {
    const turn = n % (2 * stops);
    const back = turn >= stops;
    const i = first + 2 * (back ? 2 * stops - 1 - turn : turn) - Number(back);
    const out = Math.max(0.4, gates.half[i]! - 0.7);
    return {
      i,
      x: x + gates.x[i]! * by + gates.nx[i]! * out,
      y: y + gates.y[i]! * down + gates.ny[i]! * out,
    };
  };
  const [here, there] = [stop(round), stop(round + 1)];
  const gone = ease(SINGS, SINGS + WALKS, into);
  const i = gone < 0.5 ? here.i : there.i;
  const since = clicked === undefined ? undefined : time - clicked;
  return {
    id: own,
    x: here.x + (there.x - here.x) * gone,
    y: here.y + (there.y - here.y) * gone,
    at: placeOf(tile, gates, i),
    nx: gates.nx[i]!,
    ny: gates.ny[i]!,
    gate: Math.min(gates.half[i]!, 0.7) + GATE,
    sings: into < SINGS ? into : undefined,
    way: Math.atan2(there.y - here.y, there.x - here.x),
    since: since !== undefined && since >= 0 && since < CHEERS ? since : undefined,
  };
}

/** How long those take who are called to a gate: they come, they sing, and they go on, s. */
export const COMES = 5;
const STAYS = 13;
/** How long after they have begun to sing somebody gives them something, s. */
export const GIVES = 8.5;
export const CALLS = COMES + STAYS + 6;
/** Those that somebody's knock has called to a gate, `since` s ago. */
export function called(
  stage: Stage,
  { gate, way: [nx, ny], own }: { gate: LngLat; way: readonly [number, number]; own: number },
  since: number,
): Group {
  const [x, y] = stage.spot([...gate]);
  const side = own % 2 ? 1 : -1;
  // Along the street to it, and on the same way.
  const off = side * (-18 * (1 - ease(0, COMES, since)) + 18 * ease(COMES + STAYS, CALLS, since));
  const sings = since - COMES;
  const at = sings > 0 && sings < STAYS;
  return {
    ...{ id: own, x: x - ny * off + nx, y: y + nx * off + ny, at: gate, nx, ny, gate: 3 },
    sings: at ? sings + 1 : undefined,
    way: Math.atan2(nx * side, -ny * side),
    since: at && sings < CHEERS ? sings : undefined,
  };
}

const SPARKS: readonly Ink[] = [GOLD, WHITE, RED, GREEN];

/** Draws them; in the rain close to the gate, most of them under umbrellas: whether any of those is seen. */
export function carol(
  stage: Stage,
  group: Group,
  sky: Pick<FestiveFrame, 'weather' | 'night' | 'wind'>,
): boolean {
  const { nx, ny, id, way, since } = group;
  const { night } = sky;
  const near = 0.55 * sky.weather.cover * group.gate;
  const [x, y, gate] = [group.x + nx * near, group.y + ny * near, group.gate - near];
  if (!stage.sees(x, y, 14)) return false;
  let covered = false;
  // Clicked on their way they stop and sing right there.
  const sings = since ?? group.sings;
  const cheers = since === undefined ? 0 : 1 - ease(CHEERS - 2, CHEERS, since);
  const { time } = stage;
  if (night > 0.3) {
    shine(stage, x, y, 6.5 + 4 * cheers, WARM, (0.42 + 0.35 * cheers) * night);
    if (sings !== undefined && !group.dark) door(stage, group, sings, night);
  }
  if (!isGone(stage)) {
    const [roomX, roomY] = roomOf(stage);
    const [wide, deep] = isMark(stage) ? [stage.wide, stage.tall] : [roomX * 0.8, roomY * 0.85];
    // Before the gate in two rows, the taller ones behind; on the way two by two.
    const ahead = sings === undefined ? way : Math.atan2(ny, nx);
    const [ux, uy] = [Math.cos(ahead), Math.sin(ahead)];
    const beside = Math.max(0.8, Math.abs(uy) * wide + Math.abs(ux) * deep);
    const behind = Math.max(0.9, Math.abs(ux) * wide + Math.abs(uy) * deep);
    for (let i = 0; i < SIZE; i++) {
      const across = sings === undefined ? (i & 1) - 0.5 : (i % 3) - 1;
      const rank = sings === undefined ? i >> 1 : i < 3 ? 0 : 1;
      const [out, back] = [across * beside, -rank * behind];
      const [px, py] = [x - uy * out + ux * back, y + ux * out + uy * back];
      const own = id * 8 + i;
      const doing = sings === undefined ? { walks: stage.beat(3.6, stage.dice(own, 2)) & 3 } : i % 2 || cheers ? { does: 'claps' as const } : { stands: stage.beat(1.5, stage.dice(own, 3)) & 1 ? 0 : 6 }; // prettier-ignore
      covered = goer(stage, 'child', own, px, py, ahead, doing, sky, 0.65) || covered;
    }
    if (sings !== undefined && sings > 5) giver(stage, group, sings, gate);
    // The star goes before them, on its stick.
    const [sx, sy] = [x - uy * 1.9 * beside, y + ux * 1.9 * beside];
    parol(stage, id, sx, sy, 1.1, { night, shows: 0.2 + 0.8 * cheers, reach: 4 });
  }
  if (sings !== undefined) song(stage, x, y, id, time, cheers);
  return covered;
}

/** What they sing goes up in sparks round them, more of them once somebody has clicked. */
function song(stage: Stage, x: number, y: number, id: number, time: number, cheers: number) {
  const count = cheers ? 26 : 5;
  const reach = Math.max(4 + 5 * cheers, 3 * stage.wide);
  for (let i = 0; i < count; i++) {
    const own = id * 32 + i;
    const at = time * (0.45 + 0.3 * stage.dice(own, 61)) + stage.dice(own, 62);
    const turn = stage.dice(own + 101 * Math.floor(at), 63) * 2 * Math.PI;
    const far = (0.35 + 0.65 * (at % 1)) * reach;
    const ink = mix(SPARKS[i & 3]!, 0x000000, 0.55 * (at % 1));
    const glyph = at % 1 < 0.35 ? '*' : at % 1 < 0.7 ? '+' : '.';
    const [col, row] = [Math.floor((x + Math.cos(turn) * far) / stage.wide), Math.floor((y + Math.sin(turn) * far) / stage.tall)]; // prettier-ignore
    if (stage.isFree(col, row)) stage.set(col, row, glyph, ink, On.lit);
  }
}

/** The light over the door, and out of it, on the way to the gate. */
function door(stage: Stage, { x, y, nx, ny, gate }: Group, sings: number, night: number) {
  const open = ease(1.5, 2.2, sings) * (1 - ease(SINGS - 1.5, SINGS, sings));
  if (!open) return;
  const [dx, dy] = [x + nx * (gate + DOOR), y + ny * (gate + DOOR)];
  stage.glow(dx, dy, 5.5, 0xffc060, 0.85 * open * night, 2.4);
  stage.glow(x + nx * gate, y + ny * gate, 3.5, 0xffc060, 0.4 * open * night);
  stage.mark(dx, dy, '*', 0xfff0b8, On.lit);
}

/** Somebody comes out of the door to the gate with something for them, and goes in again. */
function giver(stage: Stage, { x, y, nx, ny, id }: Group, sings: number, gate: number) {
  const come = ease(5, 8, sings),
    go = ease(12.5, 15.5, sings);
  const near = come - go;
  if (near <= 0) return;
  const out = gate + 0.6 + Math.max(0, DOOR - 1) * (1 - near);
  const [px, py] = [x + nx * out, y + ny * out];
  const walks = near < 1 ? { walks: stage.beat(3.4, 0.3) & 3 } : { does: 'points' as const };
  const home = Math.atan2(ny, nx);
  person(stage, 'townsfolk', id * 8 + 7, px, py, go > 0 ? home : home + Math.PI, walks);
  // Coins, and once in a while a sweet.
  const gives = clamp((sings - 9) / 2.4);
  if (gives <= 0 || gives >= 1) return;
  for (let i = 0; i < 3; i++) {
    const at = (gives * 2 + i / 3) % 1;
    const far = out - 0.4 - (out - 0.8) * at;
    stage.mark(x + nx * far - ny * (i - 1) * 0.6, y + ny * far + nx * (i - 1) * 0.6, i ? 'o' : '*', i ? GOLD : 0xffffff, On.lit); // prettier-ignore
  }
}
