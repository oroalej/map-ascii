import { expect, it } from 'vitest';
import { Role, type Stamp } from '../stamps';
import { sheetStamp } from './covers';

const text = ({ cols, rows, cells }: Stamp) =>
  Array.from({ length: rows }, (_, row) =>
    Array.from({ length: cols }, (_, col) => {
      const at = (row * cols + col) * 2;
      return cells[at + 1]! > Role.clear ? String.fromCharCode(cells[at]!) : ' ';
    }).join(''),
  ).filter((line) => line.trim());

it('lays a sheet along its street, with a hem once there is room for one', () => {
  const along = text(sheetStamp(0, 9, 8, 2, 0)),
    up = text(sheetStamp(8, 9, 8, 2, 0));
  expect(along[0]).toMatch(/^\s*[-]+\s*$/);
  expect(along.length).toBeLessThanOrEqual(5);
  expect(up[0]!.trim().length).toBeLessThanOrEqual(along[0]!.trim().length + 1);
  expect(along.slice(1, -1).every((line) => /^\s*\|.*\|\s*$/.test(line))).toBe(true);
  // Small, it is only cloth.
  expect(text(sheetStamp(0, 5, 3, 2, 0)).join('')).toMatch(/^[#\s]+$/);
});

it('has plain, striped and patched ones, at every angle', () => {
  for (let way = 0; way < 16; way++) {
    const [plain, stripes, patches] = [0, 1, 2].map((weave) => text(sheetStamp(way, 7, 6, 1.8, weave)).join('')); // prettier-ignore
    expect(plain, `${way}`).toContain('#');
    expect(stripes).toContain('=');
    expect(patches).toContain('%');
  }
});
