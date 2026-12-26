import type { Surroundings, WildCue } from '@atlas/renderer';
import { carryOf } from './carry';
import { SHOT_GAIN, swarming, type Level } from './mix';
import type { ShotName } from './synth';
import { atHand, clamp, closeness, fade, hearFrom, nearness, ramp } from './view';

/**
 * One sound of one animal or worker (crews.ts), now or `delay` seconds from now; `who` always has the
 * same take of it.
 */
export type Cry = { name: ShotName; rate: number; level: Level; who?: number; delay?: number };

/** So few croaks, or landings, are heard at a time, s, unless a nearer frog joins in. */
const FEW = 2;
const AT_A_TIME = 0.5;
/** This share of the frogs are little ones, which say "pip". */
const LITTLE = 0.28;
/** A frog that lands in the water is a small thing: a higher plop than a pebble's, and softer. */
const SMALL_PLOP = { rate: 1.4, gain: 0.5 } as const;
/** The visitor's cursor sent them off if it hushes at least this share of them. */
const SCARED = 0.02;
/** Nothing quieter than this is worth a voice. */
const FAINT = 0.004;
/** What a look tells is new only if the last one was no longer ago than this, s. */
const STALE = 1;

/** A stable share (0-1) of a frog, or a car, by which one it is. */
export const trait = (id: number, salt: number) => {
  let hash = Math.imul(Math.floor(id) ^ salt, 0x9e3779b1);
  hash = Math.imul(hash ^ (hash >>> 15), 0x85ebca6b);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
};

/** The voice a frog has for life: how big it is, and so its pitch and its way of croaking. */
export const frogVoice = (id: number) => {
  const little = trait(id, 1) < LITTLE;
  return {
    name: little ? 'frogPip' : 'frogCroak',
    rate: (little ? 0.88 : 0.86) + 0.32 * trait(id, 2),
    who: Math.floor(1000 * trait(id, 3)),
  } as const;
};

/** What is heard of something at a place just now, by how near that is; nothing that is too faint. */
export function heardAt(s: Surroundings, at: { lng: number; lat: number }, name: ShotName): Cry[] {
  const from = hearFrom(s, at);
  const near = closeness(from, carryOf(name));
  const gain = SHOT_GAIN[name] * nearness(s.zoom) * fade(near);
  const rate = 0.93 + 0.14 * Math.random();
  return gain > FAINT ? [{ name, rate, level: { gain, pan: 0.7 * from.pan, near } }] : [];
}

/** Tells which of the things that animals did in the last second or so are new. */
class Fresh {
  /** When the newest one so far began, on the clock they go by. */
  private last = -Infinity;
  /** Those begun since the last look; what was under way before it came into view isn't. */
  of<T extends { at: number }>(cues: readonly T[], known: boolean): readonly T[] {
    if (!cues.length) return cues;
    const { last } = this;
    // From what is there now, so that a clock that starts over is followed.
    this.last = Math.max(...cues.map(({ at }) => at));
    return known ? cues.filter(({ at }) => at > last) : [];
  }
}

/** Of what is done at once, the few nearest are heard. */
class Few {
  private recent: { near: number; at: number }[] = [];
  /** Whether one that is as `near` as that is heard, too: always, if the visitor `asked` for it. */
  admit(near: number, now: number, asked = false) {
    this.recent = this.recent.filter(({ at }) => now - at < AT_A_TIME);
    if (!asked) {
      if (this.recent.filter((other) => other.near >= near).length >= FEW) return false;
      if (this.recent.length >= 2 * FEW) return false;
    }
    this.recent.push({ near, at: now });
    return true;
  }
}

/** The frogs drawn after rain: each croak as it is seen, and where they land when they leap. */
export class Frogs {
  private looked = -Infinity;
  private croaks = new Fresh();
  private jumps = new Fresh();
  private croaking = new Few();
  private jumping = new Few();

  /** What they did since the last look, at `now` (s). */
  step(s: Surroundings, now: number): Cry[] {
    const known = now - this.looked < STALE;
    this.looked = now;
    const { calls, hops, hush } = s.frogs;
    const loud = nearness(s.zoom) * (0.85 + 0.15 * Math.random());
    const out: Cry[] = [];
    for (const cue of this.croaks.of(calls, known)) {
      const { name, rate, who } = frogVoice(cue.id);
      const from = hearFrom(s, cue);
      const near = closeness(from, carryOf(name));
      const gain = SHOT_GAIN[name] * loud * fade(near);
      if (gain < FAINT || !this.croaking.admit(near, now)) continue;
      out.push({
        ...{ name, who },
        rate: rate * (0.98 + 0.04 * Math.random()),
        level: { gain, pan: 0.7 * from.pan, near },
      });
    }
    for (const { wet, ...cue } of this.jumps.of(hops, known)) {
      const name = wet ? 'plop' : 'frogHop';
      const from = hearFrom(s, cue);
      // Whoever sends them off hears them go, off to the side too.
      const near = (hush > SCARED ? atHand : closeness)(from, carryOf(name));
      const small = wet ? SMALL_PLOP : { rate: 1, gain: 1 };
      const gain = SHOT_GAIN[name] * small.gain * loud * fade(near);
      if (gain < FAINT || !this.jumping.admit(near, now)) continue;
      out.push({
        name,
        rate: small.rate * (0.9 + 0.2 * trait(cue.id, 2)),
        level: { gain, pan: 0.7 * from.pan, near },
      });
    }
    return out;
  }
}

/** A field that was hushed takes this long to find its voice again, s, once nobody is close. */
const FINDS_VOICE = 8;
/** How far the cursor has hushed a field of frogs, 0-1: at once, and back only slowly. */
export class Hush {
  private level = 0;
  private looked = -Infinity;
  step(hush: number, now: number) {
    this.level = Math.max(hush, this.level - (now - this.looked) / FINDS_VOICE);
    this.looked = now;
    return this.level;
  }
}

/** Bats are heard from this zoom on, and as loud as they get at the other. */
const BATS_FROM = [17.4, 19] as const;
/** One of so many nearest flits by, and it is that long until another does, s. */
const NEAREST = 3;
const FLIT_GAP = [1.3, 3.6] as const;
/** The same for the squeak of one of them. */
const SQUEAK_GAP = [9, 24] as const;

export const within = ([from, to]: readonly [number, number]) => from + (to - from) * Math.random();

type CueSound = {
  name: ShotName;
  rate: readonly [number, number];
  gain?: number;
  /** How loud it is beside that where it is a `calm` one. */
  calm?: number;
  /** The visitor did it, and hears it wherever it is on the screen (view.ts `atHand`). */
  hand?: true;
  /** The zooms at which it begins to be heard and is at its loudest; else as anything is (`nearness`). */
  from?: readonly [number, number];
};
/** What wheels do is heard from as close by as footsteps are (walkers.ts). */
const STREETS_FROM = [17, 19.5] as const;
/**
 * What everything else that lives by the water, in the plaza and in the fields sounds like, as it
 * happens (`AtlasEventMap.cue`): how low or high, and how loud beside the sound's usual 1.
 */
const CUES: Readonly<Record<WildCue['kind'], CueSound>> = {
  flop: { name: 'wallow', rate: [0.9, 1.06] },
  snort: { name: 'snort', rate: [0.9, 1.1] },
  net: { name: 'castNet', rate: [0.92, 1.08] },
  haul: { name: 'haul', rate: [0.92, 1.1] },
  // A little thing beside a pebble, whose plop it is.
  fish: { name: 'plop', rate: [1.35, 1.6], gain: 0.5 },
  lap: { name: 'lap', rate: [0.9, 1.1] },
  creak: { name: 'bamboo', rate: [0.86, 1.08] },
  // A surge of a creek or a river in flood that breaks on its bank: a boat's, lower and louder.
  torrent: { name: 'lap', rate: [0.6, 0.75], gain: 1.5 },
  // Earth that slides into the water: a carabao that lets itself fall in, heavier still.
  slump: { name: 'wallow', rate: [0.6, 0.72], gain: 1.3 },
  // Lower than rice on open ground, or a handful every few seconds would be a hiss.
  grain: { name: 'grains', rate: [0.68, 0.8], gain: 0.45 },
  coo: { name: 'coo', rate: [0.92, 1.08], gain: 0.7 },
  gate: { name: 'gate', rate: [0.94, 1.08] },
  squelch: { name: 'squelch', rate: [0.88, 1.12] },
  seedling: { name: 'seedling', rate: [0.9, 1.15] },
  sickle: { name: 'sickle', rate: [0.92, 1.1] },
  quacks: { name: 'quacks', rate: [0.95, 1.06], hand: true },
  sweep: { name: 'sweep', rate: [0.94, 1.06] },
  // A can's worth, not a bucket's.
  sprinkle: { name: 'pour', rate: [1.25, 1.45], gain: 0.4 },
  dustwhirl: { name: 'whoosh', rate: [0.55, 0.7], gain: 0.6 },
  puddle: { name: 'puddle', rate: [0.88, 1.08], from: STREETS_FROM },
  jolt: { name: 'jolt', rate: [0.88, 1.1], from: STREETS_FROM },
  // Two of them, one after the other: rubber and springs, lower and softer than a hole's.
  hump: { name: 'thump', rate: [0.62, 0.76], gain: 0.55 },
  // A slab of concrete on its edge: harder than a hump, and over sooner.
  joint: { name: 'thump', rate: [0.98, 1.16], gain: 0.4, from: STREETS_FROM },
  scatter: { name: 'scatter', rate: [0.9, 1.1], from: STREETS_FROM },
  // The same leaves, slower and softer: nobody drives through them.
  rustle: { name: 'scatter', rate: [0.72, 0.86], gain: 0.4, from: STREETS_FROM },
  gravel: { name: 'gravel', rate: [0.88, 1.08], from: STREETS_FROM },
  // A whole street of trees shaken at once: a shaken tree, long and low.
  shower: { name: 'shake', rate: [0.5, 0.6], from: [16.5, 18.5] },
  // Starlings, not swallows: harsher and lower, and all at once.
  roost: { name: 'twitter', rate: [0.6, 0.82], from: [16.8, 18.6] },
  startle: { name: 'wingsFlock', rate: [0.9, 1.05], hand: true },
  // Sparrows out of the trees: smaller wings, tree after tree.
  flush: { name: 'wingsFlock', rate: [1.12, 1.34], gain: 0.8 },
  spark: { name: 'arc', rate: [0.9, 1.15], gain: 1.6, hand: true },
  // Swallows side by side on a wire, a few at a time.
  wires: { name: 'twitter', rate: [0.98, 1.16], gain: 0.7, from: [18.2, 19.6] },
  bees: { name: 'bees', rate: [0.92, 1.1], from: [18.6, 20] },
  // A game under a roof: the ball on its floor, and those who watch when it goes in.
  dribble: { name: 'bounce', rate: [0.86, 0.98], gain: 0.55, from: [18.2, 19.4] },
  basket: { name: 'cheer', rate: [1.05, 1.2], gain: 0.5, from: [18, 19.2] },
  // On the golf course: the longer the club, the lower; a putt is `calm`, and only a tap.
  golfhit: { name: 'golfHit', rate: [0.9, 1.14], calm: 0.35, from: [17.6, 19.2] },
  golfcup: { name: 'golfCup', rate: [0.94, 1.08], from: [18.4, 19.8] },
  // At the hot springs somebody goes down the steps into a pool, not in a leap; and children laugh in it.
  dip: { name: 'splash', rate: [0.8, 1.05], calm: 0.4, from: [18, 19.6] },
  frolic: { name: 'kids', rate: [0.96, 1.08], calm: 0.6, from: [18, 19.6] },
  // At a garden's playground, a hinge that is dry, and those who play; and a small cheer in the maze.
  swing: { name: 'creak', rate: [1.55, 1.8], gain: 0.4, calm: 0.7, from: [18.4, 19.8] },
  giggle: { name: 'kids', rate: [0.96, 1.12], gain: 0.8, from: [17.8, 19.2] },
  found: { name: 'cheer', rate: [1.12, 1.26], gain: 0.4, from: [18, 19.4] },
  // An evening outside: glasses that meet, and a table that laughs.
  toast: { name: 'pots', rate: [1.4, 1.65], gain: 0.45, from: [18.2, 19.6] },
  merry: { name: 'laugh', rate: [0.94, 1.08], gain: 0.7, from: [18.2, 19.6] },
  // The mud of the rice fields, lower and slower than under a foot.
  mire: { name: 'squelch', rate: [0.62, 0.78], gain: 0.8, from: STREETS_FROM },
  lamp: { name: 'ballast', rate: [0.92, 1.08], gain: 1.2 },
  // From up on its post: softer than what goes by under it.
  jingle: { name: 'jingle', rate: [0.94, 1.06] },
  // Through a window: softer than a streetlight's under the visitor's own finger.
  lampswitch: { name: 'lampSwitch', rate: [0.86, 1.02], gain: 0.6 },
};
/** This share of the streetlights have no ballast that buzzes: only their switch is heard, a big one. */
const SNAPS = 0.5;
const SNAP: CueSound = { name: 'lampSwitch', rate: [0.7, 0.85] };
/**
 * Whoever makes these, another is heard only so long after the last one, s: flocks coo all the time,
 * at dusk whole streets light up, the waves of two boats may come ashore all along both banks, and a
 * gust bends clump after clump. Traffic goes over the same holes and leaves one after the other.
 */
const GAP: Partial<Record<ShotName, number>> = {
  coo: 5,
  splash: 0.7,
  kids: 8,
  ballast: 1.2,
  jingle: 1,
  lampSwitch: 1.2,
  lap: 4,
  bamboo: 2.5,
  puddle: 2,
  jolt: 4,
  scatter: 3,
  gravel: 4,
  shake: 1,
  twitter: 1.1,
  bees: 3,
  pots: 5,
  laugh: 7,
};

/** What wheels will do to the holes in sight: loaded before they get there, or it is heard too late. */
export const awaited = ({ agents }: Pick<Surroundings, 'agents'>): readonly ShotName[] =>
  agents.some(({ works }) => works?.kind === 'pothole') ? ['puddle', 'jolt'] : [];

/** One such sound at a time, or two; the rest are only seen. */
export class Cues {
  private few = new Few();
  private last = new Map<ShotName, number>();

  /** Whether the last of these is too short ago for another at `now` (s). */
  private waits(name: ShotName, now: number) {
    return now - (this.last.get(name) ?? -Infinity) < (GAP[name] ?? 0);
  }
  /** Whether the last of these is long enough ago for another at `now` (s), which then counts. */
  spaced(name: ShotName, now: number) {
    if (this.waits(name, now)) return false;
    if (GAP[name] !== undefined) this.last.set(name, now);
    return true;
  }

  hear(s: Surroundings, cue: WildCue, now: number): Cry | undefined {
    const snaps = cue.kind === 'lamp' && trait(cue.id, 5) < SNAPS;
    const {
      name,
      rate,
      gain: loud = 1,
      calm = 1,
      hand,
      from: zooms,
    } = snaps ? SNAP : CUES[cue.kind];
    const from = hearFrom(s, cue);
    const near = (cue.asked || hand ? atHand : closeness)(from, carryOf(name));
    const close = zooms ? ramp(...zooms, s.zoom) : nearness(s.zoom);
    const gain = SHOT_GAIN[name] * loud * (cue.calm ? calm : 1) * close * fade(near);
    // One that has to wait takes nobody's place among the few that are heard at once.
    if (gain < FAINT || this.waits(name, now) || !this.few.admit(near, now, cue.asked)) return;
    this.spaced(name, now);
    const pitch = rate[0] + (rate[1] - rate[0]) * trait(cue.id, 4);
    return {
      name,
      rate: pitch * (0.97 + 0.06 * Math.random()),
      level: { gain, pan: 0.7 * from.pan, near },
    };
  }
}

/** The bats close by: now and then the wings of one, however many there are, and rarely a squeak. */
export class Bats {
  /** When one may flit by again, and when one squeaks, s: not as soon as the first is near. */
  private flits = -Infinity;
  private squeaks: number | undefined;

  step(s: Surroundings, now: number): Cry[] {
    const loud = ramp(...BATS_FROM, s.zoom);
    if (loud <= 0 || now < Math.min(this.flits, this.squeaks ?? Infinity)) return [];
    const near = [];
    for (const agent of s.agents) {
      if (agent.bird?.species !== 'bat') continue;
      const from = hearFrom(s, agent, true);
      const close = closeness(from, carryOf('wingsBat'));
      if (close > 0) near.push({ near: close, pan: 0.7 * from.pan });
    }
    if (!near.length) {
      this.squeaks = undefined;
      return [];
    }
    this.squeaks ??= now + within(SQUEAK_GAP) / 2;
    const flits = now >= this.flits;
    if (flits) this.flits = now + within(FLIT_GAP);
    else this.squeaks = now + within(SQUEAK_GAP);
    const name = flits ? 'wingsBat' : 'batChirp';
    near.sort((a, b) => b.near - a.near);
    const bat = near[Math.floor(Math.random() * Math.min(NEAREST, near.length))]!;
    const gain = SHOT_GAIN[name] * loud * fade(bat.near);
    if (gain < FAINT) return [];
    return [{ name, rate: 0.92 + 0.16 * Math.random(), level: { ...bat, gain } }];
  }
}

/** So long after one of a flock twitters another does, s, and this softly: it is one of hundreds. */
const TWITTER = { gap: [5, 14], gain: 0.5 } as const;
/** Its halves rush off to either side of where it was split, this far. */
const HALVES = 0.35;

/**
 * The flock at sunset, on top of the rustle of all its wings (mix.ts): the rush of them as the cursor
 * splits it, and now and then a twitter.
 */
export class Swarms {
  private looked = -Infinity;
  private splits = new Fresh();
  /** When one of them twitters next, s: not as soon as the flock is near. */
  private twitters: number | undefined;

  step(s: Surroundings, now: number): Cry[] {
    const known = now - this.looked < STALE;
    this.looked = now;
    const out: Cry[] = [];
    const add = (name: ShotName, gain: number, near: number, pan: number) => {
      gain *= SHOT_GAIN[name] * fade(near);
      if (gain < FAINT) return;
      const level = { gain, near, pan: clamp(pan, -1, 1) };
      out.push({ name, rate: 0.94 + 0.12 * Math.random(), level });
    };
    const split = this.splits.of(
      s.swarms.flatMap((swarm) => (swarm.split ? { ...swarm.split, swarm } : [])),
      known,
    );
    for (const { swarm, ...at } of split) {
      const from = hearFrom(s, at);
      // Whoever shoos them hears it, off to the side too.
      const near = atHand(from, carryOf('flockRush'));
      for (const side of [-HALVES, HALVES])
        add('flockRush', swarming(swarm, s.zoom), near, 0.7 * from.pan + side);
    }
    const carry = carryOf('flock');
    const [heard] = s.swarms
      .filter(({ roosts }) => !roosts)
      .map((swarm) => ({ swarm, from: hearFrom(s, swarm, true) }))
      .filter(({ from }) => closeness(from, carry) > 0);
    if (!heard) this.twitters = undefined;
    else if (now >= (this.twitters ??= now + within(TWITTER.gap) / 2)) {
      this.twitters = now + within(TWITTER.gap);
      const { swarm, from } = heard;
      const pan = 0.7 * from.pan + within([-HALVES, HALVES]);
      add('twitter', TWITTER.gain * swarming(swarm, s.zoom), closeness(from, carry), pan);
    }
    return out;
  }
}
