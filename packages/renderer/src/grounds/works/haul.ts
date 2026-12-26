/** The dump truck of a yard with heaps (`Works.haul`) and the excavator that loads it (SPEC.md §4 "Fans, silos and steam"). */
import type { WorksHaul } from '@atlas/shared';
import type { Ground } from '../../fields/land';
import { poseOn, Way, type Pose } from '../../fields/way';
import { Loader, LOADS } from '../../life/depot/loader';
import { drawSeedOf } from '../../life/exhaust';
import { DRIVE, OffRoad } from '../../life/off-road';
import type { VisibleAgent } from '../../life/simulate';
import { Paint, VEHICLES } from '../../life/vehicles';

export const TIPS = {
  /** So long its bed is up, s, and after so long of that all has slid off; and so long it stands before it drives off. */
  lasts: 6,
  empty: 3.5,
  stands: 1.5,
  /** The dust it raises, as the trucks of the roads department do. */
  dust: 0.6,
  /** For so long after a click its driver waves, s. */
  waves: 2.8,
} as const;
const HALF = VEHICLES.dumptruck.length / 2;
const TAG = 0x4a13;
/** What it does now; and what the map says that it does. */
type Part = 'waits' | 'there' | 'backs' | 'tips' | 'home';
const LABELS: Record<Part, string> = {
  waits: 'waiting for gravel',
  there: 'with a load of gravel',
  backs: 'backing up',
  tips: 'emptying its load',
  home: 'going for another load',
};

export class Hauler extends OffRoad {
  part: Part = 'waits';
  private readonly ways: { there: Way; back: Way; home: Way };
  private readonly loader: Loader;
  private since = 0;
  private waved: { digger: boolean; until: number } | undefined;

  constructor(
    { digger: [lng, lat, way], heap, there, home }: WorksHaul,
    private readonly ground: Ground,
    private readonly seed: number,
  ) {
    const wayOf = (line: typeof there) => new Way(line.map((at) => ground.meters(at)));
    const ways = { there: wayOf(there), back: wayOf([there.at(-1)!, home[0]!]), home: wayOf(home) };
    super(
      poseOn((far) => ways.home.spot(far), ways.home.length, HALF * 0.55),
      HALF,
    );
    this.ways = ways;
    this.loader = new Loader({ at: ground.meters([lng, lat]), way: [Math.cos(way), Math.sin(way)] }, ground.meters(heap), seed, LOADS.buckets); // prettier-ignore
  }
  get full() {
    return this.part === 'there' || this.part === 'backs' || (this.part === 'tips' && this.since < TIPS.empty) || (this.part === 'waits' && this.loader.given > 0); // prettier-ignore
  }
  /** `works`: it is within the hours; it brings what it has on its bed away in any case. */
  step(dt: number, works: boolean) {
    this.since += dt;
    const { part, ways, loader } = this;
    const waits = part === 'waits' && (works || loader.given > 0);
    const full = loader.step(dt, waits ? this.pose : undefined, works);
    if (part === 'waits') {
      if (waits && full && this.since > TIPS.stands) this.goes('there', { way: ways.there, most: DRIVE.ahead }); // prettier-ignore
    } else if (part === 'tips') {
      if (this.since > TIPS.lasts + TIPS.stands) this.goes('home', { way: ways.home, most: DRIVE.ahead }); // prettier-ignore
    } else if (
      this.leg &&
      (part === 'home' || this.since > DRIVE.shifts) &&
      this.drive(this.leg, dt)
    )
      if (part === 'there') this.goes('backs', { way: ways.back, back: true, most: DRIVE.back });
      else this.goes(part === 'backs' ? 'tips' : 'waits');
  }
  private goes(part: Part, leg?: Parameters<OffRoad['sets']>[0]) {
    this.part = part;
    this.since = 0;
    if (leg) this.sets(leg);
  }

  agents(clock: number): VisibleAgent[] {
    const { ground, seed, part, loader, waved } = this;
    const place = ({
      at,
      way: [x, y],
    }: Pose): Pick<VisibleAgent, 'lng' | 'lat' | 'ahead' | 'side' | 'flap' | 'stays'> => {
      const [lng, lat] = ground.lngLat(at);
      return { lng, lat, ahead: ground.lngLat([at[0] + x, at[1] + y]), side: ground.lngLat([at[0] - y, at[1] + x]), flap: 0, stays: true }; // prettier-ignore
    };
    const waves = (digger: boolean): Pick<VisibleAgent, 'emoji'> =>
      waved?.digger === digger && clock < waved.until && clock >= waved.until - TIPS.waves
        ? { emoji: { id: `haul/${seed}/${waved.until}`, subject: 'driver', mood: 'wave', poke: true } } // prettier-ignore
        : {};
    const up = part === 'tips' && this.since < TIPS.lasts;
    return [
      {
        ...{ ...place(this.pose), kind: 'vehicle', vehicle: 'dumptruck', paint: Paint.yellow },
        ...{
          drawSeed: drawSeedOf(TAG, seed),
          fieldLabel: `Dump truck ${LABELS[part]} (simulated)`,
        },
        ...(this.v > 1 && { dusty: TIPS.dust }),
        ...(part === 'backs' && { backs: true }),
        ...(part === 'tips' && { tips: up }),
        ...(this.full && { hauls: 'gravel' }),
        ...waves(false),
      },
      {
        ...{ ...place(loader.pose), kind: 'vehicle', vehicle: 'excavator', paint: Paint.yellow },
        ...(!loader.busy && { parked: true }),
        arm: { to: ground.lngLat(loader.to), high: loader.high, full: loader.full },
        ...{ drawSeed: drawSeedOf(TAG + 1, seed), fieldLabel: `Excavator ${loader.busy ? 'moving gravel' : 'waiting'} (simulated)` }, // prettier-ignore
        ...waves(true),
      },
    ];
  }
  /** The visitor touched a place: whether it was one of the two, whose driver waves then, also in a storm (`WildScene.clock`). */
  wave([x, y]: readonly [number, number], clock: number): boolean {
    for (const [digger, { at }] of [
      [false, this.pose],
      [true, this.loader.pose],
    ] as const)
      // prettier-ignore
      if (Math.hypot(at[0] - x, at[1] - y) < HALF) {
        this.waved = { digger, until: clock + TIPS.waves };
        return true;
      }
    return false;
  }
}
