/** Whoever strolls through a carnival, waits for a ride or stands at a booth, and who sells there. */
import type { ScenePerson } from '@atlas/shared';
import { isGone, isMark, person } from '../../scenes/people';
import { clamp, ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { FestiveFrame, LngLat } from '../types';
import type { Lanes, Stand } from './lanes';
import { RIDES } from './rides';

/** How far apart people go on the ways through it, m, and how fast, m/s. */
const APART = 15,
  STROLL = 0.75;
/** Who waits where, and which way they look. */
export type Line = { of: Stand; at: LngLat[]; angle: number };

/** How full it is by the hour: families in the afternoon, and everybody in the evening. */
const BUSY = [[0, 0.5], [90, 0.1], [480, 0.1], [600, 0.35], [840, 0.65], [1080, 1], [1320, 1], [1440, 0.5]] as const; // prettier-ignore
const busyAt = (minutes: number) => {
  const next = BUSY.findIndex(([at]) => at > minutes);
  const [[from, a], [to, b]] = [BUSY[next - 1] ?? BUSY[0], BUSY[next] ?? BUSY.at(-1)!];
  return a + (b - a) * ease(from, to, minutes);
};
/** Dressed plainly, or nobody would tell them from the rides. */
const whoOf = (dice: number): ScenePerson => (dice < 0.6 ? 'villager' : dice < 0.8 ? 'student' : 'child'); // prettier-ignore

/** `rushOf`: how much of its rush what they wait for is in, 0-1 (rush.ts). */
export function crowd(
  stage: Stage,
  lanes: Lanes,
  lines: readonly Line[],
  { time, minutes, preview }: FestiveFrame,
  rushOf: (of: Stand) => number,
) {
  if (isGone(stage)) return;
  // Where each is a character, there would be nothing but them.
  const share = (preview ? 1 : busyAt(minutes)) * (isMark(stage) ? clamp(0.75 / stage.wide) : 1);
  lines.forEach(({ of, at, angle }, line) => {
    const rush = rushOf(of);
    at.forEach((place, k) => {
      const n = line * 16 + k;
      if (stage.dice(n, 71) > share * 1.15) return;
      const [x, y] = stage.spot([...place]);
      const off = 0.35 * Math.sin(n * 2.4);
      person(stage, whoOf(stage.dice(n, 72)), n + 700, x + off, y + off * 0.6, angle, rush > 0.1 ? { does: 'claps' } : { stands: stage.beat(0.4, n) & 3 }); // prettier-ignore
    });
  });
  lanes.loops.forEach((loop, way) => {
    const route = stage.route(loop.map(([lng, lat]) => [lng, lat]));
    const groups = Math.max(1, Math.round(route.length / APART));
    for (let g = 0; g < groups; g++) {
      const n = way * 64 + g * 4;
      if (stage.dice(n, 73) > share) continue;
      const back = stage.dice(n, 74) < 0.5;
      const pace = STROLL * (0.8 + 0.5 * stage.dice(n, 75));
      const all = (((g / groups) * route.length + (back ? -1 : 1) * time * pace) % route.length + route.length) % route.length; // prettier-ignore
      const { x, y, angle } = route.after(all);
      if (!stage.sees(x, y, 6)) continue;
      const ahead = back ? angle + Math.PI : angle;
      const [dx, dy] = [-Math.sin(angle), Math.cos(angle)];
      const walks = stage.beat(3, stage.dice(n, 76)) & 3;
      const kind = stage.dice(n, 77);
      const side = 0.7 * Math.max(1, stage.wide);
      person(stage, whoOf(kind * 0.8), n, x + dx * side, y + dy * side, ahead, { walks });
      if (kind > 0.7 || stage.wide > 2.2) continue;
      person(stage, kind < 0.4 ? 'child' : 'villager', n + 1, x - dx * side, y - dy * side, ahead, { walks }); // prettier-ignore
      if (kind < 0.16) balloon(stage, x - dx * side, y - dy * side - 1.2, n, time);
    }
  });
}

const BALLOONS: readonly Ink[] = [RIDES.red, RIDES.gold, RIDES.blue, RIDES.green, RIDES.pink];
/** One balloon, larger the higher it is: `up` s after it was let go. */
export function balloon(stage: Stage, x: number, y: number, n: number, time: number, up = 0) {
  const sways = 0.35 * Math.sin(time * 1.6 + n);
  const ink = BALLOONS[n % BALLOONS.length]!;
  stage.mark(x + sways, y, up > 1.2 || !up ? 'O' : 'o', ink, up ? On.lit : 0);
}
/** Whoever sells them holds a bunch by its strings. */
export function seller(stage: Stage, at: LngLat, n: number, time: number) {
  const [x, y] = stage.spot([...at]);
  person(stage, 'villager', 900 + n, x, y, Math.PI / 2);
  stage.aloft = true;
  for (let i = 0; i < 11; i++) {
    const [a, r] = [i * 2.4, 0.5 * Math.sqrt(i) * Math.max(1, stage.wide)];
    balloon(stage, x + Math.cos(a) * r, y - 2.2 + Math.sin(a) * r * 1.3, i, time);
  }
  stage.aloft = false;
}
/** A cart with sugar spun into clouds on sticks. */
export function sugar(stage: Stage, at: LngLat, time: number) {
  const [x, y] = stage.spot([...at]);
  if (stage.wide < 1.2) {
    stage.line([x - 1.2, y], [x + 1.2, y], 0xf4f0ff, { glyph: '=' });
    stage.mark(x, y, '@', mix(RIDES.pink, 0xffffff, 0.3 + 0.2 * Math.sin(time * 5)));
  }
  for (const [u, v] of [
    [-1.2, -1.4],
    [0, -1.6],
    [1.2, -1.4],
  ] as const)
    // prettier-ignore
    stage.mark(x + u, y + v, '%', RIDES.pink);
  person(stage, 'villager', 950, x, y + Math.max(1.6, stage.tall), -Math.PI / 2);
}
