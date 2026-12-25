import { describe, expect, it } from 'vitest';
import { isRelief, reliefAt, type Relief } from './relief';

/** Three by two cells of one degree, their middles at lng 10.5, 11.5, 12.5 and lat 5.5, 4.5. */
const relief: Relief = {
  bounds: [10, 4, 13, 6],
  cols: 3,
  rows: 2,
  unit: 10,
  heights: [0, 10, 20, 40, 50, 100],
};

describe('reliefAt', () => {
  it('gives the height of a cell in its middle, the first row in the north', () => {
    expect(reliefAt(relief, 10.5, 5.5)).toBe(0);
    expect(reliefAt(relief, 12.5, 5.5)).toBe(200);
    expect(reliefAt(relief, 10.5, 4.5)).toBe(400);
    expect(reliefAt(relief, 12.5, 4.5)).toBe(1000);
  });
  it('reads straight between the middles', () => {
    expect(reliefAt(relief, 11, 5.5)).toBeCloseTo(50);
    expect(reliefAt(relief, 10.5, 5)).toBeCloseTo(200);
    expect(reliefAt(relief, 12, 5)).toBeCloseTo((100 + 200 + 500 + 1000) / 4);
  });
  it('stays as at the edge beyond it', () => {
    expect(reliefAt(relief, 10, 6)).toBe(0);
    expect(reliefAt(relief, 170, 5.5)).toBe(200);
    expect(reliefAt(relief, 170, -80)).toBe(1000);
  });
});

describe('isRelief', () => {
  it('accepts a grid with a height for each cell', () => {
    expect(isRelief(relief)).toBe(true);
    expect(isRelief(JSON.parse(JSON.stringify(relief)))).toBe(true);
  });
  it.each([
    { bounds: [10, 4, 13] },
    { bounds: [13, 4, 10, 6] },
    { bounds: [10, 6, 13, 4] },
    { bounds: [10, 4, null, 6] },
    { cols: 1, heights: [0, 0] },
    { cols: 2.5 },
    { rows: 3 },
    { cols: 1000, rows: 1000 },
    { unit: 0 },
    { unit: 101 },
    { heights: undefined },
    { heights: [0, 10, 20, 40, 50] },
    { heights: [0, 10, 20, 40, 50, 256] },
    { heights: [0, 10, 20, 40, 50, -1] },
    { heights: [0, 10, 20, 40, 50, null] },
  ])('rejects %j', (change) => {
    expect(isRelief({ ...relief, ...change })).toBe(false);
  });
  it('takes the land around it and the valleys in it, whole ones only', () => {
    const valley = { line: [1230000, 136500, -3, 4], half: [4, 12], from: 800 };
    expect(isRelief({ ...relief, around: { ...relief }, valleys: [valley] })).toBe(true);
    expect(isRelief({ ...relief, valleys: [] })).toBe(true);
    expect(isRelief({ ...relief, around: { ...relief, rows: 3 } })).toBe(false);
    expect(isRelief({ ...relief, around: null })).toBe(false);
    for (const wrong of [
      { line: [1, 2, 3] },
      { line: [1, 2, 3.5, 4] },
      { half: [4] },
      { half: [0, 4] },
      { from: -1 },
      { from: undefined },
    ])
      expect(isRelief({ ...relief, valleys: [valley, { ...valley, ...wrong }] })).toBe(false);
    expect(isRelief({ ...relief, valleys: [null] })).toBe(false);
  });
  it('rejects what is no object', () => {
    for (const value of [undefined, null, 'relief', 4]) expect(isRelief(value)).toBe(false);
  });
});
