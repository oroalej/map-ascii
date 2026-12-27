/**
 * The visitor's little rain cloud (SPEC.md §4 "Holds"). It grows where the ground is held, follows
 * the pointer from then on, and rains on whatever is under it until a click sends it off. The ground
 * it has rained on stays wet behind it, and dries.
 */
import { characterMeters } from './ink';
import { ramp } from '../characters';
import { MOST_BURSTS, type Cloudburst } from '../life/cloudburst';
import { clamp } from '../math';
import type { WindNow } from '../life/wind';
import { CLEARS, type CloudLook, drawCloud, drawDrops } from './cloud-art';
import type { LiveTouch } from './touches';

type Place = readonly [number, number];

/** Seconds, except where it says so. */
const LITTLE_CLOUD = {
  /** How far round the pointer it rains: so many characters, within so many meters. */
  characters: 11,
  meters: [6, 28],
  /** From the first drops to the full rain, and how long that takes to stop. */
  starts: [0.35, 0.9],
  stops: 0.6,
  /** How soon it has made up for most of the way to the pointer. */
  follows: 0.16,
  /** How long it takes to go out of sight and back, as for a flight. */
  hides: 0.35,
  /** How fast a wind of strength 1 carries it once it is sent off, radii a second. */
  drift: 0.7,
  /** How long the ground under it takes to soak, and to dry; and to dry where a longer way was rained on. */
  soaks: 2.5,
  dries: 45,
  hurries: 1.5,
  /** The ground gets wet in rounds, each begun so far from the one before, radii. */
  apart: 0.55,
  /** One that is so much larger or smaller than the cloud's own is another, as a share. */
  unlike: 0.25,
  brushed: 0.06,
  /** Whoever is still or again under it minds it anew after so long. */
  again: 20,
  /** The longest step it takes at once: a map nobody watched carries on where it was. */
  step: 0.25,
} as const;

type Cloud = {
  id: number;
  at: Place;
  radiusM: number;
  age: number;
  gone: number | undefined;
  there: number;
  goes: [number, number];
  /** By what those it rains on know it, and for how long they have. */
  rains: number;
  known: number;
};
type Wet = { id: number; at: Place; radiusM: number; wet: number };

/** What it goes by in a frame. */
export type CloudScene = {
  /** The ground under the pointer. */
  aim: Place | undefined;
  zoom: number;
  /** Whether it may show here: close enough, and on no flight. */
  shows: boolean;
  wind: WindNow;
};

const METERS = 111_320;
/** From one place to another, m east and south. */
function between(from: Place, to: Place): [number, number] {
  const across = METERS * Math.cos((from[1] * Math.PI) / 180);
  return [(to[0] - from[0]) * across, (from[1] - to[1]) * METERS];
}
function moved(from: Place, [east, south]: readonly [number, number]): Place {
  const across = METERS * Math.cos((from[1] * Math.PI) / 180);
  return [from[0] + east / across, from[1] - south / METERS];
}
const apart = (from: Place, to: Place) => Math.hypot(...between(from, to));

function radiusAt([lng, lat]: Place, zoom: number) {
  const [least, most] = LITTLE_CLOUD.meters;
  return clamp(LITTLE_CLOUD.characters * characterMeters({ at: [lng, lat] }, { zoom })[0], least, most); // prettier-ignore
}

const rainOf = ({ age, gone = 0, there }: Cloud) =>
  there * ramp(age, LITTLE_CLOUD.starts) * (1 - ramp(gone, [0, LITTLE_CLOUD.stops]));

const NONE: readonly Cloudburst[] = [];

/** The cloud that is out, those just sent off, and the ground that is wet from them. */
export class LittleClouds {
  private serial = 0;
  private clouds: Cloud[] = [];
  private ground: Wet[] = [];
  private stepped: number | undefined;
  private time = 0;
  private wind: WindNow | undefined;

  private get out(): Cloud | undefined {
    return this.clouds.find(({ gone }) => gone === undefined);
  }
  /** Whether one is out, wherever the map shows it or not. */
  get isOut() {
    return !!this.out;
  }
  /** Whether it is there to be seen, and so to be clicked away. */
  get shown() {
    return (this.out?.there ?? 0) > 0;
  }
  /** Whether one is on its way: then the map is drawn as often as it can be. */
  get moving() {
    return this.clouds.some(({ goes }) => Math.hypot(...goes) > 0.05);
  }

  /** One over a place, unless one is out. */
  start(at: Place, zoom: number) {
    if (this.out) return;
    const id = ++this.serial;
    this.clouds.push({ id, at, radiusM: radiusAt(at, zoom), age: 0, gone: undefined, there: 1, goes: [0, 0], rains: ++this.serial, known: 0 }); // prettier-ignore
  }

  /** Sends off the one that is out. Where it was, or undefined where none is to be seen. */
  dismiss(): Place | undefined {
    const { out } = this;
    if (!out || !this.shown) return;
    out.gone = 0;
    return out.at;
  }

  step(now: number, { aim, zoom, shows, wind }: CloudScene) {
    const passed = Math.max(0, now - (this.stepped ?? now)) / 1000;
    const dt = Math.min(passed, LITTLE_CLOUD.step);
    this.stepped = now;
    if (!this.clouds.length && !this.ground.length) return;
    this.time += dt;
    this.wind = wind;
    this.clouds = this.clouds.filter(({ gone = 0 }) => gone < CLEARS);
    const soaked = new Set<Wet>();
    for (const cloud of this.clouds) {
      cloud.age += dt;
      cloud.known += dt;
      if (cloud.gone !== undefined) cloud.gone += dt;
      const fade = dt / LITTLE_CLOUD.hides;
      const target = shows ? aim : undefined;
      // Out of sight it is wherever it will show again.
      const jumps = cloud.gone === undefined && !cloud.there && target;
      if (jumps) cloud.at = jumps;
      cloud.there = clamp(cloud.there + (shows ? fade : -fade), 0, 1);
      const share = 1 - Math.exp(-dt / LITTLE_CLOUD.follows);
      if (cloud.gone === undefined) cloud.radiusM += (radiusAt(cloud.at, zoom) - cloud.radiusM) * share; // prettier-ignore
      const blown = LITTLE_CLOUD.drift * wind.strength * cloud.radiusM * dt;
      const goes: [number, number] =
        cloud.gone !== undefined
          ? [wind.dir[0] * blown, wind.dir[1] * blown]
          : target && !jumps
            ? (between(cloud.at, target).map((far) => far * share) as [number, number])
            : [0, 0];
      cloud.at = moved(cloud.at, goes);
      if (dt)
        cloud.goes = cloud.goes.map(
          (was, i) => was + (goes[i]! / cloud.radiusM / dt - was) * Math.min(1, 2 * share),
        ) as [number, number];
      const wet = this.soak(cloud, dt);
      if (wet) soaked.add(wet);
    }
    this.dry(passed, soaked);
  }

  /** The round of ground it rains on, wetter by as much. */
  private soak(cloud: Cloud, dt: number): Wet | undefined {
    const rain = rainOf(cloud);
    if (rain <= 0) return;
    const { radiusM } = cloud;
    const near = LITTLE_CLOUD.apart * radiusM;
    let [round, closest]: [Wet | undefined, number] = [undefined, near];
    for (const one of this.ground) {
      // After a zoom it rains on more ground than that, or on less.
      if (Math.abs(one.radiusM / radiusM - 1) > LITTLE_CLOUD.unlike) continue;
      const far = apart(one.at, cloud.at);
      if (far < closest) [round, closest] = [one, far];
    }
    if (!round || cloud.known > LITTLE_CLOUD.again) [cloud.rains, cloud.known] = [++this.serial, 0];
    if (!round) {
      // One it has only brushed goes along with it: there is nothing to see of that yet.
      round = this.ground.find(({ wet }) => wet < LITTLE_CLOUD.brushed);
      if (round) Object.assign(round, { at: cloud.at, radiusM });
      else this.ground.push((round = { id: ++this.serial, at: cloud.at, radiusM, wet: 0 }));
    }
    round.wet = Math.min(1, round.wet + (rain * dt) / LITTLE_CLOUD.soaks);
    return round;
  }

  /** The drawings know only so many rounds: of a long way the first ones dry sooner. */
  private dry(passed: number, soaked: ReadonlySet<Wet>) {
    const room = MOST_BURSTS - this.clouds.length;
    const over = this.ground.length - (room - 1);
    this.ground = this.ground.filter((round, i) => {
      if (soaked.has(round)) return true;
      round.wet -= passed / (i < over ? LITTLE_CLOUD.hurries : LITTLE_CLOUD.dries);
      return round.wet > 0;
    });
  }

  drawn(): LiveTouch[] {
    const { wind, time } = this;
    return this.clouds.flatMap((cloud) => {
      const { id, at, age } = cloud;
      if (!cloud.there) return [];
      const look: CloudLook = { ...cloud, rain: rainOf(cloud) };
      const touch = { age, at, seconds: Infinity, layer: 'over' } as const;
      return [
        { ...touch, id: 2 * id, draw: (pen) => wind && drawDrops(pen, look, at, time, wind) },
        {
          ...touch,
          id: 2 * id + 1,
          glides: true,
          fore: true,
          above: true,
          draw: (pen) => drawCloud(pen, look),
        },
      ] satisfies LiveTouch[];
    });
  }

  /** What falls from them, and the ground that is wet. */
  bursts(): readonly Cloudburst[] {
    if (!this.clouds.length && !this.ground.length) return NONE;
    const falls = this.clouds.map((cloud) => {
      const { rains: id, at, radiusM } = cloud;
      return { id, at, radiusM, rain: rainOf(cloud), wet: 0 };
    });
    const raining = falls.filter(({ rain }) => rain > 0).slice(-MOST_BURSTS);
    const wet = this.ground.map((round) => ({ ...round, rain: 0 }));
    return [...raining, ...wet.slice(Math.max(0, wet.length + raining.length - MOST_BURSTS))];
  }

  clear() {
    this.clouds = [];
    this.ground = [];
    this.stepped = undefined;
  }
}
