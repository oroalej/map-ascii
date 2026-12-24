/**
 * Fireflies that come to the visitor (SPEC.md §4 "Fireflies"): once the mouse has rested in the dark near
 * a tree of theirs, a few drift over and circle it. They follow where it goes slowly, and a fast move
 * scatters them home.
 */
import { localMetricProjection } from '@atlas/shared';
import { characterWidth } from '../characters';
import { metersPerCssPx } from '../grid';
import { sample } from '../life/exhaust';
import type { FireflyTree } from './fireflies';
import { between } from './ink';
import type { LiveTouch, Pen } from './touches';

type LngLat = readonly [number, number];
type Meters = readonly [east: number, south: number];

export const GUESTS = {
  /** How long the mouse has to rest, s, within so many CSS px, and how near to a tree of theirs, m. */
  rest: 2,
  still: 8,
  near: 40,
  /** So many come. */
  count: [5, 6],
  /** Faster than this over the last `average` s is a fast move, CSS px a second. */
  quick: 350,
  average: 0.12,
  /** How fast they come and flee, m/s, and how quickly they are where they want to be, a second. */
  comes: 9,
  flees: 15,
  eager: 2.5,
  /** How long they dart away from it before they make for home, s, and how much of that they are dark. */
  darts: 0.7,
  dark: 0.3,
  /** Their circles, in characters, how fast they go round, rad/s, and how often they flash, a second. */
  round: [3.5, 6.5],
  turns: [0.9, 1.5],
  rate: [0.5, 0.75],
  lit: 0.8,
} as const;

/** One of them, m from its tree. */
type Guest = {
  x: number;
  y: number;
  readonly home: Meters;
  readonly dice: (tag: number) => number;
};
type Party = {
  readonly tree: FireflyTree;
  readonly to: (at: LngLat) => Meters;
  readonly from: (at: Meters) => LngLat;
  guests: Guest[];
  /** What scattered them: when, s, and where the mouse was. */
  fright?: { at: number; from: Meters };
  /** The middle of them. */
  middle: Meters;
  touch: LiveTouch;
};

export class Guests {
  private party: Party | undefined;
  /** Where the mouse was last, where it came to rest and when, s; and how fast it goes, CSS px a second. */
  private mouse: LngLat | undefined;
  private rested: LngLat | undefined;
  private since = 0;
  private speed = 0;
  private last = 0;

  /** `flash`: draws one of them, so many m from the touch's place, so far into a flash, 0-1. */
  constructor(private readonly flash: (pen: Pen, at: Meters, t: number) => void) {}

  /** Those out at `now`, s, if any. The mouse is over `mouse` on the ground, if it is there and dark. */
  drawn(
    now: number,
    trees: readonly FireflyTree[],
    mouse: LngLat | undefined,
    zoom: number,
  ): LiveTouch | undefined {
    const dt = Math.min(0.25, Math.max(0, now - this.last));
    this.last = now;
    this.follow(now, dt, mouse, zoom);
    this.party ??= this.invite(now, trees);
    const { party } = this;
    if (!party) return;
    // With their tree gone, or the light on, they have no reason to stay.
    if (!party.fright && (!mouse || this.speed > GUESTS.quick || !trees.includes(party.tree)))
      party.fright = { at: now, from: party.to(this.mouse ?? party.tree.at) };
    this.fly(party, now, dt, mouse && party.to(mouse), zoom);
    const { guests } = party;
    if (!guests.length) {
      this.party = undefined;
      return;
    }
    // Drawn from their own middle: a pen's size is rounded, and all the way from their tree that would
    // add up.
    const mean = (of: (one: Guest) => number) =>
      guests.reduce((sum, one) => sum + of(one), 0) / guests.length;
    party.middle = [mean(({ x }) => x), mean(({ y }) => y)];
    party.touch.age = now;
    party.touch.at = party.from(party.middle);
    return party.touch;
  }
  clear() {
    this.party = this.rested = undefined;
  }

  private follow(now: number, dt: number, mouse: LngLat | undefined, zoom: number) {
    if (!mouse) {
      this.rested = undefined;
      this.speed = 0;
      return;
    }
    const { to } = localMetricProjection(mouse);
    const px = metersPerCssPx({ lng: mouse[0], lat: mouse[1], zoom });
    const from = (at: LngLat | undefined) => (at ? Math.hypot(...to(at)) / px : Infinity);
    if (dt && this.rested)
      this.speed += (from(this.mouse) / dt - this.speed) * (1 - Math.exp(-dt / GUESTS.average));
    if (from(this.rested) > GUESTS.still) {
      this.rested = mouse;
      this.since = now;
    }
    this.mouse = mouse;
  }

  /** The nearest tree sends some over. */
  private invite(now: number, trees: readonly FireflyTree[]): Party | undefined {
    if (!this.rested || now - this.since < GUESTS.rest) return;
    const { to } = localMetricProjection(this.rested);
    const [tree, far] = trees.reduce<readonly [FireflyTree | undefined, number]>(
      (best, one) => {
        const off = Math.hypot(...to(one.at));
        return off < best[1] ? [one, off] : best;
      },
      [undefined, GUESTS.near],
    );
    if (!tree || far >= GUESTS.near) return;
    const { at, seed, radius } = tree;
    const project = localMetricProjection(at);
    const [least, most] = GUESTS.count;
    const count = least + Math.floor(sample(seed, 0, 61) * (most - least + 1));
    const guests = Array.from({ length: count }, (_, i): Guest => {
      const dice = (tag: number) => sample(seed, i, 62 + tag);
      const turn = 2 * Math.PI * dice(0);
      const home = [Math.cos(turn) * radius, Math.sin(turn) * radius] as const;
      return { x: home[0], y: home[1], home, dice };
    });
    const party: Party = {
      tree,
      to: (place) => {
        const [east, north] = project.to(place);
        return [east, -north];
      },
      from: ([east, south]) => project.from([east, -south]),
      guests,
      middle: [0, 0],
      touch: {
        id: -1e6,
        age: now,
        seconds: Infinity,
        layer: 'over',
        at,
        draw: (pen) => this.draw(party, pen),
      },
    };
    return party;
  }

  private fly(party: Party, now: number, dt: number, mouse: Meters | undefined, zoom: number) {
    const { fright, tree } = party;
    const wide = metersPerCssPx({ lng: tree.at[0], lat: tree.at[1], zoom }) * characterWidth(zoom);
    party.guests = party.guests.filter((one, i) => {
      const { dice, home } = one;
      let goal = home;
      if (fright && now - fright.at < GUESTS.darts) {
        const [dx, dy] = [one.x - fright.from[0], one.y - fright.from[1]];
        const off = GUESTS.flees / (Math.hypot(dx, dy) || 1);
        goal = [one.x + dx * off, one.y + dy * off];
      } else if (!fright && mouse) {
        const turn =
          2 * Math.PI * dice(1) + now * between(GUESTS.turns, dice(2)) * (i & 1 ? 1 : -1);
        const round =
          between(GUESTS.round, dice(3)) * wide * (1 + 0.2 * Math.sin(now + 7 * dice(4)));
        goal = [mouse[0] + Math.cos(turn) * round, mouse[1] + Math.sin(turn) * round];
      }
      const [dx, dy] = [goal[0] - one.x, goal[1] - one.y];
      const off = Math.hypot(dx, dy);
      if (fright && goal === home && off < 1.5) return false;
      const most = (fright ? GUESTS.flees : GUESTS.comes) * dt;
      const share = Math.min(1 - Math.exp(-dt * GUESTS.eager), most / (off || 1));
      one.x += dx * share;
      one.y += dy * share;
      return true;
    });
  }
  /** Each flashes in its own time, and all are dark for a moment when they take fright. */
  private draw({ guests, fright, middle }: Party, pen: Pen) {
    if (fright && pen.age - fright.at < GUESTS.dark) return;
    for (const { x, y, dice } of guests) {
      const beat = (pen.age * between(GUESTS.rate, dice(5)) + dice(6)) % 1;
      this.flash(pen, [x - middle[0], y - middle[1]], beat / GUESTS.lit);
    }
  }
}
