import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { cityOverlays } from './overlays';

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'overlays-'));
});
afterAll(() => rm(folder, { recursive: true }));

it('finds what a city has past its line, and nothing for a city without', async () => {
  const cover = { z: 15, x: 27595, y: 15139, rows: ['#'], from: 15 };
  await writeFile(join(folder, 'made-up.beyond.json'), JSON.stringify(cover));
  expect(await cityOverlays('made-up', folder)).toEqual([{ name: 'beyond', cover }]);
  expect(await cityOverlays('elsewhere', folder)).toBeUndefined();
});

it('refuses a file that is no cover', async () => {
  await writeFile(join(folder, 'broken.beyond.json'), '{"z":15}');
  await expect(cityOverlays('broken', folder)).rejects.toThrow();
});
