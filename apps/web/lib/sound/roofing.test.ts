import { expect, it } from 'vitest';
import { carryOf } from './carry';
import { filter } from './dsp';
import { SHOT_GAIN } from './mix';
import { SOUND_RATE, synthesize } from './synth';
import { takesOf } from './takes';
import { answer, byItself } from './taps';

const heard = (did: 'flaps' | 'tears' | 'lands' | 'weighs', past = false) =>
  answer({ kind: 'roofing', did, lng: 0, lat: 0 }, {}, { past });
const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
const takes = (name: 'sheetRattle' | 'sheetClang') =>
  Array.from({ length: takesOf(name) }, (_, take) => synthesize(name, take));

it('rattles while a sheet of the roof is loose, and clangs as it comes down, from where that is', () => {
  const [flap, tear, clang] = [heard('flaps')[0]!, heard('tears')[0]!, heard('lands')[0]!];
  expect([flap.name, tear.name, clang.name]).toEqual(['sheetRattle', 'sheetRattle', 'sheetClang']);
  expect(flap.gain).toBeLessThan(tear.gain ?? 1);
  expect(heard('lands', true)).toEqual([]);
  expect(byItself({ kind: 'roofing', did: 'lands', lng: 0, lat: 0 })).toBe('sheetClang');
});

it('puts stones on the tarp with a dull knock each, softer than the sheet that came down', () => {
  const [stone] = heard('weighs');
  expect(stone).toMatchObject({ name: 'thump' });
  expect(stone!.gain).toBeLessThan(0.6);
  expect(byItself({ kind: 'roofing', did: 'weighs', lng: 0, lat: 0 })).toBe('thump');
  expect(carryOf('thump')).toBeLessThan(carryOf('sheetClang'));
});

it('is muffled and far, without a hiss, and over soon', () => {
  for (const name of ['sheetRattle', 'sheetClang'] as const)
    for (const x of takes(name)) {
      const high = filter(filter(x.slice(), 'high', 2500, 0.7, false), 'high', 2500, 0.7, false);
      expect((rms(high) / rms(x)) ** 2, name).toBeLessThan(0.005);
      const tenth = SOUND_RATE / 10;
      const loud = Array.from({ length: Math.floor(x.length / tenth) }, (_, i) =>
        rms(x.slice(i * tenth, (i + 1) * tenth)),
      );
      expect(Math.max(...loud.slice(0, 3)), name).toBe(Math.max(...loud));
      expect(loud.at(-1), name).toBeLessThan(0.06 * Math.max(...loud));
    }
  const level = (name: 'sheetRattle' | 'sheetClang') =>
    Math.max(...takes(name).map(rms)) * SHOT_GAIN[name];
  expect(level('sheetClang')).toBeGreaterThan(level('sheetRattle'));
});
