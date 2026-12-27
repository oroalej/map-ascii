/** An agent as it is drawn. */
import type { Livery, PeddlerProp, PeddlerServing, Trait } from '@atlas/shared';
import type { LifeClass } from '../classes';
import type { KiteForm } from '../drawings/kites';
import type { Drawn } from '../drawings/stamps';
import type { Fowl } from '../touch/brood';
import type { BirdPose, BirdSpecies } from './birds';
import type { FallenBranch } from './branches';
import type { AgentKind } from './config';
import type { Towing, Wreck } from './crash-look';
import type { Beacon } from './emergency';
import type { EmojiCue } from './emoji';
import type { DiggerArm, Load } from './depot/haul';
import type { Hose } from './fire-call';
import type { VehicleLamps } from './lamps';
import type { Boom } from './line-repair';
import type { LotDeed } from './lots/types';
import type { SpeechCue } from './moments';
import type { PersonLook } from './people';
import type { RescueLook } from './rescue-boat';
import type { Engine } from './stalled';
import type { StreetWork, Tool, WorksThing } from './street-works';
import type { StallCover } from './market-street';
import type { TarpLook } from './tarps';
import type { TurnSignal } from './turn-signals';
import type { CraftType } from './vehicles';

/** An agent to draw. */
export type VisibleAgent = {
  peddler?: {
    id: string;
    label: string;
    prop: PeddlerProp;
    parasol: number;
    lamp: number;
    steams?: true;
    /** How often they have called so far, and while they sell in one place, to how many. */
    calls?: number;
    stand?: { ready: boolean; served: number; serves?: PeddlerServing };
  };
  /** What someone who bought from a vendor has in their hand. */
  holds?: PeddlerServing;
  /** Somebody by themselves: what they are like. */
  trait?: Trait;
  /** Where the ice cream lies that they dropped. */
  dropped?: [number, number];
  /** People with a bag of garbage for the truck. */
  bag?: true;
  /** How many bags somebody has from the market. */
  bags?: number;
  /** People who wave for the rescue boat. */
  hails?: true;
  /** One of a crew at work on the street: what they do there, and what a flagger shows. */
  work?: StreetWork;
  /**
   * How many strokes of it they have done, and how far they are with the next; how far a sign has
   * turned. For how long those who were sent out have been at it, s (life/outings.ts).
   */
  worked?: number | undefined;
  /** Whose tool they carry while they do nothing, and where what they dig up is thrown. */
  carries?: Tool | undefined;
  throws?: { to: [number, number]; what: 'soil' | 'gravel' };
  /** Whoever directs traffic has a lit wand in the dark. */
  wand?: true;
  /** What lies or stands about where the street is dug up, with `prop: 'works'`. */
  works?: WorksThing;
  /** Whoever and whatever belongs to a construction site. */
  builds?: true;
  /** A garbage truck with its hopper open, or a truck that brings sacks. */
  loading?: true;
  /** A bulldozer that no birds follow: what it turns up there is nothing for them. */
  alone?: true;
  /** A garbage truck on a landfill or a dump truck: whether it empties its load. */
  tips?: boolean;
  /** A line truck with somebody in its basket; and on its job, with the light on its roof, whether its cones are out, the front one first. */
  boom?: Boom;
  /** The arm of an excavator (life/depot/digger.ts). */
  arm?: DiggerArm;
  /** What a dump truck has on its bed, or a forklift on its forks, nothing without it; and one of a loading yard. */
  hauls?: Load;
  /** Whoever holds the end of a fire hose. */
  hose?: Hose;
  cones?: readonly boolean[];
  /** A vehicle that has been in an accident (life/crash.ts), and its tires while they screech. */
  wreck?: Wreck;
  skids?: true;
  /** One whose engine has just been started, before it sets off. */
  starts?: true;
  /** One that drives backward: its white lamps are on, and a truck beeps. */
  backs?: true;
  /** Off the streets, a vehicle that raises dust from bare ground that is worked, beside one on a dirt road 1. */
  dusty?: number;
  /** What a tractor pulls: a plow, a harrow or a planter. */
  pulls?: 0 | 1 | 2;
  /** What a tow truck is at, with `vehicle: 'towtruck'`. */
  tow?: Towing;
  /** A vehicle whose engine is off, and so its headlights throw no light any more. */
  dim?: true;
  /** One whose driver has got out, or a boat with nobody in it. */
  empty?: true;
  /** What the engine of one does that has died in the flood, until it runs again. */
  engine?: Engine;
  /** What a storm broke off a tree, with `prop: 'branch'`. */
  branch?: FallenBranch;
  /** Who is in a rescue boat, with `vehicle: 'rescueboat'`. */
  rescue?: RescueLook;
  beacon?: Beacon;
  /** Source provenance, stable through holds; only ordinary mapped person movers set this. */
  mappedPersonMover?: boolean;
  /** Serializable event membership for discarding a superseded formation on host commands. */
  event?: true;
  emoji?: EmojiCue;
  /** Assigned only in item mode; global fallback keeps the ordinary agent shape. */
  inspectionId?: number;
  /** Tells apart those nobody can inspect, so each is drawn as someone of their own. */
  drawSeed?: number;
  /** Candle clock token: running offset >= 0, held time encoded as -time - 2. */
  effectClock?: number;
  /** Stable candle-pool phase seed in per-item mode. */
  candleSeed?: number;
  speech?: SpeechCue;
  /** What it looks like, from the lowest to the top, instead of what its kind does; the main thread's own only. */
  drawn?: readonly Drawn[];
  /** Somebody of a scene or an event (scenes/walkers.ts), who may be up on a roof: `high`. */
  staged?: 'low' | 'high';
  /** A transient airborne ball, packed before the ordinary person figure dispatch. */
  prop?: 'ball' | 'event' | 'works' | 'branch';
  eventGround?: string;
  eventRole?: 'altar' | 'seated';
  eventFootprint?: { length: number; width: number };
  eventScenery?: boolean;
  glyph?: string;
  /** Cars of a train are admitted together under the visible-agent cap. */
  consist?: object;
  covered?: boolean;
  /** A dog out of the rain, shaking itself. */
  shakes?: true;
  /** Splashed from a pothole (life/soaked.ts), and how wet they still are, 0-1: they drip. */
  soaked?: number;
  kind: AgentKind;
  lng: number;
  lat: number;
  /** A point 1 m ahead, for the heading on screen (movers only). */
  ahead?: [number, number];
  /**
   * How fast it goes, m/s: a locomotive, all who go through water, and a motor vehicle that throws up
   * spray, which is heard (`Surroundings`) also where it is too small to be seen.
   */
  speed?: number;
  /** How high its front and rear wheels are on a speed hump now, 0-1 (humps.ts). */
  bump?: readonly [number, number];
  /** A moving boat's wake, 0–1 by its speed (life/wakes.ts); absent when it leaves none. */
  wake?: number;
  /**
   * Vehicles and boats: a point 1 m to the right, for their width on screen; their kind and
   * paint; and whether it is parked (lamps off).
   */
  side?: [number, number];
  vehicle?: CraftType;
  paint?: number;
  /** The colors of its area, in place of its paint (rides.ts). */
  livery?: Livery;
  /** What the city calls such a vehicle. */
  craftName?: string;
  parked?: boolean;
  /** Detailed motor vehicles only: local side and simulation-clock blink phase. */
  turnSignal?: TurnSignal;
  lamps?: VehicleLamps;
  /** Its alarm wails (life/car-alarms.ts). */
  wails?: true;
  /** How long it has been blinking its headlights, s, as one that pulls out at night does (life/lamps.ts `flashLit`). */
  flash?: number;
  /** A bus or truck that backs up, or is about to: it beeps. */
  backing?: true;
  /** People: holding a candle (lit at dusk and night). */
  candle?: boolean;
  /** People: holding a flashlight, given to them on the main thread (power/people.ts), and
   * an officer who has a look into a car (life/checkpoint.ts). */
  torch?: true;
  /**
   * People walking together, or a vendor beside their cart (life/draw.ts `drawPeople`). Without
   * it, a person is one adult in `paint` (or the theme's person color), stepping with `flap`.
   */
  people?: readonly PersonLook[];
  /** People in a boat (a procession's paddlers): drawn over the water, not on land. */
  aboard?: boolean;
  /**
   * It is on or in the water: a river on a map that leans lies lower than the streets, and so does this
   * (drawings/low.ts). Boats and those `aboard` do so without it.
   */
  floats?: true;
  /** People in a pool: on its water as well as on what is round it, and they have a bubble like anyone on land. */
  bathing?: true;
  /** How high over the ground they stand, m, such as on a floor: it shows only while the map leans. */
  up?: number;
  /** Paddlers: at the reach (0) or the pull (1) of their stroke (life/people.ts). */
  stroke?: 0 | 1;
  /**
   * People who fish from a boat, and what one does (wildlife/fishers.ts): waits with the net over an
   * arm (0), swings it back (1), throws it (2), hauls it in with one hand and then the other (3, 4),
   * bends down to the catch (5), or dips a hand net (6).
   */
  fishes?: number;
  /**
   * Boats: a lamp that lights the water, so many m ahead of their middle, `glow` 0-1 bright
   * (life/lights.ts `packCandles`), set on the main thread only (wildlife/fishers.ts).
   */
  lantern?: { ahead: number; glow: number };
  /**
   * A line over the water instead of a boat (life/draw.ts `drawLine`): a rope or a pole, as
   * [lng, lat] points, its cells painted in turn from `paints`, and a glyph at its tip.
   */
  line?: LifeLineShape;
  /**
   * Dogs and cats: how one that keeps still holds itself (life/pet-motion.ts `petRest`). In the
   * visitor's flashlight a cat hops, and stares into it (life/dazzle.ts).
   */
  rest?: 'sit' | 'lie' | 'groom' | 'sniff' | 'purr' | 'hop' | 'stare';
  /** Dogs and cats: lying down or pausing, so a tap wakes them. */
  resting?: boolean;
  /** People nobody picks up, though they look like the rest (life/lifting.ts `liftable`). */
  stays?: true;
  /** Just set down by the visitor, and still seeing stars. */
  dizzy?: true;
  /**
   * People in the visitor's gust (life/blown.ts): whose hat flies, 0-1 of the way through; or all hold
   * on, as those do whom the flashlight dazzles.
   */
  hat?: { of: number; at: number };
  brace?: true;
  /** Birds: which wing glyph (0 or 1). */
  flap: number;
  /** Birds: their species and pose (life/birds.ts); `ahead` is where they face. */
  bird?: {
    species: BirdSpecies;
    pose: BirdPose;
    /** On its way out of the pointer's reach, or off a perch where someone tapped. */
    flees?: true;
    /** Just off, or about to come down: its wings beat hard, and it never glides. */
    flutters?: true;
    /** It walks on open ground, so trees are over it as over people. */
    afoot?: true;
    /** It is on the water, under the bridges and the trees as a boat is. */
    swims?: true;
    /**
     * One of a flock (wildlife/swallows.ts): a character in a color of its own, 0xRRGGBB, that up close
     * gets wings (drawings/stamps.ts `FLOCKING`).
     */
    mark?: { glyph: string; color: number };
    /**
     * How it holds its head as it stands, where whoever adds it says so (wildlife/flock.ts): up (0),
     * drawn back in a step (1), down to peck (2) or turned to its back (3). Others do as they please.
     */
    head?: 0 | 1 | 2 | 3;
  };
  /**
   * A kite (life/kites.ts): how hard the wind pulls at it, 0-1, and how many meters behind it the hand
   * is. `held`: with no string out it is carried, down among people.
   */
  kite?: {
    pull: number;
    off?: number;
    held?: true;
    /** Its kind, and the paint of its pattern: a diamond's spars are cream unless it says so. */
    form?: KiteForm;
    trim?: number;
    /** How high up it is, as a share of the usual, and how far its tail bends, radians a meter. */
    high?: number;
    bend?: number;
    /** Its string has snapped: it tumbles down, or lies on the ground, `held` there. */
    loose?: 'falls' | 'lies';
  };
  /** One of those who are out with a kite: found from as far as the kite is. */
  kiting?: true;
  /** A chicken beside a house (touch/chickens.ts), and what it does. */
  fowl?: Fowl;
  /**
   * Carabaos: the egret that sits on its back, so many m behind its middle, set on the main thread
   * only (wildlife/egrets.ts).
   */
  rider?: { drawSeed: number; back: number };
  /**
   * Carabaos: lying in the water, or in the mud where it is a `person`, and what one does there
   * (wildlife/wallow.ts): rests (0, 1), flicks an ear or its tail (2), looks to its left (3) or its
   * right (4), or heaves itself about (5).
   */
  bathes?: number;
  /** The name of one that nobody simulates (fields/, life/flyways.ts), so has nothing to describe. */
  fieldLabel?: string;
  /** Cars at a parking lot: what they are up to there; and the attendant, who waves them in. */
  parking?: LotDeed | 'guides';
  /** Out only for the season, as whom its legend names: at the graves, at Mass, or at a stall. */
  season?: 'visitors' | 'congregations' | 'stalls';
  /** A stall's tarp, while any of it is out. */
  tarp?: TarpLook;
  /** What is up over a stall all day, where its street is a market. */
  cover?: StallCover;
  /** What the legend lists it as, instead of by its kind (in-view.ts); the main thread's own only. */
  known?: Known;
};

/** What the wild scenes of the main thread go by in the legend (wildlife/, legend.ts `WILD`). */
export type Known =
  | 'bathers'
  | 'herd-crossing'
  | 'river-ducks'
  | 'net-fishing'
  | 'lamp-fishing'
  | 'hyacinths'
  | 'clearers'
  | 'scarecrows'
  | 'straw-fires';

/** Every tile's agents: kept in step with the tiles on screen. */
/** A line the life layer draws over the water (`VisibleAgent.line`). */
export type LifeLineShape = {
  points: readonly [number, number][];
  paints: readonly number[];
  tip?: { glyph: string; paint: number };
  /**
   * Which class and allowed bit its cells take; a boat's when absent, so it stays on water.
   * `string`: it holds a kite (life/kites.ts), always by as many points.
   */
  layer?: { cls: LifeClass; bit: number; string?: true };
  /** Draw it even when it falls within a single cell, as a crossing's barrier on a narrow road. */
  short?: boolean;
};
