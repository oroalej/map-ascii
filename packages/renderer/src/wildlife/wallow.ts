/**
 * Carabaos that lie in the river or in the mud through the heat of the day, with only their backs
 * showing (SPEC.md §4 "Wildlife"), and make a splash of it when they are clicked. Where they lie is
 * always the same (wildlife/wallow-sites.ts), and what one of them does is its own business
 * (wildlife/wallow-habits.ts); here is who is there, and what is drawn of them.
 */
import { localMetricProjection, METERS_PER_DEGREE } from '@atlas/shared';
import { BIRD_SPECIES, BirdPose } from '../life/birds';
import { drawSeedOf, sample } from '../life/exhaust';
import type { VisibleAgent } from '../life/simulate';
import { between } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';
import { Habits, type Heard, type Spot } from './wallow-habits';
import * as look from './wallow-look';
import { SITES, WallowSites, type Site } from './wallow-sites';

const HERDS = {
  /** The most herds in the view at a time; and where a character covers more ground than this, m, none. */
  most: 2,
  far: 2,
  /** So far outside the view, m, they are there before they are seen, and after. */
  margin: 14,
  /** How often the view is searched for them where nothing has changed, s. */
  look: 1,
} as const;
/**
 * The heat, minutes past midnight, and how high the sun is then, degrees, and how hard it may rain as
 * they come, 0-1. Nobody goes while somebody looks, however late it gets; but if the hour jumps by more
 * minutes than `jump` from one frame to the next, the visitor turns the time.
 */
const HEAT = {
  from: 11 * 60 + 30,
  to: 16 * 60 + 15,
  sun: 12,
  rain: 0.1,
  jump: 4,
} as const;
/** How close to one the cursor is looked at, and how close to its back a click is on it, m and characters. */
const NEAR = { cursor: [6, 5], click: [1.7, 1.6] } as const;
/**
 * The rings that go out from a splash, one after another: how far, m, by its size; after how long and
 * how far apart, s. One smaller than `soft` makes only the first, and that one dim.
 */
const RINGS = { reach: [5.4, 4, 2.9], least: 0.5, after: 0.12, apart: 0.42, seconds: 2.4, soft: 0.5 } as const; // prettier-ignore
/**
 * And the slow ones that go out from it as it breathes: every so many s, for so long, s, so far, m;
 * unless a character covers more ground than `most`, m.
 */
const LAPS = { every: [12, 20], late: 5, seconds: 5, reach: 1.7, most: 1.2 } as const;
/**
 * The egret that sits on a back: how far behind the middle, m; and off it, m/s, and how soon it is
 * that fast, s; how it bends its way, 1/m; below what m/s it beats its wings hard; for how long it is
 * seen to flee, s; how far out of the view it is gone, m; and from how low a sun on it heads for its
 * roost by itself, degrees.
 */
const EGRET = { home: 5, back: 0.5, speed: 6.4, soon: 0.7, bend: 0.035, hard: 4.6, flees: 2.5, gone: 8 } as const; // prettier-ignore
/** After so long without a frame, s, everybody is found as they lie. */
const GAP = 5;

const LABELS = {
  water: 'Carabao cooling off (simulated)',
  mud: 'Carabao cooling off in the mud (simulated)',
  egret: 'Egret off a carabao (simulated)',
} as const;

/** On the back of one of them; or since when it flies from where, which way at first, and its bend. */
type Egret = { drawSeed: number } & (
  { on: number } | { on?: undefined; since: number; from: Spot; way: number; bend: number }
);
type Herd = {
  to: (at: readonly number[]) => [number, number];
  from: (at: Spot) => [number, number];
  animals: readonly Habits[];
  egret: Egret | undefined;
};
/** A place that came into the view, and who lies there: nobody, if they were not there as it did. */
type Place = { site: Site; herd: Herd | undefined };

function settle({ lng, lat, seed, bathers, pool, egret }: Site, clock: number): Herd {
  const { to, from } = localMetricProjection([lng, lat]);
  return {
    to,
    from: (at) => from([...at]),
    animals: bathers.map((one) => new Habits(one, to([one.lng, one.lat]), !pool, clock)),
    egret: egret === undefined ? undefined : { drawSeed: drawSeedOf(seed, 1), on: egret },
  };
}
/** Whether a place is in the view, or no more than so many m outside it. */
function inside({ bounds: [west, south, east, north] }: WildScene, [lng, lat]: LngLat, far = 0) {
  const up = far / METERS_PER_DEGREE;
  const across = up / Math.cos((lat * Math.PI) / 180);
  return lng > west - across && lng < east + across && lat > south - up && lat < north + up;
}

const NOBODY: Wild = {};

export class Wallow implements Troop {
  readonly today = true;
  private readonly sites = new WallowSites();
  private places = new Map<number, Place>();
  private clock = -Infinity;
  private minutes: number | undefined;
  private looked = -Infinity;
  private bounds = '';
  private poked: LngLat | undefined;

  update(scene: WildScene): Wild {
    const { clock, minutes, wide, sunAltitude } = scene;
    const { poked } = this;
    const gone = clock - this.clock;
    const turned = Math.abs(minutes - (this.minutes ?? minutes));
    this.clock = clock;
    this.minutes = minutes;
    this.poked = undefined;
    if (gone < 0 || gone > GAP || Math.min(turned, 24 * 60 - turned) > HEAT.jump) this.forget();
    if (wide > HERDS.far) {
      this.forget();
      return NOBODY;
    }
    this.lookRound(scene, gone > GAP ? 0 : gone);

    const added: VisibleAgent[] = [];
    const flying: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    let fastest = 0;
    const [reach, hit] = [NEAR.cursor, NEAR.click].map(([meters, characters]) =>
      Math.max(meters, characters * wide),
    ) as [number, number];
    for (const { site, herd } of this.places.values()) {
      if (!herd) continue;
      const { to, from, animals } = herd;
      const heard =
        (animal: Habits): Heard =>
        (kind, asked) => {
          const at = from(animal.placeAt(clock));
          if (!inside(scene, at)) return;
          const { drawSeed: id } = animal;
          cues.push({ kind, id, lng: at[0], lat: at[1], ...(asked && { asked }) });
        };
      const cursor = scene.cursor && to(scene.cursor);
      const dt = gone > 0 && gone <= GAP ? gone : 0;
      for (const animal of animals) animal.live(clock, dt, cursor, reach, heard(animal));
      if (poked) click(herd, to(poked), hit, clock, heard);
      if (herd.egret?.on !== undefined && sunAltitude < EGRET.home) flush(herd, clock);
      for (const { splashes } of animals)
        if (splashes.some(({ since }) => clock - since < look.FLIES)) fastest = 5;
      added.push(...bathing(herd, !!site.pool, clock));
      touches.push(...around(site, herd, clock, wide));
      const egret = offBack(herd, clock);
      if (egret && inside(scene, [egret.lng, egret.lat], EGRET.gone)) flying.push(egret);
      else if (egret) herd.egret = undefined;
    }
    if (!added.length && !touches.length) return NOBODY;
    if (flying.length) fastest = Math.max(fastest, EGRET.speed);
    // Whoever flies comes last, so the others keep their places in the list.
    added.push(...flying);
    return { added, touches, ...(cues.length && { cues }), ...(fastest && { fastest }) };
  }

  /**
   * Who lies in the view and around it, `dt` s after the last frame: they are there as a place comes into
   * it, or not at all.
   */
  private lookRound(scene: WildScene, dt: number) {
    const { clock, tiles, crowd, minutes, sunAltitude, rain } = scene;
    const { places, sites } = this;
    const bounds = scene.bounds.join();
    const changed = sites.update(tiles);
    if (!changed && bounds === this.bounds && clock - this.looked < HERDS.look) return;
    this.bounds = bounds;
    // Until it has gone through all of the view, it goes on in the next frame.
    this.looked = -Infinity;
    for (const [key, { site, herd }] of places) {
      // Its egret may still be over the view.
      const flies = herd?.egret && herd.egret.on === undefined;
      if (!flies && !inside(scene, [site.lng, site.lat], HERDS.margin)) places.delete(key);
    }
    const hot = minutes >= HEAT.from && minutes <= HEAT.to && sunAltitude >= HEAT.sun;
    let room = HERDS.most;
    for (const { herd } of places.values()) if (herd) room--;
    const [west, south, east, north] = scene.bounds;
    const up = HERDS.margin / METERS_PER_DEGREE;
    const across = up / Math.cos((north * Math.PI) / 180);
    const reach = [west - across, south - up, east + across, north + up] as const;
    const [least, rate] = SITES.atOnce;
    const found = sites.within([...reach], Math.max(least, dt * rate));
    if (!found) return;
    this.looked = clock;
    for (const site of found) {
      if (places.has(site.key)) continue;
      const comes = hot && rain <= HEAT.rain && site.late < crowd && room > 0;
      if (comes) room--;
      places.set(site.key, { site, herd: comes ? settle(site, clock) : undefined });
    }
  }

  private forget() {
    this.places.clear();
    this.bounds = '';
  }
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.forget();
    this.minutes = this.poked = undefined;
  }
}

/** Whoever lies closest to a click that is no further off than `hit` m, if anyone does. */
function click(herd: Herd, at: Spot, hit: number, clock: number, heard: (animal: Habits) => Heard) {
  const { animals } = herd;
  let [near, which] = [hit, -1];
  animals.forEach((animal, i) => {
    const far = Math.hypot(...look.fromBack(animal.lyingAt(clock))(at[0], -at[1]));
    if (far < near) [near, which] = [far, i];
  });
  const animal = animals[which];
  if (!animal?.poke(clock, heard(animal))) return;
  const [x, y] = animal.placeAt(clock);
  for (const other of animals) if (other !== animal) other.stare([x, y], clock);
  if (herd.egret?.on === which) flush(herd, clock, at);
}
/** The egret flies up from the back it sits on, away from a hand that comes down `at` it. */
function flush(herd: Herd, clock: number, at?: Spot) {
  const { animals, egret } = herd;
  if (egret?.on === undefined) return;
  const [x, y] = animals[egret.on]!.placeAt(clock);
  const way = animals[egret.on]!.wayAt(clock);
  const from: Spot = [x - Math.cos(way) * EGRET.back, y - Math.sin(way) * EGRET.back];
  const [dx, dy] = at ? [from[0] - at[0], from[1] - at[1]] : [0, 0];
  const dice = (tag: number) => sample(egret.drawSeed, Math.floor(clock), tag);
  herd.egret = {
    ...{ drawSeed: egret.drawSeed, since: clock, from },
    // Off the tail, if there is no hand or it is right over the bird.
    way: (Math.hypot(dx, dy) > 0.2 ? Math.atan2(dy, dx) : way + Math.PI) + dice(299) - 0.5,
    bend: dice(300) < 0.5 ? EGRET.bend : -EGRET.bend,
  };
}

function bathing({ animals, from, egret }: Herd, mud: boolean, clock: number): VisibleAgent[] {
  return animals.map((animal, i): VisibleAgent => {
    const [x, y] = animal.placeAt(clock);
    const way = animal.wayAt(clock);
    const [cos, sin] = [Math.cos(way), Math.sin(way)];
    const [lng, lat] = from([x, y]);
    const label = LABELS[mud ? 'mud' : 'water'];
    return {
      // In the water, it is under whatever is over the water; in the mud, it is like whoever walks there.
      kind: mud ? 'person' : 'boat',
      vehicle: 'carabao',
      ...{ lng, lat, ahead: from([x + cos, y + sin]), side: from([x + sin, y - cos]), flap: 0 },
      bathes: animal.stepAt(clock),
      ...(egret?.on === i && { rider: { drawSeed: egret.drawSeed, back: EGRET.back } }),
      ...{ known: 'bathers', drawSeed: animal.drawSeed, fieldLabel: label },
    };
  });
}

/** The egret as it flies off, if it does. */
function offBack({ egret, from }: Herd, clock: number): VisibleAgent | undefined {
  if (!egret || egret.on !== undefined) return undefined;
  const { drawSeed, since, way, bend } = egret;
  const age = clock - since;
  const { speed, soon } = EGRET;
  const slow = Math.exp(-age / soon);
  const far = speed * (age - soon * (1 - slow));
  // In a wide arc.
  const [along, aside] = [Math.sin(bend * far) / bend, (1 - Math.cos(bend * far)) / bend];
  const [cos, sin] = [Math.cos(way), Math.sin(way)];
  const [x, y] = egret.from;
  const at: Spot = [x + along * cos - aside * sin, y + along * sin + aside * cos];
  const heads = way + bend * far;
  const flap = Math.floor(clock * BIRD_SPECIES.egret.flap) & 1;
  const [lng, lat] = from(at);
  return {
    ...{ kind: 'bird', lng, lat, flap },
    ahead: from([at[0] + Math.cos(heads), at[1] + Math.sin(heads)]),
    bird: {
      species: 'egret',
      pose: flap ? BirdPose.raised : BirdPose.spread,
      ...(age < EGRET.flees && { flees: true }),
      ...(speed * (1 - slow) < EGRET.hard && { flutters: true }),
    },
    ...{ drawSeed, fieldLabel: LABELS.egret },
  };
}

/** The pool they lie in, and what goes on around each of them. */
function around({ key, pool }: Site, herd: Herd, clock: number, wide: number): LiveTouch[] {
  const { animals, from, to } = herd;
  const touches: LiveTouch[] = [];
  const always = { age: 0, seconds: 1 } as const;
  let bath: look.Bath = {};
  if (pool) {
    const at: [number, number] = [pool.lng, pool.lat];
    const draw = (pen: Pen) => look.drawPool(pen, pool);
    touches.push({ ...always, id: key, at, layer: 'ground', under: true, draw });
    // Rings and foam stay in the mud.
    const [x, y] = to(at);
    const holds = (east: number, south: number) => look.depthIn(pool, east - x, south + y) < 0.97;
    bath = { mud: true, holds };
  }
  const at = from([0, 0]);
  for (const animal of animals) {
    const { splashes, drawSeed } = animal;
    touches.push({
      ...{ ...always, id: drawSeed, at, layer: pool ? 'ground' : 'water', under: true },
      draw(pen) {
        if (!pool && wide < LAPS.most) lap(pen, animal, clock);
        for (const { since, size, seed, lying } of splashes) {
          const age = clock - since;
          const soft = size < RINGS.soft;
          RINGS.reach.slice(0, soft ? 1 : undefined).forEach((reach, i) => {
            const to = 0.9 + reach * between([RINGS.least, 1], size);
            const ring = { seconds: RINGS.seconds, from: 0.6, to, seed: seed + i };
            const wait = RINGS.after + RINGS.apart * i;
            look.drawRing(pen, lying, { ...ring, age: age - wait, dim: +(soft || i > 1) }, bath);
          });
          look.drawFoam(pen, lying, { age, seed, size }, bath);
        }
      },
    });
    const fly = splashes.filter(({ since }) => clock - since < look.FLIES);
    if (!fly.length) continue;
    touches.push({
      ...{ ...always, id: drawSeed - 0.5, at, layer: 'over' },
      draw(pen) {
        for (const { since, size, seed, lying } of fly)
          look.drawDrops(pen, lying, { age: clock - since, seed, size }, bath);
      },
    });
  }
  return touches;
}

/** A slow ring from its sides as it breathes. */
function lap(pen: Pen, animal: Habits, clock: number) {
  const { into, dice } = animal.spell(clock, animal.own(292, LAPS.every), 293);
  look.drawRing(pen, animal.lyingAt(clock), {
    ...{ age: into - dice(1) * LAPS.late, seconds: LAPS.seconds, from: 0.6, to: 0.6 + LAPS.reach },
    ...{ seed: Math.floor(dice(2) * 2 ** 31), color: look.LAP, dim: 1 },
  });
}
