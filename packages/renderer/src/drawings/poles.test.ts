import { expect, it } from 'vitest';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { KINDS, Upright } from '../shaders/drawings/upright';
import { createPoles, leansOver, POLE, raisePoles } from './poles';
import { tileAround, UPRIGHT_STRIDE } from './upright';

const at = [123.19, 13.62] as const;
const next = [123.1903, 13.62] as const;
const body = { base: at, tip: [123.19001, 13.62], forward: [0, 1], right: [1, 0], seed: 7 };
const made = (over: object) => ({ ...body, ...over }) as unknown as StreetFixture;
const lamp = (over: object = {}) =>
  made({ kind: 'streetlight', state: LampState.working, ...over });
const raised = (...fixtures: StreetFixture[]) => {
  const poles = createPoles();
  raisePoles(poles, fixtures, tileAround({ lng: at[0], lat: at[1] }));
  const { list, length, pictures } = poles;
  return Array.from({ length: length / UPRIGHT_STRIDE }, (_, i) => {
    const record = [...list.subarray(i * UPRIGHT_STRIDE, (i + 1) * UPRIGHT_STRIDE)];
    const [x, y, from, dx, dy, up] = record as [number, number, number, number, number, number];
    const kind = record[9]! % KINDS;
    const tint = Math.floor(record[9]! / KINDS);
    return { kind, tint, x, y, from: +from.toFixed(3), to: +(from + up).toFixed(3), wide: Math.hypot(dx, dy), on: record[11], picture: kind === Upright.stamp ? pictures.names[record[10]! & 255] : undefined }; // prettier-ignore
  });
};

it('stands a pole with its arm across, and hangs the wire from arm to arm', () => {
  const pole = made({ kind: 'utility-pole', pole: { at, normal: [0, 1] } });
  const [post, arm] = raised(pole);
  expect(post).toMatchObject({ kind: Upright.line, from: 0, to: POLE.top, wide: 0 });
  expect(arm).toMatchObject({ from: POLE.arm, to: POLE.arm });
  expect(arm!.wide).toBeGreaterThan(0);

  const span = { from: { at }, to: { at: next } };
  const wire = raised(made({ kind: 'utility-span', span }));
  expect(wire.length).toBeGreaterThan(1);
  for (const piece of wire) expect(piece).toMatchObject({ from: POLE.arm, to: POLE.arm });
  // A branch has brought it down.
  expect(raised(made({ kind: 'utility-span', span, out: true }))).toEqual([]);
});

it('hangs the head of a lamp out over the road, lit or not', () => {
  const [post, arm, head] = raised(lamp({ glow: 0.5, tint: 3 }));
  expect(post).toMatchObject({ from: 0, to: POLE.post, wide: 0 });
  expect(arm).toMatchObject({ from: POLE.post, to: POLE.lamp });
  expect(head).toMatchObject({ kind: Upright.stamp, picture: 'lamp', from: POLE.lamp, on: 0.5, tint: 3 }); // prettier-ignore
  expect(head!.x).toBeGreaterThan(post!.x);
  expect(raised(lamp({ out: true })).at(-1)).toMatchObject({ on: -1 });
  expect(raised(lamp({ state: LampState.dead }))).toEqual([]);
  expect(raised(lamp({ style: 'lantern' })).at(-1)).toMatchObject({ picture: 'lantern', from: POLE.lantern }); // prettier-ignore
  expect(raised(lamp({ style: 'bulb' })).at(-1)!.picture).toBe('bulb');
});

it('leaves all the rest to the marks of the flat map', () => {
  const bench = made({ kind: 'signal' });
  expect(leansOver(bench)).toBe(false);
  expect(raised(bench)).toEqual([]);
  expect(leansOver(lamp())).toBe(true);
});
