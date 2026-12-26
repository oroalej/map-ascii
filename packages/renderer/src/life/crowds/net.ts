/** What a crowd knows of the city: its streets, where to go, and the ground beside them. */
import { between, type Point } from '../../math';
import { lngLatToTile } from '../../raster/tile-space';
import type { LngLatBounds } from '../procession';
import type { GroundTerrain } from '../world/shapes';
import { coversIn, type Cover } from './covers';
import { goalsIn, Ways, type Goal } from './goals';
import { crowdGround, type CrowdGround } from './ground';
import { type Link, Plan, Streets, type StreetTile } from './streets';
import type { Trail } from './trails';

export type CrowdNet = {
  plan: Plan;
  streets: Streets;
  goals: readonly Goal[];
  ways: Ways;
  ground: CrowdGround;
  covers: readonly Cover[];
};

/** Keeps the net as it is for as long as the same tiles are loaded. */
export class CrowdNets {
  private plan?: Plan;
  private known?: { key: string; terrain: GroundTerrain; net: CrowdNet };

  now(
    tiles: ReadonlyMap<string, StreetTile>,
    terrain: GroundTerrain | undefined,
  ): CrowdNet | undefined {
    if (!terrain || !tiles.size) return;
    const key = [...tiles.keys()].join();
    if (this.known?.key === key) {
      if (this.known.terrain !== terrain) {
        const ground = crowdGround(this.known.net.plan, terrain);
        if (ground) this.known = { key, terrain, net: { ...this.known.net, ground } };
      }
      return this.known.net;
    }
    const [first] = tiles.values();
    const plan = (this.plan ??= new Plan(first!.tile));
    const ground = crowdGround(plan, terrain);
    if (!ground) return;
    const streets = new Streets(plan, tiles.values());
    const goals = goalsIn(plan, streets, tiles.values()),
      covers = coversIn(plan, tiles.values());
    this.known = { key, terrain, net: { plan, streets, goals, ways: new Ways(), ground, covers } };
    return this.known.net;
  }
  /** Another city is somewhere else altogether. */
  clear() {
    this.plan = undefined;
    this.known = undefined;
  }
}

/** What is in view, in the frame of the streets. */
export class View {
  readonly area: number;
  readonly middle: Point;
  private readonly corner: Point;
  private readonly size: Point;
  /** `closed`: whether a place is in a street that an event has for itself. */
  constructor(
    plan: Plan,
    [west, south, east, north]: LngLatBounds,
    readonly closed?: (at: Point) => boolean,
  ) {
    const world = { z: 0, x: 0, y: 0 };
    const [a, b] = [
      plan.from(world, lngLatToTile(world, west, north)),
      plan.from(world, lngLatToTile(world, east, south)),
    ];
    this.corner = a;
    this.size = { x: b.x - a.x, y: b.y - a.y };
    this.area = this.size.x * this.size.y;
    this.middle = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  }
  /** Whether any of a box may be in view, or no farther than so many m outside. */
  meets([left, top, right, bottom]: Link['box'], margin = 0): boolean {
    const { corner, size } = this;
    return (
      right > corner.x - margin &&
      bottom > corner.y - margin &&
      left < corner.x + size.x + margin &&
      top < corner.y + size.y + margin
    );
  }
  /** Whether it is in view, or no farther than so many m outside. */
  near({ x, y }: Point, margin = 0): boolean {
    const { corner, size } = this;
    return (
      x > corner.x - margin &&
      y > corner.y - margin &&
      x < corner.x + size.x + margin &&
      y < corner.y + size.y + margin
    );
  }
  /** Whether an event has some of a way for itself. */
  shuts({ xs, ys }: Trail): boolean {
    const { closed } = this;
    if (closed)
      for (let i = 0; i < xs.length; i += 4) if (closed({ x: xs[i]!, y: ys[i]! })) return true;
    return false;
  }
  somewhere(rng: () => number, margin = 0): Point {
    const { corner, size } = this;
    return {
      x: between([corner.x - margin, corner.x + size.x + margin], rng()),
      y: between([corner.y - margin, corner.y + size.y + margin], rng()),
    };
  }
}
