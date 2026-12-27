/**
 * Streets where people eat and drink outside in the evening (SPEC.md §4 "Streets at night"): tables with
 * their guests in front of the buildings, waiters, grills with their smoke, strings of bulbs and rows of
 * parked motorcycles. Which streets, and how full they are at each hour, is the city pack's
 * (`life.nightlife`); where a table fits is read from the tiles (fronts.ts). It all lives on the main
 * thread, after everybody the simulation has, and is loaded in the first evening that such a street is
 * in view.
 */
import { type DialogueChoice, tablesTaken, type EmojiMood, type NightStreet } from '@atlas/shared';
import { Spare } from '../fields/spare';
import type { VisibleAgent } from '../life/simulate';
import type { SoundingPlace } from '../surroundings';
import type { LngLatBounds } from '../life/procession';
import { sample } from '../life/random';
import type { LifeTile } from '../life/simulate';
import type { WindNow } from '../life/wind';
import type { LiveTouch } from '../touch/touches';
import { hourTurned, type WildCue } from '../wildlife/scene';
import { atGrill, type Bay, bayOf, park, parkedAt, type Round, roundOf, waiter } from './crew';
import { LABELS } from './labels';
import { BIKES, type Front, frontsOf, isOut, TABLE } from './fronts';
import { lightOf, type NightLight, smoke, strings } from './lights';
import { EVENING, type Extra, found, type Hour, show, step, type Table } from './tables';

export type { NightLight } from './lights';

/** Up to how much ground a character covers, m, any of it shows, and which parts of it do. */
const FAR = { shows: 3.6, waiters: 1.7, smoke: 2.2, strings: 2.8 } as const;
/** So far out of view a front may be and still show, m. */
const MARGIN = 16;
/** Without a frame for so long, s, everything is found anew. */
const AWAY = 6;
/** How often it is asked again who has power, s. */
const LOOKS = 1;
/** So many characters a table takes from one to the next, and a motorcycle; the others are left out from afar. */
const ROOM = { table: [3.3, 1.1], bike: 1.15 } as const;
/**
 * Now and then a table shows how it is, for so long, s, or a clicked one what it makes of that; how often
 * it is in words, and how often it is a cook who has them.
 */
const SAYS = { every: 7, lasts: 4.5, poked: 3.2, words: 0.5, cooks: 0.25 } as const;
const MOODS: Readonly<Record<Front['kind'], readonly EmojiMood[]>> = {
  grill: ['yummy', 'beer', 'laugh', 'smoke', 'hungry', 'gossip'],
  bar: ['cheers', 'karaoke', 'laugh', 'beer', 'music', 'gossip'],
  eatery: ['yummy', 'gossip', 'laugh', 'photo', 'hungry', 'happy'],
};
const TAGS = { says: 81, mood: 82, words: 83, cooks: 84 } as const;
/** What a click on them gets: at a table, from the cook, and from the waiter. */
const ANSWERS: Readonly<Record<NightThing, readonly EmojiMood[]>> = {
  table: ['cheers', 'laugh', 'wave', 'beer'],
  guest: ['wave', 'hungry', 'happy'],
  grill: ['yummy', 'thumbs', 'hot'],
  waiter: ['wave', 'thumbs', 'working'],
  // Nobody is there to say anything.
  empty: [],
  bike: [],
};
/** So many people at the tables of a front are heard as a full one to those outside. */
const FULL = 20;

export type NightScene = {
  /** Life's clock and one that never stands still, s. */
  time: number;
  now: number;
  minutes: number;
  weekday: number;
  bounds: LngLatBounds;
  /** Ground meters in a character, across and down. */
  wide: number;
  tall: number;
  tiles: readonly LifeTile[];
  /** 0-1; and a storm in which nothing is left standing outside. */
  rain: number;
  gale: boolean;
  wind: WindNow | undefined;
  /** The map leans. */
  leans: boolean;
  /** It has no power there. */
  dark: (at: readonly [number, number]) => boolean;
  /** How many ms it may take over tiles that it has not seen yet; without, as many as they need. */
  budget?: number;
  /** What the city's people can say. */
  dialogue: readonly DialogueChoice[] | undefined;
  /** The color of a paint, 0xRRGGBB. */
  paintOf: (paint: number) => number;
};
type Place = {
  front: Front;
  tables: Table[];
  /** Since when it has been raining too hard to stay, s of life's clock. */
  wet: number | undefined;
  bays: readonly Bay[];
  round: Round | undefined;
};
export type NightThing = 'table' | 'guest' | 'empty' | 'waiter' | 'grill' | 'bike';
type Turn = { nth: number; seed?: number | undefined; mood?: EmojiMood | undefined; line?: string | undefined }; // prettier-ignore
/** What of it is in view, for the legend. */
export type NightSeen = 'night-tables' | 'grills';

export class Nightlife {
  agents: readonly Extra[] = [];
  touches: readonly LiveTouch[] = [];
  lights: readonly NightLight[] = [];
  cues: WildCue[] = [];
  /** What is heard all the time: those at the tables, what is on the grills, and songs from inside. */
  places: readonly SoundingPlace[] = [];
  seen: readonly NightSeen[] = [];
  readonly fastest = 0;
  private readonly kept = new Map<number, Place>();
  private last: { time: number; minutes: number } | undefined;
  private readonly unlit = new Set<number>();
  private readonly spare = new Spare();
  private asked = -Infinity;
  private poked: { seed: number; until: number; mood: EmojiMood } | undefined;
  private pokes = 0;
  /** Who has something to say in this turn, and what: only one of them, until it is over. */
  private turn: Turn | undefined;
  private lines: { from: NightScene['dialogue'] } & Record<
    'at-table' | 'at-grill',
    readonly DialogueChoice[]
  > = { from: undefined, 'at-table': [], 'at-grill': [] };

  constructor(private readonly streets: readonly NightStreet[]) {}

  /** On to this moment. Without a `scene` nobody is there. */
  step(scene: NightScene | undefined) {
    this.cues = [];
    if (!scene || scene.wide > FAR.shows) return this.clear();
    const { time, now, minutes, weekday, bounds, wide, tiles, rain, wind, dark } = scene;
    const passed = this.last ? time - this.last.time : Infinity;
    if (passed < 0 || passed > AWAY || hourTurned(this.last?.minutes, minutes)) this.kept.clear();
    this.last = { time, minutes };

    // Reading a tile takes a moment, and a zoom brings many at once.
    this.spare.begin(scene.budget);
    const near = tiles
      .flatMap((tile) => frontsOf(tile, this.streets, () => this.spare.left()) ?? [])
      .filter(({ plot }) => within(plot.middle, bounds));
    const known = new Set(near.map(({ own }) => own));
    for (const own of this.kept.keys()) if (!known.has(own)) this.kept.delete(own);
    if (now - this.asked >= LOOKS) {
      this.asked = now;
      this.unlit.clear();
      for (const { own, plot } of near) if (dark(plot.middle)) this.unlit.add(own);
    }

    const agents: Extra[] = [],
      touches: LiveTouch[] = [],
      lights: NightLight[] = [],
      places: SoundingPlace[] = [];
    let [sits, burning] = [0, 0];
    for (const front of near) {
      const share = tablesTaken(front.street, { minutes, weekday });
      const open = !scene.gale && isOut(front, share);
      const hour: Hour = { time, taken: Math.min(1, share * 1.1), rain };
      let place = this.kept.get(front.own);
      if (!place) {
        this.kept.set(front.own, (place = find(front, open, hour)));
        if (dark(front.plot.middle)) this.unlit.add(front.own);
      }
      if (rain < EVENING.rain) place.wet = undefined;
      else place.wet ??= time;
      const wetFor = place.wet === undefined ? 0 : time - place.wet;
      for (const table of place.tables) step(table, front, open, hour, wetFor);
      for (const bay of place.bays) park(bay, open, hour.taken, time);
      const out = place.tables.some(({ stage }) => stage !== 'stored');
      if (!out && !open && !place.bays.some((bay) => parkedAt(front, bay, time))) continue;

      const lit = !this.unlit.has(front.own);
      if (wide < FAR.strings) touches.push(strings(front, lit, front.own));
      if (lit) lights.push(lightOf(front, wide));
      this.people(place, scene, agents);
      const guests = place.tables.filter(({ stage }) => stage === 'sits').length;
      sits += guests;
      const [lng, lat] = front.plot.middle;
      if (guests) places.push({ kind: 'tables', lng, lat, force: Math.min(1, (3 * guests) / FULL) }); // prettier-ignore
      // It comes through the door, and only with power and with somebody there to sing.
      if (front.kind === 'bar' && lit && guests) places.push({ kind: 'karaoke', lng, lat });
      if (front.grill) {
        const burns = open && wetFor < 2;
        if (burns) {
          burning++;
          places.push({ kind: 'grill', lng, lat });
        }
        agents.push(...atGrill(front, burns, time).slice(0, wide < FAR.waiters ? 2 : 1));
        if (burns && wide < FAR.smoke) touches.push(smoke(front, time, wind, front.own + 1));
      }
    }
    this.agents = this.talk(agents, near, scene);
    this.touches = touches;
    this.lights = lights;
    this.places = places;
    this.seen = [
      ...(sits ? (['night-tables'] as const) : []),
      ...(burning ? (['grills'] as const) : []),
    ];
  }

  /** Everybody at a place, and from afar as many as have room beside each other. */
  private people(place: Place, { time, wide, tall, leans, paintOf }: NightScene, out: Extra[]) {
    const { front, tables, bays } = place;
    const [wx, wy] = front.plot.way.map(Math.abs) as [number, number];
    // How far apart characters are along the front and across it, m.
    const [cols, rows] = ROOM.table;
    const reach = (x: number, y: number) =>
      Math.min((cols * wide) / Math.max(x, 1e-3), (rows * tall) / Math.max(y, 1e-3));
    const each = Math.max(1, Math.round(reach(wx, wy) / TABLE.along)),
      every = Math.max(1, Math.round(reach(wy, wx) / TABLE.across));
    const look = { time, leans, paintOf, cues: this.cues };
    for (const table of tables) {
      const [column, row] = [(table.seat.own - front.own - 100) & 31, (table.seat.own - front.own - 100) >> 5]; // prettier-ignore
      if (column % each || row % every) continue;
      show(table, front, look, out);
    }
    if (wide < FAR.waiters) {
      place.round = roundOf(front, tables, time, place.round);
      const one = waiter(front, place.round, time);
      if (one) out.push(one);
    }
    const gap = Math.min((ROOM.bike * wide) / Math.max(wx, 1e-3), (ROOM.bike * tall) / Math.max(wy, 1e-3)); // prettier-ignore
    const next = Math.max(1, Math.ceil(gap / BIKES.along - 0.25));
    for (const bay of bays) {
      const one = (bay.seat.own - front.own) % next === 0 && parkedAt(front, bay, time);
      if (one) out.push(one);
    }
  }

  /** Has one of them say something, and whoever the visitor clicked. */
  private talk(
    agents: Extra[],
    near: readonly Front[],
    { time, wide, dialogue }: NightScene,
  ): Extra[] {
    const says = (one: Extra, mood: EmojiMood, id: string) => {
      const cue = { id: `nightlife/${one.drawSeed}/${id}`, subject: 'person', mood } as const;
      agents[agents.indexOf(one)] = { ...one, emoji: cue };
    };
    const { poked } = this;
    if (poked && time < poked.until) {
      const one = agents.find(({ drawSeed }) => drawSeed === poked.seed);
      if (one) says(one, poked.mood, `poked/${this.pokes}`);
      return agents;
    }
    this.poked = undefined;
    const { every, lasts } = SAYS;
    const nth = Math.floor(time / every);
    if (wide > FAR.waiters || time - nth * every >= lasts) return agents;
    if (this.turn?.nth !== nth) this.turn = { nth, ...this.choose(nth, agents, near, dialogue) };
    const { seed, mood, line } = this.turn;
    const one = seed !== undefined && agents.find((agent) => agent.drawSeed === seed);
    // They may have got up since.
    if (!one || !(isTable(one) || isCook(one))) return agents;
    if (mood) says(one, mood, `${nth}`);
    else if (line) {
      const speech = { id: `nightlife/${nth}`, exchangeId: line, line: 0 };
      agents[agents.indexOf(one)] = { ...one, speech };
    }
    return agents;
  }

  /** Who has the turn, and what they have to say. */
  private choose(
    nth: number,
    agents: readonly Extra[],
    near: readonly Front[],
    dialogue: NightScene['dialogue'],
  ): Omit<Turn, 'nth'> {
    const { words, cooks } = SAYS,
      dice = (tag: number) => sample(nth, 0, tag);
    const pick = <T>(all: readonly T[], tag: number) => all[Math.floor(dice(tag) * all.length)];
    if (dice(TAGS.words) < words) {
      const cook = dice(TAGS.cooks) < cooks && pick(agents.filter(isCook), TAGS.says);
      const line = pick(this.linesOf(cook ? 'at-grill' : 'at-table', dialogue), TAGS.mood);
      const one = cook || pick(agents.filter(isTable), TAGS.says);
      return { seed: one?.drawSeed, line: line?.id };
    }
    const one = pick(agents.filter(isTable), TAGS.says);
    if (!one) return {};
    const kind = near.find(({ plot, half, deep }) => {
      const [x, y] = plot.of([one.lng, one.lat]);
      return Math.abs(x) <= half + 1 && y >= 0 && y <= deep;
    })?.kind;
    return { seed: one.drawSeed, mood: pick(MOODS[kind ?? 'eatery'], TAGS.mood) };
  }

  private linesOf(at: 'at-table' | 'at-grill', dialogue: NightScene['dialogue']) {
    if (dialogue !== this.lines.from) {
      const of = (works: typeof at) =>
        (dialogue ?? []).filter(({ conditions }) => conditions?.works === works);
      this.lines = { from: dialogue, 'at-table': of('at-table'), 'at-grill': of('at-grill') };
    }
    return this.lines[at];
  }

  /** The visitor clicked one of them, and what it is; nothing if it is none of theirs. */
  press({ drawSeed }: Pick<VisibleAgent, 'drawSeed'>): NightThing | undefined {
    const one = drawSeed !== undefined && this.agents.find((agent) => agent.drawSeed === drawSeed);
    if (!one) return undefined;
    const thing = thingOf(one),
      moods = ANSWERS[thing];
    const mood = moods[this.pokes++ % moods.length];
    if (mood) this.poked = { seed: one.drawSeed, until: (this.last?.time ?? 0) + SAYS.poked, mood };
    return thing;
  }

  clear() {
    this.kept.clear();
    this.last = this.poked = this.turn = undefined;
    if (this.agents.length || this.touches.length || this.lights.length)
      this.agents = this.touches = this.lights = this.places = this.seen = [];
  }
}

const find = (front: Front, open: boolean, hour: Hour): Place => ({
  front,
  tables: front.tables.map((seat) => found(seat, open, hour)),
  bays: front.bikes.map((seat) => bayOf(seat, open, hour.taken)),
  wet: hour.rain >= EVENING.rain ? -Infinity : undefined,
  round: undefined,
});

const THINGS: Readonly<Partial<Record<string, NightThing>>> = {
  [LABELS.empty]: 'empty',
  [LABELS.walks]: 'guest',
  [LABELS.waiter]: 'waiter',
  [LABELS.grill]: 'grill',
  [LABELS.cook]: 'grill',
  [LABELS.bike]: 'bike',
};
const thingOf = ({ fieldLabel }: VisibleAgent) => THINGS[fieldLabel ?? ''] ?? 'table';
const isCook = ({ fieldLabel }: VisibleAgent) => fieldLabel === LABELS.cook;
/** Whoever sits at one: where the map leans, the table itself has nothing to say either. */
const isTable = ({ fieldLabel }: VisibleAgent) => fieldLabel === LABELS.table;

function within([lng, lat]: readonly [number, number], [west, south, east, north]: LngLatBounds) {
  const up = MARGIN / 111_320,
    aside = up / Math.cos((lat * Math.PI) / 180);
  return lng > west - aside && lng < east + aside && lat > south - up && lat < north + up;
}
