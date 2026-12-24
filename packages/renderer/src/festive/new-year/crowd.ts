/**
 * Where a town gathers at New Year (`SeasonRevels.gathers`): a ring of people round what is let off
 * in their middle, who count the last seconds down and jump at midnight.
 */
import { sample } from '../../life/random';
import { isGone } from '../../scenes/people';
import type { Stage } from '../../scenes/stage';
import type { FestiveFrame, LngLat } from '../types';
import type { Shot } from './bursts';
import { cheer, CHEERS, joyOf, jumpsFor, LANDS } from './family';
import { groundOf, placeOf } from './ground';
import { litterOf, stall } from './morning';
import { blank, isUp, one, roomFor } from './people';
import { fountain, wheel } from './sparks';
import { brolly, burnsIn, coatOf, isUnder, leaning, shine, steam } from './wet';
import { rocketOf, ROCKET_LASTS, type Scene } from './street';

/** Nobody is nearer to the middle than this share of the way out. */
const CLEAR = 0.52;
/** How far the ground is empty round all of them, of their own way out. */
const EMPTY = 1.16;
/** How far apart they stand down the screen, m, at least. */
const DOWN = 1.6;
/** What is let off changes every so many s; a rocket goes up every so many. */
const TURN = 18,
  ROCKET = 4.5;
/** How many stalls are in the middle by day. */
const STALLS = 4;
/** How fast a wave of arms goes round, turns a second. */
const WAVE = 0.22;

/** Whether somebody would stand in the way of those who gather. */
export const isInWay = (
  [x, y]: readonly [number, number],
  { season }: FestiveFrame,
  meters: number,
) =>
  !!season?.revels?.gathers?.some(({ at, radius_m }) => {
    const [mx, my] = placeOf(at);
    return Math.hypot(x - mx, y - my) * meters < radius_m * EMPTY + 6;
  });
/** Whether a place is among those of one who are round its middle. */
export const isAmong = (at: LngLat, { season }: FestiveFrame, meters: number) =>
  !!season?.revels?.gathers?.some((one) => {
    const [[x, y], [mx, my]] = [placeOf(at), placeOf(one.at)];
    const out = (Math.hypot(x - mx, y - my) * meters) / one.radius_m;
    return out > CLEAR * 0.9 && out < 1.05;
  });

type Spot = readonly [dx: number, dy: number, own: number];
const rings = new Map<string, readonly Spot[]>();
/** Where they stand round the middle, m: shoulder to shoulder, none in it, and ragged on the outside. */
function spotsOf(stage: Stage, radius: number): readonly Spot[] {
  const [across, down] = [roomFor(stage), Math.max(DOWN, stage.tall)];
  const key = `${radius}/${across.toFixed(3)}/${down.toFixed(3)}`;
  let spots = rings.get(key);
  if (spots) return spots;
  const found: Spot[] = [];
  for (let row = Math.floor(-radius / down); row <= radius / down; row++)
    for (let col = Math.floor(-radius / across) - 1; col <= radius / across; col++) {
      const own = (row + 64) * 256 + col + 128;
      const x = (col + ((row * 0.41 + 8) % 1)) * across;
      const y = row * down;
      const out = Math.hypot(x, y) / radius + 0.14 * (sample(own, 0, 351) - 0.5);
      if (out > CLEAR && out < 0.95 && sample(own, 2, 351) < 0.93) found.push([x, y, own]);
    }
  if (rings.size > 40) rings.clear();
  rings.set(key, (spots = found));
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
      if (sample(id, 0, 352) >= level * 0.5) continue;
      const off = ((sample(id, 0, 353) - 0.5) * radius_m) / meters;
      out.push(rocketOf(id, (turns - n) * ROCKET, x + off, y - off * 0.6, 18 + 8 * sample(id, 1, 353))); // prettier-ignore
    }
    return out;
  });
}

export function crowds(scene: Scene) {
  const { stage, frame, doings, onto, called } = scene;
  const { time, season, night } = frame;
  const { crowd, streets, midnight, cover, gale } = doings;
  const stays = crowd * (1 - 0.1 * cover - 0.2 * gale);
  const { meters } = groundOf(frame);
  for (const [own, { at, radius_m: radius }] of (season?.revels?.gathers ?? []).entries()) {
    const [px, py] = placeOf(at);
    const [x, y] = onto(px, py);
    if (!stage.sees(x, y, radius * 3)) continue;
    if (isGone(stage)) {
      if (night > 0.4) stage.glow(x, y, radius * 1.7, 0xffc88a, 0.6 * crowd);
      continue;
    }
    // Their own ground, dark and empty, so that one can tell them from it.
    if (crowd > 0) blank(stage, x, y, radius * EMPTY);
    if (crowd > 0 && night > 0.4) shine(stage, x, y, radius * EMPTY, doings.wet);
    if (night > 0.4) {
      // Lamps, and phones held up.
      stage.glow(x, y, radius * 1.9, 0xffd6a4, 0.95 * crowd);
      fires(scene, own, x, y, radius);
    }
    litterOf(scene, 90 + own, x, y, radius);
    // By day the middle has stalls instead, which all face outward.
    if (doings.stalls > 0.5)
      for (let n = 0; n < STALLS; n++) {
        const away = ((n + 0.5) / STALLS) * Math.PI * 2 + Math.PI;
        const out = (radius * 0.4) / meters;
        const [sx, sy] = [px - Math.cos(away) * out, py - Math.sin(away) * out];
        stall(scene, { x: sx, y: sy, away, along: away + Math.PI / 2, seed: own * 5 + n });
      }
    // They put their hands up at each of the last seconds.
    const roofs: { mine: number; mx: number; my: number; up: boolean }[] = [];
    const counts = midnight > -10.5 && midnight < 0 && -midnight % 1 > 0.55;
    for (const [dx, dy, mine] of spotsOf(stage, radius)) {
      if (sample(mine, own, 354) > stays) continue;
      const [mx, my] = [x + dx, y + dy];
      if (!stage.sees(mx, my, 2)) continue;
      const angle = Math.atan2(-dy, -dx);
      const round = (angle / (Math.PI * 2) + time * WAVE + 1) % 1;
      const call = called(px + dx / meters, py + dy / meters);
      // From the last of those on their hands stay up into the new year, and then they jump.
      const waves = streets > 0.5 && round < 0.12 && !(midnight > -12 && midnight < 0);
      const since = jumpsFor(midnight, call);
      const holds = midnight > -1 && midnight < LANDS;
      const up = holds || (since > 0 ? isUp(since, sample(mine, 1, 354)) : counts || waves);
      if (cover > 0 && isUnder(mine, doings, 1.5) && hasRoom(stage, dx, dy)) roofs.push({ mine, mx, my, up });
      else one(stage, mine, mx, my, angle, up, mine % 6 === 0, cover > 0 ? coatOf(mine, doings) : undefined); // prettier-ignore
    }
    // Over all their heads.
    for (const { mine, mx, my, up } of roofs) brolly(stage, mine, mx, my, up, doings);
    const joy = joyOf(midnight) * cover;
    if (joy > 0)
      cheer(stage, x, y, Math.max(0, midnight) * CHEERS, radius * EMPTY + 1, radius * 1.9, joy);
  }
}

/** Whether one has room for an umbrella: of so many side by side, every other one. */
const hasRoom = ({ wide, tall }: Stage, dx: number, dy: number) => {
  const [across, down] = wide > 1.25 ? [3, 1] : [5, 2];
  const row = Math.round(dy / Math.max(DOWN, tall));
  if (row % down) return false;
  const at = (((dx / wide + ((row / down) & 1) * across * 0.5) % across) + across) % across;
  return at < roomFor({ wide }) / wide;
};

/** In the middle: one large fountain, and now and then a wheel. */
function fires({ stage, frame, doings }: Scene, own: number, x: number, y: number, radius: number) {
  const { time, wind } = frame;
  const { streets, cover } = doings;
  const turns = time / TURN + own * 0.4;
  const [n, age] = [Math.floor(turns), (turns % 1) * TURN];
  if (sample(own, n, 355) > streets * 1.6) return;
  const id = own * 41 + n;
  if (cover > 0) steam(stage, id, x, y, age, doings, wind);
  const power = Math.min(1, age / 0.8, (TURN - 2 - age) / 1.6) * burnsIn(id, age, doings);
  if (power <= 0) return;
  const reach = Math.min(5, radius * 0.31);
  if (n % 3 === 1) wheel(stage, own + n, x, y, reach, power);
  else fountain(stage, 0, x, y, reach, power, leaning(wind, cover));
}
