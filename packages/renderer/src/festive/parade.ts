/**
 * A parade as it is seen from above: contingents in step, bands and majorettes, flags, floats, and
 * the street kept free for them. Where each of them is comes from the formation that the simulation
 * has too (life/formation-layout.ts); those of its bands and colors whom it simulates are drawn here.
 */
import type { StreetRoute } from '@atlas/shared';
import { formationLayout } from '../life/formation-layout';
import { band, FANFARE } from './parade/band';
import { banner, DIP, guard } from './parade/flags';
import { float } from './parade/floats';
import { contingent, OFFICER, SALUTE } from './parade/ranks';
import { confetti, isOver, lane, stand, strings, type Burst, type Cheer } from './parade/street';
import { Talk } from './parade/talk';
import { lineOf, tracker } from './parade/track';
import { nearest, placeOn, viewOn } from './parade/where';
import type { FestiveFrame, FestiveSound, Festivity } from './types';

export type ParadeSound = 'parade-cadence' | 'parade-flags' | 'parade-whistle';
/** A band strikes up, a contingent salutes, the flags dip, a float throws flowers, the crowd cheers. */
export type ParadeTap =
  'parade-fanfare' | 'parade-salute' | 'parade-colors' | 'parade-flowers' | 'parade-cheer';
export type ParadeSeen =
  | 'parade-contingents'
  | 'parade-bands'
  | 'parade-colors'
  | 'parade-floats'
  | 'parade-spectators'
  | 'parade-stand';

/** From where on one can tell a contingent from the street. */
const FROM_ZOOM = 14.5;
/** How long a float throws its flowers, s. */
const FLOWERS = 4;
/** How far beside the road a click still means those who watch, m. */
const CROWD = 9;
/** One contingent in so many has drummers of its own. */
const DRUMMED = 3;
/** A drum major whistles about this often, s. */
const WHISTLES = 23;

type Part = 'band' | 'block' | 'colors' | 'float';

export function parade(): Festivity {
  const trackOf = tracker();
  let answers = new Map<string, number>();
  let cheers: Cheer[] = [];
  let shown = new Set<ParadeSeen>();
  const talk = new Talk();
  const of = ({ event }: FestiveFrame) =>
    event?.route.kind === 'parade' ? { ...event, route: event.route as StreetRoute } : undefined;

  /** How long ago a click was answered, s, while that goes on. */
  const ageOf = (part: Part, index: number, time: number, lasts: number) => {
    const from = answers.get(`${part}${index}`);
    return from === undefined || time - from > lasts ? undefined : time - from;
  };

  return {
    on: (frame) => !!of(frame) && frame.zoom >= FROM_ZOOM,
    draws: (agent, frame) => agent.eventGround === of(frame)?.route.id,

    draw(stage, frame) {
      const { route, progress } = of(frame)!;
      const { time, wind } = frame;
      const track = trackOf(stage, route);
      const { layout } = track;
      const head = layout.head(progress);
      cheers = cheers.filter((cheer) => !isOver(cheer, time));
      shown = new Set();
      const see = (name: ParadeSeen, seen: boolean) => seen && shown.add(name);

      see('parade-spectators', lane(track, cheers));
      // Under those who march, though it hangs over them: their ranks are what one is to see.
      strings(track, frame.fixtures);
      see('parade-stand', stand(track, head));
      const bursts: Burst[] = cheers.map(({ s, from }) => ({ s, reach: 20, thick: 0.16 * Math.max(0, 1 - (time - from) / 4) })); // prettier-ignore
      /** Only what is on the route, and not all of it far from here. */
      const marches = ({ back, length }: { back: number; length: number }) =>
        head - back + 8 > 0 && head - back - length < route.length_m;
      for (const flag of layout.flags)
        if (marches(flag))
          see('parade-colors', banner(track, flag, head - flag.back, ageOf('colors', 0, time, DIP.lasts))); // prettier-ignore
      for (const block of layout.blocks)
        if (marches(block))
          see('parade-contingents', contingent(track, block, head - block.back, ageOf('block', block.index, time, SALUTE.lasts))); // prettier-ignore
      for (const part of layout.floats) {
        if (!marches(part)) continue;
        const age = ageOf('float', part.index, time, FLOWERS);
        const petals = age === undefined ? 0 : 1 - age / FLOWERS;
        see('parade-floats', float(track, part, head - part.back, petals));
        bursts.push({ s: head - part.back - 4, reach: 9 + 9 * petals, thick: 0.05 + 0.3 * petals });
      }
      for (const part of layout.bands) {
        if (!marches(part)) continue;
        const age = ageOf('band', part.index, time, FANFARE.lasts);
        see('parade-bands', band(track, part, head - part.back, age));
        bursts.push({ s: head - part.back - part.length / 2, reach: 18, thick: 0.035 });
      }
      see('parade-colors', guard(track, head, wind, ageOf('colors', 0, time, DIP.lasts)));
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
        const played = layout.bands.find((part) => within(part));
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
        const thrown = layout.floats.find((part) => within(part));
        if (thrown) {
          answer('float', thrown.index);
          talk.say(at, time, { mood: 'wave' });
          talk.say(beside(), time + 0.9, { mood: 'love' });
          return 'parade-flowers';
        }
        // Its officer and guidon go before it.
        const told = layout.blocks.find((block) => within(block, 7));
        if (told) {
          answer('block', told.index);
          talk.say(placeOn(route, front - told.back + OFFICER), time, { topic: 'salute' });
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
      const { bands, blocks, flags, head } = formationLayout(route);
      const front = head(progress);
      const line = lineOf(route);
      const end = line.along.at(-1)!;
      const out: FestiveSound[] = [];
      const add = (of: ParadeSound, back: number, more: Partial<FestiveSound> = {}) => {
        const s = front - back;
        if (s < 0 || s > end) return;
        const [lng, lat] = placeOn(route, s);
        out.push({ of, lng, lat, ...more });
      };
      // A contingent's own drummers: the nearest here, or there would be too many to tell of.
      const drums = blocks.filter(
        ({ index, back }) => index % DRUMMED === 1 && front > back && front - back < end,
      );
      const near = viewOn(route, frame.bounds).s;
      const far = ({ back }: { back: number }) => Math.abs(front - back - near);
      const drummed = drums.sort((a, b) => far(a) - far(b))[0];
      if (drummed) add('parade-cadence', drummed.back);
      for (const { back, index } of bands) {
        const turn = frame.time / WHISTLES + index * 0.37;
        const id = Math.floor(turn) * 16 + index;
        add('parade-whistle', back, { id, age: (turn % 1) * WHISTLES });
      }
      add('parade-flags', flags[0] ? flags[0].back : 0);
      return out;
    },

    bubbles(frame) {
      const event = of(frame);
      if (!event) return [];
      const { head, tail } = formationLayout(event.route);
      const front = head(event.progress);
      return talk.bubbles(frame, event.route, front, front - tail);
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
