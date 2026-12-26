/** Whoever drives the tractors of a large field (lands.ts), as the frame's agents. */
import { TILLED } from '@atlas/shared';
import { drawSeedOf } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import { VEHICLES } from '../../life/vehicles';
import type { Ground } from '../../fields/land';
import { inside } from '../../wildlife/plane';
import type { LngLat, Wild, WildScene } from '../../wildlife/scene';
import { atWork, onGround, tillageAt, TILL, type LaidField } from './lands';

/** Up to how much ground a character covers, m, a tractor is a character; and how far out of the view one is still there, m. */
const FAR = 6,
  OUTSIDE = 12;
const LABELS = {
  plowed: 'Tractor plowing',
  harrowed: 'Tractor harrowing',
  planted: 'Tractor planting cane',
} as const;
/** How much dust each raises beside a car on a dirt road: the plow turns up what is still wet. */
const DUST = { plowed: 0.7, harrowed: 1.3, planted: 0.6 } as const;

export class Drivers {
  constructor(private readonly ground: Ground) {}

  update(scene: WildScene, fields: readonly LaidField[], clock: number): Wild {
    const { wide, bounds, minutes, storm } = scene;
    if (wide > FAR) return {};
    const { ground } = this;
    const added: VisibleAgent[] = [];
    // They stay where the evening or the rain has found them.
    const rests = storm || !atWork(minutes);
    for (const [i, field] of fields.entries())
      for (const { does, at, way } of tillageAt(field, clock).tractors) {
        const place = ground.lngLat(onGround(field, at));
        if (!inside(bounds, place, OUTSIDE)) continue;
        const [lng, lat] = place;
        const id = drawSeedOf(0x7ac7 + i, TILLED.indexOf(does));
        added.push({
          ...{ kind: 'vehicle', vehicle: 'tractor', lng, lat, flap: 0, drawSeed: id },
          ahead: ground.lngLat(onGround(field, [at[0] + way[0], at[1] + way[1]])),
          side: ground.lngLat(onGround(field, [at[0] - way[1], at[1] + way[0]])),
          paint: VEHICLES.tractor.paints[TILLED.indexOf(does)]!,
          pulls: TILLED.indexOf(does) as 0 | 1 | 2,
          fieldLabel: `${rests ? 'Tractor, resting' : LABELS[does]} (simulated)`,
          ...(rests ? { parked: true } : { dusty: DUST[does] }),
        });
      }
    return { added, ...(added.length && !rests && { fastest: TILL.moves }) };
  }
  poke(_at: LngLat) {}
  clear() {}
}
