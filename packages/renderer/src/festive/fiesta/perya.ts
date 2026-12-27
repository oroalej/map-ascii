/**
 * A season's carnival (perya) as one looks down on it: its rides (rides.ts), the booths with their
 * striped roofs, the lamps strung round it and across, and everybody who strolls and waits there.
 * The rides are the seasonal layer's records, and whatever more of them the pack names.
 */
import type { SeasonalCarnivalRecord } from '@atlas/shared';
import { sample } from '../../life/exhaust';
import { ease, mix, On, type Ink, type Stage } from '../../scenes/stage';
import type { FestiveBubble } from '../bubbles';
import { Halts, shed, sheet, TARPS, yields } from '../shelter';
import type { FestiveClick, FestiveFrame, FestiveSound, LngLat } from '../types';
import { openAt } from '../open';
import type { WeatherSeen } from '../weather';
import { isGone, person } from '../../scenes/people';
import { balloon, crowd, seller, sugar, type Line } from './crowd';
import { gateOf, ground, lamps } from './lamps';
import { isOn, lanesOf, lineAt, placeOf, ROUND, type Lanes, type Stand } from './lanes';
import { fill, outOf, placed, put, type Place } from './place';
import {
  bumpers,
  carousel,
  coaster,
  octopus,
  RIDES,
  ship,
  swings,
  wheel,
  type Going,
} from './rides';
import { Rushes } from './rush';
import { STAYS } from './says';

const DRAWS = {
  carousel,
  'ferris-wheel': wheel,
  'bumper-cars': bumpers,
  swings,
  octopus,
  ship,
  coaster,
} as const;
const isRide = (style: string): style is keyof typeof DRAWS => style in DRAWS;
/** What each lights up. */
const FESTOONS: readonly Ink[] = [RIDES.red, RIDES.gold, RIDES.teal, RIDES.pink];
const AWNINGS: readonly Ink[] = [RIDES.red, RIDES.blue, RIDES.pink, RIDES.green, RIDES.teal];

/** How many ways lead through it, and how many wait for a ride, stand at a booth, or buy a ticket. */
const WAYS = 10,
  WAIT = 6,
  BUY = 3,
  TICKETS = 9;
/** How long a prize's balloons are up, s, and how many there are. */
const FLIES = 9,
  PRIZE = 18;
/** How often a ride squeals, and with it somebody says so; and how often a booth rings, s. */
const SQUEALS = 7.3,
  RINGS = 3.1;
/** How many rides stand still for want of riders when it rains; in a storm all of them do. */
const IDLE = 0.4;
/** How far a ride has come to a stop, 0-1: it runs down, and starts up slowly. */
const stopOf = ({ seed }: Stand, { cover, gale }: FestiveFrame['weather']) =>
  Math.max(ease(0.05, 0.6, gale), yields(seed, 181, IDLE) ? ease(0.4, 1, cover) : 0);
/** Its rides start and stop over so many minutes, and people come and go over so many. */
const STARTS = 3,
  COME = 40;
/** Whether somebody has put out its lamps, or its canvas over it, by now. */
const isShut = ({ seed }: Stand, tag: number, gale: number) =>
  gale > 0.35 + 0.5 * sample(seed, tag, 41);
/** In a storm most booths are shut, and people stand under the roofs of the others. */
const SHUT = 0.45;
/** How a ride that stands still rocks for a click, in its own seconds, and for how long, s. */
const ROCKS = 5;
const rocking = (age: number) =>
  age < ROCKS ? 0.4 * Math.sin(age * 4.2) * (1 - age / ROCKS) ** 1.5 : 0;
/** Now from one of them, now from another. */
const inTurn = (from: readonly Stand[], id: number) => from[(id * 5) % (from.length || 1)];
const goes = (rides: readonly Stand[], { weather }: FestiveFrame) =>
  rides.filter((ride) => ride.style !== 'carousel' && stopOf(ride, weather) < 0.5);
/** From how many umbrellas on the legend names them. */
const SEVERAL = 4;
const angleOf = ({ cos, sin }: Place) => Math.atan2(sin, cos);
type Carnival = {
  /** What the pack calls it. */
  key: string;
  lot?: Stand | undefined;
  rides: Stand[];
  booths: Stand[];
  lanes?: Lanes | undefined;
  lines: Line[];
};

const standOf = (r: {
  id: string;
  style: string;
  at: LngLat;
  size_m: readonly [number, number];
  angle_deg: number;
  seed?: number;
}): Stand => ({
  ...{ key: r.id, style: r.style, at: r.at, half: [r.size_m[0] / 2, r.size_m[1] / 2] },
  ...{ angle: r.angle_deg, seed: (r.seed ?? r.id.length * 7) & 1023 },
});

export class Perya {
  private readonly rushes = new Rushes();
  private readonly halts = new Halts();
  /** When a ride or a booth that is shut was clicked. */
  private readonly rocks = new Map<string, number>();
  /** What is up against the rain, as last drawn. */
  private dry: readonly WeatherSeen[] = [];
  private prizes: { at: LngLat; from: number; own: number }[] = [];
  private own = 0;
  private tapped:
    { of: 'ride' | 'booth' | 'ride-rocks' | 'canvas'; stand: Stand; from: number } | undefined;
  private fixtures: unknown;
  private season: unknown;
  private all: Carnival[] = [];
  private readonly laid = new Map<string, Carnival>();

  /** The carnivals there are in the tiles; what stands in one is worked out once. */
  of({ fixtures, season }: FestiveFrame): readonly Carnival[] {
    if (fixtures === this.fixtures && season === this.season) return this.all;
    this.fixtures = fixtures;
    this.season = season;
    const records = new Map<string, SeasonalCarnivalRecord[]>();
    for (const fixture of fixtures)
      if (fixture.kind === 'season-installation' && fixture.record.kind === 'carnival') {
        const { installation } = fixture.record;
        const list = records.get(installation);
        if (list) list.push(fixture.record);
        else records.set(installation, [fixture.record]);
      }
    this.all = [...records].map(([installation, parts]) => {
      const more = season?.installations?.find((i) => i.id === installation)?.rides ?? [];
      const key = [installation, ...parts.map(({ id }) => id), more.length].join();
      let carnival = this.laid.get(key);
      if (!carnival) this.laid.set(key, (carnival = lay(installation, [...parts, ...more])));
      return carnival;
    });
    return this.all;
  }

  draw(stage: Stage, frame: FestiveFrame) {
    const { time, weather, dark } = frame;
    const { cover, gale } = weather;
    this.dry = [];
    for (const carnival of this.of(frame)) {
      const { lot, rides, booths } = carnival;
      const middle = lot ?? rides[0] ?? booths[0]!;
      const [x, y] = stage.spot([...middle.at]);
      if (!stage.sees(x, y, Math.hypot(...middle.half) + 30)) continue;
      const out = frame.night > 0.3 && dark(middle.at);
      const night = out ? 0 : frame.night;
      const open = openAt(frame.season, carnival.key, frame.minutes, STARTS);
      if (cover > 0.4 && stage.sees(x, y, Math.max(...middle.half))) this.dry = ['tents'];
      if (lot) {
        ground(stage, lot, night, weather.wet, time);
        lamps(stage, lot, frame, out);
      }
      for (const booth of booths) this.booth(stage, booth, frame, night);
      // The wheel's shadow lies under the others.
      for (const ride of [...rides].sort(
        (a, b) => Number(b.style === 'ferris-wheel') - Number(a.style === 'ferris-wheel'),
      )) {
        // prettier-ignore
        const going: Going = {
          time:
            this.halts.time(ride.key, time, open * (1 - stopOf(ride, weather))) +
            this.rushes.ahead(ride.key, time) +
            ride.seed * 0.37 +
            rocking(time - (this.rocks.get(ride.key) ?? -Infinity)),
          rush: this.rushes.how(ride.key, time),
          // Its lamps are out in a storm.
          night: isShut(ride, 182, gale) ? 0 : night,
          empty: !open,
        };
        const place = placed(stage, ride.at, ride.angle);
        if (!stage.sees(place.x, place.y, 2.5 * Math.max(...ride.half))) continue;
        if (isRide(ride.style)) DRAWS[ride.style](stage, place, ride.half, going, ride.seed);
        if (isShut(ride, 183, gale)) this.shroud(stage, ride, place, frame);
        this.sparks(stage, ride, frame);
      }
      this.people(stage, carnival, frame);
      this.balloons(stage, frame);
    }
  }

  /** What is tied over a ride: over its machine, or over all of its cars. */
  private shroud(
    stage: Stage,
    { key, half, seed, style }: Stand,
    place: Place,
    frame: FestiveFrame,
  ) {
    const [wide, tall] = half;
    const covers: Readonly<Record<string, readonly [number, number]>> = {
      'bumper-cars': [wide * 0.72, tall * 0.6],
      ship: [wide * 0.62, Math.max(tall * 0.8, 1.4 * stage.tall)],
      carousel: [wide * 0.66, wide * 0.5],
      swings: [wide * 0.42, wide * 0.36],
      octopus: [wide * 0.36, wide * 0.3],
    };
    const size = covers[style];
    if (!size) return;
    sheet(stage, place, size, seed, frame, { ink: TARPS[seed % 3]! });
    shed(stage, place, size, frame.time - (this.rocks.get(key) ?? -Infinity), frame.wind.dir);
  }

  private people(stage: Stage, { key, lanes, lines }: Carnival, frame: FestiveFrame) {
    const open = openAt(frame.season, key, frame.minutes, COME);
    if (!lanes || !open) return;
    const { cover, gale } = frame.weather;
    const umbrellas = crowd(stage, lanes, lines, open, frame, (of) =>
      this.rushes.how(of.key, frame.time),
    );
    if (umbrellas > SEVERAL) this.dry = [...this.dry, 'umbrellas'];
    // Whoever sells balloons carries all of them, and somebody else spins sugar.
    const [first, second] = [lanes.loops[0]?.[1], lanes.loops[3]?.[2]];
    if (first && cover < 0.3) seller(stage, first, key.length, frame.time);
    if (!second) return;
    if (gale < 0.5) sugar(stage, second, frame.time);
    // Sugar melts.
    if (cover > 0.3) sheet(stage, placed(stage, second), [1.9, 1.5], 1, frame, { ink: TARPS[1]! });
  }

  private booth(stage: Stage, stand: Stand, frame: FestiveFrame, lamplit: number) {
    const { at, half, angle, seed, key, style } = stand;
    const { time, wind, weather } = frame;
    const { cover, gale } = weather;
    const shut = yields(seed, 184, SHUT) && isShut(stand, 185, gale);
    const night = shut ? 0 : lamplit;
    const place = placed(stage, at, angle);
    if (!stage.sees(place.x, place.y, 9)) return;
    const ink = AWNINGS[seed % AWNINGS.length]!;
    const on = night > 0.3 ? On.lit : 0;
    const rush = this.rushes.how(key, time);
    if (night > 0.05) stage.glow(place.x, place.y, 8, 0xffc070, night * (0.4 + 0.3 * rush), 2.4);
    const age = time - (this.rocks.get(key) ?? -Infinity);
    if (style === 'tickets') {
      tickets(stage, place, half, night);
      return shed(stage, place, half, age, wind.dir);
    }
    if (shut) {
      sheet(stage, place, half, seed, frame);
      return shed(stage, place, half, age, wind.dir);
    }
    if (cover > 0.3) {
      // A sheet tied out before the counter, for those who stand there.
      const [u, v] = [0, half[1] + 1.1];
      const [x, y] = outOf(place, u, v);
      const before = { ...place, x, y };
      if (gale > 0.3 && !isGone(stage))
        for (let i = 0; i < 4; i++)
          person(stage, i % 3 ? 'villager' : 'child', seed * 4 + i, ...outOf(before, (i - 1.5) * 1.5, 1.9), angleOf(place) - Math.PI / 2, { bare: true, stands: stage.beat(0.4, i) & 3 }); // prettier-ignore
      sheet(stage, before, [half[0] + 0.6, 1.3], seed, frame, { lamp: 0xffc070 });
      shed(stage, before, [half[0] + 0.6, 1.3], age, wind.dir);
    }
    fill(stage, place, half, (u, v) => {
      if (half[1] - v < stage.tall * 0.8 && stage.wide < 2) {
        // The lamps over its counter.
        const bulb = Math.floor((u + half[0]) / Math.max(0.9, stage.wide)) + Math.floor(time * 3);
        return [bulb & 1 ? '*' : 'v', bulb & 1 ? mix(RIDES.gold, 0xffffff, 0.3) : ink, on];
      }
      const stripe = Math.floor((u + half[0]) / Math.max(1.3, stage.wide));
      return stripe & 1 ? ['#', ink, on] : [':', RIDES.cream, on];
    });
  }

  /** What bursts from a ride's rim as it leaps ahead. */
  private sparks(stage: Stage, ride: Stand, { time }: FestiveFrame) {
    const age = this.rushes.since(ride.key, time);
    if (age > 1.8) return;
    const place = placed(stage, ride.at, ride.angle);
    const [wide, tall] = ride.half;
    const round = ROUND.has(ride.style);
    for (let ring = 0; ring < 3; ring++) {
      const share = (age - ring * 0.3) / 1.1;
      if (share <= 0 || share >= 1) continue;
      const out = 1 + share * 7;
      const count = 26;
      for (let i = 0; i < count; i++) {
        const a = ((i + (ring & 1) / 2) / count) * 2 * Math.PI;
        const [u, v] = [Math.cos(a) * (wide + out), Math.sin(a) * ((round ? wide : tall) + out)];
        const ink = FESTOONS[(i + ring) % FESTOONS.length]!;
        put(stage, place, u, v, [share < 0.6 ? '*' : "'", mix(0xffffff, ink, share), On.lit]);
      }
    }
    stage.glow(place.x, place.y, Math.max(wide, tall) + 10, 0xffe0a0, 0.6 * (1 - age / 1.8));
  }

  /** The prizes that were won: they go up, and away with the wind. */
  private balloons(stage: Stage, { time, wind }: FestiveFrame) {
    this.prizes = this.prizes.filter(({ from }) => time - from < FLIES);
    stage.aloft = true;
    for (const { at, from, own } of this.prizes) {
      const age = time - from;
      const [x, y] = stage.spot([...at]);
      if (age < 1) stage.glow(x, y, 9, 0xffe0a0, 0.8 * (1 - age));
      for (let i = 0; i < PRIZE; i++) {
        const n = own * 32 + i;
        const up = age - 0.05 * i;
        if (up < 0 || up > FLIES * (0.55 + 0.4 * stage.dice(n, 81))) continue;
        const a = stage.dice(n, 82) * 2 * Math.PI;
        const out = 0.8 + 3.2 * stage.dice(n, 83) * Math.sqrt(up) + 0.4 * Math.sin(up * 2 + i);
        const blown = (0.5 + wind.strength) * 0.25 * up * up;
        balloon(stage, x + Math.cos(a) * out + wind.dir[0] * blown, y + Math.sin(a) * out + wind.dir[1] * blown, n, time, up); // prettier-ignore
      }
    }
    stage.aloft = false;
  }

  tap(
    { at, agent, crowd }: FestiveClick,
    frame: FestiveFrame,
  ): 'ride' | 'booth' | 'ride-rocks' | 'canvas' | undefined {
    if (agent || crowd) return undefined;
    const { time, weather } = frame;
    for (const { rides, booths } of this.of(frame)) {
      const ride = rides.find((stand) => isOn(stand, at, 0.6));
      const booth = ride ? undefined : booths.find((stand) => isOn(stand, at, 0.6));
      const hit = ride ?? booth;
      if (!hit) continue;
      // What stands still only rocks, with nobody in it; and what is under canvas sheds its water.
      if (ride ? stopOf(ride, weather) > 0.5 : weather.gale > 0.5) {
        this.rocks.set(hit.key, time);
        const of = ride ? 'ride-rocks' : 'canvas';
        this.tapped = { of, stand: hit, from: time };
        return of;
      }
      this.rushes.start(hit.key, time);
      this.tapped = { of: ride ? 'ride' : 'booth', stand: hit, from: time };
      if (ride) return 'ride';
      this.prizes.push({ at: hit.at, from: time, own: ++this.own });
      if (this.prizes.length > 8) this.prizes.shift();
      return 'booth';
    }
    return undefined;
  }

  sounds(frame: FestiveFrame): FestiveSound[] {
    const { time, weather } = frame;
    const { cover, gale } = weather;
    return this.of(frame).flatMap(({ key, rides, booths, lot }) => {
      const out: FestiveSound[] = [];
      if (!openAt(frame.season, key, frame.minutes)) return out;
      const middle = lot ?? rides[0];
      const level = (1 - 0.5 * cover) * (1 - 0.85 * gale);
      if (middle) out.push({ of: 'perya', lng: middle.at[0], lat: middle.at[1], level });
      if (gale > 0.5) return out;
      const turns = (of: 'squeal' | 'ding', from: readonly Stand[], every: number) => {
        const id = Math.floor(time / every);
        const stand = inTurn(from, id);
        if (stand) out.push({ of, id, age: time - id * every, lng: stand.at[0], lat: stand.at[1], level }); // prettier-ignore
      };
      turns('squeal', goes(rides, frame), SQUEALS);
      turns('ding', booths, RINGS);
      return out;
    });
  }

  /** Whoever rides, wins or waits; and now and then by itself, where a ride squeals just then. */
  bubbles(frame: FestiveFrame): FestiveBubble[] {
    const { time } = frame;
    return this.of(frame).flatMap(({ key, rides, lines, lanes }): FestiveBubble[] => {
      const open = openAt(frame.season, key, frame.minutes) > 0;
      const { of, stand, from } = this.tapped ?? {};
      const line = lines.find((waits) => waits.of === stand);
      if (stand && time - from! < STAYS && (of === 'ride-rocks' || of === 'canvas')) {
        const [id, at] = [`${key}/${from}`, stand.at];
        const storm = frame.weather.gale > 0.5;
        return [of === 'canvas' || Math.floor(from!) & 1 ? { id, at, mood: storm ? 'windy' : 'rained' } : { id, at, topic: storm ? 'gale' : 'rain', turn: Math.floor(from!) >> 1 }]; // prettier-ignore
      }
      if (stand && line && time - from! < STAYS) {
        const [id, at] = [`${key}/${from}`, stand.at];
        const waits = { id: `${id}/waits`, at: line.at.at(-1) ?? at, mood: 'happy' } as const;
        if (!open) return [{ id, at, mood: 'happy' }];
        return of === 'booth'
          ? [{ id, at, mood: 'gift' }, waits]
          : [{ id, at, topic: 'carnival', turn: Math.floor(from!) }, waits];
      }
      const turn = Math.floor(time / SQUEALS);
      if (!open || time - turn * SQUEALS > STAYS) return [];
      // Whoever is still there in a storm waits under a roof.
      if (frame.weather.gale > 0.5) return turn % 3 || !lines.length ? [] : [{ id: `${key}/${turn}`, at: (lines.at(-1)!.at[0] ?? lines.at(-1)!.of.at), topic: 'gale', turn, own: true }]; // prettier-ignore
      const ride = inTurn(goes(rides, frame), turn);
      const id = `${key}/${turn}`;
      // Who sells balloons, and sugar.
      const sold =
        frame.weather.cover < 0.3 && lanes?.loops[turn % 8 < 4 ? 0 : 3]?.[turn % 8 < 4 ? 1 : 2];
      if (turn % 4 === 3 && sold) return [{ id, at: sold, mood: turn % 8 < 4 ? 'balloon' : 'yummy', own: true }]; // prettier-ignore
      if (!ride) return [];
      if (turn % 4 === 1)
        return [{ id, at: ride.at, mood: turn % 8 < 4 ? 'scared' : 'dizzy', own: true }];
      return [{ id, at: ride.at, topic: 'carnival', turn: turn >> 1, own: true }];
    });
  }

  seen = () => this.dry;
  clear() {
    this.rushes.clear();
    this.halts.clear();
    this.rocks.clear();
    this.dry = [];
    this.prizes = [];
    this.tapped = undefined;
  }
}

/** Where tickets are sold: a small hut with a pointed roof and a lamp on top. */
function tickets(stage: Stage, place: Place, half: readonly [number, number], night: number) {
  const on = night > 0.3 ? On.lit : 0;
  fill(stage, place, half, (u, v) => {
    const [across, down] = [Math.abs(u), Math.abs(v)];
    if (Math.max(across, down) < stage.wide * 0.55) return ['@', 0xffffff, on];
    return across > down ? ['#', RIDES.gold, on] : ['=', RIDES.red, on];
  });
  stage.mark(place.x, place.y, '@', 0xffffff, on);
}

function lay(key: string, parts: readonly Parameters<typeof standOf>[0][]): Carnival {
  const stands = parts.map(standOf);
  const lot = stands.find(({ style }) => style === 'midway');
  const rides = stands.filter(({ style }) => isRide(style));
  const booths = stands.filter(({ style }) => style === 'booth');
  if (!lot) return { key, rides, booths, lines: [] };
  const [gate, edge] = gateOf(lot);
  // Beside the way in, as close to the gate as there is room for it.
  const near = Array.from({ length: 180 }, (_, i) => {
    const [aside, up] = [((i % 12) - 5.5) * 2, 4 + Math.floor(i / 12) * 2];
    return { at: placeOf(lot, [gate + aside, edge - up]), far: Math.hypot(aside, up) };
  }).sort((a, b) => a.far - b.far);
  const free = near.find(({ at }) => isOn(lot, at, -3) && ![...rides, ...booths].some((stand) => isOn(stand, at, 3.2))); // prettier-ignore
  const box: Stand = {
    ...{ key: `${key}/tickets`, style: 'tickets', at: (free ?? near[0]!).at },
    ...{ half: [1.7, 1.7], angle: lot.angle, seed: 1 },
  };
  if (free) booths.push(box);
  // Nobody stands in what the wheel lays on the ground beside it.
  const shades = rides
    .filter(({ style }) => style === 'ferris-wheel')
    .map((ride): Stand => {
      const [wide, long] = ride.half;
      return { ...ride, style: 'shade', at: placeOf(ride, [wide + long * 0.6, 0]), half: [long * 0.6, long] }; // prettier-ignore
    });
  const lanes = lanesOf(lot, [...rides, ...booths, ...shades], WAYS);
  const lines = [...rides, ...booths].map((of): Line => {
    const buys = of.style === 'booth';
    const { out, at } = lineAt(of, lanes, buys ? BUY : of === box ? TICKETS : WAIT);
    const angle = Math.atan2(out[1], out[0]) + Math.PI - (of.angle * Math.PI) / 180;
    if (!buys) return { of, at, angle };
    // At a counter they stand beside each other.
    const far = (Math.abs(out[0]) > Math.abs(out[1]) ? of.half[0] : of.half[1]) + 1.2;
    const beside = at.map((_, k) => placeOf(of, [out[0] * far - out[1] * (k - 1) * 1.6, out[1] * far + out[0] * (k - 1) * 1.6])); // prettier-ignore
    return { of, at: beside, angle };
  });
  return { key, lot, rides, booths, lanes, lines };
}
