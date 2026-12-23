/**
 * The water that long rain leaves standing in the city's low streets (life/flood.ts), as the main
 * thread keeps count of it. The rain of the last minutes is known from the clock (life/showers.ts),
 * so whoever opens the map or comes back to it finds the streets as everybody else does.
 */
import type { FloodsConfig } from '@atlas/shared';
import {
  FLOOD,
  floodInView,
  floodLevel,
  floodOverMap,
  lowlandsOf,
  soakSince,
  stepSoak,
  type Flood,
  type Lowland,
} from '../life/flood';

/** How hard it rains just now, 0-1, and how hard it did so many seconds ago; a storm pours. */
export type Rainfall = { rain: number; storm: boolean; ago: (seconds: number) => number };

/** After a pause as long as this, s, what fell meanwhile is told from the clock again. */
const AWAY = 20;
/** So many steps from dry to the highest, or everybody who asks would work it out anew every frame. */
const STEPS = 64;

export class Waters {
  /** Undefined while the streets are dry; the same object for as long as nothing changes. */
  flood: Flood | undefined;
  private soak: number | undefined;
  private readonly lowlands: readonly Lowland[];
  private over = floodOverMap(undefined);

  constructor(
    private readonly anchor: Flood['anchor'],
    floods: FloodsConfig | undefined,
  ) {
    this.lowlands = lowlandsOf(floods, anchor);
  }

  /** `dt` seconds later. Whether the water is any higher or lower. */
  step(dt: number, { rain, storm, ago }: Rainfall): boolean {
    if (storm) this.soak = stepSoak(this.soak ?? FLOOD.full, FLOOD.storm * rain, dt);
    else if (this.soak === undefined || dt > AWAY) this.soak = soakSince(ago);
    else this.soak = stepSoak(this.soak, rain, dt);
    return this.stand(Math.ceil(floodLevel(this.soak) * STEPS) / STEPS);
  }
  private stand(level: number): boolean {
    if (level === (this.flood?.level ?? 0)) return false;
    const { anchor, lowlands } = this;
    this.flood = level > 0 ? { level, anchor, lowlands } : undefined;
    this.over = floodOverMap(this.flood);
    return true;
  }
  /** Nothing has fallen that anyone knows of: next time it is as if the map had just been opened. */
  clear() {
    this.soak = undefined;
    this.stand(0);
  }

  /** How deep it stands on the street at a place, m; 0 where it is dry. */
  readonly depth = (lng: number, lat: number) => Math.max(0, this.over(lng, lat));
  /** For the shaders. */
  view(...grid: Parameters<typeof floodInView> extends [unknown, ...infer Rest] ? Rest : never) {
    return this.flood && floodInView(this.flood, ...grid);
  }
}
