import {
  FACADE_GROUNDS,
  FACADE_MATERIALS,
  FACADE_SHOPS,
  FACADE_SIGN,
  FACADE_STYLES,
  type FacadeLook,
  SHOP_FRONTS,
  SIGN_LETTERS,
} from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import type { GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { KNOWN_TEXELS, knownFacades, knownUniforms, packFacade, pastFacades } from './facades';
import type { DrawingFrame } from './frame';

const indexOf = (building: string) => Number(building.split('/')[1]);
const texel = (look: Omit<FacadeLook, 'building'>, i: number) => [
  ...packFacade({ building: 'osm:way/9', ...look }).slice(i * 4, i * 4 + 4),
];
/** What the shader reads of a sign (`writtenAt`). */
const written = ([a, b, c, length]: number[]) =>
  Array.from({ length: length! }, (_, k) => {
    const code = ([a, b, c][Math.floor(k / 5)]! >> (6 * (k % 5))) & 63;
    return SIGN_LETTERS[code - 1];
  }).join('');

it('packs what somebody said of a building, and zeros for what goes by its class', () => {
  expect(packFacade({ building: 'osm:way/9' }).every((of) => of === 0)).toBe(true);
  // From 1, so that black isn't none.
  expect(texel({ color: '#000000', trim: '#0000ff' }, 0).slice(1, 3)).toEqual([1, 256]);
  expect(texel({ base: '#000001', glass: '#0000ff' }, 2).slice(0, 2)).toEqual([2, 256]);
  const built = texel({ style: 'arcade', material: 'brick', storeys: 60, ground: 'gates' }, 0)[3]!;
  expect(FACADE_STYLES[(built & 31) - 1]).toBe('arcade');
  expect(FACADE_MATERIALS[((built >> 5) & 7) - 1]).toBe('brick');
  expect((built >> 8) & 63).toBe(60);
  expect(FACADE_GROUNDS[((built >> 14) & 7) - 1]).toBe('gates');
  expect((built >> 17) & 15).toBe(0);
});

it('packs a sign, five letters to a word, as the shader reads it', () => {
  for (const sign of ['AVENUE PLAZA', 'MANG INASAL 7-1', 'A'.repeat(FACADE_SIGN)])
    expect(written(texel({ sign }, 1))).toBe(sign);
});

it('packs the shops along a front, each with its board and its colors', () => {
  const shops = [
    { sign: 'BDO', color: '#0000ff', ink: '#ffcc00', front: 'glass' },
    { color: '#ff0000' },
  ] as const;
  const built = texel({ shops }, 0)[3]!;
  expect((built >> 17) & 15).toBe(2);
  expect(FACADE_GROUNDS[((built >> 14) & 7) - 1]).toBe('shops');
  expect(written(texel({ shops }, 3))).toBe('BDO');
  expect(texel({ shops }, 4)).toEqual([0x0000ff + 1, 0xffcc00 + 1, SHOP_FRONTS.indexOf('glass') + 1, 0]); // prettier-ignore
  expect(texel({ shops }, 5)).toEqual([0, 0, 0, 0]);
  expect(texel({ shops }, 6)).toEqual([0xff0000 + 1, 0, 0, 0]);
  const full = packFacade({ building: 'osm:way/9', shops: Array(FACADE_SHOPS).fill(shops[0]) });
  expect(full).toHaveLength(KNOWN_TEXELS * 4);
  expect(full.at(-4)).toBe(0x0000ff + 1);
});

it('packs which ways a building faces, none of them as nothing', () => {
  const [, , faces] = texel({ faces: [0, 90, 357] }, 2) as [number, number, number];
  expect([0, 1, 2, 3].map((k) => (faces >> (6 * k)) & 63)).toEqual([1, 16, 1, 0]);
});

it('leaves out buildings of tiles that have not loaded, and sorts the others for the search', () => {
  const looks = [9, 3, 0, 7].map((i) => ({ building: `osm:way/${i}`, storeys: i || 1 }));
  const { count, texels } = knownFacades(looks, indexOf);
  expect(count).toBe(3);
  const rows = [0, 1, 2].map((row) => texels.slice(row * KNOWN_TEXELS * 4));
  expect(rows.map(([index]) => index)).toEqual([3, 7, 9]);
  expect(rows.map((row) => row[3]! >> 8)).toEqual([3, 7, 9]);
});

it('sends them again only once other buildings have loaded', () => {
  const texImage2D = vi.fn();
  const gl = new Proxy({} as GL, {
    get: (_, name) => (name === 'texImage2D' ? texImage2D : name === 'createTexture' ? () => ({}) : typeof name === 'string' && /^[a-z]/.test(name) ? () => undefined : name), // prettier-ignore
  });
  const programs = {} as Programs;
  const facades = [{ building: 'osm:way/7' }, { building: 'osm:way/8' }];
  const at = (loaded: number) =>
    knownUniforms(gl, programs, { layers: {}, facades, indexOf: (of: string) => (indexOf(of) <= loaded ? indexOf(of) : 0) } as unknown as DrawingFrame); // prettier-ignore
  expect([at(0), at(7), at(7), at(8)].map(({ u_knownMany }) => u_knownMany)).toEqual([0, 1, 1, 2]);
  expect(texImage2D).toHaveBeenCalledTimes(3);
});

it('has only the walls in a past year that stood then, without the shops of today', () => {
  const look = { building: 'osm:way/9', color: '#aabbcc', shops: [{ sign: 'PNB' }] };
  const looks = [look, { ...look, building: 'osm:way/8', old: true }];
  expect(pastFacades(looks)).toEqual([{ building: 'osm:way/8', color: '#aabbcc', old: true }]);
  expect(pastFacades(looks)).toBe(pastFacades(looks));
});
