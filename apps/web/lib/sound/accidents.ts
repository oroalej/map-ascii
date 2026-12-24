import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import type { ShotName } from './synth';
import { metersBetween, offset } from './view';
import { type Cry, heardAt, within } from './wild';

/** The bump is heard on the first look after it, which is never longer after than this, s. */
const FRESH = 0.6;
/** Whoever gets in or out stands no farther than this from the middle of the vehicle, m. */
const DOOR_M = 3.6;
/** People show from this zoom on, and all of them are there this much later at most, s. */
const ON_FOOT = { zoom: 17, by: 0.2 } as const;
/** Two strokes of a broom, and the next two so long after they began, s. */
const STROKES = [1.35, 1.75] as const;
/** What a look tells is new only if the last one was no longer ago than this, s. */
const STALE = 1;

type Place = Pick<SoundingAgent, 'lng' | 'lat'>;

/** What one look shows of whoever may get in or out. */
type Look = {
  time: number;
  bounds: Surroundings['bounds'];
  /** Since when the view is close enough for people to show, s, if it is. */
  close: number | undefined;
  /** What has doors for them, and those who take part, by the seed they are drawn by. */
  cars: readonly Place[];
  people: ReadonlyMap<number, Place>;
};

/**
 * A road accident, from the screech of the tires to the broom. What goes on for a while (the beeper,
 * the bed and the winch of the tow truck) is in mix.ts, and the officer's whistle in crews.ts.
 */
export class Accidents {
  /** Whether tires screech now. */
  skids = false;
  private bumped = false;
  /** Whether the bed of the tow truck was neither home nor all the way out. */
  private slides = false;
  /** When the broom is heard next, s. */
  private sweeps: number | undefined;
  private last: Look | undefined;
  /** Where doors have yet to fall shut. */
  private open: Place[] = [];

  /** What is heard of it at `now` (s). */
  step(s: Surroundings, now: number): Cry[] {
    const out: Cry[] = [];
    const hear = (at: Place, name: ShotName) => void out.push(...heardAt(s, at, name));
    const { cars, skids, hit, truck, sweeper } = whatIs(s);

    if (skids && !this.skids) hear(skids, 'skid');
    this.skids = !!skids;
    // Both of them are in it, and the map may stand still at that very moment.
    if (hit && !this.bumped) hear(hit, 'bump');
    this.bumped = !!hit;

    const before = this.last && now - this.last.time < STALE ? this.last : undefined;
    const slides = !!truck?.tow && truck.tow.bed > 0 && truck.tow.bed < 1;
    if (before && this.slides && truck && !slides) hear(truck, 'bedClank');
    this.slides = slides;

    if (!sweeper) this.sweeps = undefined;
    else if (now >= (this.sweeps ?? now)) {
      hear(sweeper, 'sweepUp');
      this.sweeps = now + within(STROKES);
    }

    const { zoom, bounds } = s;
    const close = zoom >= ON_FOOT.zoom ? (before?.close ?? now) : undefined;
    const look = { time: now, bounds, close, cars, people: cars.length ? takingPart(s) : NOBODY };
    this.last = look;
    // Two who get in together still shut a door each, one after the other.
    this.open = before ? [...this.open, ...doors(before, look)] : [];
    const door = this.open.shift();
    if (door) hear(door, 'carDoor');
    return out;
  }
}

/** All that is heard of an accident now, in one go: mostly there is none. */
function whatIs({ agents }: Surroundings) {
  type Found = SoundingAgent | undefined;
  const cars: SoundingAgent[] = [];
  let [skids, hit, truck, sweeper]: Found[] = [];
  for (const agent of agents) {
    if (agent.work === 'sweep') sweeper ??= agent;
    if (agent.kind !== 'vehicle') continue;
    const { wreck, tow } = agent;
    if (agent.skids) skids ??= agent;
    if (wreck && wreck.since < FRESH) hit ??= agent;
    if (tow) truck ??= agent;
    // Nobody gets out of a police car before it stands.
    if (wreck || tow || (agent.vehicle === 'police' && (agent.parked || agent.dim)))
      cars.push(agent);
  }
  return { cars, skids, hit, truck, sweeper };
}

const NOBODY: ReadonlyMap<number, Place> = new Map();
/** The drivers, the police and the crew: unlike those who walk by, nobody can follow them. */
function takingPart({ agents }: Surroundings) {
  const people = new Map<number, Place>();
  for (const { kind, prop, inspectionId, drawSeed, lng, lat } of agents)
    if (kind === 'person' && !prop && inspectionId === undefined && drawSeed !== undefined)
      people.set(drawSeed, { lng, lat });
  return people;
}

/**
 * Where a door falls shut: beside whoever has turned up at a vehicle since the look before, or was
 * at one and is gone. Both looks have to show that place and its vehicle, or it is only the view
 * that has moved.
 */
function doors(before: Look, after: Look): Place[] {
  const { close } = before;
  if (close === undefined || after.close === undefined || before.time - close < ON_FOOT.by)
    return [];
  const shows = ({ bounds, cars }: Look, at: Place) =>
    offset(bounds, at.lng, at.lat).every((x) => Math.abs(x) < 1) &&
    cars.some((car) => metersBetween(car, at) < DOOR_M);
  const only = ({ people }: Look, other: Look) =>
    [...people].flatMap(([id, at]) => (other.people.has(id) ? [] : [at]));
  return [...only(after, before), ...only(before, after)].filter(
    (at) => shows(before, at) && shows(after, at),
  );
}
