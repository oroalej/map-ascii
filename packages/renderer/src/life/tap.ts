import type { Bough } from './bough-spots';
import type { VisibleAgent } from './simulate';
import type { EmojiRequest } from './emoji';
import type { DialogueProfile, EmojiMood, SeasonalCarnivalRecord } from '@atlas/shared';
import type { GroundKind } from '../touch/ground';
import type { SignalWent } from './signals';

export type TapAction =
  | 'folklore'
  | 'agent'
  | 'signal'
  | 'procession'
  | 'carnival'
  | 'candle'
  | 'tree'
  | 'firework'
  | 'rice';
export type LifeTap = {
  id: number;
  generation: number;
  frame: number;
  at: readonly [number, number];
  pointer: string;
  pointerRevision?: number;
  cellMeters: number;
  agent?: number;
  crowd?: boolean;
  folklore?: string;
  signal?: { seed: number; midBlock: boolean };
  carnival?: { key: string; at: readonly [number, number]; record?: SeasonalCarnivalRecord };
  candle?: { key: string; at: readonly [number, number]; seed?: number };
  firework?: boolean;
  /** What lies there, when it answers by itself (touch.ts) and nobody is in the way. */
  ground?: GroundKind;
  /** What it does to a bough of the tree there (touch/strain.ts). */
  bough?: Bough;
  /** Not a click: something happened at `at`, and whoever is near shows what they make of it. */
  feel?: Feel;
};
/**
 * The moods, dealt out in turn from the nearest one on: within `reach` m, to `cap` of them. `bark` is
 * for the dogs, any other for people. The nearest one who can `says` the line of a scene instead.
 */
export type Feel = {
  moods: readonly EmojiMood[];
  reach: number;
  cap: number;
  says?: DialogueProfile | undefined;
};
/**
 * How whoever was tapped takes it: `temper` is 0 friendly, 1 annoyed, 2 angry, 3 furious. `loops`: the
 * kite that they fly goes round for it (life/kites.ts), in so many seconds.
 */
export type TapReply = { mood: EmojiMood; temper: number; loops?: number };
export type TapReceipt = {
  id: number;
  action?: TapAction;
  reply?: TapReply;
  /** What came of a click on a traffic light. */
  went?: SignalWent;
};
export type TapTarget = { owner: object; agent: VisibleAgent };

/** Source-frame lookups do not select, hold, or change a drawable's identity fields. */
export class TapSources {
  private serial = 0;
  private owners = new Map<VisibleAgent, object>();
  private frames: { frame: number; targets: (TapTarget | undefined)[] }[] = [];
  get frame() {
    return this.serial;
  }
  begin() {
    this.owners.clear();
  }
  present(owner: object, agent: VisibleAgent) {
    this.owners.set(agent, owner);
  }
  /** Read an owner registered for this draw without selecting or holding it. */
  owner(agent: VisibleAgent) {
    return this.owners.get(agent);
  }
  finish(agents: readonly VisibleAgent[]) {
    const targets = agents.map((agent) => {
      const owner = this.owners.get(agent);
      return owner ? { owner, agent } : undefined;
    });
    this.frames.push({ frame: ++this.serial, targets });
    // What is drawn is a few steps old (life/glide.ts `maxLagS`), and two GPU-read frames, the
    // pipelined worker and a rejected busy request can come on top.
    // Keep a bounded window without recycling handles or extending lifecycle validity.
    if (this.frames.length > 16) this.frames.shift();
    this.owners.clear();
  }
  read(tap: Pick<LifeTap, 'frame' | 'agent'>) {
    const source = this.frames.find((f) => f.frame === tap.frame);
    return (
      source && {
        targets: source.targets,
        target: tap.agent === undefined ? undefined : source.targets[tap.agent],
      }
    );
  }
  latest() {
    return this.frames[this.frames.length - 1]?.targets ?? [];
  }
  clear() {
    this.frames.length = 0;
    this.owners.clear();
    // Never recycle frame handles after reset.
    this.serial++;
  }
}

export type TapHandlers = {
  folklore: (id: string, tap: LifeTap) => boolean;
  agent: (target: TapTarget, tap: LifeTap) => TapReply | undefined;
  signal: (tap: LifeTap) => SignalWent | undefined;
  procession: (tap: LifeTap) => boolean;
  carnival: (tap: LifeTap) => void;
  candle: (tap: LifeTap) => void;
  tree: (tap: LifeTap) => boolean;
  rice: (tap: LifeTap) => boolean;
  feel: (tap: LifeTap, feel: Feel) => void;
};

/** A matched but busy subject consumes its tap. Only absent subjects can fall through. */
export function resolveTap(tap: LifeTap, sources: TapSources, h: TapHandlers): TapReceipt {
  const source = sources.read(tap);
  if (!source || (tap.agent !== undefined && !source.target)) return { id: tap.id };
  if (tap.feel) {
    h.feel(tap, tap.feel);
    return { id: tap.id };
  }
  let action: TapAction | undefined, reply: TapReply | undefined, went: SignalWent | undefined;
  if (tap.folklore && h.folklore(tap.folklore, tap)) action = 'folklore';
  else if (source.target) {
    reply = h.agent(source.target, tap);
    action = 'agent';
  } else if (tap.crowd) {
    if (h.procession(tap)) action = 'procession';
  } else if ((went = h.signal(tap))) action = 'signal';
  else if (h.procession(tap)) action = 'procession';
  else if (tap.carnival) {
    h.carnival(tap);
    action = 'carnival';
  } else if (tap.candle) {
    h.candle(tap);
    action = 'candle';
  } else if (h.tree(tap)) action = 'tree';
  // Water, a tree or a house answers by itself; what falls on a lawn or a street still may.
  else if (tap.ground && tap.ground !== 'grass') action = undefined;
  else if (tap.firework) action = 'firework';
  else if (h.rice(tap)) action = 'rice';
  return {
    id: tap.id,
    ...(action && { action }),
    ...(reply && { reply }),
    ...(went && { went }),
  };
}

/** What the page keeps of a tap while the simulation answers it. */
export type TapNote = {
  /** Who was tapped, as they were drawn. */
  agent?: VisibleAgent;
  /** Where the thing that was tapped is, if the click only came near it. */
  at?: readonly [number, number];
  /** How high up that is drawn on a map that leans, m. */
  up?: number | undefined;
  /** Runs if nothing simulated answered. */
  otherwise?: () => void;
};

/** Four outstanding taps total, retained until accepted and receipted exactly once. */
export class TapQueue {
  private serial = 0;
  private pending: LifeTap[] = [];
  private sent = new Map<number, LifeTap>();
  private notes = new Map<number, TapNote>();
  add(tap: Omit<LifeTap, 'id'>, note?: TapNote) {
    if (this.pending.length + this.sent.size >= 4) return;
    this.pending.push({ ...tap, id: ++this.serial });
    if (note) this.notes.set(this.serial, note);
  }
  batch(generation: number | undefined) {
    this.pending = this.pending.filter((tap) => tap.generation === generation);
    for (const [id, tap] of this.sent) if (tap.generation !== generation) this.sent.delete(id);
    for (const id of this.notes.keys())
      if (!this.sent.has(id) && !this.pending.some((tap) => tap.id === id)) this.notes.delete(id);
    return this.pending.length ? this.pending : undefined;
  }
  accepted(batch: readonly LifeTap[] | undefined) {
    if (!batch) return;
    for (const tap of batch) this.sent.set(tap.id, tap);
    this.pending = this.pending.filter((tap) => !this.sent.has(tap.id));
  }
  /** The taps that have been answered, also those that nothing came of. */
  consume(receipts: readonly TapReceipt[] | undefined, generation: number | undefined) {
    const answered: (Omit<TapReceipt, 'id'> & { tap: LifeTap; note?: TapNote })[] = [];
    for (const { id, ...receipt } of receipts ?? []) {
      const tap = this.sent.get(id);
      const note = this.notes.get(id);
      this.sent.delete(id);
      this.notes.delete(id);
      if (tap && tap.generation === generation)
        answered.push({ tap, ...receipt, ...(note && { note }) });
    }
    return answered;
  }
  clear() {
    this.pending.length = 0;
    this.sent.clear();
    this.notes.clear();
  }
}

/** Bounded presentation requests, including waves deferred until an utterance ends. */
export class TapReactions {
  private entries: { cue: EmojiRequest; at: number }[] = [];
  get size() {
    return this.entries.length;
  }
  add(cue: EmojiRequest, at: number) {
    // Whoever is poked again forgets the wave they were still to give.
    if (cue.poke) this.entries = this.entries.filter(({ cue: { owner } }) => owner !== cue.owner);
    if (this.entries.length < 32) this.entries.push({ cue, at });
  }
  drain(clock: number, eligible: (owner: object) => boolean, speaking: (owner: object) => boolean) {
    const ready: EmojiRequest[] = [];
    this.entries = this.entries.filter(({ cue, at }) => {
      if (clock > cue.expires || !eligible(cue.owner)) return false;
      if (clock < at || (!cue.poke && speaking(cue.owner))) return true;
      ready.push({ ...cue, eligible: true, speaking: false });
      return false;
    });
    return ready;
  }
  clear() {
    this.entries.length = 0;
  }
}
