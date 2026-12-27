import type { Activity } from '../config';
import { onYards } from '../crowds/yard-ground';
import type { LngLatBounds } from '../procession';
import type { LifeWeather, VisibleAgent, WorldGroundGuard } from '../simulate';
import { LotBubbles } from './bubbles';
import type { Errand } from './errand';
import { LotPeople } from './people';
import { planLots } from './plan';
import { TileLots } from './tile-lots';
import type { Lot, LotCar, LotConfig, LotPlan, LotSight, LotWorld, Mover, TileLife } from './types';

/** The parking lots of all tiles in view (SPEC.md §4 "Parking lots"). */
export class ParkingLots {
  readonly bubbles: LotBubbles;
  readonly people: LotPeople;
  private config: LotConfig | undefined;
  private tiles = new WeakMap<TileLife, TileLots>();
  /** Of tiles that have yet to join. */
  private readonly plans = new WeakMap<TileLife, LotPlan>();
  private readonly busy = new Map<object, Errand>();
  private readonly open = new Map<LotCar, number>();
  private readonly left = new WeakMap<Mover, number>();
  /** Those that things move on. */
  private awake = new Set<TileLots>();
  /** As the hours were at the last look, for tiles that are new since. */
  private levels: { now: Activity | undefined } | undefined;

  constructor(private readonly world: LotWorld) {
    this.bubbles = new LotBubbles(world);
    this.people = new LotPeople(world, this.bubbles);
  }

  /** What the city has; without it no car comes or goes. */
  configure(config: LotConfig | undefined) {
    this.config = config;
    this.people.configure(config);
    if (config) for (const life of this.world.tiles()) this.adopt(life);
    else {
      for (const life of this.world.tiles()) this.tiles.get(life)?.close();
      this.clear();
    }
  }

  /** Lays the lots of a tile out while that is still being prepared, as it takes a while. */
  *prepare(life: TileLife): Generator<void, void, void> {
    if (!this.config) return;
    yield;
    this.plans.set(life, planLots(life, this.yards(life)));
  }

  /** The ground of terminals there. */
  private readonly yards = (life: TileLife) => onYards(this.world.terminals?.() ?? [], life);

  /** A new tile: its lots are laid out, and its cars there from now on come and go. */
  adopt(life: TileLife): void {
    if (!this.config || this.tiles.has(life)) return;
    const yards = this.yards(life);
    const lots = new TileLots(life, this.plans.get(life) ?? planLots(life, yards), {
      world: this.world,
      people: this.people,
      bubbles: this.bubbles,
      busy: this.busy,
      open: this.open,
      left: this.left,
    });
    this.tiles.set(life, lots);
    lots.takeOver(yards);
    if (!lots.lots.length) return;
    life.lots = lots;
    if (this.levels) lots.fill(this.levels.now);
  }

  /** As full as this hour has them, for lots nobody has filled yet or whose clock was turned. */
  fill(levels: Activity | undefined): void {
    if (!this.config) return;
    if (this.levels?.now === levels) return;
    this.levels = { now: levels };
    for (const life of this.world.tiles()) this.tiles.get(life)?.fill(levels);
  }

  step(
    dt: number,
    guard: WorldGroundGuard,
    zoom: number | undefined,
    bounds: LngLatBounds | undefined,
    minutes: number | undefined,
  ): void {
    if (!this.config || !this.levels) return;
    const full = new Set<Lot>();
    const clock = this.world.clock();
    const awake = new Set<TileLots>();
    for (const life of this.world.tiles()) {
      const lots = this.tiles.get(life);
      if (!lots?.lots.length) continue;
      awake.add(lots);
      lots.step(dt, guard, zoom, bounds);
      for (const lot of lots.lots) if (lot.isFull(clock)) full.add(lot.lot);
    }
    for (const lots of this.awake) if (!awake.has(lots)) lots.rest();
    this.awake = awake;
    for (const [car, until] of this.open) if (clock >= until) this.open.delete(car);
    this.people.step(dt, zoom, bounds, minutes, full);
  }

  /** Lamps, bubbles and what they are up to, for a car of a lot or one that looks for a bay. */
  dress(owner: object, agent: VisibleAgent): void {
    if (!this.config) return;
    if (this.open.has(owner as LotCar)) agent.parking = 'doors';
    this.busy.get(owner)?.dress(agent);
    this.bubbles.dress(owner, agent, this.world.emojiClock());
  }

  show(weather: LifeWeather, bounds: LngLatBounds | undefined, room: number): LotSight[] {
    return this.config ? this.people.show(weather, bounds, room) : [];
  }

  clear(): void {
    this.tiles = new WeakMap();
    this.awake.clear();
    this.busy.clear();
    this.open.clear();
    this.levels = undefined;
    this.people.clear();
  }
}
