/**
 * Programs past the base set: the optional passes' (the surfaces, the morph, the bloom, the season's
 * effects) and the glyph pass's variants. Each is submitted when a frame first wants it, and only
 * while nothing else is compiling: on ANGLE Direct3D11 one large program can keep a core busy for
 * seconds, and several at once leave an old PC with none. They link in the background and are never
 * waited on: a pass whose program isn't ready skips the frame (or draws with another), and one that
 * fails to link stays off rather than breaking the map.
 */
import type { ShaderTiming } from './gpu-context';
import type { ProgramInfo } from './program-info';
import { prepareProgram, type GL, type PendingProgram } from './gpu';

export type OptionalLink = {
  pending?: PendingProgram;
  info?: ProgramInfo;
  failed?: boolean;
  timing?: ShaderTiming;
};
export type OptionalLinks = Map<string, OptionalLink>;
/** What the queue reads of a program set (gpu-context.ts `Programs`). */
export type LinkQueue = {
  optional?: OptionalLinks;
  baseLinks?: { pending: Map<string, PendingProgram> };
  /** A frame went without a program: draw again once `linking` is false (atlas/picture.ts). */
  waiting?: boolean;
  timings?: ShaderTiming[];
  timingsStart?: number;
  /** Main-thread ms spent finishing links, until read. */
  demandWaitMs?: number;
};

/** Whether any program is still compiling. Never waits. */
export function linking({ baseLinks, optional }: LinkQueue): boolean {
  for (const link of baseLinks?.pending.values() ?? []) if (!link.ready()) return true;
  for (const { info, failed, pending } of optional?.values() ?? [])
    if (!info && !failed && !pending!.ready()) return true;
  return false;
}

/** The program, once it has linked; the first ask with nothing else compiling submits it. */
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
    programs.waiting = true;
    if (linking(programs)) return undefined;
    try {
      const source = typeof fragment === 'string' ? fragment : fragment();
      const timing: ShaderTiming = {
        name,
        chars: vertex.length + source.length,
        submittedMs: now,
        readyMs: null,
        blockedMs: null,
      };
      links.set(name, { pending: prepareProgram(gl, vertex, source), timing });
      programs.timings?.push(timing);
    } catch {
      links.set(name, { failed: true });
    }
    // Without parallel compile the link has at least a frame before it is waited on.
    return undefined;
  }
  if (!link.pending!.ready()) {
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
