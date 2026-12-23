/**
 * Pigeons at the plaza (SPEC.md §4 "Wildlife"): somebody throws feed, and the flock closes in on it,
 * until a child runs through and all of them go up and round and come down again (flock.ts). Where
 * that is goes by the plaza (plazas.ts), and who is there by pigeon-party.ts; whoever comes by finds
 * it going on.
 */
import { localMetricProjection } from '@atlas/shared';
import type { VisibleAgent } from '../life/simulate';
import type { LiveTouch } from '../touch/touches';
import { HOP } from './flock';
import { apart, bearing, spotOf, stands, type Now, type Threat } from './flock-birds';
import { FLY, startle } from './flock-flight';
import { birdLook, grainsOf, LABELS, personLook } from './pigeon-look';
import { BEFORE, keep, meet, run, type Party } from './pigeon-party';
import { Plazas, suits } from './plazas';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';

/** How many flocks there are at a time, and how often somebody looks for another, s. */
const MOST = 2,
  LOOKS = 1;
/** Up to how many meters a character the pigeons show, what is thrown to them, and the people. */
const FAR = { birds: 1.1, grain: 0.8, people: 2 } as const;
/** From when until when they come, minutes past midnight, and when the last go home. */
const HOURS = { from: 6 * 60, to: 17 * 60 + 15, home: 18 * 60 } as const;
/** Down to how high a sun, degrees, and up to how hard a rain, 0-1, they stay, and come. */
const FAIR = { stay: [0, 0.25], come: [3, 0.1] } as const;
/** Somebody who walks through, and a dog: how far off pigeons step aside, m, and flutter. */
const WALKERS = { person: [1.2, 0.6], dog: [2, 1.1] } as const;
/**
 * How close the cursor may come before they walk off, m and characters, and before one takes off; and
 * from how far away a click sends all of them up, m and characters.
 */
const SHY = { walk: [1.5, 1.6], close: [0.55, 0.8], click: [3, 2.5] } as const;
/**
 * The room a pigeon puts up with over the food: what it takes up on screen, characters across and down
 * up to so many meters a character, and m at least and at most.
 */
const ROOM = { sizes: [[0.34, 3.2, 1.8], [0.55, 1.95, 1.1], [9, 1.05, 0.9]], least: 0.45, most: 1.15 } as const; // prettier-ignore
/** So far out of the view, m, the place is forgotten, and until then it goes on. */
const BEYOND = 22;
/** A frame is taken in steps of so many s; after so long without one everybody starts afresh. */
const STEP = 0.05,
  GAP = 5;
/** A clock that jumps by more minutes than this shows another day. */
const JUMP = 20;

const within = ([meters, characters]: readonly [number, number], wide: number) =>
  Math.max(meters, characters * wide);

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
  /** When to look for others again, s. */
  private looks = -Infinity;
  private poked: LngLat | undefined;

  update(scene: WildScene): Wild {
    const { clock, wide, tall, minutes, rain, sunAltitude, bounds, read } = scene;
    const { parties, poked } = this;
    const gone = clock - this.clock;
    const jumps = Math.abs(minutes - this.minutes) > JUMP;
    this.clock = clock;
    this.minutes = minutes;
    this.poked = undefined;
    if (gone < 0 || gone > GAP || jumps) this.clear();
    if (wide > FAR.people) {
      parties.clear();
      return NOBODY;
    }
    const comes = sunAltitude > FAIR.come[0] && rain < FAIR.come[1] && minutes >= HOURS.from && minutes < HOURS.to; // prettier-ignore
    const stays = sunAltitude > FAIR.stay[0] && rain < FAIR.stay[1] && minutes < HOURS.home;
    this.plazas.update(scene.tiles);
    if (comes && parties.size < MOST && (read !== this.read || clock >= this.looks)) {
      this.looks = clock + LOOKS;
      this.look(scene);
    }
    if (!parties.size) return NOBODY;

    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    let fastest = 0;
    const steps = gone < 0 || gone > GAP ? 0 : Math.ceil(gone / STEP);
    for (const [seed, party] of parties) {
      const { flock, feeder, child, to } = party;
      const threats: Threat[] = [];
      const now: Now = {
        clock,
        dt: gone / steps,
        room: roomOf(wide, tall),
        threats,
        view: [...to([bounds[0], bounds[1]]), ...to([bounds[2], bounds[3]])],
      };
      const [west, south, east, north] = now.view;
      if (west > BEYOND || south > BEYOND || east < -BEYOND || north < -BEYOND) {
        parties.delete(seed);
        continue;
      }
      party.seen ||= west < 3 && south < 3 && east > -3 && north > -3;
      if (this.read !== read && !party.seen && !suits(party.at, read)) {
        // Just as it comes into view, it turns out to be somewhere nobody would stand.
        parties.delete(seed);
        continue;
      }
      // Those who are gone for good come back once it is fair again.
      keep(party, party.stays ? stays : comes, scene, now);
      this.disturb(party, scene, threats);
      const click = poked && spotOf(to(poked));
      const heard = within(SHY.click, wide);
      if (click && flock.birds.some((bird) => stands(bird) && apart(bird, click) < heard))
        startle(flock, clock, click, bearing(click, flock.middle));
      party.cues = [];
      for (let i = 1; i <= steps; i++) {
        now.clock = clock - gone + i * now.dt;
        run(party, now);
      }
      now.clock = clock;

      // Always in this order: whoever is drawn after another is over them.
      if (!feeder.gone) added.push(personLook(party, feeder, clock, LABELS.feeder));
      if (!child.gone) added.push(personLook(party, child, clock, LABELS.child));
      if (wide > FAR.birds) continue;
      cues.push(...party.cues);
      for (const bird of flock.birds) {
        if (bird.mode === 'away') continue;
        added.push(birdLook(party, bird, now));
        if (bird.mode !== 'ground')
          fastest = Math.max(fastest, stands(bird) ? HOP.speed : FLY.most);
      }
      if (flock.grains.length && wide <= FAR.grain) touches.push(grainsOf(party, clock));
    }
    this.read = read;
    if (!added.length) return NOBODY;
    return {
      added,
      ...(touches.length && { touches }),
      ...(cues.length && { cues }),
      ...(fastest && { fastest }),
    };
  }

  /** Who begins to feed them somewhere that is about to come into view. */
  private look({ bounds, read, clock, crowd, wide, tall }: WildScene) {
    const [west, south, east, north] = bounds;
    const middle: LngLat = [(west + east) / 2, (south + north) / 2];
    const { to } = localMetricProjection([...middle]);
    const [right, up] = to([east, north]);
    const near = this.plazas.all
      .filter(({ seed }) => !this.parties.has(seed))
      .map((plaza) => ({ plaza, at: to(plaza.at) }))
      // Its round is up to so much further on than the monument.
      .filter(({ at }) => Math.abs(at[0]) < right + 45 && Math.abs(at[1]) < up + 45)
      .sort((a, b) => Math.hypot(...a.at) - Math.hypot(...b.at));
    for (const { plaza } of near) {
      const at = this.plazas.roundOf(plaza, read);
      if (!at) continue;
      const [x, y] = to(at);
      if (Math.abs(x) > right + BEYOND - 4 || Math.abs(y) > up + BEYOND - 4) continue;
      const party = meet(plaza, at, clock - BEFORE, crowd);
      this.parties.set(plaza.seed, party);
      // They have been at it for a while, which nobody saw, so larger steps will do.
      const dt = 2 * STEP;
      const now: Now = {
        ...{ clock, dt, room: roomOf(wide, tall) },
        ...{ threats: bodies(party, wide), view: [0, 0, 0, 0] },
      };
      for (let i = 1; i <= BEFORE / dt; i++) {
        now.clock = clock - BEFORE + i * dt;
        run(party, now);
      }
      if (this.parties.size >= MOST) return;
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
    this.poked = undefined;
    this.looks = -Infinity;
  }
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
