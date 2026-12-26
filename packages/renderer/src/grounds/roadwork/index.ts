/**
 * A road that isn't open yet (SPEC.md §4 "Roads being built"): the barriers across its ends, the crew at
 * its newest piece with their roller and their heaps, and who is out on its new concrete. The road
 * itself is one of the tiles' (raster/grounds.ts), and no car is on it.
 */
import type { ClosedRoad } from '@atlas/shared';
import { drawSeedOf, sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import type { LngLatBounds } from '../../life/procession';
import type { StreetWork, WorksThing } from '../../life/street-works';
import { Paint } from '../../life/vehicles';
import { apart, clamp } from '../../math';
import type { Ground, Spot } from '../../fields/land';
import { plus, type Pose } from '../../fields/way';
import { inside } from '../../wildlife/plane';
import type { LngLat, Troop, Wild, WildScene } from '../../wildlife/scene';
import { atWork, tillClock } from '../tilled/lands';
import { besideWay, layRoads, type End, type Laid } from './layout';
import { Strollers, type Stroller } from './strollers';

export const ROADWORK = {
  /** Up to how much ground a character covers, m, things and people are there; and how far out of view, m. */
  far: 3,
  outside: 12,
  /** Barriers: so far inside the end, so deep, and so much room between two of them, m. */
  barrier: { in: 1, deep: 0.3, gap: 1 },
  /** The roller: from where to where along the road, m from its end, and how fast, m/s. */
  roller: { from: 26, to: 74, pace: 1.1, lanes: [-1.6, 0.2, 2] },
  /** Somebody of the crew shows how it goes every so many s, for so long. */
  shows: { every: 21, lasts: 2.8 },
  /** And of those out for a walk. */
  strollers: { every: 13, lasts: 2.8 },
  /** How long whoever was clicked waves, s, and how near to them that has to be, m and characters. */
  waves: 2.8,
  near: [1.4, 2.5],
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
const CREW: readonly { at: Spot; faces: Spot; work: StreetWork; throws?: Spot; seconds: number }[] =
  [
    { at: [11.4, 2.6], faces: [1, 0.5], work: 'dig', throws: [9.4, 0.6], seconds: 2.4 },
    { at: [8.6, 1.4], faces: [0.3, -1], work: 'rake', seconds: 1.8 },
    { at: [10.2, -1], faces: [-0.4, 1], work: 'rake', seconds: 2 },
    { at: [16.5, -1.2], faces: [-1, 0.3], work: 'note', seconds: 3 },
  ];
/** Everybody but who writes things down leans on their tool for so long, s, once in so many. */
const RESTS = { every: 34, lasts: 9 } as const;
const MOODS = {
  crew: ['working', 'thumbs', 'happy', 'working'],
  noon: ['hot', 'working', 'hot', 'sleepy'],
  strollers: ['unopened', 'happy', 'unopened', 'relaxed', 'playful'],
} as const;

export class RoadWork implements Troop {
  readonly today = true;
  private laid: { era: number | undefined; of: Laid } | undefined;
  private readonly strollers = new Strollers();
  /** West, south, east and north of all of them, with who is just out of view. */
  private readonly around: LngLatBounds | undefined;
  private poked: LngLat | undefined;
  private readonly waved = new Map<number, number>();

  constructor(
    private readonly roads: readonly ClosedRoad[],
    private readonly ground: Ground,
  ) {
    const all = roads.flatMap(({ line }) => line);
    const [lngs, lats] = [all.map(([lng]) => lng), all.map(([, lat]) => lat)];
    if (all.length)
      this.around = [Math.min(...lngs) - NEAR, Math.min(...lats) - NEAR, Math.max(...lngs) + NEAR, Math.max(...lats) + NEAR]; // prettier-ignore
  }

  update(scene: WildScene): Wild {
    const { wide, bounds, time, minutes, midnight, storm, rain, era } = scene;
    const { ground } = this;
    const poked = this.poked && ground.meters(this.poked);
    this.poked = undefined;
    const { around } = this;
    if (!around || wide > ROADWORK.far) return {};
    if (around[0] > bounds[2] || around[2] < bounds[0] || around[1] > bounds[3] || around[3] < bounds[1]) return {}; // prettier-ignore
    if (!this.laid || this.laid.era !== era)
      this.laid = { era, of: layRoads(this.roads, (at) => ground.meters(at), era) };
    const { ends, stocks, site, walks } = this.laid.of;
    const added: VisibleAgent[] = [];
    let serial = 0;
    /** Something or somebody at a place, facing a way, if that is in view. */
    const place = ({ at, way }: Pose, more: Partial<VisibleAgent> & Pick<VisibleAgent, 'kind'>, name: string) => {
      const own = drawSeedOf(TAG, serial++);
      const [lng, lat] = ground.lngLat(at);
      if (!inside(bounds, [lng, lat], ROADWORK.outside)) return undefined;
      const one: VisibleAgent = {
        ...{ lng, lat, flap: 0, drawSeed: own, fieldLabel: `${name} (simulated)` },
        ahead: ground.lngLat(plus(at, way)),
        side: ground.lngLat(plus(at, [-way[1], way[0]])),
        ...more,
      };
      added.push(one);
      return one;
    }; // prettier-ignore
    const thing = (pose: Pose, works: WorksThing, name: string) =>
      place(pose, { kind: 'person', prop: 'works', works }, name);
    const things = (all: readonly Thing[], end: End) => {
      for (const [kind, back, aside, length, width, name] of all)
        thing(from(end, back, aside), { kind, length, width, amount: 0.8 }, name);
    };

    const { barrier } = ROADWORK;
    for (const end of ends) {
      const width = end.wide / 2 - barrier.gap;
      for (const side of [-1, 1])
        thing(from(end, barrier.in, (side * end.wide) / 4), { kind: 'barrier', length: barrier.deep, width }, 'Barrier'); // prettier-ignore
    }
    for (const end of stocks) things(STOCK, end);
    if (site) {
      things(SITE, site.end);
      const works = atWork(minutes) && !storm;
      const clock = tillClock(time, minutes, midnight);
      const { pose, moves } = rollerAt(clock, site.way);
      place(pose, { kind: 'vehicle', vehicle: 'roller', paint: Paint.yellow, ...(works && moves ? { dusty: 0.35 } : { parked: true }) }, works ? 'Road roller' : 'Road roller, parked'); // prettier-ignore
      if (works)
        for (const [i, hand] of CREW.entries()) {
          const id = drawSeedOf(TAG + 1, i);
          const { at, way } = from(site.end, ...hand.at);
          const faces = turnedInto(way, hand.faces);
          const leans = hand.work !== 'note' && (time + 11.3 * i) % RESTS.every < RESTS.lasts;
          const one = place({ at, way: faces }, {
            ...{ kind: 'person', stays: true, drawSeed: id },
            people: [{ figure: 'adult', kind: 'crew', paint: Paint.orange, lateral: 0, back: 0, flap: 0 }],
            ...(leans ? { work: 'lean' } : { work: hand.work, worked: time / hand.seconds }),
            ...(hand.throws && !leans && { throws: { to: ground.lngLat(from(site.end, ...hand.throws).at), what: 'gravel' } }),
          }, 'Road builder'); // prettier-ignore
          if (one) this.answers(one, at, poked, scene);
        }
    }
    const out = storm ? [] : this.strollers.on(walks, time, minutes, rain, midnight === undefined);
    let fastest = 0;
    for (const one of out) {
      const agent = place(one, lookOf(one, rain), LABELS[one.does]);
      if (!agent) continue;
      fastest = Math.max(fastest, one.pace);
      this.answers(agent, one.at, poked, scene);
    }
    this.speak(added, scene);
    return { added, ...(fastest && { fastest }) };
  }

  /** Whoever was clicked waves back. */
  private answers(
    agent: VisibleAgent,
    at: Spot,
    poked: Spot | undefined,
    { wide, time }: WildScene,
  ) {
    const id = agent.drawSeed!;
    const [least, characters] = ROADWORK.near;
    if (poked && apart(poked, at) < Math.max(least, characters * wide)) this.waved.set(id, time);
    const since = this.waved.get(id);
    if (since === undefined) return;
    if (time - since > ROADWORK.waves || time < since) this.waved.delete(id);
    else agent.emoji = { id: `road/${id}/${since}`, subject: 'person', mood: 'wave', poke: true };
  }

  /** One of the crew, and one of those out for a walk, shows how it is, now and then. */
  private speak(added: readonly VisibleAgent[], { time, minutes }: WildScene) {
    const noon = minutes > 10 * 60 && minutes < 15 * 60;
    const crew = added.filter(({ people }) => people?.[0]?.kind === 'crew');
    const others = added.filter((one) => (one.people || one.vehicle === 'bicycle') && !crew.includes(one)); // prettier-ignore
    for (const [all, { every, lasts }, moods] of [
      [crew, ROADWORK.shows, noon ? MOODS.noon : MOODS.crew],
      [others, ROADWORK.strollers, MOODS.strollers],
    ] as const) {
      const turn = Math.floor(time / every);
      if (!all.length || time - turn * every > lasts) continue;
      // By who they are and not by how many there are, or it would jump as one comes into view.
      const rank = (one: VisibleAgent) => sample(one.drawSeed!, turn, 31);
      const one = all.reduce((best, each) => (rank(each) < rank(best) ? each : best));
      if (one.emoji) continue;
      const mood = moods[turn % moods.length]!;
      one.emoji = { id: `road/${one.drawSeed}/${turn}`, subject: one.kind === 'vehicle' ? 'driver' : 'person', mood }; // prettier-ignore
    }
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.poked = undefined;
    this.waved.clear();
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
/** A way that is so far along another and so far to its side. */
const turnedInto = (way: Spot, [along, aside]: Spot): Spot => {
  const far = Math.hypot(along, aside);
  return [(way[0] * along - way[1] * aside) / far, (way[1] * along + way[0] * aside) / far];
};

/** It goes back and forth, and over on the next lane while it sets off. */
export function rollerAt(clock: number, way: Laid['walks'][number]['way']) {
  const { from: near, to, pace, lanes } = ROADWORK.roller;
  const far = Math.max(1, Math.min(to, way.length - 8) - near);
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
