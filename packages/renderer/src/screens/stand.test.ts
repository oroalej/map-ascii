import { expect, it } from 'vitest';
import type { LitScreen } from '../life/streaks';
import { tileAround, UPRIGHT_STRIDE } from '../drawings/upright';
import { KINDS, NOTHING, Upright } from '../shaders/drawings/upright';
import { screenList, standScreen, together } from './stand';

const RED = [1, 0, 0] as const;
const BLUE = [0, 0, 1] as const;
const columns = [RED, RED, RED, RED, BLUE, BLUE, BLUE, BLUE];
const screen: LitScreen = { at: [123.19, 13.62], way: [0, 1], width: 8, tall: 6, high: 12, foot: 7, columns }; // prettier-ignore

it('has as many columns as there is room for', () => {
  expect(together(columns, 8, 0.5)).toHaveLength(8);
  expect(together(columns, 8, 1)).toEqual([0xff0000, 0xff0000, 0x0000ff, 0x0000ff]);
  expect(together(columns, 8, 9)).toHaveLength(1);
  expect(together(undefined, 8, 1)).toEqual([undefined, undefined, undefined, undefined]);
});

function stands(over: Partial<LitScreen> = {}) {
  const list = screenList();
  list.begin(tileAround({ lng: 123.19, lat: 13.62 }));
  standScreen(list, { ...screen, ...over }, 1);
  const records = [];
  for (let at = 0; at < list.length; at += UPRIGHT_STRIDE)
    records.push([...list.list.subarray(at, at + UPRIGHT_STRIDE)]);
  const sheets = records.filter((one) => one[9]! % KINDS === Upright.sheet);
  const [back, ...front] = sheets;
  return { posts: records.filter((one) => one[9]! % KINDS === Upright.line), back, front, list };
}

it('stands on its foot with its picture before its steel, from left to right', () => {
  const { posts, back, front } = stands();
  expect(posts.map((one) => [one[2], one[5]])).toEqual([[7, 2], [7, 2]]); // prettier-ignore
  // It shines south, so its left is in the west, and its columns go east; its back the other way.
  expect(front.map((one) => one[12])).toEqual([0xff0000, 0xff0000, 0x0000ff, 0x0000ff]);
  const wests = front.map((one) => one[0]!);
  expect([...wests].sort((a, b) => a - b)).toEqual(wests);
  expect(front.every((one) => one[3]! > 0 && one[2] === 9 && one[8] === 6)).toBe(true);
  expect(back![3]).toBeLessThan(0);
  // Each is seen from its own side alone.
  for (const one of [back!, ...front]) expect(one[10]! >> 8).toBe(NOTHING);
});

it('is dark steel while it is off', () => {
  const { front, list } = stands({ columns: undefined });
  expect(front.map((one) => list.pictures.names[one[10]! & 255])).toEqual(Array(4).fill('off'));
  expect(front.every((one) => one[11] === 0)).toBe(true);
});
