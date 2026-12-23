import type { HistoryPosition, SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { beast, flying, LONG, perched, shareOf, snake, wader, type Flier, type Walker } from '../beasts'; // prettier-ignore
import { convoy } from '../crafts';
import { bust, person } from '../people';
import { clamp, On, type Stage } from '../stage';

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
type Place = { x: number; y: number; angle: number; moves: boolean; rests: number; share: number };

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
    share,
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
  if (of === 'snake') return;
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
    const { own, moves, rests, share } = place;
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
          flying(stage, of, own, x, y - Math.min(since, 2) * stage.tall, angle);
          continue;
        }
        const pose = gone < far ? (of === 'chicken' && stage.beat(6, stage.dice(own, 43)) & 1 ? 'flaps' : ((stage.beat(9) & 3) as 0)) : 'stands'; // prettier-ignore
        beast(stage, of, own, x, y, angle, pose, On.land);
        continue;
      }
    }
    if (isFlier(of)) {
      // It flies up and over to its next place in a low arc.
      if (moves) flying(stage, of, own, x, y - Math.sin(share * Math.PI) * stage.tall * 3, angle);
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
    if (of === 'carabao' && !does && stage.dice(own, 45) < RIDDEN)
      perched(stage, 'egret', own, x - Math.cos(angle) * stage.wide * 2, y - Math.sin(angle) * stage.tall, angle, 1); // prettier-ignore
  }
}

/** Between two of a flock, in characters behind each other and beside each other. */
const FLOCK = { egret: [6, 3.2], bird: [5, 2.6] } as const;
/** How long the sky is empty before a flock comes by again, s. */
const AWAY = 7;

/** Those who go along a path. */
function go(stage: Stage, act: SceneActOf<'animals'>, time: number, seed: number) {
  const { of, count, herder, rider, start = 0, stops } = act;
  const route = stage.route(act.path!);
  if (of === 'snake') {
    const speed = act.speed ?? 12;
    snake(stage, route, start + time * speed);
    return;
  }
  const speed = act.speed ?? WAYS[of].speed;
  if (isFlier(of)) {
    const [behind, beside] = FLOCK[of];
    const long = count * behind * stage.wide;
    const lead = (start + time * speed) % (route.length + long + AWAY * speed);
    for (let n = 0; n < count; n++) {
      const own = seed * 256 + n;
      // Large ones in a wedge behind the first, small ones in a loose cloud.
      const rank = of === 'egret' ? Math.ceil(n / 2) : stage.dice(own, 46) * count * 0.6;
      const side = of === 'egret' ? (n & 1 ? -1 : 1) * rank : (stage.dice(own, 47) - 0.5) * count * 0.7; // prettier-ignore
      const gone = lead - rank * behind * stage.wide;
      if (gone < 0 || gone > route.length) continue;
      const { x, y, angle } = route.after(gone);
      const out = side * beside * stage.wide + Math.sin(stage.time * 1.3 + n) * stage.wide * 0.6;
      flying(stage, of, own, x - Math.sin(angle) * out, y + Math.cos(angle) * out, angle);
    }
    return;
  }
  const long = LONG[of] * shareOf(stage) * stage.wide;
  const gap = long * 1.35;
  const herd = convoy(route, { count: count + (herder ? 1 : 0), speed, ahead: start, ...(stops && { stops }) }, gap, long, time); // prettier-ignore
  for (const { gone, pace, n } of herd) {
    const own = seed * 256 + n;
    const { x, y, angle } = route.after(gone);
    const walks = pace > 0.1;
    const step = stage.beat(speed * 1.8, stage.dice(own, 44)) & 3;
    if (n < count) {
      beast(stage, of, own, x, y, angle, walks ? (step as 0) : idles(stage, of, own, 9, false));
      if (rider && !n) bust(stage, rider, own, Math.floor(x / stage.wide - Math.cos(angle) * 2), Math.floor(y / stage.tall - Math.sin(angle) * 1.4), '()'); // prettier-ignore
      continue;
    }
    // Whoever minds them, with a stick held out ahead.
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    const { wide, tall } = stage;
    stage.line([x + cos * wide * 2 - sin * wide, y + sin * tall * 1.5 + cos * tall], [x + cos * wide * 6 - sin * wide * 2, y + sin * tall * 3.5 + cos * tall], 0xd8b070); // prettier-ignore
    person(stage, herder!, own, x, y, angle, walks ? { walks: step } : { stands: 0 });
  }
}

export const animals: Act<'animals'> = (stage, act, time, seed) => {
  if (act.path) go(stage, act, time, seed);
  else if (act.at && act.radius) stay(stage, act, act.at, act.radius, time, seed);
};
