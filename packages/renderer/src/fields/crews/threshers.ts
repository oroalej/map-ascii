/**
 * The threshers of the farms whose rice is cut, on a map that leans (threshing.ts): the machine at the
 * corner, whoever feeds it from the stack, the straw that it throws and the heap of that. The rest of
 * the harvest is the reapers', whose plan this goes by.
 */
import { drawSeedOf, sample } from '../../life/exhaust';
import { walkFlap } from '../../life/people';
import type { VisibleAgent } from '../../life/simulate';
import { apart } from '../../math';
import type { SoundingPlace } from '../../surroundings';
import type { LiveTouch } from '../../touch/touches';
import { inside } from '../../wildlife/plane';
import type { LngLat } from '../../wildlife/scene';
import { onTrip } from '../commute';
import type { Farm } from '../farms';
import { REAPER } from '../figures/reapers';
import { inFarm, ofFarm, type Spot } from '../land';
import { farmsWith, stand, type Crew, type FieldScene, type Harvest } from '../scene';
import { BURST, FAR, roundAt, scatter, SHIRTS, stackArt, STRAW, touchOf, TROUSERS, type Burst, type Plan, type Reapers } from './reapers'; // prettier-ignore
import { atMachine, cornerPlace, feederAt, FLIES, HEAP, heaped, machine, PLACES, sacks, strawArc, threshedAt } from './threshing'; // prettier-ignore

/** Which of a farm's people feeds it; how long they wave, s; and how near a click has to be, m or characters. */
const FEEDER = 21,
  WAVES = 3.4,
  NEAR = { meters: 1.7, characters: 2 } as const;
const Dice = { shirt: 671, waits: 672 } as const;

export class Threshers implements Crew {
  readonly commutes = true;
  private poked: LngLat | undefined;
  /** When each was clicked, s. */
  private clicked = new Map<number, number>();
  private bursts: Burst[] = [];
  private machines: { at: LngLat; farm: Farm; middle: Spot }[] = [];
  private scene: Pick<FieldScene, 'ground' | 'wide'> | undefined;

  constructor(private reapers: Pick<Reapers, 'planOf'>) {}

  update(scene: FieldScene): Harvest {
    const { ground, wide, time, bounds } = scene;
    const click = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    [this.scene, this.machines] = [scene, []];
    if (!scene.leans || wide > FAR.stack) return {};
    this.bursts = this.bursts.filter(({ since }) => time >= since && time - since < BURST.seconds);
    for (const [id, at] of this.clicked)
      if (time < at || time > at + WAVES) this.clicked.delete(id);
    const touches: LiveTouch[] = [];
    const added: VisibleAgent[] = [];
    const places: SoundingPlace[] = [];
    let flies = false;
    for (const farm of farmsWith(scene, 'reap')) {
      const plan = this.reapers.planOf(farm, 'reap');
      const middle = cornerPlace(plan, PLACES.middle);
      const at = ground.mapIn(farm, middle);
      if (!inside(bounds, at, 12)) continue;
      const near = this.reach(wide);
      const on = click && ofFarm(farm, click);
      if (on && apart(on, middle) < near && atMachine(plan, on)) {
        this.clicked.set(drawSeedOf(farm.seed, FEEDER), time);
        this.bursts.push({ ...BURST, map: at, paints: HEAP.paints, wind: blowing(scene), since: time, seed: drawSeedOf(farm.seed ^ FEEDER, Math.floor(time * 8)) }); // prettier-ignore
      }
      this.machines.push({ at, farm, middle });
      const { runs, ...state } = threshedAt(plan, roundAt(farm, 'reap', scene.worked(farm)));
      // Whoever comes along at night finds it as they left it.
      const out = scene.out(farm);
      const works = out && !scene.trip(farm) && runs !== undefined;
      this.lying(scene, farm, plan, { ...state, at }, touches);
      if (works) {
        places.push({ kind: 'thresher', lng: at[0], lat: at[1] });
        if (wide <= FLIES.far) {
          flies = true;
          const { mouth, heap } = PLACES;
          const off = onMap(farm, plan, [heap[0] - mouth[0], heap[1] - mouth[1]]);
          const high = HEAP.high * Math.sqrt(state.heap);
          touches.push(touchOf(drawSeedOf(farm.seed, 93), ground.mapIn(farm, cornerPlace(plan, mouth)), 'over', strawArc(farm.seed, scene.clock, off, high, blowing(scene)))); // prettier-ignore
        }
      }
      if (out) added.push(this.feeder(scene, farm, plan, runs));
    }
    for (const burst of this.bursts)
      touches.push(touchOf(burst.seed, burst.map, 'over', (pen) => scatter(pen, burst, time - burst.since))); // prettier-ignore
    return {
      added,
      touches,
      places,
      ...(this.machines.length && { seen: ['thresher'] as const }),
      ...((flies || this.bursts.length) && { fastest: FLIES.fastest }),
    };
  }

  /** The heap, the sacks and the machine itself. */
  private lying(
    scene: FieldScene,
    farm: Farm,
    plan: Plan,
    { heap, done, at }: { heap: number; done: number; at: LngLat },
    touches: LiveTouch[],
  ) {
    const { ground, wide } = scene;
    const { seed, down: turned } = farm;
    const place = (spot: Spot) => ground.mapIn(farm, cornerPlace(plan, spot));
    const size = Math.sqrt(heap);
    if (size > 0.1)
      touches.push(...heaped(drawSeedOf(seed, 95), place(PLACES.heap), { radius: HEAP.radius * size, high: HEAP.high * size, key: 'straw', paints: HEAP.paints }, scene, (across, down) => stackArt('reap', across, down, turned))); // prettier-ignore
    if (wide <= FAR.straw)
      touches.push(touchOf(drawSeedOf(seed, 94), place(PLACES.sacks), 'ground', sacks(done, onMap(farm, plan, [1, 0])))); // prettier-ignore
    touches.push(...machine(drawSeedOf(seed, 96), at, plan, turned, scene));
  }

  private feeder(
    scene: FieldScene,
    farm: Farm,
    plan: Plan,
    runs: number | undefined,
  ): VisibleAgent {
    const { time, ground, clock } = scene;
    const { seed } = farm;
    const id = drawSeedOf(seed, FEEDER);
    const trip = scene.trip(farm);
    const { at, way, walked, does, laden } = feederAt(plan, runs);
    const now = onTrip(trip, at, way);
    const since = this.clicked.get(id);
    const walks = does === 'walks' || !!trip;
    const step = walkFlap(walked + (trip?.walked ?? 0), 0.7);
    const waits = sample(seed, Math.floor(clock / 2.3), Dice.waits) < 0.6 ? 0 : 1;
    const pose =
      since !== undefined
        ? { figure: REAPER.stands, step: Math.floor(time / 0.4) & 1 ? 9 : 8 }
        : walks
          ? { figure: REAPER.walks, step }
          : does === 'waits'
            ? { figure: REAPER.stands, step: waits }
            : { figure: REAPER.gathers };
    const shirt = SHIRTS[Math.floor(sample(seed, 0, Dice.shirt) * SHIRTS.length)]!;
    return {
      kind: 'person',
      ...stand(ground, farm, now.at, now.way),
      flap: walks ? step : 0,
      drawSeed: id,
      stays: true,
      fieldLabel: runs === undefined ? 'Farmer at a rice thresher (simulated)' : 'Farmer feeding a rice thresher (simulated)', // prettier-ignore
      drawn: [
        { ...pose, colors: [shirt, TROUSERS, STRAW] },
        ...(laden && !trip
          ? [{ figure: REAPER.armful, colors: HEAP.paints, bare: true as const }]
          : []),
      ],
      ...(since !== undefined && {
        emoji: { id: `thresher/${id}/${since}`, subject: 'person', mood: 'harvest', poke: true },
      }),
    };
  }

  private reach = (wide: number) => Math.max(NEAR.meters, NEAR.characters * wide);
  minds(at: LngLat): boolean {
    const { scene } = this;
    if (!scene) return false;
    const land = scene.ground.meters(at);
    return this.machines.some(({ farm, middle }) => apart(ofFarm(farm, land), middle) < this.reach(scene.wide)); // prettier-ignore
  }
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = this.scene = undefined;
    this.clicked.clear();
    [this.bursts, this.machines] = [[], []];
  }
}
/** So many m along and across from the farm's corner, as that lies on the map: east and south. */
function onMap(farm: Farm, plan: Plan, off: Spot): Spot {
  const [[x, y], [u, v]] = [inFarm(farm, cornerPlace(plan, off)), inFarm(farm, plan.corner)];
  return [x - u, y - v];
}
const blowing = ({ wind }: FieldScene): Spot => [wind.dir[0] * wind.strength, wind.dir[1] * wind.strength]; // prettier-ignore
