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
/**
 * From so many little birds off in that time on, nobody could tell one from another: those that left
 * since the last look are one soft whirr, from where they are, as loud as if `full` of them are all
 * there is to it. So a flock that goes up as a wave is heard to go with it, look after look.
 */
const WAVE = { from: 10, full: 12, late: 0.14 } as const;
/** A bird that was heard isn't again for this long, s, however often it swerves. */
const GONE = 3;
/** A bird that leaves of its own accord, or in a gust, is in no such hurry. */
const CALM = 0.6;
/**
 * One that goes with a carabao flutters after it every few seconds, and those that feed in a field
 * hop about: a few light strokes, of one bird at a time, and it isn't heard again for longer, s. So
 * are those that bathe after the rain.
 */
const FLUTTER = { gain: 0.35, rate: 1.4, again: 8 } as const;
/** Birds not looked at for this long, s, may be anywhere by now. */
const STALE = 1;
/** `BirdPose.perched` (the renderer's life/birds.ts). */
const PERCHED = 2;
/** Nothing quieter than this is worth a voice. */
const FAINT = 0.004;

const isLittle = ({ species }: { species: Species }) => WINGS[species].name === 'wingsSmall';

type Bird = { perched: boolean; flees: boolean; heard: number };
type Leaver = { species: Species; flees: boolean; flutters: boolean; near: number; pan: number };

/**
 * The birds that fly off, told by what each did a look at the map ago: from a branch or the ground,
 * whatever the reason, and in the air when they swerve out of the pointer's way.
 */
export class Flights {
  private known = new Map<number, Bird>();
  private looked = -Infinity;
  private recent: number[] = [];
  /** How many little birds left at each look of late, s, and when one last only fluttered. */
  private rising: { at: number; count: number }[] = [];
  private fluttered = -Infinity;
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
    const wave = this.wave(off, loud, now);
    if (wave) out.push(wave);
    const single = wave ? off.filter((bird) => !isLittle(bird)) : off;
    for (const { species, flees, flutters, near, pan } of single.slice(
      0,
      FLOCK - this.recent.length,
    )) {
      const { name, rate } = WINGS[species];
      if (flutters && now - this.fluttered < FLOCK_GAP) continue;
      const effort = flutters ? FLUTTER.gain : flees ? 1 : CALM;
      const gain = SHOT_GAIN[name] * loud * fade(near) * effort;
      if (gain < FAINT) continue;
      if (flutters) this.fluttered = now;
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

  /** The one sound of all the little birds that are off since the last look, if it takes that many. */
  private wave(off: readonly Leaver[], loud: number, now: number): Takeoff | undefined {
    const little = off.filter(isLittle);
    this.rising = this.rising.filter(({ at }) => now - at < FLOCK_GAP);
    this.rising.push({ at: now, count: little.length });
    if (!little.length) return;
    const lately = this.rising.reduce((sum, { count }) => sum + count, 0);
    // Also when as many as can be told apart have just been heard, or the rest would go in silence.
    if (lately < WAVE.from && this.recent.length < FLOCK) return;
    // They add up as powers do, and are heard from where most of it comes from.
    let [power, pan, near] = [0, 0, 0];
    for (const bird of little) {
      const part = (fade(bird.near) * (bird.flees ? 1 : CALM)) ** 2;
      power += part;
      pan += part * bird.pan;
      near += part * bird.near;
    }
    const name = 'wingsFlock';
    const gain = SHOT_GAIN[name] * loud * Math.sqrt(Math.min(1, power / WAVE.full));
    if (gain < FAINT) return;
    return {
      name,
      // Looks come evenly, and wings don't.
      delay: WAVE.late * Math.random(),
      rate: 0.93 + 0.14 * Math.random(),
      level: { gain, pan: pan / power, near: near / power },
    };
  }

  /** The birds that are off, the nearest first, after all of them are looked at again. */
  private leaving(s: Surroundings, now: number): Leaver[] {
    const seen = now - this.looked <= STALE;
    if (!seen) this.known.clear();
    this.looked = now;
    const known = new Map<number, Bird>();
    const off: Leaver[] = [];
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
      // Those that leave their tree by themselves are heard by a few of them (wild.ts). Whoever turns
      // up with its wings beating hard comes out of the leaves, where the rain had them hide.
      const leaves =
        species === 'bat'
          ? seen && flees
          : last
            ? !perched && (last.perched || (flees && !last.flees))
            : seen && flees && !!bird.flutters;
      const flutters = !flees && !!(agent.fieldLabel || bird.flutters);
      if (leaves && now - heard > (flutters ? FLUTTER.again : GONE)) {
        heard = now;
        const from = hearFrom(s, agent, true);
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
