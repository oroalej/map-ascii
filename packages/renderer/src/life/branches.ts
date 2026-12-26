/**
 * Branches that a strong gust breaks off the trees by the streets (SPEC.md §4 "Storms"). One falls on
 * the road, the traffic goes round it, and after a while a few neighbors come out, take hold of it and
 * drag it to the roadside, where it withers. Without a storm nothing here runs, and nobody's
 * day is any different. Places are in meters of the tile, unless they say otherwise.
 */
import { between, dist } from '../math';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import { ROAD_TREE_STRIDE } from '../raster/road-trees';
import type { Call as TruckCall } from './depot/calls';
import {
  handsOf,
  roadTreeOf,
  spotFor,
  SPOT,
  type Lying,
  type RoadTree,
  type Spot,
  type SpotGround,
} from './branch-spots';
import type { Narrow, Narrows } from './narrows';
import type { Body, Point } from './occupancy';
import type { Call, Outings, OutingState } from './outings';
import { SHIRT_PAINTS, UMBRELLA_PAINTS } from './people';
import type { LngLatBounds } from './procession';
import { drawSeedOf, sample } from './random';
import type { Voices } from './say';
import type { LifeEnv, TileLife, VisibleAgent } from './simulate';

export const BRANCHES = {
  /** The gust of a storm that breaks one off the weakest tree, and off the strongest (life/gusts.ts). */
  holds: [1.05, 1.7],
  /** How many trees are asked in a step, and how long one is left alone, s: it has dropped one, or has
   * no room for it. */
  looks: 6,
  again: { dropped: 900, none: 90 },
  /** At most so many at a time, so many s apart, the first after so many s of such a wind. */
  most: 3,
  apart: 25,
  first: 10,
  /** Within so many m of one that is in the way, the traffic has no room to take turns at another. */
  room: 60,
  /** From which zoom on, and how far outside the view one still falls, and stays, m. */
  zoom: 17,
  near: 10,
  far: 80,
  /** How long it hangs on until the street under it is clear, s. */
  hangs: 30,
  /** For how long it cracks, and how much of its length sags out of the crown by then; how long it
   * falls; and how far it slides on where it hits the street, m, and for how long it rocks there, s. */
  cracks: 1.3,
  sags: 0.4,
  falls: 1.15,
  slides: 0.5,
  rocks: 0.8,
  /** Whom it startles as it comes down: those within so many m, and so many of them. */
  startles: [8, 3],
  /** After so many s the neighbors come, from so far, m; how fast, and how fast they drag, m/s. */
  lies: [6, 15],
  reach: 45,
  walk: 1.4,
  drag: 0.5,
  /** How long each of their pulls takes, s. */
  tugs: 1.5,
  /** They take hold for so many s first; and once it lies there, they look at it for a while. */
  grip: 1.4,
  rests: 3,
  /** After so many s of any of this they give up. */
  patience: 100,
  /** How long it takes to wither, s: beside the street, and where nobody comes for it. */
  withers: 70,
  left: 130,
  /** How long it waits for a truck that is on its way, s, and how long that takes to lift it. */
  waits: 150,
  lifts: 11,
} as const;

/** A branch, with `prop: 'branch'`. Its place is its middle, and `ahead` is toward its twigs. */
export type FallenBranch = {
  /** How long and wide it is, m. */
  length: number;
  width: number;
  /** What tells it from others. */
  seed: number;
  /** How far down it is, 0-1: 0 for as long as it hangs on by a strip; from 1 on it lies on the ground. */
  fallen: number;
  /** How dry its leaves are by now, 0-1. */
  withered: number;
  /** The tree it comes from, [lng, lat], and the radius of its crown, m. */
  tree: readonly [number, number];
  crown: number;
  /** Which of their pulls at it people are at, from 1 on, while they drag it. */
  hauled?: number;
};

/** What branches ask of the world. */
export type BranchWorld = {
  tiles(): Iterable<TileLife>;
  /** Whether a place, in tile units, is that tile's own. */
  owns(life: TileLife, at: Point): boolean;
  ground(life: TileLife): SpotGround;
  /** Whether nobody is within so many m of a place. */
  empty(life: TileLife, at: Point, reach: number): boolean;
  narrows: Pick<Narrows, 'set' | 'get'>;
  outings: Pick<Outings, 'callOut' | 'send' | 'onward' | 'recall'>;
  voices: Pick<Voices, 'says' | 'feels'>;
  /** Frightens the nearest people within so many m of a place, so many of them. */
  startle(life: TileLife, at: Point, reach: number, most: number): void;
};

type Weather = Pick<LifeEnv, 'wind' | 'windPreset' | 'storms' | 'rain' | 'gust'>;
type Branch = Lying & {
  id: string;
  life: TileLife;
  /** Which of the tile's trees it comes from. */
  index: number;
  seed: number;
  tree: Point;
  crown: number;
  spot: Spot;
  /**
   * It `hangs` until the street under it is clear, `cracks`, `falls`, and `lies` there; neighbors are
   * `called`, and `haul` it off; and it `withers`, wherever it is by then.
   */
  phase: 'hangs' | 'cracks' | 'falls' | 'lies' | 'called' | 'haul' | 'withers';
  /** For how long, s. */
  since: number;
  withered: number;
  /** A truck of the roads department is on its way for it, or lifts it onto its bed, for so long, s. */
  truck?: { is: 'comes' | 'there'; for: number };
  /** What it leaves of the street, while it is in the way. */
  narrow?: Narrow;
  /** Whoever lives near enough to come for it. */
  call?: Call;
  outing?: OutingState;
  /** How long they have been holding it, s. */
  held: number;
};

const smooth = (share: number) => (share < 1 ? share * share * (3 - 2 * share) : 1);

/** Where it is just now, and how it lies there. */
function poseOf({ phase, since, tree, spot: { land, length }, x, y, hx, hy }: Branch): Lying {
  const turned = (by: number) => {
    const [cos, sin] = [Math.cos(by), Math.sin(by)];
    return { hx: hx * cos - hy * sin, hy: hy * cos + hx * sin };
  };
  if (phase === 'cracks') {
    // Its twigs sag out of the crown until it hangs by a strip, and it shakes the more, the less it holds.
    const gone = smooth(since / BRANCHES.cracks);
    const out = BRANCHES.sags * length * gone;
    return { x: x + hx * out, y: y + hy * out, ...turned(0.16 * gone * Math.sin(21 * since)) };
  }
  const lain = phase === 'falls' ? 0 : phase === 'lies' ? since : Infinity;
  if (lain > BRANCHES.rocks) return { x, y, hx, hy };
  // It comes down from its tree, and slides on that way until the street has stopped it.
  const far = dist(tree, land) || 1;
  const [wayX, wayY] = [(land.x - tree.x) / far, (land.y - tree.y) / far];
  const left = BRANCHES.slides * Math.exp(-7 * lain);
  const [toX, toY] = [land.x - wayX * left, land.y - wayY * left];
  if (phase === 'falls') {
    // It gathers speed, until its leaves brake it, and swings round with the wind.
    const down = since / BRANCHES.falls;
    const share = down * down * (2 - down);
    const turn = Math.atan2(hx * land.hy - hy * land.hx, hx * land.hx + hy * land.hy);
    return { x: x + (toX - x) * share, y: y + (toY - y) * share, ...turned(turn * share) };
  }
  // Its twigs give as they hit the street, on the way it was turning, and swing back.
  const on = wayX * land.hy < wayY * land.hx ? -1 : 1;
  return { x: toX, y: toY, ...turned(0.2 * on * Math.exp(-5 * lain) * Math.sin(10 * lain)) };
}

export class Branches {
  private readonly live: Branch[] = [];
  /** The trees that are left alone, by tile and by their place in it, and until when. */
  private spent = new WeakMap<object, Map<number, number>>();
  private clock = 0;
  /** For how long the wind has been strong enough, s, and when the last one broke. */
  private stormy = 0;
  private last = -Infinity;
  private turn = 0;
  private bounds?: LngLatBounds;

  constructor(private readonly world: BranchWorld) {}

  /** `gustAt` is how hard the wind blows at a place, 0 to its strength (life/gusts.ts). */
  step(
    dt: number,
    { wind, windPreset, storms, rain, gust }: Weather,
    zoom: number | undefined,
    gustAt: ((lng: number, lat: number) => number) | undefined,
  ) {
    if (!storms) return this.clear();
    const strong = windPreset === 'storm' && !!wind && wind.strength >= BRANCHES.holds[0];
    // A storm breathes: it isn't over in a lull.
    this.stormy = Math.max(0, this.stormy + (strong ? dt : -dt));
    if (!this.stormy && !this.live.length) return;
    this.clock += dt;
    const tiles = [...this.world.tiles()];
    for (const branch of [...this.live])
      if (!this.goesOn(branch, dt, rain, tiles, zoom)) this.drop(branch);
    // The visitor's own gust is part of what blows, and breaks nothing.
    if (!strong || gust || !gustAt || (zoom ?? BRANCHES.zoom) < BRANCHES.zoom) return;
    if (this.stormy < BRANCHES.first || this.live.length >= BRANCHES.most) return;
    if (this.clock - this.last < BRANCHES.apart || !tiles.length) return;
    this.look(tiles[this.turn++ % tiles.length]!, { x: wind.dir[0], y: wind.dir[1] }, gustAt);
  }

  /** The view in a tile, in tile units, so many m larger all round. */
  private view(life: TileLife, more: number) {
    if (!this.bounds) return () => true;
    const [west, south, east, north] = this.bounds;
    const a = lngLatToTile(life.tile, west, north),
      b = lngLatToTile(life.tile, east, south);
    const by = more * life.perMeter;
    return ({ x, y }: Point) => x > a.x - by && x < b.x + by && y > a.y - by && y < b.y + by;
  }

  /** Asks a few of a tile's trees whether they hold. */
  private look(life: TileLife, wind: Point, gustAt: (lng: number, lat: number) => number) {
    const trees = life.geo.roadTrees;
    if (!trees) return;
    const inView = this.view(life, BRANCHES.near);
    let spent = this.spent.get(life.geo);
    if (!spent) this.spent.set(life.geo, (spent = new Map<number, number>()));
    const count = trees.length / ROAD_TREE_STRIDE;
    const from = Math.floor(sample(this.turn, 0, 133) * count);
    let looks: number = BRANCHES.looks;
    for (let i = 0; i < count && looks; i++) {
      const index = (from + i) % count;
      const at = { x: trees[index * ROAD_TREE_STRIDE]!, y: trees[index * ROAD_TREE_STRIDE + 1]! };
      if (!inView(at) || (spent.get(index) ?? 0) > this.clock) continue;
      looks--;
      const tree = roadTreeOf(trees, index, life.perMeter);
      if (
        gustAt(...tileToLngLat(life.tile, at)) < between(BRANCHES.holds, sample(tree.seed, 0, 134))
      )
        continue;
      const spot = spotFor(tree, wind, this.world.ground(life));
      const fits = spot && this.fits(life, spot);
      const { dropped, none } = BRANCHES.again;
      spent.set(index, this.clock + (fits ? dropped : none));
      if (fits) this.breaks(life, index, tree, spot);
      return;
    }
  }
  /** Whether it is the tile's own, in the view, and not where another one is. */
  private fits(life: TileLife, { land, rest, length }: Spot) {
    const { perMeter } = life;
    const seen = this.view(life, 0);
    const ends = [land, rest].map(({ x, y }) => ({ x: x * perMeter, y: y * perMeter }));
    if (!seen(ends[0]!) || !ends.every((at) => this.world.owns(life, at))) return false;
    const [lng, lat] = tileToLngLat(life.tile, ends[0]!);
    return this.live.every((other) => {
      const p = lngLatToTile(other.life.tile, lng, lat);
      const at = { x: p.x / other.life.perMeter, y: p.y / other.life.perMeter };
      return dist(at, other) > (other.narrow ? BRANCHES.room : 4 * length);
    });
  }

  private breaks(
    life: TileLife,
    index: number,
    { at: tree, radius: crown, seed }: RoadTree,
    spot: Spot,
  ) {
    const { land, street, heading, length } = spot;
    const id = `storm-branch:${seed}:${Math.round(this.clock)}`;
    // All of it is still under the crown, its twigs out on the side where it will fall.
    const far = dist(tree, land) || 1,
      out = Math.max(0, 0.95 * crown - length / 2);
    const [hx, hy] = [(land.x - tree.x) / far, (land.y - tree.y) / far];
    this.live.push({
      ...{
        id,
        life,
        index,
        seed,
        tree,
        crown,
        spot,
        phase: 'hangs',
        since: 0,
        withered: 0,
        held: 0,
      },
      ...{ x: tree.x + hx * out, y: tree.y + hy * out, hx, hy },
      narrow: {
        id,
        at: this.lngLat(life, street),
        heading: [heading.x, heading.y],
        length: spot.along,
        across: spot.across,
      },
    });
    this.last = this.clock;
    this.tellNarrows();
  }
  private tellNarrows() {
    this.world.narrows.set(
      'storm',
      this.live.flatMap(({ narrow }) => (narrow ? [narrow] : [])),
    );
  }
  /** It is out of the way: whoever drives by has the whole street again. */
  private frees(branch: Branch) {
    if (!branch.narrow) return;
    branch.narrow = undefined;
    this.tellNarrows();
  }
  private drop(branch: Branch) {
    this.live.splice(this.live.indexOf(branch), 1);
    if (branch.outing && branch.phase !== 'withers') this.world.outings.recall(branch.outing);
    this.frees(branch);
  }

  private lngLat(life: TileLife, { x, y }: Point): [number, number] {
    return tileToLngLat(life.tile, { x: x * life.perMeter, y: y * life.perMeter });
  }
  private becomes(branch: Branch, phase: Branch['phase'], since = 0) {
    branch.phase = phase;
    branch.since = since;
  }

  /** One of them, `dt` seconds later; false once there is nothing left of it. */
  private goesOn(
    branch: Branch,
    dt: number,
    rain: number,
    tiles: readonly TileLife[],
    zoom = Infinity,
  ): boolean {
    const { life, spot, seed } = branch;
    if (zoom < BRANCHES.zoom - 0.5 || !tiles.includes(life)) return false;
    const at = { x: branch.x * life.perMeter, y: branch.y * life.perMeter };
    if (!this.world.owns(life, at) || !this.view(life, BRANCHES.far)(at)) return false;
    branch.since += dt;
    const clear = () => this.world.empty(life, spot.land, spot.length / 2 + 0.6);
    switch (branch.phase) {
      case 'hangs': {
        const way = this.world.narrows.get(branch.id);
        if (way?.fits === false) return false;
        if (way?.placed && clear()) this.becomes(branch, 'cracks');
        if (branch.since < BRANCHES.hangs) return true;
        // The street was never clear, and the tree still has it.
        this.spent.get(life.geo)?.set(branch.index, this.clock + BRANCHES.again.none);
        return false;
      }
      case 'cracks':
        // It holds on a little longer if somebody has walked under it.
        if (branch.since < BRANCHES.cracks || !clear()) return true;
        Object.assign(branch, poseOf(branch));
        this.becomes(branch, 'falls');
        return true;
      case 'falls':
        if (branch.since < BRANCHES.falls) return true;
        Object.assign(branch, spot.land);
        this.world.startle(life, spot.land, ...BRANCHES.startles);
        // Those come who live on its side of the street.
        branch.call = this.world.outings.callOut(life, spot.way[0], BRANCHES.reach);
        this.becomes(branch, 'lies', branch.since - BRANCHES.falls);
        return true;
      case 'lies': {
        const doors = branch.call!.doors;
        if (!doors || branch.since < between(BRANCHES.lies, sample(seed, 0, 135))) return true;
        this.becomes(branch, this.send(branch, doors[0], rain) ? 'called' : 'withers');
        return true;
      }
      case 'called':
        this.awaits(branch, dt);
        return true;
      case 'haul':
        this.haul(branch, dt);
        return true;
      case 'withers':
        if (branch.truck) {
          const { truck } = branch;
          truck.for += dt;
          // It lies there until the truck has come, but not for ever.
          if (truck.is === 'comes' && truck.for < BRANCHES.waits) return true;
          branch.withered += dt / (truck.is === 'there' ? BRANCHES.lifts : BRANCHES.withers);
          return branch.withered < 1;
        }
        branch.withered += dt / (branch.narrow ? BRANCHES.left : BRANCHES.withers);
        return branch.withered < 1;
    }
  }

  /** Two or three come out of the nearest door; false if nobody can. */
  private send(branch: Branch, door: Point | undefined, rain: number): boolean {
    if (!door) return false;
    const { life, seed, spot } = branch;
    const shirt = (k: number) =>
      SHIRT_PAINTS[Math.floor(sample(seed, k, 136) * SHIRT_PAINTS.length)]!;
    const two = [-0.5, 0.5].map((lateral, k) => ({ lateral, back: 0, paint: shirt(k) }));
    // The third has no room at its butt, and keeps the rain off them.
    const canopy = Math.floor(sample(seed, 2, 136) * UMBRELLA_PAINTS.length);
    const third = {
      ...{ lateral: 0, back: 1, paint: shirt(2) },
      ...(rain > 0.25 && { figure: 'umbrella' as const, paint: UMBRELLA_PAINTS[canopy]! }),
    };
    const { land, rest, way, length } = spot;
    const drags = {
      ...({ work: 'haul', underway: 'haul', backward: true } as const),
      ...{ pace: BRANCHES.drag, tugs: BRANCHES.tugs },
    };
    // Along the roadside it trails behind them: where it comes to lie is still ahead at first.
    const behind = { x: way[0].x + length * rest.hx, y: way[0].y + length * rest.hy };
    branch.outing = this.world.outings.send({
      ...{ life, seed, from: door, pace: BRANCHES.walk, who: 'crew' },
      looks: sample(seed, 0, 137) < 0.5 ? two : [...two, third],
      label: 'Neighbors clearing a branch (simulated)',
      stops: [
        {
          ...{ to: handsOf(spot), facing: { x: land.x, y: land.y } },
          ...{ pace: BRANCHES.walk, stay: Infinity, work: 'haul' },
        },
        { ...drags, to: way[0], facing: { x: land.x, y: land.y }, stay: 0 },
        { ...drags, to: way[1], facing: behind, stay: 0.5 },
        // They let go of it, and see that it lies well.
        {
          ...{ to: { x: way[1].x - 0.7 * rest.hx, y: way[1].y - 0.7 * rest.hy } },
          ...{ facing: { x: rest.x, y: rest.y }, pace: 0.8, stay: BRANCHES.rests, backward: true },
        },
      ],
    });
    return true;
  }

  /** Nobody comes for it any more: it stays where it is. */
  private givenUp(branch: Branch, { state }: OutingState): boolean {
    const late = branch.since > BRANCHES.patience;
    if (late) this.world.outings.recall(branch.outing!);
    if (!late && state !== 'lost' && state !== 'home' && state !== 'over') return false;
    this.becomes(branch, 'withers');
    return true;
  }
  /** They are on their way, or take hold of it. */
  private awaits(branch: Branch, dt: number) {
    const outing = branch.outing!;
    if (this.givenUp(branch, outing)) return;
    if (outing.state !== 'there') return;
    if (!branch.held) this.world.voices.says(outing, { profile: 'heave', act: 'pull' }, 'working');
    branch.held += dt;
    if (branch.held < BRANCHES.grip) return;
    this.world.outings.onward(outing);
    this.becomes(branch, 'haul');
  }
  /** It follows whoever pulls it like a trailer, its butt first. */
  private haul(branch: Branch, dt: number) {
    const outing = branch.outing!;
    if (outing.stop > 2) {
      this.world.voices.feels(outing, sample(branch.seed, 0, 139) < 0.5 ? 'thumbs' : 'sorry');
      this.frees(branch);
      this.becomes(branch, 'withers');
      return;
    }
    if (this.givenUp(branch, outing) || !outing.stop) return;
    const { spot } = branch;
    const arm = spot.length / 2 + SPOT.arm;
    const far = dist(outing, branch);
    // Its twigs drag behind: it doesn't set off or stop as suddenly as they do.
    const taut = Math.min((far - arm) * Math.min(1, 6 * dt), 3 * BRANCHES.drag * dt);
    if (taut <= 0) return;
    [branch.hx, branch.hy] = [(branch.x - outing.x) / far, (branch.y - outing.y) / far];
    branch.x -= branch.hx * taut;
    branch.y -= branch.hy * taut;
    if (this.offStreet(branch)) this.frees(branch);
  }
  /** Whether nothing of it but a few twigs is left where vehicles go. */
  private offStreet({ x, y, hx, hy, spot }: Branch) {
    const { street, heading, half, length, width } = spot;
    const right = (y - street.y) * heading.x - (x - street.x) * heading.y;
    const slant = Math.abs(hy * heading.x - hx * heading.y);
    const reach = 0.45 * length * slant + (SPOT.firm / 2) * width * Math.sqrt(1 - slant ** 2);
    return right - reach > half - 0.5;
  }

  /** Those that lie by the roadside now, for a truck to fetch. */
  *calls(): Generator<TruckCall> {
    for (const { id, life, phase, narrow, withered, x, y } of this.live)
      if (phase === 'withers' && !narrow && withered < 0.4)
        yield { id, at: this.lngLat(life, { x, y }), hauls: 'branches', takes: true };
  }
  /** How far the truck is that comes for one. */
  tell(id: string, is: 'comes' | 'there') {
    const branch = this.live.find((one) => one.id === id);
    if (branch && branch.truck?.is !== is) branch.truck = { is, for: 0 };
  }

  /** Those that lie in the streets of a tile, for whoever can't get round them as drivers do. */
  lying(life: TileLife): Body[] {
    return this.live
      .filter((one) => one.life === life && one.narrow && one.phase !== 'hangs')
      .map(({ phase, spot, ...one }) => {
        const { x, y, hx, hy } = phase === 'cracks' || phase === 'falls' ? spot.land : one;
        return { x, y, hx, hy, length: spot.length, width: spot.width * SPOT.firm };
      });
  }
  /** Adds whoever and whatever is to be seen of them. */
  show(
    admitted: VisibleAgent[],
    zoom: number,
    bounds: LngLatBounds | undefined,
    maxAgents: number,
  ) {
    this.bounds = bounds;
    if (!this.live.length || zoom < BRANCHES.zoom - 0.5) return;
    for (const branch of this.live)
      if (branch.phase !== 'hangs' && admitted.length < maxAgents)
        admitted.push(this.agentOf(branch));
  }
  private agentOf(branch: Branch): VisibleAgent {
    const { life, seed, spot, phase, since, withered, tree, crown, outing } = branch;
    const fallen = phase === 'cracks' ? 0 : phase === 'falls' ? since / BRANCHES.falls : 1;
    const { hx, hy, ...at } = poseOf(branch);
    const [lng, lat] = this.lngLat(life, at);
    return {
      ...{ kind: 'vehicle', prop: 'branch', lng, lat, flap: 0, drawSeed: drawSeedOf(seed, 0) },
      ahead: this.lngLat(life, { x: at.x + hx, y: at.y + hy }),
      side: this.lngLat(life, { x: at.x - hy, y: at.y + hx }),
      branch: {
        length: spot.length,
        width: spot.width,
        ...{ seed, fallen, withered, crown, tree: this.lngLat(life, tree) },
        ...(phase === 'haul' && { hauled: 1 + Math.floor(outing!.pulls) }),
      },
    };
  }

  clear() {
    for (const branch of [...this.live]) this.drop(branch);
    this.stormy = 0;
    this.bounds = undefined;
  }
}
