/**
 * Where a town gathers at New Year (`SeasonRevels.gathers`): a ring of people round what is let off
 * in their middle, who count the last seconds down and jump at midnight.
 */
import { sample } from '../../life/random';
import { noise } from '../../scenes/noise';
import { bust, isGone, person } from '../../scenes/people';
import { On, type Stage } from '../../scenes/stage';
import type { FestiveFrame, LngLat } from '../types';
import type { Shot } from './bursts';
import { joyOf, torotot } from './family';
import { groundOf, placeOf } from './ground';
import { litterOf, stall } from './morning';
import { fountain, wheel } from './sparks';
import { rocketOf, ROCKET_LASTS, type Scene } from './street';

/** Nobody is nearer to the middle than this share of the way out. */
const CLEAR = 0.52;
/** How far apart they stand, m across and down. */
const APART = [1.75, 1.95] as const;
/** What is let off changes every so many s; a rocket goes up every so many. */
const TURN = 18,
  ROCKET = 4.5;
/** How many stalls are in the middle by day. */
const STALLS = 4;
/** How fast a wave of arms goes round, turns a second. */
const WAVE = 0.22;

/** Whether a place is among those of one who are round its middle. */
export const isAmong = (at: LngLat, { season }: FestiveFrame, meters: number) =>
  !!season?.revels?.gathers?.some((one) => {
    const [[x, y], [mx, my]] = [placeOf(at), placeOf(one.at)];
    const out = (Math.hypot(x - mx, y - my) * meters) / one.radius_m;
    return out > CLEAR * 0.9 && out < 1.05;
  });

type Spot = readonly [dx: number, dy: number, own: number];
const rings = new Map<number, readonly Spot[]>();
/** Where they stand round the middle, m: a loose grid, none in it, and fewer toward the outside. */
function spotsOf(radius: number): readonly Spot[] {
  let spots = rings.get(radius);
  if (spots) return spots;
  const found: Spot[] = [];
  const [across, down] = APART;
  for (let row = Math.floor(-radius / down); row <= radius / down; row++)
    for (let col = Math.floor(-radius / across); col <= radius / across; col++) {
      const own = (row + 64) * 128 + col + 64;
      const x = (col + (row & 1) / 2 + 0.5 * (sample(own, 0, 351) - 0.5)) * across;
      const y = (row + 0.5 * (sample(own, 1, 351) - 0.5)) * down;
      const out = Math.hypot(x, y) / radius;
      if (out > CLEAR && out < 1 && sample(own, 2, 351) > (out - CLEAR) * 0.9)
        found.push([x, y, own]);
    }
  rings.set(radius, (spots = found));
  return spots;
}

/** The rockets that go up from where a town gathers, those in the air now. */
export function rocketsOver({ season, time }: FestiveFrame, level: number, meters: number): Shot[] {
  return (season?.revels?.gathers ?? []).flatMap(({ at, radius_m }, own) => {
    const [x, y] = placeOf(at);
    const out: Shot[] = [];
    const turns = time / ROCKET + own * 0.31;
    for (let n = Math.floor(turns); (turns - n) * ROCKET < ROCKET_LASTS; n--) {
      const id = (own * 911 + n * 13) & 0xffff;
      if (sample(id, 0, 352) >= level * 1.3) continue;
      const off = ((sample(id, 0, 353) - 0.5) * radius_m) / meters;
      out.push(rocketOf(id, (turns - n) * ROCKET, x + off, y - off * 0.6, 17 + 9 * sample(id, 1, 353))); // prettier-ignore
    }
    return out;
  });
}

export function crowds(scene: Scene) {
  const { stage, frame, doings, onto, called } = scene;
  const { time, season, night } = frame;
  const { crowd, streets, midnight } = doings;
  const { meters } = groundOf(frame);
  for (const [own, { at, radius_m: radius }] of (season?.revels?.gathers ?? []).entries()) {
    const [px, py] = placeOf(at);
    const [x, y] = onto(px, py);
    if (!stage.sees(x, y, radius * 3)) continue;
    if (night > 0.4) {
      // Lamps, and phones held up.
      stage.glow(x, y, radius * 1.7, 0xffc88a, 0.6 * crowd);
      fires(stage, own, x, y, radius, time, streets);
    }
    litterOf(scene, 90 + own, x, y, radius);
    if (isGone(stage)) continue;
    // By day the middle has stalls instead, which all face outward.
    if (doings.stalls > 0.5)
      for (let n = 0; n < STALLS; n++) {
        const away = ((n + 0.5) / STALLS) * Math.PI * 2 + Math.PI;
        const out = (radius * 0.4) / meters;
        const [sx, sy] = [px - Math.cos(away) * out, py - Math.sin(away) * out];
        stall(scene, { x: sx, y: sy, away, along: away + Math.PI / 2, seed: own * 5 + n });
      }
    const joy = joyOf(midnight);
    // They put their hands up at each of the last seconds.
    const counts = midnight > -10.5 && midnight < 0 && -midnight % 1 > 0.55;
    for (const [dx, dy, mine] of spotsOf(radius)) {
      if (sample(mine, own, 354) > crowd) continue;
      const [mx, my] = [x + dx, y + dy];
      if (!stage.sees(mx, my, 2)) continue;
      const angle = Math.atan2(-dy, -dx);
      const round = (angle / (Math.PI * 2) + time * WAVE + 1) % 1;
      const hops = (time * 1.7 + sample(mine, 1, 354)) % 1 < 0.55;
      const call = called(px + dx / meters, py + dy / meters);
      const up = joy > 0.5 || call > 0.3 ? hops : counts || (streets > 0.5 && round < 0.14);
      const who = mine % 5 === 0 ? 'child' : 'townsfolk';
      if (up) bust(stage, who, mine, Math.floor(mx / stage.wide), Math.floor(my / stage.tall), '\\/', On.land); // prettier-ignore
      else person(stage, who, mine, mx, my, angle + 0.6 * (noise(time * 0.2, mine * 0.7, 4) - 0.5), { stands: stage.beat(0.5, sample(mine, 2, 354)) % 3, on: On.land }); // prettier-ignore
      if (mine % 7 === 1) torotot(stage, mine, mx, my, angle, noise(time * 0.5, mine * 0.3, 7) < 0.16 + 0.14 * streets + call ? 1 : 0); // prettier-ignore
    }
  }
}

/** In the middle: three fountains, then a large wheel, and the fountains again. */
function fires(
  stage: Stage,
  own: number,
  x: number,
  y: number,
  radius: number,
  time: number,
  streets: number,
) {
  const turns = time / TURN + own * 0.4;
  const [n, age] = [Math.floor(turns), (turns % 1) * TURN];
  if (sample(own, n, 355) > streets * 1.6) return;
  const power = Math.min(1, age / 0.8, (TURN - 2 - age) / 1.6);
  if (power <= 0) return;
  if (n % 3 === 1) return wheel(stage, own + n, x, y, Math.min(5, radius * 0.3), power);
  for (let i = 0; i < 3; i++) {
    const angle = (i / 3) * Math.PI * 2 + n;
    fountain(stage, own * 5 + i + n, x + Math.cos(angle) * radius * 0.26, y + Math.sin(angle) * radius * 0.26, 3, power); // prettier-ignore
  }
}
