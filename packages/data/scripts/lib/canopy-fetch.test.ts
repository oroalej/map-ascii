import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync, gzipSync } from 'node:zlib';
import type { BBox } from '@atlas/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cellMeters, cellsOver, fetchCanopy, fromCells, quadkey, toCells } from './canopy-fetch';

const FILE = 32_768;
const BLOCK = 512;
/** What the test files hold in a cell: it repeats from block to block. */
const heightAt = (x: number, y: number) => ((x % BLOCK) * 3 + (y % BLOCK) * 7) % 250;

/** A height map file of full size in a few kilobytes: all its blocks are the same one. */
function heightFile(side = FILE): Uint8Array {
  const block = deflateSync(
    Uint8Array.from({ length: BLOCK ** 2 }, (_, i) => heightAt(i % BLOCK, Math.floor(i / BLOCK))),
  );
  const count = (side / BLOCK) ** 2;
  const [short, long] = [3, 4];
  const lists = 8 + 2 + 11 * 12 + 4;
  const entries = [
    [256, long, 1, side],
    [257, long, 1, side],
    [258, short, 1, 8],
    [259, short, 1, 8],
    [262, short, 1, 1],
    [277, short, 1, 1],
    [322, long, 1, BLOCK],
    [323, long, 1, BLOCK],
    [324, long, count, lists],
    [325, long, count, lists + 4 * count],
    [339, short, 1, 1],
  ];
  const start = lists + 8 * count;
  const view = new DataView(new ArrayBuffer(start + block.length));
  view.setUint32(0, 0x002a4949, true);
  view.setUint32(4, 8, true);
  view.setUint16(8, entries.length, true);
  for (const [i, [tag, type, length, value]] of entries.entries()) {
    const at = 10 + 12 * i;
    view.setUint16(at, tag!, true);
    view.setUint16(at + 2, type!, true);
    view.setUint32(at + 4, length!, true);
    view.setUint32(at + 8, value!, true);
  }
  for (let i = 0; i < count; i++) {
    view.setUint32(lists + 4 * i, start, true);
    view.setUint32(lists + 4 * (count + i), block.length, true);
  }
  const file = new Uint8Array(view.buffer);
  file.set(block, start);
  return file;
}

/** Answers range requests for the files whose names it has. */
const serve = (files: Record<string, Uint8Array>) =>
  vi.fn((url: string, { headers }: RequestInit) => {
    const file = files[/([0-3]+)\.tif$/.exec(url)![1]!];
    if (!file) return Promise.resolve(new Response(null, { status: 404 }));
    const [, from, to] = /bytes=(\d+)-(\d+)/.exec(new Headers(headers).get('range')!)!;
    const end = Math.min(file.length, Number(to) + 1);
    return Promise.resolve(
      new Response(file.slice(Number(from), end), {
        status: 206,
        headers: { 'content-range': `bytes ${from}-${end - 1}/${file.length}` },
      }),
    );
  });

describe('the cells of the height map', () => {
  it('finds the file, the cell and the place again', () => {
    const [x, y] = toCells([123.1949, 13.6218]);
    expect(quadkey(Math.floor(x / FILE), Math.floor(y / FILE))).toBe('1323033110');
    const [lng, lat] = fromCells([x, y]);
    expect(lng).toBeCloseTo(123.1949, 9);
    expect(lat).toBeCloseTo(13.6218, 9);
    expect(cellMeters(0)).toBeCloseTo(1.194, 3);
    expect(cellMeters(60)).toBeCloseTo(1.194 / 2, 3);
  });

  it('covers a box whole', () => {
    const [west, north] = fromCells([1000.4, 2000.6]);
    const [east, south] = fromCells([1009.5, 2004.2]);
    expect(cellsOver([west, south, east, north])).toEqual({
      left: 1000,
      top: 2000,
      width: 10,
      height: 5,
    });
  });
});

describe('fetchCanopy', () => {
  afterEach(() => vi.unstubAllGlobals());

  // The corner where four files meet, one of which doesn't exist.
  const [column, row] = [862, 473];
  const box = (left: number, top: number, right: number, bottom: number): BBox => {
    const [west, north] = fromCells([column * FILE + left + 0.5, row * FILE + top + 0.5]);
    const [east, south] = fromCells([column * FILE + right - 0.5, row * FILE + bottom - 0.5]);
    return [west, south, east, north];
  };
  const inDir = async (check: (dir: string) => Promise<void>) => {
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const dir = await mkdtemp(join(tmpdir(), 'canopy-'));
    try {
      await check(dir);
    } finally {
      await rm(dir, { recursive: true });
    }
  };

  it('reads the blocks of every file over the city once, then a saved copy', async () => {
    const file = heightFile();
    const request = serve({
      [quadkey(column - 1, row - 1)]: file,
      [quadkey(column, row - 1)]: file,
      [quadkey(column, row)]: file,
    });
    vi.stubGlobal('fetch', request);
    await inDir(async (dir) => {
      const grid = await fetchCanopy(box(-20, -10, 600, 30), dir, { offline: false });
      expect(grid).toMatchObject({ width: 620, height: 40, left: column * FILE - 20 });
      const wrong = [...grid.values].filter((v, i) => {
        const [x, y] = [(i % 620) - 20, Math.floor(i / 620) - 10];
        return v !== (x < 0 && y >= 0 ? 0 : heightAt(x + BLOCK, y + BLOCK));
      });
      expect(wrong).toHaveLength(0);
      expect((await readdir(dir)).sort()).toEqual(['canopy.bin.gz', 'canopy.json']);

      const requests = request.mock.calls.length;
      const smaller = await fetchCanopy(box(4, 2, 9, 4), dir, { offline: true });
      expect(smaller).toMatchObject({ width: 5, height: 2, top: row * FILE + 2 });
      expect([...smaller.values]).toEqual(
        [2, 3].flatMap((y) => [4, 5, 6, 7, 8].map((x) => heightAt(x, y))),
      );
      await fetchCanopy(box(4, 2, 9, 4), dir, { offline: false });
      expect(request).toHaveBeenCalledTimes(requests);

      const missing = 'rerun from step 01';
      await expect(fetchCanopy(box(4, 2, 9, 99), dir, { offline: true })).rejects.toThrow(missing);
      await fetchCanopy(box(4, 2, 9, 4), dir, { offline: false, refresh: true });
      expect(request.mock.calls.length).toBeGreaterThan(requests);

      // The values of one download under the header of another.
      await writeFile(join(dir, 'canopy.bin.gz'), gzipSync(new Uint8Array(12)));
      await expect(fetchCanopy(box(4, 2, 9, 4), dir, { offline: true })).rejects.toThrow(missing);
    });
  });

  it('saves nothing when the map has nothing there, is on another grid, or is too wide', async () => {
    await inDir(async (dir) => {
      const wide = fetchCanopy(box(0, 0, 70_000, 1), dir, { offline: false });
      await expect(wide).rejects.toThrow('too wide');
      vi.stubGlobal('fetch', serve({}));
      const read = () => fetchCanopy(box(4, 2, 9, 4), dir, { offline: false });
      await expect(read()).rejects.toThrow('nothing over the city');
      vi.stubGlobal('fetch', serve({ [quadkey(column, row)]: heightFile(BLOCK * 2) }));
      await expect(read()).rejects.toThrow('32768 cells a side');
      expect(await readdir(dir)).toEqual([]);
    });
  });
});
