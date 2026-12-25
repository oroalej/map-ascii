/** Text-free, context-aware selection. Never consumes a population or movement RNG. */
import {
  greetingPeriod,
  dialogueDelivery,
  Fresh,
  SCENE_PROFILES,
  LOOK_ANCHORS,
  DIALOGUE_WEATHER as WEATHER,
  type DialogueAct,
  type CloudsHere,
  type DialogueAnchor,
  type DialogueChoice,
  type DialogueConditions,
  type DialogueProfile,
  type GreetingPeriods,
  type MountainRain,
  type Trait,
  type RainKind,
} from '@atlas/shared';
import { random } from './random';
import { hotAt, lowSun } from './config';
import type { VoiceCompletion } from './emoji';
import type { LifeEnv } from './simulate';

/** What day it is: `month` 1 to 12, `weekday` 0 for Sunday, and the season by its id in the pack. */
export type DialogueDay = {
  month: number;
  weekday: number;
  season?: string;
  /** The visitor looks at a season of their choice, so the calendar says nothing. */
  preview: boolean;
};
let lastDay: [epochDay: number, month: number] | undefined;
export function dialogueDay({ date, season }: Pick<LifeEnv, 'date' | 'season'> = {}):
  DialogueDay | undefined {
  if (!date) return;
  if (lastDay?.[0] !== date.epochDay)
    lastDay = [date.epochDay, new Date(date.epochDay * 86_400_000).getUTCMonth() + 1];
  return {
    month: date.month ?? lastDay[1],
    weekday: date.weekday,
    preview: date.preview,
    ...(season && { season }),
  };
}

export type DialogueContext = {
  minutes: number;
  rain: number;
  /** What falls, however little of it: `rain` is what drives people under a roof. */
  falls?: RainKind | undefined;
  /** How wet the streets still are once the rain is over, 0-1. */
  wetStreets?: number | undefined;
  wind: number;
  easing?: boolean;
  sheltered?: boolean;
  sunAltitude?: number;
  cover?: number;
  shaded?: boolean;
  clearing?: boolean;
  /** The clouds on the mountain, for somebody on its slopes. */
  clouds?: CloudsHere;
  /** What rain on that mountain has come to, for everybody in the city. */
  mountainRain?: MountainRain;
  arrival?: boolean;
  /** Streets are under water. */
  flooded?: boolean;
  place?: string;
  anchors?: readonly DialogueAnchor[];
  figures: readonly string[];
  /** What each of `figures` is like. */
  traits?: readonly (Trait | undefined)[];
  day?: DialogueDay;
  profiles?: readonly DialogueProfile[];
  /** What they are at, in a scene that has a line for each. */
  act?: DialogueAct;
  delivery?: DialogueChoice['delivery'];
  peddler?: { goods: string; event?: 'hover' | 'leaving'; tier?: 'event' | 'weather' | 'plain' };
};

/** How wet the streets still are, once nothing falls: `rain` alone leaves out a drizzle. */
export const wetAfterRain = (env?: LifeEnv) =>
  (env?.rainfall ?? env?.rain ?? 0) < WEATHER.over ? env?.wetStreets : 0;

/** Shared spatial/default context; scene-specific weather and event flags stay with callers. */
export function makeDialogueContext<
  Anchor extends { x: number; y: number; kind: DialogueAnchor; radius?: number },
>(
  participants: readonly { x: number; y: number; figure?: string; place?: string }[],
  anchors: readonly Anchor[],
  options: { perMeter: number; reach: number } & Partial<
    Pick<DialogueContext, 'minutes' | 'rain' | 'falls' | 'wetStreets' | 'wind'>
  >,
  focus?: Anchor,
): { context: DialogueContext; nearby: Anchor[] } {
  const nearby = anchors.filter((anchor) =>
    participants.every(
      (person) =>
        Math.hypot(anchor.x - person.x, anchor.y - person.y) / options.perMeter -
          (anchor.radius ?? 0) <=
        options.reach,
    ),
  );
  return {
    nearby,
    context: {
      minutes: options.minutes ?? 720,
      rain: options.rain ?? 0,
      falls: options.falls,
      wetStreets: options.wetStreets,
      wind: options.wind ?? 0,
      place: participants[0]?.place,
      figures: participants.flatMap((person) => (person.figure ? [person.figure] : [])),
      anchors: (focus ? [focus] : nearby).map((anchor) => anchor.kind),
    },
  };
}
/** How many of the last conversations the city holds back, while there are others to have. */
const RECENT = 60;
export class DialogueMemory {
  readonly recent: string[] = [];
  /** What whoever is asked says, apart from what comes up by itself. */
  private asked: Fresh;
  private actors = new WeakMap<object, string[]>();
  private speechCooldown = new WeakMap<object, number>();
  private ambientCooldown = new WeakMap<object, number>();
  private attempts = new WeakMap<object, number>();
  private outcomes: boolean[] = [];
  private expressionRng: () => number;
  private attemptRng: () => number;
  constructor(private readonly seed = 0) {
    this.expressionRng = random(seed ^ 0x31f253ab);
    this.attemptRng = random(seed ^ 0x673052a1);
    this.asked = new Fresh(random(seed ^ 0x1b83c9e7));
  }
  ask(entries: readonly DialogueChoice[]) {
    return this.asked.pick(entries, (entry) => entry.id);
  }
  ready(owners: readonly object[], at: number) {
    return owners.every((owner) => (this.speechCooldown.get(owner) ?? 0) <= at);
  }
  reserve(owners: readonly object[], until: number) {
    for (const owner of owners) this.speechCooldown.set(owner, until);
  }
  ambientReady(owners: readonly object[], at: number) {
    return (
      this.ready(owners, at) &&
      owners.every((owner) => (this.ambientCooldown.get(owner) ?? 0) <= at)
    );
  }
  reserveAmbient(owners: readonly object[], until: number) {
    for (const owner of owners) this.ambientCooldown.set(owner, until);
  }
  /** One attempt per simulation minute, including failed rolls and camera re-entry. */
  ambientAttempt(owner: object, at: number, chance = 0.25) {
    const epoch = Math.floor(at / 60);
    if (this.attempts.get(owner) === epoch) return false;
    this.attempts.set(owner, epoch);
    return this.attemptRng() < chance;
  }
  /** Legacy catalogs and functional exchanges retain their authored speaking turns. */
  voiced(entry: DialogueChoice) {
    if (entry.delivery !== 'utterance') return true;
    if (!this.outcomes.length) {
      this.outcomes = [true, true, false];
      for (let i = 2; i > 0; i--) {
        const j = Math.floor(this.expressionRng() * (i + 1));
        [this.outcomes[i], this.outcomes[j]] = [this.outcomes[j]!, this.outcomes[i]!];
      }
    }
    return this.outcomes.pop()!;
  }
  rank(id: string, owners: readonly object[]) {
    const recent = this.recent.lastIndexOf(id);
    return (
      (recent < 0 ? 0 : 4 + (recent + 1) / (RECENT + 1)) +
      owners.reduce((n, owner) => {
        const age = this.actors.get(owner)?.lastIndexOf(id) ?? -1;
        return n + (age < 0 ? 0 : 1 + (age + 1) / 4);
      }, 0)
    );
  }
  remember(id: string, owners: readonly object[]) {
    this.recent.push(id);
    if (this.recent.length > RECENT) this.recent.shift();
    for (const owner of owners) {
      const history = this.actors.get(owner) ?? [];
      history.push(id);
      if (history.length > 3) history.shift();
      this.actors.set(owner, history);
    }
  }
  clear() {
    this.recent.length = 0;
    this.actors = new WeakMap();
    this.speechCooldown = new WeakMap();
    this.ambientCooldown = new WeakMap();
    this.attempts = new WeakMap();
    this.outcomes = [];
    this.asked = new Fresh(random(this.seed ^ 0x1b83c9e7));
    this.expressionRng = random(this.seed ^ 0x31f253ab);
    this.attemptRng = random(this.seed ^ 0x673052a1);
  }
}

const within = ([from, to]: readonly [number, number], minutes: number) =>
  from <= to ? minutes >= from && minutes < to : minutes >= from || minutes < to;
/** Whether now is when it is said: at that hour, on that day, and in that month or season. */
function timely({ hours, months, seasons, weekdays }: DialogueConditions, c: DialogueContext) {
  if (hours && !within(hours, c.minutes)) return false;
  if (!months && !seasons && !weekdays) return true;
  const { day } = c;
  if (!day || (weekdays && !weekdays.includes(day.weekday))) return false;
  return (
    (!months && !seasons) ||
    (!day.preview && !!months?.includes(day.month)) ||
    (!!day.season && !!seasons?.includes(day.season))
  );
}
/** Said only here, now or by somebody like that, so it is worth more than what always fits. */
const NEARBY: readonly DialogueAnchor[] = ['market', 'worship', 'school', 'river'];
const apt = ({ conditions: q }: DialogueChoice) =>
  !!q &&
  !!(
    q.hours ||
    q.months ||
    q.seasons ||
    q.weekdays ||
    q.trait ||
    q.weather === 'sunrise' ||
    q.weather === 'sunset' ||
    q.clouds ||
    q.mountainRain ||
    (q.anchor && NEARBY.includes(q.anchor))
  );
/** Said only while the streets dry, which takes a few minutes. */
const fleeting = ({ conditions }: DialogueChoice) => conditions?.weather === 'after-rain';
/**
 * How often it is one of those, or a long talk, and not one of all the others; and rain on the
 * mountain or wet streets, which are over in minutes, so few would ever get to them by chance.
 */
const PREFER = { rain: 0.3, wet: 0.4, chat: 0.35, apt: 0.3 } as const;

/** Who shows how they feel once `entry` is over: whoever listened to its last line. */
export function endingOf(
  entry: DialogueChoice,
  ownerOf: (slot: number) => object | undefined,
): Pick<VoiceCompletion, 'ends'> {
  if (!entry.ends) return {};
  const last = entry.speakers?.[entry.turns - 1] ?? (entry.turns - 1) % 2;
  const [by, other] = [ownerOf(last ? 0 : 1), ownerOf(last)];
  return by
    ? { ends: { mood: entry.ends, by, ...(other && other !== by && { with: other }) } }
    : {};
}

export function dialogueEligible(
  entry: DialogueChoice,
  c: DialogueContext,
  periods?: Readonly<GreetingPeriods>,
) {
  if (c.delivery && dialogueDelivery(entry) !== c.delivery) return false;
  if (dialogueDelivery(entry) === 'exchange' && c.figures.length < 2) return false;
  if (entry.kind === 'greet' && entry.period !== greetingPeriod(c.minutes, periods)) return false;
  if (entry.speakers?.some((slot) => slot >= c.figures.length)) return false;
  const p = entry.profile;
  const q = entry.conditions;
  // Whoever has something to say about the times may also speak of the mountain: its clouds, its rain.
  const mountain =
    p === 'weather' && !!(q?.clouds || q?.mountainRain) && !!c.profiles?.includes('times');
  if (c.profiles ? !p || !(mountain || c.profiles.includes(p)) : p && SCENE_PROFILES.includes(p))
    return false;
  if (p === 'school' && c.place !== 'school') return false;
  if (p === 'daily-plans' && c.figures.some((f) => f === 'child')) return false;
  if (p === 'place-reaction' && !c.anchors?.some((a) => LOOK_ANCHORS.includes(a))) return false;
  if (q?.act !== c.act) return false;
  if (p === 'peddler-call') {
    if (!c.peddler || (q?.goods && !q.goods.includes(c.peddler.goods))) return false;
    if (q?.event && q.event !== c.peddler.event) return false;
    const tier = q?.event ? 'event' : q?.weather ? 'weather' : 'plain';
    if (c.peddler.tier && c.peddler.tier !== tier) return false;
    if (c.peddler.event === 'leaving' && q?.event !== 'leaving') return false;
    switch (q?.weather) {
      case 'heat':
        return hotAt(c.minutes, c.rain, c.sunAltitude);
      case 'rain':
        return c.rain >= WEATHER.rain;
      case 'clearing':
        return !!c.clearing && c.rain <= WEATHER.easing;
      default:
        return true;
    }
  }
  if (c.peddler) return false;
  if ((c.shaded && q?.weather !== 'heat') || (c.clearing && q?.weather !== 'clearing'))
    return false;
  if (!q) return true;
  if (q.trait && c.traits?.[0] !== q.trait) return false;
  if (q.clouds && (!c.clouds || !q.clouds.includes(c.clouds))) return false;
  if (q.mountainRain && (!c.mountainRain || !q.mountainRain.includes(c.mountainRain))) return false;
  // On the slopes rain gives them something else to talk about: they are out in it themselves.
  if ((q.clouds || q.mountainRain) && c.clouds && c.rain > WEATHER.easing) return false;
  // Inside a cloud there is neither sun nor heat.
  if (c.clouds === 'inside' && (q.weather === 'daylight' || q.weather === 'heat')) return false;
  // Behind the mountain the sun is not up yet.
  if (c.clouds === 'shaded' && q.weather === 'sunrise') return false;
  if (!timely(q, c)) return false;
  if (q.anchor && !c.anchors?.includes(q.anchor)) return false;
  if (q.audience === 'adults' && c.figures.some((f) => f === 'child')) return false;
  if (
    q.audience === 'adult-child' &&
    (!c.figures.includes('child') || !c.figures.includes('adult'))
  )
    return false;
  if (q.event === 'arrival' && !c.arrival) return false;
  if (q.dry && c.flooded) return false;
  const dry = c.rain < WEATHER.rain && !c.falls;
  switch (q.weather) {
    case 'heat':
      return !!c.shaded && hotAt(c.minutes, c.rain, c.sunAltitude);
    case 'clearing':
      return !!c.sheltered && !!c.clearing && c.rain <= WEATHER.easing;
    case 'daylight':
      return c.minutes >= WEATHER.daylightStart && c.minutes < WEATHER.daylightEnd && dry;
    case 'calm':
      return c.wind < WEATHER.breeze && dry;
    case 'breeze':
      return c.wind >= WEATHER.breeze && c.wind < WEATHER.gust && dry;
    case 'gust':
      return c.wind >= WEATHER.gust && dry;
    case 'drizzle':
      return c.falls === 'drizzle';
    case 'sun-and-rain':
      return c.falls === 'sunshower';
    case 'rain':
      return !!c.sheltered && c.rain >= WEATHER.rain;
    case 'heavy-rain':
      return !!c.sheltered && c.rain >= WEATHER.heavyRain;
    case 'wind-and-rain':
      return !!c.sheltered && c.wind >= WEATHER.gust && c.rain >= WEATHER.rain;
    case 'easing':
      return !!c.sheltered && c.rain > WEATHER.easing && !!c.easing;
    case 'evening-calm':
      return greetingPeriod(c.minutes, periods) === 'evening' && c.wind < WEATHER.breeze && dry;
    case 'sunrise':
    case 'sunset':
      return lowSun(c) === q.weather;
    case 'after-rain':
      return c.rain <= WEATHER.easing && !c.falls && (c.wetStreets ?? 0) > WEATHER.wet;
    default:
      return true;
  }
}

export class DialogueSelector {
  private readonly byKind = new Map<DialogueChoice['kind'], DialogueChoice[]>();
  private readonly bags = new Map<string, { remaining: DialogueChoice[]; last?: string }>();
  private readonly rng: () => number;
  readonly selected: Record<string, number> = {};
  constructor(
    seed: number,
    choices: readonly DialogueChoice[],
    private readonly periods?: Readonly<GreetingPeriods>,
    readonly memory = new DialogueMemory(seed),
  ) {
    this.rng = random(seed ^ 0x592cf6a3);
    for (const choice of choices) {
      const list = this.byKind.get(choice.kind) ?? [];
      list.push(choice);
      this.byKind.set(choice.kind, list);
    }
  }
  /** The rain over there, something long or for this moment, or anything else, whichever is still new. */
  private prefer(choices: DialogueChoice[]) {
    const rain = choices.filter((e) => e.conditions?.mountainRain);
    const wet = choices.filter(fleeting);
    const chats = choices.filter((e) => e.profile === 'chat');
    const own = (e: DialogueChoice) => e.profile !== 'chat' && !fleeting(e) && !rain.includes(e);
    const timed = choices.filter((e) => apt(e) && own(e));
    if (!rain.length && !wet.length && !chats.length && !timed.length) return choices;
    const fresh = (pool: DialogueChoice[]) => pool.some((e) => !this.memory.recent.includes(e.id));
    let roll = this.rng();
    if (fresh(rain) && (roll -= PREFER.rain) < 0) return rain;
    if (fresh(chats) && (roll -= PREFER.chat) < 0) return chats;
    if (fresh(timed) && (roll -= PREFER.apt) < 0) return timed;
    const rest = choices.filter((e) => e.profile !== 'chat' && !apt(e));
    return fresh(rest) ? rest : choices;
  }
  choose(
    kind: DialogueChoice['kind'],
    context: DialogueContext,
    owners: readonly object[],
    remember = true,
  ) {
    const choices = this.prefer(
      (this.byKind.get(kind) ?? []).filter((e) => dialogueEligible(e, context, this.periods)),
    );
    if (!choices.length) return;
    const key = choices.map((e) => e.id).join('|');
    let bag = this.bags.get(key);
    if (!bag) {
      if (this.bags.size >= 64) this.bags.delete(this.bags.keys().next().value!);
      bag = { remaining: [] };
      this.bags.set(key, bag);
    }
    if (!bag.remaining.length) {
      bag.remaining = [...choices];
      for (let i = bag.remaining.length - 1; i > 0; i--) {
        const j = Math.floor(this.rng() * (i + 1));
        [bag.remaining[i], bag.remaining[j]] = [bag.remaining[j]!, bag.remaining[i]!];
      }
    }
    let best = 0,
      rank = Infinity;
    for (let i = 0; i < bag.remaining.length; i++) {
      const e = bag.remaining[i]!;
      const score =
        this.memory.rank(e.id, owners) + (e.id === bag.last && bag.remaining.length > 1 ? 100 : 0);
      if (score < rank) {
        best = i;
        rank = score;
      }
    }
    const [entry] = bag.remaining.splice(best, 1);
    bag.last = entry!.id;
    if (remember) this.admit(entry!, owners);
    return entry;
  }
  /**
   * What somebody says who was asked to, of any kind that fits the `context`: never what the last ones
   * said, while there is something else. It leaves the ordinary shuffle bags and RNG alone.
   */
  request(context: DialogueContext) {
    const fits = [...this.byKind.values()]
      .flat()
      .filter((entry) => dialogueEligible(entry, context, this.periods));
    return this.memory.ask(fits);
  }
  /** Commit history only after physical and service-lifetime admission succeeds. */
  admit(entry: DialogueChoice, owners: readonly object[]) {
    this.memory.remember(entry.id, owners);
    this.selected[entry.id] = (this.selected[entry.id] ?? 0) + 1;
  }
  clear() {
    this.bags.clear();
  }
}
