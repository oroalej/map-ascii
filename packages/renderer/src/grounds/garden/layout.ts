/** Where everything in a garden with a maze is (`Garden`), on the ground's own meters. */
import type { Garden } from '@atlas/shared';
import type { Ground, Spot } from '../../fields/land';
import { apart } from '../../math';
import type { OvalAt } from '../sheet';
import { Maze, type Cell, type Wall } from './maze';

/** What children play on: its middle in the playground's own meters, along its way and to the right of that. */
export const GEAR = {
  /** A beam on two pairs of legs, with two seats that swing across it. */
  swings: { at: [-3.6, -3.4], long: 4.6, high: 2.3, foot: 1.1, seats: [-1.1, 1.1] },
  /** A ladder up to where one sits down, and the chute from there on. */
  slide: { at: [3.4, -3.4], long: 4, wide: 0.9, high: 1.7 },
  seesaw: { at: [-3.6, 3.2], long: 3.4, high: 0.5 },
  /** Bars to climb on. */
  dome: { at: [3.8, 3.2], wide: 1.9, high: 1.6 },
} as const;
/** How far the sand of the playground reaches from its middle, m. */
export const SAND = 8.4;
/** Bushes that are clipped into balls stand on both sides of the way to the maze: how far apart, how far off its middle, and along how much of its end, m. */
const BUSHES = { every: 6.4, off: 2.3, along: 62 } as const;

type Frame = (at: readonly [number, number]) => Spot;
/** Somebody's own meters `way` radians turned, round a middle. */
const frameOf =
  ([x, y]: Spot, way: number): Frame =>
  ([u, v]) => {
    const [cos, sin] = [Math.cos(way), Math.sin(way)];
    return [x + u * cos - v * sin, y + u * sin + v * cos];
  };

export type GardenPlan = {
  id: string;
  hours: readonly [number, number];
  maze: Maze;
  walls: readonly Wall[];
  /** From a cell to where it is. */
  cell: (cell: Cell) => Spot;
  /** The four corners of the maze. */
  corners: readonly Spot[];
  /** From the gate to the maze's way in, and that; and the other paths. */
  walk: readonly Spot[];
  paths: readonly (readonly Spot[])[];
  wide: number;
  beds: readonly OvalAt[];
  bushes: readonly Spot[];
  play?: { at: Spot; way: number; put: Frame } | undefined;
};

export function gardenPlan(garden: Garden, ground: Pick<Ground, 'meters'>): GardenPlan {
  const { id, maze: laid, paths, wide, beds, play, hours } = garden;
  const maze = new Maze(id, ...laid.cells, laid.pitch);
  const put = frameOf(ground.meters(laid.at), laid.way);
  const [u, v] = maze.half;
  const walk = [...paths[0]!.map((at) => ground.meters(at)), put([u + 0.5, maze.spot(maze.door)[1]])]; // prettier-ignore
  const middle = play && ground.meters([play[0], play[1]]);
  return {
    ...{ id, hours, maze, walk, wide },
    paths: paths.slice(1).map((path) => path.map((at) => ground.meters(at))),
    walls: maze.walls().map(([a, b]) => [put(a), put(b)] as const),
    cell: (cell) => put(maze.spot(cell)),
    corners: [put([-u, -v]), put([u, -v]), put([u, v]), put([-u, v])],
    beds: beds.map(([lng, lat, ...rest]) => [...ground.meters([lng, lat]), ...rest]),
    bushes: bushesAlong(walk),
    play: middle && { at: middle, way: play[2], put: frameOf(middle, play[2]) },
  };
}

/** From the maze back along the way to it. */
function bushesAlong(walk: readonly Spot[]): Spot[] {
  const found: Spot[] = [];
  let next = 5, past = 0; // prettier-ignore
  for (let i = walk.length - 1; i > 0 && past < BUSHES.along; i--) {
    const [[ax, ay], [bx, by]] = [walk[i]!, walk[i - 1]!];
    const long = apart([ax, ay], [bx, by]);
    const [x, y] = [(bx - ax) / (long || 1), (by - ay) / (long || 1)];
    for (; next < past + long && next < BUSHES.along; next += BUSHES.every)
      for (const side of [-BUSHES.off, BUSHES.off])
        found.push([ax + x * (next - past) - y * side, ay + y * (next - past) + x * side]);
    past += long;
  }
  return found;
}
