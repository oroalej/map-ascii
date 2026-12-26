/**
 * Egrets that go with a carabao (SPEC.md §4 "Wildlife"): they stalk after the animal for what its
 * feet stir up, and one rides on its back. More of them go with a tractor or a harvester, and with a bulldozer on a
 * landfill. They know the animal only by where the frame has it, and
 * are forgotten soon after it is gone: whoever comes by finds the same party already at it.
 */
import { localMetricProjection } from '@atlas/shared';
import { classId } from '../classes';
import { BIRD_SPECIES, BirdPose } from '../life/birds';
import { drawSeedOf, sample } from '../life/exhaust';
import type { VisibleAgent } from '../life/simulate';
import { between } from '../touch/ink';
import { apart, bearing, clamp, off, turnTo, type Range, type Spot } from './plane';
import type { LngLat, Troop, Wild, WildScene } from './scene';

const PARTY = {
  /**
   * The share of carabaos with egrets, how many each has, and how many there are in all at most. A
   * field may be full of carabaos: one that comes so close to another with egrets, m, has none.
   */
  share: 0.5,
  size: [2, 4],
  most: 16,
  apart: 25,
  /** How far behind the middle of the carabao one rides, m. */
  back: 0.3,
  /** Whoever leads the animal may be missing from the frames for so long, s, before they fly off. */
  grace: 1.5,
} as const;
/** Down to how high a sun, degrees, and up to how hard a rain, 0-1, they stay, and come back. */
const FAIR = { stay: [0, 0.5], come: [3, 0.3] } as const;
/**
 * Around the animal, m: how much room it takes along its way and to its sides, how far off they like
 * to be, from where they fly after it, and how far they keep from each other. Then up to how much
 * ground to a character, m, there is room for them, and what is not as in `PARTY`.
 */
type Room = { along: number; across: number; off: Range; leash: Range; apart: number; far: number; share?: number; size?: Range }; // prettier-ignore
const ROOM: Room = { along: 2.9, across: 2.1, off: [2, 4], leash: [4.2, 5.8], apart: 2.3, far: 2 };
/** Around a machine, which nobody rides: whatever it turns up is there for many. */
const ROOMS: Partial<Record<Lead, Room>> = {
  tractor: { along: 5, across: 3, off: [5, 12], leash: [11, 17], apart: 3, far: 3.4, share: 1, size: [5, 7] }, // prettier-ignore
  harvester: { along: 4.4, across: 3, off: [5, 11], leash: [11, 17], apart: 2.8, far: 3.4, share: 1, size: [6, 8] }, // prettier-ignore
  bulldozer: { along: 5, across: 3.4, off: [5, 13], leash: [14, 20], apart: 2.4, far: 3.4, share: 1, size: [6, 8] }, // prettier-ignore
};
const roomOf = ({ lead }: Party) => ROOMS[lead] ?? ROOM;
const FARTHEST = 3.4;
/**
 * On foot: m/s, in no hurry and to keep up, and m/s²; how fast they turn, rad/s; how far they go at a
 * time, m, and stand in between, s, by the animal and behind it; and after how long they give up on
 * getting there, s.
 */
const WALK = {
  speed: [0.4, 0.65],
  hurry: 0.85,
  ease: 1.6,
  turn: 4,
  stride: [0.6, 2.2],
  pause: [0.8, 4],
  brief: [0.3, 1.4],
  tries: 6,
} as const;
/** How long one rides, and how long nobody does, s; and how often one is up there at first sight. */
const RIDE = { stay: [40, 110], between: [15, 45], share: 0.7 } as const;
/** A flutter after the animal, or onto its back: s to get off and down, and m/s in between. */
const HOP = { s: 0.45, speed: 4.5 } as const;
/**
 * In the air: m/s, and below what they beat their wings hard; how far out they circle, m; how soon
 * they turn, 1/s, and as they come down; and how long they fly straight off at first, s.
 */
const FLY = {
  speed: [5.6, 7.4],
  hard: 4.6,
  round: [8, 13],
  turn: 2.2,
  down: 5,
  burst: 1.1,
} as const;
/**
 * How close the cursor may come, m and characters, and how many times as far a click does it; how
 * soon they are off, s, those next to it and the others; how long they stay up, s, and how long if
 * it is in their way again; and how long they are seen to flee, s.
 */
const SHY = {
  meters: 3.5,
  characters: 3,
  click: 1.6,
  soon: [0.05, 0.25],
  later: [0.2, 0.8],
  up: [8, 12],
  again: [3, 6],
  flees: 2.5,
} as const;
/** One goes or comes after another, for the night and the rain: s to the first, and between them. */
const LEAVE = [0.5, 1.6] as const,
  COME = [2, 3.5] as const;
/** So far out of the view, m, whoever leaves is gone, and whoever comes sets off. */
const OUTSIDE = 8;
/** A frame is taken in steps of so many s; after so long without one everybody starts afresh. */
const STEP = 0.05,
  GAP = 5;

const LABELS = {
  carabao: 'Egret with a carabao (simulated)',
  'hand-tractor': 'Egret behind a hand tractor (simulated)',
  tractor: 'Egret behind a tractor (simulated)',
  harvester: 'Egret behind a harvester (simulated)',
  bulldozer: 'Egret on the landfill (simulated)',
} as const;
type Lead = keyof typeof LABELS;
const isLead = (vehicle: VisibleAgent['vehicle']): vehicle is Lead =>
  !!vehicle && vehicle in LABELS;

/** What they come down on: bare earth too; and the line of a boundary tells nothing of its ground. */
const FIRM: ReadonlySet<number> = new Set([
  0,
  ...['farmland', 'grass', 'park', 'planting', 'admin_city', 'admin_subdivision'].map(classId),
]);

type Egret = Spot & {
  seed: number;
  drawSeed: number;
  /**
   * On the `ground`, on its way to its `goal` if it `walks`; in a `hop` there, or `up` onto the back;
   * on a `ride`; going `round`, scared; about to `land` at its goal; about to `leave`; or `away`.
   */
  mode: 'ground' | 'hop' | 'ride' | 'round' | 'land' | 'leave' | 'away';
  walks: boolean;
  up: boolean;
  goal: Spot;
  /** Where its hop started. */
  from: Spot;
  /** Which way it looks, wants to look, and flies off, radians from east to north; and m/s. */
  way: number;
  bearing: number;
  exit: number;
  vx: number;
  vy: number;
  /** When it began with what it does, when it is done with it, and when it takes off, s. */
  since: number;
  until: number;
  bolt: number;
  /** How many dice it has rolled. */
  rolls: number;
};
/** Meters are east and north of where the animal was first seen. */
type Party = Spot & {
  to: (at: readonly number[]) => [number, number];
  from: (at: LngLat) => [number, number];
  birds: Egret[];
  /** What they go with, which way it heads, when a frame last had it, and where in its list. */
  lead: Lead;
  way: number;
  seen: number;
  index: number | undefined;
  /** When one next gets on its back, or off; and whether they stay with it. */
  turn: number;
  stays: boolean;
};
/** What a party goes by in a step. */
type Now = {
  clock: number;
  dt: number;
  cursor: Spot | undefined;
  /** How close that may come, m. */
  reach: number;
  /** The view, m: its west, south, east and north. */
  view: readonly [number, number, number, number];
  firm: (at: Spot) => boolean;
};

/** The next of an egret's dice; and what it is like, which never changes. */
const roll = (bird: Egret, range: Range = [0, 1]) =>
  between(range, sample(bird.seed, bird.rolls++, 201));
const own = (bird: Egret, tag: number, range: Range) => between(range, sample(bird.seed, tag, 202));

/** How far ahead of the animal a place is, and how far to its left. */
function beside(party: Party, at: Spot): [number, number] {
  const [dx, dy] = [at.x - party.x, at.y - party.y];
  const [cos, sin] = [Math.cos(party.way), Math.sin(party.way)];
  return [dx * cos + dy * sin, dy * cos - dx * sin];
}
/** How near a place is to under its feet: 1 is as close as they like. */
const clear = (party: Party, [ahead, left]: readonly [number, number]) =>
  Math.hypot(ahead / roomOf(party).along, left / roomOf(party).across);
const saddle = (party: Party) => off(party, party.way, -PARTY.back);

/** Whether it stands somewhere on the ground, or is about to. */
const settles = ({ mode, up }: Egret) =>
  mode === 'ground' || mode === 'land' || (mode === 'hop' && !up);

/** What there is against a place for a bird: as much as this if it can't go there. */
const BAR = 20;
function against(party: Party, bird: Egret, at: Spot, { cursor, reach, firm }: Now): number {
  const place = beside(party, at);
  const [ahead, left] = place;
  const room = roomOf(party);
  let sum = 0.8 * roll(bird);
  sum += 8 * Math.max(0, 1.1 - clear(party, place));
  const far = Math.hypot(ahead, left);
  sum += 0.6 * Math.max(0, far - room.off[0]) + 1.5 * Math.max(0, far - room.off[1]);
  // Not in its way, nor to its right, where whoever leads it walks.
  sum += 0.6 * Math.max(0, ahead);
  if (left < -0.8 && ahead > -1.8) sum += 3;
  for (const other of party.birds)
    if (other !== bird && settles(other))
      sum += 3 * Math.max(0, room.apart - apart(other.goal, at));
  if (!firm(at) || (cursor && apart(cursor, at) < reach + 1)) sum += BAR;
  return sum;
}
/**
 * The best of some places behind the animal and to its left, or if there is none anywhere around it;
 * and what there is against it.
 */
function placeBy(party: Party, bird: Egret, now: Now): [Spot, number] {
  let [best, least]: [Spot, number] = [bird, Infinity];
  for (let i = 0; i < 7 || (i < 14 && least >= BAR); i++) {
    const way = roll(bird, i < 7 ? [0.45, 1.25] : [0, 2]) * Math.PI;
    const at = off(party, party.way + way, roll(bird, roomOf(party).off));
    const sum = against(party, bird, at, now);
    if (sum < least) [best, least] = [at, sum];
  }
  return [best, least];
}

function stand(bird: Egret, clock: number, pause: Range = WALK.pause) {
  bird.mode = 'ground';
  bird.walks = false;
  bird.goal = { x: bird.x, y: bird.y };
  bird.bearing = bird.way;
  bird.vx = bird.vy = 0;
  bird.until = clock + roll(bird, pause);
}
function hop(bird: Egret, clock: number, goal: Spot, up: boolean) {
  bird.mode = 'hop';
  bird.up = up;
  bird.from = { x: bird.x, y: bird.y };
  bird.goal = goal;
  bird.since = clock;
  bird.until = clock + HOP.s + apart(bird, goal) / HOP.speed;
}
function land(bird: Egret, goal: Spot) {
  bird.mode = 'land';
  bird.goal = goal;
}
function takeOff(bird: Egret, clock: number, mode: 'round' | 'leave', up: Range) {
  if (bird.mode === 'ground' || bird.mode === 'ride')
    [bird.vx, bird.vy] = [Math.cos(bird.exit) * 1.5, Math.sin(bird.exit) * 1.5];
  bird.mode = mode;
  bird.bolt = Infinity;
  bird.since = clock;
  bird.until = clock + roll(bird, up);
}
/** Whoever is on the ground takes off from what comes that close to one of them, there. */
function alarm(party: Party, clock: number, at: Spot, reach: number) {
  const sitting = party.birds.filter(({ mode }) => ['ground', 'hop', 'ride'].includes(mode));
  if (!sitting.some((bird) => apart(bird, at) < reach)) return;
  for (const bird of sitting) {
    const range = apart(bird, at) < reach ? SHY.soon : SHY.later;
    if (bird.bolt <= clock + range[1]) continue;
    bird.bolt = clock + roll(bird, range);
    bird.exit = bearing(at, bird) + (roll(bird) - 0.5) * 1.4;
  }
  party.turn = Math.max(party.turn, clock + between(RIDE.between, roll(sitting[0]!)));
}

/** It stalks a few steps, stands and pecks, and keeps clear of the animal's feet. */
function walk(party: Party, bird: Egret, now: Now) {
  const { clock, dt } = now;
  const place = beside(party, bird);
  const far = Math.hypot(...place);
  const { off: likes, leash: tied } = roomOf(party);
  const pause = far > 3 ? WALK.brief : WALK.pause;
  if (!bird.walks && clock >= bird.until) {
    // Whoever it comes towards waits for it.
    const leash = own(bird, 0, tied) * (place[0] > 0 ? 1.5 : 1);
    if (far > leash) {
      const [goal, sum] = placeBy(party, bird, now);
      if (sum < BAR) {
        if (far > 9) land(bird, goal);
        else hop(bird, clock, goal, false);
        return;
      }
    }
    // Well placed as it is, it still walks about at times.
    let [best, least]: [Spot, number] = [bird, against(party, bird, bird, now) + roll(bird, [-0.8, 1])]; // prettier-ignore
    // Some way or other, or straight after the animal.
    const after = bearing(bird, placeBy(party, bird, now)[0]);
    for (let i = 0; i < 6; i++) {
      const way = i % 2 ? roll(bird, [0, 2 * Math.PI]) : after + roll(bird, [-0.5, 0.5]);
      const goal = off(bird, way, roll(bird, WALK.stride));
      const sum = against(party, bird, goal, now);
      if (sum < least) [best, least] = [goal, sum];
    }
    if (best === bird) {
      // It only looks another way.
      bird.bearing = bird.way + (roll(bird) - 0.5) * Math.PI;
      bird.until = clock + roll(bird, pause);
    } else {
      bird.goal = best;
      bird.walks = true;
      bird.until = clock + WALK.tries;
    }
  }
  let most = 0;
  if (bird.walks) {
    const left = apart(bird, bird.goal);
    if (left < 0.08 || clock >= bird.until) stand(bird, clock, pause);
    else {
      bird.bearing = bearing(bird, bird.goal);
      const speed = far > likes[1] ? WALK.hurry : own(bird, 1, WALK.speed);
      // It turns where it stands before it goes, and slows down as it gets there.
      most = Math.min(speed, 2 * left + 0.1) * Math.max(0, Math.cos(bird.bearing - bird.way));
    }
  }
  bird.way += clamp(turnTo(bird.way, bird.bearing), WALK.turn * dt);
  const before = Math.hypot(bird.vx, bird.vy);
  const pace = before + clamp(most - before, WALK.ease * dt);
  [bird.vx, bird.vy] = [Math.cos(bird.way) * pace, Math.sin(bird.way) * pace];
  let { x, y } = off(bird, bird.way, pace * dt);
  const room = 0.9 - clear(party, place);
  if (room > 0) {
    // It steps aside, to its left if it is right under it.
    const aside = far > 0.05 ? bearing(party, bird) : party.way + Math.PI / 2;
    ({ x, y } = off({ x, y }, aside, WALK.hurry * Math.min(1, 5 * room) * dt));
    if (!bird.walks) bird.until = Math.min(bird.until, clock + 0.2);
  }
  [bird.x, bird.y] = [x, y];
}

/** Takes its flight closer to a way and a speed, `soon` 1/s. */
function steer(bird: Egret, way: number, speed: number, soon: number, dt: number) {
  const share = 1 - Math.exp(-soon * dt);
  bird.vx += (Math.cos(way) * speed - bird.vx) * share;
  bird.vy += (Math.sin(way) * speed - bird.vy) * share;
  bird.x += bird.vx * dt;
  bird.y += bird.vy * dt;
  if (Math.hypot(bird.vx, bird.vy) > 0.4)
    bird.way += clamp(turnTo(bird.way, Math.atan2(bird.vy, bird.vx)), 9 * dt);
}
/** Round the animal, all of a party the same way, wide of the cursor; and down once it is gone. */
function circle(party: Party, bird: Egret, now: Now) {
  const { clock, cursor, reach } = now;
  let way = bird.exit;
  if (clock - bird.since > FLY.burst) {
    const out = clamp((own(bird, 2, FLY.round) - apart(party, bird)) / 4, 1);
    const side = own(party.birds[0]!, 3, [-1, 1]) < 0 ? -1 : 1;
    way = bearing(party, bird) + (side * Math.PI) / 2 - side * out;
  }
  if (cursor) {
    const shy = 1 - apart(cursor, bird) / (reach + 2);
    if (shy > 0) way += turnTo(way, bearing(cursor, bird)) * Math.min(1, 2 * shy);
  }
  steer(bird, way, own(bird, 4, FLY.speed), FLY.turn, now.dt);
  if (clock < bird.until) return;
  const [goal, sum] = placeBy(party, bird, now);
  if (sum < BAR) land(bird, goal);
  else bird.until = clock + 0.8;
}
function comeDown(party: Party, bird: Egret, now: Now) {
  const { clock, cursor, reach } = now;
  const left = apart(bird, bird.goal);
  if (cursor && Math.min(apart(cursor, bird), apart(cursor, bird.goal)) < reach) {
    bird.exit = bearing(cursor, bird);
    takeOff(bird, clock, 'round', SHY.again);
    return;
  }
  if (left < 0.3) {
    stand(bird, clock);
    return;
  }
  // The animal has walked on since.
  if (left > 6 && apart(party, bird.goal) > roomOf(party).off[1] + 1)
    [bird.goal] = placeBy(party, bird, now);
  const speed = Math.min(own(bird, 4, FLY.speed), 0.7 + 1.7 * left);
  steer(bird, bearing(bird, bird.goal), speed, left > 12 ? FLY.turn : FLY.down, now.dt);
}
function flutter(party: Party, bird: Egret, { clock, dt }: Now) {
  const share = Math.min(1, (clock - bird.since) / (bird.until - bird.since));
  const { from, up } = bird;
  const goal = up ? saddle(party) : bird.goal;
  const at = share * share * (3 - 2 * share);
  const [x, y] = [from.x + (goal.x - from.x) * at, from.y + (goal.y - from.y) * at];
  [bird.vx, bird.vy] = [(x - bird.x) / dt, (y - bird.y) / dt];
  [bird.x, bird.y] = [x, y];
  bird.way += clamp(turnTo(bird.way, bearing(from, goal)), 9 * dt);
  if (share < 1) return;
  if (up) bird.mode = 'ride';
  else stand(bird, clock);
}
/** From outside the view, on the way it would have left. */
function comeBack(party: Party, bird: Egret, now: Now) {
  const [west, south, east, north] = now.view;
  const [cos, sin] = [Math.cos(bird.exit), Math.sin(bird.exit)];
  const far = Math.min(
    ((cos < 0 ? west : east) - party.x) / cos,
    ((sin < 0 ? south : north) - party.y) / sin,
  );
  Object.assign(bird, off(party, bird.exit, Math.max(20, far + OUTSIDE)));
  bird.way = bird.exit + Math.PI;
  const speed = own(bird, 4, FLY.speed);
  [bird.vx, bird.vy] = [Math.cos(bird.way) * speed, Math.sin(bird.way) * speed];
  land(bird, placeBy(party, bird, now)[0]);
}

function move(party: Party, bird: Egret, now: Now) {
  const { clock, dt, view } = now;
  if (clock >= bird.bolt) takeOff(bird, clock, party.stays ? 'round' : 'leave', SHY.up);
  switch (bird.mode) {
    case 'ground':
      return walk(party, bird, now);
    case 'hop':
      return flutter(party, bird, now);
    case 'ride':
      Object.assign(bird, saddle(party));
      bird.way = party.way;
      return;
    case 'round':
      return circle(party, bird, now);
    case 'land':
      return comeDown(party, bird, now);
    case 'leave':
      steer(bird, bird.exit, own(bird, 4, FLY.speed), FLY.turn, dt);
      if (outside(bird, view)) bird.mode = 'away';
      return;
    case 'away':
      if (party.stays && clock >= bird.until) comeBack(party, bird, now);
  }
}
const outside = ({ x, y }: Spot, [west, south, east, north]: Now['view']) =>
  x < west - OUTSIDE || x > east + OUTSIDE || y < south - OUTSIDE || y > north + OUTSIDE;

/** Whether one gets on its back now, or off it; nobody rides a machine. */
function mount(party: Party, now: Now) {
  const { clock } = now;
  const rider = party.birds.find(({ mode, up }) => mode === 'ride' || (mode === 'hop' && up));
  const rides = party.lead === 'carabao' && party.stays;
  if (rider ? rides && clock < party.turn : !rides || clock < party.turn) return;
  if (rider) {
    if (rider.mode === 'hop' || rider.bolt < Infinity) return;
    hop(rider, clock, placeBy(party, rider, now)[0], false);
    party.turn = clock + roll(rider, RIDE.between);
    return;
  }
  const next = party.birds
    .filter((bird) => bird.mode === 'ground' && bird.bolt === Infinity && apart(party, bird) < 6)
    .sort((a, b) => apart(party, a) - apart(party, b))[0];
  if (next) hop(next, clock, party, true);
  party.turn = clock + (next ? roll(next, RIDE.stay) : 2);
}
/** They all go, or come back, one after another. */
function keep(party: Party, clock: number, stays: boolean) {
  if (party.stays === stays) return;
  party.stays = stays;
  party.birds.forEach((bird, i) => {
    const [first, next] = stays ? COME : LEAVE;
    const at = clock + first + next * (i + roll(bird));
    if (bird.mode === 'away') bird.until = at;
    else if (!stays && bird.mode !== 'leave') {
      bird.bolt = Math.min(bird.bolt, at);
      bird.exit = own(party.birds[0]!, 5, [0, 2 * Math.PI]) + (roll(bird) - 0.5) * 0.7;
    } else if (stays) {
      bird.bolt = Infinity;
      // Whoever is on the way out turns round.
      if (bird.mode === 'leave') [bird.mode, bird.since, bird.until] = ['round', -Infinity, clock];
    }
  });
}

const NOBODY: Wild = {};

export class Egrets implements Troop {
  /** By the `drawSeed` or `inspectionId` of who leads the animal; one without egrets has none in its party. */
  private parties = new Map<number, Party>();
  private clock = -Infinity;
  private fair = true;
  /** The last frame was too dark or wet for any of them: now they have to come first. */
  private asleep = false;
  private poked: LngLat | undefined;

  update(scene: WildScene): Wild {
    const { clock, wide, rain, sunAltitude, agents } = scene;
    const { parties, poked } = this;
    const gone = clock - this.clock;
    this.clock = clock;
    this.poked = undefined;
    if (wide > FARTHEST || gone < 0 || gone > GAP) parties.clear();
    if (wide > FARTHEST) return NOBODY;
    const [sun, wet] = this.fair ? FAIR.stay : FAIR.come;
    this.fair = sunAltitude > sun && rain < wet;
    if (!this.fair && !parties.size) {
      this.asleep = true;
      return NOBODY;
    }
    const reach = Math.max(SHY.meters, SHY.characters * wide);
    const nowOf = (party: Party): Now => {
      const [west, south, east, north] = scene.bounds;
      const spot = (at: LngLat): Spot => {
        const [x, y] = party.to(at);
        return { x, y };
      };
      return {
        clock,
        dt: 0,
        reach,
        cursor: scene.cursor && spot(scene.cursor),
        view: [...party.to([west, south]), ...party.to([east, north])],
        firm: (at) => FIRM.has(classAt(scene, party.from([at.x, at.y])) ?? 0),
      };
    };
    agents.forEach((agent, index) => {
      const { vehicle, alone } = agent;
      if (!isLead(vehicle) || alone) return;
      const machine = ROOMS[vehicle];
      if (wide > (machine ?? ROOM).far) return;
      // One that pulls a plow through the paddies (fields/crews/till.ts) has only its seed.
      const { kind, inspectionId, drawSeed: id = inspectionId, ahead } = agent;
      if (kind !== (machine ? 'vehicle' : 'person') || id === undefined || !ahead || agent.parked) return; // prettier-ignore
      const party = parties.get(id) ?? this.meet(id, agent, vehicle, scene, nowOf);
      const [x, y] = party.to([agent.lng, agent.lat]);
      const [ax, ay] = party.to(ahead);
      Object.assign(party, { x, y, way: Math.atan2(ay - y, ax - x), lead: vehicle });
      party.seen = clock;
      party.index = index;
    });
    this.asleep = false;

    const changed = new Map<number, VisibleAgent>();
    const added: VisibleAgent[] = [];
    let [any, flies] = [false, false];
    const steps = gone > GAP || gone < 0 ? 0 : Math.ceil(gone / STEP);
    for (const [id, party] of parties) {
      const { birds, index } = party;
      party.index = undefined;
      const led = clock - party.seen <= PARTY.grace;
      let out = false;
      if (birds.length) {
        const now = nowOf(party);
        keep(party, clock, this.fair && led);
        if (now.cursor) alarm(party, clock, now.cursor, reach);
        if (poked) {
          const [x, y] = party.to(poked);
          alarm(party, clock, { x, y }, reach * SHY.click);
        }
        now.dt = gone / steps;
        for (let i = 1; i <= steps; i++) {
          now.clock = clock - gone + i * now.dt;
          mount(party, now);
          for (const bird of birds) move(party, bird, now);
        }
        for (const bird of birds) {
          if (bird.mode === 'away' || (!led && outside(bird, now.view))) continue;
          out = true;
          if (bird.mode === 'ride' && index !== undefined)
            changed.set(index, {
              ...agents[index]!,
              rider: { drawSeed: bird.drawSeed, back: PARTY.back },
            });
          else added.push(look(party, bird, clock));
          flies ||= bird.mode !== 'ground' && bird.mode !== 'ride';
        }
      }
      if (!led && !out) parties.delete(id);
      any ||= out;
    }
    if (!this.fair && !any) parties.clear();
    if (!any && !changed.size && !added.length) return NOBODY;
    return { changed, added, ...(flies && { fastest: FLY.speed[1] }) };
  }

  /** The party of an animal that was not there before: at it already, unless they have yet to come. */
  private meet(
    id: number,
    { lng, lat, ahead }: VisibleAgent,
    lead: Lead,
    { clock, crowd }: WildScene,
    nowOf: (party: Party) => Now,
  ): Party {
    const { to, from } = localMetricProjection([lng, lat]);
    const [ax, ay] = to(ahead!);
    const seed = Math.imul(id + 1, 0x9e3779b1) ^ 0x2c1b3c6d;
    const party: Party = {
      ...{ to, from, lead, birds: [], x: 0, y: 0, way: Math.atan2(ay, ax) },
      ...{ seen: clock, index: undefined, turn: clock, stays: this.fair },
    };
    this.parties.set(id, party);
    const { share = PARTY.share, size: of = PARTY.size } = roomOf(party);
    if (sample(seed, 0, 203) >= share * crowd) return party;
    let room = PARTY.most;
    for (const other of this.parties.values()) {
      if (!other.birds.length) continue;
      room -= other.birds.length;
      if (Math.hypot(...to(other.from([other.x, other.y]))) < PARTY.apart) return party;
    }
    const [few, many] = of;
    const size = Math.min(room, few + Math.floor((many - few + 1) * sample(seed, 0, 204)));
    const now = nowOf(party);
    const comes = this.asleep || !this.fair;
    for (let i = 0; i < size; i++) {
      const bird: Egret = {
        ...{
          x: 0,
          y: 0,
          goal: party,
          from: party,
          vx: 0,
          vy: 0,
          way: party.way,
          bearing: 0,
          exit: 0,
        },
        ...{ seed: Math.floor(sample(seed, i, 205) * 0x100000000), drawSeed: drawSeedOf(seed, i) },
        ...{ mode: 'away', walks: false, up: false, since: clock, until: clock, bolt: Infinity },
        rolls: 0,
      };
      if (comes) {
        bird.until = clock + COME[0] + COME[1] * (i + roll(bird));
        bird.exit = roll(bird, [0, 2 * Math.PI]);
      } else {
        Object.assign(bird, placeBy(party, bird, now)[0]);
        bird.way += (roll(bird) - 0.5) * 2;
        stand(bird, clock);
        bird.until = clock + roll(bird) * WALK.pause[1];
      }
      party.birds.push(bird);
    }
    const [first] = party.birds;
    if (!first) return party;
    const rides = !comes && lead === 'carabao' && roll(first) < RIDE.share;
    if (rides) first.mode = 'ride';
    party.turn = clock + roll(first) * (rides ? RIDE.stay : RIDE.between)[1];
    return party;
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.parties.clear();
    this.poked = undefined;
  }
}

/** The class on screen at a place, if it was in the last read. */
function classAt({ read }: WildScene, at: LngLat): number | undefined {
  if (!read) return undefined;
  const { texels, left, top, width, height } = read;
  const [col, row] = read.toCell(...at).map(Math.floor) as [number, number];
  const [x, y] = [col - left, row - top];
  return x < 0 || y < 0 || x >= width || y >= height ? undefined : texels[4 * (y * width + x)];
}

/** An egret as whoever is drawn. */
function look({ from, lead }: Party, bird: Egret, clock: number): VisibleAgent {
  const { mode, x, y, way, vx, vy, since, drawSeed } = bird;
  const [lng, lat] = from([x, y]);
  const flap = Math.floor(clock * BIRD_SPECIES.egret.flap + own(bird, 6, [0, 2])) & 1;
  const flies = mode !== 'ground' && mode !== 'ride';
  const flutters = flies && (mode === 'hop' || Math.hypot(vx, vy) < FLY.hard);
  const flees = mode === 'round' && clock - since < SHY.flees;
  return {
    kind: 'bird',
    lng,
    lat,
    ahead: from([x + Math.cos(way), y + Math.sin(way)]),
    flap: flies ? flap : 0,
    bird: {
      species: 'egret',
      pose: flies ? (flap ? BirdPose.raised : BirdPose.spread) : BirdPose.perched,
      ...(flees && { flees }),
      ...(flutters && { flutters }),
      ...(mode === 'ground' && { afoot: true }),
    },
    drawSeed,
    fieldLabel: LABELS[lead],
  };
}
