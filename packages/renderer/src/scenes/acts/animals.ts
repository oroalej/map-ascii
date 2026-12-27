import type { HistoryPosition, SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { beast, flying, longOf, perched, shaken, swimmer, wader, type Flier, type Walker } from '../beasts'; // prettier-ignore
import { convoy } from '../crafts';
import { bust, isMark, person, rod } from '../people';
import { clamp, On, type Stage } from '../stage';
import { wake } from '../vessels';

/**
 * How they go about: how fast, m/s, how many s they stay before they move on, and how often they
 * lower their head to eat, 0-1.
 */
const WAYS: Readonly<Record<Walker | Flier, { speed: number; stays: number; eats: number }>> = {
  carabao: { speed: 1, stays: 14, eats: 0.7 },
  horse: { speed: 1.4, stays: 12, eats: 0.6 },
  goat: { speed: 1.5, stays: 7, eats: 0.6 },
  pig: { speed: 1.4, stays: 7, eats: 0.7 },
  dog: { speed: 4, stays: 8, eats: 0 },
  chicken: { speed: 2.4, stays: 3.4, eats: 0.5 },
  egret: { speed: 5, stays: 11, eats: 0 },
  bird: { speed: 6, stays: 6, eats: 0 },
};
/** How much faster they run than they walk. */
const RUNS = 2.4;
/** How many of the grazing carabaos have an egret on their back, 0-1. */
const RIDDEN = 0.4;

const isFlier = (of: SceneActOf<'animals'>['of']): of is Flier => of === 'egret' || of === 'bird';

/** Where one is and which way it faces; whether it is under way, and for how long it has been there. */
type Place = { x: number; y: number; angle: number; moves: boolean; rests: number };

/**
 * Where one that keeps about its `home` is: it goes a little way, stays there a while, and goes on.
 * The same for the same second, so a scene can be shown from any of them.
 */
function about(
  stage: Stage,
  own: number,
  home: readonly [number, number],
  reach: number,
  { speed, stays }: { speed: number; stays: number },
  time: number,
): Place {
  const turn = stays * (0.75 + 0.5 * stage.dice(own, 31));
  const at = time / turn + stage.dice(own, 32);
  const leg = Math.floor(at);
  const since = (at - leg) * turn;
  const spot = (k: number) => {
    const angle = stage.dice(own * 61 + k, 33) * Math.PI * 2,
      far = reach * Math.sqrt(stage.dice(own * 61 + k, 34));
    return [home[0] + Math.cos(angle) * far, home[1] + Math.sin(angle) * far * 0.8] as const;
  };
  const [from, to] = [spot(leg), spot(leg + 1)];
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const takes = Math.min(long / speed, turn * 0.7);
  const share = clamp(since / (takes || 1));
  return {
    x: from[0] + (to[0] - from[0]) * share,
    y: from[1] + (to[1] - from[1]) * share,
    angle: Math.atan2(to[1] - from[1], to[0] - from[0]),
    moves: share < 1,
    rests: since - takes,
  };
}

/** What a walker does where it stays. */
function idles(stage: Stage, of: Walker, own: number, rests: number, lies: boolean) {
  if (of === 'dog') return lies ? 'lies' : rests > 2.5 ? 'sits' : 'stands';
  const mood = stage.dice(own * 17 + stage.beat(of === 'chicken' ? 2.6 : 0.4, stage.dice(own, 35)), 36); // prettier-ignore
  return mood < WAYS[of].eats * (lies ? 0.4 : 1) ? 'eats' : 'stands';
}

/** Those who keep about a place. */
function stay(
  stage: Stage,
  act: SceneActOf<'animals'>,
  at: HistoryPosition,
  radius: number,
  time: number,
  seed: number,
) {
  const { of, count, does, holds = 0 } = act;
  const [cx, cy] = stage.spot(at);
  if (!stage.sees(cx, cy, radius * 3 + 40)) return;
  const way = WAYS[of];
  const flees = does === 'flees' && time > holds;
  const reach = does === 'rests' || does === 'wallows' ? 0 : (radius * 0.6) / Math.sqrt(count);
  const places = Array.from({ length: count }, (_, n) => {
    const own = seed * 256 + n;
    // Evenly over the circle, each a little off its place.
    const far = count > 1 ? radius * 0.85 * Math.sqrt((n + 0.5) / count) : 0;
    const turn = n * 2.4 + stage.dice(seed, 37) * 6 + (stage.dice(own, 38) - 0.5) * 0.6;
    const home = [cx + Math.cos(turn) * far, cy + Math.sin(turn) * far * 0.8] as const;
    const place = about(stage, own, home, reach, way, flees ? holds : time);
    if (!reach) place.angle = stage.dice(own, 39) < 0.5 ? Math.PI * 0.02 : Math.PI;
    return { own, ...place };
  }).sort((a, b) => a.y - b.y);

  for (const place of places) {
    const { own, moves, rests } = place;
    let { x, y, angle } = place;
    if (flees) {
      const since = time - holds - stage.dice(own, 40) * 0.5;
      if (since > 0) {
        // Away from the middle, give or take, as far as it takes to feel safe; a bird is gone.
        const away = Math.atan2(y - cy, x - cx) + (stage.dice(own, 41) - 0.5) * 0.9;
        const far = isFlier(of) ? Infinity : radius * (0.9 + 0.8 * stage.dice(own, 42));
        const gone = Math.min(far, since * way.speed * RUNS);
        angle = isFlier(of) ? away * 0.4 - 0.5 : away;
        [x, y] = [x + Math.cos(angle) * gone, y + Math.sin(angle) * gone];
        if (isFlier(of)) {
          flying(stage, of, own, x, y, angle);
          continue;
        }
        const pose = gone < far ? (of === 'chicken' && stage.beat(6, stage.dice(own, 43)) & 1 ? 'flaps' : ((stage.beat(9) & 3) as 0)) : 'stands'; // prettier-ignore
        beast(stage, of, own, x, y, angle, pose, On.land);
        continue;
      }
    }
    if (isFlier(of)) {
      if (moves) flying(stage, of, own, x, y, angle);
      else perched(stage, of, own, x, y, angle);
      continue;
    }
    if (does === 'wallows') {
      wader(stage, own, x, y, angle > 1, On.water);
      continue;
    }
    const pose = moves
      ? ((stage.beat(way.speed * 1.6, stage.dice(own, 44)) & 3) as 0)
      : idles(stage, of, own, rests, does === 'rests');
    beast(stage, of, own, x, y, angle, pose, On.land);
    if (of === 'carabao' && !does && !isMark(stage) && stage.dice(own, 45) < RIDDEN)
      perched(stage, 'egret', own, ...onBack(stage, of, x, y, angle), angle, 1);
  }
}

/** The middle of the back of one that stands at a place; or right behind it, if it is but a mark. */
const onBack = (stage: Stage, of: Walker, x: number, y: number, angle: number) => {
  const back = longOf(stage, of) * 0.14;
  const [across, down] = isMark(stage) ? [stage.wide, stage.tall] : [back, back];
  return [x - Math.cos(angle) * across, y - Math.sin(angle) * down] as const;
};

/** Between two of a flock, m behind each other and beside each other, and what they take in characters. */
const FLOCK = {
  egret: { behind: 2.4, beside: 1.6, least: 4 },
  bird: { behind: 1.6, beside: 1.1, least: 3 },
} as const;
/** A herder's stick, from their hand to its tip and how far to their right, m. */
const STICK = { from: 0.6, to: 2.2, aside: 0.5 };
/** How long the sky is empty before a flock comes by again, s. */
const AWAY = 7;

/** Those who go along a path. */
function go(stage: Stage, act: SceneActOf<'animals'>, time: number, seed: number) {
  const { of, count, herder, rider, start = 0, stops } = act;
  const route = stage.route(act.path!);
  const speed = act.speed ?? WAYS[of].speed;
  if (isFlier(of)) {
    const flock = FLOCK[of];
    const behind = Math.max(flock.behind, flock.least * stage.wide),
      beside = Math.max(flock.beside, flock.least * 0.7 * stage.wide);
    const long = count * behind;
    const lead = (start + time * speed) % (route.length + long + AWAY * speed);
    for (let n = 0; n < count; n++) {
      const own = seed * 256 + n;
      // Large ones in a wedge behind the first, small ones in a loose cloud.
      const rank = of === 'egret' ? Math.ceil(n / 2) : stage.dice(own, 46) * count * 0.6;
      const side = of === 'egret' ? (n & 1 ? -1 : 1) * rank : (stage.dice(own, 47) - 0.5) * count * 0.7; // prettier-ignore
      const gone = lead - rank * behind;
      if (gone < 0 || gone > route.length) continue;
      const { x, y, angle } = route.after(gone);
      const out = side * beside + Math.sin(stage.time * 1.3 + n) * 0.4;
      flying(stage, of, own, x - Math.sin(angle) * out, y + Math.cos(angle) * out, angle);
    }
    return;
  }
  if (act.does === 'swims') {
    const gone = start + time * speed;
    const { x, y, angle } = route.after(Math.min(gone, route.length));
    if (gone >= route.length) return shaken(stage, seed, x, y, angle, time - (route.length - start) / speed); // prettier-ignore
    wake(stage, route, gone - 1, 0.5, 0.9);
    return swimmer(stage, seed, x, y, angle);
  }
  const long = longOf(stage, of);
  const gap = long * 1.35;
  const herd = convoy(route, { count: count + (herder ? 1 : 0), speed, ahead: start, ...(stops && { stops }) }, gap, long, time); // prettier-ignore
  for (const { gone, pace, n } of herd) {
    const own = seed * 256 + n;
    const { x, y, angle } = route.after(gone);
    const walks = pace > 0.1;
    const step = stage.beat(speed * 1.8, stage.dice(own, 44)) & 3;
    if (n < count) {
      beast(stage, of, own, x, y, angle, walks ? (step as 0) : idles(stage, of, own, 9, false));
      if (rider && !n) {
        const [rx, ry] = onBack(stage, of, x, y, angle);
        bust(stage, rider, own, Math.floor(rx / stage.wide), Math.floor(ry / stage.tall), '()');
      }
      continue;
    }
    // Whoever minds them, with a stick held out ahead.
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const tip = (ahead: number) =>
      [x + cos * ahead - sin * STICK.aside, y + sin * ahead + cos * STICK.aside] as const;
    if (!isMark(stage)) rod(stage, walks ? `stick${own}` : undefined, tip(STICK.from), tip(STICK.to), 0xd8b070); // prettier-ignore
    person(stage, herder!, own, x, y, angle, walks ? { walks: step } : { stands: 0 });
  }
}

export const animals: Act<'animals'> = (stage, act, time, seed) => {
  if (act.path) go(stage, act, time, seed);
  else if (act.at && act.radius) stay(stage, act, act.at, act.radius, time, seed);
};
