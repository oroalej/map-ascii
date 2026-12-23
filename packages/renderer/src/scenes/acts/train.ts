import type { SceneActOf } from '@atlas/shared';
import type { Act } from '../act';
import { isFar, placeOn, poseOn, seated, trail, type Pose } from '../crafts';
import { apart, BRAKES, BROAD, COUPLING, headlamp, jet, puff, runOf, SPEED, trainOf, TRAINS, windAcross } from '../rails'; // prettier-ignore
import { clamp, dimmed, On, type Route, type Stage } from '../stage';

/** How often a cloud leaves its funnel and how long each lasts, s, and how big they are. */
const CLOUDS = {
  steam: { every: 0.3, lasts: 5.5, big: 1.6, color: 0xdfe4ee },
  diesel: { every: 0.22, lasts: 1.8, big: 0.6, color: 0x8a8d96 },
};

/** Sparks fly from its wheels while the brakes are on: how many there are at each car. */
const SPARKS = 7;
function brakes(stage: Stage, pose: Pose, length: number, hard: number, own: number) {
  for (let n = 0; n < SPARKS * hard; n++) {
    const turn = stage.time * 3.2 + stage.dice(own * 16 + n, 61);
    const age = turn % 1;
    const at = own * 512 + n * 16 + (Math.floor(turn) & 15);
    const side = n & 1 ? 1 : -1;
    // They fall behind it, and away from the track.
    const u = (stage.dice(at, 62) - 0.5) * length * 0.8 - age * 2;
    const v = side * (BROAD / 2 + 0.2 + age * (0.5 + 1.2 * stage.dice(at, 63)));
    const [x, y] = placeOn(pose, u, v);
    stage.mark(x, y, age < 0.35 ? '*' : age < 0.7 ? '+' : "'", age < 0.35 ? 0xfff2c0 : 0xff9a3a, On.lit); // prettier-ignore
  }
}

/** What it is from far up: its engine, its coaches, and the smoke that hangs behind it. */
const FAR = {
  steam: { engine: 0xff9a5a, coaches: 0xe4cd98, smoke: 0xe8ecf4, lasts: 7 },
  diesel: { engine: 0xffa040, coaches: 0x7fb0f0, smoke: 0x9a9ea8, lasts: 2.5 },
} as const;
/** From dense to thin. */
const CLOUD = '@8%o*:.';
type Run = ReturnType<typeof runOf>;
function distant(stage: Stage, act: SceneActOf<'train'>, route: Route, run: Run, time: number) {
  const { all, long } = trainOf(act);
  const { engine, coaches, smoke, lasts } = FAR[act.look];
  const pulls = TRAINS[act.look].engine.reduce((sum, { length }) => sum + length + COUPLING, 0);
  trail(stage, route, run(time).gone, long, (i, count) => {
    if (i >= count) return undefined;
    const back = (i / count) * long;
    if (back < pulls) return [i ? '#' : '@', engine];
    // Every other coach is a little darker, so one can still count them.
    const coach = Math.floor((back - pulls) / (all.at(-1)!.length + COUPLING));
    return [coach % 2 ? '=' : '#', dimmed(coaches, (coach % 2) * 0.2)];
  });
  for (let age = lasts; age > 0; age -= 0.5) {
    const born = Math.floor(time * 2) / 2 - age;
    const { gone, pace } = run(born);
    if (born < 0 || pace < 0.2 || gone > route.length) continue;
    const { x, y } = route.after(gone);
    const old = clamp(age / lasts);
    stage.mark(x + age * 1.6, y - age * 2.6, CLOUD[Math.floor(old * (CLOUD.length - 1))]!, dimmed(smoke, old * 0.6), On.over); // prettier-ignore
  }
}

export const train: Act<'train'> = (stage, act, time) => {
  const { path, look, speed = SPEED, ahead = 0, stops } = act;
  const { engine, funnel } = TRAINS[look];
  const route = stage.route(path);
  const { all, long } = trainOf(act);
  const run = runOf(act, route.length);
  if (isFar(stage, engine[0].length)) return distant(stage, act, route, run, time);
  const { gone, pace } = run(time);
  // It slows down, and hasn't come to rest yet.
  const slows = pace > 0.04 && run(time + 0.2).pace < pace ? clamp(pace * 4) : 0;

  let front = gone;
  const seen = all.flatMap((car) => {
    const middle = front - car.length / 2;
    front -= car.length + COUPLING;
    if (middle < 0 || middle > route.length + long) return [];
    // Its wheels stand some way in from its ends, so it bends along with the track.
    const pose = seated(stage, poseOn(route, middle, car.length * 0.7), [car.length, BROAD]);
    return stage.sees(pose.x, pose.y, car.length) ? [{ car, pose }] : [];
  });
  if (seen[0]?.car === engine[0]) headlamp(stage, seen[0].pose, seen[0].car.length / 2);
  for (const { car, pose } of seen) apart(stage, pose, car.length);
  for (const { car, pose } of seen) car.draw(stage, pose, gone);
  if (slows) seen.forEach(({ car, pose }, n) => brakes(stage, pose, car.length, slows, n));

  const { every, lasts, big, color } = CLOUDS[look];
  const [start, end] = [route.after(0), route.after(route.length)];
  const wind = windAcross(Math.atan2(end.y - start.y, end.x - start.x));
  // The oldest first: whatever leaves the funnel later lies over them.
  for (let n = Math.ceil((time - lasts) / every); n * every <= time; n++) {
    const born = n * every;
    // At rest there is hardly a fire, and off the map there is none.
    const then = run(born);
    if (then.gone < 0 || (then.pace < 0.4 && n % 4)) continue;
    const { x, y } = route.after(then.gone - funnel);
    puff(stage, [x, y], { age: time - born, lasts, n: n + 999, big, color, wind });
  }
  if (look !== 'steam' || !stops) return;
  // It lets off steam to both sides as it comes to a halt, and now and then as it stands.
  const since = time - (route.length - ahead) / speed - BRAKES + 1.8;
  const pose = poseOn(route, gone - 2, 4);
  for (let n = Math.max(0, Math.ceil((since - 1.6) / 0.12)); n * 0.12 <= since; n++) {
    if ((n * 0.12) % 9 > 2.4) continue;
    const age = since - n * 0.12;
    for (const side of [-1, 1]) {
      const out = side * (1.4 + 3.5 * (1 - Math.exp(-age * 2)));
      const [x, y] = placeOn(pose, 0.4 - age * 0.6 + stage.dice(n, 6) - 0.5, out);
      jet(stage, x, y, 0.4 + age * 0.8, age / 1.6, n + side);
    }
  }
};
