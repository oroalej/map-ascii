import { randomBytes } from 'node:crypto';
import { deflateRawSync, constants, gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { gunzip } from './inflate';

const words = Array.from({ length: 4000 }, (_, i) => `mango ${(i * 7919) % 613} ñ 🥭`).join(' ');

it.each([
  ['nothing', Buffer.alloc(0)],
  ['a byte', Buffer.from('a')],
  ['words', Buffer.from(words)],
  ['the same over and over', Buffer.alloc(200_000, 'ab')],
  ['noise, which is kept as it is', randomBytes(150_000)],
  ['every byte', Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * i) & 255))],
])('unpacks %s', (_, plain) => {
  for (const options of [
    { level: 9 },
    { level: 1 },
    { level: 0 },
    { strategy: constants.Z_FIXED },
    { strategy: constants.Z_HUFFMAN_ONLY },
  ])
    expect(Buffer.from(gunzip(gzipSync(plain, options))).equals(plain)).toBe(true);
});

it('refuses what is damaged, cut short or no gzip', () => {
  const packed = gzipSync(words);
  expect(() => gunzip(packed.subarray(0, 500))).toThrow();
  expect(() => gunzip(deflateRawSync(words))).toThrow('not gzip');
  const broken = Uint8Array.from(packed);
  broken[10] = 0xff;
  expect(() => gunzip(broken)).toThrow();
});
