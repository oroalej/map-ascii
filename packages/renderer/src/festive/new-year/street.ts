/** New Year's Eve in the streets: who is out where, and what they let off, by the hour (clock.ts). */
import { sample } from '../../life/random';
import { isGone } from '../../scenes/people';
import type { Stage } from '../../scenes/stage';
import type { FestiveFrame } from '../types';
import { HUES, type Shot } from './bursts';
import type { Doings } from './clock';
import {
  cheer,
  CHEERS,
  fruitTable,
  gathered,
  joyOf,
  jumpsFor,
  loudOf,
  member,
  rings,
  type Mood,
} from './family';
import type { OnStage } from './ground';
import type { Site } from './sites';
import { blank, isUp, one } from './people';
import { DRY } from '../weather';
import {
  brolly,
  burnsIn,
  isKept,
  isUnder,
  leaning,
  shine,
  steam,
  stopsAt,
  tarp,
  type Weather,
} from './wet';
import {
  burning,
  firecrackers,
  fountain,
  gleam,
  scraps,
  sparkler,
  stringLasts,
  twinkle,
  wheel,
} from './sparks';

/** From farther up than this, m a character, the streets are only dark between the houses. */
export const STREETS_TO = 4.5;
/** Rockets go up from streets this near; farther off the sky has enough of its own (sky.ts). */
export const ROCKETS_TO = 2.4;
/** What a family does changes every so many s. */
const TURN = 22;
/** How much nearer to the house they are in the rain, m. */
const NEARER = 1.1;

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
export const isOut = ({ late }: Site, { crowd, cover, gale }: Doings) =>
  late < crowd * 0.85 * (1 - STAY_IN[0] * cover - STAY_IN[1] * gale);
/** So many of them stay in when it rains, and so many more in a storm. */
const STAY_IN = [0.2, 0.32] as const;
/** Whether they have something lit in a turn. */
export const isLitAt = (own: number, { streets, ...weather }: Doings) =>
  sample(own, 0, 325) < Math.min(1, streets * 1.5) && !isKept(own, weather);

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
  const { streets, midnight, cover } = doings;
  // In the rain they keep to the wall, under the eaves.
  const [ox, oy] = onto(px, py);
  const [x, y] = [ox + Math.cos(away) * NEARER * cover, oy + Math.sin(away) * NEARER * cover];
  if (!stage.sees(x, y, 16)) return;
  const { act, own, age } = turnOf(site, frame.time);
  const lit = isLitAt(own, doings);
  const joy = joyOf(midnight);
  const heard = called(px, py);
  const call = loudOf(heard);
  const mood: Mood = { loud: Math.min(1, 0.25 + streets + joy + call), jumps: jumpsFor(midnight, heard) }; // prettier-ignore
  const sparkles = streets >= 0.05 && frame.night >= 0.4;
  if (isGone(stage)) return;
  if (stage.wide > DOTS) {
    const fire = sparkles && lit && act !== 'table' && burnsIn(own, age, doings) > 0.4;
    if (cover <= sample(seed, 6, 326)) return dots(stage, own, x, y, fire);
    return canopies(stage, seed, x, y, fire, isUp(mood.jumps, sample(seed, 7, 326)));
  }
  // The fire is in their middle, on ground that is dark and empty round all of them.
  const table = act === 'table' && frame.night > 0.5;
  const out = Math.max(shared ? 5.6 : 5, stage.wide * (5 - 1.5 * cover));
  blank(stage, x, y, out + 1.2 + stage.wide * 2);
  if (doings.wet > 0 && frame.night > 0.4) shine(stage, x, y, out + 1.2 + stage.wide, doings.wet);
  if (table) {
    fruitTable(stage, seed, x, y, along, 4.6);
    // Most of it is under canvas then.
    if (cover > 0) {
      const back = 0.8 + 0.3 * stage.tall;
      tarp(stage, seed, x + Math.cos(away) * back, y + Math.sin(away) * back, along, [6, 2.6], frame.wind, cover); // prettier-ignore
    }
  }
  if (lit) {
    const power = burning(age, TURN - 1) * burnsIn(own, age, doings);
    if (act === 'fountain') fountain(stage, own, x, y, 3.2, power, leaning(frame.wind, cover));
    else if (act === 'wheel') wheel(stage, own, x, y, 2.9, power);
    else if (act === 'string') string(stage, own, x, y, along, age, doings);
    if (act === 'fountain' || act === 'wheel') steam(stage, own, x, y, age, doings, frame.wind);
  }
  // Whoever is out can be told from the dark.
  if (frame.night > 0.4) stage.glow(x, y, out + 4, 0xffd6a4, 0.85);
  const people = gathered(seed, shared ? 6 : 4, x, y, away, out - 0.4 - 0.7 * cover, shared ? 1.7 : 1.45); // prettier-ignore
  // Umbrellas come last, since they are over what the others hold.
  for (const under of cover > 0 ? [false, true] : [false])
    for (const [i, each] of people.entries())
      if (isUnder(each.own, doings) === under) member(stage, each, i, mood, doings);
  if (call > 0) rings(stage, x, y, frame.time, call);
  else {
    // What the rain takes of the night's light they make up for in noise: now and then, and
    // all of them together at midnight.
    const turns = (joy > 0 ? Math.max(0, midnight) : frame.time + (seed % 41)) * CHEERS;
    const noisy = streets > 0.05 && sample(seed, Math.floor(turns) & 0xffff, 327) < 0.3 * streets;
    const loud = cover * Math.max(joy, noisy ? 0.7 : 0);
    if (loud > 0) cheer(stage, x, y, turns, out + 0.5, out + 6, loud);
  }
  // Where no fire burns, one of the children draws circles of light. No sparkler burns in the rain.
  const child = people.find((each) => each.child);
  const burns = lit && !table && (act === 'fountain' || act === 'wheel');
  if (!sparkles || !child || burns || cover > sample(child.own, 1, 327)) return;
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

/** The same in the rain: three umbrellas close together in the light of a door. */
function canopies(stage: Stage, own: number, x: number, y: number, lit: boolean, up: boolean) {
  const { wide, tall } = stage;
  blank(stage, x, y, wide * 4);
  gleam(stage, x, y, wide * 2, 0xffc890, 0.4);
  for (const [n, col] of [-2.4, 0.6, -0.9].entries())
    brolly(stage, own + n, x + col * wide, y + (n >> 1) * tall, up, DRY);
  if (lit) twinkle(stage, own, x + 0.5 * wide, y - tall, 0xffc24a, 1);
}

/** How long a string laid out in a street is, m. */
const STRING = 11;
function string(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  angle: number,
  age: number,
  weather: Weather,
) {
  // prettier-ignore
  // Laid out first, then lit.
  const lit = age - 2;
  const stops = stopsAt(own, STRING, weather);
  if (stops < STRING) {
    // The paper lies as far as it got, and the rest of the string stays where it was laid.
    const [middle, half] = [(stops - STRING) / 2, stops / 2 + 0.6];
    if (lit > 0) scraps(stage, own, x + Math.cos(angle) * middle, y + Math.sin(angle) * middle, angle, [half, 1.8], 0.8 * Math.min(1, lit / 3), 0, weather.cover); // prettier-ignore
    return firecrackers(stage, own, x, y, angle, STRING, Math.max(0, lit), stops);
  }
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
