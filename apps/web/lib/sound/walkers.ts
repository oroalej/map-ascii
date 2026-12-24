import type { SoundingAgent, Surroundings, Underfoot } from '@atlas/renderer';
import { airOf, habit } from './air';
import { carryOf } from './carry';
import { built, SHOT_GAIN, type Level, type LocalSounds } from './mix';
import type { ShotName } from './synth';
import { FEET, SHOES } from './takes';
import { clamp, closeness, fade, hearFrom, metersBetween, ramp } from './view';
import { above, beside, wades } from './wading';

/** One footfall: which take, and how many seconds from now. */
export type Footfall = { name: StepName; take: number; delay: number; rate: number; level: Level };
type StepName = Extract<ShotName, `step${string}`>;

/** How many of the nearest walkers are heard, each on their own. */
const PAIRS = 2;
/** Soft soles: no footfall stands out from the street. */
const SOFT = 0.4;
/** Slower than this, m/s, they are standing or shifting about. */
const STANDING = 0.3;
/** How far a step takes someone, m, as they are drawn (`PEOPLE.stride` in life/config.ts). */
const STRIDE_M = 0.7;
/** Footfalls are set this far ahead, in seconds, so that a late tick doesn't break the pace. */
const AHEAD = 0.2;

/** Someone on foot, followed from one tick to the next. */
type Walker = {
  lng: number;
  lat: number;
  /** When they were last looked at, s, and how fast they went, m/s. */
  at: number;
  speed: number;
  /** When their next foot lands, s. */
  next: number;
  foot: number;
};

/** The sound of the ground underfoot; `depth`: how deep the flood stands on a street there, m, and whether it has left mud. */
export function stepOn(
  { cls, street }: Underfoot,
  s: Surroundings,
  depth = 0,
  muddy = false,
): StepName {
  if (wades(cls, depth)) return 'stepWade';
  const wet = s.wet > 0.4;
  const soil = wet ? 'stepMud' : 'stepEarth';
  // It lies over whatever is there, and is only dust once the streets have dried.
  if (muddy && !above(cls)) return soil;
  const hard = (name: StepName) => (wet ? 'stepWet' : name);
  switch (cls) {
    case 'road_major':
    case 'road_mid':
    case 'road_minor':
    case 'parking':
      return hard('stepAsphalt');
    // A sidewalk, or in town a paved walk; elsewhere a gravel path.
    case 'path':
      return street || built(s) > 0.3 ? hard('stepConcrete') : 'stepGravel';
    // Most are basketball courts.
    case 'pitch':
      return hard('stepConcrete');
    case 'rail':
      return 'stepGravel';
    case 'grass':
    case 'park':
    case 'shrubs':
    case 'planting':
      return 'stepGrass';
    case 'river_bed':
      return 'stepMud';
    case 'farmland':
      return wet ? 'stepMud' : 'stepGrass';
    // Wet litter no longer crackles.
    case 'trees':
    case 'tree_crown':
      return wet ? 'stepGrass' : 'stepLeaves';
    // A footbridge or a landing.
    case 'building_woodwork':
    case 'water_river':
    case 'water_area':
    case 'water_sea':
    case 'water_stream':
      return 'stepWood';
    // Bare ground, and beside a street its sidewalk.
    case undefined:
    case 'terrain':
      return street ? hard('stepConcrete') : soil;
    // Plazas, and the floors of churches, markets and stations.
    default:
      return 'stepTile';
  }
}

/** A stable share (0-1) of someone, by who they are. */
const trait = (id: string, salt: number) => {
  let hash = salt;
  for (let i = 0; i < id.length; i++) hash = Math.imul(hash ^ id.charCodeAt(i), 0x01000193);
  return ((hash ^ (hash >>> 15)) >>> 0) / 4294967296;
};
type Look = NonNullable<SoundingAgent['people']>[number];
/** Most are in slippers, the others in sneakers, like whoever is off to work, or at it on the street. */
const shoesOf = (id: string, { kind, figure }: Look): (typeof SHOES)[number] => {
  if (kind === 'worker' || kind === 'crew') return 'sneakers';
  return trait(id, 7) < (kind === 'elder' || figure === 'child' ? 0.85 : 0.7)
    ? 'slippers'
    : 'sneakers';
};

/**
 * The footsteps of the walkers nearest to the visitor: each at the pace they are seen to go, in
 * their own shoes, on the ground that is under them.
 */
export class Walkers {
  private known = new Map<string, Walker>();

  /** The feet that land in the `seconds` after `now` (s) that weren't told of yet. */
  step(s: Surroundings, now: number, seconds: number, local: LocalSounds = {}): Footfall[] {
    const loud = ramp(17, 19.5, s.zoom);
    const near = loud > 0 ? this.nearest(s, now) : [];
    if (!near.length) return [];
    const usual = loud * habit('steps', airOf(s, local));
    const until = now + seconds + AHEAD;
    const out: Footfall[] = [];
    for (const { id, look, agent, walker, close, pan } of near) {
      const child = look.figure === 'child';
      const pace = clamp(walker.speed / STRIDE_M, 1, 3);
      // They come into earshot in mid-stride.
      if (walker.next < now) walker.next = now + trait(id, 11) / pace;
      if (walker.next >= until) continue;
      const { lng, lat } = agent;
      const under = s.underfoot(lng, lat);
      if (!under) continue;
      const name = stepOn(under, s, s.flooded(lng, lat), s.muddy(lng, lat, beside(under.cls)));
      const shoes = SHOES.indexOf(shoesOf(id, look));
      for (; walker.next < until; walker.next += (0.96 + 0.08 * Math.random()) / pace) {
        walker.foot = (walker.foot + 1) % FEET;
        out.push({
          name,
          take: shoes * FEET + walker.foot,
          delay: walker.next - now,
          rate: (child ? 1.2 : 0.93 + 0.14 * trait(id, 13)) * (0.98 + 0.04 * Math.random()),
          level: {
            gain:
              SOFT *
              SHOT_GAIN[name] *
              clamp(usual) *
              fade(close) *
              (child ? 0.6 : 1) *
              (0.75 + 0.25 * Math.random()),
            pan: 0.7 * pan,
            near: close,
          },
        });
      }
    }
    return out;
  }

  /** The nearest who are walking, after everyone within earshot is looked at again. */
  private nearest(s: Surroundings, now: number) {
    const known = new Map<string, Walker>();
    const walking = [];
    for (const agent of s.agents) {
      if (agent.kind !== 'person' || agent.prop || agent.event || agent.aboard) continue;
      const who = agent.inspectionId ?? agent.drawSeed;
      if (who === undefined || !agent.people) continue;
      const from = hearFrom(s, agent);
      const close = closeness(from, carryOf('steps'));
      if (close <= 0) continue;
      for (const [i, look] of agent.people.entries()) {
        const id = `${who}/${i}`;
        const last = this.known.get(id);
        const walker = last ?? { ...agent, at: now, speed: 0, next: 0, foot: i % FEET };
        const since = now - walker.at;
        if (since > 0) {
          const speed = metersBetween(walker, agent) / since;
          // Someone who was moved to another place didn't run there.
          walker.speed += 0.5 * ((speed < 6 ? speed : 0) - walker.speed);
        }
        walker.lng = agent.lng;
        walker.lat = agent.lat;
        walker.at = now;
        known.set(id, walker);
        if (walker.speed > STANDING)
          walking.push({ id, look, agent, walker, close, pan: from.pan });
      }
    }
    this.known = known;
    return walking.sort((a, b) => b.close - a.close).slice(0, PAIRS);
  }
}
