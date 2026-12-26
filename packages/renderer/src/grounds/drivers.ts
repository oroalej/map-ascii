/** Whoever drives over the large fields (tilled/, open/harvest.ts), as the frame's agents. */
import type { VisibleAgent } from '../life/simulate';
import type { Ground, Spot } from '../fields/land';
import { HAIL, hailReach } from '../fields/scene';
import { apart } from '../math';
import { inside } from '../wildlife/plane';
import type { LngLat, Wild, WildScene } from '../wildlife/scene';

/** Up to how much ground a character covers, m, a machine is a character; and how far out of the view one is still there, m. */
const FAR = 6,
  OUTSIDE = 12;
/** From its middle to the end of its hood, m. */
const HOOD = 2.5;

export type Machine = {
  id: number;
  /** Where it is on the ground, m, and a meter ahead of it from there. */
  at: Spot;
  way: Spot;
  /** Whether somebody is on it: else it stands where the evening or the rain has found it. */
  busy: boolean;
  look: Pick<VisibleAgent, 'vehicle' | 'paint' | 'pulls'>;
  label: string;
  /** How much dust it raises beside a car on a dirt road. */
  dust: number;
};

export class Drivers {
  private poked: LngLat | undefined;
  /** Who was clicked, and when. */
  private readonly hailed = new Map<number, number>();

  constructor(private readonly ground: Ground) {}

  /** `fastest`: how fast one of them ever goes, m/s. */
  update(scene: WildScene, machines: () => readonly Machine[], fastest: number): Wild {
    const { wide, bounds } = scene,
      { ground, hailed } = this;
    const click = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    for (const [id, at] of hailed) if (Math.abs(scene.clock - at) > HAIL.seconds) hailed.delete(id);
    if (wide > FAR) return {};
    const added: VisibleAgent[] = [];
    let busy = false;
    for (const machine of machines()) {
      const { id, at, way } = machine;
      const place = ground.lngLat(at);
      if (!inside(bounds, place, OUTSIDE)) continue;
      const [lng, lat] = place;
      busy ||= machine.busy;
      if (click && machine.busy && apart(click, at) < HOOD + hailReach(wide)) hailed.set(id, scene.clock); // prettier-ignore
      const since = hailed.get(id);
      added.push({
        ...{ kind: 'vehicle', lng, lat, flap: 0, drawSeed: id, ...machine.look },
        ahead: ground.lngLat([at[0] + way[0], at[1] + way[1]]),
        side: ground.lngLat([at[0] - way[1], at[1] + way[0]]),
        fieldLabel: `${machine.label} (simulated)`,
        ...(since !== undefined && { emoji: { id: `${machine.look.vehicle}/${id}/${since}`, subject: 'driver', mood: 'wave', poke: true } }), // prettier-ignore
        ...(machine.busy ? { dusty: machine.dust } : { parked: true }),
      });
    }
    return { added, ...(busy && { fastest }) };
  }
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.hailed.clear();
  }
}
