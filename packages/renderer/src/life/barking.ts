/**
 * Dogs at night (SPEC.md §4 "Noise"): one of them starts, the next yard answers, and so it goes from
 * block to block until it dies away. A siren that comes by sets off howling along its way. Dogs that
 * nobody sees bark behind the houses, so the street's own few are not all there are. Everybody who does
 * is told to the page (`recent`), which hears them near or far, in view or not.
 */
import { tileToLngLat } from '../raster/tile-space';
import { between, sample } from './random';
import type { Mover, TileLife } from './simulate';

export const BARKING = {
  /** The sun is so low, degrees, and it rains no harder than this, 0-1. */
  dark: -6,
  rain: 0.45,
  /** Until the first one starts, and from the end of one round to the next, s. */
  first: [9, 20],
  rests: [38, 95],
  /** How far from the middle of the view one starts, m. */
  from: 45,
  /** It goes on in so many directions, from yard to yard so far apart, m, each so long after the last, s. */
  ways: [1, 3],
  yards: [26, 48],
  answers: [0.55, 1.35],
  /** After so many yards it has died away; one with no dog and no house near it may be passed over. */
  most: [5, 10],
  gaps: 1,
  /** How far around such a place a dog is that takes it up, or else a house with one behind it, m. */
  near: 30,
  house: 34,
  /** So long do they bark, s. */
  lasts: 2.5,
} as const;
export const HOWLING = {
  /** How near a siren has to come, m, and how soon after that they join in, s. */
  hears: 70,
  after: [0.2, 1.6],
  /** How long they sit there and howl, s, and until the same one does again. */
  lasts: [2.4, 4.2],
  again: 50,
  /** Somebody behind the houses along its way does every so often, s, so far off to the side, m. */
  behind: [1.8, 3.6],
  aside: [14, 42],
  /** No two of them begin closer together than this, s. */
  apart: 0.45,
  /** How often it is looked who may hear one, s. */
  look: 0.25,
} as const;
/** For so long a voice is told, s: the page may skip a step. */
const TOLD = 2;
/** A round may be started by a bang or a click, but not again within so many s. */
const ROUSED = 12;
const TAG = 733;
const TAU = 2 * Math.PI;

/** `id` counts them up; `who` is the same for all that one dog says. `unseen`: it is behind a house. */
export type DogVoice = {
  id: number;
  who: number;
  does: 'bark' | 'howl';
  lng: number;
  lat: number;
  unseen?: true;
};

type At = { lng: number; lat: number };
type Dog = { life: TileLife; dog: Mover };
/** What it needs of the simulation (`life/world/noise.ts`). */
export type BarkingWorld = {
  /** The free dog nearest to a place, no farther than so many m, but none of `not`. */
  dogNear(at: At, reach: number, not: ReadonlySet<Mover>): Dog | undefined;
  /** A corner of the house nearest to it. */
  houseNear(at: At, reach: number): At | undefined;
  /** So many m east and north of a place. */
  off(at: At, east: number, north: number): At;
  /** The vehicles that go somewhere with their sirens on. */
  sirens(): { mover: Mover; at: At; hx: number; hy: number }[];
  /** All who may hear one there. */
  dogsWithin(at: At, reach: number): Dog[];
  bark(dog: Dog, seconds: number): void;
  howl(dog: Dog, seconds: number): void;
};

type Runner = { at: At; way: number; due: number; left: number; gaps: number };

export class Barking {
  private serial = 0;
  private count = 0;
  private last: { voice: DogVoice; at: number }[] = [];
  /** How it goes on in each direction, and who has barked in this round. */
  private runners: Runner[] = [];
  private readonly said = new Set<Mover>();
  private next: number | undefined;
  private dark = false;
  private roused = -Infinity;
  private looked = -Infinity;
  private began = -Infinity;
  private readonly howled = new WeakMap<Mover, number>();
  private readonly behind = new WeakMap<Mover, number>();
  private waiting: { dog: Dog; due: number }[] = [];

  private dice(): number {
    return sample(this.serial++, 0, TAG);
  }
  private within(range: readonly [number, number]): number {
    return between(() => this.dice(), range);
  }

  /** `middle`: of the view, if there is one. */
  step(
    world: BarkingWorld,
    clock: number,
    { middle, dark, rain }: { middle?: At | undefined; dark: boolean; rain: number },
  ) {
    if (this.last.length) this.last = this.last.filter(({ at }) => clock - at < TOLD);
    const wet = rain > BARKING.rain;
    this.dark = dark;
    if (!dark || wet) this.next = undefined;
    else if (!this.runners.length && middle) {
      this.next ??= clock + this.within(BARKING.first);
      if (clock >= this.next) {
        const turn = TAU * this.dice(),
          far = BARKING.from * Math.sqrt(this.dice());
        this.start(world.off(middle, Math.cos(turn) * far, Math.sin(turn) * far), clock);
      }
    }
    if (this.runners.length) this.goOn(world, clock);
    // From high up nobody is there to be heard.
    if (middle) this.howls(world, clock);
  }

  /**
   * Something woke the dogs there: a bang, or the visitor. By day nobody goes on with it. In the rain
   * they do, though no dog there begins by itself.
   */
  rouse(at: At, clock: number, after: number) {
    if (!this.dark || this.runners.length || clock - this.roused < ROUSED) return;
    this.roused = clock;
    this.start(at, clock + after);
  }

  /** Those that have just barked or howled, if any have. */
  get recent(): DogVoice[] | undefined {
    return this.last.length ? this.last.map(({ voice }) => voice) : undefined;
  }

  private start(at: At, clock: number) {
    const ways = Math.floor(this.within(BARKING.ways));
    const first = TAU * this.dice();
    this.said.clear();
    this.runners = Array.from({ length: ways }, (_, i) => ({
      at,
      way: first + ((i + 0.3 * this.dice()) * TAU) / ways,
      // One dog begins alone; the others take it from there.
      due: clock + (i ? this.within(BARKING.answers) : 0),
      left: Math.round(this.within(BARKING.most)),
      gaps: BARKING.gaps,
    }));
  }

  private goOn(world: BarkingWorld, clock: number) {
    for (const runner of this.runners) {
      if (clock < runner.due) continue;
      if (this.takesUp(world, runner.at, clock)) runner.gaps = BARKING.gaps;
      else if (runner.gaps-- <= 0) runner.left = 0;
      if (--runner.left <= 0) continue;
      // Fewer and fewer answer, and later.
      const slower = 1 + 0.5 / runner.left;
      runner.due = clock + slower * this.within(BARKING.answers);
      runner.way += 1.1 * (this.dice() - 0.5);
      const far = this.within(BARKING.yards);
      runner.at = world.off(runner.at, Math.cos(runner.way) * far, Math.sin(runner.way) * far);
    }
    this.runners = this.runners.filter(({ left }) => left > 0);
    if (!this.runners.length) this.next = clock + this.within(BARKING.rests);
  }

  /** Whether somebody there barks. */
  private takesUp(world: BarkingWorld, at: At, clock: number): boolean {
    const found = world.dogNear(at, BARKING.near, this.said);
    if (found) {
      this.said.add(found.dog);
      world.bark(found, BARKING.lasts);
      this.tell('bark', found, clock);
      return true;
    }
    const house = world.houseNear(at, BARKING.house);
    if (house) this.tell('bark', house, clock);
    return !!house;
  }

  private howls(world: BarkingWorld, clock: number) {
    if (clock - this.looked >= HOWLING.look || clock < this.looked) {
      this.looked = clock;
      for (const siren of world.sirens()) {
        for (const one of world.dogsWithin(siren.at, HOWLING.hears)) {
          if (clock - (this.howled.get(one.dog) ?? -Infinity) < HOWLING.again) continue;
          this.howled.set(one.dog, clock);
          this.waiting.push({ dog: one, due: clock + this.within(HOWLING.after) });
        }
        const due = this.behind.get(siren.mover) ?? clock + this.within(HOWLING.after);
        this.behind.set(siren.mover, due);
        if (clock < due) continue;
        this.behind.set(siren.mover, clock + this.within(HOWLING.behind));
        const aside = this.within(HOWLING.aside) * (this.dice() < 0.5 ? -1 : 1);
        // To one side of its way: its heading is in tile units, whose y goes south.
        const yard = world.off(siren.at, -siren.hy * aside, -siren.hx * aside);
        const house = world.houseNear(yard, BARKING.house);
        if (house && clock - this.began >= HOWLING.apart) this.tell('howl', house, clock);
      }
    }
    if (!this.waiting.length || clock - this.began < HOWLING.apart) return;
    const i = this.waiting.findIndex(({ due }) => clock >= due);
    if (i < 0) return;
    const [{ dog }] = this.waiting.splice(i, 1) as [{ dog: Dog; due: number }];
    if (!dog.life.movers.includes(dog.dog)) return;
    world.howl(dog, this.within(HOWLING.lasts));
    this.tell('howl', dog, clock);
  }

  private tell(does: DogVoice['does'], by: Dog | At, clock: number) {
    if (does === 'howl') this.began = clock;
    const id = ++this.count;
    let voice: DogVoice;
    if ('dog' in by) {
      const [lng, lat] = tileToLngLat(by.life.tile, by.dog);
      voice = { id, who: 7 * by.dog.paint + Math.floor(1000 * by.dog.rank), does, lng, lat };
    } else {
      // The same yard always has the same dog.
      const who = Math.floor(1e6 * sample(Math.round(by.lng * 1e5), Math.round(by.lat * 1e5), TAG));
      voice = { id, who, does, ...by, unseen: true };
    }
    this.last.push({ voice, at: clock });
  }

  clear() {
    this.last = [];
    this.runners = [];
    this.waiting = [];
    this.next = undefined;
    this.dark = false;
  }
}
