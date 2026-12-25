/**
 * How rainwater leaves the streets (10-runoff.ts): into the water that it reaches, or over low land
 * that has none.
 */
import type { RunoffMouth } from '@atlas/shared';
import type { Frame, Spot, StreetGraph } from './runoff-graph';
import { heightAt, type Heights } from './runoff-heights';
import { inShape, type Bank, type Nearby } from './runoff-water';

export type Pour = Pick<RunoffMouth, 'into' | 'at' | 'way'>;

const bearing = ([x, y]: Spot) => ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;

/** A creek takes the water along; a river or a lake has it come in straight off its bank. */
function intoWater({ at, stretch: { a, b, shape } }: Bank): number {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const [x, y] = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
  // OSM draws waterways the way they run.
  if (!shape) return bearing([x, y]);
  const right: Spot = [y, -x];
  return bearing(inShape([at[0] + right[0], at[1] + right[1]], shape) ? right : [-y, x]);
}

/** The ways that the land is felt in from a dip, and how far, m: a height every 30 m tells no more. */
const WAYS = Array.from({ length: 24 }, (_, i): Spot => {
  const turn = (i * Math.PI) / 12;
  return [Math.sin(turn), Math.cos(turn)];
});
const FEEL_M = [30, 60];
/** How far past the edge of its street the water leaves it, m, and how far most of it spreads from there. */
const VERGE_M = 6;
const SPREAD_M = 20;

export function pourAt(
  graph: StreetGraph,
  frame: Frame,
  heights: Heights,
  buildings: Nearby,
  node: number,
  bank: Bank | undefined,
): Pour {
  if (bank) {
    const into = bank.stretch.shape ? 'water' : 'creek';
    return { into, at: frame.toLngLat(bank.at), way: intoWater(bank) };
  }
  const [x, y] = graph.spots[node]!;
  const from = (way: Spot, m: number): Spot => [x + way[0] * m, y + way[1] * m];
  const height = (way: Spot) =>
    FEEL_M.reduce((sum, m) => sum + heightAt(heights, ...frame.toLngLat(from(way, m))), 0);
  const edge = Math.max(...graph.touching[node]!.map((piece) => graph.pieces[piece]!.half));
  const off = edge + VERGE_M;
  const open = (m: number) => WAYS.filter((way) => !buildings.between([x, y], from(way, m)));
  const level = FEEL_M.length * heightAt(heights, ...graph.at[node]!);
  // Rather a little less steeply down than into a house.
  const ways = [open(off + SPREAD_M).filter((way) => height(way) < level), open(off), WAYS];
  const down = ways
    .find(({ length }) => length)!
    .map((way) => ({ way, height: height(way) }))
    .reduce((low, one) => (one.height < low.height ? one : low)).way;
  return { into: 'land', at: frame.toLngLat(from(down, off)), way: bearing(down) };
}
