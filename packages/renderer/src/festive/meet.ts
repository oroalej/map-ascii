/**
 * A sports meet at a city's oval (SPEC.md §4): a packed grandstand, a team of every school in its
 * color, and races one after another. On which days, and where, is the city's (atlas/gatherings.ts);
 * the track itself is there all year (gatherings/). A storm sends everybody home, and a downpour
 * stops the races.
 */
import type { MeetVenue } from '@atlas/shared';
import { frameAt, ovalOf, runs, laneOut, lapOf, standSide, type Frame, type Oval } from '../gatherings/oval'; // prettier-ignore
import { sample } from '../life/random';
import { alongside, isGone, isMark, roomOf } from '../scenes/people';
import { clamp, On, type Stage } from '../scenes/stage';
import { lngLatOf, metersOf } from '../yards';
import type { FestiveBubble } from './bubbles';
import { drawOfficials, drawOne, drawTeams, blockOf, teamAt, TEAMS } from './meet/field';
import { courseOf, finishOf, passing, raceAt, runnersOf, winnerOf, type Race, type Runner } from './meet/races'; // prettier-ignore
import { blockAt, drawCrowd } from './meet/stand';
import type { FestiveFrame, FestiveSound, Festivity, LngLat } from './types';
import type { WeatherSeen } from './weather';

export type MeetSound = 'meet-crowd' | 'meet-whistle' | 'meet-cheer';
/** The stand cheers for whoever runs, a wave goes through it, or a team jumps and yells. */
export type MeetTap = 'meet-cheer' | 'meet-wave' | 'meet-team';
export type MeetSeen = 'meet-crowd' | 'meet-teams' | 'meet-runners';

/** From where on its crowd can be told from the tiers it sits on. */
const FROM_ZOOM = 16;
/** How long an answer to a click lasts, s, how fast a wave goes through the stand, m/s, and how long a winner's school cheers. */
const ANSWERS = { lasts: 4, wave: 34 } as const;
const JOY = 7;
/** How often somebody speaks up by themselves, s, and for how long. */
const SPEAKS = 6.5,
  SAYS = 3.4;
const HAIR = [0x9a7c68, 0x86665a, 0xb08c68] as const;

type Answer = {
  kind: MeetTap;
  at: LngLat;
  from: number;
  turn: number;
  team?: number;
  along?: number;
};
/** What one keeps of a complex: its oval, and how it lies. */
type Place = { venue: MeetVenue; oval: Oval; side: 1 | -1; local: Frame };

export function meet(): Festivity {
  let looked: number | undefined;
  let answers: Answer[] = [];
  let turns = 0;
  let shown = new Set<MeetSeen | WeatherSeen>();
  let known: Place | undefined;
  /** How many run in one race: as many as there is room for side by side, from the last picture. */
  let lanes = TEAMS.length;

  const placeOf = (venue: MeetVenue): Place => {
    if (known?.venue !== venue)
      known = {
        venue,
        oval: ovalOf(venue.track),
        side: standSide(venue),
        // Meters east and south of the middle of the track.
        local: frameAt([0, 0], venue.track.bearing),
      };
    return known;
  };
  const venueOf = ({ gathering, zoom }: FestiveFrame) => zoom >= FROM_ZOOM ? gathering?.venue : undefined; // prettier-ignore
  const raceOf = ({ time }: FestiveFrame) => raceAt(time - (looked ?? time));
  const isOff = ({ weather }: FestiveFrame) => weather.gale > 0.5;
  /** Nobody races through a downpour. */
  const races = (frame: FestiveFrame) => !isOff(frame) && frame.weather.rain < 0.75;
  const lngLat = ({ venue, local }: Place, [x, y]: readonly [number, number]) =>
    lngLatOf({ at: venue.track.center }, local.out(x, y));
  /** Where on the complex a place is, m, and where on its stand if it is there: along it from its middle. */
  const whereIs = ({ venue, local }: Place, at: LngLat) => {
    const [x, y] = local.back(...(metersOf({ at: venue.track.center }, at) as [number, number]));
    const { stand } = venue;
    const [u, v] = local.back(...(metersOf({ at: stand.center }, at) as [number, number]));
    // On a map that leans it is seen a little off its ground.
    const sits = Math.abs(u) < stand.depth_m / 2 + 3 && Math.abs(v) < stand.length_m / 2 + 1;
    return { x, y, along: sits ? v : undefined };
  };
  const onOval = ({ half, radius }: Oval, x: number, y: number) =>
    Math.hypot(x, Math.max(0, Math.abs(y) - half)) < radius + 1;
  /** Which team runs in a lane: another one each time. */
  const teamOf = (race: Race, lane: number) => (lane * (lanes < 5 ? 2 : 1) + race.n * 3) % TEAMS.length; // prettier-ignore
  /** The school that has just won, and how much of its joy is left. */
  const wonBy = (race: Race): { team: number; joy: number } | undefined => {
    const lane = winnerOf(race.n, lanes);
    const past = race.time - finishOf(race, lane, lanes);
    return past < 0 || past > JOY ? undefined : { team: teamOf(race, lane), joy: 1 - past / JOY };
  };
  const startOf = ({ oval, side }: Place, race: Race) => {
    const out = laneOut(oval, 0);
    const { x, y, angle } = runs(oval, side, out, lapOf(oval, out) - courseOf(oval, race.kind));
    // On the infield, a step ahead of them.
    return [x + 3 * Math.cos(angle - Math.PI / 2) + Math.cos(angle), y + 3 * Math.sin(angle - Math.PI / 2) + Math.sin(angle)] as const; // prettier-ignore
  };

  return {
    stands: true,
    anyone: true,
    on(frame) {
      const is = !!venueOf(frame);
      if (is) looked ??= frame.time;
      return is;
    },
    // Whoever strolls there on another day is among the crowd now.
    draws({ kind, vehicle, lng, lat }, frame) {
      const venue = venueOf(frame);
      if (!venue || kind !== 'person' || vehicle || isOff(frame)) return false;
      const place = placeOf(venue);
      const { x, y, along } = whereIs(place, [lng, lat]);
      return along !== undefined || onOval(place.oval, x, y);
    },

    draw(stage: Stage, frame) {
      shown = new Set();
      answers = answers.filter(({ from }) => frame.time - from < ANSWERS.lasts);
      const venue = venueOf(frame);
      if (!venue) return;
      const place = placeOf(venue);
      const { oval, side } = place;
      const middle = stage.spot(venue.track.center);
      const local = frameAt(middle, venue.track.bearing);
      const run = races(frame);
      // The finish and every start are on the straights, where they are side by side.
      const [wide, tall] = roomOf(stage);
      const abreast = Math.abs(Math.sin(local.turn)) > 0.7 ? tall : 0.78 * wide;
      lanes = clamp(Math.floor(oval.ring / abreast), 3, oval.lanes);
      const race = raceOf(frame);
      const won = run ? wonBy(race) : undefined;
      const wave = answers.find(({ kind }) => kind === 'meet-wave');
      const passes = run ? passing(oval, side, race, lanes) : undefined;
      const cheered = answers.some(({ kind }) => kind === 'meet-cheer');
      const crowd = drawCrowd(stage, venue, frame.weather, {
        passes,
        wave: wave && { from: wave.along!, gone: (frame.time - wave.from) * ANSWERS.wave },
        won: won?.team,
        joy: won?.joy ?? 0,
        lively: cheered ? 6 : run && race.time > 0 && race.time < race.lasts ? 1 : 0.3,
      });
      if (crowd.sits) shown.add('meet-crowd');
      if (crowd.covered) shown.add('umbrellas');
      if (isGone(stage) || isOff(frame)) return;
      if (!stage.sees(...middle, oval.half + oval.radius + 12)) return;

      const yells = new Set(answers.flatMap(({ team }) => (team === undefined ? [] : [team])));
      if (won) yells.add(won.team);
      const teams = drawTeams(stage, frame, local, oval, side, yells);
      if (teams.stands) shown.add('meet-teams');
      if (teams.covered) shown.add('umbrellas');
      if (teams.tents) shown.add('tents');
      if (!run) return;
      drawOfficials(stage, local, oval, side, race, startOf(place, race));
      const stride = stage.beat(6);
      runnersOf(oval, side, race, lanes, ({ lane, x, y, angle, does, gone }: Runner) => {
        const [px, py] = local.out(x, y);
        if (!stage.sees(px, py, 4)) return;
        shown.add('meet-runners');
        const coat = TEAMS[teamOf(race, lane)]!;
        const moves = does === 'runs' || does === 'walks';
        const step = moves ? (does === 'runs' ? Math.floor(gone / 1.1) + lane : (stride >> 1) + lane) & 3 : undefined; // prettier-ignore
        drawOne(stage, [coat, 0xf0f2f8, HAIR[lane % 3]!], px, py, angle + local.turn, { step });
        // What is handed on in a relay, held out ahead.
        if (race.kind === 'relay' && does === 'runs' && !isMark(stage) && !stage.stand) {
          const [ax, ay] = [Math.cos(angle + local.turn), Math.sin(angle + local.turn)];
          alongside(stage, `relay${lane}`, px + ax * wide * 0.5, py + ay * tall * 0.7, '!', 0xffffff, On.land); // prettier-ignore
        }
      });
    },

    tap({ at, ground, stands }, frame) {
      const venue = venueOf(frame);
      if (!venue || isOff(frame) || (ground === 'crown' && !stands)) return undefined;
      const place = placeOf(venue);
      const { oval, side } = place;
      const { x, y, along } = whereIs(place, at);
      const say = (kind: MeetTap, more: Partial<Answer> = {}) => {
        answers = [{ kind, at, from: frame.time, turn: turns++, ...more }];
        return kind;
      };
      if (along !== undefined) return say('meet-wave', { along });
      const team = teamAt(oval, side, x, y);
      if (team !== undefined) return say('meet-team', { team });
      return onOval(oval, x, y) ? say('meet-cheer') : undefined;
    },

    sounds(frame) {
      const venue = venueOf(frame);
      if (!venue || isOff(frame)) return [];
      const place = placeOf(venue);
      const { oval, side } = place;
      const race = raceOf(frame);
      const run = races(frame);
      const [lng, lat] = venue.stand.center;
      const near = run && passing(oval, side, race, lanes) !== undefined;
      const calm = 1 - 0.35 * frame.weather.cover;
      const out: FestiveSound[] = [{ of: 'meet-crowd', lng, lat, level: calm * (near ? 1 : 0.55) }];
      if (!run) return out;
      const [wx, wy] = lngLat(place, startOf(place, race));
      const id = race.n;
      if (race.time >= 0 && race.time < 4) out.push({ of: 'meet-whistle', lng: wx, lat: wy, id, age: race.time }); // prettier-ignore
      const past = race.time - finishOf(race, winnerOf(race.n, lanes), lanes);
      if (past >= 0 && past < 4) out.push({ of: 'meet-cheer', lng, lat, id, age: past });
      return out;
    },

    bubbles(frame) {
      const venue = venueOf(frame);
      if (!venue || isOff(frame)) return [];
      const place = placeOf(venue);
      const { oval, side } = place;
      const { stand } = venue;
      const { time, bounds, weather } = frame;
      const race = raceOf(frame);
      const run = races(frame);
      const seat = (along: number) => {
        const [x, y] = place.local.out(0, along);
        return lngLatOf({ at: stand.center }, [x, y]);
      };
      const out: FestiveBubble[] = [];
      for (const { kind, at, turn, team } of answers) {
        const id = `meet/${turn}`;
        if (kind === 'meet-wave') out.push({ id, at, high: stand.height_m + 2, mood: 'party' });
        else if (kind === 'meet-team')
          out.push(turn & 1 ? { id, at, topic: 'meet', turn } : { id, at, mood: 'festive' });
        else {
          out.push({ id, at, mood: 'cheers' });
          // Somebody up there calls out for them too, whoever is on the screen.
          out.push({ id: `${id}/stand`, at: seat((sample(turn, team ?? 9, 731) - 0.5) * 0.8 * stand.length_m), high: stand.height_m + 2, topic: 'meet', turn }); // prettier-ignore
        }
      }
      if (out.length) return out;
      if (run && race.time > -3 && race.time < 0.6)
        return [{ id: `meet/start/${race.n}`, at: lngLat(place, startOf(place, race)), topic: 'meet-start', turn: race.n }]; // prettier-ignore
      const won = run ? wonBy(race) : undefined;
      if (won && won.joy > 0.4)
        return [{ id: `meet/won/${race.n}`, at: lngLat(place, blockOf(oval, side, won.team)), topic: 'meet-finish', turn: race.n }]; // prettier-ignore
      const turn = Math.floor(time / SPEAKS);
      if (time % SPEAKS > SAYS) return out;
      const own = sample(turn & 0xffff, 5, 731);
      const id = `meet/by-itself/${turn}`;
      if (turn % 3 && !weather.cover) {
        // One of those in the stand who are on the screen, or of the teams.
        const along = (own - 0.5) * 0.9 * stand.length_m;
        const at = seat(along);
        const isIn =
          at[0] > bounds[0] && at[0] < bounds[2] && at[1] > bounds[1] && at[1] < bounds[3];
        if (isIn) {
          const loud = turn & 1;
          out.push(loud ? { id, at, own: true, high: stand.height_m + 2, topic: 'meet', turn: turn + blockAt(along, stand.length_m) } : { id, at, own: true, high: stand.height_m + 2, mood: own < 0.4 ? 'photo' : own < 0.7 ? 'hot' : 'thumbs' }); // prettier-ignore
          return out;
        }
      }
      const at = lngLat(place, blockOf(oval, side, Math.floor(own * TEAMS.length)));
      out.push({
        id,
        at,
        own: true,
        mood: weather.cover ? 'rained' : own < 0.35 ? 'hot' : own < 0.7 ? 'tired' : 'happy',
      });
      return out;
    },

    seen: () => [...shown],
    clear() {
      answers = [];
      looked = undefined;
    },
  };
}
