/**
 * The harvest of a large field (SPEC.md §4 "Open country"): on the day that it turns from gold into
 * straw, combine harvesters cut it strip by strip, as many as it takes to be through by the evening.
 * What is cut and where they are is a sum over that day's clock, as for the tractors (tilled/lands.ts).
 */
import type { Spot } from '../../fields/land';
import { clamp, mod } from '../../math';
import { doneAt, landOf, landUniform, layLanes, poseAt, type Gauge, type Land, type Lanes } from '../lanes'; // prettier-ignore

/** What it cuts with is ahead of it, and it turns on its tracks. */
export const CUTS: Gauge = { strip: 2.1, headland: 8, least: 6, round: 2.2, tool: -2.2 };
export const HARVEST = {
  /** Once the dew is off it, minutes past midnight. */
  hours: [8 * 60, 17 * 60],
  /** How fast they go, m/s: at a small field they take their time. How many there are at most. */
  speed: 1.2,
  slow: 0.8,
  most: 3,
  /** Where a visitor has picked the hour, it goes on from there for so long, s, and then from there again. */
  replays: 1800,
} as const;
const DAY = (HARVEST.hours[1] - HARVEST.hours[0]) * 60;

export type Harvest = Lanes & {
  lands: Land[];
  /** How fast they go so that all of them are through in time, m/s. */
  speed: number;
};
export type Harvester = { at: Spot; way: Spot; goes: boolean };

export function layHarvest(ring: readonly Spot[], bearing: number): Harvest {
  const lanes = layLanes(ring, bearing, CUTS);
  const { strips } = lanes;
  const long = strips.reduce((sum, { from, to }) => sum + to - from, 0);
  const count = clamp(Math.ceil(long / (HARVEST.speed * DAY)), 1, HARVEST.most);
  const each = Math.ceil(strips.length / count);
  const lands = Array.from({ length: count }, (_, i) => strips.slice(i * each, (i + 1) * each))
    .filter(({ length }) => length)
    .map((some) => landOf(some, CUTS));
  const speed = Math.max(HARVEST.slow, ...lands.map(({ way }) => way.length / DAY));
  return { ...lanes, lands, speed };
}

/** How long they have been at it on the day of the harvest, s. `midnight` is when that day began, or none where the visitor has picked an hour. */
export function harvestClock({ time, minutes, midnight }: { time: number; minutes: number; midnight?: number }) {
  const [from] = HARVEST.hours;
  if (midnight !== undefined) return clamp(time - midnight - from * 60, 0, DAY);
  const since = (minutes - from) * 60;
  return since < 0 || since >= DAY ? clamp(since, 0, DAY) : Math.min(DAY, since + mod(time, HARVEST.replays));
} // prettier-ignore

/** Where each of them is by then. */
export const harvestersAt = ({ lands, speed }: Harvest, clock: number): Harvester[] =>
  lands.map(({ way }) => {
    const gone = Math.min(way.length, clock * speed);
    return { ...poseAt(way, gone), goes: clock > 0 && gone < way.length };
  });

/** What the shader has to know of it (shaders/grounds/open.ts). */
export function cutUniforms(harvest: Harvest, clock: number) {
  const { lands, speed, first } = harvest;
  const all = [0, 1, 2].map((i) => {
    const land = lands[i];
    if (!land) return { land: [0, 0, 0, 0], dir: 1 };
    const now = doneAt(land, Math.min(land.way.length, clock * speed), CUTS);
    return { land: landUniform(harvest, land, now, CUTS), dir: now.dir };
  });
  return { u_first: first, u_lands: all.flatMap(({ land }) => land), u_dirs: all.map(({ dir }) => dir) }; // prettier-ignore
}
