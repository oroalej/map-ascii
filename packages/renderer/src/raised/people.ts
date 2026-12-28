/**
 * Who is under the roofs and on the floors that one can look into only while the map leans (SPEC.md §4):
 * the players and those who watch them, vehicles at the pumps with the attendant, and workers below
 * the floor that is being built. Nobody simulates them, and each is where the clock says.
 */
import type { EmojiCue } from '../life/emoji';
import { type PersonLook, SHIRT_PAINTS, walkFlap } from '../life/people';
import { sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { Paint, VEHICLES } from '../life/vehicles';
import { Raised, type RaisedKind } from '../raster/raised-records';
import type { WildCue } from '../wildlife/scene';
import { gameAt } from './game';
import type { East, Plot, Roof } from './layout';
import { benchesOf, COURT, courtOf, pumpsOf, STATION, type Under } from './roofs';
import { floorsOf, FLOORS, plotOf } from './sites';

/** One of whom only the main thread knows, and who can be told apart by it. */
export type Extra = VisibleAgent & { drawSeed: number };
/** When it is, and whether any of the lamps there burn. */
export type Hour = { time: number; minutes: number; powered: boolean };
/** Apart from everybody else that the main thread adds (wildlife/, fields/). */
const SEEDS = 0x52000000;
const seedOf = (own: number, one: number) => SEEDS + ((own * 61 + one) % 0xffffff);
const TAGS = { comes: 71, shirt: 72, seat: 73, team: 74, craft: 75, paint: 76, wait: 77, spot: 78 } as const; // prettier-ignore

export const PLAYS = {
  /** So many a side from then on, minutes past midnight: before school, now and then by day, and in the evening. */
  hours: [
    [0, 0],
    [6 * 60, 2],
    [9 * 60, 0],
    [15 * 60 + 30, 3],
    [17 * 60, 5],
    [21 * 60 + 30, 0],
  ],
  /** On so many days in 1 it is played by day. */
  share: 0.75,
  /** Whose shirts they wear. */
  shirts: [Paint.red, Paint.blue, Paint.yellow, Paint.white, Paint.green, Paint.purple],
  watch: 7,
} as const;
/** By these minutes past midnight it is light enough without a lamp. */
const DAY = [5 * 60 + 45, 17 * 60 + 45] as const;
/**
 * What light there is under a roof. By night its lamps burn, if it has any: until morning at a gas
 * station, and over a court for as long as somebody plays there. A shed or a covered walk has none.
 */
export function lightUnder(kind: RaisedKind, { minutes, powered }: Omit<Hour, 'time'>): Under {
  if (minutes >= DAY[0] && minutes <= DAY[1]) return 'day';
  const burn =
    kind === Raised.fuel || (kind === Raised.court && since(PLAYS.hours, minutes)[1] > 0);
  return powered && burn ? 'lamps' : 'dark';
}

/** How many play on a side; none in the dark. */
export function sidesAt({ minutes, powered }: Hour, own: number, half: East): number {
  const { hours, share } = PLAYS;
  const [from, side] = since(hours, minutes);
  if (!side || (from !== 17 * 60 && sample(own, from, TAGS.comes) > share)) return 0;
  if (!powered && (minutes < DAY[0] || minutes > DAY[1])) return 0;
  // On a small one there is no room for so many.
  return Math.min(side, half[0] < 9 ? 3 : 5);
}

/** Which of these holds at that time of day, by the minute each begins. */
const since = (hours: readonly (readonly [number, number])[], minutes: number) =>
  hours.filter(([from]) => minutes >= from).at(-1) ?? hours[0]!;

const person = (
  plot: Plot,
  [x, y]: East,
  [fx, fy]: East,
  drawSeed: number,
  look: Partial<PersonLook>,
  more: Partial<VisibleAgent> = {},
): Extra => {
  // prettier-ignore
  const [lng, lat] = plot.at(x, y);
  const flap = look.flap ?? 0;
  return {
    ...{ kind: 'person', lng, lat, drawSeed, flap, stays: true },
    ahead: plot.at(x + fx, y + fy),
    side: plot.at(x - fy, y + fx),
    people: [{ figure: 'adult', paint: SHIRT_PAINTS[0]!, lateral: 0, back: 0, flap, ...look }],
    ...more,
  };
};
const says = (drawSeed: number, of: number, mood: EmojiCue['mood']): EmojiCue => ({
  id: `raised/${drawSeed}/${of}`,
  subject: 'person',
  mood,
});

/** The game on a court, and who watches it; what is heard of it goes into `cues`. */
export class Games {
  private readonly heard = new Map<number, { bounces: number; turn: number }>();

  on(roof: Roof, hour: Hour, cues: WildCue[]): Extra[] {
    const court = courtOf(roof);
    if (!court) return [];
    const { own, plot } = roof;
    const side = sidesAt(hour, own, court);
    if (!side) return [];
    // Each court has its own clock.
    const time = hour.time + 1000 + (own % 997);
    const { players, ball, bounces, scored, turn } = gameAt(time, court, side, own);
    const { shirts, watch } = PLAYS;
    const first = Math.floor(sample(own, 0, TAGS.team) * shirts.length);
    const team = (of: 0 | 1) => shirts[(first + (of ? 1 + (own % (shirts.length - 1)) : 0)) % shirts.length]!; // prettier-ignore
    const out = players.map(({ at, faces, flap, team: of, hasBall }, i) => {
      const id = seedOf(own, i);
      const toBall: East = [ball.at[0] - at[0], ball.at[1] - at[1]],
        far = Math.hypot(...toBall) || 1;
      const way: East = faces[0] || faces[1] ? faces : [toBall[0] / far, toBall[1] / far];
      const glad = scored && of === (turn & 1) && i % side === 1;
      return person(plot, at, way, id, { paint: team(of), flap, ...(!hasBall && glad && { pose: 'wave' }) }, { fieldLabel: 'Basketball player (simulated)', ...(glad && { emoji: says(id, turn, 'happy') }) }); // prettier-ignore
    });
    const [lng, lat] = plot.at(...ball.at);
    const ballId = seedOf(own, 40);
    out.push({
      ...{ kind: 'person', prop: 'ball', lng, lat, drawSeed: ballId, flap: 0, stays: true },
      ...{ paint: Paint.orange, up: ball.high, fieldLabel: 'Basketball (simulated)' },
    });
    const rows = benchesOf(roof);
    if (rows.length && side >= 3)
      for (let i = 0; i < watch; i++) {
        const dice = (tag: number) => sample(own, i + 100, tag);
        const row = Math.floor(dice(TAGS.wait) * rows.length);
        const id = seedOf(own, 41 + i);
        const at: East = [(((i + 0.2 + 0.6 * dice(TAGS.seat)) / watch) * 1.6 - 0.8) * court[0], rows[row]!]; // prettier-ignore
        const paint = SHIRT_PAINTS[Math.floor(dice(TAGS.shirt) * SHIRT_PAINTS.length)]!;
        const claps = scored && dice(TAGS.team) < 0.6;
        out.push(person(plot, at, [0, -1], id, { figure: claps ? 'adult' : 'seated', paint, ...(claps && { pose: 'wave' }) }, { up: COURT.benches.high * (row + 1), fieldLabel: 'Watching the game (simulated)', ...(claps && i === turn % watch && { emoji: says(id, turn, 'basketball') }) })); // prettier-ignore
      }
    const was = this.heard.get(own);
    this.heard.set(own, { bounces, turn: scored ? turn : (was?.turn ?? -1) });
    if (was && bounces > was.bounces && bounces < was.bounces + 3 && ball.high < 1.2)
      cues.push({ kind: 'dribble', id: ballId, lng, lat });
    if (was && scored && was.turn !== turn) cues.push({ kind: 'basket', id: ballId, lng, lat });
    return out;
  }
  /** Of those that are out of view nothing is remembered. */
  keep(roofs: readonly Roof[]) {
    for (const own of this.heard.keys())
      if (!roofs.some((roof) => roof.own === own)) this.heard.delete(own);
  }
}

export const FILLS = {
  /** How many of the places at the pumps are taken from then on, minutes past midnight, of 1. */
  hours: [
    [0, 0.12],
    [6 * 60, 0.55],
    [9 * 60, 0.4],
    [16 * 60, 0.6],
    [19 * 60, 0.35],
    [22 * 60, 0.15],
  ],
  crafts: ['car', 'tricycle', 'car', 'motorcycle', 'car', 'jeepney', 'motorcycle'],
  /** How long an attendant takes for one round, s, and which part of it they fill the tank. */
  round: 26,
  fills: [0.24, 0.78],
  walks: 0.12,
} as const;
export type Bay = {
  craft: (typeof FILLS.crafts)[number];
  paint: number;
  /** The middle of the vehicle, its tank, and where its pump is; m along and across the roof. */
  at: East;
  tank: East;
  pump: East;
  faces: 1 | -1;
  /** Whether the hose is in it now. */
  fills: boolean;
  /** Where the attendant is, and where they look. */
  hand: East;
  looks: East;
  walked: number;
};
/** The vehicles at the pumps of a gas station: one on either side of each curb. */
export function baysAt(roof: Roof, { time, minutes }: Hour): Bay[] {
  const { hours, crafts, round, fills, walks } = FILLS;
  const { own } = roof,
    { curb, pump } = STATION;
  return pumpsOf(roof).flatMap(([x, y], i) =>
    ([-1, 1] as const).flatMap((side): Bay[] => {
      const one = i * 2 + (side > 0 ? 1 : 0);
      // Others come once an hour, at each place at a minute of its own.
      const turned = (minutes + 60 * sample(own, one, TAGS.wait)) % 1440;
      const [, share] = since(hours, turned),
        hour = Math.floor(turned / 60);
      const dice = (tag: number) => sample(own + hour * 101, one, tag);
      if (dice(TAGS.comes) >= share) return [];
      const craft = crafts[Math.floor(dice(TAGS.craft) * crafts.length)]!;
      const { width, paints } = VEHICLES[craft];
      // Right beside the curb, each with the street's own side to its right.
      const across = y + side * (curb[1] / 2 + 0.7 + width / 2);
      // It would stick out of the canopy, into those who go round it.
      if (Math.abs(across) + width / 2 > roof.half[1] + 1) return [];
      const at: East = [x + (dice(TAGS.spot) - 0.5) * 0.8, across];
      const faces = side > 0 ? 1 : -1;
      const from: East = [x + (one % 4 < 2 ? 1 : -1) * pump[0], y + side * (curb[1] / 2 + 0.25)];
      const tank: East = [at[0] - faces * 0.6, across - side * (width / 2 + 0.28)];
      const t = ((((time + dice(TAGS.wait) * round) % round) + round) % round) / round;
      const ease = (s: number) => Math.max(0, Math.min(1, s));
      const gone = ease((t - fills[0] + walks) / walks) - ease((t - fills[1]) / walks);
      const hand: East = [from[0] + (tank[0] - from[0]) * gone, from[1] + (tank[1] - from[1]) * gone]; // prettier-ignore
      const far = Math.hypot(tank[0] - from[0], tank[1] - from[1]);
      const walking = gone > 0 && gone < 1;
      const looks: East = walking
        ? [((tank[0] - from[0]) / (far || 1)) * (t < 0.5 ? 1 : -1), ((tank[1] - from[1]) / (far || 1)) * (t < 0.5 ? 1 : -1)] // prettier-ignore
        : [0, gone ? side : -side];
      return [{ craft, paint: paints[Math.floor(dice(TAGS.paint) * paints.length)]!, at, tank, pump: from, faces, fills: gone >= 1, hand, looks, walked: walking ? gone * far : 0 }]; // prettier-ignore
    }),
  );
}
export function atPumps(roof: Roof, bays: readonly Bay[]): Extra[] {
  const { plot, own } = roof;
  return bays.flatMap(({ craft, paint, at, faces, fills, hand, looks, walked }, i): Extra[] => {
    const [lng, lat] = plot.at(...at);
    const id = seedOf(own, 200 + i * 2);
    return [
      {
        ...{ kind: 'vehicle', vehicle: craft, paint, lng, lat, drawSeed: id, flap: 0 },
        ...{ ahead: plot.at(at[0] + faces, at[1]), side: plot.at(at[0], at[1] + faces) },
        ...{ parked: true, dim: true, stays: true, fieldLabel: 'Filling up (simulated)' },
      },
      person(plot, hand, looks, id + 1, { kind: 'worker', paint: STATION_SHIRT, flap: walked ? walkFlap(walked, 0.6) : 0, ...(fills && { pose: 'gesture' }) }, { fieldLabel: 'Pump attendant (simulated)' }), // prettier-ignore
    ];
  });
}
const STATION_SHIRT = Paint.red;

export const BELOW = {
  /** How many are at work on each floor under the one that is being built, and for how long in one place, s. */
  each: 2,
  stays: 15,
  walks: 0.9,
  /** How far in from the edge, m: one looks at them from outside. */
  edge: 1.1,
  works: ['hammer', 'lean', 'rake', 'hammer'],
} as const;
/** Those at work on the floors below, while the others are up on the last one. */
export function onFloors(building: VisibleAgent, time: number): Extra[] {
  const works = building.works!;
  const { up } = floorsOf(works);
  const own = building.drawSeed ?? 0,
    plot = plotOf(building);
  const [long, deep] = [works.length / 2 - BELOW.edge, works.width / 2 - BELOW.edge];
  const out: Extra[] = [];
  for (let floor = 0; floor < up; floor++)
    for (let one = 0; one < BELOW.each; one++) {
      const i = floor * 8 + one,
        dice = (n: number, tag: number) => sample(own + i * 977, n, tag);
      const { stays, walks } = BELOW;
      const clock = time / stays + dice(0, TAGS.wait) * 7,
        nth = Math.floor(clock);
      // Along one side of it, so nobody has to go through a column.
      const side = one ? 1 : -1;
      const spot = (n: number): East => [
        (dice(n, TAGS.spot) * 2 - 1) * long,
        side * (deep - 0.8 * dice(n, TAGS.seat)),
      ];
      const [from, to] = [spot(nth - 1), spot(nth)];
      const far = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1;
      const gone = Math.min(1, ((clock - nth) * stays * walks) / far);
      const way: East = [(to[0] - from[0]) / far, (to[1] - from[1]) / far];
      const at: East = [from[0] + (to[0] - from[0]) * gone, from[1] + (to[1] - from[1]) * gone];
      const job = BELOW.works[Math.floor(dice(nth, TAGS.craft) * BELOW.works.length)]!;
      const id = seedOf(own, 300 + i);
      out.push(person(plot, at, gone < 1 ? way : [0, side], id, { kind: 'crew', paint: Paint.orange, flap: gone < 1 ? walkFlap(gone * far, 0.7) : 0 }, { up: floor * FLOORS.high, builds: true, ...(gone >= 1 && { work: job }), fieldLabel: 'Construction worker (simulated)' })); // prettier-ignore
    }
  return out;
}
