/**
 * What the map does where the visitor clicks it (SPEC.md §4 "Taps"): short things of their own, drawn
 * in single characters over the picture (drawings/agents.ts), which nothing simulates.
 */
import type { DialogueProfile, EmojiMood, EmojiSubject } from '@atlas/shared';
import type { Art } from '../drawings/stamps';
import type { FeatureInfo } from '../raster/geometry';
import type { Dryness } from '../life/patches';
import type { TapReply } from '../life/tap';
import type { TreeThere } from '../species';
import type { WindNow } from '../life/wind';
import type { TouchedGround } from './ground';

/** What a touch is drawn with, a character at a time. `across` and `down` are characters from its place. */
export type Pen = {
  /** Seconds since the click. */
  age: number;
  /** Ground meters in a character, across and down. */
  wide: number;
  tall: number;
  /** 0 by day, 1 in the dark. */
  night: number;
  /** `glows`: it shines by itself in the dark, like a lit window. `up`: so high over its place, m. */
  mark: (
    glyph: string,
    across: number,
    down: number,
    color: number,
    glows?: boolean,
    up?: number,
  ) => void;
  /** A small brown bird on the wing, heading so far east and south; `wings` counts their beats. */
  bird: (across: number, down: number, heading: readonly [number, number], wings: number) => void;
  /** A small drawing in one piece, its middle so far from its place. */
  art: (drawing: Drawn, across: number, down: number, paints: Paints) => void;
};
/**
 * What `Pen.art` draws. Everything that looks the same has the same `key`, under which it is made
 * once and kept: a drawing that changes with the zoom says so there. `bare`: it lies right on the
 * ground, which is not cleared round it.
 */
export type Drawn = { key: string; art: () => Art; bare?: boolean };
/** The first, second and third color of a drawing (drawings/stamps.ts `Role`), 0xRRGGBB. */
export type Paints = readonly [paint: number, accent?: number, crown?: number];

/**
 * Where its characters show: on water only, on open ground only, on streets as well (all under the
 * trees and whoever is there), or over everything.
 */
export type TouchLayer = 'water' | 'ground' | 'flood' | 'over';

export type Touch = {
  at: readonly [number, number];
  /** How long it takes in all. */
  seconds: number;
  layer: TouchLayer;
  draw?: (pen: Pen) => void;
  /** How far the tree that stands over `at` leans, -1 left to 1 right, `age` seconds after the click. */
  shake?: (age: number) => number;
  /** That tree's crown, whose shadow swings with it: its middle, how far it reaches and how high it is, m. */
  crown?: { at: readonly [number, number]; radius: number; high: number; palm?: boolean };
  /** What it counts as high, on a building or a tree (`raisedOf`): it is seen where that leans to (tilt.ts). */
  high?: number;
  /** Over everything, but for a river: on a map that leans it is as low as that is, as all in `water` is. */
  floats?: true;
  /** A new one takes the place of the one with the same key. */
  key?: string;
  /** It isn't over before its time, however many come after it. */
  stays?: true;
  /**
   * An emoji bubble over `at`, between two ages, so many characters up: somebody's, unless it says
   * whose, and only close up. A `sign` shows from farther out, one with `afar` from anywhere, and a
   * `wordless` one where the words for such a mood make no sense. Those of one that `says` something
   * are a line of that scene.
   */
  bubble?: {
    mood: EmojiMood;
    from: number;
    to: number;
    up?: number;
    subject?: EmojiSubject;
    sign?: true;
    afar?: boolean;
    wordless?: true;
    says?: DialogueProfile;
  };
  /**
   * It goes over the ground by itself, all in one piece: it slides between the ground's characters as
   * whoever moves does (drawings/glide.ts), instead of from one to the next. `apart`: each of its
   * characters does so by itself.
   */
  glides?: boolean | 'apart';
  /** It is up in the air, so near the eye that the rain comes down behind it. */
  fore?: boolean;
  /** It hangs over the birds too, which fly over the rest of its layer. */
  above?: true;
  /** It billows: all such touches together get no place brighter more than twice a second (rise/calm.ts). */
  calm?: boolean;
  /** How high over the ground all of it is, m, where the map leans: in front of what is lower there. */
  up?: number | undefined;
  /** It lies under whoever moves, boats too, where the rest of its layer goes over them. */
  under?: boolean;
  /** One that glides among others like it, over and under them: each stays whole where two of them meet. */
  mingles?: boolean;
};
export type LiveTouch = Touch & { id: number; age: number };

/** What a reaction goes by, besides the ground. */
export type TouchScene = {
  zoom: number;
  /** 0 by day, 1 in the dark; and the city's local time, minutes past midnight. */
  night: number;
  minutes: number;
  wind: WindNow | null;
  /** The map shows a year before today's. */
  past: boolean;
  /** How dry the grass is there. */
  straw?: Dryness;
  /** The share of the floor of the woods under dry leaves, 0-1 (life/woods.ts). */
  fallen?: number;
  /** A click on it opens its facts. */
  factual: (feature: FeatureInfo) => boolean;
  /** A house that nobody lives in (raster/homes.ts). */
  empty?: (feature: FeatureInfo) => boolean;
  /** It is one of the city's churches with a bell. */
  rings: (feature: FeatureInfo) => boolean;
  /** The tree there, by what the map drew it from (species.ts). */
  tree?: TreeThere | undefined;
  /** How much of the dirt roads' dust lies there now, 0-1 of a tree right beside one (life/dust.ts). */
  dust?: number;
  /** How much the trees there still drip from the rain, 0-1 (life/drips.ts). */
  drips?: number;
  /** A bough of the tree there gives way, or is about to (strain.ts). */
  creaks?: boolean;
  /** Whether a brownout has taken the power there (power/outage.ts). */
  dark: boolean;
  /** How muddy the river is there, 0-1 (silt/). */
  mud: number;
  /** How many times the same thing was clicked just before this. */
  again: number;
  /** New for each click, 0-1, another one for each `tag`. */
  chance: (tag: number) => number;
};

/** What answered a click, for sound (surroundings.ts `Interaction`). */
export type GroundReply =
  | { kind: 'flood' | 'bed' }
  /** `leaves`: how much of what was brushed is dry leaves on the floor of a wood, 0-1. */
  | { kind: 'grass'; leaves?: number }
  /** `muddy`: a river brown with the mountain's soil. */
  | { kind: 'water'; muddy?: boolean }
  /**
   * A shaken tree, and how full its crown is, with `leaves` or flowers, 0-1. `drips`: how much water
   * still sat in it after the rain, 0-1. `creaks`: one of its boughs is about to break off.
   */
  | { kind: 'crown'; leaves: number; drips?: number; creaks?: true }
  /** The visitor's gust: how much of what it blows through is trees, and lawn or field, 0-1. */
  | { kind: 'gust'; trees: number; blades: number; again: number }
  /** Who comes to the window, if anyone: how they take it, and when they are there, s after the click. */
  | { kind: 'knock'; feature: FeatureInfo; visitor?: TapReply & { comes: number } }
  | { kind: 'bell'; feature: FeatureInfo };
export type Reaction = { touches: Touch[]; reply: GroundReply };
/** What a kind of ground does when it is clicked, or nothing. */
export type React = (ground: TouchedGround, scene: TouchScene) => Reaction | undefined;

/** More at once than anyone can click; the oldest goes first. */
const MOST = 12;
/** Clicks on the same thing count together while no longer than this lies between them, ms. */
const AGAIN_MS = 12_000;

/** The touches under way. */
export class Touches {
  private serial = 0;
  private live: (Touch & { id: number; born: number })[] = [];
  private presses = new Map<string, { count: number; at: number }>();

  add(touches: readonly Touch[], now: number) {
    this.live = this.live.filter(({ key }) => !key || !touches.some((touch) => touch.key === key));
    for (const touch of touches) this.live.push({ ...touch, id: ++this.serial, born: now });
    let over = this.live.length - MOST;
    if (over > 0) this.live = this.live.filter(({ stays }) => stays || over-- <= 0);
  }
  /** The one with that key is over. */
  drop(key: string) {
    this.live = this.live.filter((one) => one.key !== key);
  }
  /** Counts a click on `key`, and says how many came just before. */
  press(key: string, now: number): number {
    for (const [other, { at }] of this.presses) if (now - at > AGAIN_MS) this.presses.delete(other);
    const count = this.presses.get(key)?.count ?? 0;
    this.presses.set(key, { count: count + 1, at: now });
    return count;
  }
  /** Those not over yet, with their ages. */
  now(now: number): LiveTouch[] {
    if (!this.live.length) return [];
    this.live = this.live.filter(({ born, seconds }) => now - born < seconds * 1000);
    return this.live.map(({ born, ...touch }) => ({
      ...touch,
      age: Math.max(0, now - born) / 1000,
    }));
  }
  clear() {
    this.live.length = 0;
    this.presses.clear();
  }
}
