/**
 * Streets where people eat and drink outside in the evening (SPEC.md §4 "Streets at night"): tables with
 * their guests in front of the buildings, waiters, grills with their smoke, strings of bulbs and rows of
 * parked motorcycles. Which streets, and how full they are at each hour, is the city pack's
 * (`life.nightlife`); where a table fits is read from the tiles (fronts.ts). It all lives on the main
 * thread, after everybody the simulation has, and is loaded in the first evening that such a street is
 * in view.
 */
import { tablesTaken, type EmojiMood, type NightStreet } from '@atlas/shared';
import type { LngLatBounds } from '../life/procession';
import { sample } from '../life/random';
import type { LifeTile } from '../life/simulate';
import type { WindNow } from '../life/wind';
import type { LiveTouch } from '../touch/touches';
import { hourTurned, type WildCue } from '../wildlife/scene';
import { atGrill, bike, stands, waiter } from './crew';
import { BIKES, type Front, frontsOf, isOut, type Seat, TABLE } from './fronts';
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
/** Now and then one table says something, for so long, s; and what they do when the visitor clicks them. */
const SAYS = { every: 7, lasts: 4.5, poked: 3.2 } as const;
const MOODS: Readonly<Record<Front['kind'], readonly EmojiMood[]>> = {
  grill: ['yummy', 'beer', 'laugh', 'smoke', 'hungry', 'gossip'],
  bar: ['cheers', 'karaoke', 'laugh', 'beer', 'music', 'gossip'],
  eatery: ['yummy', 'gossip', 'laugh', 'photo', 'hungry', 'happy'],
};
const TAGS = { says: 81, mood: 82 } as const;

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
  /** The color of a paint, 0xRRGGBB. */
  paintOf: (paint: number) => number;
};
type Place = {
  front: Front;
  tables: Table[];
  /** Since when it has been raining too hard to stay, s of life's clock. */
  wet: number | undefined;
  /** Fixed while they are in view. */
  bikes: readonly { seat: Seat; agent: Extra }[];
};
export type NightThing = 'table' | 'grill' | 'bike';
/** What of it is in view, for the legend. */
export type NightSeen = 'night-tables' | 'grills';

export class Nightlife {
  agents: readonly Extra[] = [];
  touches: readonly LiveTouch[] = [];
  lights: readonly NightLight[] = [];
  cues: WildCue[] = [];
  seen: readonly NightSeen[] = [];
  readonly fastest = 0;
  private readonly places = new Map<number, Place>();
  private last: { time: number; minutes: number } | undefined;
  private unlit: ReadonlySet<number> = new Set();
  private asked = -Infinity;
  private poked: { own: number; until: number; nth: number } | undefined;

  constructor(private readonly streets: readonly NightStreet[]) {}

  /** On to this moment. Without a `scene` nobody is there. */
  step(scene: NightScene | undefined) {
    this.cues = [];
    if (!scene || scene.wide > FAR.shows) return this.clear();
    const { time, now, minutes, weekday, bounds, wide, tiles, rain, wind, dark } = scene;
    const passed = this.last ? time - this.last.time : Infinity;
    if (passed < 0 || passed > AWAY || hourTurned(this.last?.minutes, minutes)) this.places.clear();
    this.last = { time, minutes };

    const near = tiles
      .flatMap((tile) => frontsOf(tile, this.streets))
      .filter(({ plot }) => within(plot.middle, bounds));
    const known = new Set(near.map(({ own }) => own));
    for (const own of this.places.keys()) if (!known.has(own)) this.places.delete(own);
    if (now - this.asked >= LOOKS) {
      this.asked = now;
      this.unlit = new Set(near.flatMap(({ own, plot }) => (dark(plot.middle) ? [own] : [])));
    }

    const agents: Extra[] = [],
      touches: LiveTouch[] = [],
      lights: NightLight[] = [];
    let [sits, burning] = [0, 0];
    for (const front of near) {
      const share = tablesTaken(front.street, { minutes, weekday });
      const open = !scene.gale && isOut(front, share);
      const hour: Hour = { time, taken: Math.min(1, share * 1.1), rain };
      let place = this.places.get(front.own);
      if (!place) this.places.set(front.own, (place = this.find(front, open, hour)));
      if (rain < EVENING.rain) place.wet = undefined;
      else place.wet ??= time;
      const wetFor = place.wet === undefined ? 0 : time - place.wet;
      for (const table of place.tables) step(table, front, open, hour, wetFor);
      const out = place.tables.some(({ stage }) => stage !== 'stored');
      if (!out && !open) continue;

      const lit = !this.unlit.has(front.own);
      if (wide < FAR.strings) touches.push(strings(front, lit, front.own));
      if (lit) lights.push(lightOf(front));
      this.people(place, scene, agents);
      sits += place.tables.filter(({ stage }) => stage === 'sits').length;
      if (front.grill) {
        const burns = open && wetFor < 2;
        if (burns) burning++;
        agents.push(...atGrill(front, burns, time).slice(0, wide < FAR.waiters ? 2 : 1));
        if (burns && wide < FAR.smoke) touches.push(smoke(front, time, wind, front.own + 1));
      }
    }
    this.agents = this.talk(agents, near, scene);
    this.touches = touches;
    this.lights = lights;
    this.seen = [
      ...(sits ? (['night-tables'] as const) : []),
      ...(burning ? (['grills'] as const) : []),
    ];
  }

  private find(front: Front, open: boolean, hour: Hour): Place {
    return {
      front,
      tables: front.tables.map((seat) => found(seat, open, hour)),
      wet: hour.rain >= EVENING.rain ? -Infinity : undefined,
      bikes: front.bikes
        .filter((seat) => open && stands(seat, hour.taken))
        .map((seat) => ({ seat, agent: bike(front, seat) })),
    };
  }

  /** Everybody at a place, and from afar as many as have room beside each other. */
  private people(place: Place, { time, wide, tall, leans, paintOf }: NightScene, out: Extra[]) {
    const { front, tables, bikes } = place;
    const [wx, wy] = front.plot.way.map(Math.abs) as [number, number];
    // How far apart characters are along the front and across it, m.
    const [cols, rows] = ROOM.table;
    const reach = (x: number, y: number) =>
      Math.min((cols * wide) / Math.max(x, 1e-3), (rows * tall) / Math.max(y, 1e-3));
    const each = Math.max(1, Math.round(reach(wx, wy) / TABLE.along)),
      every = Math.max(1, Math.round(reach(wy, wx) / TABLE.across));
    const look = { time, leans, paintOf };
    for (const table of tables) {
      const [column, row] = [(table.seat.own - front.own - 100) & 31, (table.seat.own - front.own - 100) >> 5]; // prettier-ignore
      if (column % each || row % every) continue;
      show(table, front, look, out);
    }
    if (wide < FAR.waiters) {
      const one = waiter(front, tables, time);
      if (one) out.push(one);
    }
    const gap = Math.min((ROOM.bike * wide) / Math.max(wx, 1e-3), (ROOM.bike * tall) / Math.max(wy, 1e-3)); // prettier-ignore
    const next = Math.max(1, Math.ceil(gap / BIKES.along - 0.25));
    for (const { seat, agent } of bikes) if ((seat.own - front.own) % next === 0) out.push(agent);
  }

  /** Has one of them say something, and those that the visitor clicked. */
  private talk(agents: Extra[], near: readonly Front[], { time, wide }: NightScene): Extra[] {
    const { every, lasts } = SAYS;
    const turn = Math.floor(time / every);
    const tables = agents.filter(({ fieldLabel, drawn }) => drawn && fieldLabel?.startsWith('People')); // prettier-ignore
    const { poked } = this;
    if (poked && time > poked.until) this.poked = undefined;
    if (!tables.length || wide > FAR.waiters) return agents;
    const says = time - turn * every < lasts ? tables[Math.floor(sample(turn, 0, TAGS.says) * tables.length)] : undefined; // prettier-ignore
    if (!says) return agents;
    const kind = near.find(({ plot, half, deep }) => {
      const [x, y] = plot.of([says.lng, says.lat]);
      return Math.abs(x) <= half + 1 && y >= 0 && y <= deep;
    })?.kind;
    const moods = MOODS[kind ?? 'eatery'];
    const mood = moods[Math.floor(sample(turn, 1, TAGS.mood) * moods.length)]!;
    const i = agents.indexOf(says);
    agents[i] = { ...says, emoji: { id: `nightlife/${says.drawSeed}/${turn}`, subject: 'person', mood } }; // prettier-ignore
    return agents;
  }

  clear() {
    this.places.clear();
    this.last = this.poked = undefined;
    if (this.agents.length || this.touches.length || this.lights.length)
      this.agents = this.touches = this.lights = this.seen = [];
  }
}

function within([lng, lat]: readonly [number, number], [west, south, east, north]: LngLatBounds) {
  const up = MARGIN / 111_320,
    aside = up / Math.cos((lat * Math.PI) / 180);
  return lng > west - aside && lng < east + aside && lat > south - up && lat < north + up;
}
