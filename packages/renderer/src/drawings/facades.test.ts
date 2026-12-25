import { FACADE_MATERIALS, FACADE_STYLES, type FacadeLook, MOST_FACADES } from '@atlas/shared';
import { expect, it } from 'vitest';
import { KNOWN_STRIDE, knownFacades } from './facades';

const indexOf = (building: string) => Number(building.split('/')[1]);
const read = (look: Omit<FacadeLook, 'building'>) => [
  ...knownFacades([{ building: 'osm:way/9', ...look }], indexOf).slice(0, KNOWN_STRIDE),
];

it('packs what somebody said of a building, and zeros for what goes by its class', () => {
  expect(read({})).toEqual([9, 0, 0, 0, 0, 0, 0, 0]);
  // From 1, so that black isn't none.
  expect(read({ color: '#000000', trim: '#0000ff' }).slice(1, 3)).toEqual([1, 256]);
  const [, , , built] = read({ style: 'arcade', material: 'brick', storeys: 12 });
  expect(FACADE_STYLES[(built! & 31) - 1]).toBe('arcade');
  expect(FACADE_MATERIALS[((built! >> 5) & 7) - 1]).toBe('brick');
  expect(built! >> 8).toBe(12);
});

it('packs a sign, six letters to a word, as the shader reads it', () => {
  const [, , , , first, second, length] = read({ sign: 'AVENUE PLAZA' });
  const letters = Array.from({ length: length! }, (_, k) => {
    const code = ((k < 6 ? first! : second!) >> (5 * (k % 6))) & 31;
    return code === 27 ? ' ' : String.fromCharCode(64 + code);
  });
  expect(letters.join('')).toBe('AVENUE PLAZA');
});

it('leaves out buildings of tiles that have not loaded, and ends with zeros', () => {
  const looks = Array.from({ length: MOST_FACADES }, (_, i) => ({ building: `osm:way/${i}` }));
  const known = knownFacades(looks, (building) => indexOf(building) % 3);
  const ids = Array.from(looks, (_, i) => known[i * KNOWN_STRIDE]!);
  const loaded = ids.indexOf(0);
  expect(loaded).toBe(looks.filter((_, i) => i % 3).length);
  expect(ids.slice(loaded).every((id) => id === 0)).toBe(true);
  expect(known).toHaveLength(MOST_FACADES * KNOWN_STRIDE);
});
