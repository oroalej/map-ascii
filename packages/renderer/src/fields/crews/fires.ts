/**
 * Small fires of rice straw, whose smoke goes with the wind (SPEC.md §4 "Rice plots"): on some
 * harvested farms a heap or two smolders on the stubble, and a farmer looks after it, always with the
 * wind in their back.
 *
 * Where the heaps lie and what the farmer is about go by the farm's seed and the shared clock. The
 * smoke is kept from frame to frame, as each puff goes where the air has taken it so far; whoever
 * comes by finds a plume that has been there for a while.
 */
import type { LngLat } from '../../wildlife/scene';
import type { LiveTouch, Pen } from '../../touch/touches';
import { drawSeedOf, puffLook, sample } from '../../life/exhaust';
import type { VisibleAgent } from '../../life/simulate';
import { Paint } from '../../life/vehicles';
import type { WindNow } from '../../life/wind';
import { between, easeOut } from '../../touch/ink';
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

/**
 * Smoke. A fire has about `puffs` in the air, and all of them no more than `most`. The air between
 * the gusts takes them along at `steady` m/s in a wind of strength 1, much slower in a calm
 * (`bends`), and a gust of strength 1 by `gust` more; they take `ease` s to go with it. One is gone
 * after `life` s or `reach` m, whichever share of the two adds up first. `spreads`: how fast they
 * drift apart, m/s; `sways`: how fast the whole plume swings to its sides, m/s, and how often, 1/s.
 */
const SMOKE = {
  puffs: 40,
  most: 50,
  steady: 2.6,
  bends: 1.4,
  gust: 4.4,
  ease: 0.8,
  life: 24,
  reach: 60,
  spreads: 0.3,
  sways: 0.45,
  sway: 0.5,
  /** The least and the most a gust does to one of them: so it tears. */
  tears: [0.45, 1.5],
  /** How far from the middle of the heap they come up, m. */
  from: 0.75,
  /** Steam off a drowned fire: how much of it next to the smoke, and how many times sooner gone. */
  steam: 0.2,
  thins: 1.7,
  /** How far it is run ahead at first sight, s, and in steps of how many. */
  ahead: 26,
  step: 0.4,
  /** From how much ground to a character, m, every second or third of them is enough. */
  fewer: [1.5, 3],
} as const;
/** A frame is taken in steps of so many s, and never more than so many s of it. */
const FRAME = { step: 0.1, most: 1 } as const;

/**
 * The farmer: a round of `turn` s is at one heap, and starts with a poke at it from one side until
 * `first` and from the other until `second`, and then a rest. They stand so many degrees off the
 * way the wind comes from, and so far from the middle, m: to poke, to rest, and further off when
 * there is hardly a wind to take the smoke away.
 */
const TENDS = {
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
const SHIRTS = [Paint.blue, Paint.white, Paint.maroon, Paint.teal, Paint.cream] as const;

/**
 * Sparks, and how far they fly, m, or characters if that is further: a few with a poke, and a burst
 * with a click, with so many puffs that leave at so many m/s.
 */
const SPARKS = {
  poke: { many: 3, far: 1.5, seconds: 0.7 },
  click: { many: 16, far: 3.4, seconds: 1.1 },
  characters: 4,
  puffs: 6,
  blown: 1.5,
  colors: [0xfff0b4, 0xffb03c, 0xf06a1e, 0x9c3414],
  marks: ['*', '+', "'", '.'],
  /** How near a click has to be to the heap, m and characters. */
  near: [2.4, 3],
} as const;

const LABELS = {
  burns: 'Burning rice straw (simulated)',
  cold: 'Heap of rice straw (simulated)',
  farmer: 'Farmer tending a straw fire (simulated)',
} as const;

type Puff = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** The way it drifts by itself, m/s, and how much of a gust it feels. */
  own: Spot;
  feels: number;
  age: number;
  steam: boolean;
  ordinal: number;
};
type Burst = { born: number; seed: number; many: number; far: number; seconds: number };
/** Meters east and south of the sky's anchor (land.ts `Ground`), here and in what follows. */
type Heap = {
  x: number;
  y: number;
  seed: number;
  /** How much it smokes, and how hot it is, 0-1. */
  smokes: number;
  heat: number;
  /** Oldest first; when the next one leaves, s; and how many have. */
  puffs: Puff[];
  due: number;
  sent: number;
  bursts: Burst[];
};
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

const turnTo = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const upwind = ({ dir }: WindNow) => Math.atan2(-dir[1], -dir[0]);
/** The color `at` 0-1 of the way through some. */
function blend(colors: readonly number[], at: number): number {
  const place = Math.min(1, Math.max(0, at)) * (colors.length - 1);
  const i = Math.min(colors.length - 2, Math.floor(place));
  const [from, to] = [colors[i]!, colors[i + 1]!];
  return [16, 8, 0].reduce(
    (out, by) => out * 256 + Math.round(between([(from >> by) & 255, (to >> by) & 255], place - i)),
    0,
  );
}
/** Something that flickers, 0-1: another height `rate` times a second, and even in between. */
function flicker(seed: number, time: number, rate: number): number {
  const at = time * rate;
  const k = Math.floor(at);
  return between([sample(seed, k, 31), sample(seed, k + 1, 31)], at - k);
}

/** How fast the air goes between the gusts, m/s. */
const airOf = ({ strength }: WindNow) => SMOKE.steady * strength ** SMOKE.bends;
/** How much older a puff that goes at some speed is after a second, 0-1. */
const aging = (speed: number) => 1 / SMOKE.life + speed / SMOKE.reach;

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
    for (const farm of this.cast.pick(scene, farmsWith(scene, 'burn'), HEAPS.farms)) {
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
          for (const heap of site.heaps) this.smoke(heap, scene, SMOKE.step, share);
        site.clock = scene.clock;
      }
      let left = Math.min(FRAME.most, Math.max(0, scene.clock - site.clock));
      site.clock = scene.clock;
      while (left > 0) {
        const dt = Math.min(FRAME.step, left);
        left -= dt;
        for (const heap of site.heaps) {
          this.burn(heap, scene, dt, burning);
          this.smoke(heap, scene, dt, share);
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

  private send(heap: Heap, wind: WindNow, more?: { steam?: boolean; blown?: number }) {
    const ordinal = heap.sent++;
    const own = (tag: number) => sample(heap.seed, ordinal, 51 + tag);
    const [way, off] = [2 * Math.PI * own(0), Math.sqrt(own(1))];
    const [cos, sin] = [Math.cos(way), Math.sin(way)];
    // The whole plume swings from side to side, and less so in a calm.
    const swing =
      SMOKE.sways * wind.strength * Math.sin(ordinal * SMOKE.sway + 7 * sample(heap.seed, 0, 58));
    const blown = more?.blown ?? 0;
    heap.puffs.push({
      x: heap.x + cos * off * SMOKE.from,
      y: heap.y + sin * off * SMOKE.from,
      vx: cos * blown * (0.6 + 0.4 * own(4)),
      vy: sin * blown * (0.6 + 0.4 * own(4)),
      own: [
        cos * off * SMOKE.spreads - wind.dir[1] * swing,
        sin * off * SMOKE.spreads + wind.dir[0] * swing,
      ],
      feels: between(SMOKE.tears, own(2)),
      age: 0,
      steam: more?.steam ?? own(3) > heap.heat,
      ordinal,
    });
  }

  /** Lets the next puffs go, and all of them drift on the wind for `dt` s. */
  private smoke(heap: Heap, scene: FieldScene, dt: number, share: number) {
    const { wind, ground, gust, minutes, harvest } = scene;
    const { heat, smokes } = heap;
    const [, to] = harvest!.burningHours!;
    // What is out for the night has nothing left to steam.
    const strength = heat + (1 - heat) * (minutes < to * 60 ? SMOKE.steam : 0);
    heap.due -= dt;
    const life = 1 / aging(airOf(wind) + 0.3);
    const each = life / (SMOKE.puffs * smokes * share * Math.max(strength, 0.01));
    if (heap.due > each) heap.due = each;
    while (heap.due <= 0) {
      if (strength > 0.02) this.send(heap, wind);
      heap.due += each * (0.7 + 0.6 * sample(heap.seed, heap.sent, 57));
    }
    const air = airOf(wind);
    const soon = 1 - Math.exp(-dt / SMOKE.ease);
    let old = 0;
    for (const puff of heap.puffs) {
      const pushed = gust(...ground.lngLat([puff.x, puff.y]));
      const speed = air + SMOKE.gust * pushed * puff.feels;
      puff.vx += (wind.dir[0] * speed + puff.own[0] - puff.vx) * soon;
      puff.vy += (wind.dir[1] * speed + puff.own[1] - puff.vy) * soon;
      puff.x += puff.vx * dt;
      puff.y += puff.vy * dt;
      puff.age += dt * aging(speed) * (puff.steam ? SMOKE.thins : 1);
      if (puff.age >= 1) old++;
    }
    if (old) heap.puffs = heap.puffs.filter(({ age }) => age < 1);
  }

  /** The farmer goes to where they have something to do, round the upwind side of the heap. */
  private tend({ farm, heaps, tender }: Site, scene: FieldScene, dt: number) {
    const { wind, time, clock, rain } = scene;
    const from = upwind(wind);
    if (Math.abs(turnTo(tender.up, from)) > radians(TENDS.leeway)) tender.up = from;
    const task = taskOf(farm, heaps.length, time, wind.strength);
    const heap = heaps[task.at]!;
    const works = task.pokes && clock >= tender.wary && rain <= FIRE.rain;
    const goal = works || !task.pokes ? task : { off: 0, far: TENDS.stands + 0.6 };
    const [dx, dy] = [tender.x - heap.x, tender.y - heap.y];
    const [far, round] = [Math.hypot(dx, dy) || 0.01, Math.atan2(dy, dx)];
    // Both are counted from the way the wind comes from, so between them is never the smoke.
    const out = goal.far - far;
    const along = (goal.off - turnTo(tender.up, round)) * Math.min(far, TENDS.stands);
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
    const turn = turnTo(tender.way, way);
    tender.way += Math.max(-TENDS.turns * dt, Math.min(TENDS.turns * dt, turn));
    tender.pokes = works && !tender.moves && heap.heat > FIRE.glows;
    const beat = Math.floor(time / TENDS.beat);
    const news = beat !== tender.beat;
    tender.beat = beat;
    if (!news || !tender.pokes || !thrusts(beat)) return;
    // A poke lets the smoke out, and now and then some sparks.
    this.send(heap, wind);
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
      for (let i = 0; i < SPARKS.puffs; i++)
        this.send(heap, wind, { steam: cold, blown: SPARKS.blown });
      tender.wary = clock + TENDS.wary;
    }
  }

  private shown(sites: readonly Site[], scene: FieldScene, burning: boolean): Harvest {
    const { ground, wide, time, clock, crowd } = scene;
    const [west, south, east, north] = scene.bounds;
    const [[left, top], [right, bottom]] = [
      ground.meters([west, north]),
      ground.meters([east, south]),
    ];
    const inView = ({ x, y }: { x: number; y: number }) =>
      x > left - HEAPS.outside &&
      x < right + HEAPS.outside &&
      y > top - HEAPS.outside &&
      y < bottom + HEAPS.outside;
    const facing = ({ x, y }: { x: number; y: number }, way: number) => {
      const [lng, lat] = ground.lngLat([x, y]);
      return { lng, lat, ahead: ground.lngLat([x + Math.cos(way), y + Math.sin(way)]) };
    };
    const added: VisibleAgent[] = [];
    const touches: LiveTouch[] = [];
    const smoke: Puff[] = [];
    let fastest = 0;
    for (const { farm, heaps, tender } of sites) {
      for (const heap of heaps) {
        smoke.push(...heap.puffs);
        heap.bursts = heap.bursts.filter(({ born, seconds }) => clock - born < seconds);
        if (!inView(heap)) continue;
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
      if (!(burning || trip) || !scene.out(farm) || sample(farm.seed, 0, 47) >= crowd) continue;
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

    const every = 1 + SMOKE.fewer.filter((from) => wide > from).length;
    // The oldest first: a fresh one goes over it, and what is too much of it goes unseen.
    const puffs: number[] = [];
    for (const puff of smoke.sort((a, b) => b.age - a.age).slice(-SMOKE.most)) {
      if (puff.ordinal % every || !inView(puff)) continue;
      const [lng, lat] = ground.lngLat([puff.x, puff.y]);
      puffs.push(-1, lng, lat, puff.age, puff.steam ? STEAM : THICK);
      fastest = Math.max(fastest, Math.hypot(puff.vx, puff.vy));
    }
    return { added, touches, puffs, ...(fastest > BRISK && { fastest }) };
  }
}
/** Faster than anyone walks, m/s. */
const BRISK = 2.4;
const THICK = puffLook('straw', true),
  STEAM = puffLook('petrol', false);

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
const thrusts = (beat: number) => {
  const [pokes, round] = TENDS.pattern;
  const at = beat % round;
  return at < pokes && (at & 1) === 1;
};

/** They fly outward, every way there is, quick at first, and die down. */
function drawSparks({ age, wide, tall, mark }: Pen, { seed, many, far, seconds }: Burst) {
  const { colors, marks, characters } = SPARKS;
  const reach = Math.max(far, characters * wide);
  for (let i = 0; i < many; i++) {
    const own = (tag: number) => sample(seed, i, 61 + tag);
    const lives = seconds * between([0.55, 1], own(0));
    if (age >= lives) continue;
    const way = (2 * Math.PI * (i + 0.8 * own(1))) / many;
    const off = reach * between([0.35, 1], own(2)) * easeOut(age / lives, 2.4);
    const at = age / lives;
    mark(
      marks[Math.min(marks.length - 1, Math.floor(at * marks.length))]!,
      (Math.cos(way) * off) / wide,
      (Math.sin(way) * off) / tall,
      blend(colors, at),
      true,
    );
  }
}
