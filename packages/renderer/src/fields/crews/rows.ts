/**
 * Somebody who leads their carabao through the corn or the cane while it stands over their heads
 * (SPEC.md §4 "Rice plots"), only on a map that leans: down one row and back up another, with a stop
 * here and there. The crop hides both of them (drawings/upright.ts), so all there is to follow is how
 * the leaves shake, until they come out at the end of the row. Which row it is and how far they are go
 * by the farm and its clock.
 */
import { PEOPLE } from '../../life/config';
import { drawSeedOf, sample } from '../../life/exhaust';
import { walkFlap } from '../../life/people';
import type { VisibleAgent } from '../../life/simulate';
import { VEHICLES } from '../../life/vehicles';
import type { LiveTouch } from '../../touch/touches';
import { inside } from '../../wildlife/plane';
import type { LngLat, WildCue } from '../../wildlife/scene';
import { onTrip } from '../commute';
import { Look, toneOf, type Farm } from '../farms';
import { PLANTER } from '../figures/planters';
import { along, inFarm, LAND, lengthOf, wayRound, type Spot } from '../land';
import { hailReach, stand, type Crew, type FieldScene, type Harvest } from '../scene';
import { tallOf } from '../stand/heights';
import { lagOf, waves, type Wave } from './reapers';

const ROUND = {
  /** One row, with the way there: how long it takes, s, and how fast they go, m/s. */
  seconds: 95,
  goes: 1,
  /** They stop so often on the way down a row, and of the time from one stop to the next stand for this share. */
  stops: 3,
  stays: 0.25,
  /** How far behind them the animal is, m, and how far before the end of a row they turn. */
  rope: 2.9,
  ends: 0.5,
  /** Over how many of the farms somebody goes, and up to how much ground to a character, m. */
  farms: 0.5,
  far: 3.6,
} as const;
/** The lowest crop that hides somebody, m; and of the leaves that shake: how many, how far off, m, how often, and from how near. */
const HIDES = 1.7,
  SHAKES = { leaves: 10, stands: 3, off: 0.95, rate: 6, far: 1 } as const;
const SHIRTS = [0xf2a03f, 0x72c8f7, 0xf1efe6, 0xe86a6a, 0x9dbb8e] as const;
const LEAVES = ['/', '\\', 'Y', '~', '<', '>'] as const;
const among = <Of>(all: readonly Of[], dice: number): Of => all[Math.floor(dice * all.length)]!;
const Dice = { farm: 641, row: 642, shirt: 643, coat: 644, leaf: 645, start: 646 } as const;

/** Whether somebody goes about in what stands on a farm: it is tall, and nobody cuts it. */
export const walked = (farm: Farm): boolean =>
  !farm.job &&
  !farm.mixed &&
  tallOf(farm.look, farm.tone) >= HIDES &&
  sample(farm.seed, 0, Dice.farm) < ROUND.farms &&
  farm.order.length > 0;

/** Where the row of a round starts and ends, and the way to it from the last one's. */
function rowOf(farm: Farm, round: number): [Spot, Spot] {
  const { seed, order } = farm;
  const { at, size } = order[((round % order.length) + order.length) % order.length]!;
  const y = at[1] + size[1] * (0.12 + 0.76 * sample(seed, round, Dice.row));
  const ends = [at[0] + ROUND.ends, at[0] + size[0] - ROUND.ends] as const;
  return round & 1 ? [[ends[1], y], [ends[0], y]] : [[ends[0], y], [ends[1], y]]; // prettier-ignore
}
/** A row that is twice as long takes twice as long. */
const secondsOf = ({ long }: Farm) => (ROUND.seconds * long) / LAND.block;
/** Where both are `time` s into the farm's work, which way they go, how far they have walked, m, and what for. */
export function pairAt(farm: Farm, time: number) {
  const seconds = secondsOf(farm);
  const round = Math.floor(time / seconds),
    into = time - round * seconds;
  const last = rowOf(farm, round - 1),
    row = rowOf(farm, round);
  // Along the end of the rows first, and only then into the next one.
  const comes = wayRound(farm, last[1], [last[1][0], row[0][1]], row[0]);
  const [behind, there, down] = [lengthOf(last), lengthOf(comes), lengthOf(row)];
  const takes = Math.min(there / ROUND.goes, 0.6 * seconds);
  let gone = (there * into) / takes,
    stop = -1,
    walks = true;
  if (into >= takes) {
    const done = ((into - takes) / (seconds - takes)) * ROUND.stops;
    stop = Math.floor(done);
    const goes = Math.max(0, (done - stop - ROUND.stays) / (1 - ROUND.stays));
    walks = goes > 0;
    gone = there + ((stop + goes) / ROUND.stops) * down;
  }
  const way = [last[0], ...comes, row[1]];
  const place = (far: number) => ({ ...along(way, far), walked: far });
  return {
    round,
    stop,
    walks,
    farmer: place(behind + gone),
    animal: place(behind + gone - ROUND.rope),
  };
}

export class RowWalkers implements Crew {
  readonly commutes = true;
  private poked: LngLat | undefined;
  /** Whom was clicked: they stand still, and then make up for it. */
  private waved = new Map<number, Wave>();
  /** The stop at which each was last heard. */
  private heard = new Map<number, string>();

  update(scene: FieldScene): Harvest {
    const { time, ground, wide, worked } = scene;
    const click = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    if (!scene.standing?.length || wide > ROUND.far) return {};
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const heard = new Map<number, string>();
    for (const farm of scene.standing) {
      if (!scene.out(farm)) continue;
      const { seed } = farm;
      const id = drawSeedOf(seed, 64);
      const wave = this.waved.get(id);
      const pair = pairAt(farm, worked(farm) + sample(seed, 0, Dice.start) * secondsOf(farm) - lagOf(wave, time)); // prettier-ignore
      const trip = scene.trip(farm);
      const [man, beast] = [pair.farmer, pair.animal].map(({ at, way }) => onTrip(trip, at, way));
      const place = stand(ground, farm, man!.at, man!.way);
      const animal = stand(ground, farm, beast!.at, beast!.way);
      if (!inside(scene.bounds, [place.lng, place.lat], 6)) continue;
      const [x, y] = inFarm(farm, man!.at);
      if (
        click &&
        !trip &&
        !waves(wave, time) &&
        Math.hypot(x - click[0], y - click[1]) < hailReach(wide)
      )
        this.waved.set(id, { since: time, lag: lagOf(wave, time) });
      const stops = !trip && waves(this.waved.get(id), time);
      const since = stops ? this.waved.get(id)!.since : undefined;
      const walks = !stops && (!!trip || pair.walks);
      const flap = walkFlap(pair.farmer.walked + (trip?.walked ?? 0), PEOPLE.stride);
      const colors = [among(SHIRTS, sample(id, 0, Dice.shirt)), 0x86a8dc, 0xf0c040] as const; // prettier-ignore
      added.push(
        {
          kind: 'person',
          vehicle: 'carabao',
          paint: among(VEHICLES.carabao.paints, sample(seed, 0, Dice.coat)),
          ...animal,
          flap: walks ? Math.floor((pair.animal.walked + (trip?.walked ?? 0)) / 0.25) & 1 : 0,
          drawSeed: drawSeedOf(seed, 65),
          stays: true,
          fieldLabel: 'Carabao on a rope (simulated)',
        },
        {
          kind: 'person',
          ...place,
          flap: walks ? flap : 0,
          drawSeed: id,
          stays: true,
          fieldLabel: `Farmer among the ${farm.plant === 'corn' ? 'corn' : 'sugarcane'} (simulated)`,
          drawn: [
            walks
              ? { figure: PLANTER.walks, step: flap, colors, bare: true }
              : { figure: PLANTER.stands, step: since === undefined ? 0 : 8 + (Math.floor((time - since) * 3) & 1), colors, bare: true }, // prettier-ignore
          ],
          ...(since !== undefined && {
            emoji: { id: `rows/${id}/${since}`, subject: 'person', mood: 'wave', poke: true },
          }),
        },
      );
      // Where they are in the row, the leaves over them shake.
      const hidden = pair.stop >= 0 && !trip;
      const row = hidden ? `${pair.round}/${pair.stop}/${pair.walks}` : '';
      heard.set(id, row);
      const before = this.heard.get(id);
      if (hidden && walks && before !== undefined && before !== row)
        cues.push({ kind: 'rustle', id, lng: place.lng, lat: place.lat });
      if (hidden && wide < SHAKES.far)
        for (const [i, at] of [place, animal].entries())
          touches.push(
            this.shaking(farm, scene, id + i / 2, at, walks ? SHAKES.leaves : SHAKES.stands),
          );
    }
    this.heard = heard;
    return { added, touches, cues };
  }

  /** The leaves at the top of the crop, over whoever pushes through under them. */
  private shaking(
    farm: Farm,
    { clock }: FieldScene,
    id: number,
    { lng, lat }: { lng: number; lat: number },
    leaves: number,
  ): LiveTouch {
    const up = tallOf(farm.look, toneOf(farm, farm.order[0]!));
    const color = farm.look === Look.tassels ? 0xfff0a0 : farm.look === Look.plumes ? 0xffffee : 0xc8ff9a; // prettier-ignore
    const beat = Math.floor(clock * SHAKES.rate);
    return {
      id,
      at: [lng, lat],
      seconds: Infinity,
      age: 0,
      layer: 'over',
      draw({ mark, wide, tall }) {
        for (let i = 0; i < leaves; i++) {
          // Each for a few beats, and none of them with another.
          const dice = (tag: number) => sample(id + Math.floor((beat + i * 2) / 3), i * 4 + tag, Dice.leaf); // prettier-ignore
          const [u, v] = [dice(0) - 0.5, dice(1) - 0.5].map((at) => at * 2 * SHAKES.off);
          mark(LEAVES[(beat + i) % LEAVES.length]!, u! / wide, v! / tall, color, false, up);
        }
      },
    };
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.waved.clear();
    this.heard.clear();
  }
}
