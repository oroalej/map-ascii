/**
 * Small fires of rice straw, whose smoke goes with the wind (SPEC.md §4 "Rice plots"): on some
 * harvested farms a heap or two smolders on the stubble, and a farmer looks after it, always with the
 * wind in their back.
 *
 * Where the heaps lie and what the farmer is about go by the farm's seed and the shared clock. The
 * smoke is kept from frame to frame, as each puff goes where the air has taken it so far; whoever
 * comes by finds a plume that has been there for a while.
 */
import { turnFrom } from '../../math';
import type { LngLat } from '../../wildlife/scene';
import type { LiveTouch } from '../../touch/touches';
import { drawSeedOf, sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import { Paint } from '../../life/vehicles';
import type { WindNow } from '../../life/wind';
import { between } from '../../touch/ink';
import { coverOf, Look, type Farm } from '../farms';
import { coals, embers, heap as straw, pokes, stick } from '../figures/fires';
import { crossed, uncrossed, type Spot } from '../land';
import { onTrip } from '../commute';
import {
  Cast,
  farmsWith,
  HAIL,
  hailReach,
  type Crew,
  type FieldScene,
  type Harvest,
} from '../scene';
import { columnsOf } from './columns';
import { blend, drawSparks, send, smoke, SMOKE, SPARKS, viewed, type Burst, type Fume } from './smoke'; // prettier-ignore

const HEAPS = {
  /** How many of the farms that burn show at once. */
  farms: 3,
  /** The share of them with a second heap, and how much that smokes next to the first. */
  pairs: 0.5,
  second: 0.6,
  /** Where in its plot one lies, or the first and the second of two, as shares of its sides. */
  alone: [0.35, 0.65],
  pair: [
    [0.18, 0.32],
    [0.68, 0.82],
  ],
  across: [0.32, 0.68],
  /** Up to how much ground a character covers, m, there is anything to see of them. */
  far: 5,
  /** So far out of the view, m, they are left out. */
  outside: 3,
} as const;
/**
 * Fire: from how hard a rain, 0-1, it dies, how soon it does and how soon it is burning again, s;
 * how soon it goes out by itself in the evening; and below what heat, 0-1, there is no glow.
 */
const FIRE = { rain: 0.3, dies: 7, dry: 0.12, lights: 70, evening: 40, glows: 0.06 } as const;
/** Embers from cold to hottest, and how often one of them changes, 1/s. */
const EMBERS = { colors: [0x4a2a24, 0xa82a10, 0xff5a14, 0xffa62e], rate: 4 } as const;
/** Straw, ash, and the straw that is just turning into it. */
const STRAW = [0xdcbd72, 0x67605e, 0x9a5a34] as const;

/** A frame is taken in steps of so many s, and never more than so many s of it. */
const FRAME = { step: 0.1, most: 1 } as const;

/**
 * The farmer: a round of `turn` s is at one heap, and starts with a poke at it from one side until
 * `first` and from the other until `second`, and then a rest. They stand so many degrees off the
 * way the wind comes from, and so far from the middle, m: to poke, to rest, and further off when
 * there is hardly a wind to take the smoke away.
 */
export const TENDS = {
  turn: 54,
  first: 15,
  second: 29,
  sides: [20, 55],
  round: [50, 95],
  rests: 25,
  pokes: 2,
  stands: 3.1,
  /** So far they stay from the other heap when they pass it, m. */
  clear: 1.6,
  calm: 1.4,
  /**
   * A heap and whoever stands by it take more room the more ground a character covers: they are
   * drawn so many characters from its middle at least, but no more than so many m further off, which
   * is over so many m from it.
   */
  room: 6.6,
  aside: 1.8,
  near: [4.5, 9],
  /** How far the wind may turn, degrees, before they move after it. */
  leeway: 26,
  /** m/s, on their way and backing off; how fast they turn, rad/s; and how far a step takes them, m. */
  walks: 1.05,
  backs: 0.75,
  turns: 5,
  stride: 0.38,
  /** A poke or a pause, s: so many pokes, in and out, of a round of so many. */
  beat: 0.6,
  pattern: [6, 10],
  /** How often one of them stirs up sparks. */
  sparks: 0.5,
  /** How long they keep away once the visitor has stirred the fire, s. */
  wary: 7,
} as const;
/** Shirts, faded by the sun. */
export const SHIRTS = [Paint.blue, Paint.white, Paint.maroon, Paint.teal, Paint.cream] as const;

const LABELS = {
  burns: 'Burning rice straw (simulated)',
  cold: 'Heap of rice straw (simulated)',
  farmer: 'Farmer tending a straw fire (simulated)',
} as const;

/** Meters east and south of the sky's anchor (land.ts `Ground`), here and in what follows. */
type Heap = Fume & { bursts: Burst[] };
type Tender = {
  x: number;
  y: number;
  /** Which way they look, and where the wind comes from as far as they have noticed, radians. */
  way: number;
  up: number;
  /** How far they have walked, m; whether they walk, and whether they poke at the fire. */
  walked: number;
  moves: boolean;
  pokes: boolean;
  /** Which beat of their poking it was last. */
  beat: number;
  /** Until when they keep away from it, and when they were last clicked, s. */
  wary: number;
  waved: number;
};
/** `clock` is that of the last frame, s: none at first sight. */
type Site = { farm: Farm; heaps: Heap[]; tender: Tender; clock: number | undefined };

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const upwind = ({ dir }: WindNow) => Math.atan2(-dir[1], -dir[0]);
/** Something that flickers, 0-1: another height `rate` times a second, and even in between. */
function flicker(seed: number, time: number, rate: number): number {
  const at = time * rate;
  const k = Math.floor(at);
  return between([sample(seed, k, 31), sample(seed, k + 1, 31)], at - k);
}

/** The plot with the straw: the next one that they burn, while there is one, as the others are black (farms.ts). */
const strawOn = (farm: Farm) =>
  farm.order.find((plot) => coverOf(farm, plot) === Look.stubble) ??
  farm.order[Math.floor(sample(farm.seed, 0, 41) * farm.order.length)]!;
/** Where a farm has its heaps, in its own coordinates, m: all in one of its plots. */
function heapsOf(farm: Farm): Spot[] {
  const { seed } = farm;
  const { at, size } = strawOn(farm);
  const pair = sample(seed, 1, 41) < HEAPS.pairs;
  return (pair ? HEAPS.pair : [HEAPS.alone]).map((along, i) => [
    at[0] + size[0] * between(along, sample(seed, 2 + i, 41)),
    at[1] + size[1] * between(HEAPS.across, sample(seed, 4 + i, 41)),
  ]);
}

/** What the farmer is about: at which heap, how far off the wind, radians, and from its middle, m. */
function taskOf({ seed }: Farm, heaps: number, time: number, strength: number) {
  const round = time / TENDS.turn + sample(seed, 0, 42);
  const turn = Math.floor(round),
    since = (round - turn) * TENDS.turn;
  const own = (tag: number) => sample(seed, turn, 43 + tag);
  // Two rounds at each before they look after the other.
  const at = Math.floor(turn / 2) % heaps;
  const side = own(0) < 0.5 ? -1 : 1;
  const rests = TENDS.stands + TENDS.calm * Math.max(0, 1 - strength / 0.6);
  if (since < TENDS.first)
    return { at, off: side * radians(between(TENDS.sides, own(1))), far: TENDS.pokes, pokes: true };
  if (since < TENDS.second)
    return { at, off: -side * radians(between(TENDS.round, own(2))), far: TENDS.pokes, pokes: true }; // prettier-ignore
  return { at, off: radians((own(3) * 2 - 1) * TENDS.rests), far: rests, pokes: false };
}

export class Fires implements Crew {
  readonly commutes = true;
  private cast = new Cast();
  private sites = new Map<number, Site>();
  private poked: LngLat | undefined;

  /** All that smokes. */
  get fumes(): Fume[] {
    return [...this.sites.values()].flatMap(({ heaps }) => heaps);
  }

  update(scene: FieldScene): Harvest {
    const hours = scene.harvest?.burningHours;
    const { poked } = this;
    this.poked = undefined;
    if (!hours || scene.wide > HEAPS.far) {
      this.clear();
      return {};
    }
    const burning = scene.minutes >= hours[0] * 60 && scene.minutes < hours[1] * 60;
    const known = new Map<number, Site>();
    // A click has the whole of it burn in a line (lines.ts).
    const smolder = farmsWith(scene, 'burn').filter(({ called }) => !called);
    for (const farm of this.cast.pick(scene, smolder, HEAPS.farms)) {
      const site = this.sites.get(farm.key);
      // On another day the plot with their heaps may be black.
      const stays = site && (site.farm === farm || strawOn(site.farm).own === strawOn(farm).own);
      known.set(farm.key, stays ? site : this.arrive(farm, scene, burning));
    }
    this.sites = known;
    if (!known.size) return {};

    const sites = [...known.values()];
    const smokes = sites.flatMap(({ heaps }) => heaps).reduce((sum, heap) => sum + heap.smokes, 0);
    const share = Math.min(1, SMOKE.most / (SMOKE.puffs * smokes));
    for (const site of sites) {
      if (site.clock === undefined) {
        // They have been burning for a while.
        for (let left: number = SMOKE.ahead; left > 0; left -= SMOKE.step)
          for (const heap of site.heaps)
            smoke(heap, scene, SMOKE.step, share, scene.minutes < hours[1] * 60);
        site.clock = scene.clock;
      }
      let left = Math.min(FRAME.most, Math.max(0, scene.clock - site.clock));
      site.clock = scene.clock;
      while (left > 0) {
        const dt = Math.min(FRAME.step, left);
        left -= dt;
        for (const heap of site.heaps) {
          this.burn(heap, scene, dt, burning && !scene.left?.(site.farm));
          smoke(heap, scene, dt, share, scene.minutes < hours[1] * 60);
        }
        this.tend(site, scene, dt);
      }
      if (poked) this.stir(site, scene, poked);
    }
    return this.shown(sites, scene, burning);
  }

  poke(at: LngLat) {
    this.poked = at;
  }
  clear() {
    this.cast.clear();
    this.sites.clear();
    this.poked = undefined;
  }

  private arrive(farm: Farm, scene: FieldScene, burning: boolean): Site {
    const { ground, wind, rain, wet } = scene;
    // After a shower it has only begun to catch again.
    const heat = !burning || rain > FIRE.rain ? 0 : 1 - Math.min(1, wet);
    const heaps = heapsOf(farm).map((at, i): Heap => {
      const [x, y] = ground.meters(ground.mapIn(farm, at));
      const seed = drawSeedOf(farm.seed, 50 + i);
      const smokes = i ? HEAPS.second : 1;
      return { x, y, seed, smokes, heat, puffs: [], due: 0, sent: 0, bursts: [] };
    });
    const up = upwind(wind);
    const task = taskOf(farm, heaps.length, scene.time, wind.strength);
    const at = heaps[task.at]!;
    const tender: Tender = {
      x: at.x + Math.cos(up + task.off) * task.far,
      y: at.y + Math.sin(up + task.off) * task.far,
      way: up + task.off + Math.PI,
      up,
      walked: 0,
      moves: false,
      pokes: false,
      beat: Math.floor(scene.time / TENDS.beat),
      wary: 0,
      waved: -Infinity,
    };
    return { farm, heaps, tender, clock: undefined };
  }

  /** The fire takes, dies in the rain, or goes out for the night. */
  private burn(heap: Heap, { rain }: FieldScene, dt: number, burning: boolean) {
    if (rain > FIRE.rain) heap.heat -= dt / FIRE.dies;
    else if (!burning) heap.heat -= dt / FIRE.evening;
    else if (rain < FIRE.dry) heap.heat += dt / FIRE.lights;
    heap.heat = Math.min(1, Math.max(0, heap.heat));
  }

  /** The farmer goes to where they have something to do, round the upwind side of the heap. */
  private tend({ farm, heaps, tender }: Site, scene: FieldScene, dt: number) {
    const { wind, time, clock, rain } = scene;
    const from = upwind(wind);
    if (Math.abs(turnFrom(tender.up, from)) > radians(TENDS.leeway)) tender.up = from;
    const task = taskOf(farm, heaps.length, time, wind.strength);
    const heap = heaps[task.at]!;
    const works = task.pokes && clock >= tender.wary && rain <= FIRE.rain;
    const goal = works || !task.pokes ? task : { off: 0, far: TENDS.stands + 0.6 };
    const [dx, dy] = [tender.x - heap.x, tender.y - heap.y];
    const [far, round] = [Math.hypot(dx, dy) || 0.01, Math.atan2(dy, dx)];
    // Both are counted from the way the wind comes from, so between them is never the smoke.
    const out = goal.far - far;
    const along = (goal.off - turnFrom(tender.up, round)) * Math.min(far, TENDS.stands);
    const left = Math.hypot(out, along);
    tender.moves = left > 0.04;
    let way = round + Math.PI;
    if (tender.moves) {
      // They leave the fire backwards, with an eye on it.
      const backs = out > 0 && out < 2.5 && Math.abs(along) < out;
      const step = Math.min(left, (backs ? TENDS.backs : TENDS.walks) * dt);
      const now = round + (along / left) * (step / far);
      const next = far + (out / left) * step;
      let [x, y] = [heap.x + Math.cos(now) * next, heap.y + Math.sin(now) * next];
      // Not through the other heap on the way.
      for (const other of heaps) {
        const off = Math.hypot(x - other.x, y - other.y);
        if (other === heap || off >= TENDS.clear) continue;
        const wider = TENDS.clear / Math.max(0.01, off);
        [x, y] = [other.x + (x - other.x) * wider, other.y + (y - other.y) * wider];
      }
      if (!backs) way = Math.atan2(y - tender.y, x - tender.x);
      [tender.x, tender.y] = [x, y];
      tender.walked += step;
    }
    const turn = turnFrom(tender.way, way);
    tender.way += Math.max(-TENDS.turns * dt, Math.min(TENDS.turns * dt, turn));
    tender.pokes = works && !tender.moves && heap.heat > FIRE.glows;
    const beat = Math.floor(time / TENDS.beat);
    const news = beat !== tender.beat;
    tender.beat = beat;
    if (!news || !tender.pokes || !thrusts(beat)) return;
    // A poke lets the smoke out, and now and then some sparks.
    send(heap, wind);
    if (sample(farm.seed, beat, 46) < TENDS.sparks * heap.heat)
      heap.bursts.push({ born: clock, seed: beat, ...SPARKS.poke });
  }

  /** The visitor clicked: if it was on a heap, up go the sparks, and the farmer waves at them. */
  private stir({ heaps, tender }: Site, { ground, wide, clock, wind }: FieldScene, at: LngLat) {
    const [x, y] = ground.meters(at);
    const near = Math.max(SPARKS.near[0], SPARKS.near[1] * wide);
    const stands = aside(tender, heaps, wide);
    if (Math.hypot(stands.x - x, stands.y - y) < hailReach(wide)) tender.waved = clock;
    for (const heap of heaps) {
      if (Math.hypot(heap.x - x, heap.y - y) > near) continue;
      const cold = heap.heat < FIRE.glows;
      if (!cold) heap.bursts.push({ born: clock, seed: heap.sent, ...SPARKS.click });
      for (let i = 0; i < SPARKS.puffs; i++) send(heap, wind, { steam: cold, blown: SPARKS.blown });
      tender.wary = clock + TENDS.wary;
    }
  }

  private shown(sites: readonly Site[], scene: FieldScene, burning: boolean): Harvest {
    const { ground, wide, time, clock, crowd } = scene;
    const inView = viewed(scene, HEAPS.outside);
    const facing = ({ x, y }: { x: number; y: number }, way: number) => {
      const [lng, lat] = ground.lngLat([x, y]);
      return { lng, lat, ahead: ground.lngLat([x + Math.cos(way), y + Math.sin(way)]) };
    };
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    let fastest = 0;
    for (const { farm, heaps, tender } of sites) {
      for (const heap of heaps) {
        heap.bursts = heap.bursts.filter(({ born, seconds }) => clock - born < seconds);
        // A line of fire that has come over it by night leaves nothing of it (lines.ts).
        const gone = scene.night && scene.covers(ground.lngLat([heap.x, heap.y])) === Look.burnt;
        if (gone || scene.left?.(farm) || !inView(heap)) continue;
        const { seed, heat } = heap;
        const glows = heat > FIRE.glows;
        const glow = (part: number) =>
          blend(EMBERS.colors, heat * (0.45 + 0.55 * flicker(seed, time + part * 97, EMBERS.rate)));
        const part = (of: number) => +(flicker(seed + of, time, 1.3) > 0.5);
        added.push({
          kind: 'person',
          // Neither somebody, nor in anybody's way: people go over it.
          prop: 'ball',
          known: 'straw-fires',
          ...facing(heap, 2 * Math.PI * sample(seed, 0, 59)),
          flap: 0,
          drawn: [
            { figure: straw, colors: STRAW },
            ...(glows
              ? [
                  { figure: coals, step: part(1), colors: [glow(1)], bare: true } as const,
                  { figure: embers, step: part(2), colors: [glow(2)], bare: true } as const,
                ]
              : []),
          ],
          fieldLabel: glows ? LABELS.burns : LABELS.cold,
          drawSeed: seed,
          stays: true,
        });
        for (const burst of heap.bursts) {
          const { born, seconds } = burst;
          touches.push({
            id: seed + burst.seed,
            at: ground.lngLat([heap.x, heap.y]),
            layer: 'over',
            seconds,
            age: clock - born,
            draw: (pen) => drawSparks(pen, burst),
          });
          fastest = Math.max(fastest, burst.far / seconds);
        }
      }
      // Nobody lights a fire before its hours, and some of them see to it by themselves.
      const trip = scene.trip(farm);
      if (
        !(burning || (trip && !scene.night)) ||
        !scene.out(farm) ||
        sample(farm.seed, 0, 47) >= crowd
      )
        continue;
      const { x, y } = aside(tender, heaps, wide);
      const looks: Spot = [Math.cos(tender.way), Math.sin(tender.way)];
      const goes = onTrip(trip, crossed(farm, [x, y]), crossed(farm, looks));
      const [at, way] = [uncrossed(farm, goes.at), uncrossed(farm, goes.way)];
      if (!inView({ x: at[0], y: at[1] })) continue;
      const { moves, beat } = tender;
      const walked = tender.walked + (trip?.walked ?? 0);
      // Each poke is a step of its own, or they would look around as whoever waits does.
      const flap =
        moves || trip
          ? Math.floor(walked / TENDS.stride) & 3
          : 2 + +(tender.pokes && thrusts(beat));
      added.push({
        kind: 'person',
        ...facing({ x: at[0], y: at[1] }, Math.atan2(way[1], way[0])),
        flap,
        people: [
          {
            figure: 'adult',
            kind: 'farmer',
            paint: SHIRTS[Math.floor(sample(farm.seed, 0, 48) * SHIRTS.length)]!,
            lateral: 0,
            back: 0,
            flap,
            wears: [tender.pokes && !trip ? pokes : stick],
            ...(clock - tender.waved < HAIL.seconds && { pose: 'hail' as const }),
          },
        ],
        fieldLabel: LABELS.farmer,
        drawSeed: drawSeedOf(farm.seed, 60),
        stays: true,
      });
    }

    touches.push(...columnsOf(this.fumes, scene));
    return { added, touches, ...(fastest > BRISK && { fastest }) };
  }
}
/** Faster than anyone walks, m/s. */
export const BRISK = 2.4;
/** Where the farmer is drawn, for characters so `wide`, m: clear of the heap they are at. */
function aside({ x, y }: Tender, heaps: readonly Heap[], wide: number): { x: number; y: number } {
  const more = Math.min(TENDS.aside, Math.max(0, TENDS.room * wide - TENDS.pokes));
  let [u, v] = [x, y];
  for (const heap of heaps) {
    const [dx, dy] = [x - heap.x, y - heap.y];
    const far = Math.hypot(dx, dy) || 1;
    const [from, to] = TENDS.near;
    const by = (more * Math.min(1, Math.max(0, (to - far) / (to - from)))) / far;
    [u, v] = [u + dx * by, v + dy * by];
  }
  return { x: u, y: v };
}

/** Whether the stick goes in on this beat. */
export const thrusts = (beat: number) => {
  const [pokes, round] = TENDS.pattern;
  const at = beat % round;
  return at < pokes && (at & 1) === 1;
};
