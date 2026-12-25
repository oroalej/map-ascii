/**
 * Birds that a bang sends up out of the trees (SPEC.md §4 "Noise"): the crowns near to it burst first and
 * the others one after the next, as it gets to them (life/noise.ts). A few dozen sparrows sweep off away
 * from it in a loose bunch, bend round over the roofs and drop back into their tree one by one. Nobody
 * sees them there before, so nothing is worked out until something bangs.
 */
import { localMetricProjection } from '@atlas/shared';
import { heardIn, loudAt, type Noise } from '../life/noise';
import { sample } from '../life/random';
import { TILT } from '../tilt';
import { between, easeOut } from '../touch/ink';
import { leaf } from '../touch/tree';
import type { LiveTouch } from '../touch/touches';
import { crownsIn, giantsOf, type Crown } from './crowns';
import { Onlookers } from './onlookers';
import { bearing, inside } from './plane';
import { markOf } from './swallows';
import type { Troop, Wild, WildCue, WildScene } from './scene';

export const STARTLED = {
  /**
   * From so many m to a character on a bird is no drawing but one character that points its way, from
   * the next on a dot, and past the last there is none.
   */
  drawn: 0.72,
  dots: 1.5,
  far: 2.4,
  /** The share of the trees with birds in them, by day and at night, when more of them sleep there. */
  trees: [0.3, 0.4],
  /** The sun is so low by then, degrees. */
  night: -4,
  /** How many are in one, and in the air in all. */
  birds: [6, 12],
  most: 96,
  /** They take so long to start after they hear it, s, and none follows the last bang for so long. */
  jumps: [0, 0.45],
  rests: 7,
  /** How far off they sweep, m, and how wide the bend is, and how long they are gone, s; less in rain. */
  sweeps: [16, 36],
  bends: [12, 26],
  gone: [5, 8.5],
  wet: 0.6,
  /** How far each keeps from the middle of the bunch, m, and how much later than the first it goes, s. */
  loose: 4.6,
  after: 0.55,
  /** Beats of the wings a second. */
  beats: [9, 13],
  /** So many leaves come off as they go. */
  leaves: 4,
  /** Who looks up: how near, m, and how many of them, 0-1. */
  notice: { reach: 26, chance: 0.75 },
  gap: 2,
  fastest: 14,
} as const;
/** Pale brown as the light comes through their wings; at night only gray. */
const INKS = { day: [0xffe2b4, 0xf2c48c], night: [0xc4d2de, 0x9fb0bf] } as const;
const LEAF = { petals: 0, petal: 0, turned: 0, turning: 0, fresh: 0, young: 0 } as const;
const TAG = 977;
const TAU = 2 * Math.PI;
const NOTHING: Wild = {};
const ORIGIN = { x: 0, y: 0 };

type Bird = {
  /** Where it sits in its tree, m east and south of the trunk, and its own place in the bunch. */
  seat: readonly [number, number];
  aside: readonly [number, number];
  after: number;
  gone: number;
  beats: number;
  dice: number;
};
type Flight = {
  id: number;
  crown: Crown;
  /** When they go up, and when the last is back, s. */
  from: number;
  until: number;
  /** Off with them and across that, m: half of how far the bend takes them each way. */
  away: readonly [number, number];
  side: readonly [number, number];
  birds: readonly Bird[];
  up: boolean;
};

/** Where a bird is `t` s after they all went up, m east and south of its tree. */
function placeOf({ away, side }: Flight, bird: Bird, t: number): readonly [number, number] {
  const share = Math.min(1, Math.max(0, (t - bird.after) / bird.gone));
  // They are off at full speed, and slow down as they come back in.
  const turn = TAU * easeOut(share, 1.35);
  const [out, round] = [Math.sin(turn), 1 - Math.cos(turn)];
  const loose = Math.sin(Math.PI * share) ** 0.6;
  const sways = 0.8 * loose * Math.sin(t * 2.3 + bird.dice);
  return [
    bird.seat[0] + away[0] * out + side[0] * round + loose * (bird.aside[0] + sways),
    bird.seat[1] + away[1] * out + side[1] * round + loose * (bird.aside[1] - sways),
  ];
}

export class Startled implements Troop {
  readonly today = true;
  private flights: Flight[] = [];
  private clock = -Infinity;
  private rested = -Infinity;
  private serial = 0;
  private readonly others = new Onlookers('flushed');

  update(scene: WildScene): Wild {
    const { clock, wide, bounds, noises } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > STARTLED.gap || wide > STARTLED.far) this.clear();
    if (noises?.length && wide <= STARTLED.far) for (const noise of noises) this.hear(noise, scene);
    const cues: WildCue[] = [];
    const touches: LiveTouch[] = [];
    if (this.flights.length) {
      this.flights = this.flights.filter(({ until }) => clock < until);
      for (const flight of this.flights) {
        if (clock < flight.from) continue;
        const { at, seed } = flight.crown;
        if (!flight.up) {
          flight.up = true;
          if (inside(bounds, at, 25))
            cues.push({ kind: 'flush', id: seed, lng: at[0], lat: at[1] });
          this.others.ask(scene, at, STARTLED.notice);
        }
        touches.push(this.drawn(flight, scene));
      }
    }
    const changed = this.others.show(scene);
    if (!touches.length) return changed ? { changed } : NOTHING;
    return {
      ...{ touches, fastest: STARTLED.fastest },
      ...(cues.length && { cues }),
      ...(changed && { changed }),
    };
  }

  clear() {
    this.flights = [];
    this.rested = -Infinity;
    this.others.clear();
  }

  private dice(tag: number): number {
    return sample(this.serial, tag, TAG);
  }

  /** Which trees in the view go up, and when. */
  private hear(noise: Noise, { bounds, trees, species, year, ...scene }: WildScene) {
    const { clock, sunAltitude, roosts, rain, crowd } = scene;
    if (!trees || !species || !year || clock < this.rested) return;
    const { to } = localMetricProjection([noise.lng, noise.lat]);
    const dark = sunAltitude < STARTLED.night;
    const share = STARTLED.trees[dark ? 1 : 0]!;
    const busy = new Set(this.flights.map(({ crown }) => crown.seed));
    // Those of the old giants are at home by then, and go up by themselves (roosting.ts).
    if (roosts && sunAltitude < 5) for (const { seed } of giantsOf(trees, species)) busy.add(seed);
    const found: { crown: Crown; meters: number; own: number }[] = [];
    crownsIn(trees, bounds, species, year, 12, (crown) => {
      // The same trees have birds in them for as long as it is day, or night.
      if (sample(crown.seed, dark ? 1 : 0, TAG) >= share || busy.has(crown.seed)) return false;
      const meters = Math.hypot(...to(crown.at));
      const own = sample(crown.seed, ++this.serial, TAG);
      if (own < 1.4 * loudAt(noise, meters)) found.push({ crown, meters, own });
      return false;
    });
    if (!found.length) return;
    this.rested = clock + STARTLED.rests;
    let room =
      STARTLED.most * crowd - this.flights.reduce((sum, { birds }) => sum + birds.length, 0);
    // Not the nearest ones: any of them, or it would never get to the far end of the view.
    for (const { crown, meters } of found.sort((a, b) => a.own - b.own)) {
      this.serial++;
      const count = Math.round(between(STARTLED.birds, this.dice(1)) * Math.min(1.3, 0.6 + crown.radius / 10)); // prettier-ignore
      if ((room -= count) < 0) return;
      const [x, y] = to(crown.at);
      const from = clock + heardIn(noise, meters) + between(STARTLED.jumps, this.dice(2));
      this.flights.push(this.flight(crown, count, from, bearing(ORIGIN, { x, y }), rain));
    }
  }

  /** `way`: from the noise to the tree, radians from the east to the north. */
  private flight(crown: Crown, count: number, from: number, way: number, rain: number): Flight {
    const heads = -way + 1.3 * (this.dice(3) - 0.5);
    const size = (rain > 0.2 ? STARTLED.wet : 1) * (0.8 + 0.4 * this.dice(4));
    const [far, wide] = [
      size * between(STARTLED.sweeps, this.dice(5)),
      (size / 2) * between(STARTLED.bends, this.dice(6)) * (this.dice(7) < 0.5 ? -1 : 1),
    ];
    const [cos, sin] = [Math.cos(heads), Math.sin(heads)];
    const lasts = size * between(STARTLED.gone, this.dice(8));
    const birds = Array.from({ length: count }, (_, i): Bird => {
      const dice = (tag: number) => sample(this.serial * 64 + i, tag, TAG + 1);
      const [turn, off] = [TAU * dice(1), 0.8 * crown.radius * Math.sqrt(dice(2))];
      const [round, loose] = [TAU * dice(3), STARTLED.loose * Math.sqrt(dice(4))];
      return {
        seat: [off * Math.cos(turn), off * Math.sin(turn)],
        aside: [loose * Math.cos(round), loose * Math.sin(round)],
        after: STARTLED.after * dice(5) ** 1.5,
        gone: lasts * (0.86 + 0.3 * dice(6)),
        beats: between(STARTLED.beats, dice(7)),
        dice: 100 * dice(8),
      };
    });
    return {
      ...{ id: 3e8 + this.serial, crown, from, birds, up: false },
      until: from + Math.max(3, ...birds.map(({ after, gone }) => after + gone)),
      away: [cos * far, sin * far],
      side: [-sin * wide, cos * wide],
    };
  }

  private drawn(flight: Flight, { clock, wide, sunAltitude, wind }: WildScene): LiveTouch {
    const { id, crown, birds, from } = flight;
    const t = clock - from;
    const small = wide > STARTLED.drawn;
    const inks = INKS[sunAltitude > STARTLED.night ? 'day' : 'night'];
    const around = { east: 0, south: 0, radius: crown.radius };
    const leaves = Array.from(
      { length: wide > STARTLED.dots || t > 4 ? 0 : STARTLED.leaves },
      (_, i) =>
        leaf(around, { wind: wind ?? null }, wide, (i + 0.5) / STARTLED.leaves, LEAF, (k) =>
          sample(id, 32 * i + k, TAG + 2),
        ),
    );
    return {
      ...{ id, at: crown.at, seconds: Infinity, age: t, layer: 'over', glides: 'apart' },
      high: TILT.relief * Math.min(crown.high, TILT.tallest),
      draw: (pen) => {
        for (const { draw } of leaves) draw(pen);
        for (const bird of birds) {
          if (t < bird.after || t > bird.after + bird.gone) continue;
          const [x, y] = placeOf(flight, bird, t);
          const [column, row] = [x / pen.wide, y / pen.tall];
          const [toX, toY] = placeOf(flight, bird, t + 0.06);
          const long = Math.hypot(toX - x, toY - y) || 1;
          const [east, south] = [(toX - x) / long, (toY - y) / long];
          const beat = Math.floor(t * bird.beats + bird.dice);
          if (!small) pen.bird(column, row, [east, south], beat);
          else {
            const glyph = wide > STARTLED.dots ? '.' : markOf(east, -south, beat % 3 === 0);
            pen.mark(glyph, column, row, inks[Math.floor(bird.dice) & 1]!);
          }
        }
      },
    };
  }
}
