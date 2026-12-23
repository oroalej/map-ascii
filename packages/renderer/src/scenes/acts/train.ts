import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { haltAt, placeOn, poseOn } from '../crafts';
import { apart, BROAD, COUPLING, jet, puff, TRAINS, windAcross } from '../rails';
import { clamp } from '../stage';

/** How many characters broad a train is at least: as many as it takes to see its parts. */
const LEAST = 5.4;
/** How long it brakes, m, for each m/s it goes. */
const BRAKES = 2.6;
/** How long it stays away before it comes round again, s. */
const AWAY = 4;
/** How often a cloud leaves its funnel and how long each lasts, s, and how big they are. */
const CLOUDS = {
  steam: { every: 0.3, lasts: 5.5, big: 2, color: 0xdfe4ee },
  diesel: { every: 0.22, lasts: 1.8, big: 0.7, color: 0x8a8d96 },
};

/** How far its front is, and how fast it goes, 0-1 of its full speed, `at` s after the act began. */
function runOf(
  { ahead = 0, stops, waits }: SceneActOf<'train'>,
  speed: number,
  way: number,
  long: number,
) {
  const brakes = speed * BRAKES;
  if (stops)
    return (at: number) => {
      const wants = ahead + at * speed;
      return {
        gone: haltAt(wants, way, brakes),
        pace: clamp(1 - (wants - way + brakes) / (2 * brakes)),
      };
    };
  const lap = way + long + speed * AWAY;
  if (waits === undefined)
    return (at: number) => {
      const wants = ahead + at * speed;
      return { gone: wants < lap ? wants : wants % lap, pace: 1 };
    };
  // It gathers speed over as far as it takes to brake, which is as long as twice that way at full
  // speed; so each of the two costs it as much time as `brakes` m more of its way.
  const leaves = (lap - ahead + brakes) / speed,
    comes = (ahead + brakes) / speed;
  return (at: number) => {
    const turn = at < 0 ? at + waits + leaves + comes : at % (waits + leaves + comes);
    const off = (turn - waits) * speed;
    if (off <= 0) return { gone: ahead, pace: 0 };
    if (off < leaves * speed)
      return {
        gone: ahead + (off < 2 * brakes ? off ** 2 / (4 * brakes) : off - brakes),
        pace: clamp(off / (2 * brakes)),
      };
    const wants = off - leaves * speed;
    return {
      gone: haltAt(wants, ahead, brakes),
      pace: clamp(1 - (wants - ahead + brakes) / (2 * brakes)),
    };
  };
}

export const train: Act<'train'> = (stage, act, time) => {
  const { path, look, cars, speed = 12, ahead = 0, stops } = act;
  const { engine, coach, funnel } = TRAINS[look];
  const route = stage.route(path);
  const size = Math.max(1, (LEAST * stage.wide) / BROAD);
  const all = [...engine, ...Array.from({ length: cars }, () => coach)];
  const long = all.reduce((sum, { length }) => sum + (length + COUPLING) * size, 0);
  const run = runOf(act, speed, route.length, long);
  const { gone } = run(time);

  let front = gone;
  const seen = all.flatMap((car) => {
    const middle = front - (car.length / 2) * size;
    front -= (car.length + COUPLING) * size;
    if (middle < 0 || middle > route.length + long) return [];
    // Its wheels stand some way in from its ends, so it bends along with the track.
    const pose = poseOn(route, middle, car.length * 0.7, size);
    return stage.sees(pose.x, pose.y, car.length * size) ? [{ car, pose }] : [];
  });
  for (const { car, pose } of seen) apart(stage, pose, car.length);
  for (const { car, pose } of seen) car.draw(stage, pose, gone);

  const { every, lasts, big, color } = CLOUDS[look];
  const [start, end] = [route.after(0), route.after(route.length)];
  const wind = windAcross(Math.atan2(end.y - start.y, end.x - start.x));
  // The oldest first: whatever leaves the funnel later lies over them.
  for (let n = Math.ceil((time - lasts) / every); n * every <= time; n++) {
    const born = n * every;
    // At rest there is hardly a fire, and off the map there is none.
    const then = run(born);
    if (then.gone < 0 || (then.pace < 0.4 && n % 4)) continue;
    const { x, y } = route.after(then.gone - funnel * size);
    puff(stage, [x, y], { age: time - born, lasts, size, n: n + 999, big, color, wind });
  }
  if (look !== 'steam' || !stops) return;
  // It lets off steam to both sides as it comes to a halt, and now and then as it stands.
  const since = time - (route.length - ahead) / speed - BRAKES + 1.8;
  const pose = poseOn(route, gone - 3 * size, 6, size);
  for (let n = Math.max(0, Math.ceil((since - 1.6) / 0.12)); n * 0.12 <= since; n++) {
    if ((n * 0.12) % 9 > 2.4) continue;
    const age = since - n * 0.12;
    for (const side of [-1, 1]) {
      const out = side * (1.8 + 5.5 * (1 - Math.exp(-age * 2)));
      const [x, y] = placeOn(pose, 0.6 - age * 0.6 + stage.dice(n, 6) - 0.5, out);
      jet(stage, x, y, size * (0.5 + age * 0.9), age / 1.6, n + side);
    }
  }
};
