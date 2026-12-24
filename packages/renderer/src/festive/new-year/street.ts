/** New Year's Eve in the streets: who is out where, and what they let off, by the hour (clock.ts). */
import { sample } from '../../life/random';
import { isGone } from '../../scenes/people';
import { dimmed, On, type Ink, type Stage } from '../../scenes/stage';
import type { FestiveFrame } from '../types';
import { HUES, type Shot } from './bursts';
import type { Doings } from './clock';
import { fruitTable, gathered, joyOf, member, rings, type Mood } from './family';
import type { OnStage } from './ground';
import type { Site } from './sites';
import { burning, firecrackers, fountain, scraps, sparkler, stringLasts, wheel } from './sparks';

/** From farther up than this, m a character, the streets are only dark between the houses. */
export const STREETS_TO = 9;
/** Rockets go up from streets this near; farther off the sky has enough of its own (sky.ts). */
export const ROCKETS_TO = 3.6;
/** What a family does changes every so many s. */
const TURN = 22;

export type Scene = {
  stage: Stage;
  frame: FestiveFrame;
  doings: Doings;
  onto: OnStage;
  /** How loud whoever is at a place answers a horn that was blown near them, 0-1 (visitor.ts). */
  called: (x: number, y: number) => number;
};

/** What goes on at one of them in a turn. */
export type Act = 'fountain' | 'wheel' | 'string' | 'rockets' | 'table' | 'horns';
type Turn = { act: Act; own: number; age: number };
/** What only a community lets off is let off only where one is together (`Site.shared`). */
export function turnOf({ seed, shared }: Site, time: number): Turn {
  const turns = time / TURN + sample(seed, 0, 321);
  const n = Math.floor(turns);
  const own = (seed * 31 + n * 7) & 0xffff;
  const pick = sample(seed, n, 322);
  // A table stays where it is.
  const act: Act = shared
    ? pick < 0.45 ? 'rockets' : pick < 0.82 ? 'string' : 'fountain' // prettier-ignore
    : sample(seed, 0, 323) < 0.2 ? 'table' : pick < 0.5 ? 'fountain' : pick < 0.74 ? 'wheel' : 'horns'; // prettier-ignore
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
    radius: radius || 11 + 9 * sample(own, 0, 331),
    kind: sample(own, 0, 332) < 0.5 ? 'peony' : 'chrysanthemum',
    hues: HUES[Math.floor(sample(own, 0, 333) * HUES.length)]!,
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
  const call = called(px, py);
  const mood: Mood = { loud: Math.min(1, 0.25 + streets + joy + call), jumps: joy > 0.5 || call > 0.3 }; // prettier-ignore
  // The fire is nearer to the street than they are.
  const off = shared ? 2.6 : 1.5;
  const [fx, fy] = [x - Math.cos(away) * off, y - Math.sin(away) * off];
  const table = act === 'table' && frame.night > 0.5;
  if (table) fruitTable(stage, seed, x, y, along, 3.8);
  if (lit) {
    if (act === 'fountain') fountain(stage, own, fx, fy, shared ? 3.6 : 2.9, burning(age, 14));
    else if (act === 'wheel') wheel(stage, own, fx, fy, 2.6, burning(age, 10));
    else if (act === 'string') string(stage, own, fx, fy, along, age);
  }
  if (isGone(stage)) return;
  const sparkles = streets >= 0.05 && frame.night >= 0.4;
  if (stage.wide > DOTS) return dots(stage, site, x, y, sparkles);
  // A lamp at the gate: whoever is out can be told from the dark.
  if (frame.night > 0.4) stage.glow(x, y, shared ? 8 : 6, 0xffd8a8, 0.42);
  const count = shared ? 8 : 3 + (seed % 3);
  const people = table
    ? [...gathered(seed, 3, x, y, away, 1.9, 0.9), ...gathered(seed + 5, 2, x, y, away + Math.PI, 2, 0.7)] // prettier-ignore
    : gathered(seed, count, fx, fy, away, shared ? 4.7 : 3.6, shared ? 1.25 : 1.05);
  for (const one of people) member(stage, one, mood);
  if (call > 0) rings(stage, x, y, frame.time, call);
  // Children draw circles of light, whatever else goes on.
  if (!sparkles) return;
  for (const { x: cx, y: cy, angle, own: mine, child } of people)
    if (child && sample(mine, 0, 326) < 0.35 + streets * 0.5) {
      const reach = 0.9 + stage.wide * 0.9;
      sparkler(stage, mine, cx + Math.cos(angle) * reach, cy + Math.sin(angle) * reach);
    }
}

/** From farther up than this, m a character, each of them is one, and hardly moves. */
const DOTS = 2.4;
const SHIRTS = [0xffffff, 0xe8604a, 0x5f9ae0, 0xf2d24a, 0x6fc07a, 0xf08fb0] as const;
type Dot = { dx: number; dy: number; own: number; ink: Ink };
const known = new WeakMap<Site, readonly Dot[]>();
/** There are hundreds of them on the screen then, so where each stands is remembered. */
function dots(stage: Stage, site: Site, x: number, y: number, sparkles: boolean) {
  let all = known.get(site);
  if (!all) {
    const { seed, away, shared } = site;
    all = gathered(seed, shared ? 5 : 3, 0, 0, away, 2.4, shared ? 1.6 : 1.2).map(
      ({ x: dx, y: dy, own }) => ({ dx, dy, own, ink: dimmed(SHIRTS[own % SHIRTS.length]!, 0.12) }),
    );
    known.set(site, all);
  }
  for (const { dx, dy, ink } of all) {
    const [col, row] = [Math.floor((x + dx) / stage.wide), Math.floor((y + dy) / stage.tall)];
    // The ground is clear beside them, or they would be lost among roofs.
    for (const by of [col - 1, col + 1]) if (stage.isFree(by, row)) stage.clear(by, row, On.land);
    stage.set(col, row, 'o', ink, On.land | On.lit);
  }
  const { dx, dy, own } = all[0]!;
  if (sparkles && own % 5 < 3) sparkler(stage, own, x + dx - stage.wide, y + dy);
}

/** How long a string laid out in a street is, m. */
const STRING = 11;
function string(stage: Stage, own: number, x: number, y: number, angle: number, age: number) {
  // Laid out first, then lit.
  const lit = age - 2;
  if (lit > stringLasts(STRING)) return scraps(stage, own, x, y, angle, [STRING / 2 + 1, 1.8], 0.7);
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
