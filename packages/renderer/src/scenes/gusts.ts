/**
 * The wind of a storm in a scene, and its gusts: fronts that cross the town one after the other.
 * Rain, trees, roofs and whatever flies ask the same ones, so all of it gets harder where one passes.
 */
import type { SceneWinds } from '@atlas/shared';
import { noise } from './noise';
import { clamp, ease, type Stage } from './stage';

/** How far apart they are, m, how fast they go, m/s, and how ragged their edge is, m. */
export const FRONTS = { apart: 210, speed: 62, ragged: 44 } as const;
/** How long one takes to come and to die down, as shares of the way to the next. */
const COMES = 0.02;
const DIES = 0.4;
/** From which share of the way to the next front on a place belongs to that one. */
const NEXT = 0.72;
/** Seconds for the wind to turn. */
const TURNS = 2.4;

type Way = readonly [x: number, y: number];

/** Which way something blows that goes `toward` degrees from north, on the screen. */
export function windToward(toward: number): Way {
  const turn = (toward * Math.PI) / 180;
  return [Math.sin(turn), -Math.cos(turn)];
}

/** A wind out of one quarter, 0–1 strong now. */
export type Blow = { wind: Way; toward: number; strength: number };
/** The wind at a second; while it turns, the one that dies down and the one that gets up. */
export function blowing(winds: SceneWinds, time: number): Blow[] {
  const last = Math.max(0, winds.filter(({ from }) => time >= from).length - 1);
  const now = winds[last]!;
  const share = last ? ease(0, TURNS, time - now.from) : 1;
  const of = ({ toward, strength }: SceneWinds[number], part: number) => ({ wind: windToward(toward), toward, strength: strength * part }); // prettier-ignore
  const before = winds[last - 1];
  if (!before || share === 1) return [of(now, share)];
  // From the same quarter it only gets harder, or dies down.
  if (before.toward === now.toward)
    return [of({ ...now, strength: before.strength + (now.strength - before.strength) * share }, 1)]; // prettier-ignore
  return [of(before, 1 - share), of(now, share)];
}
/** The same as one wind: which way, as long as it is strong. */
export const windAt = (winds: SceneWinds, time: number): Way =>
  blowing(winds, time).reduce<Way>(([x, y], { wind, strength }) => [x + wind[0] * strength, y + wind[1] * strength], [0, 0]); // prettier-ignore

/** The first character of the ground, so that nothing slides along when the map pans. */
export function homeOf(stage: Stage): readonly [number, number] {
  const [x, y] = stage.spot([0, 0]);
  return [Math.round(x / stage.wide), Math.round(y / stage.tall)];
}

/** Lesser ones that come behind it: how far, as a share of the way to the next, and how hard. */
const LESSER = [
  [0.24, 0.62],
  [0.47, 0.42],
] as const;
/** How hard a front blows by how far the next one has come since, in 256 steps. */
const LULLS = Float32Array.from({ length: 256 }, (_, i) => {
  const past = i / 255;
  const wave = (since: number, lasts: number) =>
    since < -COMES ? 0 : since < 0 ? 1 + since / COMES : clamp(1 - since / lasts) ** 2;
  return Math.max(wave(past, DIES), wave(past - 1, 1), ...LESSER.map(([after, hard]) => hard * wave(past - after, DIES * 0.6))); // prettier-ignore
});
/** How far the edge of the `front`th is ahead of a straight one `beside` m along it, m. */
const raggedAt = (beside: number, front: number) =>
  ((noise(beside * 0.022, front, 35) - 0.5) * 0.7 + (noise(beside * 0.075, front, 36) - 0.5) * 0.3) * FRONTS.ragged; // prettier-ignore
/** How finely that is worked out, m. */
const STEP = 1.5;

/** How hard a front blows now at a character of the screen, 0-1. */
export function frontsOf(stage: Stage, [windX, windY]: Way) {
  const { wide, tall, cols, rows } = stage;
  const [homeX, homeY] = homeOf(stage);
  const { apart, speed } = FRONTS;
  // How far each step to the right and down is along the wind, in fronts, and beside it, in steps.
  const [alongX, alongY] = [(wide * windX) / apart, (tall * windY) / apart];
  const [besideX, besideY] = [(-wide * windY) / STEP, (tall * windX) / STEP];
  const come = (stage.time * speed) / apart + homeX * alongX + homeY * alongY;
  const corners = [0, cols * besideX, rows * besideY, cols * besideX + rows * besideY];
  const first = Math.floor(Math.min(...corners)),
    steps = Math.ceil(Math.max(...corners)) - first + 2;
  const home = Math.round(-homeX * besideX - homeY * besideY) + first;
  // The edges of those that are on the screen, one row of the table for each.
  const passed = [0, cols * alongX, rows * alongY, cols * alongX + rows * alongY];
  const last = Math.floor(come - Math.max(...passed) + 1 - NEXT);
  const count = Math.floor(come - Math.min(...passed) + 1 - NEXT) - last + 1;
  const edges = new Float32Array(count * steps);
  for (let front = 0; front < count; front++)
    for (let i = 0; i < steps; i++)
      edges[front * steps + i] = raggedAt((home + i) * STEP, (last + front) & 63) / apart;
  return (col: number, row: number) => {
    const past = come - col * alongX - row * alongY;
    const front = Math.floor(past + 1 - NEXT) - last;
    const step = Math.floor(col * besideX + row * besideY) - first;
    const lag = past - edges[front * steps + step]!;
    return LULLS[((lag - Math.floor(lag)) * 255) | 0]!;
  };
}

/** The first second from `after` on when a front strikes a place, m from the top left. */
export function strikesAt(stage: Stage, [windX, windY]: Way, x: number, y: number, after: number) {
  const [homeX, homeY] = homeOf(stage);
  const along = (x - homeX * stage.wide) * windX + (y - homeY * stage.tall) * windY;
  const each = FRONTS.apart / FRONTS.speed;
  const passes = along / FRONTS.speed;
  return passes + Math.ceil((after - passes) / each) * each;
}
