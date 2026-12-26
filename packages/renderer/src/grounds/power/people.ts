/**
 * Who is about in a power station, and what is heard there (SPEC.md §4 "The power station"): somebody in
 * a helmet who goes round its frames by day and writes down what the gauges say, passers-by who hear
 * the hum, and sparks where the visitor touches it.
 */
import type { PowerStation } from '@atlas/shared';
import { drawSeedOf, sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import { Paint } from '../../life/vehicles';
import type { Ground, Spot } from '../../fields/land';
import { less, plus, Way } from '../../fields/way';
import { apart } from '../../math';
import type { SoundingPlace } from '../../surroundings';
import type { LiveTouch } from '../../touch/touches';
import { Onlookers } from '../../wildlife/onlookers';
import { inside } from '../../wildlife/plane';
import type { LngLat, Troop, Wild, WildCue, WildScene } from '../../wildlife/scene';
import { KEEPER, Keepers } from '../keepers';
import { insideOf } from '../sheet';
import { atWork, tillClock } from '../tilled/lands';

/** How far inside the edge of the gravel they keep, as a share of the way to its middle. */
const IN = 0.16;
/** How often a passer-by may say something of the hum, s, and how near to the fence, m. */
const TALK = { every: 11, reach: 70, chance: 0.5 } as const;
/** Sparks where the visitor touches a station: how many, for how long, s, and how far from there, m. */
const SPARKS = { many: 9, seconds: 0.9, far: 2.6, near: 14 } as const;
const COLORS = [0xe8f4ff, 0x9cc8ff, 0xc9b8ff] as const;
const TAG = 0x90e4;

type Yard = { station: PowerStation; rings: Spot[][]; round: Way; gears: Spot[] };

export class PowerPeople implements Troop {
  /** Where it hums, and how loud its wires crackle, which they do when they are wet. */
  places: readonly SoundingPlace[] = [];
  private readonly yards: readonly Yard[];
  private readonly hums: readonly SoundingPlace[];
  private readonly others = new Onlookers('humming');
  private readonly rounds: Keepers;
  private asked = -Infinity;
  private poked: LngLat | undefined;
  /** By the clock that also runs in a storm. */
  private sparks: { at: LngLat; since: number; id: number } | undefined;

  constructor(
    stations: readonly PowerStation[],
    private readonly ground: Ground,
  ) {
    this.rounds = new Keepers(ground);
    this.yards = stations.map((station) => {
      const meters = (all: readonly LngLat[]) => all.map((at) => ground.meters(at));
      const [first = station.yard] = station.gravel;
      const edge = meters(first);
      const middle = edge.reduce<Spot>((sum, at) => plus(sum, at, 1 / edge.length), [0, 0]);
      const round = edge.map((at) => plus(at, less(middle, at), IN));
      return {
        ...{
          station,
          rings: [station.yard, ...station.gravel].map(meters),
          round: new Way([...round, round[0]!]),
        },
        gears: [...station.units.map(([lng, lat]) => ground.meters([lng, lat])), ...meters(station.frames.flat())], // prettier-ignore
      };
    });
    this.hums = stations.flatMap(({ units, yard }) =>
      (units.length ? units : [yard[0]!]).map(([lng, lat]) => ({ kind: 'substation', lng, lat })),
    );
  }

  update(scene: WildScene): Wild {
    const { wide, bounds, clock, time, minutes, midnight, storm, wet, rain } = scene;
    const force = Math.max(rain, 0.6 * wet);
    this.places = force > 0.05 ? [...this.hums, ...this.yards.map(({ round }) => ({ kind: 'corona' as const, ...this.lngLat(round.spot(0)), force }))] : this.hums; // prettier-ignore
    const poked = this.poked;
    this.poked = undefined;
    if (!this.yards.length || wide > KEEPER.far) {
      this.sparks = undefined;
      return {};
    }
    const added: VisibleAgent[] = [];
    const cues: WildCue[] = [];
    const works = atWork(minutes) && !storm;
    const worked = tillClock(time, minutes, midnight);
    for (const [i, yard] of this.yards.entries()) {
      const one = works && this.walker(yard, i, worked, time, minutes);
      if (one && inside(bounds, [one.lng, one.lat], 8)) added.push(one);
      if (poked) cues.push(...this.touched(poked, yard, one || undefined, scene));
    }
    if (Math.abs(clock - this.asked) > TALK.every) {
      this.asked = clock;
      for (const { station } of this.yards)
        for (const gate of station.gates)
          if (inside(bounds, gate) && this.others.ask(scene, gate, TALK)) break;
    }
    const changed = this.others.show(scene);
    const { sparks } = this;
    if (sparks && Math.abs(clock - sparks.since) > SPARKS.seconds) this.sparks = undefined;
    return {
      added,
      ...(changed && { changed }),
      ...(cues.length && { cues }),
      ...(this.sparks && { touches: [sparkle(this.sparks, clock)] }),
    };
  }

  private walker({ round }: Yard, i: number, clock: number, time: number, minutes: number) {
    const noon = minutes > 10 * 60 && minutes < 15 * 60;
    return this.rounds.at({ ...{ id: drawSeedOf(TAG, i), round, paint: Paint.sky }, label: 'Power station technician', moods: ['humming', 'thumbs', noon ? 'hot' : 'relaxed', 'working'] }, clock, time); // prettier-ignore
  }

  /** The visitor touched whoever is there, or the station: then something near spits sparks. */
  private touched(poked: LngLat, { rings, gears }: Yard, one: VisibleAgent | undefined, scene: WildScene): WildCue[] {
    const { wide, clock } = scene;
    const at = this.ground.meters(poked);
    if (!rings.some((ring) => insideOf(ring, ...at) > 0)) return [];
    if (one && this.rounds.wave(one, at, scene)) return [];
    const nearest = gears.reduce((best, gear) => (apart(gear, at) < apart(best, at) ? gear : best));
    if (apart(nearest, at) > Math.max(SPARKS.near, 3 * wide)) return [];
    const id = drawSeedOf(TAG + 1, Math.floor(clock * 10));
    const [lng, lat] = this.ground.lngLat(nearest);
    this.sparks = { at: [lng, lat], since: clock, id };
    return [{ kind: 'spark', id, lng, lat }];
  } // prettier-ignore

  private lngLat(at: Spot) {
    const [lng, lat] = this.ground.lngLat(at);
    return { lng, lat };
  }
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.others.clear();
    this.rounds.clear();
    this.poked = this.sparks = undefined;
    this.asked = -Infinity;
    this.places = [];
  }
}

/** Little blue ones that fly off and are gone. */
function sparkle({ at, since, id }: { at: LngLat; since: number; id: number }, clock: number): LiveTouch {
  const age = clock - since;
  return {
    ...{ id, at, age: 0, seconds: Infinity, layer: 'over' },
    draw({ wide, tall, mark }) {
      for (let i = 0; i < SPARKS.many; i++) {
        const dice = (tag: number) => sample(id, i, tag);
        const gone = age / SPARKS.seconds - 0.35 * dice(1);
        if (gone < 0 || gone > 0.65) continue;
        const angle = 2 * Math.PI * dice(2);
        const far = (0.4 + dice(3)) * Math.max(SPARKS.far, 2.5 * wide) * Math.sqrt(gone);
        mark(gone < 0.25 ? '*' : gone < 0.45 ? '+' : "'", (Math.cos(angle) * far) / wide, (Math.sin(angle) * far) / tall, COLORS[i % COLORS.length]!); // prettier-ignore
      }
    },
  };
} // prettier-ignore
