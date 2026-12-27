import { beforeEach, expect, it, vi } from 'vitest';
import { prepareProgram, type GL } from './gpu';
import {
  compilerMoved,
  deleteOptionalPrograms,
  laterProgram,
  linkAhead,
  linkLater,
  linksAtOnce,
  linking,
  optionalProgram,
  type AheadLink,
  type LinkQueue,
  type OptionalLinks,
} from './optional-programs';
import type { Programs } from './gpu-context';
import type { ProgramInfo } from './program-info';

vi.mock('./gpu', () => ({ prepareProgram: vi.fn() }));

const gl = {
  deleteProgram: vi.fn(),
  isContextLost: vi.fn(() => false),
};
const context = gl as unknown as GL;
const info = { program: {} } as ProgramInfo;
const link = (ready = true) => ({
  ready: vi.fn(() => ready),
  finish: vi.fn(() => info),
  cancel: vi.fn(),
});

const cores = (hardwareConcurrency: number) => vi.stubGlobal('navigator', { hardwareConcurrency });
beforeEach(() => {
  vi.clearAllMocks();
  cores(4);
});

it('stays off for a program set without optional links', () => {
  expect(optionalProgram(context, {}, 'morph', 'v', 'f')).toBeUndefined();
  expect(prepareProgram).not.toHaveBeenCalled();
});

it('submits once, never waits, and returns the program once linked', () => {
  const pending = link(false);
  vi.mocked(prepareProgram).mockReturnValue(pending);
  const programs = { optional: new Map() as OptionalLinks };
  expect(optionalProgram(context, programs, 'morph', 'v', 'f')).toBeUndefined();
  expect(optionalProgram(context, programs, 'morph', 'v', 'f')).toBeUndefined();
  expect(prepareProgram).toHaveBeenCalledOnce();
  expect(pending.finish).not.toHaveBeenCalled();
  pending.ready.mockReturnValue(true);
  expect(optionalProgram(context, programs, 'morph', 'v', 'f')).toBe(info);
  expect(optionalProgram(context, programs, 'morph', 'v', 'f')).toBe(info);
  expect(pending.finish).toHaveBeenCalledOnce();
});

it('stays off after a failed link or a failed submission, without throwing', () => {
  const failing = link();
  failing.finish.mockImplementation(() => {
    throw new Error('driver');
  });
  vi.mocked(prepareProgram).mockReturnValueOnce(failing);
  const programs = { optional: new Map() as OptionalLinks };
  expect(optionalProgram(context, programs, 'morph', 'v', 'f')).toBeUndefined();
  expect(optionalProgram(context, programs, 'morph', 'v', 'f')).toBeUndefined();
  expect(failing.finish).toHaveBeenCalledOnce();
  vi.mocked(prepareProgram).mockImplementationOnce(() => {
    throw new Error('allocation');
  });
  expect(optionalProgram(context, programs, 'bloom', 'v', 'f')).toBeUndefined();
  expect(optionalProgram(context, programs, 'bloom', 'v', 'f')).toBeUndefined();
  expect(prepareProgram).toHaveBeenCalledTimes(2);
});

it('compiles one program at a time on a small machine, behind the base programs too', () => {
  const base = link(false);
  const first = link(false);
  vi.mocked(prepareProgram).mockReturnValueOnce(first).mockReturnValueOnce(link());
  const programs: LinkQueue = {
    optional: new Map() as OptionalLinks,
    baseLinks: { pending: new Map([['select', base]]) },
  };
  const ask = (name: string) => optionalProgram(context, programs, name, 'v', () => name);
  ask('ink');
  expect(prepareProgram).not.toHaveBeenCalled();
  expect(programs.waiting).toBe(true);
  expect(linking(programs)).toBe(true);
  base.ready.mockReturnValue(true);
  expect(linking(programs)).toBe(false);
  ask('ink');
  ask('bloom');
  expect(vi.mocked(prepareProgram).mock.calls.map((call) => call[2])).toEqual(['ink']);
  first.ready.mockReturnValue(true);
  ask('bloom');
  expect(vi.mocked(prepareProgram).mock.calls.map((call) => call[2])).toEqual(['ink', 'bloom']);
});

it('compiles more at once with cores to spare, and has a pass drawn again as each links', () => {
  expect([2, 4, 8, 12, 64].map((count) => linksAtOnce(count))).toEqual([1, 1, 2, 3, 3]);
  cores(12);
  const links = ['a', 'b', 'c', 'd'].map(() => link(false));
  for (const one of links) vi.mocked(prepareProgram).mockReturnValueOnce(one);
  const programs: LinkQueue = { optional: new Map() as OptionalLinks };
  const ask = () => ['a', 'b', 'c', 'd'].map((name) => optionalProgram(context, programs, name, 'v', 'f')); // prettier-ignore
  ask();
  expect(prepareProgram).toHaveBeenCalledTimes(3);
  expect(compilerMoved(programs)).toBe(false);
  links[1]!.ready.mockReturnValue(true);
  expect(compilerMoved(programs)).toBe(true);
  expect(compilerMoved(programs)).toBe(false);
  expect(ask()).toEqual([undefined, info, undefined, undefined]);
  expect(prepareProgram).toHaveBeenCalledTimes(4);
  // One that links in the frame in which another is submitted counts too.
  links[0]!.ready.mockReturnValue(true);
  expect(compilerMoved(programs)).toBe(true);
  // A machine that is slow to compile has one at a time all the same.
  const slow: LinkQueue = { optional: new Map() as OptionalLinks, weak: true };
  vi.mocked(prepareProgram).mockClear().mockReturnValue(link(false));
  for (const name of ['a', 'b']) optionalProgram(context, slow, name, 'v', 'f');
  expect(prepareProgram).toHaveBeenCalledOnce();
});

it('holds nothing up that the boot shaders wait for', () => {
  cores(12);
  const programs: LinkQueue = { optional: new Map() as OptionalLinks, boot: {} };
  optionalProgram(context, programs, 'beds', 'v', 'f');
  expect(prepareProgram).not.toHaveBeenCalled();
  expect(programs.waiting).toBe(true);
});

it('leaves a program that can come later until nothing is missing, and waits for it nowhere', () => {
  const programs: LinkQueue = { optional: new Map() as OptionalLinks };
  const [first, whole] = [link(false), link(false)];
  vi.mocked(prepareProgram).mockReturnValueOnce(first).mockReturnValueOnce(whole);
  const later = () => laterProgram(context, programs, 'whole', 'v', 'f');
  optionalProgram(context, programs, 'first', 'v', 'f');
  expect(later()).toBeUndefined();
  expect(linkLater(programs, true)).toBe(false);
  expect(prepareProgram).toHaveBeenCalledOnce();
  first.ready.mockReturnValue(true);
  programs.waiting = false;
  // Nor while somebody moves the map.
  expect(linkLater(programs, false)).toBe(false);
  expect(prepareProgram).toHaveBeenCalledOnce();
  expect(linkLater(programs, true)).toBe(false);
  expect(prepareProgram).toHaveBeenCalledTimes(2);
  expect([later(), linking(programs), programs.waiting]).toEqual([undefined, false, false]);
  whole.ready.mockReturnValue(true);
  // Drawn once more when it has linked, and then it is there.
  expect([linkLater(programs, true), linkLater(programs, true)]).toEqual([true, false]);
  expect(later()).toBe(info);
});

it('hurries a program that could come later once it is needed, and has none on a slow machine', () => {
  const programs: LinkQueue = { optional: new Map() as OptionalLinks };
  vi.mocked(prepareProgram).mockReturnValue(link(false));
  const ask = (which: typeof laterProgram) => which(context, programs, 'whole', 'v', 'f');
  ask(laterProgram);
  linkLater(programs, true);
  expect(linking(programs)).toBe(false);
  ask(optionalProgram);
  expect([linking(programs), programs.waiting]).toEqual([true, true]);
  expect(prepareProgram).toHaveBeenCalledOnce();
  // Nor where every link holds the page up.
  for (const why of [{ weak: true }, { blocks: true }]) {
    const slow: LinkQueue = { optional: new Map() as OptionalLinks, ...why };
    laterProgram(context, slow, 'whole', 'v', 'f');
    expect(linkLater(slow, true)).toBe(false);
  }
  expect(prepareProgram).toHaveBeenCalledOnce();
});

it('gets ready what other views need a step at a time, while nothing else is missing', () => {
  cores(8);
  const programs = { optional: new Map() as OptionalLinks } as Programs;
  const links = [link(false), link(), link(false), link()] as const;
  const [one, bad, two] = links;
  bad.finish.mockImplementation(() => {
    throw new Error('no');
  });
  for (const each of links) vi.mocked(prepareProgram).mockReturnValueOnce(each);
  const named = (name: string) => () => optionalProgram(context, programs, name, 'v', 'f');
  let paints = 0;
  // The third has work of its own, some of it in each step.
  const asks: AheadLink[] = [named('one'), named('bad'), () => ++paints === 3, named('two'), named('last')]; // prettier-ignore
  const steps = (many: number) => Array.from({ length: many }, () => linkAhead(context, programs, asks)); // prettier-ignore
  programs.waiting = true;
  expect(steps(1)).toEqual([false]);
  expect(prepareProgram).not.toHaveBeenCalled();
  programs.waiting = false;
  steps(2);
  expect(prepareProgram).toHaveBeenCalledTimes(2);
  // One fails and holds nothing up; then the painting takes three, and only two compile at a time.
  steps(3);
  expect(paints).toBe(3);
  expect(steps(3)).toEqual([true, false, false]);
  expect(prepareProgram).toHaveBeenCalledTimes(3);
  // The map waits for none of it.
  expect([linking(programs), programs.waiting]).toEqual([false, false]);
  one.ready.mockReturnValue(true);
  steps(1);
  expect(one.finish).toHaveBeenCalledOnce();
  // A zoom that needs one before it is there hurries it.
  expect(named('two')()).toBeUndefined();
  expect([linking(programs), programs.waiting]).toEqual([true, true]);
  two.ready.mockReturnValue(true);
  programs.waiting = false;
  expect(steps(4)).toEqual([true, true, true, false]);
  expect(prepareProgram).toHaveBeenCalledTimes(4);
  for (const why of [{ weak: true }, { blocks: true }, { boot: {} }])
    linkAhead(context, { optional: new Map(), ...why } as Programs, asks);
  expect(prepareProgram).toHaveBeenCalledTimes(4);
});

it('deletes linked programs, cancels pending ones, and touches no GL handle after loss', () => {
  const pending = link(false);
  const linked = link();
  vi.mocked(prepareProgram).mockReturnValueOnce(linked).mockReturnValueOnce(pending);
  const programs = { optional: new Map() as OptionalLinks };
  optionalProgram(context, programs, 'linked', 'v', 'f');
  optionalProgram(context, programs, 'pending', 'v', 'f');
  optionalProgram(context, programs, 'linked', 'v', 'f');
  deleteOptionalPrograms(context, programs.optional);
  expect(pending.cancel).toHaveBeenCalledOnce();
  expect(gl.deleteProgram).toHaveBeenCalledExactlyOnceWith(info.program);
  expect(programs.optional.size).toBe(0);

  vi.mocked(prepareProgram).mockReturnValueOnce(link());
  optionalProgram(context, programs, 'lost', 'v', 'f');
  gl.isContextLost.mockReturnValueOnce(true);
  gl.deleteProgram.mockClear();
  deleteOptionalPrograms(context, programs.optional);
  expect(gl.deleteProgram).not.toHaveBeenCalled();
});
