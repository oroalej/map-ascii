/**
 * The water that wheels throw up off a wet street (SPEC.md §4), as drops on the ground. Each falls at
 * a rear wheel, stays there while the vehicle drives on, and thins out within a second or so. So
 * whoever is fast drags a long ragged tail that bends where they turned, and whoever is slow hardly
 * has one. A wheel that goes through a puddle (life/puddles.ts) throws a fan of it to either side.
 *
 * What lies there is kept from frame to frame, in arrays of a fixed size.
 */
import { localMetricProjection, type EmojiMood } from '@atlas/shared';
import { FITS } from '../characters';
import { showerOver, type TileShower } from '../life/cloudburst';
import { puddleAt } from '../life/puddles';
import { behindFront, poursAt } from '../life/rain-front';
import { sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { ramp } from '../life/sky';
import { VEHICLES, type CraftType } from '../life/vehicles';
import type { WildCue } from '../wildlife/scene';
import type { DrawingFrame } from './frame';
import { wades } from './wading';

export const TRAIL = {
  /** Drops on the ground, at most. The more there are, the fewer everybody adds. */
  most: 600,
  /**
   * How long a car's tail is, m, for each m/s it goes faster than the slowest that has one: as long as
   * was measured behind cars on open roads (13.5 m at 60 km/h), so somewhat more than in real town
   * traffic, where most of it is low drops.
   */
  length: 1.1,
  slowest: 2.5,
  /** How long a drop lies there at most, s, however slow or fast the vehicle. */
  life: [0.5, 1.4],
  /** How far apart those of one wheel fall, in characters, and at least in m. */
  apart: 0.42,
  least: 0.16,
  /** How far to the side they fly, m, and how much further for each m/s. */
  spread: [0.2, 0.1],
  /** How soon they are there: a share of the way in a second. */
  settle: 5,
  /** How far a wind of strength 1 takes one in a second, m, and the hardest that does. */
  drift: 0.4,
  gale: 1.6,
  /** How much there is to throw up where it no longer rains on a wet street, 0-1. */
  wet: 0.3,
  /** Nobody has a tail who is fewer characters long than this. */
  seen: 2,
  /** After so many seconds without a frame the street is clean. */
  gap: 0.6,
} as const;

/** What a wheel in a puddle throws to its sides: how far goes by the speed, and not by how deep it is. */
export const FAN = {
  /** How many drops to a side, and for how long, s. */
  drops: 10,
  life: [0.35, 0.6],
  /** How far a car's go, m, from how many m/s on, how much farther for each more, and at most. */
  reach: 0.6,
  from: 4.5,
  farther: 0.42,
  most: 3.4,
  /** How fast it goes that hits one as hard as it gets, m/s. */
  hardest: 11,
  /** How deep a puddle has to be (`puddleAt`), and how long a vehicle goes without another fan, s. */
  deep: 0.05,
  rest: 2.2,
} as const;

/** How a drop looks by how much water is left of it, 0-1: thick at the wheel, a speck at the end. */
const LOOKS = [
  [0.74, '*'],
  [0.52, '"'],
  [0.32, ':'],
  [0.16, "'"],
  [0, '.'],
] as const;
/** And its color, from the last of it to the first. */
const INKS = [0x6f8aa5, 0x86a2bc, 0x9db9d2, 0xb5cfe6, 0xcce3f6, 0xe2f3ff, 0xf4fbff];

/**
 * A tail by how wide the vehicle is, m, from the widest: where its wheels are, in half widths from its
 * middle, and how long, thick and wide it is beside a car's, and how far it splashes.
 */
const TAILS = [
  { from: 2.3, wheels: [-0.8, 0, 0.8], long: 1.5, thick: 1.25, wide: 1.5, fan: 1.2 },
  { from: 1.7, wheels: [-0.8, 0.8], long: 1, thick: 1, wide: 1, fan: 1 },
  { from: 0, wheels: [0], long: 0.6, thick: 1, wide: 0.6, fan: 0.5 },
] as const;
const tailOf = (vehicle: CraftType) => TAILS.find(({ from }) => VEHICLES[vehicle].width >= from)!;

/** How much water wheels find, 0-1: what lies there, and most of it while more comes down. */
export const waterOn = (wet: number, rain: number): number =>
  ramp(wet, 0.25, 0.75) * (TRAIL.wet + (1 - TRAIL.wet) * Math.min(1, rain) ** 2);
/** How long the tail of such a vehicle is at so many m/s, m, on a street with so much water. */
export const tailLength = (vehicle: CraftType, speed: number, water = 1): number =>
  Math.max(0, speed - TRAIL.slowest) * TRAIL.length * tailOf(vehicle).long * Math.sqrt(water);

/**
 * A vehicle has just hit a puddle: which one (`VisibleAgent.inspectionId`), where its wheel did, how
 * hard, 0-1, and how far the water flew from there, m.
 */
export type Splash = { id: number; lng: number; lat: number; hard: number; reach: number };
/** The latest, until somebody takes them: nobody has to. */
const NOTED = 16;
let splashes: Splash[] = [];
/** Those that nobody has been told of yet. */
export function takeSplashes(): readonly Splash[] {
  const all = splashes;
  if (all.length) splashes = [];
  return all;
}
/** How hard one has to be to be heard, who stands so near its water that they mind, m, and how often, ms. */
export const SOAK = { heard: 0.3, near: 1.2, apart: 5000 } as const;
let soaked = -Infinity;
/** Lets the latest be heard, and has someone beside them mind the water. */
export function tellSplashes(
  agents: readonly VisibleAgent[],
  now: number,
  tell: {
    cue: (cue: WildCue) => void;
    feel: (
      at: readonly [number, number],
      moods: readonly EmojiMood[],
      reach: number,
      cap: number,
    ) => void;
  },
) {
  for (const { id, lng, lat, hard, reach } of takeSplashes()) {
    if (hard < SOAK.heard) continue;
    tell.cue({ kind: 'puddle', id: id + Math.round(1e4 * hard), lng, lat });
    if (now > soaked && now < soaked + SOAK.apart) continue;
    const { to } = localMetricProjection([lng, lat]);
    const near = reach + SOAK.near;
    const wet = ({ kind, lng, lat }: VisibleAgent) =>
      kind === 'person' && Math.hypot(...to([lng, lat])) < near;
    if (!agents.some(wet)) continue;
    soaked = now;
    tell.feel([lng, lat], ['angry', 'rained'], near, 1);
  }
}

const none = (size: number) => new Float64Array(size).fill(-Infinity);
/** Where each drop fell, how far it flies from there, m, since when, for how long, and how thick it is. */
const drops = {
  at: new Float64Array(TRAIL.most * 2),
  way: new Float32Array(TRAIL.most * 2),
  born: none(TRAIL.most),
  life: new Float32Array(TRAIL.most),
  water: new Float32Array(TRAIL.most),
  fan: new Uint8Array(TRAIL.most),
};
/** Which one makes way for the next, how many lie there, and how many there have been. */
let next = 0,
  lying = 0,
  fallen = 0,
  /** When the last frame was. */
  last = -Infinity;

/** Who throws it up: where they were and when, their part of the next drop, and their last fan. */
const DRIVERS = 128;
const drivers = {
  id: none(DRIVERS),
  at: new Float64Array(DRIVERS * 2),
  seen: none(DRIVERS),
  due: new Float32Array(DRIVERS),
  fan: none(DRIVERS),
  /** Which of its sides are in a puddle, a bit each. */
  under: new Uint8Array(DRIVERS),
};

/** Dries the street at once. */
export function dry() {
  drops.born.fill(-Infinity);
  drivers.id.fill(-Infinity);
  drivers.seen.fill(-Infinity);
  splashes = [];
  next = lying = fallen = 0;
}

/** Whose place among the drivers this is: their own, or that of whoever has been gone for longest. */
function driverOf(id: number, time: number): number {
  let gone = 0;
  for (let i = 0; i < DRIVERS; i++) {
    if (drivers.id[i] === id) return i;
    if (drivers.seen[i]! < drivers.seen[gone]!) gone = i;
  }
  drivers.id[gone] = id;
  drivers.seen[gone] = -Infinity;
  // Not all who come into view together splash together.
  drivers.fan[gone] = time - FAN.rest * sample(id, 0, 53);
  drivers.under[gone] = 3;
  return gone;
}

/** The middle of the view, where that is on the canvas, px, and how many px a degree there is. */
export type Lie = { lng: number; lat: number; x: number; y: number; east: number; south: number };

/** The vehicle looked at: made once, as there are many a frame. */
const now = {
  /** Where it is, canvas px, how large, m, and how fast, m/s. */
  x: 0,
  y: 0,
  length: 0,
  width: 0,
  speed: 0,
  /** A meter ahead and a meter to its right, canvas px. */
  fx: 0,
  fy: 0,
  rx: 0,
  ry: 0,
  /** How wet the street is there, and how hard it rains, 0-1. */
  wet: 0,
  rain: 0,
};

/** One of the next drop's own dice, 0-1. */
const dice = (tag: number) => sample(fallen, tag, 31);
/**
 * Lets a drop fall `ahead` and `right` of the vehicle, m, had it been at `x`, `y`, which flies `on` and
 * `out` from there.
 */
function fall(
  { lng, lat, x: x0, y: y0, east, south }: Lie,
  [x, y]: readonly [number, number],
  [ahead, right]: readonly [number, number],
  [on, out]: readonly [number, number],
  metersPerPx: number,
  look: { born: number; life: number; water: number; fan?: boolean },
) {
  const { fx, fy, rx, ry } = now;
  drops.at[next * 2] = lng + (x + fx * ahead + rx * right - x0) / east;
  drops.at[next * 2 + 1] = lat + (y + fy * ahead + ry * right - y0) / south;
  drops.way[next * 2] = (fx * on + rx * out) * metersPerPx;
  drops.way[next * 2 + 1] = (fy * on + ry * out) * metersPerPx;
  drops.born[next] = look.born;
  drops.life[next] = look.life;
  drops.water[next] = look.water;
  drops.fan[next] = +!!look.fan;
  next = (next + 1) % TRAIL.most;
  fallen++;
}

/** What one vehicle has thrown up since the last frame. */
function drive(agent: VisibleAgent, frame: DrawingFrame, lie: Lie, wide: number) {
  const { speed, vehicle, kind, parked, ahead, side, lng, lat } = agent;
  const id = agent.inspectionId ?? agent.drawSeed;
  if (!speed || !vehicle || !ahead || !side || kind !== 'vehicle' || parked) return;
  const { length, width } = VEHICLES[vehicle];
  if (id === undefined || length < TRAIL.seen * wide) return;
  const { time, metersPerPx, view, weather, flooded } = frame;
  // Whoever wades leaves a wake instead (wading.ts).
  if (flooded && wades(flooded(lng, lat))) return;
  const x = lie.x + (lng - lie.lng) * lie.east,
    y = lie.y + (lat - lie.lat) * lie.south;
  const beyond = (length + 2 * FAN.most) / metersPerPx;
  if (x < -beyond || y < -beyond || x > view.width + beyond || y > view.height + beyond) return;

  const one = driverOf(id, time);
  const dt = time - drivers.seen[one]!;
  const [wasX, wasY] = [
    lie.x + (drivers.at[one * 2]! - lie.lng) * lie.east,
    lie.y + (drivers.at[one * 2 + 1]! - lie.lat) * lie.south,
  ];
  drivers.at[one * 2] = lng;
  drivers.at[one * 2 + 1] = lat;
  drivers.seen[one] = time;
  const come = Math.hypot(x - wasX, y - wasY) * metersPerPx;
  // Whoever has just come, or was put somewhere else, starts from there.
  if (!(dt < TRAIL.gap) || come > 2 + 2.5 * speed * dt) return;

  now.x = x;
  now.y = y;
  now.length = length;
  now.width = width;
  now.speed = speed;
  now.fx = (ahead[0] - lng) * lie.east;
  now.fy = (ahead[1] - lat) * lie.south;
  now.rx = (side[0] - lng) * lie.east;
  now.ry = (side[1] - lat) * lie.south;
  const { front } = weather;
  const behind = front && behindFront(front, [lng, lat]);
  now.rain = front ? poursAt(front, behind!) : weather.rain;
  now.wet = front && behind! <= 0 ? front.damp : (weather.wet ?? weather.rain);
  if (weather.bursts?.length) {
    const rounds = weather.bursts.map(({ at, radiusM, ...falls }): TileShower => ({
      ...falls,
      x: lie.x + (at[0] - lie.lng) * lie.east,
      y: lie.y + (at[1] - lie.lat) * lie.south,
      reach: radiusM / metersPerPx,
    }));
    now.rain = Math.max(now.rain, showerOver(rounds, now));
    now.wet = Math.max(now.wet, showerOver(rounds, now, 'wet'));
  }

  const { wheels, thick, wide: spreads, fan } = tailOf(vehicle);
  const water = waterOn(now.wet, now.rain);
  const long = tailLength(vehicle, speed, water);
  const room = Math.min(1, 2 * (1 - lying / TRAIL.most));
  // How many it drops on its way from there to here, which began with a part of one.
  const each =
    (wheels.length * thick * (0.3 + 0.7 * water) * room) /
    Math.max(TRAIL.least, TRAIL.apart * wide);
  const due = drivers.due[one]! + (long > 0.3 ? come * each : 0);
  const life = Math.min(TRAIL.life[1], Math.max(TRAIL.life[0], long / speed));
  const spread = (TRAIL.spread[0] + TRAIL.spread[1] * speed) * spreads;
  for (let k = 1; k <= due; k++) {
    // How far back that was, 0-1 of the way.
    const ago = (due - k) / (come * each);
    const wheel = wheels[fallen % wheels.length]!;
    // Most of it goes to the wheel's own side, some across the middle, where two tails meet.
    const way = wheel ? Math.sign(wheel) * (1.3 * dice(1) - 0.35) : 2 * dice(1) - 1;
    fall(
      lie,
      [x + (wasX - x) * ago, y + (wasY - y) * ago],
      [0.2 - length / 2 - 0.6 * dice(2), (wheel * width) / 2 + 0.3 * (dice(3) - 0.5)],
      [0.5 * dice(4) - 0.2, way * spread],
      metersPerPx,
      {
        born: time - ago * dt,
        life: life * (0.4 + 0.6 * Math.sqrt(dice(5))),
        water: 0.55 + 0.45 * dice(6),
      },
    );
  }
  drivers.due[one] = due % 1;
  splash(id, one, frame, lie, wide, fan);
}

/** Whether its front wheels have just gone into a puddle, and the fans that throws up. */
function splash(
  id: number,
  one: number,
  { metersPerPx, grid, view, lighting, time }: DrawingFrame,
  lie: Lie,
  wide: number,
  /** How far it splashes beside a car. */
  fan: number,
) {
  const { x, y, fx, fy, rx, ry, length, width, speed, wet } = now;
  const { u_meterOrigin: from, u_meterStep: step } = lighting;
  const axle = 0.32 * length;
  const before = drivers.under[one]!;
  let under = 0;
  for (const side of [0, 1]) {
    const out = (side - 0.5) * 0.85 * width;
    // The very water that is drawn there (shaders/drawings/streets.ts), as if away from the kerb,
    // where there is more: so none is missing where a fan comes up.
    const depth =
      puddleAt(
        [
          from[0] + ((x + fx * axle + rx * out + grid.shiftX) / view.cellDev.w) * step[0],
          from[1] + ((y + fy * axle + ry * out + grid.shiftY) / view.cellDev.h) * step[1],
        ],
        1,
        wet,
      ) - (wide > FITS.kerbs ? 0.05 : 0);
    if (depth > (before & (1 << side) ? 0 : FAN.deep)) under |= 1 << side;
  }
  drivers.under[one] = under;
  if (!(under & ~before) || time - drivers.fan[one]! < FAN.rest) return;
  drivers.fan[one] = time;
  const far = FAN.reach + FAN.farther * Math.max(0, speed - FAN.from);
  const reach = fan * Math.min(FAN.most, far);
  const many = Math.max(3, Math.round(FAN.drops * Math.min(1, 0.8 / wide)));
  for (const side of [0, 1]) {
    const sign = side * 2 - 1;
    // A wheel throws some to its other side too.
    const out = sign * reach * (under & (1 << side) ? 1 : 0.6);
    for (let i = 0; i < many; i++)
      fall(
        lie,
        [x, y],
        [axle, (sign * width) / 2],
        [reach * 0.9 * ((i + 0.5) / many - 0.65), out * (0.25 + 0.75 * dice(1))],
        metersPerPx,
        {
          born: time,
          life: FAN.life[0] + (FAN.life[1] - FAN.life[0]) * dice(2),
          water: 0.75 + 0.25 * dice(3),
          fan: true,
        },
      );
  }
  if (splashes.length >= NOTED) return;
  const right = (under & 2 ? width : -width) / 2;
  splashes.push({
    id,
    lng: lie.lng + (x + fx * axle + rx * right - lie.x) / lie.east,
    lat: lie.lat + (y + fy * axle + ry * right - lie.y) / lie.south,
    hard: Math.min(1, fan * ramp(speed, 2, FAN.hardest)),
    reach,
  });
}

/** How much water each character of this frame has, which way a fan's bow is there, and which have any. */
let level = new Float32Array(0),
  bows = new Int8Array(0);
const touched = new Int32Array(TRAIL.most);

/**
 * Lets the wheels throw up what they have since the last frame, and lays out what lies there now:
 * `lay` puts one character at a place on the canvas, px. The street stays clean where nothing moves
 * by itself.
 */
export function layTrails(
  frame: DrawingFrame,
  lie: Lie,
  lay: (glyph: string, x: number, y: number, paint: number) => void,
) {
  const { time, box, offset, slots, metersPerPx, weather, agents } = frame;
  if (time < last || time - last > TRAIL.gap) dry();
  // The same moment once more adds nothing.
  if (time !== last) for (const agent of agents) drive(agent, frame, lie, box[0] * metersPerPx);
  last = time;

  const { dir, strength } = weather.wind ?? { dir: [0, 0], strength: 0 };
  const blows = Math.min(TRAIL.gale, strength) * TRAIL.drift;
  if (level.length < slots[0] * slots[1]) {
    level = new Float32Array(slots[0] * slots[1]);
    bows = new Int8Array(level.length);
  }
  let count = 0;
  lying = 0;
  for (let i = 0; i < TRAIL.most; i++) {
    const age = time - drops.born[i]!;
    const done = age / drops.life[i]!;
    if (!(done < 1)) continue;
    lying++;
    const fan = drops.fan[i];
    const flown = fan ? 1 - (1 - done) ** 2 : 1 - Math.exp(-TRAIL.settle * age);
    const [across, down] = [drops.way[i * 2]! * flown, drops.way[i * 2 + 1]! * flown];
    const x = lie.x + (drops.at[i * 2]! - lie.lng) * lie.east,
      y = lie.y + (drops.at[i * 2 + 1]! - lie.lat) * lie.south;
    const col = Math.floor(
        (x + (across + dir[0] * blows * age) / metersPerPx + offset[0]!) / box[0],
      ),
      row = Math.floor((y + (down + dir[1] * blows * age) / metersPerPx + offset[1]!) / box[1]);
    if (col < 0 || row < 0 || col >= slots[0] || row >= slots[1]) continue;
    // Where several lie the thickest shows: a place gets brighter only as one more falls on it.
    const place = row * slots[0] + col;
    const water = drops.water[i]! * (1 - done);
    if (water <= level[place]!) continue;
    if (!level[place]) touched[count++] = place;
    level[place] = water;
    // The crest of a fan is a bow, open to where it comes from, once it has left the wheel.
    const bow = fan && done > 0.2 && water > 0.25 && Math.abs(across) > 0.6 * Math.abs(down);
    bows[place] = bow ? Math.sign(across) : 0;
  }
  for (let i = 0; i < count; i++) {
    const place = touched[i]!;
    const [water, bow] = [level[place]!, bows[place]!];
    level[place] = 0;
    lay(
      bow ? (bow < 0 ? '(' : ')') : LOOKS.find(([from]) => water >= from)![1],
      ((place % slots[0]) + 0.5) * box[0] - offset[0]!,
      (Math.floor(place / slots[0]) + 0.5) * box[1] - offset[1]!,
      INKS[Math.min(INKS.length - 1, Math.floor(water * INKS.length))]!,
    );
  }
}
