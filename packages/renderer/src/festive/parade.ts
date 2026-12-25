/**
 * A parade as it is seen from above: school after school with its officers,
 * majorettes, band and platoons, the colors ahead of them, and the street kept free for all of them. Where each of them is comes from the formation that the simulation
 * has too (life/formation-layout.ts); those of its bands and colors whom it simulates are drawn here.
 */
import type { StreetRoute } from '@atlas/shared';
import { formationLayout } from '../life/formation-layout';
import { PROCESSION } from '../life/procession';
import { band, FANFARE, FLIGHT } from './parade/band';
import { banner, DIP, guard } from './parade/flags';
import { EYES, LEADER, officers, platoon, SALUTE } from './parade/ranks';
import { confetti, isOver, lane, stand, type Burst, type Cheer } from './parade/street';
import { Talk } from './parade/talk';
import { lineOf, tracker } from './parade/track';
import { nearest, placeOn, viewOn } from './parade/where';
import { isYoung } from './parade/schools';
import { BATONS, whistleOf } from './parade/whistle';
import type { FestiveBubble } from './bubbles';
import type { FestiveFrame, FestiveSound, Festivity } from './types';
import type { WeatherSeen } from './weather';

export type ParadeSound =
  'parade-cadence' | 'parade-flags' | 'parade-whistle' | 'parade-batons' | 'parade-eyes';
/** A band strikes up, a contingent salutes, the flags dip, the crowd cheers. */
export type ParadeTap = 'parade-fanfare' | 'parade-salute' | 'parade-colors' | 'parade-cheer';
export type ParadeSeen =
  'parade-contingents' | 'parade-bands' | 'parade-colors' | 'parade-spectators' | 'parade-stand';

/** From where on one can tell a contingent from the street. */
const FROM_ZOOM = 14.5;
/** How far beside the road a click still means those who watch, m. */
const CROWD = 9;
/** So many drum majors, the nearest, are heard as they whistle. */
const WHISTLERS = 3;

type Part = 'band' | 'contingent' | 'colors';

/** How long the call at the stand shows, s, and what is felt as the batons are caught. */
const CALLS = 3.4,
  CATCHES = 3;
/** Whether a contingent has gone home by now, from a storm. */
const left = ({ event, weather }: FestiveFrame, index: number) =>
  weather.gale > 0.5 && isYoung(index, formationLayout(event!.route as StreetRoute).bands);
/** Whether the majorettes throw their batons at each whistle: only where one sees how high (festive/stand). */
const throwsThem = ({ stands, weather }: FestiveFrame) => stands && weather.cover < 0.5;
/** The contingent whose officers came last to the stand, where they call "eyes right" by themselves. */
function atStand({
  route,
  progress,
  replay,
}: {
  route: StreetRoute;
  progress: number;
  replay: boolean;
}) {
  const { contingents, stand, head } = formationLayout(route);
  // In a replay they go by so fast that one call would run into the next.
  if (!stand || replay) return undefined;
  const front = head(progress);
  const speed = (head(1) - head(0)) / (route.schedule.duration_min * 60);
  const past = ({ back }: { back: number }) => front - back - 4.4 - (stand.from + EYES.from);
  const last = contingents.filter((one) => past(one) >= 0).at(-1);
  if (!last) return undefined;
  return { id: last.index, s: front - last.back - 4.4, age: past(last) / speed };
}

/** Somebody at the rope is glad that the majorettes of a band have caught their batons, `far` m from `middle` at most. */
function caught(
  frame: FestiveFrame,
  route: StreetRoute,
  front: number,
  middle: number,
  far: number,
): FestiveBubble[] | undefined {
  for (const { back, index } of formationLayout(route).bands) {
    const s = front - back - 1.6;
    const { nth, age } = whistleOf(frame.time, index);
    const since = age - BATONS - FLIGHT;
    if (since < 0 || since > CATCHES || Math.abs(s - middle) > far || left(frame, index)) continue;
    const at = placeOn(route, s + 5, nearest(route, placeOn(route, s)).half + 2);
    const says = nth & 1 ? { mood: 'thumbs' as const } : { topic: 'parade' as const, turn: nth };
    return [{ id: `parade/caught/${index}/${nth}`, at, own: true, ...says }];
  }
  return undefined;
}

export function parade(): Festivity {
  const trackOf = tracker();
  let answers = new Map<string, number>();
  let cheers: Cheer[] = [];
  let shown = new Set<ParadeSeen | WeatherSeen>();
  const talk = new Talk();
  const of = ({ event }: FestiveFrame) =>
    event?.route.kind === 'parade' ? { ...event, route: event.route as StreetRoute } : undefined;

  /** How long ago a click was answered, s, while that goes on. */
  const ageOf = (part: Part, index: number, time: number, lasts: number) => {
    const from = answers.get(`${part}${index}`);
    return from === undefined || time - from > lasts ? undefined : time - from;
  };

  return {
    stands: true,
    on: (frame) => !!of(frame) && frame.zoom >= FROM_ZOOM,
    // But for what drives along with them.
    draws: ({ eventGround, vehicle }, frame) => !vehicle && eventGround === of(frame)?.route.id,

    draw(stage, frame) {
      const { route, progress } = of(frame)!;
      const { time, wind, weather } = frame;
      const track = trackOf(stage, route);
      const { layout } = track;
      const head = layout.head(progress);
      cheers = cheers.filter((cheer) => !isOver(cheer, time));
      shown = new Set();
      const see = (name: ParadeSeen, seen: boolean) => seen && shown.add(name);

      see('parade-spectators', lane(track, cheers, weather));
      see('parade-stand', stand(track, head, weather));
      if (weather.cover > 0.5 && shown.has('parade-stand')) shown.add('tents');
      // Nobody throws paper in the rain.
      const dry = 1 - weather.cover;
      const bursts: Burst[] = cheers.map(({ s, from }) => ({ s, reach: 20, thick: 0.16 * dry * Math.max(0, 1 - (time - from) / 4) })); // prettier-ignore
      /** Only what is on the route, and not all of it far from here. */
      const marches = ({ back, length }: { back: number; length: number }) =>
        head - back + 8 > 0 && head - back - length < route.length_m;
      for (const flag of layout.flags)
        if (marches(flag))
          see('parade-colors', banner(track, flag, head - flag.back, ageOf('colors', 0, time, DIP.lasts), weather)); // prettier-ignore
      const told = (index: number) => ageOf('contingent', index, time, SALUTE.lasts);
      for (const { back, length, index } of layout.contingents)
        if (marches({ back, length }))
          see(
            'parade-contingents',
            officers(track, index, head - back, told(index), weather, wind),
          );
      for (const block of layout.blocks)
        if (marches(block))
          see('parade-contingents', platoon(track, block, head - block.back, told(block.contingent), weather)); // prettier-ignore
      for (const part of layout.bands) {
        if (!marches(part)) continue;
        const age = ageOf('band', part.index, time, FANFARE.lasts);
        see('parade-bands', band(track, part, head - part.back, age, weather));
        bursts.push({ s: head - part.back - part.length / 2, reach: 18, thick: 0.02 * dry });
      }
      see('parade-colors', guard(track, head, wind, ageOf('colors', 0, time, DIP.lasts), weather));
      confetti(track, bursts, wind);
    },

    tap({ at, agent, ground }, frame) {
      const event = of(frame);
      if (!event || frame.zoom < FROM_ZOOM || (agent && !agent.eventGround)) return undefined;
      // A roof or a crown is what one sees there, and answers by itself.
      if (ground && ground !== 'grass') return undefined;
      const { route, progress } = event;
      const { time } = frame;
      const { s, off, half } = nearest(route, at);
      const layout = formationLayout(route);
      const front = layout.head(progress);
      const back = front - s;
      /** Whoever is at the rope across from it feels something too. */
      const beside = () => placeOn(route, s + 4, half + 2);
      const answer = (part: Part, index: number) => answers.set(`${part}${index}`, time);
      const within = (part: { back: number; length: number }, before = 1, after = 1) =>
        back > part.back - before && back < part.back + part.length + after;
      if (off < half) {
        const played = layout.bands.find((part) => within(part) && !left(frame, part.index));
        if (played) {
          answer('band', played.index);
          talk.say(at, time, { mood: 'music' });
          talk.say(beside(), time + 0.9, { topic: 'parade' });
          return 'parade-fanfare';
        }
        if (layout.flags.some((flag) => back > -5 && back < flag.back + flag.length + 1)) {
          answer('colors', 0);
          talk.say(beside(), time, { mood: 'moved' });
          return 'parade-colors';
        }
        const told = layout.contingents.find((part) => within(part, 2) && !left(frame, part.index));
        if (told) {
          answer('contingent', told.index);
          // Whoever leads those one clicked calls it.
          const led = layout.blocks.find((block) => within(block, PROCESSION.street.platoonGap, 0));
          const caller = led ? front - led.back + LEADER : front - told.back - 4.4;
          talk.say(placeOn(route, caller), time, { topic: 'salute' });
          return 'parade-salute';
        }
        return undefined;
      }
      if (off > half + CROWD) return undefined;
      cheers.push({ s, from: time });
      talk.say(at, time, { topic: 'parade' });
      talk.say(placeOn(route, s - 9, half + 2), time + 0.6, { mood: 'festive' });
      return 'parade-cheer';
    },

    sounds(frame) {
      const event = of(frame);
      if (!event) return [];
      const { route, progress } = event;
      const { bands, flags, head } = formationLayout(route);
      const front = head(progress);
      const line = lineOf(route);
      const end = line.along.at(-1)!;
      const out: FestiveSound[] = [];
      // Drums with rain on their skins, and voices that carry less far.
      const { cover, gale } = frame.weather;
      const level = 1 - 0.3 * cover - 0.2 * gale;
      const add = (of: ParadeSound, back: number, more: Partial<FestiveSound> = {}) => {
        const s = front - back;
        if (s < 0 || s > end) return;
        const [lng, lat] = placeOn(route, s);
        out.push({ of, lng, lat, ...more });
      };
      const near = viewOn(route, frame.bounds).s;
      const far = ({ back }: { back: number }) => Math.abs(front - back - near);
      const here = bands
        .filter(({ back, index }) => front > back && front - back < end && !left(frame, index))
        .sort((a, b) => far(a) - far(b));
      // The drums of the nearest band that does not play as an agent's: more would be a din.
      const drummed = here.find(({ simulated }) => !simulated);
      if (drummed) add('parade-cadence', drummed.back + drummed.length, { level });
      for (const { back, index } of here.slice(0, WHISTLERS)) {
        const { nth, age } = whistleOf(frame.time, index);
        const id = nth * 128 + index;
        add('parade-whistle', back + 9.6, { id, age, level });
        // A roll of the drums while the batons are in the air.
        if (throwsThem(frame) && age >= BATONS)
          add('parade-batons', back + 1.6, { id, age: age - BATONS, level });
      }
      const calls = atStand(event);
      const saluting = calls && !left(frame, calls.id) ? calls : undefined;
      if (saluting) add('parade-eyes', front - saluting.s, { ...saluting, level });
      // Wet flags hang, and hardly flap.
      add('parade-flags', flags[0] ? flags[0].back : 0, { level: 1 - 0.8 * cover * (1 - gale) });
      return out;
    },

    bubbles(frame) {
      const event = of(frame);
      if (!event) return [];
      const { route, progress } = event;
      const { head, tail } = formationLayout(route);
      const front = head(progress);
      const { reach, s: middle } = viewOn(route, frame.bounds);
      let out = talk.bubbles(frame, route, front, front - tail);
      // Whoever answers the visitor has the word first.
      if (throwsThem(frame) && out.every(({ own }) => own))
        out = caught(frame, route, front, middle, 0.8 * reach) ?? out;
      const saluting = atStand(event);
      if (!saluting || saluting.age > CALLS || left(frame, saluting.id)) return out;
      const { id, s } = saluting;
      if (Math.abs(s - middle) > reach) return out;
      return [
        { id: `parade/stand/${id}`, at: placeOn(route, s), topic: 'salute', turn: id },
        ...out,
      ];
    },

    seen: () => [...shown],
    clear() {
      talk.clear();
      answers = new Map();
      cheers = [];
      shown = new Set();
    },
  };
}
