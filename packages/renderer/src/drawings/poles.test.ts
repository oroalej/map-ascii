import { expect, it } from 'vitest';
import type { StreetFixture } from '../life/fixtures';
import { LampState } from '../life/lights';
import { Moves } from '../shaders/drawings/streets';
import { KINDS, Upright } from '../shaders/drawings/upright';
import { POLE } from '../life/pole-heights';
import { createPoles, leansOver, raisePoles, raiseSignals } from './poles';
import type { Shown } from './signals';
import { tileAround, UPRIGHT_STRIDE } from './upright';

const at = [123.19, 13.62] as const;
const next = [123.1903, 13.62] as const;
const body = { base: at, tip: [123.19001, 13.62], forward: [0, 1], right: [1, 0], seed: 7 };
const made = (over: object) => ({ ...body, ...over }) as unknown as StreetFixture;
const lamp = (over: object = {}) =>
  made({ kind: 'streetlight', state: LampState.working, ...over });
const raised = (...fixtures: StreetFixture[]) =>
  listed((poles) => raisePoles(poles, fixtures, tileAround({ lng: at[0], lat: at[1] })));
const listed = (raise: (list: ReturnType<typeof createPoles>) => void) => {
  const poles = createPoles();
  raise(poles);
  const { list, length, pictures } = poles;
  return Array.from({ length: length / UPRIGHT_STRIDE }, (_, i) => {
    const record = [...list.subarray(i * UPRIGHT_STRIDE, (i + 1) * UPRIGHT_STRIDE)];
    const [x, y, from, dx, dy, up] = record as [number, number, number, number, number, number];
    const kind = record[9]! % KINDS;
    const tint = Math.floor(record[9]! / KINDS);
    return { kind, tint, x, y, from: +from.toFixed(3), to: +(from + up).toFixed(3), wide: Math.hypot(dx, dy), on: record[11], look: record[10]! >> 8, moves: kind === Upright.stamp ? record[3] : 0, picture: kind === Upright.stamp ? pictures.names[record[10]! & 255] : undefined }; // prettier-ignore
  });
};

it('stands a pole with its arm across, and hangs the wire from arm to arm', () => {
  const pole = made({ kind: 'utility-pole', pole: { at, normal: [0, 1] } });
  const [post, arm] = raised(pole);
  expect(post).toMatchObject({ kind: Upright.line, from: 0, to: POLE.top, wide: 0 });
  expect(arm).toMatchObject({ from: POLE.arm, to: POLE.arm });
  expect(arm!.wide).toBeGreaterThan(0);

  const span = { from: { at }, to: { at: next }, seed: 1 };
  const wire = raised(made({ kind: 'utility-span', span }));
  expect(wire.length).toBeGreaterThan(1);
  for (const piece of wire) expect(piece.to).toBe(piece.from);
  expect(wire.at(-1)).toMatchObject({ from: POLE.arm, to: POLE.arm });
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

it('has a transformer on some poles, and telephone lines under the wires', () => {
  const pole = made({ kind: 'utility-pole', pole: { at, normal: [0, 1], transformer: true } });
  expect(raised(pole).at(-1)).toMatchObject({ picture: 'can', from: POLE.can });
  const span = (seed: number) =>
    raised(made({ kind: 'utility-span', span: { from: { at }, to: { at: next }, seed } }));
  expect(new Set(span(1).map(({ from }) => from))).toEqual(new Set([...POLE.lines, POLE.arm]));
  expect(span(1).some(({ picture }) => picture)).toBe(false);
  expect(span(3).at(-1)).toMatchObject({ picture: 'coil', from: POLE.coil });
});

it('hoists the flag, and hangs up parols that glow by turns while they have power', () => {
  const [post, flag] = raised(made({ kind: 'flagpole' }));
  expect(post).toMatchObject({ from: 0, to: POLE.flag });
  expect(flag).toMatchObject({ picture: 'flag', from: POLE.flag, moves: Moves.flies });
  const parol = (over: object = {}) =>
    raised(made({ kind: 'season-lantern', lamp: { ...body, forward: next }, ...over }));
  expect(parol()).toMatchObject([{ picture: 'parol', from: POLE.parol, moves: Moves.glows }]);
  expect(parol({ out: true })).toMatchObject([{ moves: Moves.none, on: -1 }]);
});

it('leaves all the rest to the marks of the flat map', () => {
  const candle = made({ kind: 'season-candle', at });
  expect(leansOver(candle)).toBe(false);
  expect(raised(candle)).toEqual([]);
  expect(leansOver(lamp())).toBe(true);
});

it('has the traffic lights on posts, with what they count under their heads', () => {
  const shown = (over: Partial<Shown>): Shown => ({
    fixture: made({ kind: 'signal' }) as Shown['fixture'],
    shows: 'red',
    ...over,
  });
  const signals = (...all: Shown[]) =>
    listed((list) => raiseSignals(list, all, tileAround({ lng: at[0], lat: at[1] })));
  expect(signals(shown({}))).toMatchObject([
    { from: 0, to: POLE.signal },
    { picture: 'red', from: POLE.signal, on: 1 },
  ]);
  const digits = (left: number) =>
    signals(shown({ counts: 'stops', left }))
      .slice(2)
      .map(({ picture, look }) => [picture, look]);
  expect(digits(37)).toEqual([
    ['stops', 3],
    ['stops1', 7],
  ]);
  expect(digits(5)).toEqual([['stops', 5]]);
  const walker = { fixture: made({ kind: 'pedestrian-signal' }) as Shown['fixture'], shows: 'walk' } as const; // prettier-ignore
  expect(signals(walker)[1]).toMatchObject({ picture: 'walk', from: POLE.walker });
  // One that is out, as while it blinks, still has its post.
  expect(signals({ fixture: walker.fixture })).toMatchObject([{ from: 0, to: POLE.walker }]);
});
