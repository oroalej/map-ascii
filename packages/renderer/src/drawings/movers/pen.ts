/**
 * What laying out one frame goes by (`layout.ts`): what stays the same for all of it, and how the next
 * drawing is to be put down. Every function that puts something in the list takes it first.
 */
import type { CarriedLook } from '../../carry';
import { SIZES } from '../../characters';
import type { GL } from '../../gpu';
import { PLAIN_HEADS } from '../../life/headlight-looks';
import { PAINT_NONE } from '../../life/people';
import type { parasolsOn } from '../../life/pointed';
import { PAINT_COUNT } from '../../life/vehicles';
import type { DrawingFrame } from '../frame';
import type { Form, Stand } from '../stand';
import { shadedByNight } from '../lamp-shadows';
import { sunShade } from '../shade';
import { pxOf } from './facing';
import type { Course } from './known';
import { CREAM, vivid } from './looks';
import type { Sheet } from './sheet';

/**
 * How tall what is drawn is, m, how long and wide unless that is as its drawing, how far up it is, how
 * many characters its drawing keeps clear all round, and whether it only dims the ground.
 */
export type Casting = Partial<Record<'length' | 'width' | 'up' | 'rim', number>> & {
  height: number;
  dims?: boolean;
};

export class Pen {
  readonly placement: DrawingFrame['placement'];
  readonly grid: DrawingFrame['grid'];
  readonly view: DrawingFrame['view'];
  readonly box: DrawingFrame['box'];
  readonly offset: DrawingFrame['offset'];
  readonly slots: DrawingFrame['slots'];
  readonly metersPerPx: number;
  readonly focused: DrawingFrame['focused'];
  readonly feathers: DrawingFrame['theme']['uniforms']['birds'];
  /** How large a character is, m. */
  readonly wide: number;
  readonly tall: number;
  /** Stays 0 where nothing may move by itself. */
  readonly time: number;
  /** The middle of the view, and where that is, canvas px. */
  readonly lng0: number;
  readonly lat0: number;
  readonly origin: readonly [number, number];
  /** How far a degree east and one north are, canvas px. */
  readonly east: number;
  readonly south: number;
  readonly paintOf: (paint: number | undefined) => number;

  /** Which of the `SIZES` it is drawn in. */
  size: number;
  /** That of the children, where the kites are larger. */
  holder: number;
  /** How many characters may still be drawn anew in this frame, and whether some have to wait. */
  fresh: number;
  late = false;

  flags = 0;
  body = false;
  open = false;
  riding = false;
  /** Whether it lies under all who move; and if it stands, whether they go by over it. */
  below = false;
  /** How many rows further down it counts as, when those on foot are in each other's way. */
  nearer = 0;
  flat = false;
  /** Whether it is part of the ground, and whether it glides over it. */
  standing = false;
  glides = false;
  /** Whether it passes others like it whole. */
  mingles = false;
  /** They are on a stage, close to others: of whom there is no room for nothing is left. */
  yields = false;
  /** Whether the camera follows it. */
  followed = false;
  /** Whether it turns into a bay of a lot or out of one, right between those that are parked. */
  squeezes = false;
  /** What its headlights look like (life/headlight-looks.ts `told`). */
  heads = PLAIN_HEADS;
  /** How long its shadow is in the visitor's flashlight. */
  long = 0;
  /**
   * Where the first thing drawn of a mover is, in characters: as it should be (2), and in whole px
   * (2). The rest of it is whole characters from there, so that its parts never rub on each other.
   */
  anchor: [number, number, number, number] | undefined = undefined;
  /** Whose hand or foot is put down next, by which one they are in the list, or -1: it goes by the px. */
  limbOf = -1;
  /** How it was drawn last, if it is a vehicle. */
  course: Course | undefined = undefined;
  /** What it is known by, or -1; and that of anybody (known.ts `idOf`). */
  owner = -1;
  who: number | undefined = undefined;
  /** Whether it is the lamps of the parked one just laid out, which shine right where that is. */
  alarmed = false;
  /** The one the visitor carries, while they are laid out. */
  aloft: CarriedLook | undefined = undefined;
  /** Whether somebody is laid out only for their size. */
  measured = false;
  /** What the next drawing casts a shadow as (shade.ts), if it does. */
  casting: Casting | undefined = undefined;
  /** How the next drawing stands up on a map that leans (drawings/stand), if it isn't flat on the ground. */
  form: Form | undefined = undefined;
  /** How high up it is that whatever is laid out now stands, m: a deck, the bed of a truck. */
  base = 0;
  /** And how low the water lies that it floats on (facing.ts `lowAt`). */
  low = 0;
  /** How far a wave tips a boat, and whoever is in it, canvas px at its top. */
  tips: readonly [number, number] | undefined = undefined;
  /** How a vehicle was turned as it was last drawn, radians, and how high up on another it is, m. */
  drawnAt = 0;
  raised = 0;
  /** How many rows up in the hand the last one was, and what goes up with it as far, if it is a part of that. */
  lifted = 0;
  carried: number | undefined = undefined;
  /** Whether what is laid out casts a shadow now. */
  shines: boolean;
  /** While the parts of one agent are laid out: they lie over each other in turn, all as deep as the first. */
  tying = false;
  tied: number | undefined = undefined;
  /** A meter ahead of the agent being laid out, and a meter to its right, canvas px. */
  fx = 0;
  fy = 0;
  rx = 0;
  ry = 0;
  /** How many eighths of a turn whoever is being laid out has turned aside from where they head. */
  aside = 0;
  /** The same for whoever is dizzy, and a vehicle that swings from the visitor's hand. */
  spin = 0;
  /** In the visitor's gust (life/blown.ts): how far through its flight their hat is; they hold on. */
  hatAt: number | undefined = undefined;
  braced: boolean | undefined = undefined;
  /** How wet whoever is laid out is from a pothole (`VisibleAgent.soaked`): it shows on what they wear. */
  soaked = 0;
  /** What an animal's eyes are drawn with while they shine (stamps.ts `eyed`). */
  eyes: string | undefined = undefined;
  /** What whoever fishes from a boat does (`VisibleAgent.fishes`). */
  fishes: number | undefined = undefined;
  /** A vendor's arms, one step and the other, while they are at their tarp. */
  hauls: number | undefined = undefined;
  /** Water in the air, for when those it comes down on are laid out. */
  readonly flung: [flags: number, drop: readonly [string, number, number, number]][] = [];

  constructor(
    readonly gl: GL,
    readonly sheet: Sheet,
    readonly frame: DrawingFrame,
    /** Whether those who move glide between the ground's characters. */
    readonly gliding: boolean,
    /** Whether the poles in the street are drawn. */
    readonly poles: boolean,
    /** Where the parasols are, for the pointer (life/pointed.ts). */
    readonly parasols: ReturnType<typeof parasolsOn>,
    fresh: number,
    /** What gives them their height, while the map leans and that is loaded. */
    readonly stand?: Stand,
  ) {
    const { placement, grid, view, box, offset, slots, metersPerPx, focused } = frame;
    const { paints: colors, birds: feathers } = frame.theme.uniforms;
    this.placement = placement;
    this.grid = grid;
    this.view = view;
    this.box = box;
    this.offset = offset;
    this.slots = slots;
    this.metersPerPx = metersPerPx;
    this.focused = focused;
    this.feathers = feathers;
    // Rounded, so a slow zoom doesn't draw everything again every frame.
    const wide = 2 ** (Math.round(Math.log2(box[0] * metersPerPx) * 12) / 12);
    this.wide = wide;
    this.tall = (wide * box[1]) / box[0];
    this.size = this.holder = SIZES.filter((from) => wide >= from).length;
    this.fresh = fresh;
    this.time = frame.time ?? 0;
    const paints = Array.from({ length: PAINT_COUNT }, (_, i) => vivid(colors, i * 3));
    this.paintOf = (paint) => paints[paint ?? PAINT_NONE] ?? CREAM;
    // How far a degree east and one north are, from a step off the middle of the view: all a
    // heading needs.
    const { lng: lng0, lat: lat0 } = view.camera;
    this.lng0 = lng0;
    this.lat0 = lat0;
    const [origin, corner] = [pxOf(this, lng0, lat0), pxOf(this, lng0 + 1e-3, lat0 + 1e-3)];
    this.origin = origin;
    this.east = (corner[0] - origin[0]) * 1e3;
    this.south = (corner[1] - origin[1]) * 1e3;
    this.shines = sunShade(view.camera, frame) > 0 || shadedByNight(frame);
  }

  /** Forgets whatever was meant for the rest of somebody who could not be laid out to the end. */
  settle() {
    this.body = this.open = this.riding = this.below = this.flat = this.squeezes = false;
    this.alarmed = this.tying = this.measured = false;
    this.anchor = this.course = this.casting = this.form = this.tied = undefined;
    this.hatAt = this.braced = this.eyes = this.fishes = this.hauls = undefined;
    this.limbOf = -1;
    this.nearer = this.long = this.aside = this.soaked = 0;
  }
}
