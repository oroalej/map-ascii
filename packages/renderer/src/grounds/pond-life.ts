/**
 * Who is at the ponds that were dug (SPEC.md §4 "Ponds"): egrets on their banks by day, and one small
 * boat on the largest, which lies empty at the bank by night and in heavy rain. The egrets that go about
 * in a large field (grounds/open/) come and go in the same way.
 */
import type { Ground, Spot } from '../fields/land';
import { hailReach } from '../fields/scene';
import { BIRD_SPECIES, BirdPose } from '../life/birds';
import { drawSeedOf, sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { crewOf } from '../wildlife/fisher-look';
import { inside } from '../wildlife/plane';
import type { LngLat, Troop, Wild, WildScene } from '../wildlife/scene';
import { bankOf, egretAt, EGRETS, loopOf, roundAt, type Bank, type Loop } from './pond-ways';
import { off, unit } from './ways';

export const POND_LIFE = {
  /** Up to how much ground a character covers, m, one sees the boat, and the birds. */
  boat: 3,
  birds: 2.2,
  /** Somebody is out on the water between these minutes past midnight, unless it rains harder than this. */
  hours: [6 * 60, 17 * 60 + 15],
  rain: 0.5,
  /** How fast it goes home, m/s, and turns, radians a s. */
  home: 0.9,
  turns: 0.5,
  /** The birds come and go within so long, s, over so far, m; and that is how low the sun is then. */
  leaves: 34,
  off: 260,
  dusk: -1,
  /** Whoever was clicked shows it for so long, s. */
  minds: 2.8,
} as const;
const Dice = { leaves: 781, home: 782 } as const;
const NOTHING: Wild = {};

type Bird = { bank: Bank; seed: number; ahead: number; away: number };
type Afloat = { loop: Loop; crew: ReturnType<typeof crewOf>; home: number; heads: Spot };

export class PondLife implements Troop {
  readonly today = true;
  private birds: Bird[] | undefined;
  private boat: Afloat | undefined;
  private time = -Infinity;
  private poked: LngLat | undefined;
  private minded = -Infinity;
  /** How fast the fastest of them goes in this frame, m/s. */
  private fastest = 0;

  constructor(
    private readonly rings: readonly (readonly LngLat[])[],
    private readonly ground: Ground,
    /** How many egrets go about in each, if they are fields and no ponds: then there is no boat. */
    private readonly fields?: readonly number[],
  ) {}

  update(scene: WildScene): Wild {
    const { wide, time, bounds } = scene;
    const poked = this.poked && this.ground.meters(this.poked);
    this.poked = undefined;
    if (wide > POND_LIFE.boat || !this.rings.length) return NOTHING;
    if (!this.birds) this.settle();
    // Whoever comes back after a while finds them where they are by then.
    const gone = time - this.time;
    const since = gone >= 0 && gone < 2 ? gone : undefined;
    this.time = time;
    const added: VisibleAgent[] = [];
    this.fastest = 0;
    if (this.boat) this.row(this.boat, scene, since, poked, added);
    if (wide <= POND_LIFE.birds)
      for (const bird of this.birds!) {
        const shown = this.fly(bird, scene, since, poked);
        if (!shown || !inside(bounds, [shown.lng, shown.lat], 4)) continue;
        added.push(shown);
        if (!shown.bird?.afoot) this.fastest = Math.max(this.fastest, EGRETS.flies);
      }
    return added.length ? { added, fastest: this.fastest } : NOTHING;
  }

  private settle() {
    const banks = this.rings.map((ring) => bankOf(ring.map((at) => this.ground.meters(at))));
    if (this.fields) {
      // All over a field, each on a round of its own through it.
      this.birds = this.fields.flatMap((most, i) =>
        Array.from({ length: most }, (_, nth) => {
          const seed = drawSeedOf(9201 + i, nth);
          return { bank: within(banks[i]!, 0.3 + 0.55 * sample(seed, 2, Dice.home)), seed, ahead: 0, away: 1 }; // prettier-ignore
        }),
      );
      return;
    }
    this.birds = banks.flatMap((bank, i) =>
      Array.from({ length: Math.min(EGRETS.most, Math.round(bank.area / EGRETS.each)) }, (_, nth) => ({ bank, seed: drawSeedOf(9001 + i, nth), ahead: 0, away: 1 })),
    ); // prettier-ignore
    const most = banks.reduce((a, b) => (b.area > a.area ? b : a));
    this.boat = { loop: loopOf(most), crew: crewOf(9973), home: 0, heads: [1, 0] };
  }

  private row(boat: Afloat, scene: WildScene, since: number | undefined, poked: Spot | undefined, added: VisibleAgent[]) {
    const { minutes, rain, time, clock, wide, bounds } = scene;
    const { ground } = this;
    const { loop, crew } = boat;
    const [from, to] = POND_LIFE.hours;
    const out = minutes >= from && minutes < to && rain <= POND_LIFE.rain;
    const now = roundAt(loop, time);
    const long = Math.hypot(now.at[0] - loop.lies[0], now.at[1] - loop.lies[1]) || 1;
    const step = since === undefined ? 1 : (since * POND_LIFE.home) / long;
    boat.home = Math.max(0, Math.min(1, boat.home + (out ? -step : step)));
    const { home } = boat;
    const back = home * home * (3 - 2 * home);
    const at: Spot = [now.at[0] + (loop.lies[0] - now.at[0]) * back, now.at[1] + (loop.lies[1] - now.at[1]) * back]; // prettier-ignore
    const goes = home > 0 && home < 1;
    // To the bank or back from it, round the pond, or along the bank it lies at.
    const heads = goes ? unit([(loop.lies[0] - now.at[0]) * (out ? -1 : 1), (loop.lies[1] - now.at[1]) * (out ? -1 : 1)]) : home ? loop.along : now.way; // prettier-ignore
    boat.heads = since === undefined ? heads : turned(boat.heads, heads, since * POND_LIFE.turns);
    const place = ground.lngLat(at);
    if (!inside(bounds, place, 5)) return;
    if (poked && Math.hypot(poked[0] - at[0], poked[1] - at[1]) < Math.max(VEHICLES.baroto.length / 2, hailReach(wide))) this.minded = clock; // prettier-ignore
    const manned = home < 1;
    const minds = manned && clock >= this.minded && clock < this.minded + POND_LIFE.minds;
    const speed = goes ? POND_LIFE.home : home ? 0 : now.speed;
    this.fastest = Math.max(this.fastest, speed);
    const all = {
      ahead: ground.lngLat(off(at, boat.heads, 1)),
      side: ground.lngLat(off(at, boat.heads, 0, 1)),
      fieldLabel: 'Small boat on a pond (simulated)',
      stays: true,
    } as const;
    added.push({
      ...{ kind: 'boat', vehicle: 'baroto', lng: place[0], lat: place[1], flap: 0, ...all },
      ...{ paint: crew.paint, drawSeed: crew.boat },
      ...(speed > 0.05 && { wake: Math.min(1, speed / 2.5) }),
      ...(minds && { emoji: { id: `pond/${this.minded}`, subject: 'person', mood: 'wave', poke: true } }),
    });
    if (!manned) return;
    // They kneel a little behind its middle.
    const [lng, lat] = ground.lngLat(off(at, boat.heads, -0.6));
    const strokes = goes || now.paddles;
    added.push({
      ...{ kind: 'person', aboard: true, lng, lat, flap: 0, ...all },
      drawSeed: crew.who,
      people: [{ figure: 'rower', paint: crew.shirt, lateral: 0, back: 0, flap: 0 }],
      stroke: strokes ? ((Math.floor(clock * 1.5) & 1) as 0 | 1) : 0,
    });
  } // prettier-ignore

  /** One egret: in the dark they are all at their tree, somewhere else. */
  private fly(bird: Bird, { time, clock, sunAltitude, wide }: WildScene, since: number | undefined, poked: Spot | undefined): VisibleAgent | undefined {
    const { bank, seed } = bird;
    const { ground } = this;
    // Not all of them at once.
    const dusk = POND_LIFE.dusk - 2.5 * sample(seed, 0, Dice.leaves);
    const step = since === undefined ? 1 : since / POND_LIFE.leaves;
    bird.away = Math.max(0, Math.min(1, bird.away + (sunAltitude < dusk ? step : -step)));
    if (bird.away >= 1) return undefined;
    let now = egretAt(bank, seed, time + bird.ahead);
    const reach = Math.max(4, 3 * hailReach(wide));
    if (poked && !now.flies && Math.hypot(poked[0] - now.at[0], poked[1] - now.at[1]) < reach) {
      // It doesn't wait for its time, but goes on to its next place at once.
      bird.ahead += now.next;
      now = egretAt(bank, seed, time + bird.ahead);
    }
    const turn = sample(seed, 0, Dice.home) * 2 * Math.PI;
    const home: Spot = [Math.cos(turn), Math.sin(turn)];
    const leaves = bird.away > 0;
    const at = leaves ? off(now.at, home, bird.away * bird.away * POND_LIFE.off) : now.at;
    const way: Spot = leaves ? (sunAltitude < dusk ? home : [-home[0], -home[1]]) : now.way;
    const flies = leaves || now.flies;
    const flap = Math.floor(clock * BIRD_SPECIES.egret.flap + 2 * sample(seed, 1, Dice.home)) & 1;
    const [lng, lat] = ground.lngLat(at);
    return {
      ...{ kind: 'bird', lng, lat, flap: flies ? flap : 0 },
      ahead: ground.lngLat(off(at, way, 1)),
      bird: {
        species: 'egret',
        pose: flies ? (flap ? BirdPose.raised : BirdPose.spread) : BirdPose.perched,
        ...(!flies && { afoot: true }),
      },
      ...{ drawSeed: seed, fieldLabel: `Egret ${this.fields ? 'in a field' : 'at a pond'} (simulated)` },
    };
  } // prettier-ignore

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.time = this.minded = -Infinity;
  }
}

/** A bank drawn in toward the middle, to such a share. */
function within({ ring, middle: [x, y] }: Bank, share: number): Bank {
  return bankOf(ring.slice(1).map(([a, b]): Spot => [x + (a - x) * share, y + (b - y) * share]));
}

/** A way turned toward another, no farther than that, radians. */
function turned(from: Spot, to: Spot, most: number): Spot {
  const now = Math.atan2(from[1], from[0]);
  const by = Math.atan2(from[0] * to[1] - from[1] * to[0], from[0] * to[0] + from[1] * to[1]);
  const way = now + Math.max(-most, Math.min(most, by));
  return [Math.cos(way), Math.sin(way)];
}
