import { expect, it } from 'vitest';
import { SUB } from '../glyphs/select';
import { parasolsOn, pointedAgent } from './pointed';
import type { VisibleAgent } from './simulate';
import type { LifeSurfaceFrame } from './surface-visibility';

const [ann, ben] = ['person', 'dog'].map((kind) => ({ kind }) as unknown as VisibleAgent);
const [cols, rows] = [12, 8];
/** Cells of 4 by 6 px, with Ann in 5, 3 and Ben in 8, 3. */
const frame = (reach?: [number, number]) => {
  const owners = new Uint32Array(cols * rows);
  owners[3 * cols + 5] = 1;
  owners[3 * cols + 8] = 2;
  return {
    owners,
    agents: [ann, ben],
    targets: { cols, rows },
    dpr: 1,
    grid: { shiftX: 0, shiftY: 0, cellWidth: 4, cellHeight: 6 },
    reach,
  } as unknown as LifeSurfaceFrame;
};
const px = (col: number, row: number): [number, number] => [col * 4, row * 6];

it('finds who is in the pointed cell, and where in it', () => {
  const { agent, col, row, sx, sy } = pointedAgent(px(5.6, 3.1), frame([2, 2]));
  expect([agent, col, row]).toEqual([ann, 5, 3]);
  expect([sx, sy]).toEqual([Math.floor(0.6 * SUB.cols), Math.floor(0.1 * SUB.rows)]);
});

it('finds nobody who has made room for an event', () => {
  const conceals = (agent: VisibleAgent) => agent === ann;
  expect(pointedAgent(px(5.6, 3.1), { ...frame([2, 2]), conceals }).agent).toBeNull();
  expect(pointedAgent(px(8.5, 3.5), { ...frame([2, 2]), conceals }).agent).toBe(ben);
});

it('finds the nearest whose drawing reaches the pointer, and looks at the cell they are in', () => {
  expect(pointedAgent(px(6.5, 3.5), frame()).agent).toBeNull();
  const near = pointedAgent(px(6.5, 3.5), frame([2.5, 1.5]));
  // On the side of the cell that the pointer is on.
  expect(near).toEqual({
    agent: ann,
    col: 5,
    row: 3,
    sx: SUB.cols - 1,
    sy: Math.floor(SUB.rows / 2),
  });
  expect(pointedAgent(px(7.8, 3.5), frame([2.5, 1.5])).agent).toBe(ben);
  expect(pointedAgent(px(5.5, 6.5), frame([2.5, 1.5]))).toMatchObject({ agent: null, row: 6 });
  // Also at the edge of the grid.
  expect(pointedAgent(px(0.1, 0.1), frame([2.5, 1.5])).agent).toBeNull();
});

it('finds whose parasol the pointer is on, however far from their cells', () => {
  const shown = frame([1, 1]);
  const vendor = { kind: 'person', inspectionId: 7 } as unknown as VisibleAgent;
  const agents = [ann!, vendor];
  const on = (point: [number, number], over = {}) =>
    pointedAgent(point, { ...shown, agents, ...over });
  parasolsOn(shown.targets).set(7, { at: [8, 12], reach: [10, 7] });
  expect(on([8, 12])).toMatchObject({ agent: vendor, col: 8, row: 3 });
  expect(on([16, 12]).agent).toBe(vendor);
  // Of several cells of theirs it is the nearest: a tree may hide another.
  shown.owners[3 * cols + 2] = 2;
  expect(on([8, 12])).toMatchObject({ agent: vendor, col: 2, row: 3 });
  shown.owners[3 * cols + 2] = 0;
  // Beyond its rim, for a pointer that is on cells alone, and once its vendor is gone.
  expect(on([16, 17]).agent).toBeNull();
  expect(on([8, 12], { reach: undefined }).agent).toBeNull();
  expect(on([8, 12], { agents: [ann!, ben!] }).agent).toBeNull();
  // Whoever is right there comes first.
  expect(on(px(5.5, 3.1)).agent).toBe(ann);
});

it('finds nobody behind a building that leans over them, but whoever flies over it', () => {
  // Seen from the pointer's own character on: the left half of the screen is a roof.
  const roof =
    (to: number) =>
    ([x]: readonly [number, number]) =>
      x < to * 4;
  const shown = frame([2.5, 1.5]);
  const on = (at: [number, number], to: number, over = {}) =>
    pointedAgent(px(...at), { ...shown, hidden: roof(to), ...over }).agent;
  expect(on([5.6, 3.1], 5)).toBe(ann);
  expect(on([5.6, 3.1], 7)).toBeNull();
  // From beside the roof, whoever is in the open.
  expect(on([6.5, 3.5], 5)).toBe(ann);
  expect(on([6.5, 3.5], 6)).toBe(ben);
  const bird = { kind: 'bird' } as unknown as VisibleAgent;
  expect(on([5.6, 3.1], 7, { agents: [bird, ben] })).toBe(bird);
  for (const down of [{ fowl: {} }, { kite: { pull: 0, held: true } }])
    expect(on([5.6, 3.1], 7, { agents: [{ ...bird, ...down }, ben] })).toBeNull();
});
