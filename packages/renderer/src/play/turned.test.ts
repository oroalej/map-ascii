import { afterEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type GL } from '../gpu';
import type { Programs, ThemeResources } from '../gpu-context';
import type { Stamp } from '../drawings/stamps';
import { lay, TurnedView, type TurnedFrame, type TurnedLinks } from './turned';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => ({})),
}));
vi.mock('../ascii', () => ({
  drawLetters: ([w, h]: number[]) => ({ width: w, height: h, ink: new Uint8Array(1) }),
}));
afterEach(() => vi.clearAllMocks());

const calls: string[] = [];
const gl = new Proxy(
  {},
  {
    get: (_, name) =>
      /^[A-Z]/.test(String(name))
        ? String(name)
        : (...args: unknown[]) => {
            calls.push(`${String(name)} ${args.map(String).join()}`);
            return {};
          },
  },
) as unknown as GL;
const DEGREE = Math.PI / 180;
const settled = (view: TurnedView, heading: number | undefined) => {
  for (let i = 0; i < 300; i++) view.turn(heading, 1 / 60);
  return view.bearing / DEGREE;
};

it('turns after them, the shorter way, and never spins back as they pass south', () => {
  const view = new TurnedView(gl);
  expect(view.turn(90 * DEGREE, 1 / 60)).toBe(true);
  expect(view.bearing).toBeGreaterThan(0);
  expect(view.bearing).toBeLessThan(10 * DEGREE);
  expect(settled(view, 90 * DEGREE)).toBeCloseTo(90, 1);
  expect(settled(view, 170 * DEGREE)).toBeCloseTo(170, 1);
  expect(settled(view, -170 * DEGREE)).toBeCloseTo(190, 1);
  // It has come to rest, so there is nothing to draw again.
  expect(view.turn(-170 * DEGREE, 1 / 60)).toBe(false);
  expect(settled(view, 170 * DEGREE)).toBeCloseTo(170, 1);
});

it('rests at once while there is no way they head', () => {
  const view = new TurnedView(gl);
  for (let i = 0; i < 10; i++) view.turn(1, 1 / 60);
  const { bearing } = view;
  expect(view.turn(undefined, 1 / 60)).toBe(false);
  expect(settled(view, undefined)).toBeCloseTo(bearing / DEGREE);
  expect(settled(view, 1)).toBeCloseTo(1 / DEGREE, 1);
});

it('goes home to north, from wherever it is, and says when it is there', () => {
  for (const from of [0, 30, 175, -120, 200]) {
    const view = new TurnedView(gl);
    settled(view, from * DEGREE);
    const { bearing } = view;
    let frames = 0,
      most = 0;
    while (!view.home(1 / 60) && frames < 600) {
      frames++;
      most = Math.max(most, Math.abs(view.bearing - bearing));
    }
    expect(frames).toBeLessThan(300);
    expect(most).toBeLessThanOrEqual(Math.PI + 1e-6);
  }
});

it('has a board that the canvas fits in, whichever way it is turned', () => {
  const view = new TurnedView(gl);
  expect(view.board(400, 300)).toBe(502);
  expect(view.board(1, 1)).toBeGreaterThan(Math.SQRT2);
});

/** Three rows of two characters: 1 2, 3 4, 5 6, each of a role of its own. */
const stamp: Stamp = {
  cols: 2,
  rows: 3,
  cells: Uint8Array.from([1, 1, 2, 1, 3, 1, 4, 1, 5, 1, 6, 1]),
};
const laid = (degrees: number, col = 4, row = 3, box: readonly [number, number] = [10, 10]) => {
  const middle = [(col + 1) * box[0] - 3, (row + 1.5) * box[1] - 4] as const;
  const own = [Math.cos(degrees * DEGREE), Math.sin(degrees * DEGREE), ...middle] as const;
  const { stamp: to, under, ...at } = lay(stamp, col, row, { box, offset: [3, 4], own });
  const rows = Array.from({ length: to.rows }, (_, r) =>
    Array.from({ length: to.cols }, (_, c) => to.cells[(r * to.cols + c) * 2]! || '.').join(''),
  );
  /** What is to be seen of the drawing itself with those of its characters on the ground hidden. */
  const without = (hidden: string) => {
    const part = under(Uint8Array.from([...rows.join('')], (one) => +hidden.includes(one)));
    return [...'123456'].filter((_, i) => !part[i]).join('');
  };
  return { ...at, rows, without };
};

it('lays a drawing that is turned among the characters of the ground', () => {
  expect(laid(0)).toMatchObject({ col: 4, row: 3, rows: ['12', '34', '56'] });
  // Heading east, their front (1 2) is on the right: the left hand is up.
  const { rows } = laid(90, 4, 3.5);
  expect(rows.join('').replaceAll('.', '')).toBe('531642');
  // Halfway round the middle, their front is down.
  expect(laid(180).rows.join('').replaceAll('.', '')).toBe('654321');
});

it('knows which of its own characters are hidden, from those of the ground', () => {
  expect(laid(0).without('25')).toBe('1346');
  expect(laid(90, 4, 3.5).without('25')).toBe('1346');
  expect(laid(180).without('1')).toBe('23456');
});

it('covers about as much of the ground turned as not, round the same middle', () => {
  const whole: Stamp = { cols: 9, rows: 11, cells: new Uint8Array(9 * 11 * 2).fill(1) };
  const box = [7, 12] as const;
  for (let degrees = 0; degrees < 360; degrees += 15) {
    const own = [Math.cos(degrees * DEGREE), Math.sin(degrees * DEGREE), 210, 240] as const;
    const at = { box, offset: [0, 0] as const, own };
    const { stamp: to, col, row } = lay(whole, 210 / 7 - 4.5, 240 / 12 - 5.5, at);
    const on = Array.from({ length: to.cols * to.rows }, (_, i) => i).filter((i) => to.cells[i * 2 + 1]); // prettier-ignore
    expect(Math.abs(on.length - 99), `${degrees}`).toBeLessThan(12);
    const mean = (of: (i: number) => number) => on.reduce((sum, i) => sum + of(i), 0) / on.length;
    expect(Math.abs((col + mean((i) => i % to.cols) + 0.5) * 7 - 210)).toBeLessThan(7);
    expect(Math.abs((row + mean((i) => Math.floor(i / to.cols)) + 0.5) * 12 - 240)).toBeLessThan(12); // prettier-ignore
  }
});

it('prints the map, then whoever glides, then the names, and rain that falls down the canvas', () => {
  const view = new TurnedView(gl);
  settled(view, 90 * DEGREE);
  const link = (program: string) => ({ program }) as unknown as TurnedLinks['print'];
  const links = { print: link('map'), names: link('names'), glide: link('glide'), lay };
  const printMoving = vi.fn();
  const frame = {
    canvas: [400, 300],
    center: [251, 251],
    font: 'monospace',
    // To the east, which is up now.
    slant: [1, 0],
    label: { cellDev: { w: 10, h: 20 }, atlas: { index: () => 1 } } as unknown as ThemeResources['label'], // prettier-ignore
    labelShift: [0, 0],
    names: [],
    now: 0,
    printMoving,
  } satisfies TurnedFrame;
  const at = { box: [7, 12] } as unknown as Parameters<TurnedView['print']>[2];
  view.print({} as Programs, links, at, { u_canvas: [502, 502], u_time: 5 }, frame);
  expect(calls).toContain('viewport 0,0,400,300');
  expect(setChangedUniforms).toHaveBeenCalledOnce();
  const [, given] = vi.mocked(setChangedUniforms).mock.calls[0]!;
  expect(given).toMatchObject({ u_canvas: [400, 300], u_center: [251, 251], u_time: 5 });
  expect((given.u_turn as number[])[1]).toBeCloseTo(1, 3);
  expect(given.u_rainSlant).toBeCloseTo(0, 2);
  expect(printMoving).toHaveBeenCalledWith(given);
  // The letters stay for as long as they are as large.
  view.print({} as Programs, links, at, {}, frame);
  const last = vi.mocked(setChangedUniforms).mock.calls.at(-1)![1];
  expect(last.u_letters).toBe(given.u_letters);
  view.release();
  expect(calls.filter((call) => call.startsWith('deleteTexture'))).toHaveLength(1);
});
