/**
 * People in a brownout (SPEC.md §4): some of those who are out light a candle or a flashlight, and
 * neighbors come to their doors until the power is back. All of it is only drawn: the simulation
 * knows nothing of it, so whoever it sent stay where they are in the list, and the neighbors follow.
 */
import { localMetricProjection, type EmojiMood } from '@atlas/shared';
import { PEOPLE } from '../life/config';
import { drawSeedOf, sample } from '../life/exhaust';
import { placeSeed } from '../life/lights';
import { boundsOf } from '../life/occupancy';
import { SHIRT_PAINTS, walkFlap, type PersonLook } from '../life/people';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import type { Feel } from '../life/tap';
import { insidePolygon, signedArea, type TilePoint } from '../raster/tile-space';
import { between } from '../touch/ink';
import type { Touch } from '../touch/touches';
import { AREA } from './area';
import { homesRound } from './homes';
import { DUSK } from './lamps';
import { orderAt, outAt, OUTAGE, type Outage } from './outage';

type LngLat = readonly [number, number];

/** Seconds are counted from when the lights went out or, for `off` and `home`, came back. */
const LIGHTS = {
  /** More of them would light the street up again. */
  most: 16,
  /** The share of those on foot who light something. */
  share: 0.5,
  on: [0.8, 5],
  off: [2, 6],
  /** From here on it rains too hard for a candle. */
  rain: 0.5,
} as const;
const DOORS = {
  /** How far from the lamp, m, how far from one another, and how many. */
  reach: 45,
  apart: 5,
  most: 6,
  /** In a neighborhood without power so many more come out all over it, so far from one another. */
  over: { most: 14, apart: 45 },
  /** Few get up for it at night, min. */
  late: { from: 23 * 60, to: 5 * 60, most: 2 },
  /** How far they stay from a pole whose line is down, and from the middle of the street along its wire, m. */
  off: 6,
  /** The narrowest wall with a door in it, m. */
  wall: 1,
  /** From where to where they walk, m from the wall, and how fast, m/s. */
  inside: 1.2,
  outside: 1.6,
  pace: 1.1,
  /** How long they take to turn round for home, s. */
  turns: 0.5,
  /** Finding the houses takes a moment, so it waits until the dark has set in. */
  sought: 1.5,
  opens: [2, 5],
  home: [2, 6],
  /** Nobody stands in a storm for long: they look so long, and come again when the light is back. */
  looks: [18, 30],
  again: [0.3, 1.5],
  last: [6, 9],
  bubble: 2.5,
} as const;
/** Over a few of the houses in the dark is what their people have found, for so long, s. */
const HOMES = {
  reach: 90,
  /** From when on, once candles burn in some; the next one so much later, and far more so at night. */
  from: 4,
  next: [2.2, 4.5],
  late: 4,
  shows: 3.2,
  /** How far from the last one, so that two bubbles don't cover each other, m. */
  apart: 22,
  /** One of so many in a row is a flashlight, so that every dark block shows both. */
  torch: 3,
} as const;
const WALK = DOORS.inside + DOORS.outside;
/** How long after the light began to come back the last of them is indoors, s. */
const overAfter = ({ fault }: Outage) => (fault ? DOORS.last : DOORS.home)[1] + WALK / DOORS.pace;

type Reaction = Feel & { after: number };
/** And for so long it is news, s. */
const NEWS = 3;
/** How those who are out take it, so many seconds later. */
const DISMAY: Reaction = {
  after: OUTAGE.darkMs / 1000,
  moods: ['sideeye', 'confused', 'impatient', 'scared'],
  reach: 60,
  cap: 5,
};
const JOY: Reaction = {
  ...{ after: 0.6, moods: ['party', 'happy', 'cheers'], reach: 90, cap: 8 },
  says: 'power',
};
/** What the nearest neighbors make of it: only so many of them say so. */
const AT_THE_DOOR: readonly EmojiMood[] = ['confused', 'gossip', 'impatient'];

const handed = (agent: VisibleAgent, seed: number, torch: boolean): VisibleAgent =>
  torch ? { ...agent, torch } : { ...agent, candle: true, candleSeed: seed };

/** On their own feet, with a hand free: whoever directs the traffic needs both, and has a wand. */
const free = (a: VisibleAgent) =>
  a.kind === 'person' &&
  !(a.event || a.prop || a.line || a.vehicle || a.aboard || a.peddler || a.candle) &&
  a.people?.[0]?.kind !== 'enforcer';

/**
 * `agents` with a light in the hands of some. `lit` is who has one, and keeps it wherever they go;
 * a storm's dark lasts so long that whoever is out of sight has to make room for others.
 */
function withLights(
  agents: readonly VisibleAgent[],
  outage: Outage,
  now: number,
  rain: number,
  lit: Set<number>,
): VisibleAgent[] {
  const { id, since, back } = outage;
  const here = new Set<number>();
  const joined = agents.map((agent) => {
    const who = agent.inspectionId ?? agent.drawSeed;
    if (who === undefined || !free(agent)) return agent;
    const [dice, turn] = [sample(who, id, 1), sample(who, id, 2)];
    if (dice >= LIGHTS.share) return agent;
    if (
      back === undefined &&
      lit.size < LIGHTS.most &&
      !lit.has(who) &&
      now >= since + 1000 * between(LIGHTS.on, turn) &&
      outAt(outage, [agent.lng, agent.lat], now)
    )
      lit.add(who);
    if (!lit.has(who)) return agent;
    here.add(who);
    if (back !== undefined && now >= back + 1000 * between(LIGHTS.off, turn)) return agent;
    return handed(agent, who, rain >= LIGHTS.rain || dice < LIGHTS.share / 2);
  });
  if (outage.fault) for (const who of lit) if (!here.has(who)) lit.delete(who);
  return joined;
}

/** Someone who comes out of their house, by the wall nearest to the lamp. */
type Neighbor = {
  /** Where in the wall the door is, and a meter straight out from there, [lng, lat]. */
  door: LngLat;
  out: LngLat;
  seed: number;
};

type Door = { at: TilePoint; out: TilePoint; away: number };
/** Where to step out of a house: the middle of a wall, with a way off it for whoever does. */
function doorOf(
  ring: readonly TilePoint[],
  clear: (spot: TilePoint) => boolean,
  reach: number,
): Door[] {
  const side = Math.sign(signedArea(ring));
  let best: Door | undefined;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length]!;
    const wide = Math.hypot(b.x - a.x, b.y - a.y);
    const at = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const away = Math.hypot(at.x, at.y);
    if (wide < DOORS.wall || away > (best?.away ?? reach)) return;
    const out = { x: (side * (b.y - a.y)) / wide, y: (-side * (b.x - a.x)) / wide };
    if (clear({ x: at.x + out.x * DOORS.outside, y: at.y + out.y * DOORS.outside }))
      best = { at, out, away };
  });
  return best ? [best] : [];
}

const lateAt = (minutes: number) => minutes >= DOORS.late.from || minutes < DOORS.late.to;

/** Who comes to their door at this hour (local minutes), those nearest to the lamp first. */
export function neighborsOf(
  { id, lamp, block, fault }: Outage,
  tiles: readonly Pick<LifeTile, 'tile' | 'life'>[],
  minutes: number,
): Neighbor[] {
  const { to } = localMetricProjection(lamp);
  const reach = (fault ? AREA.reach : DOORS.reach) + DOORS.outside;
  const { solid, homes, lngLat } = homesRound(lamp, tiles, reach);
  const [east, north] = fault ? to(fault.at) : [0, 0];
  const live = fault ? [[0, 0] as const, ...(fault.wire?.way ?? [])] : [];
  const clear = (spot: TilePoint) =>
    orderAt(block, lngLat(spot)) > 0 &&
    live.every(([x, y]) => Math.hypot(spot.x - east - x, spot.y + north - y) > DOORS.off) &&
    !solid.some(
      ({ outline, bounds: [west, north, east, south] }) =>
        spot.x >= west &&
        spot.x <= east &&
        spot.y >= north &&
        spot.y <= south &&
        insidePolygon(outline, spot),
    );
  const doors: Door[] = [];
  const open = (at: TilePoint, apart: number) =>
    doors.every((door) => Math.hypot(at.x - door.at.x, at.y - door.at.y) >= apart);
  const share = lateAt(minutes) ? DOORS.late.most / DOORS.most : 1;
  const near = homes.flatMap((ring) => doorOf(ring, clear, DOORS.reach));
  for (const door of near.sort((a, b) => a.away - b.away)) {
    if (doors.length === DOORS.most * share) break;
    // Two halves of one house, or the same one from the next tile.
    if (open(door.at, DOORS.apart)) doors.push(door);
  }
  if (fault) {
    const most = doors.length + Math.round(DOORS.over.most * share);
    // Looked at in no order, and only as many as it takes.
    const turn = ([corner]: TilePoint[]) => sample(placeSeed(corner!.x, corner!.y), id, 7);
    for (const { ring } of homes
      .map((ring) => ({ ring, turn: turn(ring) }))
      .sort((a, b) => a.turn - b.turn)) {
      if (doors.length === most) break;
      if (!open(ring[0]!, DOORS.over.apart)) continue;
      const [door] = doorOf(ring, clear, AREA.reach);
      if (door && open(door.at, DOORS.over.apart)) doors.push(door);
    }
  }
  return doors.map(({ at, out }) => {
    const door = lngLat(at),
      off = lngLat({ x: at.x + out.x, y: at.y + out.y });
    return {
      door,
      out: [off[0] - door[0], off[1] - door[1]],
      seed: placeSeed(door[0] * 1e5, door[1] * 1e5),
    };
  });
}

/** The middles of the houses in the dark about `lamp`, in no order. */
function darkHomes(
  lamp: LngLat,
  block: Outage['block'],
  tiles: OutageScene['tiles'],
  id: number,
): LngLat[] {
  const { homes, lngLat } = homesRound(lamp, tiles, HOMES.reach);
  return homes
    .map((ring) => {
      const [west, north, east, south] = boundsOf(ring);
      const at = lngLat({ x: (west + east) / 2, y: (north + south) / 2 });
      return { at, turn: sample(placeSeed(at[0] * 1e5, at[1] * 1e5), id, 8) };
    })
    .filter(({ at }) => orderAt(block, at) > 0)
    .sort((a, b) => a.turn - b.turn)
    .map(({ at }) => at);
}

/** A neighbor on their way out or in, or standing before their door. */
type Out = { neighbor: Neighbor; agent: VisibleAgent; stands: boolean };
/** When a neighbor comes out and when they turn to go in again, ms: each of the times they do. */
function visitsOf(
  { id, since, back, fault }: Outage,
  seed: number,
): [opens: number, home: number][] {
  const after = (from: number, seconds: readonly [number, number], tag: number) =>
    from + 1000 * between(seconds, sample(seed, id, tag));
  const opens = after(since, DOORS.opens, 3);
  const wet = fault ? after(opens, DOORS.looks, 6) : Infinity;
  if (back === undefined) return [[opens, wet]];
  // With the power back before they are at the door, they stay in.
  if (back < opens) return [];
  if (back < wet) return [[opens, after(back, DOORS.home, 4)]];
  const indoors = wet + (1000 * WALK) / DOORS.pace;
  return [
    [opens, wet],
    [Math.max(indoors, after(back, DOORS.again, 3)), after(back, DOORS.last, 4)],
  ];
}
/** Those of the neighbors who are out at `now`. */
function steppedOut(
  neighbors: readonly Neighbor[],
  outage: Outage,
  now: number,
  rain: number,
  dark: boolean,
): Out[] {
  const { id, back } = outage;
  const waves = back !== undefined && now >= back + 1000 * JOY.after;
  return neighbors.flatMap((neighbor) => {
    const { door, out, seed } = neighbor;
    const visit = visitsOf(outage, seed)
      .filter(([opens]) => now >= opens)
      .at(-1);
    if (!visit) return [];
    const [opens, home] = visit;
    const gone = Math.max(0, now - home) / 1000;
    const way =
      Math.min(WALK, ((Math.min(now, home) - opens) / 1000) * DOORS.pace) - gone * DOORS.pace;
    if (way <= 0) return [];
    const stands = way === WALK;
    const torch = dark && (rain >= LIGHTS.rain || sample(seed, id, 1) < 0.5);
    const at = (meters: number): [number, number] => [
      door[0] + out[0] * meters,
      door[1] + out[1] * meters,
    ];
    const off = way - DOORS.inside;
    const [lng, lat] = at(off);
    const flap = stands ? 0 : walkFlap(way, PEOPLE.stride);
    const round = Math.PI * Math.min(1, Math.max(0, 1 - (home - now) / 1000 / DOORS.turns));
    const [cos, sin] = [Math.cos(round), Math.sin(round)];
    // Whoever has a flashlight just holds it.
    const pose = waves ? 'hail' : torch ? undefined : 'attentive';
    const look: PersonLook = {
      figure: 'adult',
      paint: SHIRT_PAINTS[Math.floor(sample(seed, 0, 5) * SHIRT_PAINTS.length)]!,
      lateral: 0,
      back: 0,
      flap,
      ...(stands && pose && { pose }),
    };
    const agent: VisibleAgent = {
      kind: 'person',
      lng,
      lat,
      ahead: [lng + out[0] * cos - out[1] * sin, lat + out[0] * sin + out[1] * cos],
      flap,
      people: [look],
      drawSeed: drawSeedOf(seed, 0),
    };
    return [{ neighbor, agent: dark ? handed(agent, seed, torch) : agent, stands }];
  });
}

/** What a brownout's people go by, besides the brownout. */
export type OutageScene = {
  now: number;
  rain: number;
  /** 1 by day, 0 in the dark. A storm may take the power by day, when nobody needs a light. */
  daylight: number;
  /** The city's local time, minutes past midnight. */
  minutes: number;
  /** The loaded tiles around. */
  tiles: readonly Pick<LifeTile, 'tile' | 'life'>[];
};

/** The people of one brownout, until a moment after its power is back. */
export class OutageCrowd {
  readonly id: number;
  /** Whether anyone has a light in their hands just now. */
  lights = false;
  private readonly lit = new Set<number>();
  private neighbors: readonly Neighbor[] | undefined;
  /** Woken by it. */
  private late = false;
  private took: Reaction | undefined;
  private readonly said = new Map<Neighbor, EmojiMood>();
  /** The houses it is dark in, in no order, which of them is next, and when, ms. */
  private homes: readonly LngLat[] | undefined;
  private turn = 0;
  private next = 0;
  /** So many of them had a bubble. */
  private shown = 0;

  /** `feel` has those in the simulation show a mood or say it, and `show` puts a bubble over a neighbor. */
  constructor(
    private outage: Outage,
    private readonly feel: (
      at: LngLat,
      ...how: [Feel['moods'], reach: number, cap: number, says: Feel['says']]
    ) => void,
    private readonly show: (bubble: Touch) => void,
  ) {
    this.id = outage.id;
  }

  /**
   * `agents` as they are in the dark, the neighbors after them; undefined when there is no more to
   * it. A brownout that is gone (no `current`) before its power came back takes its people along.
   */
  join(
    agents: readonly VisibleAgent[],
    current: Outage | undefined,
    { now, rain, daylight, minutes, tiles }: OutageScene,
  ): VisibleAgent[] | undefined {
    const outage = (this.outage = current ?? this.outage);
    const { lamp, since, back } = outage;
    const dark = 1 - daylight >= DUSK;
    if (back === undefined ? !current : now >= back + 1000 * overAfter(outage)) return;
    const how = back === undefined ? DISMAY : JOY;
    const at = (back ?? since) + 1000 * how.after;
    if (this.took !== how && now >= at) {
      this.took = how;
      // Whoever looks at them only later finds them used to it.
      if (now < at + 1000 * NEWS) this.feel(lamp, how.moods, how.reach, how.cap, how.says);
    }
    if (!this.neighbors && back === undefined && now >= since + 1000 * DOORS.sought) {
      this.neighbors = neighborsOf(outage, tiles, minutes);
      this.late = lateAt(minutes);
    }
    const out = steppedOut(this.neighbors ?? [], outage, now, rain, dark);
    for (const { neighbor, agent, stands } of out) if (stands) this.speak(neighbor, agent);
    if (dark && back === undefined) this.lightHomes(outage, tiles, now);
    const joined = dark ? withLights(agents, outage, now, rain, this.lit) : [...agents];
    this.lights = dark && (out.length > 0 || this.lit.size > 0);
    return [...joined, ...out.map(({ agent }) => agent)];
  }

  /** A candle or a flashlight over one house after another. */
  private lightHomes(outage: Outage, tiles: OutageScene['tiles'], now: number) {
    const { id, lamp, since, block, fault } = outage;
    if (fault || now < Math.max(this.next, since + 1000 * HOMES.from)) return;
    this.homes ??= darkHomes(lamp, block, tiles, id);
    const { homes, turn } = this;
    this.next = now + 1000 * between(HOMES.next, sample(id, turn, 9)) * (this.late ? HOMES.late : 1); // prettier-ignore
    const at = homes[turn % homes.length];
    if (!at) return;
    const last = homes[(turn + homes.length - 1) % homes.length]!;
    this.turn++;
    if (homes.length > 1 && Math.hypot(...localMetricProjection(at).to(last)) < HOMES.apart) return;
    const shown = this.shown++;
    const torch = shown % HOMES.torch === Math.floor(HOMES.torch * sample(id, Math.floor(shown / HOMES.torch), 10)); // prettier-ignore
    this.show({
      at,
      seconds: HOMES.shows,
      layer: 'over',
      key: `home/${id}/${turn}`,
      bubble: {
        ...{ mood: torch ? 'torch' : 'candlelit', wordless: true },
        ...{ from: 0, to: HOMES.shows, up: 2, sign: true },
      },
    });
  }

  private speak(neighbor: Neighbor, { lng, lat }: VisibleAgent) {
    const place = this.neighbors!.indexOf(neighbor);
    const mood = this.took === JOY ? JOY.moods[place] : this.late ? 'sleepy' : AT_THE_DOOR[place];
    if (!mood || this.said.get(neighbor) === mood) return;
    this.said.set(neighbor, mood);
    this.show({
      at: [lng, lat],
      seconds: DOORS.bubble,
      layer: 'over',
      key: `door/${neighbor.seed}`,
      bubble: { mood, from: 0, to: DOORS.bubble },
    });
  }
}
