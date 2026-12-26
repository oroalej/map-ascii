/**
 * What an oval is for on a day without a meet (SPEC.md §4): people of the neighborhood jog round it
 * at dawn, classes have their lessons there in the morning, and in the afternoon two teams play
 * football. At which ovals and hours is the city's (atlas/gatherings.ts); the track itself is there
 * all day (gatherings/). Rain sends one after another home, and a storm all of them.
 */
import type { RuntimeVenue } from '@atlas/shared';
import { frameAt, outOf, ovalOf, type Frame, type Oval } from '../gatherings/oval';
import { sample } from '../life/random';
import type { VisibleAgent } from '../life/simulate';
import { isGone, isMark } from '../scenes/people';
import { clamp, On, type Ink, type Stage } from '../scenes/stage';
import { lngLatOf, metersOf } from '../yards';
import type { FestiveBubble } from './bubbles';
import { drawOne } from './meet/field';
import { ballAt, GOAL, goalAt, kickAt, pitchOf, playersAt, type Pitch } from './practice/game';
import { trainsAt, type Trains } from './practice/hours';
import { joggersOf, type Jogger } from './practice/joggers';
import {
  drawLesson,
  drawPatintero,
  isClassAt,
  lapFrom,
  lessonAt,
  sinceDrills,
  type Lap,
} from './practice/lesson';
import { PUPIL_HAIR } from './pupils';
import type { FestiveFrame, FestiveSound, Festivity, LngLat } from './types';

export type PracticeSound =
  'practice-steps' | 'practice-lesson' | 'practice-whistle' | 'practice-kick' | 'practice-goal';
/** Whoever jogs waves; a class jumps and yells; those who watch a game cheer. */
export type PracticeTap = 'practice-wave' | 'practice-class' | 'practice-game';
export type PracticeSeen = 'practice-joggers' | 'practice-class' | 'practice-game';

const FROM_ZOOM = 16.4;
/** How long an answer to a click lasts, s, how near to somebody it has to be and how far it carries, m. */
const ANSWERS = { lasts: 3.6, near: 6, reach: 14 } as const;
/** How far round the middle of a court a click is for those who play there, m. */
const COURT_REACH = 11;
/** How often somebody speaks up by themselves, s, and for how long. */
const SPEAKS = 8,
  SAYS = 3.4;
/** From so much rain on, 0-1, a class stays in and nobody plays. */
const WET = { lesson: 0.35, game: 0.75 } as const;
/** How long everybody is glad about a goal, s. */
const JOY = 3.6;

const SHIRTS: readonly Ink[] = [0xff7a5a, 0x7fd0ff, 0xffe066, 0xf4f6fa, 0xb6f07a, 0xff9ad0];
const SHORTS: readonly Ink[] = [0x5a6484, 0x8088a8, 0x4e8f8a];
const HAIR: readonly Ink[] = [0x9a7c68, 0x86665a, 0xc8c4c0];
const SIDES: readonly Ink[] = [0xff5a4e, 0x5a9cff];
const KEEPERS: readonly Ink[] = [0xffd93c, 0x8cf08c];
const BALL: Ink = 0xffffff;
const POSTS: Ink = 0xe8e4d4;

type Answer = { kind: PracticeTap; at: LngLat; from: number; turn: number };
type Place = {
  venue: RuntimeVenue;
  oval: Oval;
  pitch: Pitch;
  local: Frame;
  field: Frame;
  /** Where a class has its rows, m along the field, and another its court, if there is room. */
  rows: number;
  court: number | undefined;
  lap: Lap;
};

export function practice(): Festivity {
  let answers: Answer[] = [];
  let turns = 0;
  let shown = new Set<PracticeSeen>();
  let known: Place | undefined;
  /** Who jogs in this picture, m of the venue. */
  const joggers: Jogger[] = [];
  let jogged: [Place, time: number, minutes: number, rain: number] | undefined;

  const placeOf = (venue: RuntimeVenue): Place => {
    if (known?.venue !== venue) {
      const local = frameAt([0, 0], venue.track.bearing);
      const [x, y] = metersOf({ at: venue.track.center }, venue.field.center);
      const oval = ovalOf(venue.track);
      const pitch = pitchOf(venue.field);
      const third = pitch.long >= 60 ? 0.24 * pitch.long : undefined;
      const rows = third ? -third : 0;
      known = {
        ...{ venue, oval, pitch, rows, court: third },
        lap: lapFrom(oval, local.back(x, y)[1] + rows),
        // Meters east and south of the middle of the track.
        local,
        field: frameAt([x, y], venue.track.bearing),
      };
    }
    return known;
  };
  const NOTHING: Trains = { joggers: false, classes: false, games: false };
  /** What is on, in the weather that there is. */
  const trains = ({ gathering, zoom, minutes, weather }: FestiveFrame): Trains => {
    const now = gathering?.practice;
    if (!now || zoom < FROM_ZOOM || weather.gale > 0.4) return NOTHING;
    const on = trainsAt(now.venue.practice, minutes, now.school);
    const games = on.games && weather.rain < WET.game;
    return {
      joggers: on.joggers,
      classes: on.classes && !games && weather.rain < WET.lesson,
      games,
    };
  };
  const place = ({ gathering }: FestiveFrame) => placeOf(gathering!.practice!.venue);
  const lngLat = ({ venue }: Place, at: readonly [number, number]) =>
    lngLatOf({ at: venue.track.center }, at);
  const jogging = (frame: FestiveFrame) => {
    const here = place(frame);
    const { time, minutes, weather } = frame;
    // Time stands still while somebody is looked at, but the view may move on.
    const [at, was, minute, wet] = jogged ?? [];
    if (at !== here || was !== time || minute !== minutes || wet !== weather.rain) {
      jogged = [here, time, minutes, weather.rain];
      joggers.length = 0;
      const { oval, venue } = here;
      joggersOf(oval, venue.practice!.joggers!, { time, minutes, rain: weather.rain }, (one) => joggers.push(one)); // prettier-ignore
    }
    return joggers;
  };
  /** The one nearest to a place, m of the venue, and how far off. */
  const nearest = (all: readonly Jogger[], x: number, y: number) => {
    let best: Jogger | undefined;
    let far = Infinity;
    for (const one of all) {
      const d = Math.hypot(one.x - x, one.y - y);
      if (d < far) [best, far] = [one, d];
    }
    return { best, far };
  };
  const back = (at: Place, lngLatAt: LngLat): [number, number] =>
    at.local.back(...(metersOf({ at: at.venue.track.center }, lngLatAt) as [number, number]));

  function drawGame(stage: Stage, frame: FestiveFrame, { pitch, venue }: Place) {
    const middle = stage.spot(venue.field.center);
    if (!stage.sees(...middle, pitch.long)) return;
    shown.add('practice-game');
    const field = frameAt(middle, venue.track.bearing);
    const { time } = frame;
    for (const end of [-1, 1]) {
      const y = (end * pitch.long) / 2;
      stage.line(field.out(-GOAL, y), field.out(GOAL, y), POSTS, { glyph: '#', on: On.land });
    }
    const goal = goalAt(time);
    const joy = goal && goal.age < JOY ? goal : undefined;
    const cheered = answers.some(({ kind }) => kind === 'practice-game');
    const ball = ballAt(pitch, time);
    for (const { n, x, y, vx, vy } of playersAt(pitch, time)) {
      const team = n & 1;
      const speed = Math.hypot(vx, vy);
      const [px, py] = field.out(x, y);
      const angle = speed > 0.5 ? Math.atan2(vy, vx) : Math.atan2(ball.y - y, ball.x - x);
      const coat = n < 2 ? KEEPERS[team]! : SIDES[team]!;
      const glad = joy?.team === team && ((stage.beat(4) + n) & 1) === 0;
      const step = speed > 0.5 ? (stage.beat(speed > 2.5 ? 8 : 4) + n) & 3 : undefined;
      drawOne(stage, [coat, 0xe4e8f2, PUPIL_HAIR[n % 3]!], px, py, angle + field.turn, { step, up: glad, grass: true }); // prettier-ignore
    }
    // Whoever watches, along one side.
    const out = pitch.wide / 2 + 2.5;
    const all = pitch.each + 2;
    for (let i = 0; i < all; i++) {
      const own = sample(i, 1, 771);
      if (own < frame.weather.rain) continue;
      const [px, py] = field.out(out + 0.8 * sample(i, 2, 771), ((i + 0.2 + 0.6 * own) / all - 0.5) * 0.7 * pitch.long); // prettier-ignore
      const up = (!!joy || cheered) && stage.beat(4, own) % 2 === 0;
      drawOne(stage, [SHIRTS[i % SHIRTS.length]!, SHORTS[i % 3]!, HAIR[i % 2]!], px, py, field.turn + Math.PI, { up, grass: true }); // prettier-ignore
    }
    const [bx, by] = field.out(ball.x, ball.y);
    stage.mark(bx, by, isMark(stage) ? '*' : 'o', BALL, On.land);
  }

  // Whoever strolls over the field would walk through the rows or the game.
  const takes = ({ kind, vehicle, lng, lat }: VisibleAgent, frame: FestiveFrame) => {
    if (kind !== 'person' || vehicle) return false;
    const { classes, games } = trains(frame);
    if (!classes && !games) return false;
    const here = place(frame);
    const [x, y] = back(here, [lng, lat]);
    return outOf(here.oval, x, y) < here.oval.radius;
  };

  return {
    stands: true,
    anyone: true,
    on(frame) {
      const { joggers: jogs, classes, games } = trains(frame);
      return jogs || classes || games;
    },
    draws: takes,

    draw(stage, frame) {
      shown = new Set();
      answers = answers.filter(({ from }) => frame.time - from < ANSWERS.lasts);
      const on = trains(frame);
      const here = place(frame);
      const { venue, oval } = here;
      const middle = stage.spot(venue.track.center);
      if (isGone(stage) || !stage.sees(...middle, oval.half + oval.radius + 5)) return;
      const local = frameAt(middle, venue.track.bearing);
      const jumps = answers.some(({ kind }) => kind === 'practice-class');
      if (on.classes) {
        const field = frameAt(stage.spot(venue.field.center), venue.track.bearing);
        const { rows, court, lap } = here;
        const { time, weather } = frame;
        const stays = weather.rain;
        const stands = drawLesson(stage, local, oval, lap, field.out(0, rows), {
          time,
          jumps,
          stays,
        });
        const plays =
          court !== undefined && drawPatintero(stage, field.out(0, court), { time, jumps });
        if (stands || plays) shown.add('practice-class');
      }
      if (on.games) drawGame(stage, frame, here);
      if (!on.joggers) return;
      const waved = answers.find(({ kind }) => kind === 'practice-wave');
      const [wx, wy] = waved ? back(here, waved.at) : [0, 0];
      for (const { n, x, y, angle, step } of jogging(frame)) {
        const [px, py] = local.out(x, y);
        if (!stage.sees(px, py, 4)) continue;
        shown.add('practice-joggers');
        const up = !!waved && Math.hypot(x - wx, y - wy) < ANSWERS.reach;
        const wears = [SHIRTS[(n * 5 + 1) % SHIRTS.length]!, SHORTS[n % 3]!, HAIR[n % 3]!] as const;
        drawOne(stage, wears, px, py, angle + local.turn, { step, up });
      }
    },

    tap({ at, agent, ground, stands }, frame) {
      const on = trains(frame);
      if (on === NOTHING) return undefined;
      if (ground === 'crown' && !stands) return undefined;
      // Whoever only passes by answers for themselves.
      if (agent && !takes(agent, frame)) return undefined;
      const here = place(frame);
      const [x, y] = back(here, at);
      const say = (kind: PracticeTap) => {
        answers = [{ kind, at, from: frame.time, turn: turns++ }];
        return kind;
      };
      if (on.joggers && nearest(jogging(frame), x, y).far < ANSWERS.near) return say('practice-wave'); // prettier-ignore
      const { pitch, field, venue } = here;
      const [fx, fy] = field.back(
        ...(metersOf({ at: venue.track.center }, at) as [number, number]),
      );
      const inside = Math.abs(fx) < pitch.wide / 2 + 5 && Math.abs(fy) < pitch.long / 2 + 3;
      if (on.games) return inside ? say('practice-game') : undefined;
      if (!on.classes) return undefined;
      const { oval, lap, rows, court } = here;
      const lesson = lessonAt(lap, frame.time);
      const plays = court !== undefined && Math.hypot(fx, fy - court) < COURT_REACH;
      const middle = here.local.back(...here.field.out(0, 0))[1];
      return plays || isClassAt(oval, lap, lesson, middle + rows, x, y, ANSWERS.near) ? say('practice-class') : undefined; // prettier-ignore
    },

    sounds(frame) {
      const on = trains(frame);
      if (on === NOTHING) return [];
      const here = place(frame);
      const out: FestiveSound[] = [];
      const { time, bounds, weather } = frame;
      const [lng, lat] = here.venue.field.center;
      const calm = 1 - 0.5 * weather.rain;
      if (on.joggers) {
        // Whoever is nearest to the middle of the screen is heard as they pass.
        const middle: LngLat = [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2];
        const { best, far } = nearest(jogging(frame), ...back(here, middle));
        if (best) {
          const [px, py] = lngLat(here, here.local.out(best.x, best.y));
          out.push({ of: 'practice-steps', lng: px, lat: py, level: calm * clamp(1.2 - far / 60, 0.2, 1) }); // prettier-ignore
        }
      }
      if (on.classes) {
        const lesson = lessonAt(here.lap, time);
        const { n, drill } = lesson;
        const since = sinceDrills(lesson);
        out.push({ of: 'practice-lesson', lng, lat, level: calm * (drill ? 0.6 : 1) });
        // One for each exercise, and one to run.
        if (drill && drill.age < 2) out.push({ of: 'practice-whistle', lng, lat, id: 16 * n + drill.n, age: drill.age }); // prettier-ignore
        else if (since >= 0 && since < 2) out.push({ of: 'practice-whistle', lng, lat, id: 16 * n + 15, age: since }); // prettier-ignore
      }
      if (on.games) {
        out.push({ of: 'practice-lesson', lng, lat, level: 0.6 * calm });
        const kick = kickAt(time);
        const { x, y } = ballAt(here.pitch, time - kick.age);
        const [px, py] = lngLat(here, here.field.out(x, y));
        if (kick.isPlayed && kick.age < 1) out.push({ of: 'practice-kick', lng: px, lat: py, id: kick.n, age: kick.age }); // prettier-ignore
        const goal = goalAt(time);
        if (goal && goal.age < 2) out.push({ of: 'practice-goal', lng, lat, id: goal.move, age: goal.age }); // prettier-ignore
      }
      return out;
    },

    bubbles(frame) {
      const on = trains(frame);
      if (on === NOTHING) return [];
      const here = place(frame);
      const { time, weather } = frame;
      const out: FestiveBubble[] = answers.map(({ kind, at, turn }) => {
        const id = `practice/${turn}`;
        if (kind === 'practice-wave') return turn & 1 ? { id, at, topic: 'track-jog', turn } : { id, at, mood: 'wave' }; // prettier-ignore
        if (kind === 'practice-class') return turn & 1 ? { id, at, topic: 'track-class', turn } : { id, at, mood: 'playful' }; // prettier-ignore
        return turn & 1 ? { id, at, topic: 'track-game', turn } : { id, at, mood: 'cheers' };
      });
      if (out.length) return out;
      const ground = (x: number, y: number) => lngLat(here, here.field.out(x, y));
      if (on.games) {
        const goal = goalAt(time);
        if (goal && goal.age < JOY) {
          const { x, y } = ballAt(here.pitch, time - goal.age);
          return [{ id: `practice/goal/${goal.move}`, at: ground(x, 0.8 * y), topic: 'track-goal', turn: goal.move }]; // prettier-ignore
        }
      }
      const turn = Math.floor(time / SPEAKS);
      if (time % SPEAKS > SAYS) return out;
      const own = sample(turn & 0xffff, 3, 771);
      const by = { id: `practice/by-itself/${turn}`, own: true };
      if (on.joggers) {
        const all = jogging(frame);
        const one = all[Math.floor(own * all.length)];
        if (!one) return out;
        // Their words go along with them.
        const at = lngLat(here, here.local.out(one.x, one.y));
        const mood = weather.rain > 0.1 ? 'rained' : own < 0.4 ? 'tired' : own < 0.7 ? 'cool' : 'sunrise'; // prettier-ignore
        return [turn % 3 ? { ...by, at, mood } : { ...by, at, topic: 'track-jog', turn }];
      }
      if (on.classes) {
        const { rows, court, lap } = here;
        const { drill } = lessonAt(lap, time);
        if (turn & 1 && court !== undefined) return [{ ...by, at: ground(0, court), mood: own < 0.5 ? 'laugh' : 'playful' }]; // prettier-ignore
        if (!drill) return out;
        return [turn % 4 ? { ...by, at: ground(0, rows), mood: own < 0.5 ? 'tired' : 'hot' } : { ...by, at: ground(0, rows), topic: 'track-class', turn }]; // prettier-ignore
      }
      if (on.games) {
        const { x, y } = ballAt(here.pitch, turn * SPEAKS);
        return [turn & 1 ? { ...by, at: ground(x, y), topic: 'track-game', turn } : { ...by, at: ground(x, y), mood: own < 0.5 ? 'playful' : 'tired' }]; // prettier-ignore
      }
      return out;
    },

    seen: () => [...shown],
    clear() {
      answers = [];
      jogged = undefined;
    },
  };
}
