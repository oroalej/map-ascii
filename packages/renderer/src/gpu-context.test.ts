import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createProgram, prepareProgram, type GL } from './gpu';
import {
  BOOT_GRACE_MS,
  createPrograms,
  deletePrograms,
  effectProgram,
  focusLinked,
  glyphProgram,
  SLOW_LINK_MS,
} from './gpu-context';
import { late, loadLate } from './late-loader';
import type * as Loader from './late-loader';
import { linking } from './optional-programs';
import { coarse } from './scene';
import { asciiFragment, dropsFragment, pickFragment } from './shaders/ascii';
import { bootGlyphFragment, bootSelectFragment } from './shaders/boot';
import { cellFragment } from './shaders/cell';
import { glyphFragmentFor } from './shaders/glyph';
import { labelFragment } from './shaders/labels';
import { cellLightFragment } from './shaders/cell-light';
import { selectFragment } from './shaders/select';

vi.mock('./gpu', () => ({
  createProgram: vi.fn(),
  createTexture: vi.fn(),
  prepareProgram: vi.fn(),
}));
vi.mock('./late-loader', async (load) => {
  const loader = await load<typeof Loader>();
  return { ...loader, late: vi.fn(loader.late) };
});

type Info = ReturnType<typeof createProgram>;
const baseGlyph = coarse(
  glyphFragmentFor({ focus: false, effectClocks: false, seasonal: false, field: false }),
);
const names = new Map([
  [bootSelectFragment, 'bootSelect'],
  [coarse(bootGlyphFragment), 'bootGlyph'],
  [labelFragment, 'labels'],
  [cellFragment, 'cell'],
  [asciiFragment, 'print'],
  [pickFragment, 'pick'],
  [dropsFragment, 'drops'],
  [baseGlyph, 'glyph'],
  [selectFragment, 'select'],
  [cellLightFragment, 'light'],
]);
/** What draws the map from the first frame on: characters already. */
const BOOT = ['bootSelect', 'bootGlyph', 'labels', 'cell', 'print', 'pick'];
const SMALL = [...BOOT, 'morph', 'drops'];

const gl = {
  createVertexArray: vi.fn(() => ({})),
  createBuffer: vi.fn(() => ({})),
  bindVertexArray: vi.fn(),
  bindBuffer: vi.fn(),
  enableVertexAttribArray: vi.fn(),
  vertexAttribPointer: vi.fn(),
  deleteProgram: vi.fn<(program: WebGLProgram) => void>(),
  deleteVertexArray: vi.fn(),
  deleteBuffer: vi.fn(),
  getExtension: vi.fn<() => object | null>(() => null),
  isContextLost: vi.fn(() => false),
};
// Only the resource lifecycle is exercised; drawing uses real browser GL checks.
const context = gl as unknown as GL;

type Link = {
  info: Info;
  ready: () => boolean;
  finish: ReturnType<typeof vi.fn<() => Info>>;
  cancel: ReturnType<typeof vi.fn<() => void>>;
};
/** The links in the order they were submitted, and which of them have completed. */
let made: Map<string, Link>;
let done: Set<string>;
const order = () => [...made.keys()];

beforeAll(loadLate);
const cores = (hardwareConcurrency: number) => vi.stubGlobal('navigator', { hardwareConcurrency });
beforeEach(() => {
  cores(4);
  vi.clearAllMocks();
  gl.getExtension.mockReturnValue({ COMPLETION_STATUS_KHR: 123 });
  gl.isContextLost.mockReturnValue(false);
  made = new Map();
  done = new Set(SMALL);
  vi.mocked(createProgram).mockImplementation(() => ({ program: {} }) as Info);
  vi.mocked(prepareProgram).mockImplementation((_gl, _vertex, fragment) => {
    // The morph is the only other one a new set submits; variants and effects come later.
    const name = names.get(fragment) ?? (made.has('morph') ? `asked${made.size}` : 'morph');
    const info = { program: { name } } as unknown as Info;
    const link: Link = {
      info,
      ready: () => done.has(name),
      finish: vi.fn(() => info),
      cancel: vi.fn(),
    };
    made.set(name, link);
    return link;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
});

/** A set past its boot shaders, with the cells' light in use and nothing compiling. */
const fullPrograms = () => {
  done = new Set([...SMALL, 'glyph', 'select', 'light']);
  const programs = createPrograms(context);
  expect(programs.boot!.poll(performance.now())).toBe('full');
  programs.boot!.commit();
  return programs;
};
/** What a frame gets once it has asked, and the link it started has completed. */
const variant = (programs: ReturnType<typeof createPrograms>, ...asked: boolean[]) => {
  const [focus = false, clocks = false, seasonal = false, field = false] = asked;
  const ask = () => glyphProgram(context, programs, focus, clocks, seasonal, field);
  ask();
  for (const name of order()) done.add(name);
  return ask();
};

describe('boot shaders', () => {
  it('compiles the small programs first, then one large program at a time', () => {
    done.clear();
    const programs = createPrograms(context);
    const poll = (now: number) => programs.boot!.poll(performance.now() + now);
    expect(order()).toEqual(SMALL);
    // Large links start with the first frames: a set disposed at once never starts them.
    expect(poll(0)).toBe('wait');
    expect(order()).toEqual(SMALL);
    SMALL.forEach((name) => done.add(name));
    expect(poll(1)).toBe('grace');
    expect(order().slice(SMALL.length)).toEqual(['glyph']);
    expect(poll(BOOT_GRACE_MS + 1)).toBe('boot');
    expect(programs.select).toBe(made.get('bootSelect')!.info);
    expect(programs.glyph).toBe(made.get('bootGlyph')!.info);
    // The boot shaders have none of the variants' features.
    expect(glyphProgram(context, programs, true, true)).toBe(programs.glyph);
    expect(order().slice(SMALL.length)).toEqual(['glyph']);
    done.add('glyph');
    expect(poll(BOOT_GRACE_MS + 2)).toBe('boot');
    expect(order().slice(SMALL.length)).toEqual(['glyph', 'select']);
    expect(poll(BOOT_GRACE_MS + 3)).toBe('boot');
    expect(made.get('select')!.finish).not.toHaveBeenCalled();
    done.add('select');
    expect(poll(BOOT_GRACE_MS + 4)).toBe('full');
    // Until committed, the boot programs still draw: the morph snapshots the last boot frame.
    expect(programs.glyph).toBe(made.get('bootGlyph')!.info);
    programs.boot!.commit();
    expect(programs.boot).toBeUndefined();
    expect(programs.lite).toBe(true);
    expect(programs.weak).toBe(false);
    expect(programs.select).toBe(made.get('select')!.info);
    expect(programs.light).toBeUndefined();
    expect(programs.glyph).toBe(made.get('glyph')!.info);
    // The two boot programs are released at the swap.
    expect(gl.deleteProgram).toHaveBeenCalledTimes(2);
  });

  it('compiles the two large ones side by side with cores to spare', () => {
    cores(8);
    const programs = createPrograms(context);
    programs.boot!.poll(performance.now() + 1);
    expect(order().slice(SMALL.length)).toEqual(['glyph', 'select']);
    done.add('select');
    expect(programs.boot!.poll(performance.now() + 2)).not.toBe('full');
    done.add('glyph');
    expect(programs.boot!.poll(performance.now() + BOOT_GRACE_MS + 3)).toBe('full');
  });

  it('draws the boot shaders until the large ones are downloaded, which says nothing of the machine', () => {
    vi.mocked(late).mockReturnValue(undefined);
    const programs = createPrograms(context);
    const start = performance.now();
    expect(programs.boot!.poll(start)).toBe('grace');
    for (let waited = BOOT_GRACE_MS + 1; waited <= 2 * SLOW_LINK_MS; waited += 500)
      expect(programs.boot!.poll(start + waited)).toBe('boot');
    expect(order()).toEqual(SMALL);
    vi.mocked(late).mockReset();
    done.add('glyph').add('select');
    expect(programs.boot!.poll(start + 2 * SLOW_LINK_MS)).toBe('full');
    expect(programs.weak).toBe(false);
  });

  it("starts the cells' light only when it is wanted", () => {
    const programs = createPrograms(context);
    const later = performance.now() + BOOT_GRACE_MS + 1;
    done.add('glyph').add('select');
    expect(programs.boot!.poll(later)).toBe('full');
    programs.boot!.commit();
    expect(programs.upgrade!()).toBe(false);
    expect(made.has('light')).toBe(false);
    // The focus variant is compiling, which the light needn't wait for.
    glyphProgram(context, programs, true, false);
    expect(programs.upgrade!(true)).toBe(false);
    expect(made.has('light')).toBe(true);
    expect(programs.light).toBeUndefined();
    done.add('light');
    // It draws even if nobody wants it by now.
    expect(programs.upgrade!()).toBe(true);
    expect(programs.lite).toBe(false);
    expect(programs.light).toBe(made.get('light')!.info);
    expect(programs.upgrade!()).toBe(false);
  });

  it("leaves the cells' light out on a weak machine until asked", () => {
    const programs = createPrograms(context);
    let now = performance.now() + BOOT_GRACE_MS + 1;
    programs.boot!.poll(now);
    for (let waited = 0; waited <= SLOW_LINK_MS; waited += 500) programs.boot!.poll((now += 500));
    done.add('glyph').add('select');
    expect(programs.boot!.poll(now)).toBe('full');
    programs.boot!.commit();
    expect(programs.weak).toBe(true);
    expect(programs.lite).toBe(true);
    expect(programs.upgrade!()).toBe(false);
    expect(made.has('light')).toBe(false);
    programs.upgrade!(true);
    expect(made.has('light')).toBe(true);
  });

  it('does not take a hidden tab for a weak machine', () => {
    const programs = createPrograms(context);
    const now = performance.now() + BOOT_GRACE_MS + 1;
    programs.boot!.poll(now);
    programs.boot!.poll(now + 60_000);
    done.add('glyph').add('select');
    expect(programs.boot!.poll(now + 60_001)).toBe('full');
    expect(programs.weak).toBe(false);
  });

  it('skips boot on a warm cache', () => {
    const programs = fullPrograms();
    // The cells' light was ready within the grace: no picture goes without.
    expect(programs.lite).toBe(false);
    expect(programs.light).toBe(made.get('light')!.info);
    for (const name of ['bootSelect', 'bootGlyph']) {
      expect(made.get(name)!.finish).not.toHaveBeenCalled();
      expect(made.get(name)!.cancel).toHaveBeenCalledOnce();
    }
  });

  it("leaves the cells' light out, warm cache or not, where the quality shows none of it", () => {
    const programs = createPrograms(context);
    done.add('glyph').add('select');
    expect(programs.boot!.poll(performance.now(), false)).toBe('full');
    expect(programs.lite).toBe(true);
    expect(made.has('light')).toBe(false);
  });

  it('records when each link was first seen done', () => {
    const programs = createPrograms(context);
    const timing = (name: string) => programs.timings!.find((t) => t.name === name)!;
    expect(programs.timings!.every((t) => t.chars > 0 && t.readyMs === null)).toBe(true);
    programs.boot!.poll(performance.now());
    expect(timing('cell').readyMs).toEqual(expect.any(Number));
    expect(timing('cell').blockedMs).toBeNull();
    expect(timing('glyph').readyMs).toBeNull();
    void programs.cell;
    expect(timing('cell').blockedMs).toEqual(expect.any(Number));
  });

  it('cancels every unfinished link on disposal and deletes the rest', () => {
    const programs = createPrograms(context);
    programs.boot!.poll(performance.now() + BOOT_GRACE_MS + 1);
    deletePrograms(context, programs);
    expect(programs.boot).toBeUndefined();
    for (const name of ['labels', 'cell', 'print', 'pick', 'morph', 'drops', 'glyph']) {
      expect(made.get(name)!.cancel).toHaveBeenCalledOnce();
      expect(made.get(name)!.finish).not.toHaveBeenCalled();
    }
    expect(gl.deleteProgram).toHaveBeenCalledTimes(2);
  });

  it('cleans partial construction without finalization', () => {
    const first = { ready: () => false, finish: vi.fn(), cancel: vi.fn() };
    vi.mocked(prepareProgram)
      .mockImplementationOnce(() => first)
      .mockImplementationOnce(() => {
        throw new Error('allocation');
      });
    expect(() => createPrograms(context)).toThrow('allocation');
    expect(first.cancel).toHaveBeenCalledOnce();
    expect(first.finish).not.toHaveBeenCalled();
  });

  it('never submits the full programs while held', () => {
    const programs = createPrograms(context, false, true);
    expect(programs.boot!.poll(0)).toBe('boot');
    expect(programs.boot!.poll(1e9)).toBe('boot');
    expect(order()).toEqual(SMALL);
  });

  it('waits for the full programs when a boot link fails', () => {
    const programs = createPrograms(context);
    made.get('bootSelect')!.finish.mockImplementation(() => {
      throw new Error('driver');
    });
    const later = performance.now() + BOOT_GRACE_MS + 1;
    expect(programs.boot!.poll(later)).toBe('wait');
    done.add('glyph').add('select');
    expect(programs.boot!.poll(later + 1)).toBe('full');
  });

  describe('without parallel compile', () => {
    const compiled = () => vi.mocked(createProgram).mock.calls.map((call) => names.get(call[2]));
    const start = () => {
      gl.getExtension.mockReturnValue(null);
      const programs = createPrograms(context);
      expect(compiled()).toHaveLength(BOOT.length);
      const later = performance.now() + BOOT_GRACE_MS + 1;
      expect(programs.boot!.poll(later)).toBe('boot');
      expect(compiled()).toHaveLength(BOOT.length);
      return { programs, poll: () => programs.boot!.poll(later) };
    };

    it('draws a boot frame before each of the links that block', () => {
      const { programs, poll } = start();
      programs.boot!.drewTiles();
      expect(poll()).toBe('boot');
      expect(compiled().slice(BOOT.length)).toEqual(['glyph']);
      expect(poll()).toBe('boot');
      expect(compiled()).toHaveLength(BOOT.length + 1);
      programs.boot!.drewTiles();
      expect(poll()).toBe('boot');
      expect(compiled()).toHaveLength(BOOT.length + 2);
      programs.boot!.drewTiles();
      expect(poll()).toBe('full');
      expect(compiled().slice(BOOT.length)).toEqual(['glyph', 'select', 'light']);
      expect(programs.lite).toBe(false);
      for (const timing of programs.timings!) expect(timing.blockedMs).toBe(timing.readyMs);
    });

    it("does without the cells' light when the glyph program took long", () => {
      let clock = performance.now();
      vi.spyOn(performance, 'now').mockImplementation(() => clock);
      const { programs, poll } = start();
      vi.mocked(createProgram).mockImplementation(() => {
        clock += SLOW_LINK_MS + 1;
        return { program: {} } as Info;
      });
      programs.boot!.drewTiles();
      poll();
      programs.boot!.drewTiles();
      expect(poll()).toBe('full');
      expect(compiled().slice(BOOT.length)).toEqual(['glyph', 'select']);
      expect(programs.lite).toBe(true);
    });
  });

  it('keeps the boot sources small enough to link quickly', () => {
    expect(bootSelectFragment.length).toBeLessThan(4000);
    expect(bootGlyphFragment.length).toBeLessThan(3500);
    // The same uniforms the full passes upload, so the passes need no boot path.
    for (const name of [...bootSelectFragment.matchAll(/uniform [^ ]+ (u_\w+)/g)].map((m) => m[1]!))
      expect(selectFragment).toContain(name);
    for (const name of [...bootGlyphFragment.matchAll(/uniform [^ ]+ (u_\w+)/g)].map((m) => m[1]!))
      expect(glyphFragmentFor()).toContain(name);
  });
});

describe('glyph program variants', () => {
  it('compiles none until a frame wants it, and draws with the base meanwhile', () => {
    const programs = fullPrograms();
    const before = made.size;
    expect(glyphProgram(context, programs, false, false)).toBe(programs.glyph);
    expect(made.size).toBe(before);
    expect(focusLinked(programs)).toBe(false);
    expect(glyphProgram(context, programs, true, false)).toBe(programs.glyph);
    expect(made.size).toBe(before + 1);
    expect(programs.waiting).toBe(true);
    // Another feature in the meantime waits its turn.
    glyphProgram(context, programs, false, true);
    expect(made.size).toBe(before + 1);
    expect(linking(programs)).toBe(true);
    const link = made.get(order().at(-1)!)!;
    expect(link.finish).not.toHaveBeenCalled();
    done.add(order().at(-1)!);
    expect(linking(programs)).toBe(false);
    programs.waiting = false;
    expect(glyphProgram(context, programs, true, false)).toBe(link.info);
    expect(focusLinked(programs)).toBe(true);
    // The frame that got it draws once more, now that the ink layer can step aside.
    expect(programs.waiting).toBe(true);
    expect(programs.timings!.at(-1)).toMatchObject({
      name: 'glyph:1',
      readyMs: expect.any(Number) as number,
      blockedMs: expect.any(Number) as number,
    });
  });

  it('compiles inactive features away and reuses each combination across toggles', () => {
    const programs = fullPrograms();
    const fragment = () => vi.mocked(prepareProgram).mock.calls.at(-1)![2];
    const focus = variant(programs, true, false);
    expect(fragment()).toContain('uniform bool u_focus;');
    expect(fragment()).toContain('const bool u_hasEffectClocks = false;');
    const clocks = variant(programs, false, true);
    expect(fragment()).toContain('const bool u_focus = false;');
    expect(fragment()).toContain('uniform bool u_hasEffectClocks;');
    const both = variant(programs, true, true);
    expect(new Set([programs.glyph, focus, clocks, both]).size).toBe(4);
    const count = made.size;
    expect(glyphProgram(context, programs, true, false)).toBe(focus);
    expect(glyphProgram(context, programs, false, true)).toBe(clocks);
    expect(glyphProgram(context, programs, true, true)).toBe(both);
    expect(made.size).toBe(count);
    deletePrograms(context, programs);
    const deleted = gl.deleteProgram.mock.calls.map(([program]) => program);
    expect(new Set(deleted).size).toBe(deleted.length);
    for (const info of [focus, clocks, both]) expect(deleted).toContain(info.program);
    expect(programs.glyphVariants?.size).toBe(0);
  });

  it('compiles the season, palay and mist only on demand, as their own variants', () => {
    const programs = fullPrograms();
    const fragment = () => vi.mocked(prepareProgram).mock.calls.at(-1)![2];
    for (const name of ['mistOver', 'vec4 carnivalSurface']) expect(baseGlyph).not.toContain(name);
    const seasonal = variant(programs, false, false, true);
    expect(fragment()).toContain('carnivalSurface(');
    const field = variant(programs, false, false, false, true);
    expect(fragment()).toContain('mistOver(');
    expect(new Set([programs.glyph, seasonal, field]).size).toBe(3);
  });

  it('picks the nearest linked variant while the asked one links', () => {
    const programs = fullPrograms();
    const both = { program: {} } as Info;
    const clocks = { program: {} } as Info;
    programs.glyphVariants!.set(2, clocks);
    // Missing the focus feature, but nothing nearer is linked.
    expect(glyphProgram(context, programs, true, true)).toBe(clocks);
    programs.glyphVariants!.set(7, both);
    // A variant with every asked feature wins: uniforms switch its extras off.
    expect(glyphProgram(context, programs, true, true)).toBe(both);
  });

  it('keeps drawing with the stand-in when a variant fails to link', () => {
    const programs = fullPrograms();
    glyphProgram(context, programs, true, false);
    const name = order().at(-1)!;
    made.get(name)!.finish.mockImplementation(() => {
      throw new Error('driver');
    });
    done.add(name);
    const count = made.size;
    programs.waiting = false;
    for (let i = 0; i < 2; i++)
      expect(glyphProgram(context, programs, true, false)).toBe(programs.glyph);
    expect(made.size).toBe(count);
    // Nothing more to wait for.
    expect(programs.waiting).toBe(false);
  });

  it('creates a fresh minimal variant after context recreation', () => {
    const before = fullPrograms();
    variant(before, true, true);
    const oldGlyph = before.glyph;
    deletePrograms(context, before);
    made.clear();
    const after = fullPrograms();
    expect(after.glyph).not.toBe(oldGlyph);
    expect(after.glyphVariants?.size).toBe(1);
  });
});

it('hands a season effect its program once it has linked, and then forgets it', () => {
  const programs = fullPrograms();
  const ask = () => effectProgram(context, programs, 8, 'v', 'f');
  expect(ask()).toBeUndefined();
  const name = order().at(-1)!;
  done.add(name);
  expect(ask()).toBe(made.get(name)!.info);
  expect(programs.optional!.has('fireworks')).toBe(false);
  deletePrograms(context, programs);
  expect(gl.deleteProgram).not.toHaveBeenCalledWith(made.get(name)!.info.program);
});
