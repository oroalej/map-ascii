/**
 * What people at the street works say and show (SPEC.md §4 "Speech", "Emoji"): those who bring their
 * garbage out and those who load it, a road crew and its flaggers, whoever builds, the police at a
 * checkpoint, and whoever waves at a train. A crew has one bubble at a time and is quiet between two of them. Most crews are only
 * drawn (life/street-works.ts), so nobody else speaks for them, nor answers when they are clicked.
 */
import {
  traitOf,
  type DialogueChoice,
  type DialogueWork,
  type EmojiMood,
  type RuntimeStreetWorks,
  type WorksMoment,
} from '@atlas/shared';
import { MERCATOR_METERS } from '../raster/tile-space';
import { ambientPool, type EmojiCue, type EmojiMemory } from './emoji';
import { EventTaps } from './event-taps';
import type { SpeechCue } from './moments';
import type { MomentOptions } from './moments-host';
import type { Outing } from './outings';
import type { Patience } from './pokes';
import type { LngLatBounds } from './procession';
import { hashString, sample } from './random';
import type { Gatherer, LifeEnv, VisibleAgent } from './simulate';
import type { TapReply, TapSources, TapTarget } from './tap';

export const WORKS_CUES = {
  /** How long a bubble shows, unless its words take longer to read or less, and how long it is from
   * one to the next of the same crew, s. */
  lasts: 2.8,
  quiet: 8,
  /** With nothing to remark on, somebody shows how they are after so long, s. */
  idle: [14, 26],
  /** For so long a crew doesn't say the same again, or show that it is still just as tired, s. */
  again: 40,
  still: 75,
  /** For how long after a sign turned its flagger may still begin, s, and how often they do. */
  turned: 1.5,
  flags: 0.7,
  /** People at the same kind of work who are so near to each other are one crew, m; and all of those
   * round the garbage truck, of which there is one to a view. */
  crew: 45,
  /** Concrete is wet until it is so dry, 0-1, and minded by whoever is so near to its middle, m. */
  wet: { dry: 0.3, near: 16 },
  /** The truck has come for whoever is so near to it, m. */
  truck: 60,
  /** They are tired in the last of their working hours, h. */
  late: 1.5,
  /** So many in view speak or show how they are, others counted, before one of a crew does not. */
  speeches: 2,
  emojis: 3,
  /** Whoever is out of sight for so long is forgotten, s. */
  forgets: 30,
} as const;

/**
 * `crash`: whoever is at an accident, who has their own story (life/crash.ts) beside the police's sign.
 * `police`: the officers of a checkpoint.
 */
type Crew = 'round' | 'repair' | 'site' | 'train' | 'crash' | 'police';
type At = {
  /** How often it is put in words, if the city has any for it, and the faces for it otherwise. */
  says: number;
  moods: readonly EmojiMood[];
  /** Nobody goes on about it once it is over. */
  while?: true;
  /** For so long one remark will do for all of them, s. */
  again?: number;
  /** It goes on for so long that it is only remarked on now and then. */
  lasting?: true;
};
const AT: Record<WorksMoment, At> = {
  'truck-here': { says: 0.7, moods: ['sorry'], again: 40 },
  'bag-taken': { says: 0.5, moods: ['thumbs', 'thumbs', 'happy'], again: 16 },
  'flag-stop': { says: 0.7, moods: ['halt'], while: true },
  'flag-go': { says: 0.6, moods: ['thumbs'], while: true },
  'nearly-done': { says: 0.4, moods: ['happy', 'relaxed'], lasting: true },
  pouring: { says: 0.4, moods: [], lasting: true },
  'wet-cement': { says: 0.5, moods: [], lasting: true },
  checkpoint: { says: 0.7, moods: ['wave', 'thumbs'], while: true, again: 20 },
  'train-coming': { says: 1, moods: ['happy', 'playful'], while: true, again: 40 },
  'train-passing': { says: 0.4, moods: ['wave', 'wave', 'happy'], while: true },
};

/** Whose working hours each crew keeps. */
const SHIFTS = { round: 'collection', repair: 'repairs', site: 'construction' } as const;

/** What somebody only drawn does for the traffic, which is a moment of its own. */
type Sign = Extract<WorksMoment, 'flag-stop' | 'flag-go' | 'checkpoint'>;
const signOf = ({ work, torch, wand }: VisibleAgent): Sign | undefined =>
  work === 'stop' || work === 'go' ? `flag-${work}` : torch && wand ? 'checkpoint' : undefined;

/** Someone at the works as they are right now. */
type Person = {
  owner: object;
  agent: VisibleAgent;
  crew: Crew;
  /** What there is to remark on, and whether that is news. */
  moment?: WorksMoment | undefined;
  news?: boolean;
  /** Whether they have their hands full. */
  busy?: boolean;
  child?: boolean;
  /** What they are like (life/emoji.ts `temperament`). */
  rank: number;
};
type Cue = { speech: SpeechCue } | { emoji: EmojiCue };
type Bubble = { owner: object; moment?: WorksMoment | undefined; until: number; cue: Cue };
type Group = {
  crew: Crew;
  at: LngLat;
  seed: number;
  /** When one of them was last seen, from when on they may have the next bubble, and when somebody
   * shows how they are, s. */
  seen: number;
  free: number;
  idle: number;
  /** When they last remarked on what or showed how they are, and when they last said which line. */
  remarked: Map<WorksMoment | EmojiMood, number>;
  said: Map<string, number>;
  now?: Bubble | undefined;
};
type Room = { speech: number; emoji: number };

/** What a frame shows, once the works are in it. */
export type WorksFrame = {
  /** Everyone and everything in view: what the works add is there from `from` on. */
  agents: readonly VisibleAgent[];
  from: number;
  /** Everyone else on foot who can speak, as they are drawn. */
  owners: ReadonlyMap<object, VisibleAgent>;
  /** Who is out for a train, by their looks, and whether it is still to come. Others wave as well: for
   * a boat, or after a car that they pushed. */
  wavers?: ReadonlyMap<Outing['looks'], boolean> | undefined;
  /** Those of them who are at an accident. */
  accident?: ReadonlySet<VisibleAgent> | undefined;
  /** The days fly by, on the way to a month that was picked: no road or building crew has a bubble. */
  flying?: boolean | undefined;
  bounds?: LngLatBounds | undefined;
  clock: number;
  env: LifeEnv;
};

type LngLat = readonly [number, number];
const placeOf = ({ lng, lat }: VisibleAgent): LngLat => [lng, lat];
/** How far it is from one place to another, m. */
const apart = ([lng, lat]: LngLat, [east, north]: LngLat) =>
  (MERCATOR_METERS / 360) * Math.hypot((east - lng) * Math.cos((lat * Math.PI) / 180), north - lat);
const near = (a: VisibleAgent, b: VisibleAgent, m: number) => apart(placeOf(a), placeOf(b)) < m;

/** The lines a city has for each moment. */
export function worksLines(choices: readonly DialogueChoice[] = []) {
  const lines = new Map<DialogueWork, DialogueChoice[]>();
  for (const choice of choices) {
    const work = choice.kind === 'cheer' && choice.conditions?.works;
    if (work) lines.set(work, [...(lines.get(work) ?? []), choice]);
  }
  return lines;
}

export class WorksCues {
  readonly lines: ReadonlyMap<DialogueWork, readonly DialogueChoice[]>;
  private groups: Group[] = [];
  /** Those who are only drawn, by their `drawSeed`: which sign they held when they were last seen, or
   * that they had a look at a driver, and when that had begun. */
  private readonly drawn = new Map<
    number,
    { owner: object; seen: number; sign?: Sign | undefined; turned: number }
  >();
  /** Those of them who are in view, and what they answer when they are clicked. */
  private readonly shown = new Set<object>();
  private taps?: EventTaps | undefined;
  /** Who has stood in line with their bag: that the truck is here is no news to them. */
  private readonly inLine = new WeakSet<object>();

  constructor(
    private readonly hours: RuntimeStreetWorks | undefined,
    private readonly options: MomentOptions | undefined,
    private readonly memory: EmojiMemory,
    private readonly emoji: boolean,
  ) {
    this.lines = worksLines(options?.enabled === false ? [] : options?.dialogue);
  }

  /** Has them say and show what there is to it, and be there for a click like anyone else. */
  show(frame: WorksFrame, sources?: TapSources) {
    const { agents, clock, bounds, flying } = frame;
    this.shown.clear();
    const people = [...this.crews(frame, sources), ...sentOut(frame, this.inLine)];
    this.groups = this.groups.filter(({ seen }) => clock - seen < WORKS_CUES.forgets);
    if (flying) for (const group of this.groups) if (byDay(group)) group.now = undefined;
    for (const [seed, { seen }] of this.drawn)
      if (clock - seen >= WORKS_CUES.forgets) this.drawn.delete(seed);
    if (!people.length || !(this.emoji || this.lines.size)) return;

    const groups = new Map<Group, Person[]>();
    for (const person of people) {
      const group = this.groupOf(person, clock);
      const all = groups.get(group) ?? [];
      groups.set(group, all);
      const { lng, lat, speech, emoji } = person.agent;
      const inView =
        !bounds || (lng > bounds[0] && lng < bounds[2] && lat > bounds[1] && lat < bounds[3]);
      if (speech || emoji) {
        // They have a bubble that is none of ours: an answer to a click, or a mood of their own.
        group.free = Math.max(group.free, clock + WORKS_CUES.quiet - WORKS_CUES.lasts);
      } else if (inView && !(flying && byDay(person))) all.push(person);
    }
    const room: Room = {
      speech: WORKS_CUES.speeches - agents.filter((agent) => agent.speech).length,
      emoji: WORKS_CUES.emojis - agents.filter((agent) => agent.emoji).length,
    };
    // Whoever has begun goes first, but not before others who have something to say.
    for (const [group, all] of groups) group.now = goesOn(group, all, frame.owners, room, clock);
    for (const [group, all] of groups) group.now ??= this.next(group, all, room, frame);
  }

  /** The people of the crews that are only drawn. */
  private *crews(
    { agents, from, clock, accident }: WorksFrame,
    sources?: TapSources,
  ): Generator<Person> {
    const added = agents.slice(from);
    const rolls = added.filter(({ vehicle, parked }) => vehicle === 'roller' && !parked);
    const { wet } = WORKS_CUES;
    const slabs = added.filter(({ works: { kind, amount = 1 } = {} }) => kind === 'slab' && amount < wet.dry); // prettier-ignore
    for (const agent of added) {
      const { people, drawSeed, work, builds } = agent;
      if (!people || drawSeed === undefined) continue;
      const known = this.drawn.get(drawSeed) ?? { owner: {}, seen: clock, turned: -Infinity };
      this.drawn.set(drawSeed, known);
      const { owner, sign: held, seen } = known;
      const sign = signOf(agent),
        checks = sign === 'checkpoint';
      // It is no news if it turned while nobody was looking.
      if (sign !== held) known.turned = (held || checks) && clock - seen < 1 ? clock : -Infinity;
      Object.assign(known, { sign, seen: clock });
      this.shown.add(owner);
      sources?.present(owner, agent);
      this.taps?.attach(owner, agent);
      const own = drawSeed >>> 0;
      const person = { owner, agent, rank: sample(own, 0, 1) },
        crashed = accident?.has(agent);
      if (sign)
        yield {
          ...{ ...person, crew: crashed ? 'crash' : checks ? 'police' : 'repair', moment: sign },
          news:
            clock - known.turned < WORKS_CUES.turned &&
            sample(own, Math.round(known.turned * 10), 2) < WORKS_CUES.flags,
        };
      else if (crashed) yield { ...person, crew: 'crash' };
      else if (people[0]?.kind === 'officer') yield { ...person, crew: 'police', busy: !!work };
      else {
        const busy = !!work && work !== 'lean';
        if (builds)
          yield { ...person, crew: 'site', busy, ...(work === 'rake' && { moment: 'pouring' }) };
        else {
          // It also runs as it comes in, before anyone has begun.
          const rolled = work && rolls.some((roller) => near(roller, agent, WORKS_CUES.crew));
          const pours = work && slabs.some((slab) => near(slab, agent, wet.near));
          const moment = rolled ? 'nearly-done' : pours && (work === 'rake' ? 'pouring' : 'wet-cement'); // prettier-ignore
          yield { ...person, crew: 'repair', busy, ...(moment && { moment }) };
        }
      }
    }
  }

  private groupOf({ agent, crew }: Person, clock: number): Group {
    const at = placeOf(agent);
    let group = this.groups.find(
      (one) => one.crew === crew && (crew === 'round' || apart(one.at, at) < WORKS_CUES.crew),
    );
    if (!group) {
      const seed = hashString(`${crew}/${at.map((by) => by.toFixed(4)).join('/')}`);
      // Not all crews at once, as soon as one can see them.
      const idle = clock + WORKS_CUES.idle[0] * sample(seed, 0, 3);
      group = {
        ...{ crew, at, seed, seen: clock, free: clock, idle },
        ...{ remarked: new Map(), said: new Map() },
      };
      this.groups.push(group);
    }
    group.seen = clock;
    return group;
  }

  /** What one of them says or shows now, if they feel like it and there is anything to it. */
  private next(
    group: Group,
    people: readonly Person[],
    room: Room,
    { clock, env }: WorksFrame,
  ): Bubble | undefined {
    if (clock < group.free) return;
    const { quiet, idle, lasts, again, still } = WORKS_CUES;
    const lately = (at = -Infinity, within = 0) => clock - at < within;
    const news = people.filter(
      ({ news, moment }) => news && moment && !lately(group.remarked.get(moment), AT[moment].again),
    );
    if (!news.length && (clock < group.idle || group.crew === 'crash')) return;
    const turn = Math.round(clock * 10);
    const own = (tag: number) => sample(group.seed, turn, tag);
    const oneOf = <T>(of: readonly T[], tag: number): T | undefined =>
      of[Math.floor(own(tag) * of.length)];

    const first = oneOf(news.length ? news : people, 4);
    if (!first) return;
    const fits = first.moment && (news.length || AT[first.moment].lasting);
    const moment = fits ? first.moment : undefined;
    const all = (news.length ? news : people).filter((one) => !moment || one.moment === moment);
    const { says, moods }: At = moment ? AT[moment] : { says: 0, moods: [] };
    const id = `works:${group.seed}:${turn}`;
    const begin = (
      { owner, agent }: Person,
      cue: Cue,
      seconds: number = lasts,
    ): Bubble | undefined => {
      if (!give(agent, cue, room)) return;
      if (moment) group.remarked.set(moment, clock);
      group.free = clock + quiet;
      group.idle = clock + idle[0] + (idle[1] - idle[0]) * own(5);
      return { owner, moment, until: clock + seconds, cue };
    };

    const line = moment && oneOf(this.lines.get(moment) ?? [], 6);
    // A child takes leave of nobody in so many words, but waves.
    const speaker = oneOf(moment === 'train-passing' ? all.filter(({ child }) => !child) : all, 7);
    if (
      line &&
      speaker &&
      !lately(group.said.get(line.id), again) &&
      room.speech > 0 &&
      (!this.emoji || own(8) < says)
    ) {
      group.said.set(line.id, clock);
      return begin(speaker, { speech: { id, exchangeId: line.id, line: 0 } }, line.seconds);
    }
    if (!this.emoji) return;
    const children = all.filter(({ child }) => child);
    const them = oneOf(children.length ? children : all, 7)!;
    const mood = news.length
      ? oneOf(moods, 9)
      : this.feels(them, moods, env, own(9), (one) => lately(group.remarked.get(one), still));
    if (!mood) {
      group.idle = clock + idle[0];
      return;
    }
    const trait = traitOf(them.rank);
    const emoji: EmojiCue = {
      ...{ id, subject: 'person', mood },
      ...(trait && { trait }),
      ...(news.length > 0 && { wordless: true }),
    };
    const bubble = begin(them, { emoji });
    if (bubble && !news.length) group.remarked.set(mood, clock);
    return bubble;
  }

  /** How one of them is, by what they do, the weather and the hour. */
  private feels(
    { agent, crew, busy, child, rank }: Person,
    moods: readonly EmojiMood[],
    env: LifeEnv,
    roll: number,
    known: (mood: EmojiMood) => boolean,
  ): EmojiMood | undefined {
    const all = ambientPool(
      {
        ...{ owner: { rank }, subject: 'person', figure: child ? 'child' : 'adult' },
        ...{ eligible: true, speaking: false },
        // Nobody looks at their phone with a shovel or a sign in their hands.
        busy: !!busy || (!!agent.work && agent.work !== 'lean'),
      },
      env,
    );
    for (const mood of moods) all.push({ mood, weight: 1 });
    if (busy) all.push({ mood: 'working', weight: 2 });
    // Not those who only bring their bag.
    const ends =
      crew !== 'train' &&
      crew !== 'crash' &&
      crew !== 'police' &&
      agent.people?.[0]?.kind === 'crew'
        ? this.hours?.[SHIFTS[crew]]?.hours.to
        : undefined;
    const left = (ends ?? 0) - (env.minutes ?? Infinity) / 60;
    if (left > 0 && left <= WORKS_CUES.late) all.push({ mood: 'tired', weight: 3 });
    const pool = all.filter(({ mood }) => !known(mood));
    let at = roll * pool.reduce((sum, { weight }) => sum + weight, 0);
    return pool.find(({ weight }) => (at -= weight) < 0)?.mood;
  }

  private get answers() {
    return (this.taps ??= new EventTaps('works', this.options, this.memory, this.emoji));
  }
  /** What someone of a crew that is only drawn makes of a click, if it was on one of them. */
  tapped(
    target: TapTarget,
    clock: number,
    minutes: number,
    patience: Patience,
  ): TapReply | undefined {
    if (this.shown.has(target.owner)) return this.answers.answer(target, clock, minutes, patience);
  }
  /** Something happened near one of them. */
  react(owner: object, clock: number, mood: EmojiMood, duration: number) {
    if (this.shown.has(owner)) this.answers.react(owner, clock, mood, duration);
  }
  stepTaps(dt: number, zoom: number, clock: number) {
    this.taps?.step(dt, zoom, clock, this.shown);
    if (this.taps?.idle) this.clear();
  }
  clear() {
    this.taps?.clear();
    this.taps = undefined;
  }
}

/** Whether a crew is shown on the day of the month that is picked. */
const byDay = ({ crew }: { crew: Crew }) => crew === 'repair' || crew === 'site';
/** Shows a bubble by someone, if there is room for one more like it. */
function give(agent: VisibleAgent, cue: Cue, room: Room): boolean {
  const kind = 'speech' in cue ? 'speech' : 'emoji';
  if (room[kind] <= 0) return false;
  room[kind]--;
  Object.assign(agent, cue);
  return true;
}
/** The bubble there is already: for as long as it lasts, is true and there is room for it. */
function goesOn(
  { now }: Group,
  people: readonly Person[],
  owners: WorksFrame['owners'],
  room: Room,
  clock: number,
) {
  if (!now || clock >= now.until) return;
  const { owner, moment, cue } = now;
  const them = people.find((one) => one.owner === owner);
  // Whoever has put their bag down meanwhile still finishes what they say.
  const agent = them?.agent ?? owners.get(owner);
  // But not on top of an answer to a click.
  if (!agent || agent.speech || agent.emoji) return;
  if (moment && AT[moment].while && them?.moment !== moment) return;
  return give(agent, cue, room) ? now : undefined;
}

/** Whoever was sent out: with a bag, after one, or to wave at a train. */
function* sentOut(
  { agents, owners, wavers }: WorksFrame,
  inLine: WeakSet<object>,
): Generator<Person> {
  const out = [...owners].flatMap(([owner, agent]) => {
    const { sent, pause = 0, rank = 0 } = owner as Partial<Gatherer>;
    return sent ? [{ owner, agent, sent, still: pause > 0, rank }] : [];
  });
  if (!out.length) return;
  const shown = new Set(agents);
  const trucks = agents.filter(({ vehicle }) => vehicle === 'garbagetruck');
  for (const { owner, agent, sent, still, rank } of out) {
    if (!shown.has(agent)) continue;
    const [look] = agent.people ?? [];
    const person = { owner, agent, rank, child: look?.figure === 'child' };
    const waits = wavers?.get(sent.looks);
    if (waits || (waits === false && still && sent.pose === 'wave'))
      yield {
        ...{ ...person, crew: 'train', news: true },
        moment: waits ? 'train-coming' : 'train-passing',
      };
    const truck = trucks.find((one) => near(one, agent, WORKS_CUES.truck));
    if (!truck || !(sent.bag || look?.kind === 'crew')) continue;
    const [here, to] = [placeOf(agent), placeOf(truck)];
    const busy = !!sent.work;
    // Not whoever steps up from the line, nor whoever takes theirs home again.
    if (sent.bag && still) inLine.add(owner);
    // The crew thank whoever put it there, from when they pick one up until it is in.
    const taken = look?.kind === 'crew' && (sent.bag || sent.work === 'lift');
    const hurries =
      sent.bag && !inLine.has(owner) && apart(agent.ahead ?? here, to) < apart(here, to);
    const moment = taken ? 'bag-taken' : hurries ? 'truck-here' : undefined;
    yield { ...person, crew: 'round', busy, moment, news: !!moment };
  }
}
