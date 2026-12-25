/**
 * A man who cuts an empty lot (SPEC.md §4 "Empty lots"): on a dry day, now and then, somebody is at
 * one that has grown high with a grass cutter, goes up and down it lane by lane
 * (life/empty-lots.ts `mowsAt`), and what is behind him lies flat. It stays so, as long as it would
 * after any other cut.
 */
import {
  LOT,
  lotHeight,
  lotsOf,
  mowsAt,
  mowsFor,
  MOST_CUTS,
  sinceCut,
  type Lot,
  type LotCut,
} from '../life/empty-lots';
import type { LifeGeometry } from '../life/geometry';
import { SHIRT_PAINTS } from '../life/people';
import { sample } from '../life/random';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import { LotKind } from '../raster/empty-lots';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import type { LiveTouch } from '../touch/touches';
import { Onlookers } from './onlookers';
import { inside } from './plane';
import type { LngLat, Troop, Wild, WildScene } from './scene';

export const CUTTER = {
  /** From where on people can be made out. */
  zoom: 17.9,
  /** At work between these minutes past midnight, in the light, and not in the rain. */
  hours: [6 * 60 + 30, 17 * 60 + 15],
  light: 6,
  rain: 0.05,
  /** How high a lot has to have grown for anybody to come, 0–1, and which of those have one that day. */
  high: 0.5,
  share: 0.15,
  /** How far he gets, m/s: slower than he walks. How far he is as the visitor first sees him, 0–1. */
  pace: 0.75,
  begun: [0.08, 0.55],
  /** How often a view is looked over for one, s. */
  looks: 1.5,
  /** Every so many s the engine is heard: its sound lasts a little longer. */
  hums: 2.05,
  /** He stops for a moment every so many m, for so long, s, and wipes his face at some of those. */
  stops: { every: 26, lasts: 3.2 },
  /** So long after all is done he still shows how he feels, s. */
  rests: 7,
  /** Farther out of the view than this he is gone, m. */
  beyond: 30,
  /** After so long without a frame whoever is there is there anew, s. */
  gap: 5,
  clips: 5,
} as const;
/** How often somebody who comes by says what they think of a lot, s, how near, m, and how many do. */
const TALK = { every: 7, reach: 9, chance: 0.3, high: 0.55 } as const;
const TAGS = { comes: 661, begins: 662, shirt: 663, clip: 664, wipes: 665 } as const;
export const CUTTER_LABEL = 'Man cutting an empty lot (simulated)';
const CLIPPINGS = [0x8fd04a, 0xb8c850, 0x5fa03c] as const;
const NOTHING: Wild = {};

type Known = Lot & { tile: LifeTile['tile']; middle: LngLat };
type Job = {
  lot: Known;
  cut: LotCut;
  walked: number;
  rests: number;
  heard: number;
  /** How long all has been done, s. */
  over: number;
};

export class LotCutters implements Troop {
  readonly today = true;
  /** The lots that were cut here, the newest last. */
  readonly cuts: LotCut[] = [];
  private job: Job | undefined;
  private clock = -Infinity;
  private looked = -Infinity;
  private asked = 0;
  private turn = 0;
  private readonly known = new WeakMap<LifeGeometry, readonly Known[]>();
  private readonly others = new Onlookers('overgrown');

  update(scene: WildScene): Wild {
    const { clock, minutes, sunAltitude, rain, bounds, zoom, lotDay, year } = scene;
    const overgrown = year?.overgrown;
    if (lotDay === undefined || overgrown === undefined || zoom < CUTTER.zoom) {
      this.clear();
      return NOTHING;
    }
    let gone = clock - this.clock;
    this.clock = clock;
    if (gone < 0 || gone > CUTTER.gap) {
      this.clear();
      gone = 0;
    }
    const [from, to] = CUTTER.hours;
    const day = minutes >= from && minutes < to && sunAltitude > CUTTER.light;
    // He is out of a lot that is out of the view, and goes home when it gets dark or another day is shown.
    if (this.job && (!day || this.job.cut.day !== lotDay || !inside(bounds, this.job.lot.middle, CUTTER.beyond))) this.job = undefined; // prettier-ignore
    if (clock - this.looked >= CUTTER.looks) {
      this.looked = clock;
      // At night and in the rain nobody comes, nor stops to look.
      if (day && rain <= CUTTER.rain) {
        const all = this.lotsIn(scene);
        const lots = all.filter((lot) => lotHeight(this.since(lot, lotDay), overgrown) >= CUTTER.high); // prettier-ignore
        if (!this.job && !this.goOn(all, lotDay)) this.begin(lots, lotDay);
        this.talk(scene, lots);
      }
    }
    const changed = this.others.show(scene);
    const { job } = this;
    if (!job) return changed ? { changed } : NOTHING;
    const works = this.work(job, rain > CUTTER.rain ? 0 : gone);
    const man = this.look(job, works);
    const cues = works && clock - job.heard >= CUTTER.hums;
    if (cues) job.heard = clock;
    const { lng, lat, drawSeed: id } = man;
    return {
      added: [man],
      ...(works && { touches: [clippings(man, clock)] }),
      ...(cues && { cues: [{ kind: 'trimmer', id: id!, lng, lat }] }),
      ...(changed && { changed }),
    };
  }
  clear() {
    this.job = undefined;
    this.looked = -Infinity;
    this.others.clear();
  }

  /** Days since a lot was last cut, by its round or by him. */
  private since(lot: Lot, day: number) {
    return this.cuts.some((cut) => cut.seed === lot.seed && Math.abs(cut.day - day) <= LOT.lies) ? 0 : sinceCut(lot.seed, day); // prettier-ignore
  }
  /** He is still at a lot that he had begun when the visitor looked elsewhere; whether there is one. */
  private goOn(lots: readonly Known[], day: number): boolean {
    for (const cut of this.cuts) {
      const lot = cut.done < 1 && Math.abs(cut.day - day) <= LOT.lies && lots.find(({ seed }) => seed === cut.seed); // prettier-ignore
      if (!lot) continue;
      cut.day = day;
      this.job = { lot, cut, walked: 0, rests: 0, heard: -Infinity, over: 0 };
      return true;
    }
    return false;
  }
  private begin(lots: readonly Known[], day: number) {
    const lot = lots.find(({ seed, kind }) => kind === LotKind.grass && sample(seed, day, TAGS.comes) < CUTTER.share); // prettier-ignore
    if (!lot) return;
    const [least, most] = CUTTER.begun;
    const cut = { seed: lot.seed, day, done: least + (most - least) * sample(lot.seed, day, TAGS.begins) }; // prettier-ignore
    this.cuts.push(cut);
    if (this.cuts.length > MOST_CUTS) this.cuts.shift();
    this.job = { lot, cut, walked: 0, rests: 0, heard: -Infinity, over: 0 };
  }
  /** He goes on for so many s; whether he cuts just now. */
  private work(job: Job, seconds: number): boolean {
    const { lot, cut } = job;
    if (cut.done >= 1) job.over += seconds;
    if (cut.done >= 1 || !seconds) return false;
    if (job.rests > 0) {
      job.rests -= seconds;
      return false;
    }
    const far = seconds * CUTTER.pace,
      { every, lasts } = CUTTER.stops;
    if (Math.floor((job.walked + far) / every) > Math.floor(job.walked / every)) job.rests = lasts;
    job.walked += far;
    cut.done = Math.min(1, cut.done + far / mowsFor(lot.deep, lot.half));
    return true;
  }
  private look(
    { lot, cut, rests, walked, over }: Job,
    works: boolean,
  ): VisibleAgent & { drawSeed: number } {
    // prettier-ignore
    const { x, y, way } = mowsAt(cut.done, lot.deep, lot.half);
    const at = (up: number, aside: number) => placeOn(lot, up, aside);
    const [lng, lat] = at(x, y);
    const drawSeed = 0x3c000000 + lot.seed;
    const stop = Math.floor(walked / CUTTER.stops.every);
    // He wipes his face at every other stop, and is glad once all of it is done.
    const wipes =
      cut.done >= 1 ? over < CUTTER.rests : rests > 0 && sample(lot.seed, stop, TAGS.wipes) < 0.5;
    return {
      kind: 'person',
      ...{ lng, lat, drawSeed, flap: 0, stays: true, fieldLabel: CUTTER_LABEL },
      ahead: at(x + way, y),
      side: at(x, y - way),
      people: [{ figure: 'adult', kind: 'farmer', paint: SHIRT_PAINTS[Math.floor(sample(lot.seed, 0, TAGS.shirt) * SHIRT_PAINTS.length)]!, lateral: 0, back: 0, flap: 0 }], // prettier-ignore
      ...(works ? { work: 'mow' } : { carries: 'mow' }),
      ...(wipes && { emoji: { id: `cutter/${drawSeed}/${stop}`, subject: 'person', mood: cut.done >= 1 ? 'relaxed' : 'hot' } }), // prettier-ignore
    };
  }

  /** Whoever walks past a lot that has grown high may say so. */
  private talk(scene: WildScene, lots: readonly Known[]) {
    const { clock } = scene;
    if (!lots.length || Math.abs(clock - this.asked) < TALK.every) return;
    this.asked = clock;
    const lot = lots[this.turn++ % lots.length]!;
    this.others.ask(scene, placeOn(lot, 0, 0), TALK);
  }
  private lotsIn({ tiles, bounds }: WildScene): Known[] {
    return tiles.flatMap((one) =>
      this.lotsFrom(one).filter(({ middle }) => inside(bounds, middle)),
    );
  }
  private lotsFrom({ tile, life }: LifeTile): readonly Known[] {
    let lots = this.known.get(life);
    if (!lots) {
      lots = lotsOf(life.lots).map((lot) => {
        const [x, y] = [(lot.front[0] + lot.back[0]) / 2, (lot.front[1] + lot.back[1]) / 2];
        return { ...lot, tile, middle: tileToLngLat(tile, { x, y }) };
      });
      this.known.set(life, lots);
    }
    return lots;
  }
}

/** So many m up a lot from the middle of its front, and to the side. */
function placeOn({ tile, front, back }: Known, up: number, aside: number): [number, number] {
  const [dx, dy] = [back[0] - front[0], back[1] - front[1]];
  const long = Math.hypot(dx, dy) * metersPerUnit(tile);
  const [ux, uy] = [dx / long, dy / long];
  return tileToLngLat(tile, {
    x: front[0] + ux * up - uy * aside,
    y: front[1] + uy * up + ux * aside,
  });
}

/** What flies up before him as it is cut. */
function clippings(
  { lng, lat, ahead, drawSeed }: VisibleAgent & { drawSeed: number },
  clock: number,
): LiveTouch {
  // prettier-ignore
  return {
    id: drawSeed,
    at: [lng, lat],
    age: 0,
    seconds: Infinity,
    layer: 'flood',
    draw({ wide, tall, mark }) {
      const [east, north] = [(ahead![0] - lng) * Math.cos((lat * Math.PI) / 180), ahead![1] - lat];
      const long = Math.hypot(east, north) || 1;
      const [ax, ay] = [east / long, -north / long];
      for (let i = 0; i < CUTTER.clips; i++) {
        const beat = clock * 2.6 + i / CUTTER.clips,
          t = beat % 1,
          round = Math.floor(beat);
        const dice = (tag: number) => sample(drawSeed + i, round, TAGS.clip + tag);
        // To one side for the most part, as the head turns.
        const far = 1.3 + 0.3 * dice(1),
          aside = (0.3 + 1.5 * dice(2)) * t * (dice(3) < 0.75 ? 1 : -1);
        const x = ax * (far + 0.5 * t) - ay * aside,
          y = ay * (far + 0.5 * t) + ax * aside;
        mark(t < 0.6 ? "'" : '.', x / wide, y / tall, CLIPPINGS[i % CLIPPINGS.length]!);
      }
    },
  };
}
