/**
 * The light on the roof of the crew's truck (life/line-repair.ts): it turns from the moment they are
 * near until the light is back, and by night its two beams sweep over the street (power/beacon.ts).
 */
import { localMetricProjection } from '@atlas/shared';
import { BOOM } from '../life/line-repair';
import type { LiveTouch, Pen } from '../touch/touches';
import type { Sight, SightScene } from './sights';

export const CREW = {
  /** How far from the pole its beams show, m. */
  near: 140,
  /** Turns a second. With two beams a place is lit at most so often twice over. */
  turns: 0.45,
  zoom: 17.8,
  /** On the ground a beam shows from so near to so far, m, and by day only right beside the truck, so wide to either side, radians. */
  beam: { from: 2.6, to: 13, day: 4.2, half: 0.3 },
} as const;
const AMBER = [0xff9a1e, 0xb86410] as const;

/** Its two beams on wet ground: thinner and darker the farther off. The lamp itself is on the truck (drawings/agents.ts). */
const beams =
  (turn: number) =>
  ({ wide, tall, night, mark }: Pen) => {
    const { from, half, day } = CREW.beam;
    const to = night < 0.5 ? day : CREW.beam.to;
    const [across, down] = [Math.ceil(to / wide), Math.ceil(to / tall)];
    for (let y = -down; y <= down; y++)
      for (let x = -across; x <= across; x++) {
        const far = Math.hypot(x * wide, y * tall);
        if (far < from || far > to) continue;
        if (Math.abs(Math.sin(Math.atan2(y * tall, x * wide) - turn)) > Math.sin(half)) continue;
        const part = (far - from) / (to - from);
        if ((part < 0.4 || part > 0.75) && (x + y) % 2) continue;
        mark(part < 0.4 ? '+' : part < 0.75 ? ':' : '.', x, y, AMBER[part < 0.55 ? 0 : 1], true);
      }
  };

export class CrewLight implements Sight {
  step({ time, camera, agents, outage }: SightScene): readonly LiveTouch[] {
    const fault = outage?.fault;
    if (!outage || !fault) return [];
    outage.beacon = undefined;
    if (camera.zoom < CREW.zoom) return [];
    const { to } = localMetricProjection(fault.at);
    // Another one may still be on its way home, and others stand in their yard.
    const truck = agents.find(
      ({ vehicle, parked, arm, lng, lat }) =>
        vehicle === 'linetruck' && !parked && !arm && Math.hypot(...to([lng, lat])) < CREW.near,
    );
    if (!truck?.ahead) return [];
    const at = [
      truck.lng + (truck.ahead[0] - truck.lng) * BOOM.lamp,
      truck.lat + (truck.ahead[1] - truck.lat) * BOOM.lamp,
    ] as const;
    const turn = (time * CREW.turns * 2 * Math.PI) % (2 * Math.PI);
    outage.beacon = { at, turn };
    const it = { id: 0, at, age: time, seconds: Infinity } as const;
    return [{ ...it, layer: 'flood', under: true, draw: beams(turn) }];
  }
  clear() {}
}
