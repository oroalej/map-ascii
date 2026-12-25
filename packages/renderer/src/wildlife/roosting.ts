/**
 * The birds that come home to an old giant at dusk (SPEC.md §4 "Old trees"): bands of them fly in from
 * all sides over the roofs, wheel round its crown in one loose ring, drop into it one after the other
 * and go on squabbling over the best twigs until it is dark. In the morning they leave the same way.
 * Hundreds pass in an evening, a few dozen at a time. A click on the tree or a bang near it sends some of them up again.
 */
import { heardIn, loudAt } from '../life/noise';
import { sample } from '../life/random';
import { ramp } from '../life/sky';
import { TILT } from '../tilt';
import { between, faded } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { giantsOf, type Crown } from './crowns';
import { Onlookers } from './onlookers';
import { apart, inside, placed } from './plane';
import type { LngLat, Swarm, Troop, Wild, WildCue, WildScene } from './scene';
import { markOf } from './swallows';

export const ROOSTING = {
  /** From so many m to a character on a bird is a dot, and past the other there is none. */
  dots: 1.05,
  far: 1.7,
  /** The sun's height, degrees, from which on the first come, all of them do, few do and none does. */
  dusk: [7, 3.5, -3.5, -6.5],
  /** And in the morning, on its way up: when they begin to leave, and when the last has. */
  dawn: [-6, -3, 1.5, 4],
  /** They squabble in their tree until it is so dark, and from so early on. */
  settles: [-5, -9],
  /** How many are in the air about one tree, and in all; and how many show in a crown at a time. */
  one: 64,
  most: 110,
  perched: 22,
  /** How far those hop about their own place there, m, and how much of the time until the next hop it takes. */
  hops: { far: 3.2, takes: 0.35 },
  /** They come in bands of so many, one every so many s. */
  band: [4, 13],
  every: [1.1, 3.4],
  /** How far from the tree they come into sight, m past its crown; and how fast they fly, m/s. */
  from: [70, 115],
  speed: [8.5, 11.5],
  /** The ring they wheel in: how far past the rim, m, and how many times they go round. */
  ring: [2, 11],
  rounds: [0.5, 2.1],
  /** The ring is no circle: how far it bulges on two sides, m, how fast those go round, radians a
   * second, and by how much all of it opens and closes. */
  bulges: { far: 2.6, turns: 0.45, opens: 0.09 },
  /** How often a second one beats its wings, and for which share of the time it only glides, 0-1. */
  beats: [5.2, 8.4],
  glides: 0.28,
  /** Where a character covers less than this, m, its wings are characters of their own. */
  wings: 0.32,
  /** How soon one that turns in is down, s, and how fast it is by then. */
  lands: 2.6,
  slow: 0.35,
  /** How many a click on the tree sends up, and how long nobody else can, s. */
  startled: 34,
  rests: 6,
  /** So loud a bang does the same, 0-1 (life/noise.ts). */
  bang: 0.3,
  /** They stay out of the rain, 0-1. */
  rain: 0.45,
  /** How often they are heard, s, and how near somebody looks up, m, how many of them, and how often. */
  chatter: [1.3, 2.6],
  notice: { reach: 45, chance: 0.7 },
  asks: 7,
  gap: 2,
  /** For how long they have been at it when somebody comes to look, s. */
  before: 28,
  strides: 0.28,
  step: 0.1,
  fastest: 13,
} as const;
/** Glossy starlings: nearly black, so what shows is the pale green sheen of the last light on them. */
const BODY = { dusk: 0xc8eede, glint: 0xffe2b0, night: 0xa3c6d4, perched: 0xb0d4c4 } as const;
const TAG = 661;
const TAU = 2 * Math.PI;
const NOON = 12 * 60;

/** How many of all come home, or leave, with the sun so high: 0-1. */
export function flocking(sunAltitude: number, minutes: number): { comes: number; goes: number } {
  const over = ([a, b, c, d]: readonly [number, number, number, number]) =>
    ramp(sunAltitude, a, b) * (1 - ramp(sunAltitude, c, d));
  return minutes >= NOON
    ? { comes: over(ROOSTING.dusk), goes: 0 }
    : { comes: 0, goes: over(ROOSTING.dawn) };
}

type Phase = 'comes' | 'wheels' | 'drops' | 'leaves';
type Bird = {
  /** m east and south of its tree, and the way it flies, one long. */
  x: number;
  y: number;
  east: number;
  south: number;
  phase: Phase;
  since: number;
  speed: number;
  /** How far out it wheels, m, for how long it does, s, and how far from the trunk it sits down. */
  ring: number;
  stays: number;
  seat: number;
  dice: number;
};
type Roost = {
  crown: Crown;
  /** Which way round they all wheel. */
  way: 1 | -1;
  birds: Bird[];
  /** When the next band comes, or leaves. */
  next: number;
  /** Until when it is not startled again, and when it is next heard. */
  calm: number;
  /** When a bang that is on its way gets to it (life/noise.ts). */
  bang: number;
  heard: number;
};
const NOTHING: Wild = {};

export class Roosting implements Troop {
  readonly today = true;
  /** What is in the air over the trees, for sound. */
  swarms: readonly Swarm[] = [];
  private readonly roosts = new Map<number, Roost>();
  private clock = -Infinity;
  private serial = 0;
  private asked = -Infinity;
  private poked: LngLat | undefined;
  private readonly others = new Onlookers('flocking');

  update(scene: WildScene): Wild {
    const { clock, trees, species, bounds, wide, sunAltitude, minutes, rain, crowd } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    const { poked } = this;
    this.poked = undefined;
    if (gone < 0 || gone > ROOSTING.gap) this.clear();
    const { comes, goes } = flocking(sunAltitude, minutes);
    const awake = 1 - ramp(sunAltitude, ...ROOSTING.settles);
    const here = minutes >= NOON ? sunAltitude < ROOSTING.dusk[1] : sunAltitude < ROOSTING.dawn[2];
    if (!scene.roosts || !trees || !species || wide > ROOSTING.far || !(comes || goes || here)) {
      if (this.roosts.size) this.clear();
      return NOTHING;
    }
    // Those that stand in the view, and those near enough to it that their birds fly there.
    const near = giantsOf(trees, species).filter((crown) => inside(bounds, crown.at, 45));
    for (const [seed, { crown }] of this.roosts)
      if (!near.some((one) => one.seed === seed) && !inside(bounds, crown.at, 150))
        this.roosts.delete(seed);
    const most = ROOSTING.most * crowd;
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const swarms: Swarm[] = [];
    let flying = false;
    const share = Math.min(ROOSTING.one, most / Math.max(1, near.length));
    for (const crown of near) {
      const { seed, at } = crown;
      let one = this.roosts.get(seed);
      const fresh = !one;
      if (!one) {
        const way = seed & 1 ? 1 : -1;
        one = {
          crown,
          way,
          birds: [],
          next: -Infinity,
          calm: -Infinity,
          bang: Infinity,
          heard: clock,
        };
        this.roosts.set(seed, one);
      }
      for (const noise of scene.noises ?? []) {
        const meters = apart(metersOf(crown.at, [noise.lng, noise.lat]), HERE);
        if (loudAt(noise, meters) > ROOSTING.bang) one.bang = clock + heardIn(noise, meters);
      }
      const wet = rain > ROOSTING.rain;
      const flies = wet ? 0 : Math.max(comes, goes);
      // It has been going on for a while when somebody comes to look.
      if (fresh && flies)
        for (let t = -ROOSTING.before; t < 0; t += ROOSTING.strides)
          this.fly(one, clock + t, ROOSTING.strides, flies, share, !!goes);
      const hit = !!poked && apart(metersOf(crown.at, poked), HERE) < crown.radius;
      const banged = clock >= one.bang;
      if (banged) one.bang = Infinity;
      if (here && !wet && clock > one.calm && (hit || banged)) {
        one.calm = clock + ROOSTING.rests;
        for (let i = 0; i < ROOSTING.startled * crowd; i++) this.up(one, clock, false);
        cues.push({
          kind: 'startle',
          id: seed,
          lng: at[0],
          lat: at[1],
          ...(hit && { asked: true }),
        });
      }
      for (let dt = Math.min(gone, 0.5); dt > 0; dt -= ROOSTING.step)
        this.fly(one, clock, Math.min(dt, ROOSTING.step), flies, share, !!goes);
      const { birds } = one;
      const perched = here && !wet ? awake : 0;
      if (!birds.length && !perched) continue;
      touches.push(this.flock(one, scene, perched));
      flying ||= birds.length > 0;
      if (birds.length > 5)
        swarms.push({ lng: at[0], lat: at[1], birds: birds.length, turns: 0.25, roosts: true });
      if (inside(bounds, at, 20) && clock >= one.heard && (perched > 0.05 || birds.length > 8)) {
        one.heard = clock + between(ROOSTING.chatter, this.dice(1)) / Math.max(0.3, perched);
        cues.push({ kind: 'roost', id: seed, lng: at[0], lat: at[1] });
      }
      if (birds.length > 12 && clock - this.asked > ROOSTING.asks) {
        this.asked = clock;
        this.others.ask(scene, at, ROOSTING.notice);
      }
    }
    this.swarms = swarms;
    const changed = this.others.show(scene);
    if (!touches.length) return changed ? { changed } : NOTHING;
    return {
      ...{ touches, seen: ['roost'] },
      // Those that only hop about in their tree need no faster frames.
      ...(flying && { fastest: ROOSTING.fastest }),
      ...(cues.length && { cues }),
      ...(changed && { changed }),
    };
  }

  /** The visitor clicked there. */
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.roosts.clear();
    this.poked = undefined;
    this.swarms = [];
    this.asked = -Infinity;
    this.others.clear();
  }

  private dice(tag: number): number {
    return sample(++this.serial, 0, TAG + tag);
  }

  /** A band comes over the roofs from one side. */
  private band(one: Roost, clock: number) {
    const from = TAU * this.dice(2),
      far = one.crown.radius + between(ROOSTING.from, this.dice(3));
    const count = Math.round(between(ROOSTING.band, this.dice(4) ** 1.4));
    for (let i = 0; i < count; i++) {
      const away = far + 9 * this.dice(5),
        turn = from + (7 * (this.dice(6) - 0.5)) / far;
      const bird = this.bird(one, clock);
      Object.assign(bird, { x: Math.cos(turn) * away, y: Math.sin(turn) * away });
      [bird.east, bird.south] = [-Math.cos(turn), -Math.sin(turn)];
      one.birds.push(bird);
    }
  }
  /** One starts from the crown: for good, or once round it and back. */
  private up(one: Roost, clock: number, away: boolean) {
    const [turn, off] = [TAU * this.dice(7), one.crown.radius * (0.3 + 0.6 * this.dice(8))];
    const bird = this.bird(one, clock);
    Object.assign(bird, {
      ...{ x: Math.cos(turn) * off, y: Math.sin(turn) * off },
      ...{ east: Math.cos(turn), south: Math.sin(turn), phase: away ? 'leaves' : 'wheels' },
    });
    one.birds.push(bird);
  }
  private bird({ crown }: Roost, since: number): Bird {
    const ring = crown.radius + between(ROOSTING.ring, this.dice(9) ** 1.5);
    const speed = between(ROOSTING.speed, this.dice(10));
    return {
      ...{ x: 0, y: 0, east: 1, south: 0, phase: 'comes', since, speed, ring },
      stays: (between(ROOSTING.rounds, this.dice(11)) * TAU * ring) / speed,
      seat: crown.radius * (0.25 + 0.6 * this.dice(12)),
      dice: Math.floor(this.dice(13) * 1e6),
    };
  }

  /** So many s of all their flight. */
  private fly(one: Roost, clock: number, dt: number, flies: number, share: number, goes: boolean) {
    if (flies > 0 && clock >= one.next && one.birds.length < share * (0.35 + 0.65 * flies)) {
      one.next = clock + between(ROOSTING.every, this.dice(14)) / flies;
      if (goes) {
        const count = Math.round(between(ROOSTING.band, this.dice(15)));
        for (let i = 0; i < count; i++) this.up(one, clock, true);
      } else this.band(one, clock);
    }
    const { radius } = one.crown;
    const { bulges } = ROOSTING;
    const opens = 1 + bulges.opens * Math.sin(0.62 * clock);
    const gone = one.way * bulges.turns * clock;
    const [cos, sin] = [Math.cos(gone), Math.sin(gone)];
    /** How far the ring bulges on that side, m. */
    const bulgeAt = (x: number, y: number) =>
      bulges.far * ((x * x - y * y) * cos + 2 * x * y * sin);
    let left = 0;
    for (const bird of one.birds) {
      const { x, y, since, phase, ring } = bird;
      const far = Math.sqrt(x * x + y * y) || 0.01;
      const [out, down] = [x / far, y / far];
      const t = clock - since;
      if (phase === 'comes' && far < ring + 1.5) [bird.phase, bird.since] = ['wheels', clock];
      if (phase === 'wheels' && t > bird.stays) [bird.phase, bird.since] = ['drops', clock];
      if (phase === 'drops' && (far < bird.seat || t > 2 * ROOSTING.lands)) continue;
      if (phase === 'leaves' && far > radius + ROOSTING.from[1]) continue;
      // The way it wants to go: straight in and then along the ring, which draws it back if it is off it.
      const along =
        phase === 'comes'
          ? Math.min(1, (1.6 * ring) / far) ** 2
          : phase === 'wheels'
            ? 1
            : phase === 'drops'
              ? 0.55
              : 0.15;
      const wanders = 2.2 * Math.sin(clock * 1.3 + bird.dice);
      const pull =
        phase === 'wheels'
          ? Math.max(-1.2, Math.min(1.2, (ring * opens + bulgeAt(out, down) + wanders - far) / 5))
          : phase === 'leaves'
            ? 1
            : -Math.sqrt(Math.max(0.05, 1 - along * along));
      let east = one.way * along * -down + pull * out,
        south = one.way * along * out + pull * down;
      const long = Math.sqrt(east * east + south * south) || 1;
      // A bird turns no faster than it can.
      const soon = Math.min(1, (phase === 'drops' ? 6 : 3.4) * dt);
      east = bird.east + (east / long - bird.east) * soon;
      south = bird.south + (south / long - bird.south) * soon;
      const size = Math.sqrt(east * east + south * south) || 1;
      bird.east = east / size;
      bird.south = south / size;
      const pace =
        bird.speed *
        (phase === 'drops'
          ? 1 - (1 - ROOSTING.slow) * Math.min(1, t / ROOSTING.lands)
          : phase === 'leaves'
            ? 0.5 + 0.5 * Math.min(1, t)
            : 1);
      bird.x += bird.east * pace * dt;
      bird.y += bird.south * pace * dt;
      one.birds[left++] = bird;
    }
    one.birds.length = left;
  }

  /** All of a tree's: those on the wing, and those that hop about in its crown. */
  private flock({ crown, birds }: Roost, scene: WildScene, perched: number): LiveTouch {
    const { clock, wide, sunAltitude, crowd } = scene;
    const dots = wide > ROOSTING.dots;
    const color = sunAltitude > -2 ? BODY.dusk : BODY.night;
    const sits = Math.round(ROOSTING.perched * crowd * perched * Math.min(1, 0.35 / wide + 0.4));
    return {
      ...{
        id: crown.seed,
        at: crown.at,
        seconds: Infinity,
        age: 0,
        layer: 'over',
        glides: 'apart',
      },
      // Over the crown's top, where the map is tilted.
      high: TILT.relief * Math.min(crown.high, TILT.tallest),
      draw: (pen) => {
        for (let i = 0; i < sits; i++) {
          // Each sits a second or three, hops on to a twig nearby, and now and then is half hidden there.
          const own = sample(crown.seed & 0xffff, i, TAG + 31);
          const turn = clock / (1.1 + 2.2 * own) + own * 9;
          const hop = Math.floor(turn);
          const dice = (tag: number, from = hop) =>
            sample(crown.seed & 0xffff, from * 64 + i, TAG + tag);
          const [round, off] = [TAU * dice(33, 0), crown.radius * 0.82 * Math.sqrt(dice(34, 0))];
          const gone = Math.min(1, (turn - hop) / ROOSTING.hops.takes);
          const place = (tag: number, middle: number) =>
            middle + ROOSTING.hops.far * (between([dice(tag, hop - 1), dice(tag)], gone) - 0.5);
          pen.mark(
            gone < 1 ? "'" : dots ? '.' : dice(35) < 0.5 ? 'v' : 'y',
            place(36, Math.cos(round) * off) / pen.wide,
            place(37, Math.sin(round) * off) / pen.tall,
            faded(BODY.perched, gone === 1 && dice(32) < 0.3 ? 1 : 0),
          );
        }
        for (const { x, y, east, south, phase, dice } of birds) {
          // A wing that catches the last light in the west.
          const glints = sunAltitude > -1 && east < -0.8 && dice % 3 === 0;
          // Each beats its wings in its own time, and between two bouts of that glides for a moment.
          const own = (dice % 97) / 97;
          const glides = (clock * (0.5 + 0.4 * own) + own * 7) % 1 < ROOSTING.glides;
          const beats =
            !glides && (Math.floor(clock * between(ROOSTING.beats, own) + own * 9) & 1) > 0;
          const low = phase === 'drops' && Math.sqrt(x * x + y * y) < crown.radius * 0.8;
          const ink = glints ? BODY.glint : color;
          const [column, row] = [x / pen.wide, y / pen.tall];
          const wing = markOf(east, -south, true);
          if (dots || low) pen.mark(low ? "'" : dice % 5 ? '.' : ':', column, row, ink);
          else if (pen.wide > ROOSTING.wings)
            pen.mark(beats ? markOf(east, -south, false) : wing, column, row, ink); // prettier-ignore
          else {
            if (!beats)
              for (const side of [-1, 1]) pen.mark(wing, column - side * south, row + side * east, faded(ink, 1)); // prettier-ignore
            pen.mark(markOf(east, -south, false), column, row, ink);
          }
        }
      },
    };
  }
}

const HERE = { x: 0, y: 0 };
/** One place as seen from another, m. */
function metersOf([lng, lat]: LngLat, to: LngLat) {
  const [east] = placed([lng, lat], [1, 1]);
  const [, north] = placed([lng, lat], [1, -1]);
  return { x: (to[0] - lng) / (east - lng), y: (to[1] - lat) / (north - lat) };
}
