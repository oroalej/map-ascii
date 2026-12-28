/** What every ASCII drawing is given (drawings.ts), and what its shader asks for. */
import type { Board } from './pole-shadows';
import type { FacadeLook, Quarters } from '@atlas/shared';
import type { CarriedLook } from '../carry';
import type { FireLight } from '../fire/blaze';
import type { LifeFocus } from '../focus';
import type { FieldFire } from '../fields/burning';
import type { CellTargets, GL } from '../gpu';
import type { Programs, ThemeResources } from '../gpu-context';
import type { Grid, GridPlacement, View } from '../grid';
import type { StreetFixture } from '../life/fixtures';
import type { VisibleLamp } from '../life/lights';
import type { SignalOffsets } from '../life/signals';
import type { VisibleAgent } from '../life/simulate';
import type { LitScreen } from '../life/streaks';
import type { Shine } from '../screens/sources';
import { gustUniforms } from '../life/gusts';
import { moonShown } from '../life/moon';
import type { MoonCast } from '../life/moon';
import type { Sun } from '../life/sun';
import type { FrameLighting, Weather } from '../passes';
import type { RoadLayers } from '../roads';
import type { SceneTarget } from '../scene';
import type { StageLamp } from '../scenes/stage';
import type { Heave, LngLat } from '../wildlife/scene';
import type { CityTrees } from '../species';
import type { Slapping } from '../storm/sights';
import type { Tilt } from '../tilt';
import type { Beacon } from '../power/beacon';
import type { Stand } from './stand';
import type { Beam } from '../touch/flashlight';
import type { NightLight } from '../nightlife';
import type { Parted } from '../touch/parting';
import type { LiveTouch } from '../touch/touches';
import type { GlowScene } from './glow';
import type { Post } from '../river/ways';
import type { Homes } from './homes';

/** The characters of a frame: how large, how many, and where on the ground (ascii.ts). */
export type PickGrid = {
  scene: SceneTarget;
  /** Whether the trees' crowns are in the scene and its classes, or left to drawings/trees.ts. */
  crowned: boolean;
  box: readonly [number, number];
  slots: readonly [number, number];
  base: readonly number[];
  offset: readonly number[];
  /** Ground meters in a canvas px. */
  metersPerPx: number;
  /** The characters with whoever moves among them, and what draws into them. */
  picks: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  /** What draws into those of what stands still, and they themselves. */
  ground: WebGLFramebuffer;
  groundPicks: WebGLTexture;
  /** The depth and the stencil of both. */
  marks: WebGLRenderbuffer;
  /** How muddy the rivers are, a texel each, while any of them is (life/river-look.ts `muddyGlsl`). */
  mud?: WebGLTexture | undefined;
  /** Whether that has just been drawn anew. */
  fresh?: boolean;
};

/** What has marked its characters in the stencil, for those drawn later to keep off, a bit each. */
export const Marked = { trees: 1, stands: 2, leans: 4 } as const;
/** All of those: what lies on the ground stays under what stands on it, and behind a building that leans. */
export const OFF_GROUND = Marked.trees | Marked.stands | Marked.leans;

/** Draws what lies on the ground, or falls there, but not over anything that leans. */
export function grounded(gl: GL, { shown }: Pick<DrawingFrame, 'shown'>, draw: () => void) {
  if (!shown) return draw();
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, Marked.leans);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  draw();
  gl.disable(gl.STENCIL_TEST);
}

/**
 * Draws light from below on whatever is there, but not on what hangs so high over the street that from
 * right above it hides it, as the top of a billboard does (`Uprights.aloft`): that has both marks.
 */
export function belowBoards(gl: GL, draw: () => void) {
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.NOTEQUAL, Marked.trees | Marked.stands, OFF_GROUND);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  draw();
  gl.disable(gl.STENCIL_TEST);
}

/** The light on a stage (stage-pass.ts), a texel a character, and its lamps, m from its corner; and how many characters the map has moved since. */
export type StageLight = {
  texture: WebGLTexture;
  lamps: readonly StageLamp[];
  moved: readonly [number, number];
};
/** So many lights of `stride` numbers each. */
export type ColoredLights = { list: Float32Array; stride: number; count: number };

export type DrawingFrame = PickGrid & {
  /** The canvas's own, not the scene's. */
  view: View;
  grid: Grid;
  placement: GridPlacement;
  /** The tiles' records: streets, tracks, walls and trees. */
  layers: RoadLayers;
  agents: readonly VisibleAgent[];
  /** Whom of them today's events draw themselves (festive.ts `draws`). */
  staged?: ((agent: VisibleAgent) => boolean) | undefined;
  /** Whom the camera follows, one of `agents`. */
  followed?: VisibleAgent | undefined;
  /** Smoke (life/exhaust.ts `PUFF_STRIDE`). */
  puffs?: ArrayLike<number> | undefined;
  /** What answers the visitor's clicks (touch.ts). */
  touches?: readonly LiveTouch[] | undefined;
  /** The trees whose leaves are aside, as the mouse is over them (touch/parting.ts). */
  parted?: readonly Parted[] | undefined;
  /** The visitor's flashlight, while it shines (touch/flashlight.ts): animals' eyes shine in it. */
  light?: Beam | undefined;
  /** Whom the visitor carries: drawn from this, and not where the simulation has them. */
  carried?: CarriedLook | undefined;
  /** 0-1: how much of the lamps' light on the water is drawn by itself, over the ground (river/). */
  waterLit?: number | undefined;
  /** Draws the billboards, on a map that leans (billboards/). */
  billboards?: Drawing | undefined;
  /** Draws what the LED screens are made of there; their pictures are drawn later (screens/draw.ts). */
  screenSteel?: Drawing | undefined;
  /** Draws what stands on posts and round yards there (raised/), and says which building sites it `raises`. */
  raised?: { draw: Drawing; raises: (site: VisibleAgent) => boolean } | undefined;
  /** Draws the city's sports complexes (gatherings/). */
  venues?: Drawing | undefined;
  /** Those and the LED screens, for what they shade (pole-shadows.ts, standing.ts). */
  boards?: readonly Board[] | undefined;
  /** What the billboards throw on the ground by night (billboards/ `glowOf`). */
  boardLights?: readonly Shine[] | undefined;
  /** Draws the rice plots, in a city that has them (fields/). */
  paddies?: Drawing | undefined;
  /** Draws the banks round the ponds, in a city that has any (grounds/). */
  grounds?: Drawing | undefined;
  /** Draws how its golf courses are mown and the gravel of its power stations, over the sun on the ground: they have their own look in it. */
  lawns?: Drawing | undefined;
  /** Draws the roads that are built there, over the lines that streets are from afar. */
  byways?: Drawing | undefined;
  /** Draws the lights in the roads there, which nothing dims (grounds/studs/). */
  studs?: Drawing | undefined;
  /** Draws what stands high on them: the steel of a power station and its lines. */
  steel?: Drawing | undefined;
  /** The city's rivers rise and fall, and are told from its ponds, canals and the sea (`climate.rivers`). */
  rivers?: boolean;
  /** Draws the creeks (river/brooks.ts), over the lines that they are without; whether it did. */
  brooks?: ((...given: Parameters<Drawing>) => boolean) | undefined;
  /** Puts the light on a mountain's slopes on all that stands there (mountain/hills.ts). */
  hills?: Drawing | undefined;
  /** Draw the streams on its slopes that run through woods: on their floor, and from afar over them (river/brooks.ts). */
  streams?: { readonly near: Drawing; readonly far: Drawing } | undefined;
  /** Draw the rainwater that runs down the streets, while there is any: near, and from afar (runoff/). */
  runoff?: { readonly near: Drawing; readonly far: Drawing } | undefined;
  /** Lamps, signals, poles, flags and what the season hangs up; and the signals' clock, if it `runs`. */
  fixtures: readonly StreetFixture[];
  clock: {
    at: number;
    runs?: boolean;
    offsets?: SignalOffsets | undefined;
    /** The same clock where whoever moves is drawn, between two of its steps (life/glide.ts). */
    drawn?: number | undefined;
  };
  /** Whether the bunting and the carnival's rides are on the stage of today's season (festive.ts). */
  decked?: boolean | undefined;
  /** Whether this machine draws headlight beams (quality.ts). */
  beams?: boolean;
  /** Whether a brownout has its marks among the cells' lights (power/mark.ts). */
  cut: boolean;
  /** The dark it leaves over all that stands still (drawings/blackout.ts); undefined while there is none to come. */
  blackout?: boolean | undefined;
  /** Whether some of it is to be seen by day as well, as somebody has clicked it. */
  veiled?: boolean;
  /** A storm, which has its lightning, whether or not anything is without power. */
  storms?: boolean;
  /** How far and brightly each house on fire shines by night, if any does (fire/light.ts). */
  fires?: readonly FireLight[] | undefined;
  /** The LED screens as they are now (screens/). */
  screens?: readonly LitScreen[] | undefined;
  /** The lines of fire that creep over the fields by night (fields/burning.ts). */
  fieldFires?: readonly FieldFire[] | undefined;
  /** Where the lightning whose light is on the map now has struck something in view (storm/bolt.ts). */
  struck?: LngLat | undefined;
  /** The amber light that turns on the truck of whoever mends a line (power/beacon.ts). */
  beacon?: Beacon | undefined;
  /** The strings of bulbs where people sit outside (nightlife/lights.ts). */
  nightLights?: readonly NightLight[] | undefined;
  /** The lamps and shops that light the cells while it is dark (life/lights.ts `packLights`). */
  lamps?: readonly VisibleLamp[] | undefined;
  /** Lists the colored lights of the frame, as `packLights` in screens/draw.ts packs them. */
  colored?: ((frame: DrawingFrame) => ColoredLights) | undefined;
  /** The light of what an event or a season hangs out: lanterns, strings of bulbs (festive.ts). */
  festal?: ((programs: Programs, frame: DrawingFrame) => StageLight | undefined) | undefined;
  /** Whether a place is without power just now, for lights that only a drawing knows of. */
  unpowered?: ((at: readonly [number, number]) => boolean) | undefined;
  theme: ThemeResources;
  lighting: FrameLighting;
  weather: Weather;
  sun: Sun | null;
  /** Where it is, below the horizon too: its last light is still on the treetops (drawings/gold.ts). */
  sunAt?: Sun | undefined;
  /** The moon while things have a shadow under it (life/moon.ts). */
  moonCast?: MoonCast | undefined;
  /** 0-1: how much of what buildings and trees cast is in its target now (shadows.ts). */
  shadows?: number | undefined;
  daylight: number;
  moon: number;
  /** How bright each class's roofs are (`awakeRoofs`); without it, as they are with all awake. */
  awake?: Float32Array | undefined;
  /** What the homes have on (drawings/homes.ts), in a city that says how its evenings go. */
  homes?: Homes | undefined;
  /** What the city's lights from afar go by (drawings/glow.ts). */
  glow?: GlowScene | undefined;
  /** What kind of place each part of the city is, and its soils (drawings/quarters.ts). */
  quarters?: Quarters | undefined;
  /** Whether it shows a year before today's map begins, of whose quarters nothing is known. */
  past?: boolean;
  /** Which trees the city has (species.ts). */
  species: CityTrees;
  time: number;
  /** How buildings lean (tilt.ts), and what each character shows since (drawings/tilt.ts). */
  tilt?: Tilt | undefined;
  shown?: WebGLTexture | undefined;
  /**
   * How far the rivers' water lies under the streets then, m (river/level.ts): the only level of it that
   * there is. 0 on a flat map; and the posts of the bridges over it (river/ways.ts).
   */
  sunk?: number | undefined;
  posts?: readonly Post[] | undefined;
  /** What gives whoever moves their height then (drawings/stand), once it is loaded. */
  stand?: Stand | undefined;
  /** Whether a place is on a river, and not on a pond or in a flooded street; and what the waves of boats do there (river/). */
  onRiver?: ((at: LngLat) => boolean) | undefined;
  heaves?: ((at: LngLat) => Heave | undefined) | undefined;
  /** The buildings whose walls somebody described, and where in the cells' record a feature is. */
  facades?: readonly FacadeLook[] | undefined;
  indexOf?: ((feature: string) => number) | undefined;
  focused: boolean;
  /** How deep the flood stands on a street at a place, m, while there is one (life/flood.ts). */
  flooded?: ((lng: number, lat: number) => number) | undefined;
  /** The waves that break against its walls just now (storm/swells.ts). */
  slapping?: readonly Slapping[] | undefined;
  /** The classes it has, a bit each (focus.ts `classMask`), and who of those that move. */
  held: Uint32Array;
  heldLife: ReadonlySet<LifeFocus>;
};

/** Draws into the picks, which are bound, one fragment a character. Leaves blending off. */
export type Drawing = (
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
) => void;

/**
 * Draws over the printed map, with what the print was `given` (ascii.ts): those who are under its names,
 * or the vehicles, which go `over` them.
 */
export type Printing = (
  gl: GL,
  programs: Programs,
  frame: DrawingFrame,
  given: Record<string, unknown>,
  over: boolean,
) => void;

/** What `drawingGlsl` asks for. */
export function drawingUniforms(targets: CellTargets, frame: DrawingFrame) {
  const { view, grid, scene } = frame;
  return {
    u_scene: scene.texture,
    u_subClass: (frame.crowned ? targets.sub : targets.subBase).classTex,
    u_size: [scene.width, scene.height],
    u_box: frame.box,
    u_offset: frame.offset,
    u_base: frame.base.map((at) => at & 4095),
    u_shift: [grid.shiftX, grid.shiftY],
    u_cell: [view.cellDev.w, view.cellDev.h],
    u_perMeter: 1 / frame.metersPerPx,
    u_focus: frame.focused,
    u_accent: frame.theme.uniforms.accent,
    u_moonlight: moonShown(frame.moon, frame.daylight),
  };
}

/** What `gustGlsl` (life/gusts.ts) and `metersAt` ask for: the gusts, and where on the ground they are. */
export const windUniforms = ({ weather, view, grid, box, lighting, time }: DrawingFrame) => ({
  ...gustUniforms(weather, view.cellDev, grid, box),
  u_time: time,
  u_meterOrigin: lighting.u_meterOrigin,
  u_meterStep: lighting.u_meterStep,
});

/**
 * Lets a drawing read, from `picks`, the characters that it draws over: those are of whoever moves,
 * and start as a copy of these anyway (ascii.ts).
 */
export function copyPicks(gl: GL, { slots: [width, height], ground, framebuffer }: DrawingFrame) {
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, framebuffer);
  gl.blitFramebuffer(0, 0, width, height, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, ground);
}
