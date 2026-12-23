import type { Act } from '../act';
import { COACHES } from '../coaches';
import { convoy, isFar, poseOn, trail } from '../crafts';
import { puff, windAcross } from '../rails';
import { dimmed, type Ink } from '../stage';
import { STREETS } from '../streets';
import { VEHICLES } from '../wheels';

/** What a diesel engine leaves behind: how often, for how long, s, how large, m, and what color. */
const SMOKE = { every: 0.35, lasts: 1.4, size: 0.24, color: 0x7c7f88 };
const CRAFTS = { ...VEHICLES, ...STREETS, ...COACHES };
/** What each looks like where it is too small for a drawing. */
const PAINTS: readonly Ink[] = [0xf0604a, 0x6fa4f0, 0xf5cf55, 0xe8ecf2, 0x74c98a, 0xf0a0d0];
const CART: Ink = 0xd2a35e;

export const drive: Act<'drive'> = (stage, act, time, seed) => {
  const { length, draw, smokes } = CRAFTS[act.craft];
  const speed = act.speed ?? 7;
  const route = stage.route(act.path);
  const gap = Math.max(act.gap ?? 0, length * 1.3);
  const traffic = convoy(route, { ...act, speed }, gap, length, time);
  if (isFar(stage, length)) {
    const cart = act.craft === 'carabao-cart' || act.craft === 'horse-cart';
    for (const { gone, n } of traffic) {
      const paint = cart ? CART : PAINTS[Math.floor(stage.dice(seed * 64 + n, 5) * PAINTS.length)]!; // prettier-ignore
      trail(stage, route, gone + length / 2, length, (i, count) =>
        i < count ? [i ? '#' : '@', i ? dimmed(paint, 0.25) : paint] : undefined,
      );
    }
    return;
  }
  const { every, lasts, size, color } = SMOKE;
  for (const { gone, pace, n } of traffic) {
    if (!smokes || pace < 0.2) continue;
    for (let k = Math.ceil((time - lasts) / every); k * every <= time; k++) {
      const age = time - k * every;
      const { x, y, angle } = route.after(gone - length / 2 - age * speed * pace);
      if (stage.dice(k, n) < 0.6)
        puff(stage, [x, y], { age, lasts, size, n: k + 999, big: 1.6, color, wind: windAcross(angle) }); // prettier-ignore
    }
  }
  for (const { gone, pace, n } of traffic) {
    const pose = poseOn(route, gone, length * 0.6);
    if (stage.sees(pose.x, pose.y, length)) draw(stage, pose, seed * 64 + n, gone, pace > 0.1);
  }
};
