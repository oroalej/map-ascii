/**
 * The tables of a front through the evening: they are carried out as the place opens, people come to
 * them from its door, stay for a while and go back in to pay, and at the end the tables follow. Nobody
 * simulates them: each table has a clock of its own, and whoever looks first finds the evening as it
 * would be by then. In heavy rain everybody runs for the door.
 */
import type { VisibleAgent } from '../life/simulate';
import { type PersonLook, SHIRT_PAINTS, walkFlap } from '../life/people';
import { sample } from '../life/random';
import type { Front, Seat } from './fronts';
import { Pose, Sits, tableOf, Top } from './figures';
import { LABELS } from './labels';
import type { WildCue } from '../wildlife/scene';

/** One of whom only the main thread knows, and who can be told apart by it. */
export type Extra = VisibleAgent & { drawSeed: number };
/** Apart from everybody else that the main thread adds (raised/people.ts, wildlife/, fields/). */
export const SEEDS = 0x54000000;

export const EVENING = {
  /** For how long people sit, and how long a table stays empty, s. */
  sits: [80, 260],
  free: [6, 40],
  /** All tables are carried out within so many s, and back in. */
  sets: 45,
  /** m/s: at ease, with a table, and out of the rain; and how far a step takes them, m. */
  walks: 1.2,
  carries: 0.9,
  runs: 2.8,
  stride: 0.6,
  /** From how hard a rain, 0-1, nobody stays out, and below how hard a one somebody comes again. */
  rain: 0.3,
  dry: 0.12,
  /** So soon all of them have noticed it, s. */
  notices: 5,
  /** How often they do something else, s, and how often that is to raise their glasses or to laugh. */
  beat: 2.6,
  cheers: 0.07,
  laughs: 0.13,
  drinks: 0.3,
} as const;
const TAGS = { taken: 21, sits: 22, size: 23, shirt: 24, when: 25, pose: 26, top: 27 } as const;
/** Plastic tables: white, red and blue ones, and wooden ones. */
const TOPS = [0xd9d4c8, 0xd9d4c8, 0xc8483c, 0x3f7fc4, 0xa87a4a] as const;
/** Those who sit there, by how many they are: across from each other first. */
const PARTIES = [
  Sits.left | Sits.right,
  Sits.above | Sits.below,
  Sits.left | Sits.right | Sits.above,
  Sits.left | Sits.right | Sits.below,
  Sits.left | Sits.right | Sits.above | Sits.below,
  Sits.left | Sits.right | Sits.above | Sits.below,
] as const;

type Stage = 'stored' | 'out' | 'free' | 'comes' | 'sits' | 'goes' | 'in';
export type Table = {
  seat: Seat;
  stage: Stage;
  since: number;
  until: number;
  /** Counts whoever has come so far. */
  nth: number;
  who: number;
  /** The one that stands there, for as long as it looks the same. */
  still?: { key: number; agent: Extra };
};
export type Hour = {
  /** Life's clock, s. */
  time: number;
  /** How many of the tables that are out are taken, 0-1, and how hard it rains. */
  taken: number;
  rain: number;
};

const at = ([from, to]: readonly [number, number], share: number) => from + (to - from) * share;
const dice = ({ seat, nth }: Table, tag: number) => sample(seat.own, nth, tag);

/** From the door along the free way and then to a table, m along and across the front. */
export function wayTo(
  { deep }: Front,
  { along, across }: Seat,
): readonly (readonly [number, number])[] {
  const row = Math.min(deep - 0.2, across + 1.3);
  return [
    [0, deep],
    [0, row],
    [along, row],
  ];
}
export const lengthOf = (way: readonly (readonly [number, number])[]) =>
  way.reduce((sum, [x, y], i) => sum + (i ? Math.hypot(x - way[i - 1]![0], y - way[i - 1]![1]) : 0), 0); // prettier-ignore
/** So far along it, m: the place, and the way it runs there. */
export function along(way: readonly (readonly [number, number])[], gone: number) {
  let left = Math.max(0, gone);
  for (let i = 1; i < way.length; i++) {
    const [[ax, ay], [bx, by]] = [way[i - 1]!, way[i]!];
    const long = Math.hypot(bx - ax, by - ay);
    if (left <= long || i === way.length - 1) {
      const share = long ? Math.min(1, left / long) : 1;
      return {
        spot: [ax + (bx - ax) * share, ay + (by - ay) * share] as const,
        way: (long ? [(bx - ax) / long, (by - ay) / long] : [0, 1]) as readonly [number, number],
      };
    }
    left -= long;
  }
  return { spot: way[0]!, way: [0, 1] as const };
}

function enter(table: Table, stage: Stage, { time }: Hour, long: number) {
  table.stage = stage;
  table.since = time;
  table.until = time + long;
}
/** Somebody else sits down there. */
function seat(table: Table) {
  table.nth++;
  table.who = PARTIES[Math.floor(dice(table, TAGS.size) * PARTIES.length)]!;
}

/** As it is found at first sight: in the middle of whatever it is at. */
export function found(own: Seat, open: boolean, hour: Hour): Table {
  const table: Table = { seat: own, stage: 'stored', since: hour.time, until: hour.time, nth: Math.floor(hour.time / 200), who: 0 }; // prettier-ignore
  if (!open) return table;
  const taken = hour.rain < EVENING.rain && dice(table, TAGS.taken) < hour.taken;
  if (taken) seat(table);
  const long = at(taken ? EVENING.sits : EVENING.free, dice(table, TAGS.sits));
  enter(table, taken ? 'sits' : 'free', hour, long * dice(table, TAGS.when));
  return table;
}

/** On to this moment. `wetFor` is for how long it has been raining too hard to stay, s. */
export function step(table: Table, front: Front, open: boolean, hour: Hour, wetFor: number) {
  const { time, taken, rain } = hour;
  const { walks, carries, runs, sets, notices } = EVENING;
  const far = lengthOf(wayTo(front, table.seat));
  const over = time >= table.until;
  switch (table.stage) {
    case 'stored':
      if (!open) table.until = Infinity;
      else if (table.until === Infinity) table.until = time + sets * dice(table, TAGS.when);
      else if (over) enter(table, 'out', hour, far / carries);
      break;
    case 'out':
      if (over) enter(table, 'free', hour, at(EVENING.free, dice(table, TAGS.sits)));
      break;
    case 'free':
      if (!over) break;
      table.nth++;
      if (!open) enter(table, 'in', hour, far / carries);
      else if (rain < EVENING.dry && dice(table, TAGS.taken) < taken) {
        seat(table);
        enter(table, 'comes', hour, far / walks);
      } else enter(table, 'free', hour, at(EVENING.free, dice(table, TAGS.sits)));
      break;
    case 'comes':
      if (over) enter(table, 'sits', hour, at(EVENING.sits, dice(table, TAGS.sits)));
      break;
    case 'sits': {
      const flees = wetFor > notices * dice(table, TAGS.when);
      if (over || flees) enter(table, 'goes', hour, far / (flees ? runs : walks));
      break;
    }
    case 'goes':
      if (over) enter(table, 'free', hour, at(EVENING.free, dice(table, TAGS.sits)));
      break;
    case 'in':
      if (over) enter(table, 'stored', hour, Infinity);
  }
}

/** What they are at right now, by turns. */
export function poseOf(table: Table, time: number): Pose {
  const beat = Math.floor(time / EVENING.beat + 9 * sample(table.seat.own, 0, TAGS.pose));
  const { cheers, laughs, drinks } = EVENING;
  const one = sample(table.seat.own, beat, TAGS.pose);
  if (one < cheers) return Pose.cheers;
  if (one < cheers + laughs) return Pose.laughs;
  return one < cheers + laughs + drinks ? Pose.drinks : Pose.sits;
}

const shirtOf = (table: Table, i: number) =>
  SHIRT_PAINTS[Math.floor(sample(table.seat.own + i, table.nth, TAGS.shirt) * SHIRT_PAINTS.length)]!; // prettier-ignore

/** Where on the map it is and which way it looks, m along and across a front. */
export function placed(
  { plot }: Front,
  [x, y]: readonly [number, number],
  [fx, fy]: readonly [number, number],
): Pick<VisibleAgent, 'lng' | 'lat'> & { ahead: [number, number]; side: [number, number] } {
  const [lng, lat] = plot.at(x, y);
  return { lng, lat, ahead: plot.at(x + fx, y + fy), side: plot.at(x - fy, y + fx) };
}

/** Those at a table, each as far from its middle as their chair is, for a map that leans, m right and down. */
const CHAIRS: readonly (readonly [bit: number, x: number, y: number])[] = [
  [Sits.left, -0.95, 0],
  [Sits.right, 0.95, 0],
  [Sits.above, 0, -0.95],
  [Sits.below, 0, 0.95],
];
const NORTH = 1 / 111_320;

export type Look = {
  time: number;
  /** The map leans, so each of them is somebody. */
  leans: boolean;
  paintOf: (paint: number) => number;
  /** What is heard of them. */
  cues: WildCue[];
};
/** Glasses that meet, and a laugh all around. */
const HEARD: Partial<Record<Pose, 'toast' | 'merry'>> = {
  [Pose.cheers]: 'toast',
  [Pose.laughs]: 'merry',
};

/** The table and whoever is at it or on the way there. */
export function show(table: Table, front: Front, look: Look, out: Extra[]) {
  const { stage, who, seat: own } = table;
  const { time, leans } = look;
  if (stage === 'stored') return;
  const id = SEEDS + ((own.own * 8) % 0xfffff0);
  const way = wayTo(front, own);
  const carried = stage === 'out' || stage === 'in';
  const walks = stage === 'comes' || stage === 'goes';
  if (carried || walks) {
    const far = lengthOf(way);
    const share = Math.min(1, Math.max(0, (time - table.since) / (table.until - table.since || 1)));
    const outward = stage === 'out' || stage === 'comes';
    const gone = far * (outward ? share : 1 - share);
    const { spot, way: heads } = along(way, gone);
    const faces = outward ? heads : ([-heads[0], -heads[1]] as const);
    const flap = walkFlap(far * share, EVENING.stride);
    const count = carried ? 1 : CHAIRS.filter(([bit]) => who & bit).length;
    const people = Array.from({ length: count }, (_, i): PersonLook => ({
      ...{ figure: 'adult', paint: shirtOf(table, i), flap },
      ...{ lateral: (i % 2) * 0.7, back: Math.floor(i / 2) * 0.8 },
    }));
    out.push({
      ...{ kind: 'person', drawSeed: id + 1, flap, stays: true, people, fieldLabel: LABELS.walks },
      ...placed(front, spot, faces),
    });
    if (carried) {
      const { spot: held } = along(way, gone + (outward ? 0.8 : -0.8));
      out.push(tableAgent(front, held, id, tableOf(0, Pose.sits, Top.bare), table, look));
      return;
    }
  }
  const sits = stage === 'sits';
  const top = sits ? Top.set : stage === 'goes' || (stage === 'free' && dice(table, TAGS.top) < 0.4) ? Top.left : Top.bare; // prettier-ignore
  const pose = sits ? poseOf(table, time) : Pose.sits;
  const key = (table.nth * 256 + (sits ? who : 0) * 16 + pose * 4 + top) * 2 + +leans;
  if (table.still?.key !== key) {
    const drawn = tableOf(sits && !leans ? who : 0, sits ? pose : Pose.sits, top);
    const agent = tableAgent(front, [own.along, own.across], id, drawn, table, look);
    const heard = table.still && sits && HEARD[pose];
    if (heard) look.cues.push({ kind: heard, id, lng: agent.lng, lat: agent.lat });
    // With nobody at it, it is only a thing.
    table.still = {
      key,
      agent: sits ? { ...agent, prop: undefined, fieldLabel: LABELS.table } : agent,
    };
  }
  const { agent } = table.still;
  out.push(agent);
  if (!leans || !sits) return;
  CHAIRS.forEach(([bit, x, y], i) => {
    if (!(who & bit)) return;
    const lat = agent.lat - y * NORTH,
      east = NORTH / Math.cos((lat * Math.PI) / 180);
    const lng = agent.lng + x * east;
    const raises = pose === Pose.cheers || (pose === Pose.laughs && bit === Sits.above);
    out.push({
      ...{ kind: 'person', lng, lat, drawSeed: id + 2 + i, flap: 0, stays: true, fieldLabel: LABELS.table }, // prettier-ignore
      ahead: [lng - x * east, lat + y * NORTH],
      side: [lng + y * east, lat + x * NORTH],
      people: [{ figure: raises ? 'adult' : 'seated', paint: shirtOf(table, i % 2), lateral: 0, back: 0, flap: 0, ...(raises && { pose: 'wave' }) }], // prettier-ignore
    });
  });
}

function tableAgent(
  front: Front,
  spot: readonly [number, number],
  drawSeed: number,
  figure: ReturnType<typeof tableOf>,
  table: Table,
  { paintOf }: Look,
): Extra {
  const top = TOPS[Math.floor(sample(front.own, 0, TAGS.top) * TOPS.length)]!;
  return {
    ...{ kind: 'person', drawSeed, flap: 0, stays: true, prop: 'works', fieldLabel: LABELS.empty },
    ...placed(front, spot, [1, 0]),
    drawn: [{ figure, colors: [paintOf(shirtOf(table, 0)), paintOf(shirtOf(table, 1)), top], bare: true, tall: 0.75 }], // prettier-ignore
  };
}
