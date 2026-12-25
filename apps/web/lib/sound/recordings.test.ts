// @vitest-environment node
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';
import { RECORDING_NAMES, recordingsOf } from './recordings';
import { LOOP_NAMES, RECORDED_LOOPS, RECORDED_SHOTS, SHOT_NAMES } from './synth';
import { STEADY } from './player';
import { GRUMBLERS, KEPT, PARTS, SUNG } from './takes';

const DIR = fileURLToPath(new URL('../../public/sounds/', import.meta.url));
type Credit = { sounds: string[]; by: string; title: string; url: string; license: string };
const credits = JSON.parse(readFileSync(`${DIR}credits.json`, 'utf8')) as Credit[];
const files = readdirSync(DIR).filter((file) => file.endsWith('.mp3'));
const listed = RECORDING_NAMES.flatMap((name) =>
  recordingsOf(name)!.map(([hash, lap], take) => ({ name, hash, lap, id: `${name}-${take + 1}` })),
);

it('has a file for every recording it lists, unchanged, and no file that isn’t listed', () => {
  expect(files.sort()).toEqual(listed.map(({ id }) => `${id}.mp3`).sort());
  for (const { id, hash } of listed) {
    const file = readFileSync(`${DIR}${id}.mp3`);
    expect(createHash('sha256').update(file).digest('hex').slice(0, 8), id).toBe(hash);
  }
});

it('knows the lap of every loop, and only of loops', () => {
  const loops: ReadonlySet<string> = new Set([...LOOP_NAMES, ...RECORDED_LOOPS]);
  const shots: ReadonlySet<string> = new Set([...SHOT_NAMES, ...RECORDED_SHOTS]);
  for (const { name, lap, id } of listed) {
    expect(loops.has(name) || shots.has(name), id).toBe(true);
    if (loops.has(name)) expect(lap, id).toBeGreaterThan(1);
    else expect(lap, id).toBeUndefined();
  }
});

it('has recordings of what is never made', () => {
  for (const name of [...RECORDED_LOOPS, ...RECORDED_SHOTS])
    expect(recordingsOf(name)?.length, name).toBeGreaterThan(1);
});

it('changes no tune in the middle of a bar', () => {
  // A television may: that is another channel.
  for (const name of STEADY)
    if (name !== 'television' && (recordingsOf(name)?.length ?? 0) > 1)
      expect(PARTS.has(name) || KEPT.has(name) || SUNG.has(name), name).toBe(true);
});

it('has a grumble for every one who greets', () => {
  expect(GRUMBLERS).toHaveLength(recordingsOf('greeting')!.length);
  expect(Math.max(...GRUMBLERS)).toBeLessThan(recordingsOf('grumble')!.length);
});

it('credits every recording, each under a license that allows it', () => {
  const credited = new Set(credits.flatMap(({ sounds }) => sounds));
  expect(credited).toEqual(new Set(listed.map(({ id }) => id)));
  for (const { by, title, url, license } of credits) {
    expect(by && title, url).toBeTruthy();
    // No letters left spelled out as codes.
    expect(title).not.toContain('\\');
    expect(url).toMatch(/^https:\/\//);
    expect(license).toMatch(/^(CC0|CC BY( [34]\.0)?|Public domain|MIT)$/);
  }
});

it('stays small: only what is heard is loaded, and each file at once', () => {
  const sizes = listed.map(({ id }) => readFileSync(`${DIR}${id}.mp3`).length / 1024);
  expect(Math.max(...sizes)).toBeLessThan(200);
  expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThan(24 * 1024);
  expect(existsSync(`${DIR}credits.json`)).toBe(true);
});
