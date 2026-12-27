/**
 * Branches that a strong gust breaks off the trees by the streets (SPEC.md §4 "Storms"). One falls on
 * the road, the traffic goes round it, and after a while a few neighbors come out, take hold of it and
 * drag it to the roadside, where it withers. A tree that a visitor clicks again and again loses one too
 * (SPEC.md §4 "Taps"), and one that stands off the street drops it on the ground beside it. Without
 * either nothing here runs, and nobody's day is any different. Places are in meters of the tile, unless
 * they say otherwise.
 */
import { between, dist } from '../math';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import { ROAD_TREE_STRIDE } from '../raster/road-trees';
import { besideTree, type Bough, type Landing } from './bough-spots';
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
  /**
   * Those that a visitor shakes off: at most so many lie about; how long one hangs on for a street that
   * is in use until it comes down off the street instead, s, and then for people to step aside, who do
   * so when they are within so many m of it, and are asked again after so many s; how dry a dead one is.
   */
  shaken: { most: 8, hangs: 3, patience: 12, aside: 1.8, asks: 2.5, dry: 0.5 },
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
  /** A visitor shook it off. */
  shaken?: true;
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
  /** Whether nobody at all is to be seen within so many m of a place, on foot or not. */
  free(life: TileLife, at: Point, reach: number): boolean;
  /** Those who stand about within so many m of a place step aside. */
  clears(life: TileLife, at: Point, reach: number): void;
  /** Frightens the nearest people within so many m of a place, so many of them. */
  startle(life: TileLife, at: Point, reach: number, most: number): void;
};

type Weather = Pick<LifeEnv, 'wind' | 'windPreset' | 'storms' | 'rain' | 'gust'>;
type Branch = Lying & {
  id: string;
  life: TileLife;
  /** Which of the tile's trees by a street it comes from, if a storm broke it off. */
  index?: number;
  /** The tree that a visitor shook it off. */
  shaken?: Bough;
  seed: number;
  tree: Point;
  crown: number;
  /** Where it lands; and what there is about that if it is on the street. */
  spot: Landing;
  road?: Spot;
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
  /** Whoever stood under it has been warned. */
  warned?: true;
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
  /** Whether it is a day that has storms, and where the wind blows, by the last step. */
  private today = false;
  private wind?: Point | undefined;
  /** How many the visitor has shaken off. */
  private shakes = 0;

  constructor(private readonly world: BranchWorld) {}

  /** `gustAt` is how hard the wind blows at a place, 0 to its strength (life/gusts.ts). */
  step(
    dt: number,
    { wind, windPreset, storms, rain, gust }: Weather,
    zoom: number | undefined,
    gustAt: ((lng: number, lat: number) => number) | undefined,
  ) {
    this.today = !!storms;
    this.wind = wind ? { x: wind.dir[0], y: wind.dir[1] } : undefined;
    if (!storms) this.over();
    const strong =
      !!storms && windPreset === 'storm' && !!wind && wind.strength >= BRANCHES.holds[0];
    // A storm breathes: it isn't over in a lull.
    this.stormy = Math.max(0, this.stormy + (strong ? dt : -dt));
    if (!this.stormy && !this.live.length) return;
    this.clock += dt;
    const tiles = [...this.world.tiles()];
    for (const branch of [...this.live])
      if (!this.goesOn(branch, dt, rain, tiles, zoom)) this.drop(branch);
    // The visitor's own gust is part of what blows, and breaks nothing.
    if (!strong || gust || !gustAt || (zoom ?? BRANCHES.zoom) < BRANCHES.zoom) return;
    if (this.stormy < BRANCHES.first) return;
    if (this.live.filter(({ shaken }) => !shaken).length >= BRANCHES.most) return;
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
      if (fits) {
        this.breaks(life, tree, spot, { index });
        this.last = this.clock;
      }
      return;
    }
  }

  /** A visitor has shaken a tree until a bough of it gives way; false if enough of them lie about. */
  shaken(bough: Bough): boolean {
    if (this.live.filter(({ shaken }) => shaken).length >= BRANCHES.shaken.most) return false;
    for (const life of this.world.tiles()) {
      const { x, y } = lngLatToTile(life.tile, ...bough.at);
      if (!this.world.owns(life, { x, y })) continue;
      // Each is another branch than the last one off the same tree.
      const seed = (bough.seed + 7919 * ++this.shakes) & 0xffffff;
      const [at, shaken] = [
        { x: x / life.perMeter, y: y / life.perMeter },
        { ...bough, seed },
      ];
      if (this.today && this.ontoStreet(life, at, shaken, bough.seed)) return true;
      const landing = this.besideTree(life, at, shaken);
      this.breaks(life, { at, radius: bough.radius, seed }, landing, { shaken });
      return true;
    }
    return false;
  }
  /** It comes down on the street that its tree stands by, if there is room. */
  private ontoStreet(life: TileLife, at: Point, shaken: Bough, known: number): boolean {
    const trees = life.geo.roadTrees;
    if (!trees || shaken.palm) return false;
    for (let index = 0; index < trees.length / ROAD_TREE_STRIDE; index++) {
      const mapped = roadTreeOf(trees, index, life.perMeter);
      // Its place may be told in another tile's coarser units.
      if (mapped.seed !== known || dist(mapped.at, at) > 3) continue;
      const tree = { ...mapped, seed: shaken.seed };
      // Down the wind, or else over the street, one way along it or the other.
      const { x: hx, y: hy } = tree.heading;
      const ways = [1, -1].map((on) => ({ x: (hy + on * hx) * Math.SQRT1_2, y: (on * hy - hx) * Math.SQRT1_2 })); // prettier-ignore
      const ground = this.world.ground(life);
      for (const wind of this.wind ? [this.wind, ...ways] : ways) {
        const spot = spotFor(tree, wind, ground);
        if (!spot || !this.fits(life, spot)) continue;
        this.breaks(life, tree, spot, { shaken });
        return true;
      }
      return false;
    }
    return false;
  }
  private besideTree(life: TileLife, at: Point, { radius, seed, palm }: Bough) {
    const ground = this.world.ground(life);
    const seen = this.view(life, 0);
    const inside = ({ x, y }: Point) => {
      const place = { x: x * life.perMeter, y: y * life.perMeter };
      return seen(place) && this.world.owns(life, place);
    };
    const others = this.live.filter((one) => one.life === life);
    return besideTree(
      { at, radius, seed, ...(palm && { palm }) },
      2 * Math.PI * sample(seed, 0, 154),
      {
        ...ground,
        fits: (body) =>
          inside(body) &&
          others.every((one) => dist(one.spot.land, body) > (one.spot.length + body.length) / 2) &&
          ground.fits(body),
      },
      (place, reach) => this.world.free(life, place, reach),
    );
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
    { at: tree, radius: crown, seed }: Pick<RoadTree, 'at' | 'radius' | 'seed'>,
    spot: Spot | Landing,
    of: Pick<Branch, 'index' | 'shaken'>,
  ) {
    const { land, length } = spot;
    const road = 'street' in spot ? spot : undefined;
    const id = `${of.shaken ? 'shaken' : 'storm'}-branch:${seed}:${Math.round(this.clock)}`;
    // All of it is still under the crown, its twigs out on the side where it will fall.
    const far = dist(tree, land) || 1,
      out = Math.max(0, 0.95 * crown - length / 2);
    const [hx, hy] = [(land.x - tree.x) / far, (land.y - tree.y) / far];
    this.live.push({
      ...{
        id,
        life,
        seed,
        tree,
        crown,
        spot,
        phase: 'hangs',
        since: 0,
        withered: of.shaken?.dry ? BRANCHES.shaken.dry : 0,
        held: 0,
      },
      ...of,
      ...{ x: tree.x + hx * out, y: tree.y + hy * out, hx, hy },
      ...(road && {
        road,
        narrow: {
          id,
          at: this.lngLat(life, road.street),
          heading: [road.heading.x, road.heading.y],
          length: road.along,
          across: road.across,
        },
      }),
    });
    if (road) this.tellNarrows();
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
    const { life, spot, seed, road, shaken } = branch;
    if (zoom < BRANCHES.zoom - 0.5 || !tiles.includes(life)) return false;
    const at = { x: branch.x * life.perMeter, y: branch.y * life.perMeter };
    if (!this.world.owns(life, at) || !this.view(life, BRANCHES.far)(at)) return false;
    branch.since += dt;
    const room = spot.length / 2 + 0.6;
    const clear = () =>
      this.world.empty(life, spot.land, room) &&
      (!shaken || this.world.free(life, spot.land, room));
    // Whoever stands under it sees it coming.
    const { hangs, patience, aside, asks } = BRANCHES.shaken;
    if (shaken && (branch.phase === 'hangs' || branch.phase === 'cracks')) {
      const turn = Math.floor(branch.since / asks);
      if (!branch.warned || turn > Math.floor((branch.since - dt) / asks))
        this.world.clears(life, spot.land, room + aside);
      branch.warned = true;
    }
    switch (branch.phase) {
      case 'hangs': {
        if (!road) {
          if (clear()) this.becomes(branch, 'cracks');
          return branch.since < patience;
        }
        const way = this.world.narrows.get(branch.id);
        if (way?.placed && clear()) this.becomes(branch, 'cracks');
        else if (shaken && (way?.fits === false || branch.since >= hangs)) {
          this.offTheStreet(branch, shaken);
          return true;
        } else if (way?.fits === false) return false;
        if (branch.since < BRANCHES.hangs) return true;
        // The street was never clear, and the tree still has it.
        if (branch.index !== undefined)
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
        // Those come who live on its side of the street. Off the street it is in nobody's way.
        if (road) branch.call = this.world.outings.callOut(life, road.way[0], BRANCHES.reach);
        this.becomes(branch, 'lies', branch.since - BRANCHES.falls);
        return true;
      case 'lies': {
        if (!branch.call) {
          if (branch.since >= BRANCHES.lies[1]) this.becomes(branch, 'withers');
          return true;
        }
        const { doors } = branch.call;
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
        branch.withered += dt / (branch.narrow || !road ? BRANCHES.left : BRANCHES.withers);
        return branch.withered < 1;
    }
  }

  /** The street stays busy: it comes down beside its tree instead. */
  private offTheStreet(branch: Branch, shaken: Bough) {
    const { life, tree, crown: radius, seed } = branch;
    this.drop(branch);
    this.breaks(life, { at: tree, radius, seed }, this.besideTree(life, tree, shaken), { shaken });
  }

  /** Two or three come out of the nearest door; false if nobody can. */
  private send(branch: Branch, door: Point | undefined, rain: number): boolean {
    if (!door) return false;
    const { life, seed, road: spot } = branch;
    if (!spot) return false;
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
  private offStreet({ x, y, hx, hy, road }: Branch) {
    if (!road) return true;
    const { street, heading, half, length, width } = road;
    const right = (y - street.y) * heading.x - (x - street.x) * heading.y;
    const slant = Math.abs(hy * heading.x - hx * heading.y);
    const reach = 0.45 * length * slant + (SPOT.firm / 2) * width * Math.sqrt(1 - slant ** 2);
    return right - reach > half - 0.5;
  }

  /** Those that lie by the roadside now, for a truck to fetch. */
  *calls(): Generator<TruckCall> {
    for (const { id, life, road, phase, narrow, withered, x, y } of this.live)
      if (phase === 'withers' && road && !narrow && withered < 0.4)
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
    const { life, seed, spot, phase, since, withered, tree, crown, outing, shaken } = branch;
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
        ...(shaken && { shaken: true }),
        ...(phase === 'haul' && { hauled: 1 + Math.floor(outing!.pulls) }),
      },
    };
  }

  /** The day has no storms, such as one of a past year: what the visitor shook off stays off the street. */
  private over() {
    for (const branch of [...this.live]) if (!branch.shaken || branch.road) this.drop(branch);
    this.stormy = 0;
  }
  clear() {
    for (const branch of [...this.live]) this.drop(branch);
    this.stormy = 0;
    this.bounds = undefined;
  }
}
