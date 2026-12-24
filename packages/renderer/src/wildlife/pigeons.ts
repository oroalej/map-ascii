/**
 * Pigeons at the plaza (SPEC.md §4 "Wildlife"): somebody throws feed, and the flock closes in on it,
 * until a child runs through and all of them go up and round and come down again (flock.ts). Where
 * that is goes by the plaza (plazas.ts), and who is there by pigeon-party.ts; whoever comes by finds
 * it going on.
 */
import { localMetricProjection } from '@atlas/shared';
import type { VisibleAgent } from '../life/simulate';
import type { LiveTouch } from '../touch/touches';
import { spotOf, stands, type Flock, type Now, type Threat } from './flock-birds';
import { startle } from './flock-flight';
import { birdLook, grainsOf, LABELS, personLook } from './pigeon-look';
import { BEFORE, dispersed, keep, meet, run, type Party } from './pigeon-party';
import { apart, bearing, type Spot } from './plane';
import { ROUND } from './plaza-ground';
import { Plazas, suits, type Plaza } from './plazas';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';

/**
 * How many flocks there are at a time, and how far from each other at least, m; and how often somebody
 * looks for another, s.
 */
const MOST = 2,
  APART = 30,
  LOOKS = 1;
/**
 * From which zoom on the people show, then the pigeons, from none to all of them one by one, and what is
 * thrown to them. It is not by how much ground a character covers, which goes up again for a bit as the
 * map zooms in (ascii.ts `asciiBox`): some would come, go and come once more.
 */
const SHOWS = { people: 17.8, birds: [18.2, 19.25], grain: 19.35 } as const;
/** From when until when they come, minutes past midnight, and when the last go home. */
const HOURS = { from: 6 * 60, to: 17 * 60 + 15, home: 18 * 60 } as const;
/** Down to how high a sun, degrees, and up to how hard a rain, 0-1, they stay, and come. */
const FAIR = { stay: [0, 0.25], come: [3, 0.1] } as const;
/** Somebody who walks through, and a dog: how far off pigeons step aside, m, and flutter. */
const WALKERS = { person: [1.2, 0.6], dog: [2, 1.1] } as const;
/**
 * How close the cursor may come before they walk off, m and characters, and before one takes off; and
 * from how far away a click sends all of them up, m and characters. So does a cursor that comes right
 * up to one, faster than so many m/s, but not again for so long, s: one that rests they walk round.
 */
const SHY = {
  walk: [1.5, 1.6],
  close: [0.55, 0.8],
  click: [3, 2.5],
  moves: 0.6,
  again: 6,
} as const;
/**
 * The room a pigeon puts up with over the food: what it takes up on screen, characters across and down
 * up to so many meters a character, and m at least and at most.
 */
const ROOM = { sizes: [[0.34, 4.3, 1.9], [0.55, 2.9, 1.1], [9, 1.5, 0.9]], least: 0.5, most: 1.5 } as const; // prettier-ignore
/** So far out of the view, m, the place is forgotten, and until then it goes on. */
const BEYOND = 22;
/** Up to so far out of it, m, some of one still shows. */
const SEEN = 1;
/** Whoever is there keeps within so many meters of the middle of their round. */
const PLACE = 6;
/** Up to so many meters from its monument, and this much more, a round is looked for in a view. */
const REACH = ROUND.off[1] + BEYOND;
/**
 * A view is new for so long, s, while the map comes in: whoever is there is at it already. Later they
 * are either begun out of sight or come walking and flying in.
 */
const FRESH = 2.5;
/** So is one that has just been flung on by more of its own size in a second than this, for so long, s. */
const FLUNG = { views: 1, s: 1 } as const;
/** A frame is taken in steps of so many s; after so long without one everybody starts afresh. */
const STEP = 0.05,
  GAP = 5;
/** A clock that jumps by more minutes than this shows another day. */
const JUMP = 20;

const within = ([meters, characters]: readonly [number, number], wide: number) =>
  Math.max(meters, characters * wide);

/**
 * Whether nobody would feed them there now, however fair it is: the crowd of an event stands in their
 * round, or one of the visitor's little clouds rains on it.
 */
function spoilt(at: LngLat, { crowded, showers = [] }: WildScene): boolean {
  const { to, from } = localMetricProjection([...at]);
  const { radius } = ROUND;
  const round = [[0, 0], [radius, 0], [0, radius], [-radius, 0], [0, -radius]] as const; // prettier-ignore
  return (
    (!!crowded && round.some((spot) => crowded(from([...spot])))) ||
    showers.some((one) => one.rain > FAIR.stay[1] && Math.hypot(...to([...one.at])) < one.radiusM)
  );
}

const NOBODY: Wild = {};
const roomOf = (wide: number, tall: number): readonly [number, number] => {
  const [, across, down] = ROOM.sizes.find(([to]) => wide < to)!;
  const of = (size: number) => Math.min(ROOM.most, Math.max(ROOM.least, size));
  return [of(across * wide), of(down * tall)];
};

export class Pigeons implements Troop {
  readonly today = true;
  private readonly plazas = new Plazas();
  /** By the seed of their plaza. */
  private readonly parties = new Map<number, Party>();
  private clock = -Infinity;
  private minutes = 0;
  private read: WildScene['read'];
  private tiles: WildScene['tiles'] | undefined;
  private bounds: WildScene['bounds'] | undefined;
  /** When to look for others again, s, and until when the view is new to the visitor. */
  private looks = -Infinity;
  private fresh = Infinity;
  private poked: LngLat | undefined;
  /** Where the cursor was in the last frame. */
  private cursor: LngLat | undefined;

  update(scene: WildScene): Wild {
    const { clock, zoom, wide, tall, bounds, read, tiles, cursor } = scene;
    const { minutes, rain, sunAltitude, front } = scene;
    const { parties, poked } = this;
    const gone = clock - this.clock;
    const jumps = Math.abs(minutes - this.minutes) > JUMP;
    this.clock = clock;
    this.minutes = minutes;
    this.poked = undefined;
    if (gone < 0 || gone > GAP || jumps || leapt(this.bounds, bounds)) this.clear();
    else if (moved(this.bounds!, bounds) > FLUNG.views * gone)
      this.fresh = Math.max(this.fresh, clock + FLUNG.s);
    this.bounds = bounds;
    const reads = read !== this.read;
    this.read = read;
    const swept = cursor && this.cursor && ([this.cursor, cursor] as const);
    this.cursor = cursor;
    if (zoom < SHOWS.people) {
      this.clear();
      return NOBODY;
    }
    const comes = sunAltitude > FAIR.come[0] && rain < FAIR.come[1] && minutes >= HOURS.from && minutes < HOURS.to; // prettier-ignore
    const stays = sunAltitude > FAIR.stay[0] && rain < FAIR.stay[1] && minutes < HOURS.home;
    this.plazas.update(tiles);
    const more = tiles !== this.tiles;
    this.tiles = tiles;
    // As long as the map still comes in, bit by bit, it is all new.
    if (read && tiles.length && (this.fresh === Infinity || (more && clock <= this.fresh)))
      this.fresh = clock + FRESH;
    if (comes && parties.size < MOST && (more || reads || clock >= this.looks)) {
      this.looks = clock + LOOKS;
      this.look(scene);
    }
    if (!parties.size) return NOBODY;

    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    let fastest = 0;
    const steps = gone < 0 || gone > GAP ? 0 : Math.ceil(gone / STEP);
    const [none, all] = SHOWS.birds;
    const share = Math.min(1, (zoom - none) / (all - none));
    for (const [seed, party] of parties) {
      const { flock, feeder, child, to } = party;
      const threats: Threat[] = [];
      const now: Now = {
        clock,
        dt: steps && gone / steps,
        room: roomOf(wide, tall),
        threats,
        view: [...to([bounds[0], bounds[1]]), ...to([bounds[2], bounds[3]])],
      };
      const [west, south, east, north] = now.view;
      if (west > BEYOND || south > BEYOND || east < -BEYOND || north < -BEYOND) {
        parties.delete(seed);
        continue;
      }
      if (reads && clock <= this.fresh && !suits(party.at, read)) {
        // As the map comes in, it turns out to be somewhere nobody would stand.
        parties.delete(seed);
        continue;
      }
      // Those who are gone for good come back once it is fair again.
      keep(party, (party.stays ? stays : comes) && !spoilt(party.at, scene), scene);
      this.disturb(party, scene, threats);
      const reaches = (at: Spot, far: number) =>
        flock.birds.some((bird) => stands(bird) && apart(bird, at) < far);
      const click = poked && spotOf(to(poked));
      const blown = front && spotOf(to([...front.lngLat]));
      const again = clock > flock.up + SHY.again;
      if (click && reaches(click, within(SHY.click, wide)))
        startle(flock, clock, click, bearing(click, flock.middle));
      else if (blown && again && reaches(blown, front.radiusM))
        startle(flock, clock, blown, Math.atan2(-front.dir[1], front.dir[0]));
      else if (swept && again) {
        const [from, by] = swept.map((at) => spotOf(to(at))) as [Spot, Spot];
        const quick = gone > 0 && apart(from, by) > SHY.moves * gone;
        const hand = quick && passes(flock, from, by, within(SHY.close, wide));
        if (hand) startle(flock, clock, hand, bearing(from, by));
      }
      party.cues = [];
      for (let i = 1; i <= steps; i++) {
        now.clock = clock - gone + i * now.dt;
        run(party, now);
      }
      now.clock = clock;

      // Always in this order: whoever is drawn after another is over them.
      for (const one of [feeder, child]) {
        if (one.gone) continue;
        added.push(personLook(party, one, clock, one === feeder ? LABELS.feeder : LABELS.child));
        if (sees(now.view, [one.x, one.y], SEEN)) fastest = Math.max(fastest, one.pace);
      }
      if (share <= 0) continue;
      cues.push(...party.cues);
      for (const [i, bird] of flock.birds.entries()) {
        // Spread over the flock, and the same ones while the map stands still.
        if (bird.mode === 'away' || (i * 0.618034) % 1 >= share) continue;
        added.push(birdLook(party, bird, now));
        if (sees(now.view, [bird.x, bird.y], SEEN))
          fastest = Math.max(fastest, Math.hypot(bird.vx, bird.vy));
      }
      if (flock.grains.length && zoom >= SHOWS.grain) touches.push(grainsOf(party, clock));
    }
    if (!added.length) return NOBODY;
    return {
      added,
      ...(touches.length && { touches }),
      ...(cues.length && { cues }),
      ...(fastest && { fastest }),
    };
  }

  /** Who feeds them at one more plaza in the view, or about to come into it. */
  private look(scene: WildScene) {
    const { bounds, read, clock } = scene;
    const [west, south, east, north] = bounds;
    const { to } = localMetricProjection([(west + east) / 2, (south + north) / 2]);
    const [right, up] = to([east, north]);
    const view = [-right, -up, right, up] as const;
    const near = this.plazas.all
      .filter(({ seed }) => !this.parties.has(seed))
      .filter(({ among }) => among.some((at) => sees(view, to(at), REACH)))
      .sort((a, b) => Math.hypot(...to(a.at)) - Math.hypot(...to(b.at)));
    // Another monument of theirs may have come with a tile, and be a plaza by itself.
    const isClear = (at: LngLat) =>
      [...this.parties.values()].every((party) => Math.hypot(...party.to(at)) > APART) &&
      !spoilt(at, scene);
    for (const plaza of near) {
      if (this.plazas.survey(plaza)) {
        // Enough for a frame: on with it in the next one, however new the view then is.
        this.looks = clock;
        if (clock <= this.fresh) this.fresh = clock + FRESH;
        return;
      }
      const at = this.plazas.roundOf(
        plaza,
        read,
        // All of it in view, or else about to be: a flock right beyond the edge is no use to anybody.
        (at) => sees(view, to(at), -ROUND.radius) && isClear(at),
        (at) => sees(view, to(at), BEYOND - 4) && isClear(at),
      );
      if (!at) continue;
      const settled = clock <= this.fresh || !sees(view, to(at), PLACE);
      this.begin(scene, plaza, at, settled);
      // If there is room for another, in the next frame.
      this.looks = clock;
      return;
    }
  }
  /** They are at it already, or on their way there. */
  private begin(scene: WildScene, plaza: Plaza, at: LngLat, settled: boolean) {
    const { clock, crowd, wide, tall, bounds } = scene;
    const party = meet(plaza, at, clock - (settled ? BEFORE : 0), crowd);
    this.parties.set(plaza.seed, party);
    const { to } = party;
    const now: Now = {
      ...{ clock, dt: 2 * STEP, room: roomOf(wide, tall), threats: bodies(party, wide) },
      view: [...to([bounds[0], bounds[1]]), ...to([bounds[2], bounds[3]])],
    };
    if (!settled) {
      dispersed(party);
      return keep(party, true, scene);
    }
    // They have been at it for a while, which nobody saw, so larger steps will do.
    for (let i = 1; i <= BEFORE / now.dt; i++) {
      now.clock = clock - BEFORE + i * now.dt;
      run(party, now);
    }
  }

  /** What the pigeons keep clear of in this frame. */
  private disturb(party: Party, { agents, cursor, wide }: WildScene, threats: Threat[]) {
    const { to, from } = party;
    threats.push(...bodies(party, wide));
    if (cursor) {
      const [reach, close] = [within(SHY.walk, wide), within(SHY.close, wide)];
      threats.push({ at: spotOf(to(cursor)), reach, close, flies: true });
    }
    const [west, south] = from([-8, -8]),
      [east, north] = from([8, 8]);
    for (const { kind, lng, lat } of agents) {
      if (lng < west || lng > east || lat < south || lat > north) continue;
      if (kind !== 'person' && kind !== 'dog') continue;
      const [reach, close] = WALKERS[kind];
      threats.push({ at: spotOf(to([lng, lat])), reach, close });
    }
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.parties.clear();
    this.poked = this.cursor = undefined;
    this.looks = -Infinity;
    this.fresh = Infinity;
  }
}

/** Whether a place, m from where the view is measured, is in it, or so close to it. */
const sees = (
  [west, south, east, north]: Now['view'],
  [x, y]: readonly [number, number],
  far: number,
) => x > west - far && x < east + far && y > south - far && y < north + far;
/** Whether the map shows somewhere else altogether all at once. */
const leapt = (from: WildScene['bounds'] | undefined, to: WildScene['bounds']) =>
  !!from && (from[0] > to[2] || from[2] < to[0] || from[1] > to[3] || from[3] < to[1]);

/** How far the view has moved, as a share of its size. */
const moved = (from: WildScene['bounds'], to: WildScene['bounds']) =>
  Math.max(
    ...[0, 1].map(
      (i) => Math.abs(to[i]! + to[i + 2]! - from[i]! - from[i + 2]!) / 2 / (to[i + 2]! - to[i]!),
    ),
  );

/** Where the way from one place to another goes right past one that is on the ground, if it does. */
function passes({ birds }: Flock, from: Spot, by: Spot, close: number): Spot | undefined {
  const [dx, dy] = [by.x - from.x, by.y - from.y];
  const long = dx * dx + dy * dy || 1;
  for (const bird of birds) {
    if (!stands(bird)) continue;
    const along = ((bird.x - from.x) * dx + (bird.y - from.y) * dy) / long;
    const share = Math.max(0, Math.min(1, along));
    const at = { x: from.x + dx * share, y: from.y + dy * share };
    if (apart(bird, at) < close) return at;
  }
  return undefined;
}
/** The two people, who are as large as they are on screen, wherever they go. */
function bodies({ feeder, child, does }: Party, wide: number): Threat[] {
  const body = Math.min(1.5, Math.max(1, 2.4 * wide + 0.45));
  const small = does === 'runs' ? 1.3 : 0.85 * body;
  return [
    ...(feeder.gone ? [] : [{ at: feeder, reach: body, close: 0.35 }]),
    ...(child.gone ? [] : [{ at: child, reach: small, close: 0.35 }]),
  ];
}
