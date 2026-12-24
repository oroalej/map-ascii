/** New Year's Eve in the streets: who is out where, and what they let off, by the hour (clock.ts). */
import { sample } from '../../life/random';
import { isGone } from '../../scenes/people';
import type { Stage } from '../../scenes/stage';
import type { FestiveFrame } from '../types';
import { HUES, type Shot } from './bursts';
import type { Doings } from './clock';
import { fruitTable, gathered, joyOf, jumpsFor, loudOf, member, rings, type Mood } from './family';
import type { OnStage } from './ground';
import type { Site } from './sites';
import { blank, one } from './people';
import {
  burning,
  firecrackers,
  fountain,
  gleam,
  scraps,
  sparkler,
  stringLasts,
  wheel,
} from './sparks';

/** From farther up than this, m a character, the streets are only dark between the houses. */
export const STREETS_TO = 4.5;
/** Rockets go up from streets this near; farther off the sky has enough of its own (sky.ts). */
export const ROCKETS_TO = 2.4;
/** What a family does changes every so many s. */
const TURN = 22;

export type Scene = {
  stage: Stage;
  frame: FestiveFrame;
  doings: Doings;
  onto: OnStage;
  /** For how long whoever is at a place has heard a horn blown near them, s (visitor.ts). */
  called: (x: number, y: number) => number;
};

/** What goes on at one of them in a turn. */
export type Act = 'fountain' | 'wheel' | 'string' | 'rockets' | 'table';
type Turn = { act: Act; own: number; age: number };
/** What only a community lets off is let off only where one is together (`Site.shared`). */
export function turnOf({ seed, shared }: Site, time: number): Turn {
  const turns = time / TURN + sample(seed, 0, 321);
  const n = Math.floor(turns);
  const own = (seed * 31 + n * 7) & 0xffff;
  const pick = sample(seed, n, 322);
  // A table stays where it is.
  const act: Act = shared
    ? pick < 0.3 ? 'rockets' : pick < 0.6 ? 'string' : 'fountain' // prettier-ignore
    : sample(seed, 0, 323) < 0.16 ? 'table' : pick < 0.8 ? 'fountain' : 'wheel'; // prettier-ignore
  return { act, own, age: (turns - n) * TURN };
}

/** Whether a family is out: the later it is, the more of them. */
export const isOut = ({ late }: Site, { crowd }: Doings) => late < crowd * 0.85;
/** Whether they have something lit in a turn. */
export const isLitAt = (own: number, { streets }: Doings) =>
  sample(own, 0, 325) < Math.min(1, streets * 1.5);

/** What a rocket is that goes up from a street: small, and in the air for a few s. */
export function rocketOf(own: number, age: number, x: number, y: number, radius = 0): Shot {
  return {
    ...{ id: own, x, y, age, rise: 1.5 },
    radius: radius || 16 + 8 * sample(own, 0, 331),
    kind: 'chrysanthemum',
    hue: HUES[Math.floor(sample(own, 0, 333) * HUES.length)]!,
  };
}
/** When the rockets of a turn go up, s after it began, and how long one is seen. */
export const ROCKETS = [1, 6.5, 12.5, 16] as const;
export const ROCKET_LASTS = 5;

/** Everyone at a place, with what they have on the ground; its lights come first. */
export function family({ stage, doings, frame, onto, called }: Scene, site: Site) {
  const { x: px, y: py, along, away, seed, shared } = site;
  const [x, y] = onto(px, py);
  if (!stage.sees(x, y, 16)) return;
  const { streets, midnight } = doings;
  const { act, own, age } = turnOf(site, frame.time);
  const lit = isLitAt(own, doings);
  const joy = joyOf(midnight);
  const heard = called(px, py);
  const call = loudOf(heard);
  const mood: Mood = { loud: Math.min(1, 0.25 + streets + joy + call), jumps: jumpsFor(midnight, heard) }; // prettier-ignore
  const sparkles = streets >= 0.05 && frame.night >= 0.4;
  if (isGone(stage)) return;
  if (stage.wide > DOTS) return dots(stage, own, x, y, sparkles && lit && act !== 'table');
  // The fire is in their middle, on ground that is dark and empty round all of them.
  const table = act === 'table' && frame.night > 0.5;
  const out = Math.max(shared ? 5.6 : 5, stage.wide * 5);
  blank(stage, x, y, out + 1.2 + stage.wide * 2);
  if (table) fruitTable(stage, seed, x, y, along, 4.6);
  if (lit) {
    if (act === 'fountain') fountain(stage, own, x, y, 3.2, burning(age, TURN - 1));
    else if (act === 'wheel') wheel(stage, own, x, y, 2.9, burning(age, TURN - 1));
    else if (act === 'string') string(stage, own, x, y, along, age);
  }
  // Whoever is out can be told from the dark.
  if (frame.night > 0.4) stage.glow(x, y, out + 4, 0xffd6a4, 0.85);
  const people = gathered(seed, shared ? 6 : 4, x, y, away, out - 0.4, shared ? 1.7 : 1.45);
  for (const [i, each] of people.entries()) member(stage, each, i, mood);
  if (call > 0) rings(stage, x, y, frame.time, call);
  // Where no fire burns, one of the children draws circles of light.
  const child = people.find((each) => each.child);
  const burns = lit && !table && (act === 'fountain' || act === 'wheel');
  if (!sparkles || !child || burns) return;
  const reach = 0.7 + stage.wide * 1.2;
  sparkler(stage, child.own, child.x + Math.cos(child.angle) * reach, child.y + Math.sin(child.angle) * reach); // prettier-ignore
}

/** From farther up than this, m a character, a family is its fire, and two who stand by it. */
const DOTS = 2.4;
function dots(stage: Stage, own: number, x: number, y: number, lit: boolean) {
  if (!lit) return;
  blank(stage, x, y, stage.wide * 2.6);
  gleam(stage, x, y, stage.wide * 2, 0xffb050, 0.5);
  fountain(stage, 0, x, y, 1, 1);
  one(stage, own, x - stage.wide * 2, y, 0, false);
  one(stage, own + 5, x + stage.wide * 2, y, 0, false);
}

/** How long a string laid out in a street is, m. */
const STRING = 11;
function string(stage: Stage, own: number, x: number, y: number, angle: number, age: number) {
  // Laid out first, then lit.
  const lit = age - 2;
  if (lit > stringLasts(STRING)) return scraps(stage, own, x, y, angle, [STRING / 2 + 1, 1.8], 0.5);
  if (lit > 0) scraps(stage, own, x, y, angle, [STRING / 2 + 1, 1.8], 0.7 * Math.min(1, lit / 4));
  firecrackers(stage, own, x, y, angle, STRING, Math.max(0, lit));
}

/** The rockets that go up from it, over everything; those that are in the air now. */
export function rocketsOf(site: Site, doings: Doings, time: number): Shot[] {
  if (!site.shared) return [];
  const { act, own, age } = turnOf(site, time);
  if (act !== 'rockets' || !isLitAt(own, doings)) return [];
  return ROCKETS.flatMap(
    (from, n) =>
    age >= from && age < from + ROCKET_LASTS ? [rocketOf(own * 4 + n, age - from, site.x, site.y)] : [], // prettier-ignore
  );
}
