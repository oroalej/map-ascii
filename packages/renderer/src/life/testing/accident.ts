/** A town small enough to follow a road accident in (life/crash.ts), and a record of what goes on there. */
import type { AccidentMoment, DialogueChoice } from '@atlas/shared';
import { lngLatToTile } from '../../raster/tile-space';
import { activityLevels } from '../config';
import type { Someone } from '../crash-actors';
import type { Spot } from '../crash-street';
import type { NarrowState } from '../narrows';
import type { Body, Point } from '../occupancy';
import type { Mover, VisibleAgent } from '../simulate';
import { VEHICLES, type CraftType } from '../vehicles';
import { at, home, homePm, serviceTown, type House } from './service';

/** The view, m from the corner of `home`: a street with a crossroads at either end, and houses beside it. */
export const VIEW = [170, 150, 610, 450] as const;
export const HOUSES = [330, 360, 390, 420, 450].flatMap((x): House[] => [
  [x, 280, 9, 8],
  [x, 312, 9, 8],
]);
const X = [-30, 90, 290, 490, 690],
  Y = [-30, 100, 200, 300, 400, 500, 690];
export const STREETS = [
  ...Y.slice(1, -1).map((y) => ({ id: `row ${y}`, points: X.map((x) => [x, y] as const) })),
  ...X.slice(1, -1).map((x) => ({ id: `column ${x}`, points: Y.map((y) => [x, y] as const) })),
];
export const MOMENTS = Object.keys({
  ...{ bumped: 1, sorry: 1, unhurt: 1, 'call-police': 1, 'police-here': 1 },
  ...{ queued: 1, detour: 1, towing: 1, 'road-open': 1 },
} satisfies Record<AccidentMoment, 1>) as AccidentMoment[];
/** Every line is called what it is for. */
const LINES = MOMENTS.map((works): DialogueChoice => ({
  ...{ id: works, kind: 'cheer', turns: 1, delivery: 'utterance', speakers: [0] },
  conditions: { works },
}));

export function crashTown(today = 20_000, width = 8) {
  const t = serviceTown(
    STREETS.map((one) => ({ ...one, width })),
    VIEW,
    undefined,
    HOUSES,
    { dialogue: LINES },
  );
  t.world.setAccidents({ every: [5, 9] });
  t.env.today = today;
  const [[west, north], [east, south]] = [at([VIEW[0], VIEW[1]]), at([VIEW[2], VIEW[3]])];
  return {
    ...t,
    crash: () => t.world['crash']!,
    scene: () => t.world['crash']?.scene,
    /** What a visitor sees of it, close up. */
    sees: (zoom = 18) =>
      t.world.visible(zoom, activityLevels(1), at([390, 300]), undefined, [west, south, east, north]), // prettier-ignore
  };
}
export type CrashTown = ReturnType<typeof crashTown>;

/** m from the corner of `home`. */
export const metres = ({ lng, lat }: { lng: number; lat: number }): Point => {
  const { x, y } = lngLatToTile(home, lng, lat);
  return { x: x / homePm, y: y / homePm };
};
/** The same with the way it faces. */
const facing = (one: { lng: number; lat: number; ahead: readonly [number, number] }) => {
  const p = metres(one),
    q = metres({ lng: one.ahead[0], lat: one.ahead[1] }),
    long = Math.hypot(q.x - p.x, q.y - p.y);
  return { ...p, hx: (q.x - p.x) / long, hy: (q.y - p.y) / long };
};

/** A vehicle at one moment; `out`: of the traffic, for the accident; `up`: on the bed of the truck. */
export type Vehicle = Body & { m: Mover; craft: CraftType; v: number; out: boolean; up: boolean };
export type Moment = {
  time: number;
  /** Since the two were taken out of the traffic, s; whether the police lead the traffic past them. */
  since?: number;
  directed?: boolean;
  /** The street is free again. */
  open?: boolean;
  state?: NarrowState | undefined;
  vehicles: Vehicle[];
  /** Those on foot whom the accident brought there, and the way each is drawn to face. */
  people: (Point & { hx: number; hy: number; who: Someone })[];
  cones: Point[];
  /** What there is to see of all that, every other step, as it takes a while to find out. */
  agents?: VisibleAgent[] | undefined;
};

function momentOf(t: CrashTown, time: number, agents?: VisibleAgent[]): Moment {
  const scene = t.scene(),
    vehicles: Vehicle[] = [];
  const add = (
    m: Mover,
    p: Point & { hx: number; hy: number },
    v: number,
    out: boolean,
    up = false,
  ) => {
    const { length, width } = VEHICLES[m.vehicle!];
    vehicles.push({ ...p, length, width, m, craft: m.vehicle!, v, out, up });
  };
  for (const life of t.lives())
    for (const m of life.movers) {
      if (m.kind !== 'vehicle') continue;
      const { x, y, hx, hy } = life.pose(m),
        { perMeter: pm } = life;
      add(m, { x: x / pm, y: y / pm, hx, hy }, (m.v ?? m.speed) / pm, false);
    }
  if (!scene) return { time, vehicles, people: [], cones: [], agents };
  const { street, cars, people, things } = scene,
    truck = cars.find(({ tow }) => tow?.load);
  for (const { mover, stand, carried } of cars) {
    const load = carried && truck?.tow?.load;
    if (!load) {
      add(mover, facing(street.pose(stand)), 0, true);
      continue;
    }
    // On the bed it goes wherever the truck does.
    const { x, y, hx, hy } = facing(street.pose(truck.stand)),
      { back, right, turn } = load,
      [c, s] = [Math.cos(turn), Math.sin(turn)];
    const on = { x: x - hx * back - hy * right, y: y - hy * back + hx * right };
    add(mover, { ...on, hx: hx * c - hy * s, hy: hy * c + hx * s }, 0, true, true);
  }
  const spot = (one: Spot) => {
    const [lng, lat] = street.at(one);
    return metres({ lng, lat });
  };
  return {
    ...{ time, vehicles, agents, since: scene.time, directed: scene.directed },
    ...{ open: scene.open, state: scene.state },
    people: people.map((who) => {
      const { lng, lat, ahead } = who.agent(street);
      return { who, ...facing({ lng, lat, ahead: ahead! }) };
    }),
    cones: things.filter(({ kind }) => kind === 'cone').map(spot),
  };
}

/** One accident from the moment it is asked for, step by step. */
export class Story {
  readonly moments: Moment[] = [];
  constructor(
    readonly t: CrashTown = crashTown(),
    /** Whether to write down what there is to see as well. */
    private readonly sees = false,
    readonly dt = 0.1,
  ) {
    t.sees();
    t.step(dt);
    t.world.crashSoon();
  }
  /** Goes on until something is so; that moment. */
  until(is: (now: Moment) => unknown, within = 200): Moment {
    for (let left = within; left > 0; left -= this.dt) {
      this.t.step(this.dt);
      const count = this.moments.length,
        now = momentOf(
          this.t,
          count * this.dt,
          this.sees && !(count % 2) ? this.t.sees() : undefined,
        );
      this.moments.push(now);
      if (is(now)) return now;
    }
    throw new Error('It never was.');
  }
  /** Where one was all the time. */
  path(m: Mover) {
    return this.moments.flatMap(({ time, vehicles }) =>
      vehicles.filter((one) => one.m === m).map((one) => ({ ...one, time })),
    );
  }
}
