/**
 * Once in a storm a sheet of iron comes off a house's roof in view (SPEC.md §4 "Storms"): at the crest
 * of a gust (life/gusts.ts) it lifts, flaps, tears off and tumbles away with the wind, and comes down
 * where nobody is, on a roof if need be. A while later somebody climbs up and unrolls a blue tarp over the hole. Nobody
 * simulates it: which house, where to and when is hashed, and all else follows from how long ago it was.
 */
import { SIZES } from '../characters';
import { slabPaints } from '../drawings/roofs';
import { sizesOf } from '../drawings/stamps';
import { sample } from '../life/exhaust';
import { gustAt } from '../life/gusts';
import type { Meters } from '../life/sky';
import { between, characterMeters, easeOut, faded } from '../touch/ink';
import type { LiveTouch, Paints, Pen } from '../touch/touches';
import { type Below, inWindow, metersOf, placeOf } from './below';
import { type House, housesIn, type Landing, landingFor } from './roof-places';
import { flipped, holeArt, type Look, lookOf, patchSize, sheetArt, SHEET_PAINTS, type Size, tarpArt } from './sheet'; // prettier-ignore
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
  /** When it lifts, and for how long each time, before it tears off. */
  flaps: [0, 0.8, 1.5],
  flap: 0.42,
  tears: 2.1,
  /** How fast it flies, m/s; how high the roof is, and how much higher it gets, m; how far it swerves, m. */
  speed: 9,
  roof: 3,
  soars: 3.5,
  swerves: 2,
  /**
   * How often it turns round, and over, in a second, and how far over it is as it tears off. It is bright
   * twice each time over, so these keep it from getting brighter more than twice in a second.
   */
  turns: 0.33,
  tumbles: 0.95,
  tilted: 0.2,
  /** How it slides on, s and m. */
  slides: 0.9,
  slid: 2.2,
  /** Nobody may be so near to where it comes down, m, nor any water deeper than that, m. */
  clear: 9,
  deep: 0.12,
  /** How long it lies there, and the tarp on the roof; and how long they take to fade from sight. */
  lies: 210,
  stays: 300,
  fades: 3,
  /** When somebody climbs up; how fast they walk, m/s; how long the tarp takes, and each of its stones. */
  climbs: [15, 25],
  walks: 0.9,
  unrolls: 5.5,
  stone: 0.7,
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

/** The stages of the mending: over to the far side, back with the roll, the stones, and down again. */
type Stage = 'comes' | 'unrolls' | 'stands' | 'goes';
/** How long it takes them over to the far side, s. */
const comesTo = ({ edge }: Pick<House, 'edge'>) => (edge + 2) / LOOSE.walks;
/** How far whoever mends it is, `on` s after they came up: the tarp, 0-1, its stones, and what they do, if they are there. */
export function workOf({ edge }: Pick<House, 'edge'>, on: number) {
  const { walks, unrolls, stone } = LOOSE;
  const comes = comesTo({ edge });
  const stages: readonly (readonly [Stage, number])[] = [
    ['comes', comes],
    ['unrolls', unrolls],
    ['stands', 5 * stone],
    ['goes', edge / walks / 2],
  ];
  let left = on;
  let doing: { stage: Stage; share: number } | undefined;
  for (const [stage, seconds] of stages) {
    if (!doing && left >= 0 && left < seconds) doing = { stage, share: left / seconds };
    left -= seconds;
  }
  return {
    unrolled: Math.min(1, Math.max(0, (on - comes) / unrolls)),
    stones: Math.min(4, Math.max(0, Math.floor((on - comes - unrolls) / stone))),
    doing,
  };
}

/** Where nothing may come down just now: near somebody, or in the water. */
function takenIn({ anchor, agents, depth }: SightScene) {
  const people = agents.map(({ lng, lat }) => metersOf(anchor, [lng, lat]));
  return (at: Meters) =>
    depth(...placeOf(anchor, at)) > LOOSE.deep ||
    people.some(([x, y]) => Math.hypot(x - at[0], y - at[1]) < LOOSE.clear);
}

type Shown = Partial<Pick<LiveTouch, 'layer' | 'glides' | 'under'>>;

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
    private readonly heard: (sound: RoofSound, at: readonly [number, number]) => void,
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
    const laid = flight.climbs - flight.since + comesTo(flight) + LOOSE.unrolls;
    const sounds: readonly (readonly [number, RoofSound, Meters])[] = [
      ...LOOSE.flaps.map((after) => [after, 'flaps', at] as const),
      [LOOSE.tears, 'tears', at],
      [LOOSE.tears + distance / LOOSE.speed, 'lands', there],
      ...[1, 2, 3, 4].map((stone) => [laid + stone * LOOSE.stone, 'weighs', at] as const),
    ];
    for (const [after, sound, place] of sounds.slice(flight.heard)) {
      if (age < after) break;
      flight.heard++;
      this.heard(sound, placeOf(scene.anchor, place));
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
    const { at, way, edge, climbs } = flight;
    const { unrolled, stones, doing } = workOf(flight, time - climbs);
    const paints = fadedAll(SHEET_PAINTS.tarp, fading(climbs + LOOSE.stays - time));
    const out = [
      this.touch(flight, 0, scene, at, {}, ({ wide, tall, art }) => {
        const size: Size = [wide, tall];
        const { cols, rows } = patchSize(size);
        const tarp = Math.ceil(unrolled * cols);
        const hole = { key: `hole/${cols}/${rows}`, art: () => holeArt(size) };
        const key = `tarp/${cols}/${rows}/${way}/${tarp}/${stones}`;
        if (tarp < cols) art(hole, 0, -0.5, SHEET_PAINTS.hole);
        if (tarp) art({ key, art: () => tarpArt(size, way, tarp, stones), bare: true }, 0, 0, paints); // prettier-ignore
      }),
    ];
    if (!doing) return out;
    const { stage, share } = doing;
    out.push(
      this.touch(flight, 1, scene, at, {}, ({ mark, wide }) => {
        for (const off of [0.8, 1.8]) mark('H', way * (edge / wide + off), 0, LADDER);
      }),
      this.touch(flight, 2, scene, at, { glides: true }, ({ wide, tall, art }) => {
        const { cols } = patchSize([wide, tall]);
        // They walk over the battens to the far side, come back before the roll, and go.
        const [eave, far] = [edge / wide - 0.5, 2 - cols / 2];
        const near = Math.min(eave, cols / 2 + 1.5);
        const [from, to] = { comes: [eave, far], unrolls: [far, near], stands: [near, near], goes: [near, eave] }[stage] as [number, number]; // prettier-ignore
        const size = SIZES.filter((least) => wide >= least).length;
        const hauls = stage === 'unrolls';
        const step = stage === 'stands' ? 0 : Math.floor(time * 3) % 2;
        // Who comes or goes looks where they go; who hauls looks at the roll, and walks backward.
        const left = (stage === 'goes' ? way : -way) < 0;
        const figure = sizesOf(hauls ? 'haul' : 'adult');
        const drawing = (figure[size] ?? figure.at(-1)!)[step]!;
        const key = `mender/${size}/${+hauls}/${step}/${+left}`;
        art({ key, art: () => (left ? flipped(drawing) : drawing) }, way * between([from, to], share), 0, MENDER); // prettier-ignore
      }),
    );
    return out;
  }

  /** The sheet itself: on the roof, in the air over its shadow, and where it lies. */
  private sheet(flight: Flight, scene: SightScene): LiveTouch[] {
    const { at, dir, distance, onRoof, id, since } = flight;
    const age = scene.time - since;
    const dark = scene.night > 0.5 ? 1 : 0;
    const draw = (
      { wide, tall, art }: Pen,
      look: Look,
      more: number,
      paints: Paints,
      down = 0,
      bare = false,
    ) =>
      art(
        {
          key: `sheet/${look.turn}/${look.tilt}/${more}/${wide.toFixed(2)}`,
          art: () => sheetArt([wide, tall], look, more),
          bare,
        },
        ...([0, down, paints] as const),
      );
    if (age < LOOSE.tears) {
      // It hangs on by its upper edge: up, it is short and bright; down, it covers the hole.
      const up = LOOSE.flaps.some((from) => age >= from && age < from + LOOSE.flap);
      const look = lookOf(0, up ? 'part' : 'face');
      return [
        this.touch(flight, 3, scene, at, {}, (pen) => {
          const { rows } = patchSize([pen.wide, pen.tall]);
          if (up) return draw(pen, look, 1, SHEET_PAINTS.face, -(rows + 1) / 2);
          for (let row = 0; row < rows - 1; row++)
            draw(pen, look, 1, fadedAll(SHEET_PAINTS.dull, dark), row - (rows - 1) / 2);
        }),
      ];
    }
    const flying = age - LOOSE.tears,
      lands = distance / LOOSE.speed;
    const [t, lain] = [Math.min(1, flying / lands), flying - lands];
    if (lain >= LOOSE.lies) return [];
    const along = distance * t + LOOSE.slid * (easeOut(Math.max(0, lain) / LOOSE.slides) - 1);
    const aside = LOOSE.swerves * (2 * sample(this.seed, id, 5) - 1) * Math.sin(Math.PI * t);
    const place: Meters = [
      at[0] + dir[0] * along - dir[1] * aside,
      at[1] + dir[1] * along + dir[0] * aside,
    ];
    const turned = sample(this.seed, id, 6) + LOOSE.turns * Math.min(flying, lands + 0.3);
    const over = lookOf(turned, LOOSE.tilted + LOOSE.tumbles * Math.min(flying, lands));
    if (lain >= 0) {
      const slides = lain < LOOSE.slides;
      const look = lookOf(turned, 'face');
      const paints = slides
        ? fadedAll(over.paints, dark)
        : fadedAll(SHEET_PAINTS.dull, dark + fading(LOOSE.lies - lain));
      const lying: Shown = onRoof ? {} : { layer: 'flood', under: true };
      const shown: Shown = slides ? { glides: true } : lying;
      return [
        this.touch(flight, 4, scene, place, shown, (pen) => {
          draw(pen, look, 0, paints);
          if (lain >= 0.45) return;
          // What it stirs up as it slaps down.
          for (let k = 0; k < 8; k++) {
            const [turn, off] = [(k * Math.PI) / 4, 2.4 + 5 * lain];
            pen.mark(k % 2 ? "'" : '.', (Math.cos(turn) * off) / pen.wide, (Math.sin(turn) * off) / pen.tall, DUST); // prettier-ignore
          }
        }),
      ];
    }
    const up = LOOSE.roof * (1 - t) + 4 * LOOSE.soars * t * (1 - t);
    const more = up > 3 ? 1 : 0;
    const shade: Meters = [place[0] + 0.35 * up, place[1] + 0.45 * up];
    return [
      this.touch(flight, 5, scene, shade, { glides: true }, (pen) =>
        draw(pen, over, more, SHADE, 0, true),
      ),
      this.touch(flight, 4, scene, place, { glides: true }, (pen) =>
        draw(pen, over, more, fadedAll(over.paints, dark)),
      ),
    ];
  }

  clear() {
    this.flights = [];
    this.over = this.choice = undefined;
  }
}
