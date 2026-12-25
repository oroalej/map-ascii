/** New Year's Eve and the first of January: what goes on in the sky and down in the streets. */
import type { Festivity, FestiveClick, FestiveFrame, LngLat } from './types';
import { isResidentialBuilding } from '../fireworks-sites';
import type { LifeTile } from '../life/simulate';
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import { doingsOf } from './new-year/clock';
import { crowds, isAmong, isInWay, rocketsOver } from './new-year/crowd';
import { Hearing } from './new-year/hearing';
import { groundOf, ontoStage, placeOf, type Ground } from './new-year/ground';
import { isStall, litter, stall } from './new-year/morning';
import { sitesOf, type Site } from './new-year/sites';
import { AMONG, drawFlying, lightsOf, Sky } from './new-year/sky';
import { family, isOut, ROCKETS_TO, rocketsOf, STREETS_TO, type Scene } from './new-year/street';
import { talk } from './new-year/talk';
import { Visitor, type Lit } from './new-year/visitor';
import { Wash } from './new-year/wash';
import type { WeatherSeen } from './weather';

export type { NewYearSound } from './new-year/hearing';
/** Something was lit on the ground, horns were blown, or a house beat its pots. */
export type NewYearTap = `new-year-${Lit | 'horns' | 'pots'}`;
export type NewYearSeen =
  `new-year-${'fires' | 'string' | 'horns' | 'fruits' | 'stalls' | 'sweepers'}`;

/** From farther up a burst is a character or two, and the fireworks of the season do (fireworks-pass.ts). */
const FROM_ZOOM = 13.5;
/** A family this near to a click was meant, m; and a street this near says which way it runs. */
const MEANT = 5,
  BY_STREET = 40;
/** How far off the screen a place still shows something on it, m. */
const PAST = 40;
/** How much darker the map is under a sky full of fireworks: among people, and from over the town. */
const DIMS = [0.42, 0.21] as const;
/** From where on one can tell them. */
const CLOSE = { fires: 15.6, horns: 18.6, fruits: 17.5 } as const;
/** What share of the time goes to looking for more of them, and how long a picture may at most, ms. */
const SEARCH = 0.036,
  LONGEST = 15;

export function newYear(): Festivity {
  const sky = new Sky();
  const wash = new Wash();
  const visitor = new Visitor();
  const hearing = new Hearing();
  let near: Site[] = [];
  let viewed = '';
  let looked = 0;

  /** The places in view; those of tiles that have just come are found over the next few pictures. */
  const gather = (frame: FestiveFrame, { left, top, right, bottom, meters }: Ground) => {
    const past = PAST / meters;
    // Where pictures are few, each looks for longer.
    const now = performance.now();
    const late = now + Math.min(LONGEST, Math.max(3, (now - looked) * SEARCH));
    looked = now;
    // From the middle of the view outward.
    const off = ({ tile }: LifeTile) => {
      const [x, y] = placeOf(tileToLngLat(tile, { x: EXTENT / 2, y: EXTENT / 2 }));
      return Math.hypot(x - (left + right) / 2, y - (top + bottom) / 2);
    };
    const all = [...frame.tiles].sort((a, b) => off(a) - off(b)).map((tile) => sitesOf(tile, late));
    // A view that holds still has the same ones.
    const view = [left, top, right, bottom, ...all.map(({ length }) => length)].join();
    if (view === viewed) return near;
    viewed = view;
    near = all.flatMap((sites) =>
      sites.filter(
        ({ x, y }) => x > left - past && x < right + past && y > top - past && y < bottom + past && !isInWay([x, y], frame, meters), // prettier-ignore
      ),
    );
    return near;
  };
  const nearest = (at: LngLat, frame: FestiveFrame, most: number, of = (_: Site) => true) => {
    const [x, y] = placeOf(at);
    let [found, best]: [Site | undefined, number] = [undefined, most / groundOf(frame).meters];
    for (const site of near) {
      const off = Math.hypot(site.x - x, site.y - y);
      if (off < best && of(site)) [found, best] = [site, off];
    }
    return found;
  };

  const inStreets = (scene: Scene, sites: readonly Site[]) => {
    const { doings } = scene;
    if (doings.scraps > 0) for (const site of sites) litter(scene, site);
    if (doings.stalls > 0.5) for (const site of sites) if (isStall(site)) stall(scene, site);
    if (doings.crowd > 0)
      for (const site of sites)
        if (isOut(site, doings) && !(doings.stalls > 0.5 && isStall(site))) family(scene, site);
    crowds(scene);
  };

  return {
    on: (frame) => frame.zoom >= FROM_ZOOM && !!doingsOf(frame),
    draw(stage, frame) {
      const doings = doingsOf(frame)!;
      const ground = groundOf(frame);
      const onto = ontoStage(stage, frame, ground);
      const called = visitor.called(frame, ground.meters);
      const sites = stage.wide < STREETS_TO ? gather(frame, ground) : [];
      const { time } = frame;
      const rockets = stage.wide < ROCKETS_TO ? [...rocketsOver(frame, doings.streets, ground.meters), ...sites.flatMap((site) => rocketsOf(site, doings, time))] : []; // prettier-ignore
      const shots = sky.shots(frame, doings, ground, stage, rockets, visitor.rockets(time));
      const flying = shots.map((shot) => {
        const [x, y] = onto(shot.x, shot.y);
        return { shot, x, y };
      });
      wash.lay(
        stage,
        DIMS[stage.wide < AMONG ? 0 : 1] * doings.sky * frame.night,
        lightsOf(stage, flying),
      );
      const scene: Scene = { stage, frame, doings, onto, called };
      inStreets(scene, sites);
      visitor.draw(scene, sites);
      drawFlying(stage, flying, frame.wind);
    },
    fills: true,
    tap(click, frame) {
      const { at, ground, lamp } = click;
      // A lamp keeps its switch.
      if (lamp) return undefined;
      const { time } = frame;
      const doings = doingsOf(frame)!;
      const out = (site: Site) => isOut(site, doings);
      const among = () =>
        nearest(at, frame, MEANT, out) || (doings.crowd > 0.1 && isAmong(at, frame, groundOf(frame).meters)); // prettier-ignore
      if (blows(click) || (isOpen(click, frame) && among())) {
        visitor.blow(at, time);
        return 'new-year-horns';
      }
      if (ground === 'building') {
        if (!isResidentialBuilding(click.feature?.kind)) return undefined;
        visitor.bang(at, time);
        return 'new-year-pots';
      }
      if (!isOpen(click, frame)) return undefined;
      return `new-year-${visitor.light(at, frame, nearest(at, frame, BY_STREET)?.along ?? 0)}`;
    },
    sounds: (frame) => hearing.sounds(frame, sky, visitor, near),
    bubbles: (frame) => talk(frame, doingsOf(frame)!, visitor, near),
    seen(frame) {
      const { zoom } = frame;
      const doings = doingsOf(frame);
      if (!doings || zoom < CLOSE.fires) return [];
      const seen: (NewYearSeen | WeatherSeen)[] = [];
      const lit = doings.streets > 0.05 && frame.night > 0.4;
      if (lit) seen.push('new-year-fires');
      if (lit || (doings.scraps > 0.2 && doings.swept < 1)) seen.push('new-year-string');
      if (zoom >= CLOSE.horns && doings.crowd > 0.1) seen.push('new-year-horns');
      if (zoom >= CLOSE.fruits && lit) seen.push('new-year-fruits');
      const gathers = frame.season?.revels?.gathers?.some(({ at }) => isWithin(at, frame));
      if (zoom >= CLOSE.fruits && doings.stalls > 0.5 && (gathers || near.some(isStall))) seen.push('new-year-stalls'); // prettier-ignore
      if (zoom >= CLOSE.fruits && doings.swept > 0 && doings.swept < 1 && doings.cover < 0.5) seen.push('new-year-sweepers'); // prettier-ignore
      if (doings.cover > 0.3) {
        if (zoom >= CLOSE.fruits && doings.crowd > 0.1) seen.push('umbrellas');
        if (seen.includes('new-year-stalls')) seen.push('tents');
      }
      return near.length || gathers ? seen : [];
    },
    clear() {
      visitor.clear();
      sky.clear();
    },
  };
}

const isWithin = ([lng, lat]: LngLat, { bounds: [west, south, east, north] }: FestiveFrame) =>
  lng > west && lng < east && lat > south && lat < north;
/** Whether somebody was clicked who has nothing else to say: anyone on foot but a vendor. */
const blows = ({ agent }: FestiveClick) => agent?.kind === 'person' && !agent.peddler && !agent.event && !agent.work; // prettier-ignore
/** Streets and what is open beside them; and grass in the dark, for by day chickens are fed there. */
const isOpen = ({ agent, crowd, placed, ground }: FestiveClick, { night }: FestiveFrame) =>
  !agent && !crowd && !placed && (ground === undefined || (ground === 'grass' && night > 0.5));
