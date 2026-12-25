/**
 * Once in a storm a sheet of iron comes off a house's roof in view (SPEC.md §4 "Storms"): at the crest
 * of a gust (life/gusts.ts) it lifts, flaps, tears off and tumbles away with the wind, and comes down
 * where nobody is, on a roof if need be. A while later somebody climbs up and unrolls a blue tarp over the hole. Nobody
 * simulates it: which house, where to and when is hashed, and all else follows from how long ago it was.
 */
import type { EmojiMood } from '@atlas/shared';
import { SIZES } from '../characters';
import { slabPaints } from '../drawings/roofs';
import { sizesOf } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { gustAt } from '../life/gusts';
import type { Meters } from '../life/sky';
import { between, characterMeters, easeOut, faded } from '../touch/ink';
import { raisedOf } from '../tilt';
import type { LiveTouch, Paints, Pen } from '../touch/touches';
import { type Below, inWindow, metersOf, placeOf } from './below';
import { type House, housesIn, type Landing, landingFor } from './roof-places';
import { flapArt, flipped, holeArt, type Look, lookOf, patchSize, sheetArt, SHEET_PAINTS, type Size, tarpArt } from './sheet'; // prettier-ignore
import type { Sight, SightScene } from './sights';

/** Seconds are Life's own: they stand still while nobody watches. */
export const LOOSE = {
  /** From how close one goes; and up to how far off it can still be seen. */
  zoom: 18,
  seen: 17.5,
  /** How long the storm blows over a view before the first one goes, and how long until the next. */
  first: [50, 80],
  next: [180, 300],
  /** The view has to be at rest for so long; and where there is no roof for it, it looks again later. */
  still: 3,
  again: 12,
  /** How hard the gust has to be that takes it, 0-1, and how long it waits for one. */
  gust: 0.5,
  waits: 25,
  /** How far apart two such houses are, m. */
  apart: 20,
  /** How long it takes to come loose; when it lifts, how far over, in half turns, and for how long; and when
   * it tears off, s. */
  loose: 0.3,
  flaps: [0.3, 1.1, 1.8],
  lifts: [0.4, 0.62, 0.8],
  flap: 0.42,
  tears: 2.4,
  /** How fast it flies, m/s, and how long the wind takes to get it there, s. */
  speed: 9,
  gathers: 0.6,
  /** How high the roof is, and how much higher it gets; how far it swerves; and how far up it comes off, m. */
  roof: 3,
  soars: 3.5,
  swerves: 2,
  off: 3,
  /**
   * How often it turns round, and over, in a second. It is bright once each time over, so these keep it
   * from getting brighter more than twice in a second.
   */
  turns: 0.3,
  tumbles: 1.15,
  /** How it slides on, s and m; and how it hops over once more as it hits the ground, s and m high. */
  slides: 1,
  slid: 3.2,
  hops: 0.45,
  hop: 1,
  /** Nobody may be so near to where it comes down, m, nor any water deeper than that, m. */
  clear: 9,
  deep: 0.12,
  /** How long it lies there, and the tarp on the roof; and how long they take to fade from sight. */
  lies: 210,
  stays: 300,
  fades: 3,
  /**
   * When somebody climbs up; how fast they walk, m/s; how long the tarp takes, and each of its stones, and
   * how much of it is out for the first two.
   */
  climbs: [15, 25],
  walks: 0.9,
  unrolls: 5.5,
  stone: 0.8,
  ready: 0.25,
  /** Out of view for so long, it is as if nothing had been. */
  away: 40,
} as const;

/** Their shirt, legs and hair; the ladder they came by; the shadow under the sheet; and what it stirs up. */
const MENDER: Paints = [0xff7a66, 0x9fb8e0, 0x5c4640];
const LADDER = 0xc9a26a;
const SHADE: Paints = [0x3a4048];
const DUST = 0xd8d2c0;

/** What is heard of it, and of each stone on the tarp. */
export type RoofSound = 'flaps' | 'tears' | 'lands' | 'weighs';
/** With how whoever is at it takes it, if they show it. */
export type RoofHeard = (sound: RoofSound, at: readonly [number, number], mood?: EmojiMood) => void;
/** It is work as they put down the first stone, and done with the last. */
const MOODS: readonly (EmojiMood | undefined)[] = ['working', undefined, undefined, 'thumbs'];
type Flight = House &
  Landing & {
    id: number;
    /** When it first lifted, when somebody climbs up, and when it was last in view. */
    since: number;
    climbs: number;
    seen: number;
    /** It is off the roof, and its way is settled. */
    torn: boolean;
    /** How many of its sounds have been heard. */
    heard: number;
  };

const fadedAll = (paints: Paints, step: number) =>
  paints.map((color) => faded(color!, step)) as unknown as Paints;
/** How many steps of its way out something has taken, `left` s before it is gone. */
const fading = (left: number) => Math.max(0, Math.ceil(2 * (1 - left / LOOSE.fades)));

/** The stages of the mending: over to the far side, two stones there, back with the roll, two more, and down again. */
type Stage = 'comes' | 'weighs' | 'unrolls' | 'holds' | 'goes';
/** How long each of them takes, s. */
const stagesOf = ({ edge }: Pick<House, 'edge'>) => {
  const { walks, unrolls, stone } = LOOSE;
  return [
    ['comes', (edge + 1) / walks],
    ['weighs', 2 * stone],
    ['unrolls', unrolls],
    ['holds', 2 * stone],
    ['goes', edge / walks / 2],
  ] as const satisfies readonly (readonly [Stage, number])[];
};
/** When each of the stones is down, s after they came up. */
const stonesOf = (house: Pick<House, 'edge'>) => {
  const [[, comes], , [, unrolls]] = stagesOf(house);
  const { stone } = LOOSE;
  return [1, 2, 3, 4].map((n) => comes + (n - 0.5) * stone + (n > 2 ? unrolls : 0));
};
/**
 * How far whoever mends it is, `on` s after they came up: the tarp, 0-1, its stones, and what they do,
 * if they are there: how far with it, 0-1, and how long after they came and before they go, s.
 */
export function workOf(house: Pick<House, 'edge'>, on: number) {
  const { ready, stone } = LOOSE;
  let left = on,
    all = 0;
  let doing: { stage: Stage; share: number; near: number } | undefined;
  let unrolled = 0;
  for (const [stage, seconds] of stagesOf(house)) {
    all += seconds;
    if (!doing && left >= 0 && left < seconds) doing = { stage, share: left / seconds, near: 0 };
    // They lay it down as they have carried it, and roll out as much as the stones need.
    if (stage === 'weighs' && left >= 0) unrolled = ready * Math.min(1, (left + 0.05) / stone);
    if (stage === 'unrolls' && left >= 0)
      unrolled = ready + (1 - ready) * Math.min(1, left / seconds);
    left -= seconds;
  }
  if (doing) doing.near = Math.min(on, all - on);
  return { unrolled, stones: stonesOf(house).filter((after) => on >= after).length, doing };
}

/** How long a sheet is in the air that flies so far, s, before it slides on. */
const airborne = (distance: number) => (distance - LOOSE.slid) / LOOSE.speed + LOOSE.gathers / 2;
/** How far over it has flapped, in half turns. */
function liftedAt(age: number) {
  const { flaps, lifts, flap, tears } = LOOSE;
  // The last time it goes right over.
  const last = (age - tears) / flap + 1;
  if (last > 0) return 0.9 * last ** 1.5;
  const which = flaps.findIndex((from) => age >= from && age < from + flap);
  return which < 0 ? 0 : lifts[which]! * Math.sin((Math.PI * (age - flaps[which]!)) / flap);
}

/** Where nothing may come down just now: near somebody, or in the water. */
function takenIn({ anchor, agents, depth }: SightScene) {
  const people = agents.map(({ lng, lat }) => metersOf(anchor, [lng, lat]));
  return (at: Meters) =>
    depth(...placeOf(anchor, at)) > LOOSE.deep ||
    people.some(([x, y]) => Math.hypot(x - at[0], y - at[1]) < LOOSE.clear);
}

type Shown = Partial<Pick<LiveTouch, 'layer' | 'glides' | 'under' | 'high'>>;

export class Roofs implements Sight {
  private flights: Flight[] = [];
  private count = 0;
  /** From when on the storm has blown over which view, and since when that is at rest. */
  private over: { at: Meters; zoom: number; since: number } | undefined;
  private last: SightScene['camera'] | undefined;
  private rests = 0;
  private notBefore = -Infinity;
  /** The houses there are to choose from, the best first, and since when they wait for a gust. */
  private choice: { of: number; houses: House[]; since: number } | undefined;

  constructor(
    private readonly below: Pick<Below, 'lie' | 'window'>,
    private readonly seed: number,
    private readonly heard: RoofHeard,
  ) {}

  step(scene: SightScene): readonly LiveTouch[] {
    const { lively, time, camera } = scene;
    if (!lively) {
      if (this.flights.length || this.over) this.clear();
      return [];
    }
    if (this.due(scene)) this.scout(scene);
    else this.choice = undefined;
    if (!this.flights.length) return [];
    this.flights = this.flights.filter((flight) => {
      if (inWindow(this.below.window, flight.at)) flight.seen = time;
      return time - flight.seen < LOOSE.away && time < flight.climbs + LOOSE.stays;
    });
    const shown = camera.zoom >= LOOSE.seen;
    return this.flights.flatMap((flight) => {
      this.follow(flight, scene);
      return shown ? [...this.roof(flight, scene), ...this.sheet(flight, scene)] : [];
    });
  }

  private chance(tag: number) {
    return sample(this.seed, this.count, tag);
  }

  private due({ storm, time, camera }: SightScene): boolean {
    if (!storm || camera.zoom < LOOSE.zoom) {
      this.over = undefined;
      return false;
    }
    const { at, reach } = this.below.window;
    if (this.last !== camera) this.rests = time;
    this.last = camera;
    const was = this.over;
    const elsewhere =
      !was ||
      Math.abs(was.at[0] - at[0]) > reach[0] ||
      Math.abs(was.at[1] - at[1]) > reach[1] ||
      Math.abs(was.zoom - camera.zoom) > 1;
    if (elsewhere) this.over = { at, zoom: camera.zoom, since: time };
    return (
      time - this.over!.since >= between(LOOSE.first, this.chance(1)) &&
      time >= this.notBefore &&
      time - this.rests >= LOOSE.still
    );
  }

  /** The houses in view, those near its middle first, but none twice, nor the one beside it. */
  private housesNow({ camera, roofPaints, time }: SightScene) {
    const lie = this.below.lie!;
    if (this.choice?.of === lie.serial) return this.choice;
    const size = characterMeters({ at: [camera.lng, camera.lat] }, camera);
    const [x, y] = this.below.window.at;
    const houses = housesIn(lie, size, slabPaints(roofPaints()))
      .filter(({ at }) =>
        this.flights.every(
          (other) => Math.hypot(other.at[0] - at[0], other.at[1] - at[1]) > LOOSE.apart,
        ),
      )
      .map((house, i) => {
        const away = Math.hypot(house.at[0] - x, house.at[1] - y);
        return { house, cost: away / 40 + sample(this.seed + this.count, i, 2) };
      })
      .sort((a, b) => a.cost - b.cost)
      .slice(0, 24)
      .map(({ house }) => house);
    return (this.choice = { of: lie.serial, houses, since: this.choice?.since ?? time });
  }

  /** Lets a sheet go as soon as a gust gets to one of the houses. */
  private scout(scene: SightScene) {
    const { time, wind, gustOffset } = scene;
    const { lie } = this.below;
    if (!lie || !wind) return;
    const { houses, since } = this.housesNow(scene);
    const late = time - since > LOOSE.waits;
    let taken: ReturnType<typeof takenIn> | undefined;
    for (const house of houses) {
      if (!late && gustAt(house.at, gustOffset, wind.dir) < LOOSE.gust) continue;
      const landing = landingFor(lie, house.at, wind.dir, (taken ??= takenIn(scene)));
      if (!landing) continue;
      this.flights.push({
        ...house,
        ...landing,
        id: ++this.count,
        since: time,
        climbs: time + LOOSE.tears + between(LOOSE.climbs, this.chance(3)),
        seen: time,
        torn: false,
        heard: 0,
      });
      this.notBefore = time + between(LOOSE.next, this.chance(4));
      return;
    }
    if (!houses.length || late) this.notBefore = time + LOOSE.again;
  }

  /** Has it heard once as it lifts, tears off and lands, and each stone; and looks once more where to as it goes. */
  private follow(flight: Flight, scene: SightScene) {
    const age = scene.time - flight.since;
    if (!flight.torn && age >= LOOSE.tears) {
      flight.torn = true;
      const { lie } = this.below;
      if (lie && scene.wind)
        Object.assign(flight, landingFor(lie, flight.at, scene.wind.dir, takenIn(scene)));
    }
    const { at, dir, distance } = flight;
    const there: Meters = [at[0] + dir[0] * distance, at[1] + dir[1] * distance];
    const sounds: readonly (readonly [number, RoofSound, Meters, EmojiMood?])[] = [
      ...LOOSE.flaps.map((after) => [after, 'flaps', at] as const),
      [LOOSE.tears, 'tears', at],
      [LOOSE.tears + airborne(distance), 'lands', there],
      ...stonesOf(flight).map((on, n) => [flight.climbs - flight.since + on, 'weighs', at, MOODS[n]] as const), // prettier-ignore
    ];
    for (const [after, sound, place, mood] of sounds.slice(flight.heard)) {
      if (age < after) break;
      flight.heard++;
      this.heard(sound, placeOf(scene.anchor, place), mood);
    }
  }

  private touch(
    { id, since }: Flight,
    n: number,
    { anchor, time }: SightScene,
    at: Meters,
    shown: Shown,
    draw: (pen: Pen) => void,
  ): LiveTouch {
    return {
      id: id * 8 + n,
      age: time - since,
      at: placeOf(anchor, at),
      seconds: Infinity,
      layer: 'over',
      ...shown,
      draw,
    };
  }

  /** What there is to see on the roof: the hole, and who unrolls a tarp over it. */
  private roof(flight: Flight, scene: SightScene): LiveTouch[] {
    const { time } = scene;
    const { at, way, edge, climbs, since } = flight;
    const { unrolled, stones, doing } = workOf(flight, time - climbs);
    const paints = fadedAll(SHEET_PAINTS.tarp, fading(climbs + LOOSE.stays - time));
    const high = raisedOf(flight.height);
    const out = [
      this.touch(flight, 0, scene, at, { high }, ({ wide, tall, art }) => {
        const size: Size = [wide, tall];
        const { cols, rows } = patchSize(size);
        const tarp = Math.ceil(unrolled * cols);
        const hole = { key: `hole/${cols}/${rows}`, art: () => holeArt(size) };
        const key = `tarp/${cols}/${rows}/${way}/${tarp}/${stones}`;
        // There is none, nor its dark rim, as long as the sheet has not lifted once.
        const open = time - since >= LOOSE.loose;
        if (open && tarp < cols) art(hole, 0, -0.5, SHEET_PAINTS.hole);
        if (tarp) art({ key, art: () => tarpArt(size, way, tarp, stones), bare: true }, 0, 0, paints); // prettier-ignore
      }),
    ];
    if (!doing) return out;
    const { stage, share, near } = doing;
    // They come out of the shade under the eave, and go back into it.
    const dim = near < 0.2 ? 2 : near < 0.4 ? 1 : 0;
    out.push(
      this.touch(flight, 1, scene, at, { high }, ({ mark, wide }) => {
        for (const off of [0.8, 1.8]) mark('H', way * (edge / wide + off), 0, faded(LADDER, dim));
      }),
      this.touch(flight, 2, scene, at, { glides: true, high }, ({ wide, tall, art }) => {
        const { cols, rows } = patchSize([wide, tall]);
        // They walk over the battens to the far side, come back right before the roll, and go.
        const eave = edge / wide + 0.5,
          before = (out: number) => Math.min(eave, (out - 0.5) * cols + 2.5);
        const by =
          stage === 'comes'
            ? between([eave, before(0)], share)
            : stage === 'goes'
              ? between([before(1), eave], share)
              : before(unrolled);
        // One stone on the upper corner, and one on the lower.
        const stones = stage === 'weighs' || stage === 'holds';
        const down = stones ? -0.35 * (rows - 1) * Math.sin(2 * Math.PI * share) : 0;
        const size = SIZES.filter((least) => wide >= least).length;
        const hauls = stage === 'unrolls';
        // Who comes or goes looks where they go; who hauls looks at the roll, and walks backward.
        const left = (stage === 'goes' ? way : -way) < 0;
        const figure = sizesOf(hauls ? 'haul' : 'adult');
        // From farther out there is only one drawing of them.
        const steps = figure[size] ?? figure.at(-1)!;
        const step = stones ? 0 : Math.floor(time * (hauls ? 1.5 : 3)) % Math.min(2, steps.length);
        const drawing = steps[step]!;
        const key = `mender/${size}/${+hauls}/${step}/${+left}`;
        // The roll is before them until it lies at the far edge.
        if (stage === 'comes') art({ key: `tarp/${cols}/${rows}/${way}/1/0`, art: () => tarpArt([wide, tall], way, 1, 0), bare: true }, way * (by - before(0)), 0, fadedAll(SHEET_PAINTS.tarp, dim)); // prettier-ignore
        art({ key, art: () => (left ? flipped(drawing) : drawing), bare: true }, way * by, down, fadedAll(MENDER, dim)); // prettier-ignore
      }),
    );
    return out;
  }

  /** The sheet itself: on the roof, in the air over its shadow, and where it lies. */
  private sheet(flight: Flight, scene: SightScene): LiveTouch[] {
    const { at, dir, distance, onRoof, id, since } = flight;
    const age = scene.time - since;
    const dark = scene.night > 0.5 ? 1 : 0;
    if (age < LOOSE.tears) {
      // It hangs on by its upper edge: down, it covers the hole; up, its underside is to be seen.
      const over = Math.cos(Math.PI * liftedAt(age));
      const comes = Math.ceil(2 * Math.max(0, 1 - age / LOOSE.loose));
      const paints = fadedAll(SHEET_PAINTS[over < -0.3 ? 'back' : 'dull'], dark + comes);
      return [
        this.touch(
          flight,
          3,
          scene,
          at,
          { high: raisedOf(flight.height) },
          ({ wide, tall, art }) => {
            const size: Size = [wide, tall];
            const { cols, rows } = patchSize(size);
            const [whole, up] = [rows - 1, over < 0];
            const seen = Math.round(Math.abs(over) * whole);
            const middle = Math.max(0, seen - 1) / 2;
            const down = -whole / 2 + (up && seen ? -1 - middle : middle);
            const key = `flap/${cols}/${whole}/${seen}/${+up}`;
            // Its rim of dark shows from where it first lifts: until then it lies among the others.
            const bare = age < LOOSE.loose;
            art({ key, art: () => flapArt(size, seen, up), bare }, 0, down, paints);
          },
        ),
      ];
    }
    const { speed, gathers, slides, slid, hops } = LOOSE;
    const flying = age - LOOSE.tears,
      lands = airborne(distance),
      lain = flying - lands;
    if (lain >= LOOSE.lies) return [];
    const t = Math.min(1, flying / lands),
      hopped = Math.min(1, Math.max(0, lain) / hops);
    // The wind takes a moment to carry it off, and the ground to stop it.
    const carried = flying < gathers ? flying ** 2 / (2 * gathers) : flying - gathers / 2;
    const slide = easeOut(Math.max(0, lain) / slides);
    const along = lain < 0 ? speed * carried : distance - slid * (1 - slide);
    const aside = LOOSE.swerves * (2 * sample(this.seed, id, 5) - 1) * Math.sin(Math.PI * t);
    const place: Meters = [
      at[0] + dir[0] * along - dir[1] * aside,
      at[1] + dir[1] * along + dir[0] * aside - LOOSE.off * (1 - t),
    ];
    // It goes over and over, and lies on its back when it hits the ground; from there it hops over once more.
    const way = sample(this.seed, id, 6) < 0.5 ? -1 : 1;
    const turned = way * LOOSE.turns * (Math.min(flying, lands) + 0.4 * slide);
    const times = Math.max(1, Math.round(LOOSE.tumbles * lands)) - 0.5;
    const rolled = 0.45 + (times - 0.45) * t + 0.5 * hopped;
    // Flat to the wind it hangs in it for a moment, and then goes over all the faster.
    const look = lookOf(turned, rolled - 0.055 * Math.sin(4 * Math.PI * rolled));
    const draw = (
      { wide, tall, art }: Pen,
      { turn, tilt }: Omit<Look, 'paints'>,
      more: number,
      paints: Paints,
      bare = false,
    ) => {
      const key = `sheet/${turn}/${tilt}/${more}/${wide.toFixed(2)}`;
      art({ key, art: () => sheetArt([wide, tall], { turn, tilt }, more), bare }, 0, 0, paints);
    };
    if (lain >= slides) {
      const paints = fadedAll(SHEET_PAINTS.dull, dark + fading(LOOSE.lies - lain));
      // It lies right where it came to rest, and not on the nearest characters of the ground.
      const shown: Shown = { glides: true, ...(!onRoof && { layer: 'flood', under: true }) };
      return [this.touch(flight, 4, scene, place, shown, (pen) => draw(pen, look, 0, paints))];
    }
    const up =
      lain < 0
        ? LOOSE.roof * (1 - t) * Math.min(1, flying / gathers) + 4 * LOOSE.soars * t * (1 - t)
        : 4 * LOOSE.hop * hopped * (1 - hopped);
    const more = Math.round(up / 2);
    const shade: Meters = [place[0] + 0.35 * up, place[1] + 0.45 * up];
    return [
      this.touch(flight, 5, scene, shade, { glides: true }, (pen) =>
        draw(pen, look, more, SHADE, true),
      ),
      this.touch(
        flight,
        4,
        scene,
        place,
        { glides: true, high: raisedOf(flight.height) * (1 - t) },
        (pen) => {
          draw(pen, look, more, fadedAll(hopped < 1 ? look.paints : SHEET_PAINTS.dull, dark));
          if (lain < 0 || lain >= 0.45) return;
          // What it stirs up as it slaps down.
          for (let k = 0; k < 8; k++) {
            const [turn, off] = [(k * Math.PI) / 4, 1.8 + 5 * easeOut(lain / 0.45) * 0.5];
            pen.mark(k % 2 ? "'" : '.', (Math.cos(turn) * off) / pen.wide, (Math.sin(turn) * off) / pen.tall, DUST); // prettier-ignore
          }
        },
      ),
    ];
  }

  clear() {
    this.flights = [];
    this.over = this.choice = undefined;
  }
}
