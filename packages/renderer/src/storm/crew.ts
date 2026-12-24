/**
 * The light on the roof of the crew's truck (life/line-repair.ts): it turns from the moment they are
 * near until the light is back, and by night its two beams sweep over the street (power/beacon.ts).
 */
import { localMetricProjection } from '@atlas/shared';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Sight, SightScene } from './sights';

export const CREW = {
  /** How far from the pole it is on, m, and where it sits, m ahead of the truck's middle. */
  near: 140,
  ahead: 1.6,
  /** Turns a second. With two beams a place is lit at most so often twice over. */
  turns: 0.45,
  zoom: 17.8,
  /** On the ground a beam shows from so near to so far, m, so wide to either side, radians. */
  beam: { from: 2.6, to: 13, half: 0.3 },
} as const;
const AMBER = [0xffd27a, 0xff9a1e, 0xb86410] as const;

/** Its two beams on wet ground, by night: thinner and darker the farther off. */
const beams =
  (turn: number) =>
  ({ wide, tall, night, mark }: Pen) => {
    if (night < 0.5) return;
    const { from, to, half } = CREW.beam;
    const [across, down] = [Math.ceil(to / wide), Math.ceil(to / tall)];
    for (let y = -down; y <= down; y++)
      for (let x = -across; x <= across; x++) {
        const far = Math.hypot(x * wide, y * tall);
        if (far < from || far > to) continue;
        if (Math.abs(Math.sin(Math.atan2(y * tall, x * wide) - turn)) > Math.sin(half)) continue;
        const part = (far - from) / (to - from);
        if ((part < 0.4 || part > 0.75) && (x + y) % 2) continue;
        mark(part < 0.4 ? '+' : part < 0.75 ? ':' : '.', x, y, AMBER[part < 0.55 ? 1 : 2], true);
      }
  };

/** The lamp itself, and by day the glint that goes round it. */
const lamp =
  (turn: number) =>
  ({ wide, tall, mark }: Pen) => {
    const [x, y] = [Math.cos(turn), Math.sin(turn)];
    mark('*', 0, 0, AMBER[0], true);
    for (const side of [1, -1])
      mark(Math.abs(y) * tall > Math.abs(x) * wide * 2 ? '|' : '-', side * Math.sign(x) * Math.max(1, Math.abs(x) / wide), (side * y * 1.1) / tall, AMBER[1], true); // prettier-ignore
  };

export class CrewLight implements Sight {
  step({ time, camera, agents, outage }: SightScene): readonly LiveTouch[] {
    const fault = outage?.fault;
    if (!outage || !fault) return [];
    outage.beacon = undefined;
    if (camera.zoom < CREW.zoom) return [];
    const { to } = localMetricProjection(fault.at);
    // Another one may still be on its way home.
    const truck = agents.find(
      ({ vehicle, lng, lat }) =>
        vehicle === 'linetruck' && Math.hypot(...to([lng, lat])) < CREW.near,
    );
    if (!truck?.ahead) return [];
    const at = [
      truck.lng + (truck.ahead[0] - truck.lng) * CREW.ahead,
      truck.lat + (truck.ahead[1] - truck.lat) * CREW.ahead,
    ] as const;
    const turn = (time * CREW.turns * 2 * Math.PI) % (2 * Math.PI);
    outage.beacon = { at, turn };
    const it = { at, age: time, seconds: Infinity };
    return [
      { ...it, id: 0, layer: 'flood', under: true, draw: beams(turn) },
      { ...it, id: 1, layer: 'over', draw: lamp(turn) },
    ];
  }
  clear() {}
}
