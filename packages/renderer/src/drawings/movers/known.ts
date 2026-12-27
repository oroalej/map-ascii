/**
 * What is remembered of each agent from one frame to the next: how long they have stood there, which
 * way they were drawn. And what of them never changes.
 */
import { sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import type { Directing } from '../enforcers';
import { Wash } from '../wading';
import type { Pen } from './pen';

/** A slow walker takes this long to be seen to move, s. */
export const HALT = 0.6;

/** Whose an agent's own ways are: what it is known by, or else what it was made from. */
export const idOf = ({ inspectionId, drawSeed }: VisibleAgent) => inspectionId ?? drawSeed;

/**
 * How long each agent has stood where it is, s, so whoever waits can shift their weight and look
 * around, and what is parked or perched can stir. Without an id nobody idles.
 */
type Rest = {
  lng: number;
  lat: number;
  flap: number;
  /** Whether they have taken a step: who only sways never does. */
  steps?: boolean;
  since: number;
  frame: number;
};

const rests = new Map<number, Rest>();

export let frames = 0;

/**
 * Closer than this is standing still, degrees: about a hand. People also sway where they stand, and
 * a step gives away that they walk.
 */
const STILL = 1e-6,
  SWAY = 8e-6;

/** But who took a step and goes on at this pace, degrees/s (0.2 m/s), for so long, s, walks: slow steps take longer than a halt. */
const STROLL = { pace: 1.8e-6, after: 0.5 };

export function restOf(agent: VisibleAgent, time: number): number {
  const id = idOf(agent);
  if (id === undefined) return 0;
  const { lng, lat, kind, flap } = agent;
  let rest = rests.get(id);
  if (!rest) rests.set(id, (rest = { lng, lat, flap, since: time, frame: frames }));
  rest.frame = frames;
  const off = Math.abs(lng - rest.lng) + Math.abs(lat - rest.lat);
  const person = kind === 'person',
    stood = time - rest.since;
  if (person && flap !== rest.flap) rest.steps = true;
  const strolls = rest.steps && stood > STROLL.after && off > STROLL.pace * stood;
  // A clock set back starts over.
  if (stood < 0 || off > (person ? SWAY : STILL) || (person && (flap !== rest.flap || strolls))) {
    rest.lng = lng;
    rest.lat = lat;
    rest.flap = flap;
    rest.since = time;
  }
  return time - rest.since;
}

/** How each vehicle was drawn last: heading which of so many `ways`, and whether without its margin. */
export type Course = {
  ways: number;
  way: number;
  frame: number;
  bare?: boolean;
  /** Since when it has kept that, and since when it has been off it by enough to change, s. */
  since: number;
  off?: number;
};

const courses = new Map<number, Course>();

/**
 * How far past the half that parts two drawings a vehicle keeps the one it has, of a step it turns.
 * Its way is never quite steady, and it would flicker between the two.
 */
export const HOLD = 0.15;

/**
 * One that has kept its way for so long, s, and swings off it is passing somebody or changing lanes,
 * and soon back on it. Down here its drawing would grow or shrink by whole rows meanwhile, so it
 * keeps it: for so long, s, and so far past the half, by how many ways it is drawn. Larger ones, with
 * more ways than that, change by a character at a time.
 */
export const SWERVE: { after: number; seconds: number; far: Partial<Record<number, number>> } = {
  after: 0.8,
  seconds: 1.8,
  far: { 8: 0.35, 16: 0.6 },
};

/** Whoever was gone for so many frames starts over. */
export const GONE = 30;

export function courseOf(agent: VisibleAgent): Course | undefined {
  const id = idOf(agent);
  // The cars of a train all go by one id.
  if (id === undefined || agent.kind === 'train') return undefined;
  let course = courses.get(id);
  if (!course) courses.set(id, (course = { ways: 0, way: 0, frame: frames, since: 0 }));
  if (course.frame < frames - GONE) course.ways = 0;
  course.frame = frames;
  return course;
}

/**
 * What each traffic enforcer in view does with their arms, and since when, s: a turn begins with its
 * first wave.
 */
const signing = new Map<number, { work: Directing; since: number; frame: number }>();

export function signingFor(who: number, work: Directing, time: number): number {
  const known = signing.get(who);
  const goes = known?.work === work && known.frame >= frames - GONE && time >= known.since;
  const since = goes ? known.since : time;
  signing.set(who, { work, since, frame: frames });
  return time - since;
}

/** How far aside each vehicle is drawn for whoever is beside it (beside.ts), px. */
export type Aside = { x: number; y: number; time: number; frame: number };

export const moved = new Map<number, Aside>();

/** Where the stack of each locomotive has been lately, for its smoke to stay there: when, s, lng and lat. */
export type Stack = [time: number, lng: number, lat: number];

export const trails = new Map<number, { stacks: Stack[]; frame: number }>();

/**
 * Whether each of those who are left out where they are in each other's way (crowd.ts) was there in the
 * frame before, since when, s, and how much of their light they had then, 0-1, at what `time`.
 */
export type Seen = { shows?: boolean; since: number; light: number; time: number; frame: number };

export const seen = new Map<number, Seen>();

/**
 * How each person walks (gait.ts): where they were at a `time`, how far they are through their stride
 * (`at`, 0-1), and how much of one they take (`far`, 0-1).
 */
export type Gait = { lng: number; lat: number; time: number; at: number; far: number; frame: number }; // prettier-ignore

export const gaits = new Map<number, Gait>();

/** Forgets who has left the view, now and then. */
export function forget() {
  if (++frames % 256) return;
  for (const known of [rests, courses, moved, signing, trails, seen, gaits])
    for (const [id, { frame }] of known) if (frame < frames - 256) known.delete(id);
}

/** What all who go through the flood have stirred up in it. */
export const wash = new Wash();

/** Something of an agent's own that never changes, 0-1: `tag` says what it is for. */
export const ownOf = (id: number | undefined, tag: number) =>
  id === undefined ? 0 : sample(id, tag, 11);

/** Which step an agent is at of what it does by itself; nobody is in time with another. */
export const beat = (pen: Pen, agent: VisibleAgent, rate = 0) =>
  pen.time ? Math.floor(pen.time * rate + ownOf(idOf(agent), 20) * 97) : 0;

/** 0-1, new every beat: for what it does only now and then. */
export const whim = (pen: Pen, agent: VisibleAgent, rate: number) =>
  pen.time && idOf(agent) !== undefined ? ownOf(idOf(agent), 64 + beat(pen, agent, rate)) : 1;
