import type { Act } from '../act';
import { COACHES } from '../coaches';
import { convoy, poseOn } from '../crafts';
import { puff, windAcross } from '../rails';
import { STREETS } from '../streets';
import { LANE, VEHICLES } from '../wheels';

/** What a diesel engine leaves behind: how often and for how long, s, and what color. */
const SMOKE = { every: 0.35, lasts: 1.4, color: 0x7c7f88 };
const CRAFTS = { ...VEHICLES, ...STREETS, ...COACHES };

export const drive: Act<'drive'> = (stage, act, time, seed) => {
  const { length, draw, smokes } = CRAFTS[act.craft];
  const speed = act.speed ?? 7;
  const route = stage.route(act.path);
  const size = Math.max(1, (LANE.least * stage.wide) / LANE.width);
  const long = length * size;
  const gap = Math.max(act.gap ?? 0, long * 1.3);
  // As much broader as they are drawn they move out to their side, or they'd run into who comes.
  const wayside = act.keeps ? ((act.keeps === 'left' ? -1 : 1) * (size - 1) * LANE.width) / 2 : 0;
  const beside = <T extends { x: number; y: number; angle: number }>(at: T): T => ({
    ...at,
    x: at.x - Math.sin(at.angle) * wayside,
    y: at.y + Math.cos(at.angle) * wayside,
  });
  const traffic = convoy(route, { ...act, speed }, gap, long, time).map((one) => ({
    ...one,
    own: seed * 64 + one.n,
    pose: beside(poseOn(route, one.gone, length * 0.6, size)),
  }));
  const { every, lasts, color } = SMOKE;
  for (const { gone, pace, n } of traffic) {
    if (!smokes || pace < 0.2) continue;
    for (let k = Math.ceil((time - lasts) / every); k * every <= time; k++) {
      const age = time - k * every;
      const { x, y, angle } = beside(route.after(gone - long / 2 - age * speed * pace));
      if (stage.dice(k, n) < 0.6)
        puff(stage, [x, y], { age, lasts, size: size * 0.2, n: k + 999, big: 1.6, color, wind: windAcross(angle) }); // prettier-ignore
    }
  }
  for (const { pose, own, gone, pace } of traffic)
    if (stage.sees(pose.x, pose.y, long)) draw(stage, pose, own, gone, pace > 0.1);
};
