/**
 * Programs past the base set: the optional passes' (the surfaces, the morph, the bloom, the season's
 * effects) and the glyph pass's variants. Each is submitted when a frame first wants it, and only
 * while few others are compiling: on ANGLE Direct3D11 one large program can keep a core busy for
 * seconds, and several at once leave an old PC with none, so it goes by how many cores there are
 * (`linksAtOnce`). They link in the background and are never
 * waited on: a pass whose program isn't ready skips the frame (or draws with another), and one that
 * fails to link stays off rather than breaking the map.
 */
import type { ShaderTiming } from './gpu-context';
import type { Programs } from './gpu-context';
import type { ProgramInfo } from './program-info';
import { prepareProgram, type GL, type PendingProgram } from './gpu';

export type OptionalLink = {
  pending?: PendingProgram;
  info?: ProgramInfo;
  failed?: boolean;
  /** Nothing waits for it (`laterProgram`). */
  later?: boolean;
  timing?: ShaderTiming;
};
export type OptionalLinks = Map<string, OptionalLink>;
/** What the queue reads of a program set (gpu-context.ts `Programs`). */
export type LinkQueue = {
  optional?: OptionalLinks;
  baseLinks?: { pending: Map<string, PendingProgram> };
  /** A frame went without a program: draw again once `linking` is false (atlas/picture.ts). */
  waiting?: boolean;
  /** How many were compiling when last counted (`compilerMoved`). */
  compiling?: number;
  /** A program that is good to have but that nothing waits for (`laterProgram`). */
  later?: { name: string; submit: () => void } | undefined;
  /** The boot shaders still draw: what is asked for next to the full ones would hold those up. */
  boot?: unknown;
  /** The browser can't compile in the background, so every link holds the page up. */
  blocks?: boolean;
  /** The weather was foul when the ground was last drawn (drawings/streets.ts). */
  foul?: boolean;
  /** A machine that is slow to compile: one at a time. */
  weak?: boolean;
  timings?: ShaderTiming[];
  timingsStart?: number;
  /** What `linkAhead` has done; and while it asks, whether there is room for one more to compile. */
  ahead?: Set<AheadLink>;
  asksAhead?: 'more' | 'same' | undefined;
  /** Main-thread ms spent finishing links, until read. */
  demandWaitMs?: number;
};

/**
 * Asks for something that the map will draw with once it is closer or farther away. What it gives is
 * the program once that has linked, or `false` while it still has work of its own to do.
 */
export type AheadLink = (gl: GL, programs: Programs) => unknown;

/** How many programs may compile at once: a quarter of the cores leaves the rest to the map. */
export const linksAtOnce = (cores = globalThis.navigator?.hardwareConcurrency ?? 4) =>
  Math.max(1, Math.min(3, Math.floor(cores / 4)));

/** How many programs are still compiling that something waits for. Never waits. */
function compiling({ baseLinks, optional }: LinkQueue): number {
  let count = 0;
  for (const link of baseLinks?.pending.values() ?? []) if (!link.ready()) count++;
  for (const { info, failed, pending, later } of optional?.values() ?? [])
    if (!info && !failed && !later && !pending!.ready()) count++;
  return count;
}

/** Whether any program is still compiling that something waits for. Never waits. */
export const linking = (programs: LinkQueue): boolean => compiling(programs) > 0;

/** Whether another one has to wait for those that compile. */
export const compilerFull = (programs: LinkQueue): boolean =>
  !!programs.boot || compiling(programs) >= (programs.weak ? 1 : linksAtOnce());

/** Whether one has finished since the last call, or none compiles: once a frame, before any is asked for. */
export function compilerMoved(programs: LinkQueue): boolean {
  const count = compiling(programs),
    moved = !count || count < (programs.compiling ?? 0);
  programs.compiling = count;
  return moved;
}

/**
 * The program if it has linked, as `optionalProgram`, for one that the map can do without: it is
 * submitted once nothing is missing, nothing compiles and the map has long been at rest
 * (`linkLater`), and nothing waits for it.
 */
export function laterProgram(
  gl: GL,
  programs: LinkQueue,
  name: string,
  vertex: string,
  fragment: string,
): ProgramInfo | undefined {
  const link = programs.optional?.get(name);
  if (link && (link.info || link.failed || link.pending!.ready()))
    return optionalProgram(gl, programs, name, vertex, fragment);
  if (!link && programs.optional && !programs.later && !programs.weak && !programs.blocks)
    programs.later = {
      name,
      submit() {
        submitProgram(gl, programs, name, vertex, fragment);
        programs.optional!.get(name)!.later = true;
      },
    };
  return undefined;
}

/**
 * Submits what can come later, when there is nothing else to do and the map `rests`: the driver
 * takes long over a large one, and a picture that needs an answer from it waits for that too.
 * Whether it has just linked.
 */
export function linkLater(programs: LinkQueue, rests: boolean): boolean {
  const { later, optional } = programs;
  if (!later) return false;
  const link = optional?.get(later.name);
  if (!link) {
    if (rests && !programs.waiting && !linking(programs)) later.submit();
    return false;
  }
  const { info, failed, pending } = link;
  if (!info && !failed && !pending!.ready()) return false;
  programs.later = undefined;
  return true;
}

/**
 * One step on with what other views are drawn with, for a map that has all it needs and is at rest:
 * a zoom to them would otherwise find all of it missing in the same few frames. A frame submits or
 * finishes one program at the most, and nothing waits for any. Whether this one did.
 */
export function linkAhead(gl: GL, programs: Programs, links: Iterable<AheadLink>): boolean {
  const { optional } = programs;
  if (programs.weak || programs.blocks || programs.boot || !optional) return false;
  if (programs.waiting || linking(programs)) return false;
  const done = (programs.ahead ??= new Set());
  let busy = 0;
  for (const { info, failed, pending, later } of optional.values())
    if (later && !info && !failed && !pending!.ready()) busy++;
  programs.asksAhead = busy < linksAtOnce() ? 'more' : 'same';
  try {
    for (const link of links) {
      if (done.has(link)) continue;
      const had = optional.size;
      const got = link(gl, programs);
      if (got) done.add(link);
      // It has linked, has more to do, or has only just been submitted.
      if (got || got === false || optional.size > had) return true;
    }
  } finally {
    programs.asksAhead = undefined;
  }
  return false;
}

function submitProgram(
  gl: GL,
  programs: LinkQueue,
  name: string,
  vertex: string,
  fragment: string | (() => string),
) {
  const links = programs.optional!;
  try {
    const source = typeof fragment === 'string' ? fragment : fragment();
    const timing: ShaderTiming = {
      name,
      chars: vertex.length + source.length,
      submittedMs: performance.now() - (programs.timingsStart ?? 0),
      readyMs: null,
      blockedMs: null,
    };
    links.set(name, { pending: prepareProgram(gl, vertex, source), timing });
    programs.timings?.push(timing);
  } catch {
    links.set(name, { failed: true });
  }
}

/** The program, once it has linked; the first ask while the compiler has room submits it. */
export function optionalProgram(
  gl: GL,
  programs: LinkQueue,
  name: string,
  vertex: string,
  fragment: string | (() => string),
): ProgramInfo | undefined {
  const links = programs.optional;
  if (!links) return undefined;
  const link = links.get(name);
  if (link?.info || link?.failed) return link.info;
  const now = performance.now() - (programs.timingsStart ?? 0);
  if (!link) {
    if (programs.asksAhead) {
      if (programs.asksAhead === 'same') return undefined;
      submitProgram(gl, programs, name, vertex, fragment);
      links.get(name)!.later = true;
      return undefined;
    }
    programs.waiting = true;
    if (compilerFull(programs)) return undefined;
    submitProgram(gl, programs, name, vertex, fragment);
    programs.compiling = (programs.compiling ?? 0) + 1;
    // Without parallel compile the link has at least a frame before it is waited on.
    return undefined;
  }
  if (!link.pending!.ready()) {
    if (programs.asksAhead) return undefined;
    // Somebody does wait for it now.
    if (link.later) programs.compiling = (programs.compiling ?? 0) + 1;
    link.later = false;
    programs.waiting = true;
    return undefined;
  }
  try {
    link.info = link.pending!.finish();
  } catch {
    link.failed = true;
  }
  const blocked = performance.now() - (programs.timingsStart ?? 0) - now;
  programs.demandWaitMs = (programs.demandWaitMs ?? 0) + blocked;
  if (link.timing) {
    link.timing.readyMs = now - link.timing.submittedMs;
    link.timing.blockedMs = blocked;
  }
  return link.info;
}

export function deleteOptionalPrograms(gl: GL, links: OptionalLinks | undefined): void {
  for (const link of links?.values() ?? []) {
    if (link.info) {
      if (!gl.isContextLost()) gl.deleteProgram(link.info.program);
    } else link.pending?.cancel();
  }
  links?.clear();
}
