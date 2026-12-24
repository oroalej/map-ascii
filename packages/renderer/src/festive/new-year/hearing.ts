/** What of New Year is to be heard, and where: a few things at a time, however much goes on. */
import { PLACE_STRIDE } from '../../life/geometry';
import { sample } from '../../life/random';
import { tileToLngLat } from '../../raster/tile-space';
import type { FestiveFrame, FestiveSound } from '../types';
import type { Shot } from './bursts';
import { doingsOf, type Doings } from './clock';
import { rocketsOver } from './crowd';
import { joyOf } from './family';
import { groundOf, placeOf, type Ground } from './ground';
import { sweptAt } from './morning';
import type { Site } from './sites';
import type { Sky } from './sky';
import { stringLasts } from './sparks';
import { isLitAt, isOut, rocketOf, rocketsOf, turnOf } from './street';
import type { Visitor } from './visitor';

export type NewYearSound =
  | `new-year-${'booms' | 'burst' | 'rocket' | 'string' | 'fizz' | 'horn' | 'pots'}`
  | `new-year-${'count' | 'cheer' | 'bell' | 'broom'}`;

/** How near somebody or something in the streets has to be, m. */
const NEAR = 60;
/** Bursts, and rockets that go up, follow each other no sooner than this, s. */
const GAP = { burst: 0.45, rocket: 0.9 } as const;
/** One of the families blows a horn, or beats its pots, about every so many s. */
const HORNS = 1.9,
  POTS = 5.3,
  BROOMS = 1.25;
/** When all cheer after midnight, s, and how long and how often bells ring. */
const CHEERS = [0, 2.4, 6, 11, 19, 30] as const;
const BELLS = 48,
  STROKES = 2.6;
/** The last seconds that are counted. */
const COUNTS = 10;
/** What just happened is told of so long, s. */
const FRESH = 0.7;

type Place = { x: number; y: number };

export class Hearing {
  /** Which ones are heard, and when the last began. */
  private chosen = new Map<number, number>();
  private last = { burst: -Infinity, rocket: -Infinity };

  /** One of many that begin, unless another has only just begun. */
  private picks(kind: keyof typeof GAP, id: number, time: number) {
    const known = this.chosen.get(id);
    if (known !== undefined) return time - known < 2;
    if (Math.abs(time - this.last[kind]) < GAP[kind]) return false;
    this.last[kind] = time;
    if (this.chosen.size > 200) this.chosen.clear();
    this.chosen.set(id, time);
    return true;
  }

  sounds(frame: FestiveFrame, sky: Sky, visitor: Visitor, sites: readonly Site[]): FestiveSound[] {
    const doings = doingsOf(frame);
    if (!doings) return [];
    const { time, season } = frame;
    const ground = groundOf(frame);
    const middle = { x: (ground.left + ground.right) / 2, y: (ground.top + ground.bottom) / 2 };
    const off = (at: Place) => Math.hypot(at.x - middle.x, at.y - middle.y) * ground.meters;
    const out: FestiveSound[] = [];
    const tell = (of: NewYearSound, at: Place, over: Partial<FestiveSound> = {}) =>
      out.push({ of, ...lngLatOf(at, frame, ground), ...over });

    if (doings.sky > 0.02) tell('new-year-booms', middle, { level: doings.sky });
    // The largest and nearest first.
    const loud = (shot: Shot) => (0.35 + (0.65 * shot.radius) / 135) / (1 + off(shot) / 250);
    const shots = sky.shots(frame, doings.sky, ground, 3).filter(isFresh);
    const gathers = (season?.revels?.gathers ?? []).map(({ at }) => {
      const [x, y] = placeOf(at);
      return { x, y };
    });
    const near = sites.filter((site) => off(site) < NEAR);
    const rockets = [
      ...near.flatMap((site) => rocketsOf(site, doings, time)),
      ...gathers.flatMap(({ x, y }, own) =>
        rocketsOver(time, own, doings.streets).map(({ id, age }) => rocketOf(id, age, x, y, 20)),
      ),
      ...visitor.now(time).flatMap(
        ({ what, own, age, x, y }) =>
        what === 'rocket' ? [rocketOf(own, age, x, y, 24)] : [], // prettier-ignore
      ),
    ];
    for (const shot of rockets)
      if (shot.age < FRESH && this.picks('rocket', shot.id, time))
        tell('new-year-rocket', shot, { id: shot.id, age: shot.age });
    for (const shot of [...shots, ...rockets.filter(isFresh)].sort((a, b) => loud(b) - loud(a)))
      if (this.picks('burst', shot.id + 0x10000000, time))
        tell('new-year-burst', shot, { id: shot.id, age: shot.age - shot.rise, level: Math.min(1, 0.35 + shot.radius / 160) }); // prettier-ignore

    this.street(frame, doings, near, off, tell);
    for (const { what, x, y, age } of visitor.now(time)) {
      if (what === 'fountain' || what === 'wheel') tell('new-year-fizz', { x, y });
      if (what === 'string' && age < stringLasts(16)) tell('new-year-string', { x, y });
    }
    this.midnight(
      frame,
      doings,
      gathers.sort((a, b) => off(a) - off(b))[0] ?? middle,
      middle,
      tell,
    );
    return out;
  }

  /** What burns, and who blows, bangs or sweeps, close by. */
  private street(
    { time }: FestiveFrame,
    doings: Doings,
    near: readonly Site[],
    off: (at: Place) => number,
    tell: (of: NewYearSound, at: Place, over?: Partial<FestiveSound>) => void,
  ) {
    const families = near.filter((site) => isOut(site, doings)).sort((a, b) => off(a) - off(b));
    const burns = { fizz: 0, string: 0 };
    for (const site of families) {
      const { act, own, age } = turnOf(site, time);
      if (!isLitAt(own, doings)) continue;
      const of = act === 'string' && age > 2 && age < 10 ? 'string' : (act === 'fountain' || act === 'wheel') && age < 11 ? 'fizz' : undefined; // prettier-ignore
      if (of && burns[of]++ < 2) tell(`new-year-${of}`, site);
    }
    const joy = joyOf(doings.midnight);
    /** One of them each turn, or nobody. */
    const one = (
      every: number,
      share: number,
      tag: number,
      of: NewYearSound,
      from: readonly Site[],
    ) => {
      const n = Math.floor(time / every);
      if (!from.length || sample(n, 0, tag) > share) return;
      const site = from[Math.floor(sample(n, 1, tag) ** 1.6 * from.length)]!;
      tell(of, site, { id: n * 8 + (tag & 7), age: time - n * every });
    };
    one(HORNS / (1 + 1.4 * joy), 0.25 + 0.6 * doings.streets, 361, 'new-year-horn', families);
    if (doings.streets > 0.2) one(POTS / (1 + joy), 0.3 + 0.5 * doings.streets, 362, 'new-year-pots', families); // prettier-ignore
    if (doings.swept > 0 && doings.swept < 1) {
      const swept = near.filter((site) => sweptAt(site, doings.swept) % 1 > 0 && off(site) < 40);
      one(BROOMS, 0.9, 363, 'new-year-broom', swept.slice(0, 2));
    }
  }

  /** The last seconds are counted, all cheer, and the churches ring. */
  private midnight(
    { tiles }: FestiveFrame,
    { midnight, sky }: Doings,
    crowd: Place,
    middle: Place,
    tell: (of: NewYearSound, at: Place, over?: Partial<FestiveSound>) => void,
  ) {
    if (midnight >= -COUNTS && midnight < 0) {
      const n = Math.floor(midnight);
      tell('new-year-count', crowd, { id: 100 - n, age: midnight - n, level: 0.6 + 0.4 * (1 + n / COUNTS) }); // prettier-ignore
    }
    for (const [n, from] of CHEERS.entries())
      if (midnight >= from && midnight < from + FRESH)
        tell('new-year-cheer', n % 2 ? middle : crowd, { id: 200 + n, age: midnight - from, level: 1 - n * 0.1 }); // prettier-ignore
    const stroke = Math.floor(midnight / STROKES);
    const age = midnight - stroke * STROKES;
    if (midnight < 0 || midnight > BELLS || age > FRESH || sky <= 0) return;
    let [church, best]: [Place | undefined, number] = [undefined, Infinity];
    for (const { tile, life } of tiles)
      for (let i = 0; i < (life.places?.length ?? 0); i += PLACE_STRIDE) {
        if (life.places![i + 2] !== 0) continue;
        const [x, y] = placeOf(
          tileToLngLat(tile, { x: life.places![i]!, y: life.places![i + 1]! }),
        );
        const far = Math.hypot(x - middle.x, y - middle.y);
        if (far < best) [church, best] = [{ x, y }, far];
      }
    if (church) tell('new-year-bell', church, { id: 300 + stroke, age });
  }
}

/** Whether one has only just burst. */
const isFresh = ({ age, rise }: Shot) => age >= rise && age < rise + FRESH;

function lngLatOf({ x, y }: Place, { bounds }: FestiveFrame, { left, top, right, bottom }: Ground) {
  const [west, south, east, north] = bounds;
  return {
    lng: west + ((x - left) / (right - left)) * (east - west),
    lat: north - ((y - top) / (bottom - top)) * (north - south),
  };
}
