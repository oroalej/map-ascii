/**
 * What the people of New Year say and feel (bubbles.ts): an answer to each click, the last seconds
 * and the greeting after them, and now and then something from one of the families that are out.
 *
 * The pack's lines are taken in their order: the first on `midnight` is the count, the second the
 * greeting, the third for those at a table; the first on `new-year` is good at any hour, the others
 * are for when it is dark and rockets go up.
 */
import type { EmojiMood } from '@atlas/shared';
import { sample } from '../../life/random';
import type { FestiveBubble } from '../bubbles';
import type { FestiveFrame, LngLat } from '../types';
import type { Doings } from './clock';
import { groundOf, lngLatOf, placeOf, type Ground } from './ground';
import { isStall, sweptAt } from './morning';
import type { Site } from './sites';
import { isLitAt, isOut, turnOf } from './street';
import type { Visitor } from './visitor';

/** How long each is up, s; and whoever is near to a click says something so long after it. */
const UP = 3.6,
  AFTER = 0.9;
/** When a rocket would have opened, s. */
const OPENS = 1.5;
/** How near they are, m. */
const NEAR = 30;
/** Somebody has something to say about every so many s: in a quiet hour, and in the liveliest. */
const EVERY = [10, 6.5] as const;
/** The end of the count, and when one after another greets the others, s after midnight. */
const COUNT = -3.4;
const GREETINGS = [0.2, 1.3, 2.6, 5.4, 8, 11.5] as const;
/** So near midnight, s, what others have to say waits (../bubbles.ts). */
const OURS = 75;
/** For so long after midnight they sit down to eat, s. */
const MEAL = 3600;

const FEELS = {
  ...{ fountain: 'star', wheel: 'playful', rocket: 'fireworks', rockets: 'fireworks' },
  ...{ string: 'festive', horns: 'music', pots: 'happy', table: 'feast' },
} as const satisfies Record<string, EmojiMood>;

type Speaker = { x: number; y: number; seed: number; site?: Site };
type Said = { mood: EmojiMood } | { topic: 'new-year' | 'midnight'; turn: number };

export function talk(
  frame: FestiveFrame,
  doings: Doings,
  visitor: Visitor,
  sites: readonly Site[],
): FestiveBubble[] {
  const { time, night } = frame;
  const ground = groundOf(frame);
  const out: FestiveBubble[] = [];
  const say = (id: string, at: LngLat, said: Said, first = false, own = false) => out.push({ id: `new-year/${id}`, at, first, own, ...said }); // prettier-ignore
  const here = speakers(frame, doings, sites, ground);
  const atPlace = (one: Speaker) => lngLatOf(one, frame, ground);
  const dark = night > 0.5 && doings.streets > 0.05;
  const starry = dark && isClear(doings);

  // The latest click first.
  for (const { what, x, y, own, age, dud } of visitor.now(time).reverse()) {
    if (age < UP) {
      const called = what === 'horns' && { topic: 'new-year' as const, turn: starry ? own : 0 };
      say(
        `${own}`,
        lngLatOf({ x, y }, frame, ground),
        called || { mood: dud && what === 'rocket' && age > OPENS ? 'sorry' : FEELS[what] },
      );
    }
    if (age < AFTER || age > AFTER + UP) continue;
    const by = nearest(here, x, y, NEAR / ground.meters);
    // Whoever blew a horn is answered by a horn.
    if (by) say(`${own}/by`, atPlace(by), what === 'horns' ? { mood: 'music' } : { topic: 'new-year', turn: starry ? own : 0 }); // prettier-ignore
  }

  const { midnight } = doings;
  if (midnight >= COUNT && midnight < 0) {
    const one = pick(here, 700);
    if (one) say('count', atPlace(one), { topic: 'midnight', turn: 0 }, true);
  }
  for (const [n, from] of GREETINGS.entries()) {
    if (midnight < from || midnight >= from + UP) continue;
    const one = pick(here, 710 + n);
    if (one) say(`greeting/${n}`, atPlace(one), n % 3 === 2 ? { mood: 'party' } : { topic: 'midnight', turn: 1 }, true); // prettier-ignore
  }
  // Everybody waits for the count, and has their say after it.
  if (midnight >= COUNT && midnight < GREETINGS[5] + UP) return out;

  const every = EVERY[doings.streets > 0.6 ? 1 : 0];
  const n = Math.floor(time / every);
  const one = time - n * every < UP && pick(here, n);
  if (one) say(`${every}/${n}`, atPlace(one), saying(one, n, n * every, doings, dark), Math.abs(midnight) < OURS, true); // prettier-ignore
  return out;
}

/** In the rain there is no sky to praise. */
const isClear = ({ cover }: Doings) => cover < 0.5;

/** What one of them says of what goes on where they are. */
function saying(
  { site, seed }: Speaker,
  n: number,
  began: number,
  doings: Doings,
  dark: boolean,
): Said {
  // prettier-ignore
  const { midnight, swept, stalls } = doings;
  const line = { topic: 'new-year' as const, turn: dark && isClear(doings) ? n : 0 };
  if (!site) return n % 2 ? line : { mood: dark ? 'party' : 'music' };
  if (sweptAt(site, swept) % 1 > 0 && doings.cover < 0.5) return { mood: 'working' };
  if (stalls > 0.5 && isStall(site)) return { mood: n % 2 ? 'music' : 'gift' };
  if (!dark) return n % 2 ? line : { mood: 'happy' };
  const { act, own } = turnOf(site, began);
  if (act === 'table') return midnight > 0 && midnight < MEAL && n % 2 ? { topic: 'midnight', turn: 2 } : { mood: 'feast' }; // prettier-ignore
  if (sample(seed, n, 371) < 0.5) return line;
  if (!isLitAt(own, doings)) return { mood: 'festive' };
  return { mood: FEELS[act] };
}

/** Whoever is out on the screen: families, those at a stall or with a broom, and a few of a crowd. */
function speakers(
  { season }: FestiveFrame,
  doings: Doings,
  sites: readonly Site[],
  ground: Ground,
) {
  const { left, top, right, bottom, meters } = ground;
  const [across, down] = [(right - left) * 0.08, (bottom - top) * 0.08];
  // Well inside it, so that what they say is too.
  const seen = ({ x, y }: { x: number; y: number }) =>
    x > left + across && x < right - across && y > top + 2 * down && y < bottom - down;
  const { swept, stalls } = doings;
  const about: Speaker[] = sites
    .filter(
      (site) =>
        isOut(site, doings) || (stalls > 0.5 && isStall(site)) || sweptAt(site, swept) % 1 > 0,
    ) // prettier-ignore
    .map((site) => ({ x: site.x, y: site.y, seed: site.seed, site }));
  if (doings.crowd > 0.2)
    for (const [i, { at, radius_m }] of (season?.revels?.gathers ?? []).entries()) {
      const [x, y] = placeOf(at);
      for (let n = 0; n < 5; n++) {
        const angle = (n / 5) * Math.PI * 2 + i;
        const far = (radius_m * 0.72) / meters;
        about.push({
          x: x + Math.cos(angle) * far,
          y: y + Math.sin(angle) * far,
          seed: i * 10 + n,
        });
      }
    }
  return about.filter(seen);
}

/** One of them by chance, the same as long as they are on the screen. */
function pick(from: readonly Speaker[], n: number) {
  let [found, least]: [Speaker | undefined, number] = [undefined, Infinity];
  for (const one of from) {
    const chance = sample(one.seed, n, 372);
    if (chance < least) [found, least] = [one, chance];
  }
  return found;
}
function nearest(from: readonly Speaker[], x: number, y: number, most: number) {
  let [found, best]: [Speaker | undefined, number] = [undefined, most];
  for (const one of from) {
    const off = Math.hypot(one.x - x, one.y - y);
    if (off < best) [found, best] = [one, off];
  }
  return found;
}
