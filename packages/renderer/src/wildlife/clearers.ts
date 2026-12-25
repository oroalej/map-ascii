/**
 * The crew that clears a bridge of water hyacinths (SPEC.md §4 "Water"): two small boats that lie by the
 * bank above the pile (river/jams.ts) until it covers the river. Then they go along its edge from the one
 * bank to the other: one paddles, the other hauls the plants out by the armful, and the heap in the boat
 * grows. With the last of it they go back to where they were, and lie there until the next one. Such crews
 * cleared a bridge in Cotabato in 2014 (river/jams.ts).
 */
import { drawSeedOf, sample } from '../life/exhaust';
import { SHIRT_PAINTS } from '../life/people';
import type { VisibleAgent } from '../life/simulate';
import { VEHICLES } from '../life/vehicles';
import { atBridge, JAMS, skewOf, type Jam } from '../river/jams';
import { between } from '../touch/ink';
import type { LiveTouch, Pen } from '../touch/touches';
import { crewOf } from './fisher-look';
import { fits, from } from './fishing-spots';
import { Onlookers } from './onlookers';
import { inside } from './plane';
import type { LngLat, Troop, Wild, WildCue, WildScene } from './scene';
import { Shore } from './shore';

export const CLEARERS = {
  /** Where a character covers more ground than this, m, there are none: from zoom 18 on. */
  far: 1.95,
  /** Where they lie: how far up the river from the bridge past the pile, m, off the bank, and apart. */
  waits: { above: 3.5, bank: 3.2, apart: 6.5 },
  /** Each at its share of the pile's depth as they work, and how far off its edge, m. */
  works: [0.3, 0.85],
  off: 1.1,
  /** How fast they go, m/s, and how soon they turn, 1/s. */
  goes: 1.5,
  turns: 1.4,
  /** How many crews in a view. */
  most: 2,
  /** How far outside the view they are kept, m, and how long two armfuls are apart, s. */
  margin: 30,
  hauls: 3.2,
  /** How far away people see it, m. */
  seen: 40,
} as const;
const LABEL = 'Clearing water hyacinths (simulated)';
const GREENS = [0x55a336, 0x3f9a3c, 0x4a9c3f] as const;
const GAP = 5;
const NOTHING: Wild = {};
const { length: LONG } = VEHICLES.baroto;

/** A boat: up the river from its bridge and from the left bank there, m; and which way its bow is. */
type Boat = { up: number; left: number; way: number };
/** `homes`: how far from the left bank each lies while there is nothing to do, m. */
type Crew = {
  jam: Jam;
  boats: [Boat, Boat];
  homes: readonly number[];
  heard: number;
  heap: number;
};

export class Clearers implements Troop {
  readonly today = true;
  readonly afloat = true;
  private readonly shore = new Shore();
  private readonly watched = new Onlookers('clogged');
  /** By their bridge; `null` where there is no room for them. */
  private crews = new Map<number, Crew | null>();
  private clock = -Infinity;

  update(scene: WildScene): Wild {
    const { clock, wide, bounds, rivers, tiles, river, minutes, agents } = scene;
    const gone = clock - this.clock;
    this.clock = clock;
    const jams = rivers?.jams;
    if (!jams?.length || wide > CLEARERS.far) {
      if (this.crews.size) this.crews.clear();
      return NOTHING;
    }
    if (gone < 0 || gone > GAP) this.crews.clear();
    if (this.shore.update(tiles, river)) this.crews.clear();
    const dt = Math.min(0.25, Math.max(0, gone));
    const added: VisibleAgent[] = [],
      touches: LiveTouch[] = [],
      cues: WildCue[] = [];
    let count = 0,
      fastest = 0;
    for (const jam of jams) {
      const { bridge } = jam;
      // Only where the river is covered now and then.
      if (!jam.crewed || !inside(bounds, bridge.at, CLEARERS.margin)) continue;
      let crew = this.crews.get(bridge.seed);
      if (crew === undefined) this.crews.set(bridge.seed, (crew = this.settle(jam)));
      // A procession on the river has it to itself.
      if (!crew || count++ >= CLEARERS.most) continue;
      if (agents.some(({ kind, event, lng, lat }) => kind === 'boat' && event && inside(bounds, [lng, lat], 200))) continue; // prettier-ignore
      crew.jam = jam;
      const works = jam.cleared > 0;
      crew.heap = works ? jam.cleared : Math.max(0, crew.heap - dt / 60);
      const home = minutes < WORKDAY.from || minutes >= WORKDAY.to;
      crew.boats.forEach((boat, i) => {
        const to = works ? facing(jam, i) : waiting(jam, i, crew.homes[i]!);
        const speed = move(boat, to, dt);
        fastest = Math.max(fastest, speed);
        const place = (up: number, left: number) => placeBy(jam, up, left);
        const there = Math.hypot(boat.up - to.up, boat.left - to.left) < 1.5;
        if (!inside(bounds, place(boat.up, boat.left), 6)) return;
        added.push(...aboard(boat, i, crew, place, { speed, clock, works: works && there, home }));
        if (crew.heap > 0.03) touches.push(heap(boat, i, crew, place));
        if (works && there) touches.push(armful(boat, i, crew, place, clock));
      });
      if (!works || clock < crew.heard) continue;
      const { up, left } = crew.boats[0];
      const [lng, lat] = placeBy(jam, up, left);
      if (crew.heard) cues.push({ kind: 'haul', id: bridge.seed, lng, lat });
      crew.heard = clock + CLEARERS.hauls;
      this.watched.ask(scene, bridge.at, { reach: CLEARERS.seen, chance: 0.7 });
    }
    const changed = this.watched.show(scene);
    if (!added.length && !changed) return NOTHING;
    return {
      ...{ added, touches },
      ...(changed && { changed }),
      ...(cues.length && { cues }),
      ...(fastest > 0.05 && { fastest }),
    };
  }

  /** Where they lie at first: at their work, if somebody comes in the middle of it. */
  private settle(jam: Jam): Crew | null {
    const works = jam.cleared > 0;
    const { wide } = atBridge(jam.bridge, jam.bridge.at);
    const { bank } = CLEARERS.waits;
    const homes: number[] = [];
    for (const i of [0, 1]) {
      // The river may bend away from the bank that it has at the bridge.
      let left: number = bank;
      while (!fits(placeBy(jam, waiting(jam, i, left).up, left), 1.6, this.shore))
        if ((left += 2) > wide - bank) return null;
      homes.push(left);
    }
    const boats = homes.map((left, i): Boat => (works ? facing(jam, i) : waiting(jam, i, left)));
    return { jam, boats: boats as [Boat, Boat], homes, heard: 0, heap: jam.cleared };
  }
  clear() {
    this.crews.clear();
    this.watched.clear();
    this.clock = -Infinity;
    this.shore.update([]);
  }
}
/** When there is anybody in the boats, minutes past midnight: a little longer than they work (atlas/wild.ts `WORKS`). */
const WORKDAY = { from: 6 * 60, to: 17 * 60 + 30 } as const;

/** By the left bank, above all that may pile up, their bows up the river. */
function waiting({ bridge }: Jam, i: number, left: number): Boat {
  const { above, apart } = CLEARERS.waits;
  const up = bridge.deck + JAMS.long + above + i * (LONG / 2 + apart);
  return { up, left, way: 0 };
}
/** At the edge of what is left, bows to it. */
function facing({ bridge, cleared }: Jam, i: number): Boat {
  const { wide } = atBridge(bridge, bridge.at);
  const edge = cleared * (wide + 3) - 1.5;
  // The boat behind works a little back from where the first one is.
  const left = Math.min(wide - 1, Math.max(1, edge)) - CLEARERS.off - LONG / 2 - i * 1.2;
  return {
    up: bridge.deck + 1.6 + JAMS.long * 0.8 * CLEARERS.works[i]!,
    left: Math.max(1.4, left),
    way: Math.PI / 2,
  };
}
/** Brings it closer to where it wants to be; returns how fast it goes, m/s. */
function move(boat: Boat, to: Boat, dt: number): number {
  const [up, left] = [to.up - boat.up, to.left - boat.left];
  const far = Math.hypot(up, left);
  const step = Math.min(far, CLEARERS.goes * Math.min(1, 0.25 + far / 3) * dt);
  if (far > 0.001) {
    boat.up += (up / far) * step;
    boat.left += (left / far) * step;
  }
  // On the way its bow goes first.
  const wants = far > 1.6 ? Math.atan2(left, up) : to.way;
  const turn = Math.atan2(Math.sin(wants - boat.way), Math.cos(wants - boat.way));
  boat.way += turn * (1 - Math.exp(-CLEARERS.turns * dt));
  return dt ? step / dt : 0;
}
type PlaceAt = (up: number, left: number) => LngLat;
/** The place so far up the river from a bridge and from the left bank there: `atBridge` the other way round. */
export function placeBy({ bridge }: Jam, up: number, left: number): LngLat {
  const { left: middle } = atBridge(bridge, bridge.at);
  const right = left - middle;
  const back = -up - right * skewOf(bridge);
  const { at, east, south } = bridge;
  // `south` runs down the map: back and right of the flow, in meters east and north.
  return from(at, back * east - right * south, -(back * south + right * east));
}

type Now = { speed: number; clock: number; works: boolean; home: boolean };
function aboard({ up, left, way }: Boat, i: number, { jam }: Crew, place: PlaceAt, now: Now): VisibleAgent[] {
  const { speed, clock, works, home } = now;
  const seed = drawSeedOf(jam.bridge.seed, i);
  const look = crewOf(seed);
  const [u, v] = [Math.cos(way), Math.sin(way)];
  const at = (ahead: number, right = 0): [number, number] => [...place(up + u * ahead - v * right, left + v * ahead + u * right)];
  const all = { known: 'clearers', fieldLabel: LABEL } as const;
  const [lng, lat] = place(up, left);
  const boat: VisibleAgent = {
    ...{ kind: 'boat', vehicle: 'baroto', lng, lat, flap: 0, ...all },
    ...{ ahead: at(1), side: at(0, 1), paint: look.paint, drawSeed: look.boat },
    ...(speed > 0.3 && { wake: Math.min(1, speed / 2.5) }),
  };
  if (home) return [boat];
  const who = (ahead: number, tag: number, more: Partial<VisibleAgent>, figure: 'rower' | 'seated' | 'adult'): VisibleAgent => {
    const [x, y] = at(ahead);
    return {
      ...{ kind: 'person', aboard: true, lng: x, lat: y, flap: 0, ...all, ahead: at(ahead + 1) },
      drawSeed: drawSeedOf(look.who, tag),
      people: [{ figure, paint: tag ? SHIRT_PAINTS[(seed >>> 5) % SHIRT_PAINTS.length]! : look.shirt, lateral: 0, back: 0, flap: 0 }],
      ...more,
    };
  };
  const paddles = speed > 0.12;
  const stroke = paddles ? ((Math.floor(clock * 1.7 + i) & 1) as 0 | 1) : 0;
  // The one in the bow bends down to the plants, and hauls them in with one hand and then the other.
  const turn = ((clock + i * 1.4) % CLEARERS.hauls) / CLEARERS.hauls;
  const fishes = turn < 0.3 ? 5 : 3 + (Math.floor(turn * 7) & 1);
  return [
    boat,
    who(1.15, 0, works ? { fishes } : {}, works ? 'adult' : 'seated'),
    who(-1.35, 1, { stroke }, paddles || works ? 'rower' : 'seated'),
  ];
} // prettier-ignore

/** What they have in the boat already. */
function heap({ up, left }: Boat, i: number, { heap: high, jam }: Crew, place: PlaceAt): LiveTouch {
  const seed = drawSeedOf(jam.bridge.seed, 8 + i);
  return {
    ...{
      id: seed,
      at: place(up, left),
      seconds: Infinity,
      age: 0,
      layer: 'over',
      floats: true,
      glides: true,
    },
    draw: (pen: Pen) => {
      const across = Math.max(1, Math.round((0.5 + 1.1 * high) / pen.wide));
      const down = Math.max(1, Math.round((0.4 + 0.6 * high) / pen.tall));
      for (let row = 0; row < down; row++)
        for (let col = 0; col < across; col++) {
          const luck = sample(seed, row * 16 + col, 891);
          const flower = luck > 0.9;
          pen.mark(flower ? '*' : luck < 0.5 ? '&' : '%', col - (across - 1) / 2, row - (down - 1) / 2, flower ? 0xa678ff : GREENS[Math.floor(luck * 3)]!); // prettier-ignore
        }
    },
  };
}
/** And what is on its way in, from the edge of the pile over the bow. */
function armful({ up, left, way }: Boat, i: number, { jam }: Crew, place: PlaceAt, clock: number): LiveTouch {
  const turn = ((clock + i * 1.4) % CLEARERS.hauls) / CLEARERS.hauls;
  const share = Math.max(0, (turn - 0.3) / 0.7);
  const far = between([LONG / 2 + 1, 0.8], share);
  const at = place(up + Math.cos(way) * far, left + Math.sin(way) * far);
  return {
    ...{ id: drawSeedOf(jam.bridge.seed, 12 + i), at, seconds: Infinity, age: 0, layer: 'over', floats: true, glides: true },
    draw: ({ mark, wide }: Pen) => {
      if (turn < 0.2) return;
      mark('&', 0, 0, GREENS[1]);
      if (wide < 0.6) mark('%', 1, 0, GREENS[0]);
      // Water runs off it.
      if (wide < 0.45 && share < 0.6) mark("'", 0, 1, 0xa9d8ee);
    },
  };
} // prettier-ignore
