/**
 * People who come home in the evening (SPEC.md §4 "Night glow"): somebody walks up to a house that is
 * still dark, goes in, and a moment later its light comes on. It is one of those who walk by, or else
 * someone who was at a neighbor's. The simulation knows nothing of it: it has the first go on along the
 * street, so they are left out of it for as long as they would show.
 */
import { tileToLngLat, type EmojiMood } from '@atlas/shared';
import type { Homes } from '../drawings/homes';
import { flatAreasOf } from '../life/areas';
import { PEOPLE } from '../life/config';
import { drawSeedOf, sample } from '../life/random';
import { SHIRT_PAINTS, walkFlap, type PersonLook } from '../life/people';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import type { TileDraw } from '../passes';
import { HOME_STRIDE } from '../raster/homes';
import {
  EXTENT,
  insidePolygon,
  lngLatToTile,
  metersPerUnit,
  ringCentroid,
  type TilePoint,
} from '../raster/tile-space';
import type { Touch } from './touches';

type LngLat = readonly [number, number];

export const HOMECOMING = {
  /** From where on people can be made out. */
  zoom: 17.9,
  /** One sets out so long after another, s, and no more than so many are on their way. */
  apart: [2, 5],
  most: 4,
  /** How far off the house is at most, m: from the street, and from a neighbor's; and at least. */
  street: 18,
  visit: 28,
  least: 5,
  /** Whose turn it is: at most so much of all homes is to come before this one. */
  soon: 0.4,
  children: 0.3,
  pace: 1.3,
  /** They come from so far in under a roof, and go so far in under the other, m. */
  inside: 1.3,
  /** So long after that the light is on, s. */
  light: 0.6,
  /** The narrowest wall with a door in it, m, how many of a house are tried, and how closely the way there is looked at, m. */
  wall: 1.5,
  doors: 4,
  step: 0.5,
  /** So many of them say how glad they are to be home, for so long, s. */
  glad: 0.5,
  bubble: 2.6,
} as const;
const GLAD: readonly EmojiMood[] = ['home', 'home', 'home', 'relaxed', 'hungry', 'tired'];

type Home = { index: number; seed: number; ring: readonly TilePoint[]; middle: TilePoint };
type Solid = {
  ring: readonly TilePoint[];
  box: readonly [west: number, north: number, east: number, south: number];
};
/** What stands in a tile, and which of it are homes, in its units. */
type Block = {
  tile: TileDraw['tile'];
  meters: number;
  solid: readonly Solid[];
  homes: readonly Home[];
};
const blocks = new WeakMap<Float32Array, Block>();
function blockOf(tile: TileDraw['tile'], life: LifeTile['life'], records: Float32Array): Block {
  let block = blocks.get(records);
  if (block) return block;
  // The same building is in both, as its middle tells.
  const spot = (x: number, y: number) => `${Math.round(x / 2)}/${Math.round(y / 2)}`;
  const known = new Map<string, number>();
  for (let i = 0; i < records.length; i += HOME_STRIDE)
    known.set(spot(records[i + 1]!, records[i + 2]!), i);
  const solid: Solid[] = [],
    homes: Home[] = [];
  const { kinds, rings } = flatAreasOf(life);
  kinds.forEach((kind, n) => {
    if (kind !== 'blocked') return;
    const ring: TilePoint[] = [];
    const outer = rings.polys[n]!;
    for (let i = rings.rings[outer]!; i < rings.rings[outer + 1]!; i++)
      ring.push({ x: rings.coords[2 * i]!, y: rings.coords[2 * i + 1]! });
    if (ring.length < 3) return;
    const [xs, ys] = [ring.map(({ x }) => x), ring.map(({ y }) => y)];
    solid.push({ ring, box: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] });
    const middle = ringCentroid(ring);
    const i = known.get(spot(middle.x, middle.y));
    if (i !== undefined) homes.push({ index: records[i]!, seed: records[i + 3]!, ring, middle });
  });
  block = { tile, meters: metersPerUnit(tile), solid, homes };
  blocks.set(records, block);
  return block;
}

const inTile = ({ x, y }: TilePoint) => x >= 0 && y >= 0 && x < EXTENT && y < EXTENT;
const apart = (a: TilePoint, b: TilePoint) => Math.hypot(a.x - b.x, a.y - b.y);
const along = (a: TilePoint, b: TilePoint, t: number): TilePoint => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** The homes within so many m of a place, the nearest first. */
const homesNear = ({ homes, meters }: Block, at: TilePoint, reach: number) =>
  homes
    .filter(({ middle }) => apart(middle, at) * meters < reach)
    .sort((a, b) => apart(a.middle, at) - apart(b.middle, at));

/** The middles of a house's widest walls, the nearest to a place first. */
const doorsOf = ({ ring }: Home, { meters }: Block, from: TilePoint): TilePoint[] =>
  ring
    .map((a, i) => [a, ring[(i + 1) % ring.length]!] as const)
    .filter(([a, b]) => apart(a, b) * meters >= HOMECOMING.wall)
    .sort(([a, b], [c, d]) => apart(c, d) - apart(a, b))
    .slice(0, HOMECOMING.doors)
    .map(([a, b]) => along(a, b, 0.5))
    .sort((a, b) => apart(a, from) - apart(b, from));

/** Whether nothing stands on the way between two places, up to a step before a door at either end. */
function clearWay(a: TilePoint, b: TilePoint, { solid, meters }: Block): boolean {
  const [west, north] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  const [east, south] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  const near = solid.filter(
    ({ box }) => box[0] <= east && box[2] >= west && box[1] <= south && box[3] >= north,
  );
  const long = apart(a, b) * meters;
  for (let at = HOMECOMING.step; at <= long - HOMECOMING.step; at += HOMECOMING.step) {
    const p = along(a, b, at / long);
    if (near.some(({ ring }) => insidePolygon([ring], p))) return false;
  }
  return true;
}

/** The first of these homes with a door that somebody can walk to from a place, and that door. */
function wayTo(from: TilePoint, homes: readonly Home[], block: Block, reach: number) {
  for (const home of homes)
    for (const door of doorsOf(home, block, from)) {
      const meters = apart(door, from) * block.meters;
      if (meters <= reach && meters >= HOMECOMING.least && clearWay(from, door, block))
        return { home, door, meters };
    }
  return undefined;
}

export type HomecomingScene = {
  /** Real ms. */
  now: number;
  zoom: number;
  bounds: LngLatBounds;
  tiles: readonly Pick<LifeTile, 'tile' | 'life'>[];
  homes: Homes;
  /** The tiles as they are drawn, which know their homes. */
  drawn: readonly TileDraw[];
  /** Whom the visitor holds, looks at or follows. */
  busy: readonly (number | undefined)[];
  /** Whether there is no power at a place. */
  dark?: (at: LngLat) => boolean;
};

/** Someone on the way home: from where, to which door, and how far that is. */
type Way = {
  id: number;
  agent: VisibleAgent;
  index: number;
  from: LngLat;
  door: LngLat;
  meters: number;
};
type Comer = Way & { since: number };

/** On their own feet, by themselves, and with nothing to do in the street. */
const free = (a: VisibleAgent) =>
  a.kind === 'person' &&
  a.ahead !== undefined &&
  (a.people?.length ?? 1) === 1 &&
  !a.people?.[0]?.pose &&
  !(a.event || a.prop || a.line || a.vehicle || a.aboard || a.peddler || a.candle || a.torch) &&
  !(a.holds || a.speech || a.stays || a.dizzy) &&
  !(a.bag || a.hails || a.work || a.carries || a.builds || a.loading);

export class Homecoming {
  private comers: Comer[] = [];
  /** Whom the simulation still has out there, though they have gone home; and how often that changed. */
  private readonly away = new Set<number>();
  private changes = 0;
  private kept: { of: VisibleAgent[]; changes: number; others: VisibleAgent[] } | undefined;
  private next = 0;
  private serial = 0;

  /** `show` puts a bubble on the map, and `click` lets a light switch be heard. */
  constructor(
    private readonly show: (bubble: Touch) => void,
    private readonly click: (at: LngLat, id: number) => void,
  ) {}

  /** Those who have not gone home: the same list for the same `agents`, if it is to be `kept`. */
  others(agents: VisibleAgent[], kept = false): VisibleAgent[] {
    if (!this.away.size) return agents;
    if (kept && this.kept?.of === agents && this.kept.changes === this.changes)
      return this.kept.others;
    const others = agents.filter((agent) => !this.has(agent));
    if (kept) this.kept = { of: agents, changes: this.changes, others };
    return others;
  }

  /** Those on their way, as they are drawn. */
  update(agents: readonly VisibleAgent[], scene: HomecomingScene): VisibleAgent[] {
    const { now, zoom, bounds, homes } = scene;
    const [west, south, east, north] = bounds;
    const shows = ({ lng, lat }: VisibleAgent) =>
      lng > west && lng < east && lat > south && lat < north;
    if (this.away.size) {
      // Once they would be out of sight they are with the others again.
      const seen = new Set(this.comers.map(({ id }) => id));
      for (const agent of agents)
        if (this.has(agent) && shows(agent)) seen.add(agent.inspectionId!);
      for (const id of this.away) if (!seen.has(id) && this.away.delete(id)) this.changes++;
    }
    if (zoom >= HOMECOMING.zoom && this.comers.length < HOMECOMING.most && now >= this.next) {
      const [least, most] = HOMECOMING.apart;
      this.next = now + 1000 * (least + (most - least) * sample(++this.serial, 0, 31));
      this.setOut(
        agents.filter((agent) => shows(agent) && free(agent) && !this.has(agent)),
        scene,
      );
    }
    const walking: VisibleAgent[] = [];
    this.comers = this.comers.filter((comer) => {
      const way = ((now - comer.since) / 1000) * HOMECOMING.pace;
      const total = comer.meters + HOMECOMING.inside;
      if (way < total) walking.push(walker(comer, way));
      if (way < total + HOMECOMING.light * HOMECOMING.pace) return true;
      homes.arrive(comer.index, now);
      this.greet(comer, scene);
      return false;
    });
    return walking;
  }

  clear() {
    this.comers = [];
    this.away.clear();
    this.changes++;
  }

  private has({ inspectionId }: VisibleAgent) {
    return inspectionId !== undefined && this.away.has(inspectionId);
  }

  private greet({ door, id, index }: Comer, { dark }: HomecomingScene) {
    if (!dark?.(door)) this.click(door, id);
    const mood = GLAD[Math.floor((sample(id, 0, 32) / HOMECOMING.glad) * GLAD.length)];
    if (mood)
      this.show({
        at: door,
        seconds: HOMECOMING.bubble,
        layer: 'over',
        key: `home/${index}`,
        bubble: { mood, from: 0, to: HOMECOMING.bubble },
      });
  }

  /** Sends someone home to a dark house: one of these people, or else a neighbor's guest. */
  private setOut(people: readonly VisibleAgent[], scene: HomecomingScene) {
    const { tiles, drawn, homes, now } = scene;
    const near = tiles.flatMap(({ tile, life }) => {
      const same = ({ tile: t }: TileDraw) => t.z === tile.z && t.x === tile.x && t.y === tile.y;
      const records = drawn.find(same)?.mesh.homes;
      return records ? [blockOf(tile, life, records)] : [];
    });
    const dark = ({ index, seed }: Home) => {
      const turn = homes.turn(seed);
      const awaits = this.comers.some((comer) => comer.index === index);
      return turn >= 0 && turn <= HOMECOMING.soon && !awaits && !homes.lit(index);
    };
    const walked = this.fromStreet(people, near, dark, scene);
    const way = walked ?? this.fromNeighbors(near, dark, scene);
    if (!way) return;
    this.comers.push({ ...way, since: now });
    homes.expect(way.index, now);
    if (!walked) return;
    this.away.add(way.id);
    this.changes++;
  }

  private fromStreet(
    people: readonly VisibleAgent[],
    near: readonly Block[],
    dark: (home: Home) => boolean,
    { busy }: HomecomingScene,
  ): Way | undefined {
    const first = Math.floor(sample(this.serial, 0, 33) * people.length);
    for (let n = 0; n < Math.min(6, people.length); n++) {
      const { inspectionId: id, speech: _, emoji: __, ...agent } = people[(first + n) % people.length]!; // prettier-ignore
      if (id === undefined || busy.includes(id)) continue;
      for (const block of near) {
        const at = lngLatToTile(block.tile, agent.lng, agent.lat);
        if (!inTile(at)) continue;
        const { street } = HOMECOMING;
        const way = wayTo(at, homesNear(block, at, 1.5 * street).filter(dark), block, street);
        if (way)
          return {
            id,
            // Still looks like themselves, but nobody the simulation would answer for.
            agent: { ...agent, drawSeed: id },
            index: way.home.index,
            from: [agent.lng, agent.lat],
            door: tileToLngLat(block.tile, way.door),
            meters: way.meters,
          };
      }
    }
    return undefined;
  }

  private fromNeighbors(
    near: readonly Block[],
    dark: (home: Home) => boolean,
    { bounds: [west, south, east, north], homes }: HomecomingScene,
  ): Way | undefined {
    const { visit, inside, children } = HOMECOMING;
    for (let n = 0; n < 5; n++) {
      // Anywhere but close to the edges of the screen.
      const [x, y] = [34, 35].map((tag) => 0.12 + 0.76 * sample(this.serial, n, tag)) as [number, number]; // prettier-ignore
      const spot: LngLat = [west + (east - west) * x, south + (north - south) * y];
      const block = near.find(({ tile }) => inTile(lngLatToTile(tile, ...spot)));
      if (!block) continue;
      const { tile } = block;
      const target = homesNear(block, lngLatToTile(tile, ...spot), visit).find(dark);
      if (!target) continue;
      const others = homesNear(block, target.middle, visit + 8).filter(
        (home) => home !== target && homes.lit(home.index),
      );
      for (const door of doorsOf(target, block, target.middle)) {
        // The way is the same from the door that waits.
        const way = wayTo(door, others, block, visit);
        if (!way) continue;
        const id = drawSeedOf(way.home.seed, this.serial);
        const look: PersonLook = {
          figure: sample(id, 0, 36) < children ? 'child' : 'adult',
          paint: SHIRT_PAINTS[Math.floor(sample(id, 0, 37) * SHIRT_PAINTS.length)]!,
          lateral: 0,
          back: 0,
          flap: 0,
        };
        // From under the neighbor's roof.
        const long = way.meters + inside;
        const from = tileToLngLat(tile, along(door, way.door, long / way.meters));
        const [lng, lat] = from;
        return {
          id,
          agent: { kind: 'person', lng, lat, flap: 0, people: [look], drawSeed: id },
          index: target.index,
          from,
          door: tileToLngLat(tile, door),
          meters: long,
        };
      }
    }
    return undefined;
  }
}

function walker({ agent, from, door, meters }: Comer, way: number): VisibleAgent {
  const at = (m: number): [number, number] => [
    from[0] + ((door[0] - from[0]) * m) / meters,
    from[1] + ((door[1] - from[1]) * m) / meters,
  ];
  const [lng, lat] = at(way);
  const flap = walkFlap(way, PEOPLE.stride);
  const people = agent.people?.map((look) => ({ ...look, flap }));
  return { ...agent, lng, lat, ahead: at(way + 1), flap, ...(people && { people }) };
}
