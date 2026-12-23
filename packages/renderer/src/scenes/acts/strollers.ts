import type { Act } from '../act';
import { person, roomOf } from '../people';
import { On, type Stage } from '../stage';

/** Steps a second for each m/s they go, and how fast that is if it doesn't say, m/s. */
const PACE = 1.9,
  STROLL = 1.7;
/** So often each of them stops for a while, s, and for how long. */
const STOPS = 46,
  RESTS = 7;
/** What share of them has somebody with them, or something on their head or back. */
const PAIRS = 0.3,
  LOADED = 0.35;
/** What a child or somebody of the church has their hands free of. */
const FREE: ReadonlySet<string> = new Set(['child', 'priest', 'friar', 'bishop', 'nun', 'student', 'guard', 'settler']); // prettier-ignore

/**
 * People in a street, spread over all of it: each goes to its end, turns round and comes back, at
 * their own pace, so nobody appears or is gone. They keep to the side on their right.
 */
export const strollers: Act<'strollers'> = (
  stage,
  { path, who, count, speed = STROLL },
  time,
  seed,
) => {
  const route = stage.route(path);
  if (!route.length) return;
  const [wide, tall] = roomOf(stage);
  for (let n = 0; n < count; n++) {
    const own = seed * 512 + n * 2;
    const pace = speed * (0.8 + 0.5 * stage.dice(own, 61));
    const { walked, rests } = walkedBy(stage, own, time);
    const way = (((n + stage.dice(own, 62)) / count) * 2 * route.length + walked * pace) % (2 * route.length); // prettier-ignore
    const back = way > route.length;
    const { x, y, angle } = route.after(back ? 2 * route.length - way : way);
    const heads = back ? angle + Math.PI : angle;
    const [cos, sin] = [Math.cos(heads), Math.sin(heads)];
    const beside = Math.abs(sin) * wide + Math.abs(cos) * tall;
    const [px, py] = [x - sin * beside * 0.45, y + cos * beside * 0.45];
    if (!stage.sees(px, py, wide * 2)) continue;
    const pick = who[Math.floor(stage.dice(own, 63) * who.length)]!;
    const loaded = stage.dice(own, 64) < LOADED && !FREE.has(pick);
    const all = stage.dice(own, 65) < PAIRS ? 2 : 1;
    for (let i = 0; i < all; i++) {
      // Whoever has stopped to talk turns to the other one.
      const facing = rests && all > 1 ? heads + (i ? -1 : 1) * Math.PI * 0.5 : heads;
      person(stage, pick, own + i, px - sin * beside * i, py + cos * beside * i, facing, {
        on: On.land,
        ...(rests ? { stands: glances(stage, own + i) } : { walks: stage.beat(PACE * pace, stage.dice(own + i, 66)) & 3 }), // prettier-ignore
        ...(loaded && !i && (stage.dice(own, 67) < 0.6 ? { keeps: 'basket' as const } : { with: 'bundle' as const })), // prettier-ignore
      });
    }
  }
};

/** How long somebody has walked by now, s, without the times they stood; and whether they stand. */
function walkedBy(stage: Stage, own: number, time: number) {
  const at = time + stage.dice(own, 68) * STOPS;
  const rounds = Math.floor(at / STOPS);
  const since = at - rounds * STOPS;
  const walks = STOPS - RESTS;
  return { walked: rounds * walks + Math.min(since, walks), rests: since > walks };
}

/** Standing, they look round now and then. */
const glances = (stage: Stage, own: number) => {
  const mood = stage.dice(own * 31 + stage.beat(0.4, stage.dice(own, 69)), 70);
  return mood < 0.6 ? 0 : mood < 0.8 ? 1 : 2;
};
