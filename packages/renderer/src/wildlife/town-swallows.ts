/**
 * The swallows that sleep in town (SPEC.md §4 "Wildlife"): as the sun goes down they stream in over the
 * roofs from the fields all around, one ribbon of birds after the next, wind into one great swirl above the
 * middle of the town and drop out of it on to the wires, where they sit in long rows, side by side, all
 * facing the same way. Something always scares a few up again until it is dark. Before sunrise all of
 * them leave together. The ribbons and the swirl follow from the shared time alone, so everybody sees
 * the same ones; who is scared up, and when they leave, is the visitor's own.
 */
import { heardIn, loudAt } from '../life/noise';
import { sample } from '../life/random';
import { ramp } from '../life/sky';
import { raisedOf } from '../tilt';
import { between, faded } from '../touch/ink';
import type { LiveTouch } from '../touch/touches';
import { SharedTime } from './fliers';
import { Onlookers } from './onlookers';
import { inside } from './plane';
import {
  hourTurned,
  type LngLat,
  type Swarm,
  type Troop,
  type Wild,
  type WildCue,
  type WildScene,
} from './scene';
import { markOf } from './swallows';
import { metersIn, seatsOn, TOWNS, townsOf, type Seat, type Town } from './towns';

export const TOWN_SWALLOWS = {
  /** From so many m to a character on they are dots, and past the other there is none. */
  dots: 4.4,
  far: 6.5,
  /** They come from the first of these heights of the sun on, all of them, fewer, and none any more. */
  comes: [6, 2, -7, -10],
  /** The first and the last of them sit down. */
  sits: [1, -9],
  /** In the morning they leave between these, a few s after somebody has come to look. */
  leaves: [-3.6, 1],
  waits: 5,
  /** They stay out of the rain, 0-1. */
  rain: 0.4,
  /** A ribbon starts every so many s, from so far off, m, with so many birds that fly so fast, m/s. */
  every: 7,
  from: 900,
  ribbon: [14, 34],
  speed: 12.5,
  /** How far its last one is behind the first, s, and how wide it is, m. */
  long: [1.2, 3],
  wide: 2.6,
  /** How far it winds to either side on its way, m, and how long one of its bends is, m. */
  winds: 24,
  bends: 75,
  /** The swirl: from here to here out from its middle, m, for so many s each. */
  ring: [9, 38],
  stays: [38, 72],
  /** Over how many m they turn from their way into it. */
  turns: 26,
  /** Its middle goes about, m, and it is so much longer than wide. */
  drifts: 18,
  oval: 1.24,
  /** One that comes down takes so long, s. */
  drops: 2.6,
  /** How many of the seats are taken by the end, and how many birds sit in the view at most. */
  full: 0.74,
  most: 260,
  /** A cable's height, m. */
  high: 8,
  /** A seat is so many characters wide at least. */
  apart: 1,
  /** The restless: how often some go up by themselves, s, all within so many m. */
  restless: [7, 17],
  few: 7,
  /** How far a click, and a bang where it is loudest, scares them, m; and none again for so long, s. */
  shies: 13,
  calms: 5,
  bang: 0.25,
  /** How far they fly off then, m, and for how long, s; and how fast the fright runs along, m/s. */
  loops: [9, 21],
  gone: [2.8, 5],
  runs: 34,
  /** For how long those that leave are followed, s, and how fast they draw together on the way, s. */
  off: 34,
  gathers: 9,
  /** How often they are heard, s. */
  chatter: [1.4, 3.4],
  notice: { reach: 60, chance: 0.7 },
  asks: 9,
  gap: 2,
  fastest: 14,
} as const;
/** Glossy blue-black from above: what shows is the sheen of the sky on them, and a warm wing in the west. */
const INK = {
  dusk: 0xdcd6fa,
  glint: 0xffc890,
  night: 0x9ea6dc,
  row: { dusk: 0xd2dcfa, night: 0x97a4de },
} as const;
const TAG = 1213;
const TAU = 2 * Math.PI;
const NOON = 12 * 60;
/** How fast the sun moves at dusk, degrees a second. */
const SINKS = 1 / 240;
const NOTHING: Wild = {};

/** The share of the ribbons that come with the sun so high on its way down, 0-1. */
export const coming = (sunAltitude: number): number => {
  const [first, all, fewer, last] = TOWN_SWALLOWS.comes;
  return ramp(sunAltitude, first, all) * (1 - ramp(sunAltitude, fewer, last));
};
/** The share of those that spend the night there that sit on the wires, 0-1. */
export const seated = (sunAltitude: number, minutes: number): number =>
  minutes >= NOON
    ? ramp(sunAltitude, ...TOWN_SWALLOWS.sits)
    : +(sunAltitude < TOWN_SWALLOWS.leaves[1]);

type Place = { x: number; y: number };
type Ribbon = {
  id: number;
  /** When its first bird sets out, shared s, and where from, radians from the east to the south. */
  at: number;
  way: number;
  birds: number;
  long: number;
  ring: number;
  bend: number;
};
/** Some that are scared up all at once: where, how far round there, and when. */
type Scare = { x: number; y: number; far: number; at: number };

const ribbonOf = (town: Town, id: number): Ribbon => {
  const own = (tag: number) => sample(town.seed ^ id, tag, TAG);
  const { every, ribbon, long, ring } = TOWN_SWALLOWS;
  return {
    id,
    at: (id + 0.8 * own(1)) * every,
    // One comes from another side than the last.
    way: TAU * ((id * 0.381966 + 0.25 * own(2)) % 1),
    birds: Math.round(between(ribbon, own(3) ** 1.3)),
    long: between(long, own(4)),
    ring: between(ring, own(5)),
    bend: TAU * own(6),
  };
};
/** How long a ribbon is on its way to the swirl, s. */
const wayIn = ({ ring }: Pick<Ribbon, 'ring'>) => (TOWN_SWALLOWS.from - ring) / TOWN_SWALLOWS.speed;
/** ln(1 + e^x): 0 far below 0, and x far above it, with a soft bend between. */
const soft = (x: number) => (x > 30 ? x : Math.log(1 + Math.exp(x)));

/** Where one of a ribbon's birds is `t` s after it set out, m east and south of the town's middle. */
function flightOf(town: Town, ribbon: Ribbon, i: number, t: number, time: number, out: Place) {
  const { speed, turns, winds, bends, wide, drifts, oval } = TOWN_SWALLOWS;
  const { id, way, ring, bend } = ribbon;
  const own = (tag: number) => sample((town.seed ^ id) + 977 * i, tag, TAG + 1);
  const side = 2 * own(1) - 1;
  const mine = ring + 4 * side + 2.4 * Math.sin(0.55 * t + TAU * own(2));
  const past = ((t - wayIn(ribbon)) * speed) / turns;
  const left = turns * soft(-past);
  const round = (turns / mine) * soft(past) * (town.seed & 1 ? 1 : -1);
  const far = mine + left;
  // It winds on its way in, and straightens out before the swirl.
  const straight = 1 - Math.exp(-left / 60);
  const aside =
    straight *
    (winds * Math.sin(far / bends + bend) + wide * side * (1.4 + Math.sin(far / 31 + bend)));
  const turn = way + round;
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  let x = far * cos - aside * sin,
    y = far * sin + aside * cos;
  // The swirl is an oval that turns and breathes, and its middle goes about over the roofs.
  const swirls = Math.exp(-left / 90);
  const lies = 0.05 * time;
  const [c, s] = [Math.cos(lies), Math.sin(lies)];
  const longer = 1 + swirls * (oval - 1 + 0.12 * Math.sin(0.31 * time));
  const [u, v] = [(x * c + y * s) * longer, (y * c - x * s) / longer];
  x = u * c - v * s + swirls * drifts * Math.sin(0.071 * time);
  y = u * s + v * c + swirls * drifts * 0.7 * Math.sin(0.103 * time + 1);
  out.x = x;
  out.y = y;
}

export class TownSwallows implements Troop {
  readonly today = true;
  /** What is in the air, for sound. */
  swarms: readonly Swarm[] = [];
  private readonly shared = new SharedTime();
  private clock = -Infinity;
  private minutes: number | undefined;
  private serial = 0;
  /** The seats on the wires round each town, for the fixtures they were found among. */
  private readonly known = new Map<number, readonly Seat[]>();
  private among: WildScene['fixtures'] | undefined;
  private scares: Scare[] = [];
  private poked: LngLat | undefined;
  private calm = -Infinity;
  private restless = -Infinity;
  private heard = -Infinity;
  private asked = -Infinity;
  /** When each town's birds leave this morning. */
  private readonly left = new Map<number, number>();
  /** Where those that come down sit, by ribbon and bird. */
  private readonly goals = new Map<number, Seat>();
  private readonly others = new Onlookers('flocking');

  update(scene: WildScene): Wild {
    const { clock, bounds, wide, sunAltitude, minutes, swallows = 0 } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    const { poked } = this;
    this.poked = undefined;
    if (hourTurned(this.minutes, minutes) || gone < 0 || gone > TOWN_SWALLOWS.gap) this.clear();
    this.minutes = minutes;
    const comes = minutes >= NOON ? coming(sunAltitude) : 0;
    const sits = seated(sunAltitude, minutes);
    if (!scene.quarters || !swallows || wide > TOWN_SWALLOWS.far || !(comes || sits)) {
      this.clear();
      return NOTHING;
    }
    if (!this.shared.tick(scene)) this.goals.clear();
    const touches: LiveTouch[] = [];
    const cues: WildCue[] = [];
    const swarms: Swarm[] = [];
    let flying = false;
    for (const town of townsOf(scene.quarters)) {
      if (!inside(bounds, town.at, TOWN_SWALLOWS.from)) continue;
      const seats = this.seats(scene, town, sits);
      const flight: Mark[] = [];
      if (minutes >= NOON) {
        this.scare(scene, town, seats, poked, cues);
        const before = flight.length;
        this.stream(scene, town, seats, flight);
        const up = flight.length - before;
        if (up > 6) {
          const [x, y] = middleOf(flight);
          const [lng, lat] = placeIn(town, x, y);
          swarms.push({ lng, lat, birds: up, turns: 0.3 });
          this.ask(scene, [lng, lat]);
        }
      } else if (sunAltitude > TOWN_SWALLOWS.leaves[0]) {
        const at = this.left.get(town.seed) ?? clock + TOWN_SWALLOWS.waits;
        this.left.set(town.seed, at);
        if (clock > at + TOWN_SWALLOWS.off) continue;
        if (clock >= at) {
          this.leave(scene, town, seats, clock - at, flight);
          if (gone > 0 && clock - at < gone) this.cue(cues, 'flush', town, middleOf(seats));
          if (flight.length) {
            const [x, y] = middleOf(flight);
            const [lng, lat] = placeIn(town, x, y);
            swarms.push({ lng, lat, birds: flight.length, turns: 0.3 });
            this.ask(scene, [lng, lat]);
          }
        }
      } else this.scare(scene, town, seats, poked, cues);
      const leaves = this.left.get(town.seed) ?? Infinity;
      const row = this.row(scene, town, seats, leaves, flight);
      if (row.length) {
        touches.push(this.touch(town, 0, row));
        if (sunAltitude > -11 && clock >= this.heard) {
          this.heard = clock + between(TOWN_SWALLOWS.chatter, this.dice(1));
          this.cue(cues, 'wires', town, row[Math.floor(this.dice(2) * row.length)]!);
        }
      }
      if (flight.length) {
        flying = true;
        touches.push(this.touch(town, 1, flight));
      }
    }
    this.swarms = swarms;
    const changed = this.others.show(scene);
    if (!touches.length) return changed ? { changed } : NOTHING;
    return {
      ...{ touches, seen: ['swallows'] },
      // Those that sit need no faster frames.
      ...(flying && { fastest: TOWN_SWALLOWS.fastest }),
      ...(cues.length && { cues }),
      ...(changed && { changed }),
    };
  }

  /** The visitor clicked there. */
  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.scares = [];
    this.goals.clear();
    this.left.clear();
    this.swarms = [];
    this.poked = undefined;
    this.calm = this.restless = this.heard = this.asked = -Infinity;
    this.others.clear();
  }

  private dice(tag: number): number {
    return sample(++this.serial, tag, TAG + 2);
  }
  private cue(cues: WildCue[], kind: 'flush' | 'wires', town: Town, at: Place | Range) {
    const [x, y] = 'x' in at ? [at.x, at.y] : at;
    const [lng, lat] = placeIn(town, x, y);
    cues.push({ kind, id: town.seed + 1, lng, lat });
  }
  private ask(scene: WildScene, at: LngLat) {
    if (scene.clock - this.asked < TOWN_SWALLOWS.asks) return;
    this.asked = scene.clock;
    this.others.ask(scene, at, TOWN_SWALLOWS.notice);
  }

  /** The seats that are taken now and show at this zoom, in the view or a little outside it. */
  private seats(scene: WildScene, town: Town, sits: number): Seat[] {
    const { fixtures, bounds, wide, crowd, swallows = 0 } = scene;
    if (!sits) return [];
    if (this.among !== fixtures) this.known.clear();
    this.among = fixtures;
    let all = this.known.get(town.seed);
    if (!all) this.known.set(town.seed, (all = seatsOn(fixtures, town)));
    const [west, north] = metersIn(town, [bounds[0], bounds[3]]);
    const [east, south] = metersIn(town, [bounds[2], bounds[1]]);
    const share = TOWN_SWALLOWS.full * sits * swallows * (0.4 + 0.6 * crowd);
    const every = everyOf(wide);
    const taken: Seat[] = [];
    for (const seat of all) {
      if (seat.rank > share || taken.length === TOWN_SWALLOWS.most) break;
      if (seat.along % every) continue;
      const { x, y } = seat;
      if (x > west - 12 && x < east + 12 && y > north - 12 && y < south + 12) taken.push(seat);
    }
    return taken;
  }

  /** Who is scared up, by the visitor, by a bang, or by nothing at all. */
  private scare(
    { clock, noises, sunAltitude }: WildScene,
    town: Town,
    seats: readonly Seat[],
    poked: LngLat | undefined,
    cues: WildCue[],
  ) {
    const lasts = 2 + TOWN_SWALLOWS.gone[1] + 4;
    this.scares = this.scares.filter(({ at }) => clock < at + lasts);
    if (!seats.length) return;
    if (poked && clock > this.calm) {
      const [x, y] = metersIn(town, poked);
      const far = TOWN_SWALLOWS.shies;
      const near = seats.find((seat) => Math.hypot(seat.x - x, seat.y - y) < far);
      if (near) {
        this.calm = clock + TOWN_SWALLOWS.calms;
        this.scares.push({ x, y, far, at: clock });
        const [lng, lat] = placeIn(town, near.x, near.y);
        cues.push({ kind: 'flush', id: town.seed + 1, lng, lat, asked: true });
      }
    }
    for (const noise of noises ?? []) {
      if (clock <= this.calm) break;
      const [x, y] = metersIn(town, [noise.lng, noise.lat]);
      const near = seats.reduce((a, b) => (gap(a, x, y) < gap(b, x, y) ? a : b));
      const meters = gap(near, x, y);
      if (loudAt(noise, meters) < TOWN_SWALLOWS.bang) continue;
      this.calm = clock + TOWN_SWALLOWS.calms;
      this.scares.push({ x: near.x, y: near.y, far: 60, at: clock + heardIn(noise, meters) });
      this.cue(cues, 'flush', town, near);
    }
    if (clock < this.restless || sunAltitude < -11) return;
    if (this.restless > 0) {
      const { x, y } = seats[Math.floor(this.dice(3) * seats.length)]!;
      this.scares.push({ x, y, far: TOWN_SWALLOWS.few, at: clock });
    }
    this.restless = Math.max(clock, 0.01) + between(TOWN_SWALLOWS.restless, this.dice(4));
  }

  /** The ribbons on their way in, those in the swirl, and those that come down out of it. */
  private stream(scene: WildScene, town: Town, seats: readonly Seat[], out: Mark[]) {
    const { sunAltitude, bounds, rain, crowd, swallows = 0 } = scene;
    const { every, from, speed, stays, drops, ring } = TOWN_SWALLOWS;
    if (rain > TOWN_SWALLOWS.rain) return;
    const time = this.shared.now;
    const last = Math.floor(time / every);
    const lasts = from / speed + stays[1] + drops + 6;
    const [at, then] = [
      { x: 0, y: 0 },
      { x: 0, y: 0 },
    ];
    const near = inside(bounds, town.at, ring[1] * 1.4 + TOWN_SWALLOWS.drifts + 40);
    for (let id = last; id > last - Math.ceil(lasts / every) - 1; id--) {
      // As many came as the sun had them come then.
      const ago = time - id * every;
      if (sample(town.seed, id, TAG + 3) >= coming(sunAltitude + ago * SINKS) * swallows) continue;
      const ribbon = ribbonOf(town, id);
      const t = time - ribbon.at;
      if (t < 0) continue;
      const arrives = wayIn(ribbon);
      // Most of them are still on their way over other parts of the city.
      if (t > arrives + ribbon.long ? !near : !this.passes(bounds, town, ribbon, t, time, at))
        continue;
      for (let i = 0; i < ribbon.birds * crowd; i++) {
        const own = (tag: number) => sample(id * 64 + i, tag, TAG + 4);
        const mine = t - ribbon.long * ((i + own(1)) / ribbon.birds);
        if (mine < 0) continue;
        const down = mine - arrives - between(stays, own(2));
        const key = 64 * (id % 1e6) + i + 1e8 * (town.seed % 1e4);
        if (down > drops) {
          this.goals.delete(key);
          continue;
        }
        flightOf(town, ribbon, i, mine, time, at);
        flightOf(town, ribbon, i, mine + 0.1, time + 0.1, then);
        let [east, south] = [(then.x - at.x) * 10, (then.y - at.y) * 10];
        let low = 0;
        if (down > 0) {
          low = down / drops;
          let goal = this.goals.get(key);
          if (!goal && seats.length)
            this.goals.set(key, (goal = seats[Math.floor(own(3) * seats.length)]!));
          if (goal) {
            // It leaves the ring in a curve, and is slow by the time it sits down.
            const on = low * low * (3 - 2 * low);
            const [dx, dy] = [goal.x - at.x, goal.y - at.y];
            at.x += dx * on;
            at.y += dy * on;
            const pace = (6 * low * (1 - low)) / drops;
            [east, south] = [east * (1 - on) + dx * pace, south * (1 - on) + dy * pace];
          }
        }
        const banks = Math.sin(1.9 * mine + 9 * own(4) + (at.x + at.y) / 14) > 0.62;
        out.push({ x: at.x, y: at.y, ...inkOf(east, south, sunAltitude, low, banks), seed: key });
      }
    }
  }

  /** Whether a ribbon that is still on its way is in the view, or almost. */
  private passes(
    bounds: WildScene['bounds'],
    town: Town,
    ribbon: Ribbon,
    t: number,
    time: number,
    at: Place,
  ): boolean {
    flightOf(town, ribbon, 0, t, time, at);
    return inside(bounds, placeIn(town, at.x, at.y), 60);
  }

  /** All of them go up at once and make off over the roofs in one long stream, `t` s after the first did. */
  private leave(scene: WildScene, town: Town, seats: readonly Seat[], t: number, out: Mark[]) {
    const { speed, gathers, runs } = TOWN_SWALLOWS;
    const way = TAU * sample(town.seed, 0, TAG + 5);
    const [bx, by] = [Math.cos(way), Math.sin(way)];
    const count = seats.length || (scene.fixtures.length ? 0 : 150 * scene.crowd);
    for (let i = 0; i < count; i++) {
      const own = (tag: number) => sample(i, tag, TAG + 6);
      const seat = seats[i] ?? {
        ...{ x: 150 * (own(1) + own(2) - 1), y: 150 * (own(3) + own(4) - 1) },
        ...{ east: Math.cos(TAU * own(5)), south: Math.sin(TAU * own(5)), seed: i },
      };
      const mine = t - 0.9 * sample(seat.seed, 1, TAG) - Math.min(2.5, Math.hypot(seat.x, seat.y) / runs / 4); // prettier-ignore
      if (mine < 0) continue;
      const placeAt = (at: number): Range => {
        const first = 11 * (1 - Math.exp(-at / 1.1));
        const on = speed * (at - 2 * (1 - Math.exp(-at / 2)));
        const draws = -0.6 * (seat.y * bx - seat.x * by) * (1 - Math.exp(-at / gathers));
        const sways = Math.min(1, at / 4) * 7 * Math.sin(on / 34 + sample(seat.seed, 2, TAG));
        const aside = draws + sways;
        return [
          seat.x + seat.east * first + bx * on - by * aside,
          seat.y + seat.south * first + by * on + bx * aside,
        ];
      };
      const [x, y] = placeAt(mine),
        [toX, toY] = placeAt(mine + 0.1);
      const banks = mine < 1.2 && (i & 1) > 0;
      const looks = inkOf((toX - x) * 10, (toY - y) * 10, scene.sunAltitude, 0, banks);
      out.push({ x, y, ...looks, seed: seat.seed });
    }
  }

  /** Those that sit; whoever is scared up just now goes to `flight`. */
  private row(
    { clock, sunAltitude, wide }: WildScene,
    town: Town,
    seats: readonly Seat[],
    leaves: number,
    flight: Mark[],
  ): Mark[] {
    if (clock >= leaves) return [];
    const row: Mark[] = [];
    const inks = INK.row;
    const ink = sunAltitude > -5 ? inks.dusk : inks.night;
    // The sooner they leave the less they sit still.
    const wakes = leaves < Infinity ? 0.5 : sunAltitude > -11 ? 0.16 : 0.03;
    for (const seat of seats) {
      const { x, y, east, south, seed } = seat;
      let up = false;
      for (const scare of this.scares) {
        const far = gap(seat, scare.x, scare.y);
        if (far > scare.far * (0.55 + 0.6 * sample(seed, scare.at * 10, TAG))) continue;
        const own = (tag: number) => sample(seed ^ Math.round(scare.at * 10), tag, TAG + 7);
        const t = clock - scare.at - far / TOWN_SWALLOWS.runs - 0.25 * own(1);
        const lasts = between(TOWN_SWALLOWS.gone, own(2));
        if (t < 0 || t > lasts) continue;
        up = true;
        const size = between(TOWN_SWALLOWS.loops, own(3));
        const side = own(4) < 0.5 ? -0.5 : 0.5;
        const placeAt = (at: number): Range => {
          const turn = TAU * (1 - (1 - Math.min(1, at / lasts)) ** 1.3);
          const [out, round] = [size * Math.sin(turn), size * side * (1 - Math.cos(turn))];
          return [x + east * out - south * round, y + south * out + east * round];
        };
        const [px, py] = placeAt(t),
          [toX, toY] = placeAt(t + 0.08);
        const looks = inkOf((toX - px) / 0.08, (toY - py) / 0.08, sunAltitude, 0, Math.sin(9 * t + seed) > 0.5); // prettier-ignore
        flight.push({ x: px, y: py, ...looks, seed });
        break;
      }
      if (up) continue;
      // Now and then one looks round, or shuffles a little.
      const own = sample(seed, 5, TAG);
      const beat = Math.floor(clock / (1.2 + 2.4 * own) + 7 * own);
      const looks = sample(seed, beat, TAG + 8) < wakes;
      const glyph = wide > TOWN_SWALLOWS.dots ? '.' : looks ? "'" : markOf(east, -south, false);
      row.push({ x, y, glyph, color: faded(ink, looks || own < 0.25 ? 1 : 0), seed });
    }
    return row;
  }

  private touch(town: Town, layer: 0 | 1, marks: readonly Mark[]): LiveTouch {
    return {
      ...{ id: 4e8 + 2 * town.seed + layer, at: town.at, seconds: Infinity, age: 0 },
      ...(layer ? { layer: 'over', glides: 'apart' } : { layer: 'flood' }),
      high: raisedOf(TOWN_SWALLOWS.high),
      draw: (pen) => {
        const dots = pen.wide > TOWN_SWALLOWS.dots;
        for (const { x, y, glyph, color, seed } of marks)
          pen.mark(dots ? (seed % 7 ? '.' : ':') : glyph, x / pen.wide, y / pen.tall, color, true);
      },
    };
  }
}

type Range = readonly [number, number];
type Mark = { x: number; y: number; glyph: string; color: number; seed: number };
const gap = (a: Place, x: number, y: number) => Math.sqrt((a.x - x) ** 2 + (a.y - y) ** 2);
const placeIn = ({ at, east, south }: Town, x: number, y: number): LngLat => [
  at[0] + x * east,
  at[1] + y * south,
];
const middleOf = (places: readonly Place[]): Range => {
  let [x, y] = [0, 0];
  for (const place of places) [x, y] = [x + place.x, y + place.y];
  const count = Math.max(1, places.length);
  return [x / count, y / count];
};
/** Every how many seats one is shown, so that each has room for its character. */
const everyOf = (wide: number) => {
  let every = 1;
  while (every * TOWNS.seat < TOWN_SWALLOWS.apart * wide) every *= 2;
  return every;
};
/** How one in the air is drawn: `low` 0-1 as it comes down to its wire. */
function inkOf(east: number, south: number, sun: number, low: number, banks: boolean) {
  const glints = sun > -4 && banks && Math.abs(south) > Math.abs(east);
  const color = glints ? INK.glint : sun > -5 ? INK.dusk : INK.night;
  const glyph = low > 0.85 ? "'" : markOf(east, -south, banks);
  return { glyph, color: low > 0.6 ? faded(color, 1) : color };
}
