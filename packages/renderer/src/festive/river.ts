/**
 * The river's procession (SPEC.md §4 "Processions"): a river of lights with the barge in the middle.
 * The light is that of candles in the hands of those on the banks and in the boats, and the water
 * throws it back. The simulation says where each boat is; they are drawn here, and answer whoever
 * clicks on them. Lamps on the barge, doves and the drifting candle of a visitor are our own.
 */
import type { FluvialRoute } from '@atlas/shared';
import { doves } from '../scenes/acts/doves';
import { placeOn, type Pose } from '../scenes/crafts';
import { On, type Stage } from '../scenes/stage';
import { BURNS, DRIFTS, goodFor, ownCandle, ownLight, SMOKES, wearOf } from './river/afloat';
import { bankLight, candles, kerchiefs } from './river/banks';
import { BARGE, barge, bargeLight } from './river/barge';
import { candleLight, Shipyard, wake } from './river/boats';
import { Course } from './river/course';
import { fleetOf, hullAt, isOurs, isOuter, joined, type Fleet, type Hull } from './river/fleet';
import { glimOf, ring, within } from './river/glim';
import { EVERY, fireworks, goesUp, NEARS } from './river/landing';
import { Mirror } from './river/mirror';
import { braved, drops, rolls, swell } from './river/swell';
import { heardOf, voicesOf, type Done } from './river/voices';
import type { WeatherSeen } from './weather';
import type { FestiveClick, FestiveFrame, Festivity, LngLat } from './types';

/** The water at the hulls, and at its end the bell of the church and the fireworks. */
export type RiverSound = 'river-hulls' | 'river-bell' | 'river-burst';
/** A candle was set on the water, or the barge or one of the boats was greeted. */
export type RiverTap = 'river-candle' | 'river-barge' | 'river-boat';
export type RiverSeen =
  | 'river-barge'
  | 'river-boats'
  | 'river-candles'
  | 'river-kerchiefs'
  | 'river-own'
  | 'river-fireworks';

/** From where on there is anything to be seen of it, and how many candles a visitor may set out. */
const FROM_ZOOM = 15,
  MOST = 80;

/** A candle that a visitor set out: where along the river and across it, on the map, and when. */
type Floats = { s: number; off: number; at: LngLat; from: number; own: number; worn: number; out?: number }; // prettier-ignore
/** Whether there is still something of it on the water. */
const floatsOn = ({ from, out }: Floats, time: number) => time - from < BURNS && !(out !== undefined && time - out > SMOKES); // prettier-ignore
/** How long the boats of a picture are as good as those of now, s: about as long as it is shown. */
const LASTS = 0.1;

/** How far off the screen a boat's wake and its light on the water may still reach it from, m. */
const BEYOND = 40;

/** How fast the greeting runs out over the water, m/s, and for how long, s. */
const RUNS = 11,
  GREETS = 7;
/** For how long the water is stirred round a boat that was greeted, s. */
const STIRS = 2.8;
/** For how long everybody on the banks waves after that, s. */
const CHEERS = 14;
/** Doves go up from it, and are out of sight after so many s. */
const DOVES = 5,
  GONE = 16;

/** As it nears the church its bell rings it in: s from stroke to stroke, and 12 of every 36. */
const RINGS = 2.4,
  PEAL = 12,
  AGAIN = 36;

export function river(): Festivity {
  let candle: Floats[] = [];
  let set = 0;
  /** When the barge was greeted last, and each boat, and where the doves went up. */
  let cheer: { from: number; at: LngLat } | undefined;
  const greeted = new Map<string, number>();
  /** The last of each, for whoever has something to say to it. */
  let done: Done = {};
  let [deeds, cheers] = [0, 0];
  const mirror = new Mirror();
  const yard = new Shipyard();
  /** When the church's bell began to ring for it, and the fireworks to go up. */
  let rung: number | undefined;
  let courses: { of: FluvialRoute; course: Course } | undefined;

  const routeOf = ({ event }: FestiveFrame) =>
    event?.route.kind === 'fluvial' ? event.route : undefined;
  const courseOf = (route: FluvialRoute) => {
    if (courses?.of !== route) courses = { of: route, course: new Course(route) };
    return courses.course;
  };

  let known: { agents: FestiveFrame['agents']; time: number; drawn: boolean; fleet: Fleet } | undefined; // prettier-ignore
  /**
   * All the boats, and what ties them. They are worked out for a picture; between two of them
   * whoever asks what is said and heard on them gets those of the last.
   */
  const boatsOf = (
    { agents, time, weather }: FestiveFrame,
    course: Course,
    drawn = false,
  ): Fleet => {
    if (known?.agents === agents) known.drawn ||= drawn;
    else if (drawn || !known?.drawn || time < known.time || time - known.time > LASTS)
      known = {
        agents,
        time,
        drawn,
        fleet: braved(joined(fleetOf({ agents }), course), course, weather),
      };
    return known.fleet;
  };

  /** Where a candle has drifted by now, along the river and across it, or undefined past its banks. */
  const drifted = ({ s, off, from, own }: Floats, time: number, course: Course) => {
    const age = time - from;
    const bob = 0.5 * (Math.sin(age * 0.4 + own) - Math.sin(own));
    return course.holds([s, off], 3) ? ([s - DRIFTS * age, off + bob] as const) : undefined;
  };

  /** The rain and the wind wear on what a visitor has set out, and in the end put it out. */
  let worn: number | undefined;
  const wears = (stage: Stage, { time, weather }: FestiveFrame, course: Course) => {
    const dt = worn === undefined ? 0 : Math.min(1, Math.max(0, time - worn));
    worn = time;
    candle = candle.filter((one) => floatsOn(one, time));
    const wear = dt * wearOf(weather);
    if (!wear) return;
    for (const one of candle) {
      one.worn += wear;
      if (one.out !== undefined || one.worn < goodFor(stage, one.own)) continue;
      one.out = time;
      const lies = drifted(one, time, course);
      done = { ...done, out: { at: lies ? course.lngLat(...lies) : one.at, from: time, own: one.own, gale: weather.gale > 0.5 } }; // prettier-ignore
    }
  };

  /** Where the images go ashore; the river goes on. */
  const landingOf = (route: FluvialRoute) => {
    const course = courseOf(route);
    return course.lngLat(route.landing_m ?? course.length);
  };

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
    const { time, wind, weather } = frame;
    const { gale } = weather;
    const course = courseOf(route);
    course.open(stage, 12);
    const { hulls, ropes } = boatsOf(frame, course, true);
    const glim = glimOf(frame);
    const middle = bargeAt(route, course, hulls, frame.event!.progress);
    const since = cheer ? time - cheer.from : -1;
    const angle = Math.atan2(wind.dir[1], wind.dir[0]);
    const poseOf = ({ at, ahead, n, of }: Hull): Pose => {
      const [x, y] = stage.spot([at[0], at[1]]);
      const [ax, ay] = stage.spot([ahead[0], ahead[1]]);
      const turn = Math.PI / 24;
      // The barge is too heavy to be thrown about.
      const [dx, dy] = gale && of !== 'barge' ? swell(stage, x, y, gale) : [0, 0];
      const roll = gale && of !== 'barge' ? rolls(time, n, gale) : 0;
      return { x: x + dx, y: y + dy, angle: Math.round((Math.atan2(ay - y, ax - x) + roll) / turn) * turn }; // prettier-ignore
    };
    // Most of the fleet is far off the screen, and nothing of what it does gets there.
    const [west, south, east, north] = frame.bounds;
    const [aside, down] = [((east - west) * BEYOND) / stage.width, ((north - south) * BEYOND) / stage.height]; // prettier-ignore
    const here = ([lng, lat]: LngLat) => lng > west - aside && lng < east + aside && lat > south - down && lat < north + down; // prettier-ignore
    const lying = hulls.flatMap((hull) =>
      hull.of === 'barge' || here(hull.at) ? [{ hull, pose: poseOf(hull) }] : [],
    );
    const lead = lying.find(({ hull }) => hull.of === 'barge')?.pose;
    /** The greeting reaches those farther off later; or they were greeted themselves. */
    const sinceOf = (hull: Hull, { x, y }: Pose) => {
      const own = time - (greeted.get(hull.name) ?? Infinity);
      const heard = lead && since >= 0 ? since - Math.hypot(x - lead.x, y - lead.y) / RUNS : -1;
      return own >= 0 ? own : heard;
    };

    // First whatever shines, then the ripples that catch it, and on those what floats.
    mirror.open(stage, course);
    bankLight(stage, mirror, course, middle, glim, weather);
    const shown = { glim, wind: angle, cheered: since, weather };
    if (lead) bargeLight(stage, mirror, lead, shown);
    for (const { hull, pose } of lying)
      if (hull.of !== 'barge') {
        const [x, y] = hull.of === 'towing' ? placeOn(pose, 5.5, 0) : [pose.x, pose.y];
        mirror.shine(x, y, ...candleLight(glim, sinceOf(hull, pose), weather));
      }
    const landing = stage.spot([...landingOf(route)]);
    const burning = begun(frame);
    if (burning !== undefined) fireworks(stage, mirror, landing, burning, weather);
    wears(stage, frame, course);
    const own = candle.map((one) => {
      const lies = drifted(one, time, course);
      const [x, y] = lies ? course.place(...lies) : stage.spot([...one.at]);
      return { x, y, from: one.from, own: one.own, out: one.out };
    });
    for (const one of own) ownLight(stage, mirror, one, weather);
    if (lead && since >= 0 && since < GREETS) mirror.shine(lead.x, lead.y, 8 + since * RUNS, 1.4 * (1 - since / GREETS)); // prettier-ignore
    mirror.draw(frame.night, weather, wind);
    drops(stage, course, weather.rain);

    if (within(stage, 1.5)) {
      if (lead) wake(stage, lead, BARGE.length / 2 - 1, BARGE.width / 2, 34, 0.3);
      for (const { hull, pose } of lying) if (hull.of === 'towing') wake(stage, pose, -5, 0.7, 6);
    }
    for (const rope of ropes) if (rope.some(here)) towed(stage, rope, gale);
    for (const { hull, pose } of lying) {
      const greets = sinceOf(hull, pose);
      if (hull.of === 'towing') yard.voyador(stage, pose, hull.file, hull.rank, greets, weather);
      else if (hull.of !== 'barge') yard.small(stage, pose, hull.n, glim, greets, weather);
    }
    // Around the one that was clicked on the water is stirred up.
    for (const { hull, pose } of lying) {
      const own = time - (greeted.get(hull.name) ?? Infinity);
      if (own < 0 || own > STIRS) continue;
      const half = hull.of === 'towing' ? 5 : 2;
      for (const late of [0, 0.7])
        if (own > late) ring(stage, pose.x, pose.y, half + (own - late) * 4, 1 - own / STIRS, 0xfff0c0); // prettier-ignore
    }
    // Boats make way for what a visitor set out.
    for (const one of own) ownCandle(stage, one, weather);
    candles(stage, course, middle, glim, weather);
    kerchiefs(
      stage,
      course,
      middle,
      since < 0 ? 0 : Math.max(0, 1 - since / CHEERS),
      weather.cover,
    );
    if (lead) barge(stage, lead, shown);
    if (lead && since >= 0 && since < GONE) greeting(stage, lead, since);
    if (burning === undefined) return;
    stage.aloft = true;
    fireworks(stage, undefined, landing, burning, weather);
    stage.aloft = false;
  }

  /** For how long the bell has rung and the fireworks have gone up, s, once it nears its church. */
  function begun({ event, time }: FestiveFrame) {
    if (!event || event.progress <= NEARS) return (rung = undefined);
    return time - (rung ??= time);
  }

  /** A ring of light that runs out from the barge, and doves over everything. */
  function greeting(stage: Stage, { x, y }: Pose, since: number) {
    if (since < GREETS) {
      const left = 1 - since / GREETS;
      const out = 5 + since * RUNS;
      for (const [behind, ink] of [
        [0, 0xfff0b8],
        [2.2, 0xffc640],
        [4.4, 0xffa63a],
      ] as const)
        // prettier-ignore
        if (out > behind + 4) ring(stage, x, y, out - behind, left, ink);
    }
    if (!within(stage, 4)) return;
    stage.aloft = true;
    doves(stage, { kind: 'doves', at: [cheer!.at[0], cheer!.at[1]], radius: 26, count: DOVES }, since, 7); // prettier-ignore
    stage.aloft = false;
  }

  return {
    stands: true,
    on: (frame) => !!routeOf(frame) && frame.zoom >= FROM_ZOOM,
    draws: isOurs,
    draw,
    tap(click: FestiveClick, frame) {
      const route = routeOf(frame);
      const { at, agent, ground } = click;
      if (!route || (click.crowd && !click.stands)) return undefined;
      const { hulls } = boatsOf(frame, courseOf(route));
      // A click on a boat comes with whoever it is, but the barge is broader here than the simulation
      // has it, and it knows nothing of the outer files.
      const { stands } = click;
      // Whoever stands on the bank is not on the river, however near a boat is.
      const wet = stands ? courseOf(route).holds(courseOf(route).find(at)) : ground === 'water';
      // In a storm none of them is where the simulation has it, so only what is drawn there counts.
      const blown = frame.weather.gale > 0 && (agent ? isOurs(agent) : wet);
      const boat = blown
        ? hullAt(at, hulls, 0)
        : agent
        ? isOurs(agent) && hullAt([agent.lng, agent.lat], hulls, 2)
        : wet && hullAt(at, stands ? hulls : hulls.filter((hull) => hull.of === 'barge' || isOuter(hull)), 0); // prettier-ignore
      if (boat) {
        if (boat.of !== 'barge') {
          greeted.set(boat.name, frame.time);
          done = { boat: { hull: boat.name, from: frame.time, own: ++deeds } };
          return 'river-boat';
        }
        cheer = { from: frame.time, at: boat.at };
        done = { cheer: { from: frame.time, own: ++cheers } };
        return 'river-barge';
      }
      if (stands || (!blown && (agent || ground !== 'water'))) return undefined;
      const [s, off] = courseOf(route).find(at);
      candle.push({ s, off, at, from: frame.time, own: ++set, worn: 0 });
      if (candle.length > MOST) candle.shift();
      done = { candle: { at, from: frame.time, own: set } };
      return 'river-candle';
    },
    sounds(frame) {
      const route = routeOf(frame);
      if (!route) return [];
      const out = heardOf(frame, boatsOf(frame, courseOf(route)).hulls);
      const since = begun(frame);
      if (since === undefined) return out;
      const [lng, lat] = landingOf(route);
      const stroke = Math.floor(since / RINGS);
      if (stroke % AGAIN < PEAL) out.push({ of: 'river-bell', lng, lat, id: stroke + 1, age: since % RINGS }); // prettier-ignore
      if (goesUp(Math.floor(since / EVERY), frame.weather)) out.push({ of: 'river-burst', lng, lat, id: Math.floor(since / EVERY) + 1, age: since % EVERY }); // prettier-ignore
      return out;
    },
    bubbles(frame) {
      const route = routeOf(frame);
      return route ? voicesOf(frame, boatsOf(frame, courseOf(route)).hulls, done) : [];
    },
    seen: (frame) => {
      const route = routeOf(frame);
      if (!route) return [];
      const [west, south, east, north] = frame.bounds;
      const inView = ([lng, lat]: LngLat) => lng >= west && lng <= east && lat >= south && lat <= north; // prettier-ignore
      const course = courseOf(route);
      const out: (RiverSeen | WeatherSeen)[] = [];
      const { hulls } = boatsOf(frame, course);
      if (hulls.some(({ of, at }) => of === 'barge' && inView(at))) out.push('river-barge');
      if (hulls.some(({ of, at }) => of !== 'barge' && inView(at))) out.push('river-boats');
      for (let s = 0; s <= course.length; s += 20)
        if (inView(course.lngLat(s))) {
          out.push('river-candles');
          break;
        }
      const floats = (one: Floats) => {
        const lies = drifted(one, frame.time, course);
        return floatsOn(one, frame.time) && inView(lies ? course.lngLat(...lies) : one.at);
      };
      if (candle.some(floats)) out.push('river-own');
      const lead = hulls.find(({ of }) => of === 'barge');
      // Near it, though it may be out of view itself.
      if (out.includes('river-candles') && lead && hulls.some(({ at }) => inView(at))) out.push('river-kerchiefs'); // prettier-ignore
      if (frame.event!.progress > NEARS && frame.weather.gale < 0.3 && inView(landingOf(route)))
        out.push('river-fireworks');
      // From where on they are more than specks.
      if (frame.weather.cover > 0.3 && frame.zoom >= 17.5 && (out.includes('river-boats') || out.includes('river-barge'))) out.push('umbrellas'); // prettier-ignore
      return out;
    },
    clear() {
      candle = [];
      cheer = rung = known = worn = undefined;
      done = {};
      greeted.clear();
    },
  };
}

const ROPE = 0xffe2a0;
/** A rope from one boat to the next, that lies on the water where it sags. */
function towed(stage: Stage, points: readonly LngLat[], gale: number) {
  if (!within(stage, 2.6)) return;
  const spots = points.map((at) => {
    const [x, y] = stage.spot([...at]);
    if (!gale) return [x, y] as const;
    // It goes with the boats at its ends.
    const [dx, dy] = swell(stage, x, y, gale);
    return [x + dx, y + dy] as const;
  });
  for (let i = 1; i < spots.length; i++) {
    const [a, b] = [spots[i - 1]!, spots[i]!];
    // Dark water on either side of it, so it is seen as one line from boat to boat.
    const [dx, dy] =
      Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]) ? [0, stage.tall] : [stage.wide, 0];
    if (within(stage, 1.3))
      for (const side of [-1, 1])
        stage.line([a[0] + dx * side, a[1] + dy * side], [b[0] + dx * side, b[1] + dy * side], 0, { glyph: ' ', on: On.water }); // prettier-ignore
    stage.line(a, b, ROPE, { on: On.water });
  }
}
