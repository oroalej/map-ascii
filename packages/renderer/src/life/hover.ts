import { unpackGlyph } from '../glyphs/select';
import type { Readback } from '../readback';
import { describeAgent, describeFolklore } from './describe';
import { followable } from '../follow';
import { holdOf, type HoldAct } from './hold';
import { nameHides, pointedAgent } from './pointed';
import { folkloreHit, type FolkloreQuad } from '../folklore-pass';
import type { VisibleAgent } from './simulate';
import { LIFE_AGENT_MASK } from './turn-signals';
import {
  canReadLifeSurface,
  readLifeSurface,
  surfaceOf,
  type LifeSurfaceFrame,
} from './surface-visibility';

export type LifeHover =
  | { label: string; point: [number, number]; followable?: true; hold?: HoldAct }
  | { label: null; point: null };
const HOVER_VALIDITY_MS = 250;
const HOVER_RENEW_MS = HOVER_VALIDITY_MS / 2;
const HOVER_MAX_VALIDITY_MS = 1000;
const HOVER_FRAME_INTERVAL_COUNT = 4;

export type HoverFrame = LifeSurfaceFrame & {
  folklore?: readonly FolkloreQuad[];
  generation?: number;
  revision: number;
  /** Whether a hold works here, so that it can be hinted at. */
  holds?: boolean;
  /** What a thing there is called that nobody simulates, such as the water in a street or a broken wire. */
  thing?: (point: readonly [number, number]) => string | undefined;
};

/** One bounded asynchronous visibility batch; no reads without a describable owner. */
export class LifeHoverController {
  private point: [number, number] | null = null;
  private frame: HoverFrame | null = null;
  private output: LifeHover = { label: null, point: null };
  private somebody = false;
  private serial = 0;
  private pending: { serial: number; key: string; at: number } | undefined;
  private confirmed: { key: string; revision: number; visible: boolean; at: number } | undefined;
  private held: { agent: VisibleAgent; identity: string; label: string; at: number } | undefined;
  private inspecting = false;
  private inspectedAgent: VisibleAgent | undefined;
  private lastUpdate: number | undefined;
  private intervals: number[] = [];

  constructor(
    private readonly readback: Pick<Readback, 'size' | 'request'>,
    private readonly attachment: number,
    private readonly emit: (hover: LifeHover) => void,
    private readonly inspect: (active: boolean) => void = () => {},
    private readonly inspectItem: (agent: VisibleAgent | null) => void = () => {},
  ) {}

  pointer(point: [number, number] | null) {
    this.point = point ? [...point] : null;
    if (!point) this.clear();
  }

  get hasPointer() {
    return this.point !== null;
  }

  get pointerPoint(): readonly [number, number] | null {
    return this.point;
  }

  clear() {
    this.lastUpdate = undefined;
    this.intervals.length = 0;
    this.serial++;
    this.pending = undefined;
    this.confirmed = undefined;
    this.frame = null;
    this.held = undefined;
    this.setInspection(false);
    this.publish(null);
  }

  private setInspection(active: boolean, agent?: VisibleAgent) {
    if (!active && this.inspectedAgent) {
      this.inspectedAgent = undefined;
      this.inspectItem(null);
    } else if (
      active &&
      agent &&
      (!this.inspectedAgent ||
        (agent.inspectionId !== undefined
          ? agent.inspectionId !== this.inspectedAgent.inspectionId
          : agent !== this.inspectedAgent))
    ) {
      this.inspectedAgent = agent;
      this.inspectItem(agent);
    }
    if (active === this.inspecting) return;
    this.inspecting = active;
    this.inspect(active);
  }

  /** Whether the pointer is on somebody, who takes a click before the place they are in. */
  get onSomebody(): boolean {
    return this.somebody && this.output.label !== null;
  }

  private publish(label: string | null, agent?: VisibleAgent, somebody = !!agent) {
    this.somebody = somebody;
    const point = label && this.point ? ([...this.point] as [number, number]) : null;
    const follow = label !== null && !!agent && followable(agent);
    const hold = label !== null && agent && this.frame?.holds ? holdOf(agent) : undefined;
    if (
      label === this.output.label &&
      follow === (this.output.label !== null && !!this.output.followable) &&
      hold === (this.output.label !== null ? this.output.hold : undefined) &&
      point?.[0] === this.output.point?.[0] &&
      point?.[1] === this.output.point?.[1]
    )
      return;
    this.output =
      label && point
        ? { label, point, ...(follow && { followable: true }), ...(hold && { hold }) }
        : { label: null, point: null };
    this.emit(this.output);
  }

  private candidate() {
    const f = this.frame,
      p = this.point;
    if (!f || !p || nameHides(p, f)) return null;
    const { agent, col, row, sx, sy } = pointedAgent(p, f);
    const label = agent && describeAgent(agent);
    if (!label) return null;
    const offset = (row * f.targets.cols + col) * 4;
    const lifeClass = unpackGlyph(f.life[offset]!, f.life[offset + 1]!).cls;
    const lifeFlags = f.life[offset + 2]! & LIFE_AGENT_MASK;
    const semantics = `${label}/${lifeClass}/${lifeFlags}`;
    const identity =
      `${f.generation ?? 0}/${agent.inspectionId ?? ''}/${f.geometry}` +
      (agent.inspectionId === undefined ? `/${semantics}` : '');
    return {
      col,
      row,
      sx,
      sy,
      label,
      lifeClass,
      lifeFlags,
      agent,
      identity,
      key: `${identity}/${semantics}/${col}/${row}/${sx}/${sy}`,
    };
  }

  update(frame: HoverFrame | null, now: number) {
    if (this.lastUpdate !== undefined && now > this.lastUpdate) {
      this.intervals.push(now - this.lastUpdate);
      if (this.intervals.length > HOVER_FRAME_INTERVAL_COUNT) this.intervals.shift();
    }
    this.lastUpdate = now;
    // Evidence is dated at request time: allow both the original two-frame read and
    // its two-frame renewal, but never keep a stalled result for more than a second.
    const validity = Math.min(
      HOVER_MAX_VALIDITY_MS,
      Math.max(HOVER_VALIDITY_MS, HOVER_FRAME_INTERVAL_COUNT * Math.max(0, ...this.intervals)),
    );
    this.frame = frame;
    const overlay =
      frame &&
      this.point &&
      !frame.labelsCover(this.point) &&
      folkloreHit(frame.folklore ?? [], this.point, frame.dpr);
    if (overlay) {
      this.serial++;
      this.pending = undefined;
      this.confirmed = undefined;
      this.held = undefined;
      this.setInspection(false);
      this.publish(describeFolklore(overlay), undefined, true);
      return;
    }
    const c = this.candidate();
    if (!c || !frame) {
      const thing = this.point && !frame?.labelsCover(this.point) && frame?.thing?.(this.point);
      if (!thing) this.clear();
      else {
        this.held = this.pending = this.confirmed = undefined;
        this.setInspection(false);
        this.publish(thing);
      }
      return;
    }
    if (this.pending && (this.pending.key !== c.key || now - this.pending.at >= validity)) {
      this.serial++;
      this.pending = undefined;
    }
    if (this.confirmed && (this.confirmed.key !== c.key || now - this.confirmed.at >= validity)) {
      this.confirmed = undefined;
    }
    if (this.confirmed?.key === c.key) {
      this.held = this.confirmed.visible
        ? { agent: c.agent, identity: c.identity, label: c.label, at: this.confirmed.at }
        : undefined;
    }
    // Keep the existing item evidence while a new subcell is checked. Movement never
    // extends its lifetime; a negative result, identity change or expiry retracts it.
    const held = this.held;
    const holding =
      !!held &&
      (held.agent === c.agent ||
        (c.agent.inspectionId !== undefined && held.agent.inspectionId === c.agent.inspectionId)) &&
      held.identity === c.identity &&
      now - held.at < validity;
    this.setInspection(holding && !['bird', 'cat', 'dog'].includes(c.agent.kind), c.agent);
    const label =
      this.confirmed?.key === c.key ? this.confirmed.visible && c.label : holding && held.label;
    if (label) this.publish(label, c.agent);
    // Until they are known to be seen, or while they aren't, it is on what lies under them.
    else this.publish((this.point && frame.thing?.(this.point)) || null);
    if (this.pending) return;
    if (
      this.confirmed?.key === c.key &&
      (c.agent.inspectionId !== undefined || this.confirmed.revision === frame.revision) &&
      ((c.agent.inspectionId === undefined && !this.confirmed.visible) ||
        now - this.confirmed.at < HOVER_RENEW_MS)
    )
      return;
    if (!canReadLifeSurface(this.readback)) return;
    const serial = ++this.serial;
    const revision = frame.revision;
    this.pending = { serial, key: c.key, at: now };
    readLifeSurface(
      this.readback,
      this.attachment,
      surfaceOf(frame),
      {
        col: c.col,
        row: c.row,
        sx: c.sx,
        sy: c.sy,
        cls: c.lifeClass,
        flags: c.lifeFlags,
      },
      (visible) => {
        if (this.pending?.serial !== serial) return;
        this.pending = undefined;
        if (visible === undefined) return;
        this.confirmed = { key: c.key, revision, visible, at: now };
        // Publish from update, once per animation frame, after all current geometry is known.
      },
    );
  }
}
