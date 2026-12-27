/**
 * A procession through the streets and the Mass it ends with, as they are to be seen from above:
 * the images under the domes of their andas, surging as they are pushed, those who ring them and
 * climb up to them, and the front of the church. And the crowd of every event (crowd.ts), on the
 * banks of a river and beside a parade too.
 */
import type { MassRoute, ProcessionRoute, StreetRoute } from '@atlas/shared';
import { formationLayout } from '../life/formation-layout';
import { PROCESSION } from '../life/procession';
import { ProcessionGlyph } from '../life/procession-glyphs';
import { ease, type Stage } from '../scenes/stage';
import { Crowd, type CrowdLook, type Wave } from './crowd';
import { block, type Dressed } from './street/block';
import { image, shine } from './street/image';
import { altarOf, altarScene, during, keepsFree, MASS } from './street/mass';
import { between, CARRIES, petalsOf, throwIsOver, type Throw } from './street/petals';
import type { WeatherSeen } from './weather';
import { Voices } from './street/voices';
import { chain, climbers } from './street/voyadores';
import { imagesOf, shoved, wayOf, type OnWay } from './street/way';
import type { FestiveFrame, FestiveSound, Festivity, LngLat } from './types';

export type StreetSound = 'street-hymn' | 'street-peal' | 'street-altar' | 'street-kerchiefs';
/** The image was hailed; a wave went through the crowd; candles were lit; petals were thrown. */
export type StreetTap = 'street-viva' | 'street-wave' | 'street-candles' | 'street-petals';
export type StreetSeen =
  'street-crowd' | 'street-kerchiefs' | 'street-image' | 'street-petals' | 'street-altar' | 'street-candles'; // prettier-ignore

/** From where there is a crowd to be seen at all: from there on it takes clicks too (life/throng.ts). */
const FROM_ZOOM = 15;
/** Handkerchiefs go up round an image, and the wave runs off through the crowd, every so many s. */
const PASSING = { every: 9, speed: 10, reach: 75, lasts: 1.5 } as const;
/** What a click sets off: how fast it runs, m/s, how far, m, and how long each takes part, s. */
const CHEER = { speed: 14, reach: 60, lasts: 2.6 } as const,
  LIGHT = { speed: 7, reach: 42, lasts: 75 } as const;
/** Every so many s one goes through them all while they give each other peace, and at the end. */
const FAREWELL = 11;
/** How near an image a click is on it, m, and how near the street a roof is from which one can throw. */
const ON_IMAGE = 4,
  ROOFS = 34;
/** The band that walks behind the last image: how far behind, m, and half of how broad it is. */
const BAND = { from: 10, to: 20, half: 2.6 } as const;
const PLAYERS: Dressed = {
  coats: [0xf6f4ee, 0xe8e4da],
  caps: [0x6f8fe0, 0x5f7fd0],
  holds: { glyphs: 'oODo', ink: 0xffcf4a, share: 0.42 },
};
/**
 * From how far off its church, m, an image is greeted with bells (which is imagined: no account of
 * the day tells of any), and for how long after it came, as
 * many m as it would have walked since; and in what share of a Mass at first.
 */
const BELLS = { from: 340, all: 160, rings: 60, opens: 0.03 } as const;
/** The altar bells are still rung for whoever comes this share of the Mass late. */
const RINGS = 0.01;
/** From how dark on candles are lit. */
const DUSK = 0.22;
/**
 * The share of a crowd that has a candle, once it is dark: on the banks of the river everyone does
 * (pinasmuna.com 2014). And before the church as the images come to it, where thousands raise theirs
 * (Daily Tribune 2026-09-14), from how far off, m.
 */
const CANDLES = { mass: 0.36, procession: 0.14, fluvial: 0.6, parade: 0 } as const;
const WELCOME = { candles: 0.7, from: 150 } as const;

/** The passing waves at the `n`th image: which one is on now, and since when, s. */
const passing = (time: number, n: number) => {
  const which = Math.floor(time / PASSING.every + n * 0.4);
  return { which, from: (which - n * 0.4) * PASSING.every };
};
/** Whether all of a Mass wave now. */
const allWave = (progress: number) =>
  during(progress, MASS.peace) || during(progress, MASS.farewell);

/** What all at a Mass face. */
const frontOf = ({ site }: MassRoute) => site.altar?.at ?? site.location;
/** How much closer to the front all at a Mass stand under their umbrellas. */
const CLOSER = 0.2;
/** At the end of a Mass they leave from the outside in: how far from its front they still stand, m. */
const staysTo = ({ site }: MassRoute, progress: number) => {
  const { disperseStart } = PROCESSION.mass;
  return progress > disperseStart
    ? (site.radius_m * (1 - progress)) / (1 - disperseStart)
    : Infinity;
};

/** Fewer characters of umbrellas than this are not worth a line in the legend. */
const UMBRELLAS = 12;

/** Once it has been set down at its church. */
const STILL = { along: 0, aside: 0, turned: 0 } as const;

type Set = { at: LngLat; from: number; does: Wave['does']; speed: number; reach: number; lasts: number }; // prettier-ignore

export function street(): Festivity {
  const crowd = new Crowd();
  const voices = new Voices();
  let sets: Set[] = [];
  let throws: Throw[] = [];
  let own = 0;
  /** How often the altar bells have rung in this Mass, and since when the last time, s. */
  let altar = { rung: 0, from: 0 };
  /** What was in the last picture. */
  let seen: (StreetSeen | WeatherSeen)[] = [];

  /** What the crowd has come for, on the ground. */
  const sightsOf = ({ event, agents }: FestiveFrame): LngLat[] => {
    if (!event) return [];
    const { route, progress } = event;
    if (route.kind === 'procession') return imagesOf(route, progress).map(({ at }) => at);
    if (route.kind === 'fluvial')
      return agents.filter(({ vehicle }) => vehicle === 'pagoda').map(({ lng, lat }) => [lng, lat]);
    return [];
  };

  const wavesOn = (
    stage: Stage,
    frame: FestiveFrame,
    sights: readonly { x: number; y: number }[],
  ) => {
    const { time, event } = frame;
    const waves: Wave[] = sets.map(({ at, ...wave }) => {
      const [x, y] = stage.spot([at[0], at[1]]);
      return { ...wave, x, y };
    });
    const { route, progress } = event!;
    if (route.kind !== 'mass')
      sights.forEach((sight, n) =>
        waves.push({ ...sight, ...PASSING, from: passing(time, n).from, does: 'kerchief' }),
      );
    else if (allWave(progress)) {
      const [x, y] = stage.spot([...altarOf(route).at]);
      const from = Math.floor(time / FAREWELL) * FAREWELL;
      waves.push({
        x,
        y,
        from,
        speed: 16,
        reach: route.site.radius_m,
        lasts: 2.4,
        does: 'kerchief',
      });
    }
    return waves;
  };

  const drawBand = (stage: Stage, { at, angle }: OnWay) => {
    const [x, y] = stage.spot([...at]);
    const place = { x, y, cos: Math.cos(angle), sin: Math.sin(angle) };
    const { half, from, to } = BAND;
    const long = (to - from) / 2;
    block(stage, place, [-long, long], [-half, half], PLAYERS, Math.sin(stage.time * 2.5) * 0.6);
  };
  const drawImages = (
    stage: Stage,
    route: StreetRoute,
    progress: number,
    { night, weather: { cover } }: FestiveFrame,
  ) => {
    const last = lastOf(route);
    return imagesOf(route, progress).map(({ at, angle, sides, past }, n) => {
      const { along, aside, turned } = past ? STILL : shoved(stage.time, n, cover);
      const [x0, y0] = stage.spot([...at]);
      const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
      const [x, y] = [x0 + cos * along - sin * aside, y0 + sin * along + cos * aside];
      shine(stage, x, y, night);
      if (!past) climbers(stage, x, y, { angle, sides }, n, cover);
      image(stage, n === last ? 'gold' : 'silver', x, y, angle + turned, cover);
      chain(stage, x0, y0, { angle, sides }, cover);
      return { x, y };
    });
  };

  return {
    stands: true,
    on: ({ event, zoom }) => !!event && zoom >= FROM_ZOOM,
    draw(stage, frame) {
      const { event, night, time, weather, wind } = frame;
      const { cover, gale } = weather;
      const { route, progress } = event!;
      sets = sets.filter(({ from, reach, speed, lasts }) => time - from < reach / speed + lasts);
      throws = throws.filter((one) => !throwIsOver(one, time));
      let sights = sightsOf(frame).map((at) => {
        const [x, y] = stage.spot([...at]);
        return { x, y };
      });
      const look: Partial<CrowdLook> = {};
      seen = [];
      if (route.kind === 'procession') {
        sights = drawImages(stage, route, progress, frame);
        const band = bandOf(route, progress);
        if (band) drawBand(stage, band);
        const { head } = formationLayout(route);
        Object.assign(look, { walked: head(progress), pushed: shoved(time, 0, cover).along });
        if (sights.some(({ x, y }) => stage.sees(x, y, 2))) seen.push('street-image');
      } else if (route.kind === 'mass') {
        const altar = altarOf(route);
        const outside = !!route.site.altar;
        altarScene(stage, altar, progress, night, { outside, follows: !!route.follows }, weather); // prettier-ignore
        look.clear = keepsFree(stage, altar, outside);
        // Those at the back come closer, and get under the umbrellas of others.
        const far = Math.min(staysTo(route, progress), cover ? route.site.radius_m * (1 - CLOSER * cover) : Infinity); // prettier-ignore
        const [cx, cy] = stage.spot(frontOf(route));
        if (far < Infinity) look.within = { x: cx, y: cy, far };
        const [x, y] = stage.spot([...altar.at]);
        if (outside && stage.sees(x, y, 4)) seen.push('street-altar');
        if (outside && cover > 0.5 && stage.sees(x, y, 4)) seen.push('tents');
      }
      const waves = wavesOn(stage, frame, sights);
      const candles = night > DUSK ? held(route, progress) : 0;
      crowd.draw(stage, frame, { mood: route.kind, sights, waves, candles, ...look });
      if (crowd.drawn) seen.push('street-crowd');
      if (crowd.covered > UMBRELLAS) seen.push('umbrellas');
      if (crowd.drawn && candles) seen.push('street-candles');
      if (crowd.drawn && waves.some(({ does, from }) => does === 'kerchief' && time >= from))
        seen.push('street-kerchiefs');
      const [east, south] = wind.dir.map((way) => way * CARRIES * wind.strength * gale) as [number, number]; // prettier-ignore
      for (const one of throws) petalsOf(stage, one, { rain: cover, east, south });
      if (throws.length) seen.push('street-petals');
    },
    draws({ kind, glyph, vehicle, aboard, eventRole, lng, lat }, { event }) {
      const of = event?.route.kind;
      // One of the crowd in the thick of it: those who play, march or paddle are not.
      const plain = kind === 'person' && !glyph && !vehicle && !aboard;
      if (of === 'procession') return plain || isImage({ glyph }) || glyph === ProcessionGlyph.flag;
      if (event?.route.kind !== 'mass') return of === 'fluvial' && plain;
      if (eventRole === 'altar') return true;
      // Whoever walks home by now is out of the crowd, and seen on the way.
      const far = plain ? staysTo(event.route, event.progress) : 0;
      if (far === Infinity || !plain) return plain;
      const { east, south } = between(frontOf(event.route), [lng, lat]);
      return Math.hypot(east, south) <= far;
    },
    fills: true,
    tap(click, frame) {
      const { event, time, night } = frame;
      if (!event) return undefined;
      const { at } = click;
      const { route } = event;
      const set = (does: Wave['does']) => {
        sets.push({ at, from: time, does, ...(does === 'candle' ? LIGHT : CHEER) });
        if (sets.length > 8) sets.shift();
      };
      if (route.kind === 'procession') {
        const hit = imagesOf(route, event.progress).find((one) => {
          const { east, south } = between(at, one.at);
          return Math.hypot(east, south) < ON_IMAGE + 0.6 * metersOf(frame);
        });
        if (hit) {
          sets.push({ at: hit.at, from: time, does: 'kerchief', ...CHEER, reach: 80 });
          throws.push({ at: hit.at, from: time, own: ++own });
          // Where it stands up they are farther up and down the street, so no bubble is in front of it.
          const [cos, sin] = [Math.cos(hit.angle), Math.sin(hit.angle)];
          const off = (along: number, east: number, south: number) =>
            frame.stands ? { east: along * cos, south: along * sin } : { east, south };
          voices.answer(hit.at, time, [
            { says: { topic: 'procession' }, ...off(14, 0, -6) },
            { says: { mood: 'moved' }, after: 0.7, ...off(-14, -9, 5) },
            { says: { topic: 'procession' }, after: 1.4, ...off(21, 10, 8) },
          ]);
          return 'street-viva';
        }
      }
      if (click.crowd || click.stands || click.agent?.event) {
        const lights = route.kind === 'mass' && night > DUSK;
        set(lights ? 'candle' : 'kerchief');
        voices.answer(at, time, [
          { says: { mood: lights ? 'candle' : 'wave' } },
          { says: { topic: route.kind }, after: 0.8, east: 8, south: -4 },
        ]);
        return lights ? 'street-candles' : 'street-wave';
      }
      if (route.kind === 'procession' && click.ground === 'building') {
        const way = wayOf(route);
        const { s, off } = way.nearest(at);
        if (Math.abs(off) > ROOFS) return undefined;
        throws.push({ at, from: time, own: ++own, to: between(at, way.after(s).at) });
        if (throws.length > 8) throws.shift();
        voices.answer(at, time, [{ says: { topic: 'procession' } }]);
        voices.answer(way.after(s).at, time, [{ says: { mood: 'love' }, after: 2.2 }]);
        return 'street-petals';
      }
      return undefined;
    },
    sounds({ event, time, weather: { cover, gale } }) {
      if (!event) return [];
      // Fewer handkerchiefs, and a band that plays through plastic and rain.
      const [waved, played] = [1 - 0.5 * cover, 1 - 0.3 * cover - 0.25 * gale];
      const { route, progress } = event;
      if (route.kind === 'mass') {
        const [lng, lat] = altarOf(route).at;
        const id = Math.floor(time / FAREWELL);
        if (progress < BELLS.opens) return [{ of: 'street-peal', lng, lat }];
        const rung = MASS.bells.filter((from) => progress >= from).length;
        if (rung !== altar.rung) altar = { rung, from: time };
        if (MASS.bells.some((from) => during(progress, [from, from + RINGS])))
          return [{ of: 'street-altar', lng, lat, id: rung, age: time - altar.from }];
        return allWave(progress)
          ? [{ of: 'street-kerchiefs', lng, lat, id, age: time - id * FAREWELL, level: waved }]
          : [];
      }
      if (route.kind !== 'procession') return [];
      const heard: FestiveSound[] = [];
      const band = bandOf(route, progress);
      if (band) heard.push({ of: 'street-hymn', lng: band.at[0], lat: band.at[1], level: played });
      const images = imagesOf(route, progress);
      const last = images.at(-1);
      if (!last) return heard;
      const { which: id, from } = passing(time, images.length - 1);
      const [lng, lat] = last.at;
      heard.push({ of: 'street-kerchiefs', lng, lat, id, age: time - from, level: waved });
      // The church they are bound for rings as soon as it can see them, until all are there.
      const { length, after } = wayOf(route);
      const level = ease(BELLS.from, BELLS.all, length - last.s);
      const [east, north] = after(length).at;
      if (level > 0 && last.past < BELLS.rings)
        heard.push({ of: 'street-peal', lng: east, lat: north, level });
      return heard;
    },
    bubbles(frame) {
      const route = frame.event?.route;
      return voices.now(frame, route?.kind === 'mass' ? [altarOf(route).at] : sightsOf(frame));
    },
    seen: () => seen,
    clear() {
      crowd.clear();
      voices.clear();
      [sets, throws, seen] = [[], [], []];
    },
  };
}

/** The share of them that has a candle in the dark. */
function held(route: ProcessionRoute, progress: number) {
  if (route.kind !== 'procession') return CANDLES[route.kind];
  const left = wayOf(route).length - (imagesOf(route, progress)[lastOf(route)]?.s ?? 0);
  const near = ease(WELCOME.from, WELCOME.from / 2, left);
  return CANDLES.procession + (WELCOME.candles - CANDLES.procession) * near;
}
/** Which of the images is the last one: the one most have come for. */
const lastOf = (route: StreetRoute) => formationLayout(route).actors.filter(isImage).length - 1;
/** Where the band behind that is, if it is on the way. */
const bandOf = (route: StreetRoute, progress: number): OnWay | undefined => {
  const last = imagesOf(route, progress)[lastOf(route)];
  const s = last ? last.s - (BAND.from + BAND.to) / 2 : 0;
  return s > 0 ? wayOf(route).after(s) : undefined;
};
const isImage = ({ glyph }: { glyph?: string | undefined }) => glyph === ProcessionGlyph.andas;
/** How much of the ground a character covers at a zoom, m, near enough. */
const metersOf = ({ zoom }: FestiveFrame) => (7 * 78_000) / 2 ** zoom;
