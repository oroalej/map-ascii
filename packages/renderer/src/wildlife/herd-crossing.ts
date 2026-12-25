/**
 * Carabaos that swim over the river (SPEC.md §4 "Wildlife"): a small herd grazes by the water where both
 * banks are open, and every few minutes goes in one behind the other. Only their heads and backs show; the
 * current takes them sideways, and each draws a V on the water. Dripping, they climb up the other bank,
 * where their wet tracks dry slowly, and graze their way back up along it. Nobody goes in at night, in
 * rain, or while the river is wild. Which places have a herd is always the same (fishing-spots.ts).
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import { drawSeedOf, sample } from '../life/exhaust';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { lngLatToTile, EXTENT } from '../raster/tile-space';
import { between, faded } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { Lattice, type Spot } from './fishing-spots';
import {
  beastsOf,
  crossingAt,
  HERD_WAY,
  placeOf,
  stepOf,
  timesOf,
  type Beast,
  type Crossing,
  type Leg,
  type Step,
} from './herd-way';
import { Onlookers } from './onlookers';
import { inside } from './plane';
import { currentAt, Rivers } from './river';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';
import { Shore } from './shore';
import { drawVee } from './vee';
import { landKnown, landOf } from './wallow-ground';
import { WallowSites } from './wallow-sites';

export const HERDS = {
  /** The share of the places where they could that have a herd, how many are in it, and how many herds in a view. */
  share: 0.75,
  size: [3, 5],
  most: 1,
  /** Where a character covers more ground than this, m, there are none: from zoom 18 on. */
  far: 1.95,
  /** How long they stay on a bank once all of them are over, s; and the first time that somebody looks, at most. */
  stays: [46, 80],
  soon: 14,
  /** From how high a sun they go in, degrees, up to what rain, and against what current, m/s. */
  sun: 6,
  rain: 0.2,
  runs: 1.05,
  /** How close a boat may be as they go in, m. */
  boats: 34,
  /** How close to where others bathe they are not, m, and to boats that lie there. */
  baths: 24,
  lies: 11,
  /** So far outside the view, m, they are already there, and are forgotten. */
  comes: 24,
  stands: 110,
  looks: 1,
  moves: 0.00008,
  cells: 2,
  /** How often one blows through its nose as it swims, s; and how near a click is on one, m. */
  snorts: [3.5, 8],
  near: 2,
} as const;
/** How far from its place in the lattice a way over is at most, m. */
const ASIDE = Math.max(...HERD_WAY.tries);
/** Their wet tracks: how far apart, m, how long they take to dry, s, and up to what zoom, m to a character. */
const TRACKS = { every: 0.62, dries: 46, far: 1.1, wide: 0.42 } as const;
const WET = 0x86bfe8;
const SALT = 0x6b43a9b5;
const GAP = 5;
const LABELS = {
  swims: 'Carabao swimming across (simulated)',
  stands: 'Carabao by the river (simulated)',
} as const;
const NOTHING: Wild = {};
const pick = (seed: number, tag: number) => sample(seed, tag, 883);

type Herd = {
  crossing: Crossing;
  beasts: readonly Beast[];
  leg: Leg;
  /** The one before it, whose tracks are still drying. */
  last: Leg | undefined;
  /** Which of them have gone into the water on this leg. */
  wet: Set<number>;
  snorts: number;
  /** When one was last clicked, and which. */
  poked: { which: number; at: number } | undefined;
};

export class HerdCrossing implements Troop {
  readonly today = true;
  readonly afloat = true;
  private readonly rivers = new Rivers();
  private readonly shore = new Shore();
  private readonly baths = new WallowSites();
  private readonly lattice = new Lattice(this.rivers, this.shore, HERDS.cells, SALT);
  private readonly watched = new Onlookers('crossing');
  private herds = new Map<number, Herd | null>();
  private tiles: readonly LifeTile[] = [];
  private clock = -Infinity;
  private looked: LngLatBounds | undefined;
  private lookedAt = -Infinity;
  private asked: LngLat | undefined;

  update(scene: WildScene): Wild {
    const { clock, wide, bounds } = scene;
    const gone = clock - this.clock;
    const { asked } = this;
    this.clock = clock;
    this.asked = undefined;
    if (wide > HERDS.far) {
      this.herds.clear();
      this.looked = undefined;
      return NOTHING;
    }
    if (gone < 0 || gone > GAP) this.herds.clear();
    this.lookRound(scene);
    const added: VisibleAgent[] = [],
      touches: LiveTouch[] = [],
      cues: WildCue[] = [];
    for (const herd of this.herds.values()) {
      if (!herd || !inside(bounds, herd.crossing.at, HERDS.stands)) continue;
      this.goes(herd, scene);
      const { crossing, beasts, leg } = herd;
      const steps = beasts.map(({ late }) => stepOf(crossing, leg, clock - leg.since - late));
      const places = steps.map(({ along, aside }, i) =>
        placeOf(crossing, along + besideOf(steps[i]!, beasts[i]!), aside),
      );
      if (asked) poke(herd, places, asked, Math.max(HERDS.near, 1.5 * wide), clock, cues);
      steps.forEach((step, i) => {
        const at = places[i]!;
        const swims = step.does === 'swims';
        if (swims && !herd.wet.has(i)) {
          herd.wet.add(i);
          if (inside(bounds, at)) cues.push(cue('flop', beasts[i]!, at));
        }
        if (!inside(bounds, at, 5)) return;
        const agent = beast(herd, i, step, at, clock);
        added.push(agent);
        if (swims) touches.push(wakeOf(agent, crossing, step, clock));
      });
      if (wide < TRACKS.far) touches.push(...tracks(herd, clock));
      const swimmer = steps.findIndex(({ does }) => does === 'swims');
      if (swimmer < 0 || clock < herd.snorts) continue;
      const at = places[swimmer]!;
      if (herd.snorts && inside(bounds, at)) {
        cues.push(cue('snort', beasts[swimmer]!, at));
        this.watched.ask(scene, at, { reach: 45, chance: 0.9 });
      }
      herd.snorts = clock + between(HERDS.snorts, pick(crossing.spot.seed, Math.floor(clock)));
    }
    const changed = this.watched.show(scene);
    if (!added.length && !changed) return NOTHING;
    return {
      ...{ added, touches },
      ...(changed && { changed }),
      ...(cues.length && { cues }),
    };
  }

  /** The next way over, once all of them are up on the bank and have rested, if the river lets them. */
  private goes(herd: Herd, scene: WildScene) {
    const { clock, sunAltitude, rain, agents } = scene;
    const { crossing, leg, beasts } = herd;
    if (clock < leg.since) {
      // They set out only if they still can.
      if (leg.since - clock > 0.5) return;
      const { edges } = crossing;
      const runs = currentAt(scene, crossing.at);
      const calm = sunAltitude > HERDS.sun && rain < HERDS.rain && Math.abs(runs) < HERDS.runs;
      const boat = agents.some(
        ({ kind, line, wake, lng, lat }) =>
          kind === 'boat' &&
          !line &&
          wake &&
          inside([lng, lat, lng, lat], crossing.at, HERDS.boats),
      );
      if (!calm || boat) {
        leg.since = clock + 5;
        return;
      }
      // Slower by the banks than in the middle.
      const drift = (0.6 * runs * (edges[1] - edges[0])) / HERD_WAY.swims;
      leg.drift = Math.max(-HERD_WAY.along[2], Math.min(HERD_WAY.most, drift));
      return;
    }
    const { walk, swim, climb, back } = timesOf(crossing, leg);
    const takes = walk + swim + climb + back + beasts.at(-1)!.late;
    if (clock - leg.since < takes) return;
    const stays = between(HERDS.stays, pick(crossing.spot.seed, Math.floor(clock)));
    herd.last = leg;
    herd.leg = { side: leg.side > 0 ? -1 : 1, since: clock + stays, drift: 0 };
    herd.wet.clear();
    herd.snorts = 0;
  }

  private lookRound(scene: WildScene) {
    const { bounds, time, tiles, river, agents, clock } = scene;
    if (this.shore.update(tiles, river)) {
      this.tiles = tiles;
      this.rivers.update(tiles);
      this.baths.update(tiles, river);
      this.lattice.retry();
      this.looked = undefined;
      for (const [key, herd] of this.herds) if (!herd) this.herds.delete(key);
      // Everyone looks at new tiles at once: the rest has time until the next frame.
      return;
    }
    const { moves, looks, stands, comes, most, share } = HERDS;
    const moved =
      !this.looked || bounds.some((side, i) => Math.abs(side - this.looked![i]!) > moves);
    if (!moved && Math.abs(time - this.lookedAt) < looks) return;
    // A procession on the river has it to itself.
    for (const { kind, event, line, lng, lat } of agents)
      if (event && (kind === 'boat' || line) && inside(bounds, [lng, lat], 300)) {
        this.herds.clear();
        return;
      }
    for (const [key, herd] of this.herds)
      if (herd && !inside(bounds, herd.crossing.at, stands)) this.herds.delete(key);
    if (!this.lattice.survey(bounds)) return;
    [this.looked, this.lookedAt] = [[...bounds], time];
    // Those out of the view leave room for the ones in it.
    const count = [...this.herds.values()].filter((herd) => herd && inside(bounds, herd.crossing.at, comes)).length; // prettier-ignore
    for (const spot of this.lattice.spots) {
      if (count >= most || this.herds.has(spot.key)) continue;
      if (pick(spot.seed, 0) >= share || !inside(bounds, spot.at, comes + ASIDE)) continue;
      const crossing = this.find(spot, agents);
      // That can't be told yet: again in the next frame.
      if (crossing === undefined) {
        this.looked = undefined;
        return;
      }
      this.herds.set(spot.key, crossing && settle(crossing, clock, scene.crowd));
      if (crossing) return;
    }
  }
  /** `null` where there is no way over; undefined if that can't be told in this frame. */
  private find(spot: Spot, agents: readonly VisibleAgent[]): Crossing | null | undefined {
    let late = false;
    const landAt = (at: LngLat) => {
      const tile = this.tiles.find(({ tile }) => {
        const { x, y } = lngLatToTile(tile, ...at);
        return x >= 0 && y >= 0 && x < EXTENT && y < EXTENT;
      });
      if (!tile) return undefined;
      // It takes some ms where there are thousands of houses: one in a frame.
      if (!landKnown(tile)) {
        if (late) return undefined;
        late = true;
      }
      return landOf(tile);
    };
    const crossing = crossingAt(spot, this.rivers, this.shore, landAt);
    if (!crossing) return late ? undefined : null;
    const bath = this.baths.isBy(crossing.at, HERDS.baths, 4);
    if (bath === undefined) return undefined;
    const lies = agents.some(
      ({ kind, line, wake, lng, lat }) =>
        kind === 'boat' && !line && !wake && inside([lng, lat, lng, lat], crossing.at, HERDS.lies),
    );
    return bath || lies ? null : crossing;
  }

  poke(at: LngLat) {
    this.asked = at;
  }
  clear() {
    this.herds.clear();
    this.lattice.clear();
    this.watched.clear();
    this.clock = this.lookedAt = -Infinity;
    this.looked = this.asked = undefined;
    this.tiles = [];
    this.shore.update([]);
  }
}

/** On one of the banks, and about to go in. */
function settle(crossing: Crossing, clock: number, crowd: number): Herd {
  const { seed } = crossing.spot;
  const many = between(HERDS.size, pick(seed, 1)) * Math.min(1, crowd);
  return {
    ...{ crossing, beasts: beastsOf(seed, Math.max(2, Math.round(many))), wet: new Set() },
    leg: { side: pick(seed, 2) < 0.5 ? 1 : -1, since: clock + 2 + HERDS.soon * pick(seed, 3), drift: 0 },
    ...{ snorts: 0, poked: undefined, last: undefined },
  }; // prettier-ignore
}
/**
 * How far beside the way of the herd one is, m down the river: on the grass they stand about, and they
 * fall into line as they go in.
 */
function besideOf({ does, into }: Step, { beside, stands }: Beast): number {
  if (does === 'waits' || does === 'grazes') return stands;
  return beside + (stands - beside) * (does === 'climbs' ? into : does === 'walks' ? 1 - into : 0);
}
const cue = (kind: 'flop' | 'snort', { seed }: Beast, [lng, lat]: LngLat): WildCue => ({
  ...{ kind, id: seed, lng, lat },
});

/** One of them as it is drawn: in the water only its back and head, on land all of it. */
function beast({ crossing, poked }: Herd, i: number, step: Step, at: LngLat, clock: number) {
  const { down, right } = crossing;
  const [u, v] = step.way;
  const [x, y] = [down[0] * u + right[0] * v, down[1] * u + right[1] * v];
  const swims = step.does === 'swims';
  const across = Math.cos((at[1] * Math.PI) / 180) * METERS_PER_DEGREE;
  const agent: VisibleAgent = {
    kind: swims ? 'boat' : 'person',
    vehicle: 'carabao',
    ...{ lng: at[0], lat: at[1], flap: 0, known: 'herd-crossing' },
    ahead: [at[0] + x / across, at[1] + y / METERS_PER_DEGREE],
    side: [at[0] + y / across, at[1] - x / METERS_PER_DEGREE],
    drawSeed: drawSeedOf(crossing.spot.seed, i),
    fieldLabel: swims ? LABELS.swims : LABELS.stands,
  };
  const since = poked?.which === i ? clock - poked.at : Infinity;
  // A click makes it toss its head, one way and the other.
  if (swims) agent.bathes = since < 1.6 ? 3 + (Math.floor(since / 0.4) & 1) : Math.floor(clock * 1.1 + i) & 1; // prettier-ignore
  return agent;
}
/** The V behind one as it swims. */
function wakeOf(agent: VisibleAgent, { down, right }: Crossing, { way }: Step, clock: number): LiveTouch {
  const [x, y] = [0, 1].map((k) => down[k]! * way[0] + right[k]! * way[1]) as [number, number];
  return {
    ...{ id: agent.drawSeed!, at: [agent.lng, agent.lat], seconds: Infinity, age: 0 },
    ...{ layer: 'water', glides: true, under: true },
    draw: (pen) =>
      drawVee(pen, { way: { x: -x, y }, from: 1, long: 4.6, opens: 0.5, went: clock * 1.2 }),
  };
} // prettier-ignore

/** Where they came up the bank: their prints and the water that ran off them, until that has dried. */
function tracks({ crossing, beasts, leg: now, last }: Herd, clock: number): LiveTouch[] {
  // Until they set out again it is where they came up the last time.
  const leg = clock < now.since ? last : now;
  if (!leg) return [];
  const { climb } = timesOf(crossing, leg);
  const { seed } = crossing.spot;
  const ends = crossing.edges[leg.side > 0 ? 1 : 0];
  const all: { at: LngLat; age: number; id: number }[] = [];
  beasts.forEach(({ late }, i) => {
    const { dry, does } = stepOf(crossing, leg, clock - leg.since - late);
    if (does === 'swims' || does === 'walks' || !Number.isFinite(dry)) return;
    if (dry > climb + TRACKS.dries) return;
    for (let gone = 1.5; gone < HERD_WAY.graze; gone += TRACKS.every) {
      const age = dry - (gone + 1) / HERD_WAY.walks;
      if (age < 0) break;
      const n = Math.round(gone / TRACKS.every);
      // The drops last no longer than the prints that are full of water.
      if (age > TRACKS.dries * between([0.45, 1], sample(seed + i, n, 885))) continue;
      const off = (n & 1 ? 1 : -1) * TRACKS.wide + beasts[i]!.beside;
      const at = placeOf(crossing, leg.drift + off, ends + leg.side * gone);
      all.push({ at, age, id: 64 * i + n });
    }
  });
  return all.map(({ at, age, id }) => ({
    ...{ id: 0x7000_0000 + ((seed + id) & 0xff_ffff), at, seconds: Infinity, age: 0, layer: 'ground' },
    draw: ({ mark }) =>
      mark(age < 9 ? (id & 1 ? '%' : ':') : age < 24 ? ':' : '.', 0, 0, faded(WET, age < 14 ? 0 : age < 28 ? 1 : 2)),
  })); // prettier-ignore
}

/** The visitor clicked on one: it blows and tosses its head. */
function poke(
  herd: Herd,
  places: readonly LngLat[],
  at: LngLat,
  near: number,
  clock: number,
  cues: WildCue[],
) {
  const which = places.findIndex(([lng, lat]) => inside([lng, lat, lng, lat], at, near));
  if (which < 0) return;
  herd.poked = { which, at: clock };
  cues.push({ ...cue('snort', herd.beasts[which]!, places[which]!), asked: true });
}
