/**
 * What the wild animals of the main thread go by in a frame (wildlife/index.ts). Nothing in here
 * knows the pointer or the map: whoever draws the frame says where the visitor's cursor is, which
 * may as well be someone they play.
 */
import type { Quarters } from '@atlas/shared';
import type { ClassRead, Seen } from '../in-view';
import type { Cloudburst } from '../life/cloudburst';
import type { StreetFixture } from '../life/fixtures';
import type { Mud } from '../life/mud';
import type { Noise } from '../life/noise';
import type { CursorGust } from '../life/pointer';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import type { WindNow } from '../life/wind';
import type { YearNow } from '../life/year';
import type { Jam } from '../river/jams';
import type { Ways } from '../river/ways';
import type { LampFixture } from '../power/lamps';
import type { CityTrees, TreeTile } from '../species';
import type { Tilt } from '../tilt';
import type { LiveTouch } from '../touch/touches';
import type { Evening } from './termites';

export type LngLat = readonly [number, number];

/**
 * What the waves of a boat do to whatever floats somewhere (river/swell.ts): how far they have moved
 * it just now, m east and south, and how high they go there, 0-1.
 */
export type Heave = { east: number; south: number; size: number };

/** The rivers as they are laid out for the current (river/ways.ts), and the hyacinths at their bridges. */
export type Riverway = Pick<Ways, 'ways' | 'posts' | 'bridges'> & { jams: readonly Jam[] };

export type WildScene = {
  /** Life's own clock, s, which stands still while nobody watches or Life is held. */
  clock: number;
  /** Shared real seconds: whatever goes by them alone is the same for every visitor. */
  time: number;
  /** The simulation's own clock where whoever it shows is drawn, s (life/glide.ts `drawnClock`). */
  drawn?: number | undefined;
  zoom: number;
  bounds: LngLatBounds;
  /** How far what stands leans away from the middle of the screen (tilt.ts), if it does. */
  tilt?: Tilt | undefined;
  /** Ground meters in a character, across and down. */
  wide: number;
  tall: number;
  /** Whoever Life shows, in the order they are drawn and clicked in, and then what came before here. */
  agents: VisibleAgent[];
  /** Where on the ground the visitor's cursor is, if anywhere. */
  cursor?: LngLat | undefined;
  tiles: readonly LifeTile[];
  /** How high the rivers stand (life/river-level.ts): while they rise or fall, how they did before. */
  river?: number;
  /** How much rain from the mountain comes down them, 0-1 (life/year.ts `YearNow.rush`). */
  rush?: number | undefined;
  /** How far the rain on the city itself has swollen them and its creeks, 0-1 (life/flood.ts `swellOf`). */
  swell?: number | undefined;
  /**
   * How fast the river there runs in its middle, m/s: more than 0 down it, less while the tide turns it
   * round (river/tide.ts). Whatever floats goes by this, once that part has loaded; see `currentAt`.
   */
  current?: ((at: LngLat) => number) | undefined;
  /** The moment the map shows, for the tide. */
  moment?: Date | undefined;
  /** Their ways, their bridges and what is piled up at those, once that part has loaded (river/). */
  rivers?: Riverway | undefined;
  /** The waves that boats have left on them, once their part has loaded (river/). */
  heaves?: ((at: LngLat) => Heave | undefined) | undefined;
  /** The classes on screen as last read (in-view.ts), if they have been. */
  read?: ClassRead | undefined;
  /** The tiles with the trees that stand in them. */
  trees?: readonly TreeTile[];
  /** What stands in the streets, and whether the streetlights are on. */
  fixtures: readonly StreetFixture[];
  lit: boolean;
  /** Whether one of the streetlights burns: each comes on at a moment of its own, and may be switched off. */
  burns?: (lamp: LampFixture) => boolean;
  /** What says whether winged termites fly this evening (termites.ts). */
  flights?: Evening;
  /** Degrees above the horizon, and minutes past midnight. */
  sunAltitude: number;
  minutes: number;
  /** When that day began, shared s, if the map shows the real hour; and whether a storm keeps everybody in. */
  midnight?: number | undefined;
  storm?: boolean;
  /** How hard it rains, and how wet the streets are, 0-1. */
  rain: number;
  wet: number;
  /** How deep the dirt roads are in mud, in a city that has some (life/mud.ts). */
  mud?: Mud | undefined;
  /** The visitor's own little clouds, and the front of the gust they made, while there are any. */
  showers?: readonly Cloudburst[];
  front?: CursorGust | undefined;
  /** Whether a place is of the ground that an event's crowd stands on, while there is one. */
  crowded?: ((at: LngLat) => boolean) | undefined;
  /** How the city's plants stand (life/year.ts), what its trees are, and which way its own wind blows. */
  year?: YearNow;
  species?: CityTrees;
  lay?: readonly [number, number] | undefined;
  /** The day the empty lots go by (life/empty-lots.ts `LotsNow`), in a year that has them. */
  lotDay?: number | undefined;
  /** What kind of place each part of the city is, and how many swallows spend the night in town, 0-1. */
  quarters?: Quarters | undefined;
  swallows?: number | undefined;
  /** Whether birds come home to its old giants at dusk (the pack's `climate.trees.old.roosts`). */
  roosts?: boolean;
  /** The wind now, and how hard one of its gusts blows at a place (life/gusts.ts `gustOverMap`). */
  wind?: WindNow;
  gust?: (lng: number, lat: number) => number;
  /** What has banged since the last frame (listening.ts). */
  noises?: readonly Noise[];
  /** The share of a crowd to show (quality.ts `crowd`). */
  crowd: number;
  /** Whether the map shows a year before its own, which has an everyday life of its own (scenes/). */
  past?: boolean;
  /** Whether a story keeps today's city off the map (playbill.ts), and with it all of them. */
  quiet?: boolean;
};

/** What one kind of animal adds to a frame. */
export type Wild = {
  /**
   * The agents it changes, by where they are in `WildScene.agents`, and those it adds after them:
   * a click names whoever it hit by their place in the list, so nobody may leave it or change places.
   */
  changed?: ReadonlyMap<number, VisibleAgent>;
  added?: readonly VisibleAgent[];
  /** What is drawn in single characters, over the picture (touch/touches.ts). */
  touches?: readonly LiveTouch[];
  /** How fast those in the air or on the run may go, m/s, if any are. */
  fastest?: number;
  /** What was heard of them in this frame, once each. */
  cues?: readonly WildCue[];
  /** What the legend lists of its touches, while they are on screen (in-view.ts). */
  seen?: readonly Seen[];
};
/**
 * What is heard at a moment (apps/web/lib/sound/wild.ts has a sound for each): a heavy body that
 * flops over in the water or the mud, or blows through its nose; a net that lands on the water and is
 * drawn in; a fish that jumps; grain thrown to the birds, and their cooing.
 */
export type WildSound =
  | 'flop'
  | 'snort'
  | 'net'
  | 'haul'
  | 'fish'
  | 'grain'
  | 'coo'
  // In the rice fields (fields/): water let in through a gate; a step in the mud; seedlings set in the
  // water; a sickle through the rice; ducks that run from the visitor; palay drawn together.
  | 'gate'
  | 'squelch'
  | 'seedling'
  | 'sickle'
  | 'quacks'
  | 'sweep'
  // A power station spits a few sparks where it is touched (grounds/power/).
  | 'spark'
  // Water out of a can over the beds, and a whirl of dust.
  | 'sprinkle'
  | 'dustwhirl'
  // The tune of an ad on an LED screen (screens/).
  | 'jingle'
  // Someone puts the light out at home.
  | 'lampswitch'
  // A wheel that goes through a puddle (drawings/spray.ts).
  | 'puddle'
  // Or through a dry pothole; and leaves that it scatters.
  | 'jolt'
  | 'scatter'
  // Off the pavement: wheels on the loose stones of a dirt road, and muddy tires that come off it.
  | 'gravel'
  | 'mire'
  // Leaves that go round in the wind.
  | 'rustle'
  // An axle that comes down from a speed hump.
  | 'hump'
  // One that goes over the joint at the end of a bridge.
  | 'joint'
  // A streetlight that comes on at dusk (power/wave.ts).
  | 'lamp'
  // The waves of a boat reach the bank (river/).
  | 'lap'
  // Culms of bamboo that rub and knock together as a gust bends them (wildlife/bamboo.ts).
  | 'creak'
  // Water in flood that breaks on the bank by somebody's feet (river/danger.ts).
  | 'torrent'
  // A piece of a steep bank that slides into the water (river/slumps.ts).
  | 'slump'
  // A cloud of old leaves that a gust takes off the trees (wildlife/leaf-showers.ts).
  | 'shower'
  // Birds that squabble in the tree they sleep in, and that something sends up from it (wildlife/roosting.ts).
  | 'roost'
  | 'startle'
  // Birds that a bang sends up out of a tree (wildlife/startled.ts).
  | 'flush'
  // Swallows that chatter in their row on the wires (wildlife/town-swallows.ts).
  | 'wires'
  // Bees in a tree in full flower (wildlife/tree-talk.ts).
  | 'bees'
  // A ball on the floor of a covered court, and one that goes through the ring (raised/people.ts).
  | 'dribble'
  | 'basket'
  // A golf ball that is hit, and one that drops into the cup (grounds/golfers.ts).
  | 'golfhit'
  | 'golfcup'
  // Somebody who goes down the steps into a pool or splashes in it, and children who laugh there (grounds/springs/).
  | 'dip'
  | 'frolic'
  // A swing that goes to and fro, children at play, and a family that has found the middle of a maze
  // (grounds/garden/).
  | 'swing'
  | 'giggle'
  | 'found'
  // Glasses that meet at a table outside, and a laugh all around it (nightlife/tables.ts).
  | 'toast'
  | 'merry';
/**
 * `id` is whose voice it is. One that is `asked` for answers the visitor's own click, so it is heard
 * wherever on the screen it is.
 */
export type WildCue = {
  kind: WildSound;
  id: number;
  lng: number;
  lat: number;
  asked?: true;
  /** It frightens nobody, also in the dark: a boat's rope is no bamboo that creaks by itself. */
  calm?: true;
};
export type Troop = {
  /** It is of our own day: in a past year there is none of it. */
  readonly today?: true;
  /** It keeps to where the rivers end: when they rise or fall, it is there anew (wildlife/index.ts). */
  readonly afloat?: true;
  update(scene: WildScene): Wild;
  /** The visitor clicked there. */
  poke?(at: LngLat): void;
  clear(): void;
};

/** Whether the visitor has turned the hour since the last frame, minutes past midnight then and now. */
export function hourTurned(before: number | undefined, now: number): boolean {
  const by = Math.abs(now - (before ?? now));
  return Math.min(by, 24 * 60 - by) > 4;
}

/** What a frog did, for sound: which one, where, and when (`WildScene.clock`). */
export type FrogCue = { id: number; lng: number; lat: number; at: number };
/**
 * The frogs in the view: who began to call and who jumped within the last second or so, into the
 * water or not, and how far the cursor has hushed those who would call, 0-1.
 */
export type Chorus = {
  calls: readonly FrogCue[];
  /** One for each leap, at where and when it lands. */
  hops: readonly (FrogCue & { wet: boolean })[];
  hush: number;
  /** How many there are, whether or not they call. */
  count: number;
};
export const QUIET: Chorus = { calls: [], hops: [], hush: 0, count: 0 };

/**
 * A flock in the air, for sound: where its middle is, how many birds it has, and how hard it turns,
 * as the share of them that bank, 0-1.
 */
export type Swarm = {
  lng: number;
  lat: number;
  birds: number;
  turns: number;
  /**
   * Where and since when, shared s, the visitor has it parted; not if it only flies round a cursor
   * that lies in its way.
   */
  split?: { lng: number; lat: number; at: number } | undefined;
  /** They come home to a tree, and have a voice of their own (`roost`). */
  roosts?: true;
};
