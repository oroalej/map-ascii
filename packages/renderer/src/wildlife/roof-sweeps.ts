/**
 * What a hard gust does to the leaves on a roof (SPEC.md §4 "Leaf drifts", life/roof-leaves.ts): it
 * takes those along one of the eaves over the edge, where they tumble into the yard or the street and
 * come to lie. They fly as those of a leaf shower do (leaf-showers.ts), only not as far.
 */
import { driftSeason, driftUnder } from '../life/drifts';
import { sample } from '../life/random';
import { ROOF_LEAVES } from '../life/roof-leaves';
import { SPRAY } from '../life/vehicle-effects';
import { dist } from '../math';
import {
  EXTENT,
  insidePolygon,
  lngLatToTile,
  tileToLngLat,
  type TilePoint,
} from '../raster/tile-space';
import { blockOf, homesNear, type Block } from '../touch/home-blocks';
import { between } from '../touch/ink';
import { crownsIn, type Crown } from './crowns';
import { blownLeaf, showerOf, touchesOf, type Leaf, type Shower } from './leaf-showers';
import { Onlookers } from './onlookers';
import { inside, placed } from './plane';
import type { LngLat, Troop, Wild, WildScene } from './scene';

export const SWEEPS = {
  /** From how hard a wind on there are any, and how hard one of its gusts has to blow over the roof. */
  wind: 0.5,
  gust: 0.42,
  /** Until the next, s; the first in a view comes sooner. How often a roof is looked for by then. */
  every: [14, 30],
  first: [2, 6],
  looks: 0.5,
  /** From so many m to a character on nobody could tell its leaves apart. */
  far: 1.2,
  /** How much a tree has to have shed, 0-1, and how many trees are tried each time. */
  few: 0.25,
  tries: 6,
  /** The narrowest wall, m, how much of the wind goes out over it at least, and how far round the
   * tree a house's middle is, m. */
  wall: 3,
  lee: 0.4,
  house: 14,
  /** How far there has to be room before the wall, m. */
  room: 3,
  /** How many leaves, from how far along the eaves to either side, and from how far in, m. */
  leaves: [16, 34],
  along: 2.6,
  deep: [0.2, 3],
  /** How far beyond the edge they come, m, and how long all that takes them, s. */
  beyond: [1.8, 7],
  falls: [1.5, 3.4],
  /** How long the gust goes on taking them, s. */
  pours: 1.3,
  /** How far round there fewer lie for a while, m. */
  lifts: 3.2,
  notice: { reach: 12, chance: 0.6 },
  /** After so long without a frame it is over, s. */
  gap: 2,
  fastest: 6,
} as const;
const TAGS = { wait: 641, tree: 642, leaf: 643 } as const;
const NOTHING: Wild = {};

/** Where the wind goes over a roof's edge: a place on it, and the way the edge runs, east and south. */
type Eaves = { at: LngLat; along: readonly [number, number] };

export class RoofSweeps implements Troop {
  readonly today = true;
  private sweep: Shower | undefined;
  private clock = -Infinity;
  private due: number | undefined;
  private looked = -Infinity;
  private roll: number | undefined;
  private serial = 0;
  private readonly others = new Onlookers('leafy');

  /** `lift`: fewer leaves lie at a place from now on (leaf-wakes.ts). */
  constructor(private readonly lift?: (at: LngLat, reach: number) => void) {}

  update(scene: WildScene): Wild {
    const { clock, wide, bounds } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > SWEEPS.gap) this.clear();
    if (this.sweep && clock > this.sweep.ends) this.sweep = undefined;
    const begun = !this.sweep && this.look(scene);
    const { sweep } = this;
    const changed = this.others.show(scene);
    if (!sweep) return changed ? { changed } : NOTHING;
    const t = clock - sweep.born;
    const [lng, lat] = sweep.at;
    const shows = wide <= SWEEPS.far && inside(bounds, sweep.at, sweep.reach);
    return {
      ...(shows && { touches: touchesOf(sweep, t) }),
      ...(shows && t < sweep.still && { fastest: SWEEPS.fastest }),
      ...(begun && { cues: [{ kind: 'rustle', id: sweep.id, lng, lat }] }),
      ...(changed && { changed }),
    };
  }
  clear() {
    this.sweep = this.due = this.roll = undefined;
    this.looked = -Infinity;
    this.others.clear();
  }

  /** One begins if a gust is over a roof with leaves, the visitor's own or, now and then, the wind's. */
  private look(scene: WildScene): boolean {
    const { clock, year, wet, rain, wide, wind, front, trees, species, lay } = scene;
    const theirs = front?.roll !== undefined && front.roll !== this.roll ? front : undefined;
    // Without `lay` no leaves are drawn on the roofs either.
    const may = lay && year && species && trees?.length && !rain && wet <= SPRAY.wet && wide <= SWEEPS.far && driftSeason(year) > 0; // prettier-ignore
    if (!may || (!theirs && (wind?.strength ?? 0) < SWEEPS.wind)) return false;
    const dice = sample(this.serial + 1, 0, TAGS.wait);
    this.due ??= clock + between(SWEEPS.first, dice);
    if ((!theirs && clock < this.due) || clock - this.looked < SWEEPS.looks) return false;
    this.looked = clock;
    const id = ++this.serial;
    const season = driftSeason(year);
    const near = (at: LngLat) =>
      theirs
        ? inside([...theirs.lngLat, ...theirs.lngLat], at, 0.8 * theirs.radiusM)
        : (scene.gust?.(...at) ?? 0) >= SWEEPS.gust;
    const crowns = crownsIn(trees, scene.bounds, species, year, 0, ({ at, radius, kind }, now) => {
      const shed = driftUnder(season, now.leaves, !!species.kinds[kind]?.fluff);
      return radius >= ROOF_LEAVES.crown[0] && shed >= SWEEPS.few && near(at);
    })
      .map((crown, i) => ({ crown, turn: sample(id, i, TAGS.tree) }))
      .sort((a, b) => a.turn - b.turn);
    const dir = theirs?.dir ?? wind!.dir;
    for (const { crown } of crowns.slice(0, SWEEPS.tries)) {
      const eaves = eavesBy(scene, crown, dir);
      if (!eaves) continue;
      this.sweep = showerOf({ at: eaves.at, id, leaves: leavesOff(eaves, dir, id, scene) }, clock);
      if (theirs) this.roll = theirs.roll;
      this.due = clock + between(SWEEPS.every, dice);
      this.lift?.(eaves.at, SWEEPS.lifts);
      this.others.ask(scene, placed(eaves.at, [3 * dir[0], 3 * dir[1]]), SWEEPS.notice);
      return true;
    }
    return false;
  }
}

/** The eaves near a tree that the wind goes out over, with room before them, if there are any. */
function eavesBy(
  { tiles, trees = [] }: WildScene,
  { at, radius }: Crown,
  dir: readonly [number, number],
): Eaves | undefined {
  for (const { tile, mesh } of trees) {
    const from = lngLatToTile(tile, ...at);
    if (!mesh.homes || !insideTile(from)) continue;
    const life = tiles.find(
      ({ tile: { z, x, y } }) => z === tile.z && x === tile.x && y === tile.y,
    );
    if (!life) continue;
    const block = blockOf(tile, life.life, mesh.homes);
    const { meters } = block;
    for (const { ring, middle } of homesNear(block, from, radius + SWEEPS.house))
      for (const [i, a] of ring.entries()) {
        const b = ring[(i + 1) % ring.length]!;
        const long = dist(a, b);
        if (long * meters < SWEEPS.wall) continue;
        const along = [(b.x - a.x) / long, (b.y - a.y) / long] as const;
        // Whichever side of the wall the house's middle is not on.
        const side = Math.sign((middle.x - a.x) * along[1] - (middle.y - a.y) * along[0]);
        const out = [-along[1] * side, along[0] * side] as const;
        if (out[0] * dir[0] + out[1] * dir[1] < SWEEPS.lee) continue;
        const rim = 1 / meters;
        const on = (from.x - a.x) * along[0] + (from.y - a.y) * along[1];
        const far = Math.max(rim, Math.min(long - rim, on));
        const edge = { x: a.x + along[0] * far, y: a.y + along[1] * far };
        const off = dist(edge, from) * meters;
        if (off < 0.75 * radius || off > radius + ROOF_LEAVES.spill) continue;
        const [x, y] = [edge.x + out[0] * SWEEPS.room * rim, edge.y + out[1] * SWEEPS.room * rim];
        if (built(block, { x, y })) continue;
        return { at: tileToLngLat(tile, edge), along };
      }
  }
  return undefined;
}
const insideTile = ({ x, y }: TilePoint) => x >= 0 && y >= 0 && x < EXTENT && y < EXTENT;
const built = ({ solid }: Block, at: TilePoint) =>
  solid.some(
    ({ box, ring }) =>
      at.x >= box[0] && at.y >= box[1] && at.x <= box[2] && at.y <= box[3] && insidePolygon([ring], at), // prettier-ignore
  );

/** Those that the gust takes over the edge. */
function leavesOff({ along }: Eaves, dir: readonly [number, number], id: number, scene: WildScene) {
  const leaves: Leaf[] = [];
  const count = between(SWEEPS.leaves, sample(id, 0, TAGS.leaf)) * Math.min(1, 0.4 + 0.6 * scene.crowd); // prettier-ignore
  for (let i = 0; i < count; i++) {
    const dice = (tag: number) => sample(id * 64 + 7, i, TAGS.leaf + tag);
    const [aside, deep] = [(2 * dice(0) - 1) * SWEEPS.along, between(SWEEPS.deep, dice(1))];
    leaves.push(
      blownLeaf(dice, {
        // Those at the edge go first.
        off: SWEEPS.pours * (0.7 * (deep / SWEEPS.deep[1]) + 0.3 * dice(2)),
        from: [along[0] * aside - dir[0] * deep, along[1] * aside - dir[1] * deep],
        dir,
        goes: deep + between(SWEEPS.beyond, dice(5)),
        falls: SWEEPS.falls,
      }),
    );
  }
  return leaves;
}
