/** Roofs, as ASCII drawings (drawings.ts, shaders/drawings/roofs.ts). */
import { WINDOW_GROUPS, windowShares, type SeasonVigil, type WindowGroup } from '@atlas/shared';
import { classId, MAX_CLASSES, roofClasses, type RenderClass } from '../classes';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { ALL_UP } from '../ascii';
import { characterMeters, isFar, ramp } from '../characters';
import { WINDOW_GROUP_OF, windowShareUniform } from '../life/config';
import { showerUniforms } from '../life/cloudburst';
import { glareNow } from '../life/roof-wet';
import { clamp } from '../math';
import { optionalProgram } from '../optional-programs';
import { roadPlace } from '../roads';
import { facadeFragment, facadeVertex } from '../shaders/drawings/facades';
import {
  Built,
  roofFragment,
  wallFragment,
  wallVertex,
  type Kits,
} from '../shaders/drawings/roofs';
import { fullscreenVertex } from '../shaders/fullscreen';
import { lightWay } from '../sunlight';
import { quarterPlace } from './quarters';
import { calmShown } from './calm';
import { drawingUniforms, windUniforms, type Drawing, type DrawingFrame } from './frame';
import { knownFacades } from './facades';
import { nightAt } from './night';
import { sunshine } from './shade';
import { flag, looksFrom, SHEET, stampSheet, type Looks, type Stamp } from './furniture';
import { tiltUniforms } from './tilt';
import { drawEachWall } from './walls';

/** The most m a character covers and still has a roof's own color: from there a character is several. */
const FARTHEST = 9;
/** From where the lit windows go out, the early sleepers first, to where none is left: m a character. */
const LAMPS = [3.3, 5.5] as const;

const BUILT = new Int32Array(MAX_CLASSES);
const build = (names: readonly RenderClass[], built: number) => {
  for (const name of names) BUILT[classId(name)] = built;
};
build(['terrain', 'grass', 'park', 'planting', 'pitch', 'farmland'], Built.ground);
BUILT[0] = Built.ground;
build(['road_major', 'road_mid', 'road_minor', 'path'], Built.street);
build(roofClasses, Built.roof);
// Big and mostly level, whatever slope their footprint would give them.
export const SLABS = ['building_market', 'building_hospital', 'building_station'] as const;
build(SLABS, Built.slab);
build(['building_part', 'building_woodwork'], Built.part);

const SCHOOL_FLAGS = looksFrom(
  'm',
  '#b>b<b',
  flag(['##', '##', '>>'], '##', 4),
  flag(['#', '>'], '#', 2),
  [...'PPPPPPPPPPPP'],
);
/**
 * What tells a building apart at its middle; a monument has its own (drawings/furniture.ts). The
 * first is a church's cross, which only a roof can have, and the second a flag for the wind.
 */
const MARKS = {
  marker_religious: [
    's',
    '',
    '···##···\n·######·\n···##···\n ··##·· \n ··##·· ',
    '··#··\n·###·\n··#··\n ·#· ',
    '+',
  ],
  marker_school: SCHOOL_FLAGS[0]!,
  marker_hospital: ['r', '|s-s', ".-----.\n|··#··|\n|·###·|\n|··#··|\n'-----'", '[+]', '+'],
  marker_market: ['s', '$yVr', "/VVVV\\\n| $$ |\n'----'", '[$]', '$'],
  marker_station: ['m', '[c]cokr', ".------.\n|[][][]|\n'oo--oo'", '[=]', '='],
} satisfies Partial<Record<RenderClass, Stamp>>;
/**
 * A washing line: as it hangs, with the clothes taken in, and blown to the right and to the left:
 * their hems swing out first, and then the whole of them.
 */
export const WASHING = looksFrom(
  'k',
  '%r#b=y"s',
  [
    ' %#="%#\n %# "%',
    '        \n        ',
    ' %#="%#\n  %# "%',
    '  %#="%#\n  %# "%',
    ' %#="%#\n%# "%',
    '%#="%#\n%# "%',
  ].map((clothes) => `o------o\n${clothes}`),
  ['-%#=-', '-----', '-%#=-', '--%#=', '-%#=-', '%#=--'],
  [...'~-~\\~/'],
);
/** What stands on roofs. The first is the washing, which the shader knows by that. */
export const ROOFTOP = {
  clothes: WASHING[0]!,
  tank: ['c', '', ".---.\n(·O·)\n'---'", '(O)', 'o'],
  tanks: ['c', '=m', ".-. .-.\n(o)=(o)\n'-' '-'", '(o)(o)', '8'],
  cooler: ['m', '%c', '+------+\n|(%)(%)|\n+------+', '[%%%]', '%'],
  panels: ['b', '', ' /#/#/#/\n/#/#/#/', '/#/#/', '#'],
  stairs: ['s', '=wnw', '._____.\n|=====|\n|_|n|_|', '[=n]', 'n'],
  aerial: ['m', '', '\\|/\n |\n/_\\', 'Y', "'"],
  pots: ['g', '[w]w', '["*"*"*]', '["*"]', '"'],
  vent: ['m', '', ".-.\n(@)\n'-'", '(@)', '@'],
  glass: ['c', '|m-m+m', '+--+--+\n|//|//|\n+--+--+', '[//]', '/'],
} satisfies Record<string, Stamp>;
type Thing = keyof typeof ROOFTOP;
const THINGS = Object.keys(ROOFTOP) as Thing[];
const kit = (...names: Thing[]) => names.map((name) => THINGS.indexOf(name));
/** What is on a house's slab, on a mall's, and on a slope; the oftener named, the more of it. */
export const KITS: Kits = {
  home: kit('tank', 'stairs', 'clothes', 'pots', 'tanks', 'clothes', 'aerial', 'panels'),
  trade: kit('cooler', 'vent', 'cooler', 'tanks', 'glass', 'cooler', 'panels', 'stairs'),
  slope: kit('glass', 'vent', 'glass', 'panels', 'vent', 'glass', 'aerial', 'panels'),
};
export const ROOF_STAMPS: Readonly<Record<string, Stamp>> = { ...ROOFTOP, ...MARKS };
export const ROOF_LOOKS: Looks = { clothes: WASHING, marker_school: SCHOOL_FLAGS };
const { texels, places } = stampSheet(ROOF_STAMPS, ROOF_LOOKS);
/** By size, where the things are in the sheet; and each mark's large and small. */
const things = places.map((all) => all.slice(0, THINGS.length * 3));
/** Those where a character covers so many m, and which size that is (`chosenGlsl`). */
export function thingsAt(across: number) {
  const size = across < 0.6 ? 0 : across < 1.25 ? 1 : 2;
  return { size, u_things: things[size]! };
}
const sizes = Object.keys(MARKS).flatMap((_, i) =>
  [0, 1].flatMap((size) =>
    places[size]!.slice((THINGS.length + i) * 3, (THINGS.length + i + 1) * 3),
  ),
);
const STANDING = new Int32Array(MAX_CLASSES);
Object.keys(MARKS).forEach((name, i) => (STANDING[classId(name)] = i + 1));
const DOMES = new Int32Array(MAX_CLASSES);
DOMES[classId('building_part')] = -1;
const sheets = new WeakMap<Programs, WebGLTexture>();
function sheetOf(gl: GL, programs: Programs): WebGLTexture {
  let sheet = sheets.get(programs);
  if (!sheet) {
    sheet = createTexture(gl, gl.RGBA8, gl.RGBA, SHEET, texels.length / 4 / SHEET, texels);
    sheets.set(programs, sheet);
  }
  return sheet;
}

const nobodies = new WeakMap<Programs, WebGLTexture>();
/** No homes to tell of (drawings/homes.ts): all windows go by their class. */
export function nobodyOf(gl: GL, programs: Programs): WebGLTexture {
  let nobody = nobodies.get(programs);
  if (!nobody) nobodies.set(programs, (nobody = createTexture(gl, gl.RGBA8, gl.RGBA, 1, 1)));
  return nobody;
}

/** From how light on a paint without a color is white, not concrete. */
const WHITE = 0.85;
/** Roof paints without a color are bare concrete, but for white: such a roof is a slab. A bit each, from 1. */
export function slabPaints(roofs: ArrayLike<number>): number {
  let bits = 0;
  for (let i = 0; i * 3 < roofs.length; i++) {
    const [r, g, b] = [roofs[i * 3]!, roofs[i * 3 + 1]!, roofs[i * 3 + 2]!];
    const most = Math.max(r, g, b);
    if (most < WHITE && most - Math.min(r, g, b) < 0.1 * most) bits |= 1 << (i + 1);
  }
  return bits;
}

/** The color the hour gives every character: warm as the sun goes, and cool by night. */
export function airOf(daylight: number): [number, number, number] {
  const dusk = 0.5 * (1 - Math.abs(daylight - 0.5) * 2);
  const night = 0.7 * clamp((0.7 - daylight) / 0.7);
  return ([1.1, 0.88, 0.7] as const).map(
    (warm, i) => (1 + (warm - 1) * dusk) * (1 + ([0.62, 0.72, 0.95][i]! - 1) * night),
  ) as [number, number, number];
}

/** Each class's color, and what of `Built` it is. */
const looks = new WeakMap<ArrayLike<number>, Float32Array>();
export function looksOf(colors: ArrayLike<number>): Float32Array {
  let look = looks.get(colors);
  if (!look) {
    look = Float32Array.from({ length: MAX_CLASSES * 4 }, (_, i) =>
      (i & 3) === 3 ? BUILT[i >> 2]! : (colors[(i >> 2) * 3 + (i & 3)] ?? 0),
    );
    looks.set(colors, look);
  }
  return look;
}

/** Each class with windows, and whose hours they keep (`WINDOW_GROUPS`). */
const WINDOWED = (
  [
    ...Object.entries(WINDOW_GROUP_OF),
    // A landmark's parts don't say what they are: some lamps burn all night, as a church's do.
    ['building_part', 'worship'],
    ['building_woodwork', 'worship'],
  ] as [RenderClass, WindowGroup][]
).map(([name, group]) => [classId(name), WINDOW_GROUPS.indexOf(group)] as const);
const HOME = WINDOW_GROUPS.indexOf('home');
/** A building shows this many times the pack's share of lit windows (`windowShare`) in its walls. */
const WALL_SHARE = 4;
/** Of a home's lit windows, how many are lit by a television. */
const TELEVISIONS = 0.14;
const DEFAULT_SHARES = windowShareUniform(windowShares(0));
const lits = new WeakMap<Float32Array, Float32Array>();
/** Of each class's windows, how many are lit once it is night, and how many of those by a television. */
export function litWindows(shares: Float32Array = DEFAULT_SHARES): Float32Array {
  let lit = lits.get(shares);
  if (!lit) {
    lit = new Float32Array(MAX_CLASSES * 2);
    for (const [id, group] of WINDOWED)
      lit.set([WALL_SHARE * shares[group]!, group === HOME ? TELEVISIONS : 0], id * 2);
    lits.set(shares, lit);
  }
  return lit;
}

/** How bright a roof is once all under it sleep, as a share of the evening's. */
const ASLEEP = 0.55;
const NOON = 720;
/**
 * How bright each class's roofs are, `minutes` past midnight, by how many under them are still up of
 * the most since noon: homes darken as the town falls asleep, not before it has lit its lamps, and
 * where as many are lit all night, as in a hospital, none does. What is no building counts as homes,
 * for the blocks of the map from afar. A `vigil` keeps homes up later.
 */
export function awakeRoofs(
  daylight: number,
  minutes: number,
  life?: Parameters<typeof windowShares>[1],
  vigil?: SeasonVigil,
): Float32Array {
  const up = (at: number) => windowShareUniform(windowShares(at % 1440, life, vigil));
  const most = up(minutes);
  const bright = most.slice();
  for (let at = NOON; at < minutes + (minutes < NOON ? 1440 : 0); at += 30)
    up(at).forEach((share, i) => (most[i] = Math.max(most[i]!, share)));
  bright.forEach((share, i) => {
    const asleep = most[i]! && 1 - share / most[i];
    bright[i] = 1 - (1 - ASLEEP) * asleep * nightAt(daylight);
  });
  const roofs = new Float32Array(MAX_CLASSES).fill(bright[HOME]!);
  for (const [id, group] of WINDOWED) roofs[id] = bright[group]!;
  return roofs;
}

/**
 * How many of the washing lines have their clothes out: they are taken in for the night and with the
 * first drops, and come back as the streets dry.
 */
export const washingOut = ({ daylight, weather }: Pick<DrawingFrame, 'daylight' | 'weather'>) =>
  Math.min(
    clamp((daylight - 0.35) / 0.4),
    clamp(1 - 3 * weather.rain),
    clamp((0.75 - (weather.wet ?? 0)) / 0.6),
  );

const marked = Object.keys(MARKS).length;
const roofs = [false, true].map((tilted) => () => roofFragment(KITS, THINGS.length, tilted));
const walls = [false, true].map((tilted) => () => wallFragment(tilted));
const WALL_VERTEX = [false, true].map((tilted) => wallVertex(marked, tilted));
/** Buildings that lean (tilt.ts) have programs of their own, which only a tilted map links. */
const nameOf = (name: string, tilted: boolean) => (tilted ? `${name}-tilted` : name);
const roofsOf = (gl: GL, programs: Programs, tilted: boolean) =>
  optionalProgram(
    gl,
    programs,
    nameOf('ascii-roofs', tilted),
    fullscreenVertex,
    roofs[Number(tilted)]!,
  );
const wallsOf = (gl: GL, programs: Programs, tilted: boolean) =>
  optionalProgram(
    gl,
    programs,
    nameOf('ascii-walls', tilted),
    WALL_VERTEX[Number(tilted)]!,
    walls[Number(tilted)]!,
  );
const facadesOf = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-facades', facadeVertex, facadeFragment);
export const linkRoofs = (gl: GL, programs: Programs) => roofsOf(gl, programs, false);
export const linkWalls = (gl: GL, programs: Programs) => wallsOf(gl, programs, false);
export const linkTiltedRoofs = (gl: GL, programs: Programs) => roofsOf(gl, programs, true);
export const linkTiltedWalls = (gl: GL, programs: Programs) => wallsOf(gl, programs, true);
export const linkFacades = facadesOf;
export const drawRoofs: Drawing = (gl, programs, targets, frame) => {
  const { view, grid, theme, box, metersPerPx } = frame;
  // From afar a house is a block of its roof's color, and from farther still a block is (ascii.ts).
  const far = isFar(view.camera);
  const across = box[0] * metersPerPx;
  // Where all is blocks they keep what they need of the roofs (blocks.ts).
  const calm = calmShown(gl, programs, view.camera);
  if (across > FARTHEST || calm >= 1) return;
  const { shown } = frame;
  const roof = roofsOf(gl, programs, !!shown);
  if (!roof) return;
  const { daylight, weather } = frame;
  const { rain, wet = 0, cloudCover = 0 } = weather;
  const record = frame.crowned ? targets.sub : targets.subBase;
  const shared = {
    ...drawingUniforms(targets, frame),
    ...windUniforms(frame),
    u_subAttr: record.attrTex,
    u_subId: record.idTex,
    u_glyphs: targets.glyphTex,
    u_stamps: sheetOf(gl, programs),
    u_look: looksOf(theme.map.tables.colors),
    ...(shown && tiltUniforms(targets, frame)),
    u_roofs: theme.uniforms.roofs,
    u_awnings: theme.uniforms.awnings,
    u_sun: lightWay(frame),
    u_high: sunshine(frame),
    u_air: airOf(frame.daylight),
    u_night: nightAt(frame.daylight),
    // Under a storm's clouds less light is left to take; and where all turns to blocks, those are
    // lit by blocks.ts.
    u_dark: nightAt(frame.daylight) * (1 - 0.4 * Math.min(1, weather.gloom ?? rain)) * (1 - calm),
    u_slabs: slabPaints(theme.uniforms.roofs),
    u_awake: frame.awake ?? ALL_UP,
    u_light: targets.lightTex,
    u_cut: frame.cut,
    u_homes: frame.homes?.texture(gl, programs) ?? nobodyOf(gl, programs),
  };
  /** And of the lamps in the rooms. */
  const rooms = {
    u_lit: litWindows(frame.weather.windowShare),
    u_spell: frame.weather.windowSpell ?? 0,
    u_lamps: shared.u_night * (1 - ramp(characterMeters(view.camera), LAMPS)),
  };
  gl.useProgram(roof.program);
  setChangedUniforms(
    roof,
    {
      ...shared,
      ...rooms,
      ...quarterPlace(gl, roof, frame),
      u_things: thingsAt(across).u_things,
      u_washing: washingOut(frame),
      u_vines: frame.weather.year?.overgrown ?? -1,
      u_far: far,
      u_rain: rain,
      u_wet: wet,
      // None in a mountain's morning shadow, as with the gold (gold.ts).
      u_glare:
        glareNow({ altitude: frame.sun?.altitude ?? 0, daylight, cloudCover, rain }) *
        (1 - (frame.weather.shaded ?? 0)),
      ...showerUniforms(frame),
    },
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  const wall = !far && wallsOf(gl, programs, !!shown);
  if (!wall) return gl.bindVertexArray(null);

  /** The buildings' records of a tile, once each is in its place. */
  const facade = shown && facadesOf(gl, programs);
  if (facade) {
    gl.useProgram(facade.program);
    setChangedUniforms(
      facade,
      {
        ...shared,
        ...rooms,
        ...quarterPlace(gl, facade, frame),
        u_slots: frame.slots,
        u_known: knownFacades(frame.facades ?? [], frame.indexOf ?? (() => 0)),
      },
      programs.fullUniforms,
    );
    drawEachWall(gl, programs, facade, targets, frame);
  }
  gl.useProgram(wall.program);
  setChangedUniforms(
    wall,
    { ...shared, ...quarterPlace(gl, wall, frame), u_slots: frame.slots, u_sizes: sizes },
    programs.fullUniforms,
  );
  // The domes, then the walls round them, then what stands at the buildings' middles.
  for (const u_marks of [DOMES, null, STANDING]) {
    setChangedUniforms(
      wall,
      { u_points: !!u_marks, ...(u_marks && { u_marks }) },
      programs.fullUniforms,
    );
    for (const { tile, mesh } of frame.layers.tiles) {
      const records = u_marks ? mesh.points : mesh.walls;
      if (!records?.count) continue;
      const u_place = roadPlace(frame.placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(wall, { u_place }, programs.fullUniforms);
      gl.bindVertexArray(records.vao);
      if (u_marks) gl.drawArrays(gl.POINTS, 0, records.count);
      else gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, records.count);
    }
  }
  gl.bindVertexArray(null);
};
