/**
 * Somebody among the vegetables (SPEC.md §4 "Rice plots"): they go down one path between the beds and
 * then another, and stop on the way. In the morning and late in the day they water, else they weed
 * and pick. Which path it is and how far they are go by the farm and its clock.
 */
import { PEOPLE } from '../../life/config';
import { drawSeedOf, sample } from '../../life/exhaust';
import { walkFlap } from '../../life/people';
import type { VisibleAgent } from '../../life/simulate';
import type { LiveTouch, Pen } from '../../touch/touches';
import { inside } from '../../wildlife/plane';
import type { LngLat, WildCue } from '../../wildlife/scene';
import { onTrip, tripFlap } from '../commute';
import type { Farm } from '../farms';
import { PLANTER } from '../figures/planters';
import { inFarm, type Spot } from '../land';
import { farmsWith, hailReach, stand, type Crew, type FieldScene, type Harvest } from '../scene';

/** How wide a bed is with its path, m: twin of the ground's (shader.ts). */
export const BED = 2.6;
const ROUND = {
  /** One path: how long it takes, s, the way there first; how fast they go between two stops, m/s. */
  seconds: 210,
  comes: 40,
  stops: 7,
  /** The share of the time at each stop, before they go on. */
  stays: 0.72,
  far: 5,
  /** They water before and after these minutes of the day, and how far ahead of them it falls, m. */
  water: [10 * 60, 15.5 * 60],
  reach: 1.5,
  /** How long they show that they were clicked, s. */
  minds: 2.8,
} as const;
const Dice = { bed: 621, end: 622, shirt: 623, hat: 624, drop: 625, side: 626 } as const;
const SHIRTS = [0xf2a03f, 0x72c8f7, 0xf1efe6, 0xe86a6a, 0x9dbb8e] as const;
const WATER = [0x9fd8ff, 0x6fb8ee, 0xd4f0ff] as const;

const lengthOf = (path: readonly Spot[]) =>
  path.reduce((sum, [x, y], i) => sum + (i ? Math.hypot(x - path[i - 1]![0], y - path[i - 1]![1]) : 0), 0); // prettier-ignore

/** Where they are, which way they look, and what they are at `time` s into the farm's work. */
export function growerAt(farm: Farm, time: number) {
  const { seed, order, turned } = farm;
  const round = Math.floor(time / ROUND.seconds),
    into = time - round * ROUND.seconds;
  /** The path of a round, from where to where: along the water, whichever way the farm lies. */
  const pathOf = (round: number): [Spot, Spot] => {
    const { at, size } = order[((round % order.length) + order.length) % order.length]!;
    const [along, across] = turned ? [1, 0] : [0, 1];
    const beds = Math.max(1, Math.floor(size[across]! / BED));
    const row = at[across]! + (Math.floor(sample(seed, round, Dice.bed) * beds) + 0.09) * BED;
    const ends = [at[along]! + 0.6, at[along]! + size[along]! - 0.6] as const;
    const back = sample(seed, round, Dice.end) < 0.5;
    const spot = (end: number): Spot => (turned ? [row, end] : [end, row]);
    return back ? [spot(ends[1]), spot(ends[0])] : [spot(ends[0]), spot(ends[1])];
  };
  const [from, to] = pathOf(round);
  const [, last] = pathOf(round - 1);
  const ahead = (a: Spot, b: Spot): Spot => {
    const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / far, (b[1] - a[1]) / far];
  };
  if (into < ROUND.comes) {
    // Along the end of the beds first, and only then beside them.
    const corner: Spot = turned ? [from[0], last[1]] : [last[0], from[1]];
    const path = [last, corner, from];
    let left = (into / ROUND.comes) * lengthOf(path);
    const walked = left;
    for (let i = 1; i < path.length; i++) {
      const [a, b] = [path[i - 1]!, path[i]!];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (left > long && i < path.length - 1) {
        left -= long;
        continue;
      }
      const way = long > 0.01 ? ahead(a, b) : ahead(from, to);
      const gone = Math.min(left, long);
      return { round, stop: -1, at: [a[0] + way[0] * gone, a[1] + way[1] * gone] as Spot, way, walked, works: false }; // prettier-ignore
    }
  }
  const way = ahead(from, to),
    far = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const along = ((into - ROUND.comes) / (ROUND.seconds - ROUND.comes)) * ROUND.stops;
  const stop = Math.floor(along),
    goes = Math.max(0, (along - stop - ROUND.stays) / (1 - ROUND.stays));
  const gone = ((stop + goes) / ROUND.stops) * far;
  return {
    round,
    stop,
    at: [from[0] + way[0] * gone, from[1] + way[1] * gone] as Spot,
    way,
    walked: gone,
    works: goes === 0,
  };
}

/** Out of the can, in a small arc that goes to and fro: `way` on the map, a meter long. */
const shower =
  (id: number, clock: number, [u, v]: Spot) =>
  ({ mark, wide, tall }: Pen) => {
    const swing = 0.5 * Math.sin(clock * 1.7 + id);
    for (let i = 0; i < 9; i++) {
      const drop = Math.floor(clock * 7 + sample(id, i, Dice.drop) * 7);
      const dice = (tag: number) => sample(id + drop, i * 4 + tag, Dice.drop);
      const far = ROUND.reach * (0.55 + 0.75 * dice(0)),
        turn = swing + (dice(1) - 0.5) * 0.9;
      const [x, y] = [u * Math.cos(turn) - v * Math.sin(turn), u * Math.sin(turn) + v * Math.cos(turn)]; // prettier-ignore
      mark(["'", '.', ':', ','][Math.floor(dice(2) * 4)]!, (x * far) / wide, (y * far) / tall, WATER[Math.floor(dice(3) * 3)]!); // prettier-ignore
    }
    mark('u', (u * 0.55) / wide, (v * 0.55) / tall, 0xb8c4cc);
  };

export class Growers implements Crew {
  readonly commutes = true;
  private poked: LngLat | undefined;
  private clicked = new Map<number, number>();
  /** The stop at which each was last heard. */
  private heard = new Map<number, string>();

  update(scene: FieldScene): Harvest {
    const { clock, ground, wide, minutes, worked, rain } = scene;
    const click = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    for (const [id, at] of this.clicked)
      if (clock < at || clock > at + ROUND.minds) this.clicked.delete(id);
    if (wide > ROUND.far) return {};
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const heard = new Map<number, string>();
    // Nobody waters in the rain.
    const waters = (minutes < ROUND.water[0] || minutes >= ROUND.water[1]) && rain < 0.05;
    for (const farm of farmsWith(scene, 'tend')) {
      if (!scene.out(farm)) continue;
      const { seed } = farm;
      const id = drawSeedOf(seed, 60);
      const now = growerAt(farm, worked(farm) + sample(seed, 0, Dice.end) * ROUND.seconds);
      const trip = scene.trip(farm);
      const { at, way } = onTrip(trip, now.at, now.way);
      const { ahead, ...place } = stand(ground, farm, at, way);
      if (!inside(scene.bounds, [place.lng, place.lat], 4)) continue;
      const [x, y] = inFarm(farm, at);
      if (click && Math.hypot(x - click[0], y - click[1]) < hailReach(wide)) this.clicked.set(id, clock); // prettier-ignore
      const since = this.clicked.get(id);
      const step = trip && tripFlap(trip, 0.2, PEOPLE.stride);
      const walks = step !== undefined || !now.works;
      const works = !walks && since === undefined;
      const colors = [SHIRTS[Math.floor(sample(id, 0, Dice.shirt) * SHIRTS.length)]!, 0x86a8dc, 0xf0c040] as const; // prettier-ignore
      const drawn = walks
        ? { figure: PLANTER.walks, step: step ?? walkFlap(now.walked, PEOPLE.stride), colors }
        : since !== undefined
          ? { figure: PLANTER.stands, step: 8 + (Math.floor((clock - since) * 3) & 1), colors }
          : waters
            ? { figure: PLANTER.stands, step: 0, colors }
            : { figure: PLANTER.plants, step: Math.floor(clock * 1.4) & 1, colors: [colors[0], 0x7fe05a, colors[2]] as const }; // prettier-ignore
      // They look at the bed beside the path.
      const side = sample(seed, now.round * 16 + now.stop, Dice.side) < 0.5 ? 1 : -1;
      const beside: Spot = [-way[1] * side, way[0] * side];
      const turned = works ? stand(ground, farm, at, beside).ahead : ahead;
      added.push({
        kind: 'person',
        ...place,
        ahead: turned,
        flap: walks ? drawn.step : 0,
        drawSeed: id,
        stays: true,
        fieldLabel: walks
          ? 'Vegetable farmer (simulated)'
          : waters
            ? 'Farmer watering vegetables (simulated)'
            : 'Farmer picking vegetables (simulated)',
        drawn: [{ ...drawn, bare: true }],
        ...(since !== undefined && {
          emoji: { id: `grower/${id}/${since}`, subject: 'person', mood: waters ? 'wave' : 'harvest', poke: true }, // prettier-ignore
        }),
      });
      if (!works || !waters) continue;
      const [bx, by] = inFarm(farm, [at[0] + beside[0], at[1] + beside[1]]);
      const { lng, lat } = place;
      touches.push({
        id,
        at: [lng, lat],
        age: 0,
        seconds: Infinity,
        layer: 'over',
        draw: shower(id, clock, [bx - x, by - y]),
      });
      const stop = `${now.round}/${now.stop}`;
      heard.set(id, stop);
      const before = this.heard.get(id);
      if (before !== undefined && before !== stop) cues.push({ kind: 'sprinkle', id, lng, lat });
    }
    // Whoever only walks to the next stop is still known.
    for (const { drawSeed } of added)
      if (!heard.has(drawSeed!)) heard.set(drawSeed!, this.heard.get(drawSeed!) ?? '');
    this.heard = heard;
    return { added, touches, cues };
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.clicked.clear();
    this.heard.clear();
  }
}
