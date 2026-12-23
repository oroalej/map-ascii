/**
 * What the wild animals of the main thread go by in a frame (wildlife/index.ts). Nothing in here
 * knows the pointer or the map: whoever draws the frame says where the visitor's cursor is, which
 * may as well be someone they play.
 */
import type { ClassRead } from '../in-view';
import type { StreetFixture } from '../life/fixtures';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile, VisibleAgent } from '../life/simulate';
import type { LiveTouch } from '../touch/touches';

export type LngLat = readonly [number, number];

export type WildScene = {
  /** Life's own clock, s, which stands still while nobody watches or Life is held. */
  clock: number;
  /** Shared real seconds: whatever goes by them alone is the same for every visitor. */
  time: number;
  zoom: number;
  bounds: LngLatBounds;
  /** Ground meters in a character, across and down. */
  wide: number;
  tall: number;
  /** Whoever Life shows, in the order they are drawn and clicked in. */
  agents: VisibleAgent[];
  /** Where on the ground the visitor's cursor is, if anywhere. */
  cursor?: LngLat | undefined;
  tiles: readonly LifeTile[];
  /** The classes on screen as last read (in-view.ts), if they have been. */
  read?: ClassRead | undefined;
  /** What stands in the streets, and whether the streetlights are on. */
  fixtures: readonly StreetFixture[];
  lit: boolean;
  /** Degrees above the horizon, and minutes past midnight. */
  sunAltitude: number;
  minutes: number;
  /** How hard it rains, and how wet the streets are, 0-1. */
  rain: number;
  wet: number;
  /** The share of a crowd to show (quality.ts `crowd`). */
  crowd: number;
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
  /** How fast those in the air may go, m/s, if any are. */
  fastest?: number;
};
export type Troop = {
  update(scene: WildScene): Wild;
  /** The visitor clicked there. */
  poke?(at: LngLat): void;
  clear(): void;
};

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
};
