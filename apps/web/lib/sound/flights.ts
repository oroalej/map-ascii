import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN, type Level } from './mix';
import type { ShotName } from './synth';
import { atHand, closeness, fade, hearFrom, nearness } from './view';

type Species = NonNullable<SoundingAgent['bird']>['species'];
/** The wings of one bird that is off, or its cry, `delay` seconds from now. */
export type Takeoff = { name: ShotName; delay: number; rate: number; level: Level };

/** Each species' wings: the larger the bird, the slower they beat. */
export const WINGS: Record<Species, { name: ShotName; rate: number }> = {
  maya: { name: 'wingsSmall', rate: 1 },
  swallow: { name: 'wingsSmall', rate: 0.9 },
  bat: { name: 'batFlurry', rate: 1 },
  pigeon: { name: 'wingsPigeon', rate: 1 },
  duck: { name: 'wingsBroad', rate: 1.35 },
  egret: { name: 'wingsBroad', rate: 1 },
};
/** Who scolds whoever scared them, how often and how long after the last one, s. */
const CRIES: Partial<Record<Species, { name: ShotName; share: number }>> = {
  maya: { name: 'chirp', share: 0.6 },
  swallow: { name: 'twitter', share: 0.6 },
  egret: { name: 'egretCroak', share: 0.35 },
  bat: { name: 'batScold', share: 0.8 },
};
const CRY_GAP = 5;
/** The answer to a click may come this long after its birds are off, s. */
const ANSWER_WITHIN = 1;

/** So many birds are heard one by one, the nearest, and as many more only this much later, s. */
const FLOCK = 5;
const FLOCK_GAP = 1.2;
/** A bird that was heard isn't again for this long, s, however often it swerves. */
const GONE = 3;
/** A bird that leaves of its own accord, or in a gust, is in no such hurry. */
const CALM = 0.6;
/**
 * One that goes with a carabao flutters after it every few seconds: a few light strokes, and it isn't
 * heard again for longer, s.
 */
const FLUTTER = { gain: 0.35, rate: 1.4, again: 8 } as const;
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
  /** When one of them last might have cried, and when one did, s. */
  private cried = -Infinity;
  private heard = -Infinity;

  /**
   * Whether a bird that is clicked at `now` (s) answers. If so it cries for its whole flock, and
   * otherwise one of them has just done so.
   */
  answers(now: number) {
    if (now - this.heard < ANSWER_WITHIN) return false;
    this.cried = now;
    return true;
  }

  /** Who is off since the last look, at `now` (s). */
  step(s: Surroundings, now: number): Takeoff[] {
    const off = this.leaving(s, now);
    this.recent = this.recent.filter((at) => now - at < FLOCK_GAP);
    const loud = nearness(s.zoom);
    const out: Takeoff[] = [];
    for (const { species, flees, flutters, near, pan } of off.slice(
      0,
      FLOCK - this.recent.length,
    )) {
      const { name, rate } = WINGS[species];
      const effort = flutters ? FLUTTER.gain : flees ? 1 : CALM;
      const gain = SHOT_GAIN[name] * loud * fade(near) * effort;
      if (gain < 0.004) continue;
      out.push({
        name,
        // One after another, as they go.
        delay: out.length && 0.05 * (out.length + Math.random()),
        rate: rate * (flutters ? FLUTTER.rate : 1) * (0.92 + 0.16 * Math.random()),
        level: { gain: gain * (0.7 + 0.3 * Math.random()), pan, near },
      });
      this.recent.push(now);
    }
    const scared = out.length
      ? off.find(({ species, flees }) => flees && CRIES[species])
      : undefined;
    if (!scared || now - this.cried < CRY_GAP) return out;
    this.cried = now;
    const { name, share } = CRIES[scared.species]!;
    const { near, pan } = scared;
    if (Math.random() < share) {
      this.heard = now;
      out.push({
        name,
        delay: 0.1 + 0.25 * Math.random(),
        rate: 1.05 + 0.1 * Math.random(),
        level: { gain: SHOT_GAIN[name] * loud * fade(near), pan, near },
      });
    }
    return out;
  }

  /** The birds that are off, the nearest first, after all of them are looked at again. */
  private leaving(s: Surroundings, now: number) {
    const seen = now - this.looked <= STALE;
    if (!seen) this.known.clear();
    this.looked = now;
    const known = new Map<number, Bird>();
    const off = [];
    for (const agent of s.agents) {
      const { kind, bird, rider } = agent;
      // An egret on a carabao's back sits there until it is one of the birds.
      if (rider) {
        const { heard = -Infinity } = this.known.get(rider.drawSeed) ?? {};
        known.set(rider.drawSeed, { perched: true, flees: false, heard });
      }
      const id = agent.inspectionId ?? agent.drawSeed;
      // The flock at sunset is heard as one (wild.ts `Swarms`), not one by one.
      if (kind !== 'bird' || !bird || bird.mark || id === undefined) continue;
      const { species } = bird;
      const last = this.known.get(id);
      const perched = bird.pose === PERCHED;
      const flees = !!bird.flees;
      let heard = last?.heard ?? -Infinity;
      // A bat is never gone: it dodges for as long as it is shooed, and may do so as it comes into view.
      // Those that leave their tree by themselves are heard by a few of them (wild.ts).
      const leaves =
        species === 'bat'
          ? seen && flees
          : !!last && !perched && (last.perched || (flees && !last.flees));
      const flutters = !flees && !!agent.fieldLabel;
      if (leaves && now - heard > (flutters ? FLUTTER.again : GONE)) {
        heard = now;
        const from = hearFrom(s, agent);
        // Whoever points at a bird hears it, off to the side too.
        const near = (flees ? atHand : closeness)(from, carryOf(WINGS[species].name));
        off.push({ species, flees, flutters, near, pan: 0.7 * from.pan });
      }
      known.set(id, { perched, flees, heard });
    }
    this.known = known;
    return off.sort((a, b) => b.near - a.near);
  }
}
