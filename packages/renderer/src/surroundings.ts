import {
  lifeClasses,
  markerClasses,
  renderClasses,
  roofClasses,
  type RenderClass,
} from './classes';
import type { FieldStep } from './fields/farms';
import type {
  EmojiMood,
  HistoryPosition,
  HistoryScene,
  ProcessionRoute,
  RainKind,
  SceneAct,
  SceneActKind,
  TileAddress,
} from '@atlas/shared';
import type { FestiveSound, FestiveTapKind } from './festive/types';
import type { LifeFocus } from './focus';
import type { StreetFixture } from './life/fixtures';
import type { FolkloreSprite } from './life/folklore';
import type { FormationPlace } from './life/formation-places';
import type { Strike } from './life/lightning';
import type { LngLatBounds } from './life/procession';
import type { VisibleAgent } from './life/simulate';
import type { TapAction, TapReply } from './life/tap';
import type { Ringing } from './church-bells';
import type { TrainHorn } from './life/train-horns';
import type { DogVoice } from './life/barking';
import type { Playing } from './playbill';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from './raster/tile-space';
import { isShown, since } from './scenes/when';
import type { Fowl } from './touch/brood';
import type { GroundReply } from './touch/touches';
import type { Chorus, Swarm } from './wildlife/scene';

/** The edge of a rain on its way: how hard it rains behind it, 0-1, in how many seconds it is here, and which side it comes from, -1 (left) to 1. */
export type RainEdge = { hard: number; comes: number; side: number };

/** What is in and around the view now, for sound (`Atlas.getSurroundings`). */
export type Surroundings = {
  zoom: number;
  /** [west, south, east, north] of the view. */
  bounds: LngLatBounds;
  /** Someone can see the map; it stands still otherwise. */
  watched: boolean;
  /** The local time the map shows, in minutes past midnight, and its weekday (0 = Sunday). */
  minutes: number;
  weekday: number;
  /** Whether schools have classes that day, once the city's school calendar is here. */
  classes?: boolean | undefined;
  /** The city's month now, 1-12. */
  month: number;
  /** Degrees above the horizon. */
  sunAltitude: number;
  /** How hard it rains, 0-1, and the wind's strength, both 0 with reduced motion. */
  rain: number;
  wind: number;
  /** The edge of a hard rain that is still on its way over the roofs to the middle of the view (life/rain-front.ts). */
  rainEdge?: RainEdge | undefined;
  /** What kind of rain it is, until its last drop is down. */
  rainKind?: RainKind | undefined;
  /** How wet the streets are, 0-1: they dry slowly after the rain (life/rain.ts). */
  wet: number;
  /** How thick the morning's fog is around the middle of the view, 0-1 (life/street-fog.ts). */
  fog: number;
  /** How deep the water stands on a street at a place after long rain, m; 0 where it is dry (life/flood.ts). */
  flooded: (lng: number, lat: number) => number;
  /** Whether that has left mud at a place, on a street or `beside` it, where less of it lies (life/mire.ts). */
  muddy: (lng: number, lat: number, beside: boolean) => boolean;
  /** How far into a gust the middle of the view is, 0 in a lull to 1 at its crest (life/gusts.ts). */
  gust: number;
  /** How much of the middle of the view lies under the clouds on the mountain, 0-1 (mountain/). */
  cloud: number;
  /** How gray a dry day is (life/gray-days.ts), 0-1; none of it at night. */
  gray: number;
  /**
   * Rain on that mountain, 0-1 each: how much of the view its dark clouds are over, how hard it rains
   * on the slopes in view, and how far the river in the city has risen from it.
   */
  mountainRain: { dark: number; rain: number; rise: number };
  /** How near the view is to a waterfall on it, 0-1, and how much water comes down that (mountain/falls.ts). */
  falls: { near: number; flow: number };
  /** The last lightning of a storm, whose thunder is on its way or has rolled away. */
  strike?: Strike | undefined;
  /** Where it rains from the visitor's little clouds, and how hard, 0-1 (touch/cloud.ts). */
  showers: readonly { lng: number; lat: number; rain: number }[];
  /**
   * How loud the rainwater is that runs down the streets near the middle of the view, 0-1, and on
   * which side, -1 (left) to 1 (right); left out while there is none (runoff/reach.ts).
   */
  runoff?: { loud: number; side: number } | undefined;
  /** Traffic lights in view that have broken down, and blink amber; how long ago one lit up, s. */
  faults: readonly { lng: number; lat: number; lit: number }[];
  /** The agents last drawn; none with Life off. */
  agents: readonly SoundingAgent[];
  /** What an event under way is, wherever it is. */
  event?: ProcessionRoute['kind'] | undefined;
  /** The event is played as a time-lapse, so its clock runs through hours in minutes. */
  replay: boolean;
  /** Its people who are drawn but aren't agents (life/formation-places.ts). */
  formation: readonly FormationPlace[];
  /** Fireworks in the air: where, in half-views from the center to the right and down, and seconds since they broke. */
  bursts: readonly { id: number; x: number; y: number; age: number }[];
  /** What today's events and seasons sound like beyond their people (festive.ts), in view or not. */
  festive: readonly FestiveSound[];
  /** What a scene of the timeline, or an old year's everyday life, is showing now. */
  scene: readonly SoundingAct[];
  /** Loaded places that make a sound of their own, in view or not. */
  places: readonly SoundingPlace[];
  /** The view shows a year before today's map begins (`CityHistory.mapFrom`). */
  past: boolean;
  /** The middle of the view is in a brownout (power/outage.ts). */
  dark: boolean;
  /** The share (0-1) of the view's cells each class covers. */
  cover: Readonly<Partial<Record<RenderClass, number>>>;
  /** Mapped shops per square kilometer of the view; 0 from too far up to know them (below z15). */
  shops: number;
  /** What covers the ground within `EARSHOT_M` of the view's middle, the nearer the more of it. */
  nearby: Nearby;
  /** The same of the ground right below the visitor, within `BELOW_M`. */
  below: Nearby;
  /** What is underfoot at a place on the ground; nothing outside the view. */
  underfoot: (lng: number, lat: number) => Underfoot | undefined;
  /** How many meters of buildings stand between the middle of the view and a place on the ground. */
  wallsTo: (lng: number, lat: number) => number;
  /** How closely tall buildings stand around the middle of the view, 0-1. */
  tall: () => number;
  /**
   * How much of the ground within `SETTLED_M` of the view's middle is settled, 0-1, and not open
   * country; 0 in a city whose parts aren't told apart (quarters.ts).
   */
  settled: () => number;
  /** How many buildings of the loaded tiles stand within each of `HOUSES_M` of the view's middle. */
  houses: () => HousesAround;
  /** The horns that trains have blown in the last moments, in view or not (life/train-horns.ts). */
  trainHorns: readonly TrainHorn[];
  /** The dogs that have just barked in a round at night, or howled at a siren (life/barking.ts), in view or not. */
  dogs: readonly DogVoice[];
  /** The church bells that ring by the city's clock, all of them at once (church-bells.ts). */
  ringing?: Ringing | undefined;
  /** The frogs drawn after rain (wildlife/frogs.ts): who has called, and how far they are hushed. */
  frogs: Chorus;
  /** The flocks at sunset that are in the air (wildlife/swallows.ts), in view or close to it. */
  swarms: readonly Swarm[];
  /** The streetlights that winged termites whirl around (wildlife/termites.ts), and how many do, 0-1. */
  lampSwarms?: readonly { at: readonly [number, number]; strength: number }[] | undefined;
  /** Homes in view where a television is on now, the nearest first and only a few (drawings/homes.ts). */
  televisions?: readonly (readonly [number, number])[] | undefined;
};
/** Each class's share (0-1), and where it lies across the view on average, -1 (left) to 1 (right). */
export type Nearby = Readonly<Partial<Record<RenderClass, { share: number; side: number }>>>;
/** The class of the ground somewhere, if any is mapped, and whether a street runs right beside it. */
export type Underfoot = { cls: RenderClass | undefined; street: boolean };
export type SoundingAgent = Pick<
  VisibleAgent,
  | 'kind'
  | 'lng'
  | 'lat'
  | 'vehicle'
  | 'parked'
  | 'wails'
  | 'dim'
  | 'wake'
  | 'bird'
  | 'people'
  | 'prop'
  | 'branch'
  | 'event'
  | 'line'
  | 'beacon'
  | 'wreck'
  | 'skids'
  | 'backs'
  | 'starts'
  | 'hauls'
  | 'arm'
  | 'tow'
  | 'peddler'
  | 'fieldLabel'
  | 'kite'
  | 'fowl'
  | 'emoji'
  | 'rider'
  | 'bag'
  | 'hails'
  | 'work'
  | 'worked'
  | 'works'
  | 'builds'
  | 'loading'
  | 'tips'
  | 'engine'
  | 'backing'
  | 'inspectionId'
  | 'drawSeed'
  | 'aboard'
  /** How fast a motor vehicle or whoever wades goes, m/s, where it is told. */
  | 'speed'
  | 'resting'
  | 'rest'
  | 'known'
  | 'tarp'
  | 'parking'
  | 'lamps'
>;
/** Something on the map answered a click or tap (`AtlasEventMap.interact`). */
export type Interaction = { lng: number; lat: number } &
  /** `reply`: how they took it, when the simulation still knew them. */
  (
    | { kind: 'agent'; agent: SoundingAgent; reply?: TapReply }
    | GroundReply
    | { kind: 'folklore'; figure: FolkloreSprite['kind'] }
    /**
     * A cloud on the mountain was blown open; `again`: so many times just before, there; `rains`:
     * that has made it rain, or it did already.
     */
    | { kind: 'cloud'; again: number; rains: boolean }
    /** The visitor's little rain cloud came, or was sent off (atlas/little-cloud.ts). */
    | { kind: 'raincloud'; comes: boolean }
    /** A waterfall on it; `flow`: how much comes down, 0-1. */
    | { kind: 'falls'; flow: number }
    /** A school or a church lets everybody out, and rings its `bell`, a building's id, if it has one. */
    | { kind: 'letout'; of: 'school' | 'church'; bell?: string }
    /** A rice farm goes on to its next step. */
    | { kind: 'farm'; step: FieldStep }
    /** A streetlight went on or off. */
    | { kind: 'lamp'; on: boolean }
    /**
     * The power of a block went out, or came back; `crowd`: with anyone near to say so. A storm that
     * is the cause of it brings down the line there (storm/cuts.ts), which gives off `sparks` until
     * it is mended: one burst after another, more or less `loud`, 0-1.
     */
    | { kind: 'outage'; on: boolean; crowd: boolean; cause?: 'storm' }
    | { kind: 'sparks'; loud: number }
    /**
     * A storm takes a sheet of iron off a roof (storm/roofs.ts): it flaps, tears off and lands. Later
     * a stone `weighs` down the tarp over the hole, one after another.
     */
    | { kind: 'roofing'; did: 'flaps' | 'tears' | 'lands' | 'weighs' }
    /** The tarp of a billboard (billboards/) flaps, tears off in a storm, and comes down. */
    | { kind: 'billboard'; did: 'flaps' | 'tears' | 'lands' }
    /** What stands on a map that leans (raised/) was clicked: a gate or a wall, or a thing under a roof on columns. */
    | { kind: 'stands'; of: 'court' | 'pumps' | 'roof' | 'gate' | 'wall' | 'fence' | 'hedge' }
    /** What people have outside in the evening (nightlife/) was clicked. */
    | { kind: 'nightlife'; of: 'table' | 'guest' | 'empty' | 'waiter' | 'grill' | 'bike' }
    /** Something in a burning house breaks: a beam, or a window (fire/sight.ts); or a click has it catch fire. */
    | { kind: 'fire'; did: 'cracks' | 'bursts' | 'catches' }
    /** A wave slaps against a wall or a fence (storm/swells.ts), more or less hard, 0-1. */
    | { kind: 'slap'; force: number; fence: boolean }
    /** So many houses of a block cheer, as its light is back (storm/cheers.ts). */
    | { kind: 'cheers'; houses: number }
    /**
     * A storm drain was clicked (storm/drains.ts): its leaves are out, and the water over it goes down
     * or there was none, or it was open and something drops into it.
     */
    | { kind: 'drain'; did: 'cleared' | 'raked' | 'plop' }
    /**
     * A traffic light was pressed (life/signals.ts): its street's turn ends, or it is still clearing,
     * or only blinks for the night, and nothing changes; or its controller breaks down, is dead to
     * more clicks, and later works again without one.
     */
    | { kind: 'signal'; went: 'changed' | 'busy' | 'broke' | 'dead' | 'mended' }
    /** The visitor's flashlight was switched, where it shines (touch/flashlight.ts). */
    | { kind: 'flashlight'; on: boolean }
    /**
     * A chicken was clicked (touch/chickens.ts): the rooster of its yard crows so many s after, unless
     * they need a rest, and then the others that answer him, each with its own voice, its `seed`.
     * `laid`: a hen has left an egg. `woken`: who looks out of a window because of it, and when.
     */
    | {
        kind: 'crow';
        who: Fowl['who'];
        seed: number;
        laid?: boolean;
        after?: number;
        answers: readonly { seed: number; lng: number; lat: number; after: number }[];
        woken?: { mood: EmojiMood; comes: number };
      }
    /** Something of an event or a season answered (festive/). */
    | { kind: 'festive'; of: FestiveTapKind }
    /** Someone is petted, picked up, or down again; `water`: they fell into it. */
    | { kind: 'pet' | 'lift' | 'land'; agent: SoundingAgent; water?: true }
    | { kind: Exclude<TapAction, 'agent' | 'folklore' | 'signal'> }
  );
export type SoundingPlace = {
  /**
   * A `generator` runs beside a building without power (storm/generators.ts), the `wire` of a line
   * that is down has power (storm/cuts.ts), a `whirl` turns over a storm drain (storm/whirls.ts),
   * and rainwater runs down a `drain` (storm/drains.ts). The river curls in an
   * `eddy` behind a bridge's post (river/index.ts), and a creek or a street in flood is a `torrent`.
   * A house is on `fire` (fire/sight.ts), a line of fire creeps through `stubble`
   * (fields/burning.ts), a `thresher` runs at the edge of a harvest (fields/crews/threshers.ts), a `hose` and the `pump` of a fire truck run, and it all steams.
   * The transformers of a `substation` hum, and its wet wires crackle with a `corona` (grounds/power/).
   * The `fans` of long barns and the vents of a factory run (grounds/works/).
   * People sit at `tables` outside in the evening, with a `grill` and `karaoke` from inside (nightlife/).
   */
  kind:
    | 'carnival'
    | 'christmas-tree'
    | 'drain'
    | 'eddy'
    | 'ghost'
    | 'generator'
    | 'whirl'
    | 'wire'
    | 'fire'
    | 'stubble'
    | 'thresher'
    | 'hose'
    | 'steam'
    | 'torrent'
    | 'pump'
    | 'substation'
    | 'corona'
    | 'fans'
    | 'tables'
    | 'karaoke'
    | 'grill';
  lng: number;
  lat: number;
  /** How strong it is, 0-1, where that isn't always the same. */
  force?: number;
};

/** Something that happens in a scene: where, and how many seconds ago it began. */
export type SoundingAct = { kind: SceneActKind; lng: number; lat: number; time: number };

/**
 * The acts that are on in what plays, seen at so many m a character: of a year's everyday life only
 * what is drawn from there. A storm is wherever `middle` is.
 */
export function soundingActs(
  { of, time, everyday }: Playing,
  middle: HistoryPosition,
  wide: number,
): SoundingAct[] {
  return of.acts.flatMap((act) => {
    const at = since(act, time);
    if (at === undefined || (everyday && !isShown(act, wide))) return [];
    const [lng, lat] = placeOf(act) ?? middle;
    return [{ kind: act.kind, lng, lat, time: at }];
  });
}
/** What the legend calls who is in an act of everyday life; not everything has a row. */
function groupsOf(act: SceneAct): readonly LifeFocus[] {
  switch (act.kind) {
    case 'crowd':
    case 'walk':
    case 'strollers':
    case 'everyday':
      return ['people'];
    case 'stalls':
      return ['people', 'vendors'];
    case 'boats':
      return ['boats'];
    case 'drive':
      return ['traffic'];
    case 'train':
      return ['trains'];
    case 'animals':
      if (act.of === 'dog') return ['pets'];
      return act.of === 'bird' || act.of === 'egret' ? ['birds'] : [];
    default:
      return [];
  }
}
/** Who of an old year's everyday life is in view, for the legend. */
export function groupsInView(
  { of, time, everyday }: Playing,
  [west, south, east, north]: LngLatBounds,
  wide: number,
): LifeFocus[] {
  if (!everyday) return [];
  const seen = new Set<LifeFocus>();
  for (const act of of.acts) {
    const place = placeOf(act);
    if (!place || since(act, time) === undefined || !isShown(act, wide)) continue;
    const [lng, lat] = place;
    if (lng < west || lng > east || lat < south || lat > north) continue;
    for (const group of groupsOf(act)) seen.add(group);
  }
  return [...seen];
}
/** Where an act is: its middle, or halfway along its path. */
function placeOf(act: HistoryScene['acts'][number]): HistoryPosition | undefined {
  if ('at' in act) return act.at;
  const line =
    'path' in act
      ? act.path
      : 'line' in act
        ? act.line
        : 'along' in act
          ? act.along
          : 'ring' in act
            ? act.ring
            : 'spots' in act
              ? act.spots
              : 'shooters' in act
                ? act.shooters
                : undefined;
  return line?.[line.length >> 1];
}

let placedFor: readonly StreetFixture[] | undefined;
let placed: ReadonlyMap<string, SoundingPlace> = new Map();
/**
 * The Christmas trees among the fixtures and one place per carnival, at its carousel where it has
 * one; found again only when the fixtures change. `isOn` leaves out what is shut at this hour.
 */
export function fixturePlaces(
  fixtures: readonly StreetFixture[],
  isOn: (installation: string) => boolean,
): SoundingPlace[] {
  if (fixtures !== placedFor) findPlaces(fixtures);
  return [...placed].flatMap(([installation, place]) => (isOn(installation) ? [place] : []));
}
function findPlaces(fixtures: readonly StreetFixture[]) {
  placedFor = fixtures;
  const found = new Map<string, SoundingPlace>();
  for (const fixture of fixtures) {
    // Without power a tree's music box is silent.
    if (fixture.kind !== 'season-installation' || fixture.out) continue;
    const { record } = fixture;
    if (record.kind !== 'carnival' && record.kind !== 'christmas-tree') continue;
    const carousel = record.kind === 'carnival' && record.style === 'carousel';
    if (found.has(record.installation) && !carousel) continue;
    const [lng, lat] = record.at;
    found.set(record.installation, { kind: record.kind, lng, lat });
  }
  placed = found;
}

/** The shells on screen that have broken (fireworks-layout.ts `fireworkShells`). */
export function fireworkBursts(
  shells: Float32Array,
  flights: Float32Array,
  width: number,
  height: number,
): Surroundings['bursts'][number][] {
  const out = [];
  for (let i = 0; i * 2 + 1 < flights.length; i++) {
    const rise = flights[i * 2 + 1]!;
    const age = flights[i * 2]! - rise;
    if (rise > 0 && age >= 0)
      out.push({
        id: shells[i * 4 + 2]!,
        x: (2 * shells[i * 4]!) / width - 1,
        y: (2 * shells[i * 4 + 1]!) / height - 1,
        age,
      });
  }
  return out;
}

/** How many of these lie in the view, per square kilometer of it. */
export function density(
  [west, south, east, north]: LngLatBounds,
  places: readonly { lng: number; lat: number }[],
) {
  const inside = places.filter(
    ({ lng, lat }) => lng >= west && lng <= east && lat >= south && lat <= north,
  ).length;
  const kmPerDegree = 111.2;
  const across = (east - west) * kmPerDegree * Math.cos((((south + north) / 2) * Math.PI) / 180);
  return inside && inside / (across * (north - south) * kmPerDegree);
}

/** Each class's share of a tally (classes.ts `classTally`), empty cells counting in the total. */
export function classCover(tally: Uint32Array): Surroundings['cover'] {
  let total = 0;
  for (const count of tally) total += count;
  const cover: Partial<Record<RenderClass, number>> = {};
  for (const [i, cls] of renderClasses.entries()) {
    const count = tally[i + 1]!;
    if (count) cover[cls] = count / total;
  }
  return cover;
}

/** How far from the middle of the view the ground itself is heard: water, leaves, homes. */
export const EARSHOT_M = 120;
/** The same for what they are right above, and hear the rain fall on. */
export const BELOW_M = 35;
/** How far round the middle of the view tells whether it is out of town. */
export const SETTLED_M = 300;
/** Within how far of the middle of the view its houses are counted: close by, and round about. */
export const HOUSES_M = { near: 120, wide: 300 } as const;
export type HousesAround = { near: number; wide: number };

/** What lies around the middle of a class-buffer read `width` cells wide, `cell` meters each. */
export function classesNearby(
  texels: Uint8Array,
  width: number,
  cell: { w: number; h: number },
  reach = EARSHOT_M,
): Nearby {
  const height = texels.length / 4 / width;
  const [midX, midY] = [(width - 1) / 2, (height - 1) / 2];
  const [reachX, reachY] = [reach / cell.w, reach / cell.h];
  const weights = new Float64Array(256);
  const sides = new Float64Array(256);
  let total = 0;
  const [top, bottom] = [Math.max(0, midY - reachY), Math.min(height - 1, midY + reachY)];
  const [left, right] = [Math.max(0, midX - reachX), Math.min(width - 1, midX + reachX)];
  for (let y = Math.ceil(top); y <= bottom; y++)
    for (let x = Math.ceil(left); x <= right; x++) {
      const away = Math.hypot((x - midX) / reachX, (y - midY) / reachY);
      if (away >= 1) continue;
      const weight = (1 - away) ** 2;
      const id = texels[4 * (y * width + x)]!;
      total += weight;
      weights[id]! += weight;
      sides[id]! += weight * (x - midX);
    }
  const nearby: Partial<Record<RenderClass, { share: number; side: number }>> = {};
  for (const [i, cls] of renderClasses.entries()) {
    const weight = weights[i + 1]!;
    if (weight)
      nearby[cls] = {
        share: weight / total,
        side: midX && sides[i + 1]! / weight / midX,
      };
  }
  return nearby;
}

/** Which class ids are buildings, by the id: it is asked for every cell on every line. */
const WALLS = new Uint8Array(256);
for (const cls of roofClasses) WALLS[renderClasses.indexOf(cls) + 1] = 1;
/**
 * How many meters of buildings a straight line from the middle of a class-buffer read like that of
 * `classesNearby` to a cell of it runs through. The ones either end lies in don't count: the visitor
 * is over theirs, and what sounds in the other is heard at its own wall.
 */
export function wallsBetween(
  texels: Uint8Array,
  width: number,
  cell: { w: number; h: number },
  [toX, toY]: readonly [number, number],
): number {
  const height = texels.length / 4 / width;
  const [fromX, fromY] = [width / 2, height / 2];
  const steps = Math.ceil(Math.max(Math.abs(toX - fromX), Math.abs(toY - fromY)));
  if (!steps) return 0;
  const step = Math.hypot((toX - fromX) * cell.w, (toY - fromY) * cell.h) / steps;
  let [walls, here, outside] = [0, 0, false];
  for (let i = 0; i <= steps; i++) {
    const x = Math.floor(fromX + ((toX - fromX) * i) / steps);
    const y = Math.floor(fromY + ((toY - fromY) * i) / steps);
    if (x < 0 || y < 0 || x >= width || y >= height) break;
    if (WALLS[texels[4 * (y * width + x)]!]) {
      if (outside) here += step;
    } else {
      outside = true;
      walls += here;
      here = 0;
    }
  }
  return walls;
}

/** The tiles around, with their roofs where they have any. */
export type RoofTiles = readonly {
  tile: TileAddress;
  life: {
    roofs?: {
      items: readonly { id: string; anchor: { x: number; y: number }; height?: number }[];
    };
  };
}[];

/** From how high on a building counts as tall, m, and in full; how near, m; and how many are all of it. */
const TALL = { from: 7, full: 14, within: 160, all: 3 } as const;
/** How closely tall buildings stand around a place, 0-1: what throws an echo back. */
export function tallAround(tiles: RoofTiles, lng: number, lat: number): number {
  const [perLng, perLat] = [111_200 * Math.cos((lat * Math.PI) / 180), 111_200];
  const seen = new Set<string>();
  let sum = 0;
  for (const { tile, life } of tiles)
    for (const { id, anchor, height = 0 } of life.roofs?.items ?? []) {
      if (height <= TALL.from || seen.has(id)) continue;
      const [east, north] = tileToLngLat(tile, anchor);
      const away = Math.hypot((east - lng) * perLng, (north - lat) * perLat) / TALL.within;
      if (away >= 1) continue;
      seen.add(id);
      sum += Math.min(1, (height - TALL.from) / (TALL.full - TALL.from)) * (1 - away);
    }
  return Math.min(1, sum / TALL.all);
}

/** How many buildings have their middle within each of `HOUSES_M` of a place, each once. */
export function housesAround(tiles: RoofTiles, lng: number, lat: number): HousesAround {
  const [near, wide] = [new Set<string>(), new Set<string>()];
  for (const { tile, life } of tiles) {
    // In the tile's own units, so that thousands of roofs cost a subtraction each.
    const at = lngLatToTile(tile, lng, lat);
    const unit = metersPerUnit(tile);
    const reach = HOUSES_M.wide / unit;
    if (at.x < -reach || at.y < -reach || at.x > EXTENT + reach || at.y > EXTENT + reach) continue;
    for (const { id, anchor } of life.roofs?.items ?? []) {
      const away = Math.hypot(anchor.x - at.x, anchor.y - at.y) * unit;
      if (away >= HOUSES_M.wide) continue;
      wide.add(id);
      if (away < HOUSES_M.near) near.add(id);
    }
  }
  return { near: near.size, wide: wide.size };
}

/** What stands on the ground or hangs over it: people walk by or under it. */
const LOOK_PAST: ReadonlySet<RenderClass | undefined> = new Set<RenderClass>([
  ...markerClasses,
  ...lifeClasses,
  'tree',
  'tree_crown',
  'barrier',
  'entrance',
  'furniture',
  'seating',
  'admin_city',
  'admin_subdivision',
  'place_label',
  'coastline',
]);
const STREETS: ReadonlySet<RenderClass | undefined> = new Set<RenderClass>([
  'road_major',
  'road_mid',
  'road_minor',
]);
/** How far to look for ground under a crown, and for the street a sidewalk belongs to. */
const LOOK_M = 4;

/** The ground at a (fractional) cell of a class-buffer read like that of `classesNearby`. */
export function groundUnder(
  texels: Uint8Array,
  width: number,
  cell: { w: number; h: number },
  [atX, atY]: readonly [number, number],
): Underfoot | undefined {
  const height = texels.length / 4 / width;
  const [midX, midY] = [Math.floor(atX), Math.floor(atY)];
  if (midX < 0 || midY < 0 || midX >= width || midY >= height) return;
  const classAt = (x: number, y: number) => renderClasses[texels[4 * (y * width + x)]! - 1];
  const [reachX, reachY] = [Math.ceil(LOOK_M / cell.w), Math.ceil(LOOK_M / cell.h)];
  let cls = classAt(midX, midY);
  let nearest = Infinity;
  let street = false;
  for (let y = Math.max(0, midY - reachY); y <= Math.min(height - 1, midY + reachY); y++)
    for (let x = Math.max(0, midX - reachX); x <= Math.min(width - 1, midX + reachX); x++) {
      const away = Math.hypot((x - midX) * cell.w, (y - midY) * cell.h);
      if (away > LOOK_M) continue;
      const found = classAt(x, y);
      street ||= STREETS.has(found);
      if (away >= nearest || LOOK_PAST.has(found)) continue;
      nearest = away;
      cls = found;
    }
  return { cls, street };
}
