/**
 * The river's procession (SPEC.md §4 "Processions"): a river of lights with the barge in the middle.
 * The simulation says where each boat is; they are drawn here, with all that floats and shines
 * round them, and answer whoever clicks on them.
 */
import type { FluvialRoute } from '@atlas/shared';
import { VEHICLES } from '../life/vehicles';
import { doves } from '../scenes/acts/doves';
import { placeOn, type Pose } from '../scenes/crafts';
import { ease, On, type Stage } from '../scenes/stage';
import { banks, BURNS, cluster, clusterLight, clusters, DRIFTS, ownCandle, ownLight, petals } from './river/afloat'; // prettier-ignore
import { BARGE, barge, bargeLight } from './river/barge';
import { lanternLight, Shipyard, sings, wake } from './river/boats';
import { Course } from './river/course';
import { glimOf, ring, within } from './river/glim';
import { Mirror } from './river/mirror';
import type { FestiveClick, FestiveFrame, FestiveSound, Festivity, LngLat } from './types';

/** The few who sing in the boats, the water at the hulls, and the bell of the church at its end. */
export type RiverSound = 'river-hymn' | 'river-hulls' | 'river-bell';
/** A candle was set on the water, or the barge or one of the boats was greeted. */
export type RiverTap = 'river-candle' | 'river-barge' | 'river-boat';
export type RiverSeen = 'river-barge' | 'river-boats' | 'river-candles' | 'river-lights';

/** From where on there is anything to be seen of it, and how many candles a visitor may set out. */
const FROM_ZOOM = 15,
  MOST = 80;

/** One of the procession's boats, on the map: its place, a meter ahead, and which of its kind. */
type Hull = { at: LngLat; ahead: LngLat; n: number; of: 'barge' | 'towing' | 'ahead' | 'behind' };
type Fleet = { hulls: Hull[]; ropes: (readonly LngLat[])[] };

/** Whether it is drawn here, and not with whoever else the simulation has out. */
const isOurs = ({ event, kind, aboard }: FestiveFrame['agents'][number]) =>
  !!event && (kind === 'boat' || !!aboard);

/** The simulation's boats by what they are: they come in the same order every time. */
function fleetOf({ agents }: FestiveFrame): Fleet {
  const fleet: Fleet = { hulls: [], ropes: [] };
  const counts = { barge: 0, towing: 0, ahead: 0, behind: 0 };
  let lead: Hull | undefined;
  for (const agent of agents) {
    if (!agent.event || agent.kind !== 'boat') continue;
    if (agent.line) {
      if (!agent.line.tip) fleet.ropes.push(agent.line.points);
      continue;
    }
    if (!agent.vehicle || !agent.ahead) continue;
    const at = [agent.lng, agent.lat] as const;
    let of: Hull['of'] = 'behind';
    if (agent.vehicle === 'pagoda') of = 'barge';
    else if (agent.vehicle === 'voyador') of = 'towing';
    else if (lead) {
      const [east, north] = [lead.ahead[0] - lead.at[0], lead.ahead[1] - lead.at[1]];
      if ((at[0] - lead.at[0]) * east + (at[1] - lead.at[1]) * north > 0) of = 'ahead';
    }
    const hull = { at, ahead: agent.ahead, n: counts[of]++, of };
    if (of === 'barge') lead = hull;
    fleet.hulls.push(hull);
  }
  return fleet;
}

/** How fast the greeting runs out over the water, m/s, and for how long, s. */
const RUNS = 11,
  GREETS = 7;
/** For how long the water is stirred round a boat that was greeted, s. */
const STIRS = 2.8;
/** Doves go up from it, and are out of sight after so many s. */
const DOVES = 11,
  GONE = 16;

/** From how far along on the church's bell rings it in, s from stroke to stroke, and 12 of every 36. */
const NEARS = 0.93,
  RINGS = 2.4,
  PEAL = 12,
  AGAIN = 36;

export function river(): Festivity {
  let candle: { s: number; off: number; at: LngLat; from: number; own: number }[] = [];
  let set = 0;
  /** When the barge was greeted last, and each boat, and where the doves went up. */
  let cheer: { from: number; at: LngLat } | undefined;
  const greeted = new Map<string, number>();
  const mirror = new Mirror();
  const yard = new Shipyard();
  /** When the church's bell began to ring for it. */
  let rung: number | undefined;
  let courses: { of: FluvialRoute; course: Course } | undefined;

  const routeOf = ({ event }: FestiveFrame) =>
    event?.route.kind === 'fluvial' ? event.route : undefined;
  const courseOf = (route: FluvialRoute) => {
    if (courses?.of !== route) courses = { of: route, course: new Course(route) };
    return courses.course;
  };
  const nameOf = ({ of, n }: Hull) => `${of}${n}`;

  /** Where the barge is along the river, m: by the simulation, or by its route while that waits. */
  const bargeAt = (
    route: FluvialRoute,
    course: Course,
    hulls: readonly Hull[],
    progress: number,
  ) => {
    const hull = hulls.find(({ of }) => of === 'barge');
    if (hull) return course.find(hull.at)[0];
    const [from, to] = [route.departure_m ?? 0, route.landing_m ?? course.length];
    return from + (to - from) * progress;
  };

  function draw(stage: Stage, frame: FestiveFrame) {
    const route = routeOf(frame);
    if (!route) return;
    const { time, wind } = frame;
    const course = courseOf(route);
    course.open(stage, 12);
    const { hulls, ropes } = fleetOf(frame);
    const glim = glimOf(frame);
    const middle = bargeAt(route, course, hulls, frame.event!.progress);
    const since = cheer ? time - cheer.from : -1;
    const angle = Math.atan2(wind.dir[1], wind.dir[0]);
    const poseOf = ({ at, ahead }: Hull): Pose => {
      const [x, y] = stage.spot([at[0], at[1]]);
      const [ax, ay] = stage.spot([ahead[0], ahead[1]]);
      const turn = Math.PI / 24;
      return { x, y, angle: Math.round(Math.atan2(ay - y, ax - x) / turn) * turn };
    };
    const lying = hulls.map((hull) => ({ hull, pose: poseOf(hull) }));
    const lead = lying.find(({ hull }) => hull.of === 'barge')?.pose;
    /** The greeting reaches those farther off later; or they were greeted themselves. */
    const sinceOf = (hull: Hull, { x, y }: Pose) => {
      const own = time - (greeted.get(nameOf(hull)) ?? Infinity);
      const heard = lead && since >= 0 ? since - Math.hypot(x - lead.x, y - lead.y) / RUNS : -1;
      return own >= 0 ? own : heard;
    };

    // First whatever shines, then the ripples that catch it, and on those what floats.
    mirror.open(stage, course);
    const shown = { glim, wind: angle, cheered: since };
    if (lead) bargeLight(stage, mirror, lead, shown);
    for (const { hull, pose } of lying)
      if (hull.of !== 'barge') {
        const [x, y] = hull.of === 'towing' ? placeOn(pose, 5.5, 0) : [pose.x, pose.y];
        const lit = lanternLight(
          hull.of === 'behind' ? hull.n : undefined,
          glim,
          sinceOf(hull, pose),
        );
        mirror.shine(x, y, ...lit);
      }
    const afloat = clusters(stage, course, middle, glim);
    for (const one of afloat) clusterLight(mirror, one, glim);
    candle = candle.filter(({ from }) => time - from < BURNS);
    const own = candle.map((one) => {
      const age = time - one.from;
      const bob = 0.5 * (Math.sin(age * 0.4 + one.own) - Math.sin(one.own));
      const [x, y] = course.holds([one.s, one.off], 3)
        ? course.place(one.s - DRIFTS * age, one.off + bob)
        : stage.spot([one.at[0], one.at[1]]);
      return { x, y, from: one.from, own: one.own };
    });
    for (const one of own) ownLight(stage, mirror, one);
    if (lead && since >= 0 && since < GREETS) mirror.shine(lead.x, lead.y, 8 + since * RUNS, 1.4 * (1 - since / GREETS)); // prettier-ignore
    mirror.draw(frame.night);

    if (within(stage, 1.5)) {
      if (lead) wake(stage, lead, BARGE.length / 2 - 1, BARGE.width / 2, 34, 0.3);
      for (const { hull, pose } of lying) if (hull.of === 'towing') wake(stage, pose, -5, 0.7, 6);
    }
    petals(stage, course, middle, since >= 0 ? 0.7 * (1 - ease(0, 40, since)) : 0);
    for (const one of afloat) cluster(stage, one);
    for (const rope of ropes) towed(stage, rope);
    for (const { hull, pose } of lying) {
      const greets = sinceOf(hull, pose);
      if (hull.of === 'towing') yard.voyador(stage, pose, hull.n, Math.floor(hull.n / 3), greets);
      else if (hull.of === 'ahead' && hull.n % 5 === 0) yard.rescue(stage, pose, hull.n);
      else if (hull.of !== 'barge') yard.small(stage, pose, hull.n, glim, greets);
    }
    // Around the one that was clicked on the water is stirred up.
    for (const { hull, pose } of lying) {
      const own = time - (greeted.get(nameOf(hull)) ?? Infinity);
      if (own < 0 || own > STIRS) continue;
      const half = hull.of === 'towing' ? 5 : 2;
      for (const late of [0, 0.7])
        if (own > late) ring(stage, pose.x, pose.y, half + (own - late) * 4, 1 - own / STIRS, 0xfff0c0); // prettier-ignore
    }
    // Boats make way for what a visitor set out.
    for (const one of own) ownCandle(stage, one);
    banks(stage, course, glim, wind.strength);
    if (!lead) return;
    // Two boats keep watch on either side of it.
    const { half, angle: runs } = course.at(middle);
    if (half > BARGE.width / 2 + 4)
      for (let i = 0; i < 4; i++) {
        const s = middle + (i & 2 ? -15 : 13) + 1.5 * Math.sin(time * 0.2 + i);
        const [x, y] = course.place(s, (i & 1 ? 1 : -1) * (half - 2.2));
        yard.rescue(stage, { x, y, angle: runs }, i);
      }
    barge(stage, lead, shown);
    if (since >= 0 && since < GONE) greeting(stage, lead, since);
  }

  /** A ring of light and petals that runs out from the barge, and doves over everything. */
  function greeting(stage: Stage, { x, y }: Pose, since: number) {
    if (since < GREETS) {
      const left = 1 - since / GREETS;
      const out = 5 + since * RUNS;
      for (const [behind, ink] of [
        [0, 0xfff0b8],
        [2.2, 0xffc640],
        [4.4, 0xff7fb0],
        [7, 0xffa63a],
      ] as const)
        // prettier-ignore
        if (out > behind + 4) ring(stage, x, y, out - behind, left, ink);
    }
    if (!within(stage, 4)) return;
    stage.aloft = true;
    doves(stage, { kind: 'doves', at: [cheer!.at[0], cheer!.at[1]], radius: 26, count: DOVES }, since, 7); // prettier-ignore
    stage.aloft = false;
  }

  /** Whichever of the boats is there. */
  const hullAt = (at: LngLat, hulls: readonly Hull[], more: number): Hull | undefined => {
    const kx = 111_320 * Math.cos((at[1] * Math.PI) / 180);
    let best: Hull | undefined;
    let least = Infinity;
    for (const hull of hulls) {
      const off = Math.hypot((hull.at[0] - at[0]) * kx, (hull.at[1] - at[1]) * 111_320);
      const reach = hull.of === 'barge' ? BARGE.length / 2 + 0.5 : hull.of === 'towing' ? VEHICLES.voyador.length / 2 : 3; // prettier-ignore
      // The barge is under whoever is beside it.
      if (off > reach + more || off - reach >= least) continue;
      least = off - reach;
      best = hull;
    }
    return best;
  };

  return {
    on: (frame) => !!routeOf(frame) && frame.zoom >= FROM_ZOOM,
    owns: isOurs,
    draw,
    tap(click: FestiveClick, frame) {
      const route = routeOf(frame);
      const { at, agent, ground } = click;
      if (!route || click.crowd) return undefined;
      const { hulls } = fleetOf(frame);
      // A click on a boat comes with whoever it is; the barge is broader here than the simulation has it.
      const boat = agent
        ? isOurs(agent) && hullAt([agent.lng, agent.lat], hulls, 2)
        : ground === 'water' && hullAt(at, hulls.filter(({ of }) => of === 'barge'), 0); // prettier-ignore
      if (boat) {
        if (boat.of !== 'barge') {
          greeted.set(nameOf(boat), frame.time);
          return 'river-boat';
        }
        cheer = { from: frame.time, at: boat.at };
        return 'river-barge';
      }
      if (agent || ground !== 'water') return undefined;
      const [s, off] = courseOf(route).find(at);
      candle.push({ s, off, at, from: frame.time, own: ++set });
      if (candle.length > MOST) candle.shift();
      return 'river-candle';
    },
    sounds(frame) {
      const route = routeOf(frame);
      if (!route) return [];
      const [west, south, east, north] = frame.bounds;
      const middle = [(west + east) / 2, (south + north) / 2] as const;
      const far = ({ at }: Hull) => Math.hypot(at[0] - middle[0], at[1] - middle[1]);
      const nearest = (hulls: readonly Hull[]) =>
        hulls.reduce<Hull | undefined>((best, hull) => (best && far(best) <= far(hull) ? best : hull), undefined); // prettier-ignore
      const { hulls } = fleetOf(frame);
      const out: FestiveSound[] = [];
      const [one, choir] = [
        nearest(hulls),
        nearest(hulls.filter(({ of, n }) => of === 'behind' && sings(n))),
      ];
      if (one) out.push({ of: 'river-hulls', lng: one.at[0], lat: one.at[1] });
      if (choir) out.push({ of: 'river-hymn', lng: choir.at[0], lat: choir.at[1] });
      if (frame.event!.progress > NEARS) {
        rung ??= frame.time;
        const stroke = Math.floor((frame.time - rung) / RINGS);
        const [lng, lat] = route.route.at(-1)!;
        // Ids by the thousand keep it to one note.
        if (stroke % AGAIN < PEAL) out.push({ of: 'river-bell', lng, lat, id: (stroke + 1) * 1000, age: (frame.time - rung) % RINGS }); // prettier-ignore
      } else rung = undefined;
      return out;
    },
    seen: (frame) => {
      const route = routeOf(frame);
      if (!route) return [];
      const [west, south, east, north] = frame.bounds;
      const inView = ([lng, lat]: LngLat) => lng >= west && lng <= east && lat >= south && lat <= north; // prettier-ignore
      const course = courseOf(route);
      const out: RiverSeen[] = [];
      const { hulls } = fleetOf(frame);
      if (hulls.some(({ of, at }) => of === 'barge' && inView(at))) out.push('river-barge');
      if (hulls.some(({ of, at }) => of !== 'barge' && inView(at))) out.push('river-boats');
      for (let s = 0; s <= course.length; s += 20)
        if (inView(course.lngLat(s))) {
          out.push('river-candles', 'river-lights');
          break;
        }
      return out;
    },
    clear() {
      candle = [];
      cheer = rung = undefined;
      greeted.clear();
    },
  };
}

/** A rope from one boat to the next, that lies on the water where it sags. */
function towed(stage: Stage, points: readonly LngLat[]) {
  if (!within(stage, 2.6)) return;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    stage.line(stage.spot([a[0], a[1]]), stage.spot([b[0], b[1]]), 0x8f7f5c, { on: On.water });
  }
}
