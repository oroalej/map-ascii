/** Made-up rivers for the tests of water hyacinths, and what is seen on them as time goes by. */
import type { RenderClass } from '../classes';
import { LifeLine } from '../life/geometry';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { metersTo, sceneOn, tileOn, type Land } from './frog-testing';
import type { Clump } from './hyacinth-drift';
import type { Hyacinths } from './hyacinths';
import type { Wild, WildScene } from './scene';

export type Spot = readonly [number, number];
export type View = NonNullable<Parameters<typeof sceneOn>[1]>;
type River = { land: Land; tiles: LifeTile[] };

/** How far a place is from a line, m. */
export const awayFrom = (points: readonly Spot[], x: number, y: number) =>
  Math.min(
    ...points.slice(1).map(([bx, by], i) => {
      const [ax, ay] = points[i]!;
      const [dx, dy] = [bx - ax, by - ay];
      const along = ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy);
      const t = Math.min(1, Math.max(0, along));
      return Math.hypot(x - ax - t * dx, y - ay - t * dy);
    }),
  );
/** A river 30 m wide along `points`, with grass on its banks. */
export const riverOf = (points: readonly Spot[], as: RenderClass = 'water_river'): River => ({
  tiles: [tileOn({ lines: [{ kind: LifeLine.river, points }] })],
  land: (x, y) => (awayFrom(points, x, y) < 15 ? as : 'grass'),
});
/** One that flows to the east. Its land is asked for so often that it is worth a shortcut. */
export const STRAIGHT: River = {
  ...riverOf([[-400, 0], [400, 0]]),
  land: (_, y) => (Math.abs(y) < 15 ? 'water_river' : 'grass'),
}; // prettier-ignore
export const sceneOf = ({ land, tiles }: River, view: View = {}) =>
  sceneOn(land, { tiles, ...view });

export type Seen = { id: number; x: number; y: number };
export const seen = ({ touches = [] }: Wild): Seen[] =>
  touches.map(({ id, at }) => {
    const [x, y] = metersTo(at);
    return { id, x, y };
  });
export const clumpsOf = (them: Hyacinths) =>
  (them as unknown as { clumps: readonly Clump[] }).clumps;
/**
 * Plays `seconds` from `start` on, so many frames in each, and returns who is seen in every frame, and
 * how large they are.
 */
export const play = (
  them: Hyacinths,
  scene: WildScene,
  seconds: number,
  start = 0,
  frames = 10,
  agents: (clock: number) => VisibleAgent[] = () => [],
) =>
  Array.from({ length: Math.round(seconds * frames) }, (_, i) => {
    const clock = start + (i + 1) / frames;
    const all = seen(them.update({ ...scene, clock, agents: agents(clock) }));
    const clumps = clumpsOf(them);
    return all.map((one) => ({ ...one, size: clumps.find(({ id }) => id === one.id)!.size }));
  });
export const mean = (all: readonly number[]) =>
  all.reduce((sum, n) => sum + n, 0) / Math.max(1, all.length);
