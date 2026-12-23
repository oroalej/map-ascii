import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN, type Level } from './mix';
import type { ShotName } from './synth';
import { closeness, fade, hearFrom, nearness } from './view';

type Species = NonNullable<SoundingAgent['bird']>['species'];
/** The wings of one bird that is off, or its cry, `delay` seconds from now. */
export type Takeoff = { name: ShotName; delay: number; rate: number; level: Level };

/** Each species' wings: the larger the bird, the slower they beat. */
export const WINGS: Record<Species, { name: ShotName; rate: number }> = {
  maya: { name: 'wingsSmall', rate: 1 },
  swallow: { name: 'wingsSmall', rate: 0.9 },
  bat: { name: 'wingsSmall', rate: 0.7 },
  pigeon: { name: 'wingsPigeon', rate: 1 },
  duck: { name: 'wingsBroad', rate: 1.35 },
  egret: { name: 'wingsBroad', rate: 1 },
};
/** Who scolds whoever scared them, how often and how long after the last one, s. */
const CRIES: Partial<Record<Species, ShotName>> = { maya: 'chirp', swallow: 'twitter' };
const CRY_SHARE = 0.6;
const CRY_GAP = 5;

/** So many birds are heard one by one, the nearest, and as many more only this much later, s. */
const FLOCK = 5;
const FLOCK_GAP = 1.2;
/** A bird that was heard isn't again for this long, s, however often it swerves. */
const GONE = 3;
/** Whoever points at a bird hears it, off to the side too, as if it were at least this close. */
const POINTED = 0.65;
/** A bird that leaves of its own accord, or in a gust, is in no such hurry. */
const CALM = 0.6;
/** Birds not looked at for this long, s, may be anywhere by now. */
const STALE = 1;
/** `BirdPose.perched` (the renderer's life/birds.ts). */
const PERCHED = 2;

type Bird = { perched: boolean; flees: boolean; heard: number };

/**
 * The birds that fly off, told by what each did a look at the map ago: from a branch or the ground,
 * whatever the reason, and in the air when they swerve out of the pointer's way.
 */
export class Flights {
  private known = new Map<number, Bird>();
  private looked = -Infinity;
  private recent: number[] = [];
  private cried = -Infinity;

  /** Who is off since the last look, at `now` (s). Whoever `answered` a click has cried already. */
  step(s: Surroundings, now: number, answered?: { has(id: number): boolean }): Takeoff[] {
    const off = this.leaving(s, now);
    this.recent = this.recent.filter((at) => now - at < FLOCK_GAP);
    const loud = nearness(s.zoom);
    const out: Takeoff[] = [];
    for (const { species, flees, near, pan } of off.slice(0, FLOCK - this.recent.length)) {
      const { name, rate } = WINGS[species];
      const gain = SHOT_GAIN[name] * loud * fade(near) * (flees ? 1 : CALM);
      if (gain < 0.004) continue;
      out.push({
        name,
        // One after another, as they go.
        delay: out.length && 0.05 * (out.length + Math.random()),
        rate: rate * (0.92 + 0.16 * Math.random()),
        level: { gain: gain * (0.7 + 0.3 * Math.random()), pan, near },
      });
      this.recent.push(now);
    }
    const scared = out.length
      ? off.find(({ species, flees }) => flees && CRIES[species])
      : undefined;
    if (!scared || now - this.cried < CRY_GAP || off.some(({ id }) => answered?.has(id)))
      return out;
    this.cried = now;
    const name = CRIES[scared.species]!;
    const { near, pan } = scared;
    if (Math.random() < CRY_SHARE)
      out.push({
        name,
        delay: 0.1 + 0.25 * Math.random(),
        rate: 1.05 + 0.1 * Math.random(),
        level: { gain: SHOT_GAIN[name] * loud * fade(near), pan, near },
      });
    return out;
  }

  /** The birds that are off, the nearest first, after all of them are looked at again. */
  private leaving(s: Surroundings, now: number) {
    if (now - this.looked > STALE) this.known.clear();
    this.looked = now;
    const known = new Map<number, Bird>();
    const off = [];
    for (const agent of s.agents) {
      const { kind, bird } = agent;
      const id = agent.inspectionId ?? agent.drawSeed;
      if (kind !== 'bird' || !bird || id === undefined) continue;
      const { species } = bird;
      const last = this.known.get(id);
      const perched = bird.pose === PERCHED;
      const flees = !!bird.flees;
      let heard = last?.heard ?? -Infinity;
      const leaves = !!last && !perched && (last.perched || (flees && !last.flees));
      if (leaves && now - heard > GONE) {
        heard = now;
        const from = hearFrom(s, agent);
        const close = closeness(from, carryOf(WINGS[species].name));
        const near = flees ? Math.max(close, POINTED) : close;
        off.push({ id, species, flees, near, pan: 0.7 * from.pan });
      }
      known.set(id, { perched, flees, heard });
    }
    this.known = known;
    return off.sort((a, b) => b.near - a.near);
  }
}
