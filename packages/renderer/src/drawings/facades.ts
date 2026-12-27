/** The walls of buildings that somebody described (shared facades.ts), as the shader looks them up. */
import {
  FACADE_FACES,
  FACADE_GROUNDS,
  FACADE_MATERIALS,
  FACADE_SHOPS,
  FACADE_STYLES,
  type FacadeLook,
  SHOP_FRONTS,
  SIGN_LETTERS,
} from '@atlas/shared';
import { createTexture, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { DrawingFrame } from './frame';

/**
 * Texels of four ints to a building (`knownGlsl`): which feature it is, its walls' and its trim's color
 * and how it is built; its sign; the color of its ground floor and of its panes, and which ways it
 * faces; and for each shop what its board says, and the colors of the board and of the letters.
 */
export const KNOWN_TEXELS = 3 + 2 * FACADE_SHOPS;
const STRIDE = KNOWN_TEXELS * 4;

/** From 1: 0 is whatever its class and height say. */
const color = (hex: string | undefined) => (hex ? parseInt(hex.slice(1), 16) + 1 : 0);
const choice = <T>(all: readonly T[], of: T | undefined) => (of ? all.indexOf(of) + 1 : 0);

/** What is written on a wall: five letters to an int, six bits each, from 1; and how many. */
export function packSign(sign = '') {
  const words = [0, 0, 0];
  [...sign].forEach((letter, i) => {
    words[Math.floor(i / 5)]! |= (SIGN_LETTERS.indexOf(letter) + 1) << (6 * (i % 5));
  });
  return [...words, sign.length] as [number, number, number, number];
}

/** Ways to face, six bits each: so many degrees to one, from 1. */
export const FACE_STEP = 6;
const packFaces = (faces: readonly number[] = []) =>
  faces
    .slice(0, FACADE_FACES)
    .reduce(
      (bits, way, i) => bits | (((Math.round(way / FACE_STEP) % (360 / FACE_STEP)) + 1) << (6 * i)),
      0,
    );

/** A building's texels, but for which feature it is. */
export function packFacade(look: FacadeLook): Int32Array {
  const row = new Int32Array(STRIDE);
  const shops = look.shops?.slice(0, FACADE_SHOPS) ?? [];
  row.set([
    0,
    color(look.color),
    color(look.trim),
    choice(FACADE_STYLES, look.style) |
      (choice(FACADE_MATERIALS, look.material) << 5) |
      ((look.storeys ?? 0) << 8) |
      (choice(FACADE_GROUNDS, look.ground ?? (shops.length ? 'shops' : undefined)) << 14) |
      (shops.length << 17),
    ...packSign(look.sign),
    color(look.base),
    color(look.glass),
    packFaces(look.faces),
  ]);
  shops.forEach((shop, i) =>
    row.set(
      [...packSign(shop.sign), color(shop.color), color(shop.ink), choice(SHOP_FRONTS, shop.front)],
      (3 + 2 * i) * 4,
    ),
  );
  return row;
}

const packs = new WeakMap<readonly FacadeLook[], readonly Int32Array[]>();
const NONE: readonly FacadeLook[] = [];
/** Those with a feature on the map, in the order of its index in the cells' record, which goes first. */
export function knownFacades(
  looks: readonly FacadeLook[],
  indexOf: (building: string) => number,
): { count: number; texels: Int32Array } {
  let packed = packs.get(looks);
  if (!packed) packs.set(looks, (packed = looks.map(packFacade)));
  const here: [index: number, row: Int32Array][] = [];
  looks.forEach(({ building }, i) => {
    const index = indexOf(building);
    if (index > 0) here.push([index, packed[i]!]);
  });
  here.sort(([a], [b]) => a - b);
  const texels = new Int32Array(here.length * STRIDE);
  here.forEach(([index, row], i) => {
    texels.set(row, i * STRIDE);
    texels[i * STRIDE] = index;
  });
  return { count: here.length, texels };
}

type Held = { texture: WebGLTexture; count: number; texels: Int32Array; of: object; past: boolean };
/** Goes with the programs, and so with the context. */
const held = new WeakMap<Programs, Held>();

const olds = new WeakMap<readonly FacadeLook[], FacadeLook[]>();
/**
 * The looks of a past year: only of what stood then as it does now, without today's shops. All others
 * are of today's houses, in whose places the map has older ones that nobody has described.
 */
export function pastFacades(looks: readonly FacadeLook[]): readonly FacadeLook[] {
  let old = olds.get(looks);
  if (!old)
    olds.set(looks, (old = looks.flatMap(({ shops: _, ...look }) => (look.old ? [look] : []))));
  return old;
}

/** What `knownGlsl` asks for. It is worked out once a view, and sent when other buildings have loaded. */
export function knownUniforms(gl: GL, programs: Programs, frame: DrawingFrame) {
  let own = held.get(programs);
  const past = !!frame.past;
  if (!own || own.of !== frame.layers || own.past !== past) {
    const looks = frame.facades ?? NONE;
    const { count, texels } = knownFacades(past ? pastFacades(looks) : looks, frame.indexOf ?? (() => 0)); // prettier-ignore
    if (own?.count === count && texels.every((of, i) => of === own!.texels[i])) {
      Object.assign(own, { of: frame.layers, past });
    } else {
      if (own) gl.deleteTexture(own.texture);
      const texture = createTexture(gl, gl.RGBA32I, gl.RGBA_INTEGER, KNOWN_TEXELS, Math.max(count, 1), count ? texels : new Int32Array(STRIDE), gl.INT); // prettier-ignore
      held.set(programs, (own = { texture, count, texels, of: frame.layers, past }));
    }
  }
  return { u_known: own.texture, u_knownMany: own.count };
}
