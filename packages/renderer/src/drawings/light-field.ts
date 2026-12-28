/**
 * How much light comes to each character of the ground by night, from all that shines there: streetlights,
 * lanterns, open shops, lit windows, vendors' bulbs, LED screens, headlights, sirens, trains, fires, flashlights,
 * candles, and what a season hangs out. Every one of them is listed here once, as high and as strong as it
 * is (life/light-sources.ts), and the shadows of leaves (leaf-shadows.ts), of whoever moves and whatever stands
 * (lamp-shadows.ts) all go by this list and by what is left of the
 * light (life/lamp-shadows.ts). A house stops the light of what is lower than its roof.
 */
import { characterMeters, ramp } from '../characters';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { FLOOD } from '../life/config';
import { powerOf } from '../life/headlights';
import { DARK, Form, type Light } from '../life/lamp-shadows';
import {
  AROUND,
  ENDS,
  FLASH_LIGHT,
  HEADS,
  MOON,
  reachOf,
  SEEN,
  SOURCES,
  type SourceName,
  WALL_LIGHT,
} from '../life/light-sources';
import { LampState, type VisibleLamp } from '../life/lights';
import { smoothstep } from '../life/sky';
import { tileAt } from '../life/still-casters';
import { optionalProgram } from '../optional-programs';
import { BEACON } from '../power/beacon';
import type { ProgramInfo } from '../program-info';
import { HOME_STRIDE } from '../raster/homes';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { roadPlace } from '../roads';
import { lightFieldFragment, lightFieldVertex, TEXELS } from '../shaders/drawings/light-field';
import { shadowFall } from '../sunlight';
import type { TileId } from '../tiles';
import { moonShade } from './clouds';
import { coverUniforms } from './cover';
import { drawingUniforms, type ColoredLights, type DrawingFrame, type StageLight } from './frame';
import { headBeams } from './headlights';

/** At most so many lights a frame, and so many lamps and shops and so many homes among them. */
export const MOST = { lights: 900, lamps: 360, homes: 300 } as const;
/** From how dark it is on the lamps shine, to where they are at full. */
const COMES = [0.25, 0.8] as const;
/** Two lights nearer to each other than this, m, are one: a lone lamp's pool, and its color. */
const SAME = 1.5;
/** So far beside a promenade's lamps, m, their pair's color lies from afar: it is no light of its own. */
const BESIDE = 9;
/** Of what is so weak less counts, lux, for where there is nothing else: a candle's, a wand's. */
const FAINT = AROUND / 2;
/** From how large a character is, m, the windows of homes still light the ground beside them. */
const WINDOWS = 0.9;

/** From how large a character is, m, shadows by night go, to where they would be specks. */
const FAR = [1.5, 2] as const;
/** From how much daylight of the lamps on they fade, and where they are gone. */
const DAY = [0.25, 0.75] as const;
/** How much of the lamps' light there is to have a shadow in, 0-1. */
export function lampLight({ view, weather, daylight, focused, beams }: DrawingFrame): number {
  if (focused || beams === false) return 0;
  const lit = 1 - ramp(weather.lampDay ?? daylight, DAY);
  return lit && lit * (1 - ramp(characterMeters(view.camera), FAR));
}
/** And how much of the moon's: from no farther than that of the lamps. */
export const moonLight = (frame: DrawingFrame): number =>
  frame.beams === false ? 0 : moonShade(frame) * (1 - ramp(characterMeters(frame.view.camera), FAR)); // prettier-ignore

/** The lights of the frame: the same objects each time, of which so many count. */
const lights: Light[] = [];
let found = 0,
  /** The first so many of them are the lamps, shops and homes. */
  still = 0,
  /** So many and the lamps of billboards are all that is the same in every frame. */
  same = 0,
  /** And so many shine the same, for the LED screens among them only change their colors. */
  stays = 0,
  /** And so many of all are to be drawn here: what else shines is laid by the season's stage. */
  drawn = 0;
function another(): Light | undefined {
  if (found === MOST.lights) return undefined;
  return Object.assign((lights[found++] ??= { ...DARK }), DARK);
}
/** One of a kind, `share` times as strong, m from the canvas's corner. */
function shines(by: SourceName, x: number, y: number, share = 1, least: number = ENDS) {
  const light = another();
  if (!light) return undefined;
  const { high, candela, size } = SOURCES[by];
  Object.assign(light, { x, y, high, size, candela: candela * share });
  light.reach = reachOf(light, least);
  return light;
}

/** Where the lamps that burn are, in the units of a tile, and how they are: worked out once a list. */
type Placed = { tile: TileId; at: Float64Array };
const LAMP = 10;
const placed = new WeakMap<readonly VisibleLamp[], Placed>();
const BY = ['streetlight', 'lantern', 'lone', 'shop', 'work', 'flare', 'arc', 'spark'] as const satisfies readonly SourceName[]; // prettier-ignore
const Kind = { streetlight: 0, lantern: 1, lone: 2, shop: 3, flood: BY.length } as const;
/** So far may the walls of a building go on past where its light comes out, m, and round a fire in it. */
const WALLS = { lit: 4, fire: 14 } as const;
/** How cool the light of a shop is, by its tint (shaders/drawings/lamplight.ts `SHOP_POOLS`). */
const SHOPS = [0.2, 1, 0] as const;
function placeLamps(lamps: readonly VisibleLamp[]): Placed {
  let own = placed.get(lamps);
  if (own) return own;
  const tile = tileAt(...(lamps[0]?.pool ?? [0, 0]));
  const unit = metersPerUnit(tile);
  const at = new Float64Array(lamps.length * LAMP);
  let i = 0;
  for (const { state, pool, east, low, lone, by, level = 1, seed, box } of lamps) {
    // Of a graveyard's candles each is too faint, and there are too many.
    if (state === LampState.dead || state === LampState.candle) continue;
    const { x, y } = lngLatToTile(tile, ...pool);
    const [shop, flood] = [state === LampState.shop, state === LampState.flood && !by];
    if (low) {
      let one = false;
      for (let k = Math.max(0, i - (HEADS.each - 1) * LAMP); k < i && !one; k += LAMP) {
        one = at[k + 4] === Kind.lantern && Math.hypot(at[k]! - x, at[k + 1]! - y) * unit < HEADS.apart; // prettier-ignore
        // Their light is shared out among them (atlas/lights.ts).
        if (one) at[k + 3]! += level;
      }
      if (one) continue;
    }
    at[i++] = x;
    at[i++] = y;
    // How far a wide light goes that comes from everywhere. And that of an arc, by which it is as
    // strong as it is.
    const reach = (lngLatToTile(tile, ...east).x - x) * unit;
    at[i++] = reach;
    at[i++] = by ? (reach / reachOf(SOURCES[by], SEEN.from)) ** 3 : level;
    at[i++] = by ? BY.indexOf(by) : shop ? Kind.shop : flood ? Kind.flood : low ? Kind.lantern : lone ? Kind.lone : Kind.streetlight; // prettier-ignore
    at[i++] = by ? 1 : shop ? SHOPS[(seed >> 3) as 0] : 0;
    // The house that a shop shines out of: the way it stands, and half how wide and deep it is, m.
    for (let k = 0; k < 4; k++) at[i++] = box?.[k] ?? 0;
  }
  placed.set(lamps, (own = { tile, at: at.subarray(0, i) }));
  return own;
}

/** Lists the frame's lights, in m from the canvas's corner. */
export function findLights(
  frame: DrawingFrame,
  place: (tile: TileId) => ReturnType<typeof roadPlace>,
  hung?: StageLight,
) {
  const { lamps, fires = [], agents, placement, grid, view, metersPerPx, colored, light: visitors, struck, beacon } = frame; // prettier-ignore
  found = still = same = stays = 0;
  const [east, south] = [view.width * metersPerPx, view.height * metersPerPx];
  const seen = (x: number, y: number, by: number) =>
    x > -by && y > -by && x < east + by && y < south + by;
  // They come on as their pools do (shaders/glyph.ts `lamps`).
  const lit = smoothstep(...COMES, 1 - (frame.weather.lampDay ?? frame.daylight));
  if (lamps?.length && lit > 0) {
    const { tile, at } = placeLamps(lamps);
    const [wide, tall, left, top] = place(tile);
    for (let i = 0; i < at.length && found < MOST.lamps; i += LAMP) {
      const x = (at[i]! * wide + left) * metersPerPx,
        y = (at[i + 1]! * tall + top) * metersPerPx;
      const [level, kind] = [at[i + 3]! * lit, at[i + 4]!];
      if (!seen(x, y, 45 + at[i + 8]!)) continue;
      if (kind === Kind.flood) {
        const light = another();
        const reach = at[i + 2]!;
        if (light) Object.assign(light, { form: Form.soft, x, y, reach, candela: FLOOD.strength * lit }); // prettier-ignore
        continue;
      }
      const light = shines(BY[kind]!, x, y, level);
      if (!light) break;
      light.cool = at[i + 5]!;
      if (kind !== Kind.shop) continue;
      light.form = Form.house;
      light.inside = WALLS.lit;
      light.widens = 1;
      light.wayX = at[i + 6]!;
      light.wayY = at[i + 7]!;
      light.half = at[i + 8]!;
      light.deep = at[i + 9]!;
    }
  }
  if (lit > 0) findWindows(frame, place, lit, seen);
  still = found;
  const tints = colored?.(frame);
  if (tints) findColored(tints, metersPerPx, (form) => form === Form.flood);
  same = found;
  if (tints) findColored(tints, metersPerPx, (form) => form === Form.panel);
  stays = found;
  const spot = (at: readonly [number, number]) => {
    const [col, row] = placement.toCell(...at);
    return [(col * view.cellDev.w - grid.shiftX) * metersPerPx, (row * view.cellDev.h - grid.shiftY) * metersPerPx] as const; // prettier-ignore
  };
  for (const fire of fires) {
    const [x, y] = spot(fire.at);
    const light = seen(x, y, 60) ? shines('house', x, y, fire.strength) : undefined;
    // The house that burns stands round it.
    if (light) light.inside = WALLS.fire;
  }
  const { flash = 0 } = frame.weather;
  if (flash > 0) {
    // In the clouds it comes from everywhere; where it strikes it is a light like any other.
    const light = another();
    if (light) Object.assign(light, { form: Form.soft, reach: 1e6, candela: (FLASH_LIGHT / WALL_LIGHT) * flash }); // prettier-ignore
    if (struck) shines('bolt', ...spot(struck), flash);
  }
  if (beacon) {
    const [x, y] = spot(beacon.at);
    for (const turn of seen(x, y, 60) ? [beacon.turn, beacon.turn + Math.PI] : []) {
      const light = shines('beacon', x, y, lit);
      if (light) Object.assign(light, { form: Form.beam, wayX: Math.cos(turn), wayY: Math.sin(turn), half: 0.1, widens: Math.tan(BEACON.half), own: 3 }); // prettier-ignore
    }
  }
  const { beams } = headBeams(frame);
  for (const {
    x,
    y,
    way,
    light: { off, spread, reach, lamps: worn, strength, cool },
  } of beams) {
    // prettier-ignore
    if (!strength || !seen(x, y, 60)) continue;
    const { near } = SOURCES.headlight;
    const light = shines('headlight', x, y, powerOf({ reach, strength, lamps: worn }));
    if (light) Object.assign(light, { form: Form.beam, wayX: way[0], wayY: way[1], half: off, widens: spread, near, cool, lamps: true }); // prettier-ignore
  }
  if (visitors && visitors.strength > 0) {
    // It shines down from right above, so nobody's shadow lies beside them in it.
    const light = another();
    const [x, y] = [visitors.at[0] * metersPerPx, visitors.at[1] * metersPerPx];
    if (light) Object.assign(light, { form: Form.soft, x, y, reach: visitors.reach * metersPerPx, candela: VISITORS * visitors.strength }); // prettier-ignore
  }
  findCarried(agents, spot, seen, lit);
  if (tints) findColored(tints, metersPerPx, (form) => form !== Form.flood && form !== Form.panel);
  drawn = found;
  if (hung) findHung(hung, frame, seen);
}
/** The lamps and flames of the season's stage, whose light it has laid itself: only for their shadows. */
function findHung(
  { lamps, moved }: StageLight,
  { box, offset, metersPerPx }: DrawingFrame,
  seen: (x: number, y: number, by: number) => boolean,
) {
  const left = (moved[0] * box[0] + offset[0]!) * metersPerPx,
    top = (moved[1] * box[1] + offset[1]!) * metersPerPx;
  for (const { x, y, high, reach, strength, size } of lamps) {
    if (!seen(x - left, y - top, reach)) continue;
    const light = another();
    if (!light) return;
    Object.assign(light, { form: Form.stage, x: x - left, y: y - top, high, reach, candela: strength, size }); // prettier-ignore
  }
}
/** How much the visitor's flashlight counts: about as much as the brightest lamp. */
const VISITORS = 8;

/** What people carry, and the bulb over a cart, which its vendor stands under. */
function findCarried(
  agents: DrawingFrame['agents'],
  spot: (at: readonly [number, number]) => readonly [number, number],
  seen: (x: number, y: number, by: number) => boolean,
  lit: number,
) {
  for (const {
    kind,
    vehicle,
    peddler,
    lng,
    lat,
    candle,
    torch,
    wand,
    works,
    ahead,
    lantern,
  } of agents) {
    // prettier-ignore
    const bulb = kind === 'person' && (vehicle === 'cart' ? 1 : (peddler?.lamp ?? 0));
    const shone = lantern?.glow;
    if (!bulb && !candle && !torch && !wand && !shone && works?.kind !== 'floodlight') continue;
    const [x, y] = spot([lng, lat]);
    if (!seen(x, y, 40)) continue;
    let [wayX, wayY] = [0, 0];
    if (ahead && (torch || wand || shone)) {
      const [ax, ay] = spot(ahead);
      const long = Math.hypot(ax - x, ay - y) || 1;
      [wayX, wayY] = [(ax - x) / long, (ay - y) / long];
    }
    let light: Light | undefined;
    if (bulb) {
      light = shines('cart', x, y, bulb * lit);
      if (light) light.own = 0.9;
    }
    if (works?.kind === 'floodlight') light = shines('stand', x, y, lit);
    if (shone && (light = shines('boat', x + wayX * lantern.ahead, y + wayY * lantern.ahead, shone))) light.own = 0.5; // prettier-ignore
    if (torch && (light = shines('torch', x + 0.4 * wayX, y + 0.4 * wayY, 1, FAINT)))
      Object.assign(light, { form: Form.beam, wayX, wayY, half: 0.05, widens: 0.45, near: SOURCES.torch.near, own: 0.7 }); // prettier-ignore
    if (wand && (light = shines('wand', x + 0.5 * wayX, y + 0.5 * wayY, 1, FAINT))) light.own = 0.8;
    if (candle && (light = shines('candle', x, y, 1, FAINT))) light.own = 0.6;
    if (found === MOST.lights) return;
  }
}

/** The windows of the homes where somebody has a light on, close by. */
function findWindows(
  { homes: known, layers, metersPerPx, box, unpowered }: DrawingFrame,
  place: (tile: TileId) => ReturnType<typeof roadPlace>,
  lit: number,
  seen: (x: number, y: number, by: number) => boolean,
) {
  if (!known || metersPerPx * box[0] > WINDOWS) return;
  const most = Math.min(MOST.lights - 200, found + MOST.homes);
  for (const { tile, mesh } of layers.tiles) {
    const { homes } = mesh;
    if (!homes) continue;
    const [wide, tall, left, top] = place(tile);
    const unit = metersPerUnit(tile);
    for (let i = 0; i < homes.length && found < most; i += HOME_STRIDE) {
      const x = (homes[i + 4]! * wide + left) * metersPerPx,
        y = (homes[i + 5]! * tall + top) * metersPerPx;
      if (!seen(x, y, 20) || !known.lit(homes[i]!)) continue;
      if (unpowered?.(tileToLngLat(tile, { x: homes[i + 1]!, y: homes[i + 2]! }))) continue;
      const light = shines('window', x, y, lit);
      if (!light) return;
      const [alongX, alongY] = [homes[i + 6]!, homes[i + 7]!];
      const long = Math.hypot(alongX, alongY) || 1;
      light.form = Form.house;
      light.inside = WALLS.lit;
      light.wayX = -alongY / long;
      light.wayY = alongX / long;
      light.half = long * unit;
      light.deep = homes[i + 8]! * unit;
    }
  }
}

/** The colored lights (screens/draw.ts) of the forms that are `asked` for: some are the color of a lamp that is known already. */
function findColored(
  { list: all, stride, count }: ColoredLights,
  metersPerPx: number,
  asked: (form: number) => boolean,
) {
  const pools = Math.min(still, found);
  // It is that of a lamp that stands there, never of one that comes by.
  const stands = (one: Light) => !one.inside && one.form === Form.round;
  for (let i = 0; i < count; i++) {
    const at = i * stride;
    if (!asked(all[at + 18]!)) continue;
    const [x, y] = [all[at]! * metersPerPx, all[at + 1]! * metersPerPx];
    const [reach, half, high, candela] = [all[at + 4]!, all[at + 5]!, all[at + 6]!, all[at + 7]!];
    const round = !all[at + 2] && !all[at + 3];
    const [left, right] = [at + 8, at + 12].map((k) => [all[k]!, all[k + 1]!, all[k + 2]!] as const); // prettier-ignore
    const wash = { wash: true, left: left!, right: right! };
    let light: Light | undefined;
    for (let k = 0; round && k < pools && !light; k++) {
      const one = lights[k]!;
      if (Math.abs(one.x - x) < SAME && Math.abs(one.y - y) < SAME && stands(one)) light = one;
    }
    if (light) {
      Object.assign(light, wash);
      continue;
    }
    if (all[at + 22]) {
      let pair = false;
      for (let k = 0; k < pools; k++) {
        const one = lights[k]!;
        if (!stands(one) || Math.hypot(one.x - x, one.y - y) > BESIDE) continue;
        Object.assign(one, wash);
        pair = true;
      }
      if (pair) continue;
    }
    if (!(light = another())) return;
    Object.assign(light, wash, { x, y, high, candela, reach, wayX: all[at + 2]!, wayY: all[at + 3]!, half: round ? 0 : half, form: all[at + 18]! as Form, widens: all[at + 16]!, size: all[at + 19]!, near: all[at + 20]!, cool: all[at + 21]!, heads: all[at + 11]!, before: all[at + 15]! }); // prettier-ignore
  }
}

/** The lights of the frame, once they are found, of which so many count. */
export const lightsFound = () => ({ lights, count: found, still, same });

const WIDE = TEXELS * 4;
/** The frame's lights as the shaders read them (`lampsGlsl`), and after them the moon. */
const list = new Float32Array((MOST.lights + 1) * WIDE);
/** Which of them the moon is. */
export const MOON_AT = MOST.lights;
export function packSource(out: Float32Array, one: Light, which: number) {
  let at = which * WIDE;
  out[at++] = one.x;
  out[at++] = one.y;
  out[at++] = one.wayX;
  out[at++] = one.wayY;
  out[at++] = one.half;
  out[at++] = one.deep;
  out[at++] = one.reach;
  out[at++] = one.high;
  out[at++] = one.candela;
  out[at++] = one.size;
  out[at++] = one.widens;
  out[at++] = one.near;
  out[at++] = one.form;
  out[at++] = one.cool;
  out[at++] = one.inside;
  out[at++] = (one.wash ? 1 : 0) + (one.lamps ? 2 : 0);
  for (let k = 0; k < 3; k++) {
    out[at + k] = one.left[k]!;
    out[at + 4 + k] = one.right[k]!;
  }
  out[at + 3] = one.heads;
  out[at + 7] = one.before;
}

/** The moon is so far off that all it shines on has its shadow the same way: so long for each m of height. */
function packMoon(out: Float32Array, frame: DrawingFrame) {
  const [x, y, long] = shadowFall(frame.moonCast);
  packSource(out, { ...DARK, form: Form.moon, wayX: x * long, wayY: y * long, candela: MOON * moonLight(frame) }, MOON_AT); // prettier-ignore
}

type Sheet = { texture: WebGLTexture; framebuffer: WebGLFramebuffer };
type Target = {
  slots: string;
  /** What stands still, kept until the ground is drawn anew, and with it all that moves. */
  still: Sheet;
  all: Sheet;
  /** Whether `still` is of the ground as it is now, with these lamps and so many lights, and `all` of this very frame. */
  kept: boolean;
  stays: number;
  lamps: DrawingFrame['lamps'];
  now: boolean;
  shown: boolean;
  /** Every light of the frame, a row each. */
  lights: WebGLTexture;
  /** The rows of those that are the same in every frame, and of the moon; and how often they or `still` were others. */
  rows: Float32Array;
  made: number;
  /** Whether more shines in this frame than those. */
  moves: boolean;
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Target>();

export const linkField = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'light-field', lightFieldVertex, lightFieldFragment);

const known = (programs: Programs): Target | undefined => {
  const info = programs.optional?.get('light-field')?.info;
  return info && held.get(info);
};
/** The ground is drawn anew: what is known of it holds no longer. */
export function forgetField(programs: Programs) {
  const target = known(programs);
  if (target) target.kept = target.now = target.shown = false;
}
/**
 * What a frame knows of its light: how much there is, a texel a character, and all that shines. And how much
 * of it is of what stands, `still`, which is the same as long as `made` is, and so are the first `same` of
 * those lights and the moon. Nothing else shines unless `moves`.
 */
export type Field = {
  field: WebGLTexture;
  lights: WebGLTexture;
  still: WebGLTexture;
  made: number;
  moves: boolean;
};
const fieldOf = ({ all, lights, still, made, moves }: Target): Field => ({
  field: all.texture,
  lights,
  still: still.texture,
  made,
  moves,
});
/** That of this frame, if somebody has asked for it. */
export const fieldNow = (programs: Programs): Field | undefined => {
  const target = known(programs);
  return target?.now ? fieldOf(target) : undefined;
};
/** Another frame begins, whose ground may be the same. */
export function nextField(programs: Programs) {
  const target = known(programs);
  if (!target) return;
  target.shown = target.now;
  target.now = false;
}
/** That of the frame that is all but drawn, for the colored lights, which come last (screens/draw.ts). */
export const fieldShown = (programs: Programs): WebGLTexture | undefined => {
  const target = known(programs);
  return target?.shown ? target.all.texture : undefined;
};

/** Draws it, unless this frame has it already; undefined while its program links. Leaves its target bound. */
export function lightField(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
): Field | undefined {
  const info = linkField(gl, programs);
  if (!info) return undefined;
  const { slots, placement, view, grid } = frame;
  const target = readyTarget(gl, info, slots);
  if (target.now) return fieldOf(target);
  const festal = frame.festal?.(programs, frame);
  findLights(frame, (tile) => roadPlace(placement.tileMatrix(tile), targets, view, grid), festal);
  for (let i = 0; i < found; i++) packSource(list, lights[i]!, i);
  packMoon(list, frame);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_2D, target.lights);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  const upload = (from: number, many: number) =>
    many && gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, TEXELS, many, gl.RGBA, gl.FLOAT, list.subarray(from * WIDE, (from + many) * WIDE)); // prettier-ignore
  upload(0, found);
  upload(MOON_AT, 1);
  gl.useProgram(info.program);
  const uniforms = {
    ...drawingUniforms(targets, frame),
    ...coverUniforms(targets, frame),
    u_slots: slots,
    u_lights: target.lights,
    // Nothing reads it while there is none, and any texture will do.
    u_festal: festal?.texture ?? targets.glyphTex,
    u_moved: festal?.moved ?? [0, 0],
  };
  gl.viewport(0, 0, ...slots);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE);
  gl.bindVertexArray(programs.emptyVao);
  /** Draws so many of them, from the first one on; from -1 the season's. */
  const draw = (first: number, count: number) => {
    if (!count) return;
    setChangedUniforms(info, { ...uniforms, u_first: first }, programs.fullUniforms);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  };
  // A screen may come on, a lamp's color change, or the moon, while the ground stays as it is.
  const known = target.kept && target.lamps === frame.lamps && target.stays === stays;
  if (!keepRows(target) || !known) target.made++;
  if (!known) {
    target.lamps = frame.lamps;
    target.stays = stays;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.still.framebuffer);
    gl.clearBufferfv(gl.COLOR, 0, DARKNESS);
    draw(0, stays);
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.still.framebuffer);
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.all.framebuffer);
  gl.blitFramebuffer(0, 0, ...slots, 0, 0, ...slots, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.all.framebuffer);
  draw(stays, drawn - stays);
  if (festal) draw(-1, 1);
  gl.disable(gl.BLEND);
  target.kept = target.now = true;
  target.moves = drawn > stays || !!festal;
  return fieldOf(target);
}
/** Where in its row a light's strength is. */
const CANDELA = 8;
/** At dusk all lamps come on a little more in every frame. By less than such a share of it nobody can tell. */
const LITTLE = 0.004;
/** Whether the rows of the lights that are the same in every frame, and of the moon, still are; remembers them. */
function keepRows(target: Target): boolean {
  const count = same * WIDE;
  let [known, was] = [target.rows.length === count + WIDE, target.rows];
  const now = (i: number) => list[i < count ? i : MOON_AT * WIDE + i - count]!;
  for (let i = 0; known && i < was.length; i++)
    known =
      i % WIDE === CANDELA ? Math.abs(now(i) - was[i]!) <= LITTLE * was[i]! : now(i) === was[i];
  if (known) return true;
  if (was.length !== count + WIDE) was = target.rows = new Float32Array(count + WIDE);
  for (let i = 0; i < was.length; i++) was[i] = now(i);
  return false;
}
const DARKNESS = [0, 0, 0, 0] as const;

function readyTarget(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Target {
  let target = held.get(info);
  const sheet = (): Sheet => ({ texture: {}, framebuffer: gl.createFramebuffer() });
  if (!target) {
    const rows = createTexture(gl, gl.RGBA32F, gl.RGBA, TEXELS, MOST.lights + 1, null, gl.FLOAT);
    target = {
      slots: '',
      still: sheet(),
      all: sheet(),
      kept: false,
      stays: 0,
      lamps: undefined,
      now: false,
      shown: false,
      lights: rows,
      rows: new Float32Array(0),
      made: 0,
      moves: false,
    };
    held.set(info, target);
  }
  if (target.slots !== slots.join()) {
    for (const one of [target.still, target.all]) {
      if (target.slots) gl.deleteTexture(one.texture);
      one.texture = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
      gl.bindFramebuffer(gl.FRAMEBUFFER, one.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, one.texture, 0);
    }
    target.slots = slots.join();
    target.kept = target.now = false;
  }
  return target;
}
