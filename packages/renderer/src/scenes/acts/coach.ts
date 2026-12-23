import type { Act } from '../act';
import { OPEN_BUS, openBus, rider, seatOf } from '../coaches';
import { haltAt, placeOn, poseOn, sizeOf } from '../crafts';
import { person, roomOf } from '../people';
import { puff } from '../rails';
import { clamp, ease, mix, On, type Stage } from '../stage';

/** As how many characters it is drawn at least, so that everybody in it is seen. */
const LEAST = 36;
/** m/s, and how long it brakes, m, for each of them. */
const SPEED = 20,
  BRAKES = 1.6;
/** Seconds after which its engine bangs, the first time, and how long people start at that. */
const BANG = 1.3,
  STARTLES = 1.1;
/** Seconds it takes to walk up to it and to climb in, and that it waits when the last one has. */
const WALKS = 1.5,
  CLIMBS = 0.5,
  LEAVES = 0.8;
/** The first one takes heart, then it goes faster and faster: that much sooner than evenly. */
const HEART = 0.62;
/** How far off they stand, in rows of people, and how many rows they jump back. */
const OFF = 0.9,
  JUMP = 0.6;
/** When the next ones come, s after it has left, and how long they walk. */
const NEXT = 5,
  COMES = 6;
/** What the engine leaves while it stands, and the road behind the wheels: how often and long, s. */
const EXHAUST = { every: 0.4, lasts: 1.3, color: 0x8a8f9c },
  DUST = { every: 0.1, lasts: 2.4, color: 0x7d5c36 };

export const coach: Act<'coach'> = (stage, act, time, seed) => {
  const { path, who, ahead, boards, holds, seconds, speed = SPEED } = act;
  const route = stage.route(path);
  const size = sizeOf(stage, OPEN_BUS.length, LEAST);
  const long = OPEN_BUS.length * size;
  const brakes = speed * BRAKES;
  const stays = holds + seconds + WALKS + CLIMBS + LEAVES;
  const away = (route.length + long - ahead + brakes) / speed,
    comes = (ahead + long + brakes) / speed;
  const lap = stays + away + comes;
  const visit = Math.floor(time / lap);
  const turn = time - visit * lap;

  /** How far along it is, so many s after it came to stand. */
  const goneAt = (at: number) => {
    const off = (at - stays) * speed;
    if (off <= 0) return ahead;
    if (at < stays + away) return ahead + (off < 2 * brakes ? off ** 2 / (4 * brakes) : off - brakes); // prettier-ignore
    return haltAt(off - away * speed - long, ahead, brakes);
  };
  const gone = goneAt(turn);
  const pose = poseOn(route, gone, OPEN_BUS.length * 0.6, size);
  const stop = poseOn(route, ahead, OPEN_BUS.length * 0.6, size);

  // Dust hangs over the road behind it, and nothing of what it leaves lies over it.
  for (let n = Math.ceil((turn - DUST.lasts) / DUST.every); n * DUST.every <= turn; n++) {
    const born = n * DUST.every;
    const pace = (goneAt(born + 0.1) - goneAt(born)) / (0.1 * speed);
    if (pace < 0.15 || stage.dice(n & 1023, 81) > pace) continue;
    const back = poseOn(route, goneAt(born), OPEN_BUS.length * 0.6, size);
    const at = placeOn(back, -OPEN_BUS.length * 0.45, (stage.dice(n & 1023, 82) - 0.5) * 3);
    puff(stage, at, {
      age: turn - born,
      lasts: DUST.lasts,
      size: size * 0.16,
      n: (n & 1023) + 9,
      big: 6,
      color: DUST.color,
      wind: [0.5, -0.6],
    });
  }
  const pipe = placeOn(stop, -OPEN_BUS.length / 2 - 0.4, 1.2);
  const blown = [-Math.cos(stop.angle), -Math.sin(stop.angle) - 0.3] as const;
  if (turn < stays)
    for (let n = Math.ceil((turn - EXHAUST.lasts) / EXHAUST.every); n * EXHAUST.every <= turn; n++)
      if (visit || n >= 0)
        puff(stage, pipe, {
          age: turn - n * EXHAUST.every,
          lasts: EXHAUST.lasts,
          size: size * 0.18,
          n: (n & 255) + 99,
          big: 1.6,
          color: EXHAUST.color,
          wind: blown,
        });

  /** When the `n`th of them goes: at first nobody dares to. */
  const share = (n: number) => n / Math.max(1, boards - 1);
  const goesAt = (n: number) =>
    visit ? 1 + (holds + seconds - 1) * share(n) : holds + seconds * share(n) ** HEART;
  const sits = (n: number) => goesAt(n) + WALKS + CLIMBS;
  let taken = 0;
  while (taken < boards && turn >= sits(taken)) taken++;
  if (stage.sees(pose.x, pose.y, long))
    openBus(stage, pose, seed + visit, turn < stays + away ? taken : 0);

  const since = visit ? -1 : turn - BANG;
  if (since > 0) bang(stage, pipe, blown, since, size);

  const [wide, tall] = roomOf(stage);
  const [cos, sin] = [Math.cos(stop.angle), Math.sin(stop.angle)];
  const [along, aside] = [
    Math.abs(cos) * wide + Math.abs(sin) * tall,
    Math.abs(sin) * wide + Math.abs(cos) * tall,
  ];
  const abreast = Math.ceil(boards / 2);
  /** Where the `n`th waits: two ranks in a bow round the side of it, m along and off its middle. */
  const waitsAt = (n: number): readonly [number, number] => {
    // Neighbours don't go one after the other: every seventh does, unless that comes round too soon.
    const spot = (n * (boards % 7 ? 7 : 5) + 3) % boards;
    const back = Math.floor(spot / abreast);
    const across = (spot % abreast) - (abreast - 1) / 2 + back * 0.5;
    const bow = (across / abreast) ** 2 * 5;
    return [
      (across + (stage.dice(spot, 83) - 0.5) * 0.3) * along,
      (OPEN_BUS.width / 2) * size + (OFF + back - bow * 0.5 + stage.dice(spot, 84) * 0.25) * aside,
    ];
  };
  const place = (u: number, v: number) =>
    [stop.x + u * cos - v * sin, stop.y + u * sin + v * cos] as const;
  const draw = (group: number, n: number, u: number, v: number, moves: boolean, toward: number) => {
    const own = seed * 512 + group * 32 + n;
    const [x, y] = place(u, v);
    const step = stage.beat(3.6, stage.dice(own, 2)) & 3;
    person(
      stage,
      who,
      own,
      x,
      y,
      toward,
      moves ? { walks: step } : { stands: stage.dice(own, 85) < 0.3 ? 1 : 0 },
    );
    return [x, y] as const;
  };
  const across = stop.angle - Math.PI / 2;

  // The front rank last: it stands before the other.
  const order = Array.from({ length: boards }, (_, n) => n).sort((a, b) => waitsAt(a)[1] - waitsAt(b)[1]); // prettier-ignore
  if (turn < stays)
    for (const n of order) {
      const [u, v] = waitsAt(n);
      const walks = turn - goesAt(n);
      if (walks >= WALKS + CLIMBS) continue;
      const [bu, bv] = seatOf(n);
      const edge = (OPEN_BUS.width / 2 + 0.5) * size;
      if (walks >= WALKS) {
        // Up over the side, and along the bench.
        const at = (walks - WALKS) / CLIMBS;
        rider(stage, stop, seed + visit, bu, bv + (OPEN_BUS.width / 2 - bv) * (1 - at));
        continue;
      }
      const at = clamp(walks / WALKS);
      const start =
        since > 0
          ? JUMP * aside * ease(0, 0.2, since) * (1 - 0.5 * ease(STARTLES, STARTLES + 1.5, since))
          : 0;
      const [x, y] = draw(
        visit,
        n,
        u + (bu * size - u) * at,
        v + start * (1 - at) + (edge - v) * at,
        walks > 0 || (since > 0 && since < 0.35),
        across,
      );
      if (since > 0 && since < STARTLES) stage.mark(x, y - tall * 0.62, '!', 0xffe26a, On.lit);
    }
  // The next ones have heard of it, and walk up from both sides.
  const early = turn - stays - NEXT;
  if (early > 0)
    for (const n of order) {
      const [u, v] = waitsAt(n);
      const at = clamp((early - stage.dice(n, 86) * 2) / COMES);
      const side = n & 1 ? 1 : -1;
      draw(
        visit + 1,
        n,
        u + side * (1 - at) * along * 10,
        v,
        at < 1,
        at < 1 ? stop.angle + (side > 0 ? Math.PI : 0) : across,
      );
    }
};

/** A bang out of its pipe: a flash, and a ball of smoke that blows off. */
function bang(
  stage: Stage,
  [x, y]: readonly [number, number],
  [bx, by]: readonly [number, number],
  since: number,
  size: number,
) {
  for (let n = 0; n < 6; n++)
    puff(stage, [x, y], {
      age: since - n * 0.03,
      lasts: 2.4,
      size: size * 0.42,
      n: 700 + n,
      big: 3.2,
      color: 0x9a9ca6,
      wind: [bx, by - 0.12 * n + 0.2],
    });
  if (since > 0.3) return;
  const hot = mix(0xfff6c8, 0xff8a2c, since / 0.3);
  for (let n = 0; n < 9; n++) {
    const [out, turn] = [(1 + n * 0.3) * size * (0.4 + since * 5), (n - 4) * 0.22];
    const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
    stage.mark(
      x + (bx * cos - by * sin) * out,
      y + (bx * sin + by * cos) * out,
      n & 1 ? '*' : '+',
      hot,
      On.lit,
    );
  }
  stage.glow(x, y, size * 9, 0xffb060, 0.8 * (1 - since / 0.3));
}
