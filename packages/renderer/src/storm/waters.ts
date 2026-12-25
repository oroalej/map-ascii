/**
 * The water that long rain leaves standing in the city's low streets (life/flood.ts), as the main
 * thread keeps count of it. The rain of the last minutes is known from the clock (life/showers.ts),
 * so whoever opens the map or comes back to it finds the streets as everybody else does: the mud too
 * that the water has left where it stood (life/mire.ts).
 */
import type { FloodsConfig } from '@atlas/shared';
import {
  FLOOD,
  floodInView,
  floodLevel,
  floodOverMap,
  lowlandsOf,
  metersFrom,
  stepSoak,
  type Flood,
  type FloodView,
  type Lowland,
} from '../life/flood';
import { muddyAt, stepMire, type Mire } from '../life/mire';

/** How hard it rains just now, 0-1, and how hard it did so many seconds ago; a storm pours. */
export type Rainfall = { rain: number; storm: boolean; ago: (seconds: number) => number };

/** After a pause as long as this, s, what fell meanwhile is told from the clock. */
const AWAY = 20;
/**
 * So many steps from dry to the highest, or everybody who asks would work it out anew every frame.
 * Only what is drawn goes by the water as it is, so that its edge creeps.
 */
const STEPS = 64;
/** How long ago the rain no longer matters, and how finely it is told until then, s. */
const PAST = { from: 24 * 60, step: 5 } as const;

export class Waters {
  /** Undefined while the streets are dry; the same object for as long as nothing changes. */
  flood: Flood | undefined;
  /** How high it stood lately, and for how long it has been going down; none once that is all dry. */
  mire: Mire | undefined;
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
    if (storm) this.pour(FLOOD.storm * rain, dt, FLOOD.full);
    else {
      if (dt >= PAST.from) this.soak = this.mire = undefined;
      const missed = this.soak === undefined ? PAST.from : dt > AWAY ? dt : 0;
      for (let from = missed; from > 0; from -= PAST.step)
        this.pour(ago(from), Math.min(from, PAST.step));
      if (!missed) this.pour(rain, dt);
    }
    return this.stand(Math.ceil(this.height * STEPS) / STEPS);
  }
  /** `dt` seconds of rain as hard as this, on what the ground holds already, or on `otherwise`. */
  private pour(rain: number, dt: number, otherwise = 0) {
    const most = otherwise ? FLOOD.full : FLOOD.shower;
    this.soak = stepSoak(this.soak ?? otherwise, rain, dt, most);
    this.mire = stepMire(this.mire, this.height, rain, dt);
  }
  private get height() {
    return floodLevel(this.soak ?? 0);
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
    this.soak = this.mire = undefined;
    this.stand(0);
  }

  /** How deep it stands on the street at a place, m; 0 where it is dry. */
  readonly depth = (lng: number, lat: number) => Math.max(0, this.over(lng, lat));
  /** Whether mud lies at a place that is out of the water, on a street or `beside` it. */
  muddy(lng: number, lat: number, beside: boolean): boolean {
    const { mire, anchor, lowlands } = this;
    // While the water stands at its highest it has left nothing yet.
    if (!mire || mire.peak <= this.height) return false;
    return muddyAt(metersFrom(anchor, lng, lat), beside, mire, lowlands);
  }
  /** For the shaders: the water, and its mud, for longer than there is any water. */
  view(
    ...grid: Parameters<typeof floodInView> extends [unknown, ...infer Rest] ? Rest : never
  ): FloodView | undefined {
    const { flood, mire, anchor, lowlands } = this;
    if (!flood && !mire) return undefined;
    return { ...floodInView({ level: this.height, anchor, lowlands }, ...grid), mire };
  }
}
