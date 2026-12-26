/**
 * A road that isn't open yet (SPEC.md §4 "Roads being built"): the barriers across its ends, the crew at
 * its newest piece with their roller and their heaps, and who is out on its new concrete. The road
 * itself is one of the tiles' (raster/grounds.ts), and no car is on it. Where they pave it day by day
 * (`ClosedRoad.paving`), the crew goes along with what they pour (paving.ts).
 */
import type { ClosedRoad } from '@atlas/shared';
import type { VisibleAgent } from '../../life/simulate';
import type { LngLatBounds } from '../../life/procession';
import type { StreetWork, WorksThing } from '../../life/street-works';
import { Paint } from '../../life/vehicles';
import { clamp } from '../../math';
import type { Ground, Spot } from '../../fields/land';
import { plus, type Pose, type Way } from '../../fields/way';
import type { LngLat, Troop, Wild, WildScene } from '../../wildlife/scene';
import { Crew, CREW as MANNERS, turnedInto } from '../crew';
import { atWork, tillClock } from '../tilled/lands';
import { besideWay, layRoads, type End, type Laid } from './layout';
import { frontOn, PAVING, type Paving } from './paving';
import { Strollers, type Stroller } from './strollers';

export const ROADWORK = {
  /** Barriers: so far inside the end, so deep, and so much room between two of them, m. */
  barrier: { in: 1, deep: 0.3, gap: 1 },
  /** The roller: from where to where along the road, m from its end, and how fast, m/s. */
  roller: { from: 26, to: 74, pace: 1.1, lanes: [-1.6, 0.2, 2] },
  /** Somebody of the crew shows how it goes every so many s, for so long. */
  shows: { every: 21, lasts: 2.8 },
  /** And of those out for a walk. */
  strollers: { every: 13, lasts: 2.8 },
} as const;
const TAG = 0x80ad;
/** Some 20 m, degrees. */
const NEAR = 2e-4;

type Thing = readonly [kind: WorksThing['kind'], back: number, aside: number, length: number, width: number, name: string]; // prettier-ignore
/** What lies at the end of the piece they are at, m back from there and to the side, and how large it is, m. */
const SITE: readonly Thing[] = [
  ['soil', 7, -3.6, 4.4, 3.4, 'Heap of soil'],
  ['gravel', 14, 3.8, 4.2, 3.2, 'Gravel'],
  ['gravel', 20, 4.2, 3.4, 2.6, 'Gravel'],
  ['hut', 34, -5.2, 3.6, 2.4, 'Workers’ hut'],
];
/** And where the concrete ends for now. */
const STOCK: readonly Thing[] = [
  ['bars', 5, -3.6, 6, 1.4, 'Steel bars'],
  ['gravel', 6, 3.6, 3.4, 2.8, 'Gravel'],
  ['sand', 11, 4.2, 3, 2.4, 'Sand'],
];
/** The crew: where each is, which way they face, as from the end back and to the side, and what they do. */
const HANDS: readonly {
  at: Spot;
  faces: Spot;
  work: StreetWork;
  throws?: Spot;
  seconds: number;
}[] = [
  { at: [11.4, 2.6], faces: [1, 0.5], work: 'dig', throws: [9.4, 0.6], seconds: 2.4 },
  { at: [8.6, 1.4], faces: [0.3, -1], work: 'rake', seconds: 1.8 },
  { at: [10.2, -1], faces: [-0.4, 1], work: 'rake', seconds: 2 },
  { at: [16.5, -1.2], faces: [-1, 0.3], work: 'note', seconds: 3 },
];
const MOODS = {
  crew: ['working', 'thumbs', 'happy', 'working'],
  pours: ['pouring', 'working', 'pouring', 'hot', 'thumbs'],
  noon: ['hot', 'working', 'hot', 'sleepy'],
  strollers: ['unopened', 'happy', 'unopened', 'relaxed', 'playful'],
} as const;

export class RoadWork implements Troop {
  readonly today = true;
  private readonly laid: Laid;
  private readonly strollers = new Strollers();
  /** West, south, east and north of all of them, with who is just out of view. */
  private readonly around: LngLatBounds | undefined;
  private readonly crew: Crew;

  constructor(
    roads: readonly ClosedRoad[],
    ground: Ground,
    /** The day that they have come to (since 1970): none in an earlier year. */
    private readonly day: () => number | undefined = () => undefined,
    /** Which of the roads it is: each has a crew of its own. */
    which = 0,
  ) {
    this.crew = new Crew(ground, TAG + 2 * which);
    this.laid = layRoads(roads, (at) => ground.meters(at));
    const all = roads.flatMap(({ line }) => line);
    const [lngs, lats] = [all.map(([lng]) => lng), all.map(([, lat]) => lat)];
    if (all.length)
      this.around = [Math.min(...lngs) - NEAR, Math.min(...lats) - NEAR, Math.max(...lngs) + NEAR, Math.max(...lats) + NEAR]; // prettier-ignore
  }

  update(scene: WildScene): Wild {
    const { wide, bounds, time, minutes, midnight, storm, rain } = scene;
    const { around, crew } = this;
    const near = !!around && wide <= MANNERS.far && around[0] <= bounds[2] && around[2] >= bounds[0] && around[1] <= bounds[3] && around[3] >= bounds[1]; // prettier-ignore
    crew.begin(scene, near);
    if (!near) return {};
    const { ends, stocks, site, walks } = this.laid;
    const things = (all: readonly Thing[], end: End) => {
      for (const [kind, back, aside, length, width, name] of all)
        crew.thing(from(end, back, aside), { kind, length, width, amount: 0.8 }, name);
    };

    const { barrier } = ROADWORK;
    for (const end of ends) {
      const width = end.wide / 2 - barrier.gap;
      for (const side of [-1, 1])
        crew.thing(from(end, barrier.in, (side * end.wide) / 4), { kind: 'barrier', length: barrier.deep, width }, 'Barrier'); // prettier-ignore
    }
    for (const end of stocks) things(STOCK, end);
    const works = atWork(minutes) && !storm;
    if (site?.paving) this.paves(site.way, site.paving, scene, works);
    else if (site) {
      things(SITE, site.end);
      this.rolls(site.way, ROADWORK.roller.from, scene, works);
      if (works)
        for (const { at, faces, throws, ...hand } of HANDS) {
          const pose = from(site.end, ...at);
          crew.hand({
            ...hand,
            pose: { at: pose.at, way: turnedInto(pose.way, faces) },
            throws: throws && from(site.end, ...throws).at,
            label: 'Road builder',
          });
        }
    }
    const out = storm ? [] : this.strollers.on(walks, time, minutes, rain, midnight === undefined);
    let fastest = 0;
    for (const one of out) {
      const agent = crew.place(one, lookOf(one, rain), LABELS[one.does]);
      if (!agent) continue;
      fastest = Math.max(fastest, one.pace);
      crew.answers(agent, one.at);
    }
    const { added } = crew;
    const hands = added.filter(({ people }) => people?.[0]?.kind === 'crew');
    const others = added.filter((one) => (one.people || one.vehicle === 'bicycle') && !hands.includes(one)); // prettier-ignore
    const noon = minutes > 10 * 60 && minutes < 15 * 60; // prettier-ignore
    crew.speaks(hands, ROADWORK.shows, site?.paving ? MOODS.pours : noon ? MOODS.noon : MOODS.crew); // prettier-ignore
    crew.speaks(others, ROADWORK.strollers, MOODS.strollers);
    return { added, ...(fastest && { fastest }) };
  }

  /** The roller, back and forth from so far along. */
  private rolls(way: Way, near: number, { time, minutes, midnight }: WildScene, works: boolean) {
    const { pose, moves } = rollerAt(tillClock(time, minutes, midnight), way, near);
    this.crew.place(pose, { kind: 'vehicle', vehicle: 'roller', paint: Paint.yellow, ...(works && moves ? { dusty: 0.35 } : { parked: true }) }, works ? 'Road roller' : 'Road roller, parked'); // prettier-ignore
  }

  /** Those who pour the concrete of a road, where they have come to by today. */
  private paves(way: Way, paving: Paving, scene: WildScene, works: boolean) {
    const { crew } = this;
    const front = frontOn(paving, this.day());
    if (front === undefined || front >= way.length) return;
    const at = (along: number, aside: number) =>
      besideWay(way, clamp(front + along, 1, way.length - 1), aside);
    for (const [kind, along, aside, length, width, name] of PAVING.things)
      if (front + along < way.length - 6)
        crew.thing(at(along, aside), { kind, length, width, amount: 0.8 }, name);
    if (front + PAVING.roller + 30 < way.length)
      this.rolls(way, front + PAVING.roller, scene, works);
    if (!works || scene.rain > PAVING.rain) return;
    const { truck, hands } = PAVING;
    // With its tail at what it pours, and its cab where it came from: over the gravel that is still bare.
    if (front + truck[0] < way.length - 6)
      crew.place(at(truck[0], truck[1]), { kind: 'vehicle', vehicle: 'mixertruck', paint: Paint.white }, 'Concrete mixer truck'); // prettier-ignore
    for (const {
      at: [along, aside],
      faces,
      ...hand
    } of hands) {
      const pose = at(along, aside);
      crew.hand({ ...hand, pose: { at: pose.at, way: turnedInto(pose.way, faces) } , label: 'Road builder' }); // prettier-ignore
    }
  }

  poke(at: LngLat) {
    this.crew.poke(at);
  }
  clear() {
    this.crew.clear();
    this.strollers.clear();
  }
}

const LABELS = {
  walks: 'Somebody out for a walk',
  runs: 'Runner',
  rides: 'Cyclist',
} as const;

/** So many m back from an end and to the side, facing the end. */
const from = ({ at, into }: End, back: number, aside: number): Pose => ({
  at: plus(plus(at, into, back), [-into[1], into[0]], aside),
  way: into,
});
/** It goes back and forth, and over on the next lane while it sets off. */
export function rollerAt(clock: number, way: Way, near: number = ROADWORK.roller.from) {
  const { from: least, to, pace, lanes } = ROADWORK.roller;
  const far = Math.max(1, Math.min(near + to - least, way.length - 8) - near);
  // Slower at both ends: a pass takes so much longer than at full speed.
  const seconds = (far / pace) * (Math.PI / 2);
  const pass = Math.floor(clock / seconds);
  const gone = clock / seconds - pass;
  const share = (1 - Math.cos(Math.PI * gone)) / 2;
  const lane = (n: number) => lanes[((n % lanes.length) + lanes.length) % lanes.length]!;
  const over = clamp(share / 0.3, 0, 1);
  const aside = lane(pass - 1) + (lane(pass) - lane(pass - 1)) * over * over * (3 - 2 * over);
  const pose = besideWay(way, near + (pass % 2 ? 1 - share : share) * far, aside);
  return { pose, moves: gone > 0.03 && gone < 0.97 };
}

function lookOf(one: Stroller, rain: number): Partial<VisibleAgent> & Pick<VisibleAgent, 'kind'> {
  const { id: drawSeed, does, flap, paint, child, pace } = one;
  if (does === 'rides')
    return { kind: 'vehicle', vehicle: 'bicycle', drawSeed, paint, speed: pace };
  const figure = child ? 'child' : rain > 0.1 && does === 'walks' ? 'umbrella' : 'adult';
  return { kind: 'person', drawSeed, flap, people: [{ figure, paint, lateral: 0, back: 0, flap }] };
}
