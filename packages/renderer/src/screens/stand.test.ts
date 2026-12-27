import { expect, it } from 'vitest';
import type { LitScreen } from '../life/streaks';
import { tileAround, UPRIGHT_STRIDE } from '../drawings/upright';
import { KINDS, NOTHING, Upright } from '../shaders/drawings/upright';
import { acrossOf, screenList, showPictures, standSteel, together } from './stand';

const RED = [1, 0, 0] as const;
const BLUE = [0, 0, 1] as const;
const columns = [RED, RED, RED, RED, BLUE, BLUE, BLUE, BLUE];
const screen: LitScreen = { at: [123.19, 13.62], way: [0, 1], width: 8, tall: 6, high: 12, foot: 7, columns }; // prettier-ignore

it('has as many columns as are seen', () => {
  expect(together(columns, 8, 2)).toHaveLength(8);
  expect(together(columns, 8, 0.5)).toEqual([0xff0000, 0xff0000, 0x0000ff, 0x0000ff]);
  expect(together(columns, 8, 0.1)).toHaveLength(1);
});

it('is as wide as it is seen from where it stands, with characters twice as tall as wide', () => {
  // One that shines south, north of the middle, and one that shines east, west of it.
  expect(acrossOf([0, 1], [0, -300], [0.5, 1])).toBeCloseTo(2);
  expect(acrossOf([1, 0], [-300, 0], [0.5, 1])).toBeCloseTo(1);
  // Edge-on there is nothing of it, and right in the middle nothing leans.
  expect(acrossOf([0, 1], [300, 0], [0.5, 1])).toBeCloseTo(0);
  expect(acrossOf([0, 1], [0, 0], [0.5, 1])).toBe(0);
});

const recordsOf = (list: ReturnType<typeof screenList>) =>
  Array.from({ length: list.length / UPRIGHT_STRIDE }, (_, i) => [
    ...list.list.subarray(i * UPRIGHT_STRIDE, (i + 1) * UPRIGHT_STRIDE),
  ]);

it('stands on its foot, dark before and with its frame behind, each seen from its own side alone', () => {
  const list = screenList();
  list.begin(tileAround({ lng: 123.19, lat: 13.62 }));
  standSteel(list, screen, [0.5, 1]);
  const records = recordsOf(list);
  // Its top comes after them (drawings/board-top.test.ts).
  const posts = records.filter((one) => one[9]! % KINDS === Upright.line && one[2] === 7);
  expect(posts.map((one) => [one[2], one[5]])).toEqual([[7, 2], [7, 2]]); // prettier-ignore
  const sheets = records.filter((one) => one[9]! % KINDS === Upright.sheet).slice(0, 2);
  expect(sheets.map((one) => list.pictures.names[one[10]! & 255])).toEqual(['off', 'back']);
  // It shines south, so its left is in the west; its back goes the other way.
  expect(sheets.map((one) => Math.sign(one[3]!))).toEqual([1, -1]);
  for (const one of sheets) expect(one[10]! >> 8).toBe(NOTHING);
  // Nothing of it is lit in front, and from behind its steel is seen by night too.
  expect(sheets.map((one) => one[11]! > 0)).toEqual([false, true]);
});

it('has its picture before its steel, from left to right, and none while it is off', () => {
  const list = screenList(true);
  const show = (over: Partial<LitScreen> = {}) => {
    showPictures(list, [{ ...screen, ...over, x: 500, y: 100 }], { middle: [500, 400] }, [1, 2]);
    return recordsOf(list);
  };
  const all = show();
  const [front, edge] = [Upright.sheet, Upright.line].map((kind) => all.filter((one) => one[9]! % KINDS === kind)) as [number[][], number[][]]; // prettier-ignore
  expect(front).toHaveLength(8);
  // Its upper edge, which is what is seen of it in the middle of the view, has the same colors.
  expect(edge.map((one) => one[12])).toEqual(front.map((one) => one[12]));
  expect(front.map((one) => one[12])).toEqual(columns.map((color) => (color === RED ? 0xff0000 : 0x0000ff))); // prettier-ignore
  const wests = front.map((one) => one[0]!);
  expect([...wests].sort((a, b) => a - b)).toEqual(wests);
  expect(front.every((one) => one[2] === 9 && one[8] === 6 && one[11] === 1)).toBe(true); // prettier-ignore
  // The same picture is not sent again.
  const { version } = list;
  show();
  expect(list.version).toBe(version);
  expect(show({ columns: undefined })).toHaveLength(0);
  expect(list.version).toBe(version + 1);
});
