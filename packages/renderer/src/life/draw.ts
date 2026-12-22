/**
 * Agents → the life layer's texels (RGBA8 per cell: low glyph byte, packed glyph/class byte, agent kind bits,
 * and for vehicles their paint and part, for people their paint, part, and candle), which the
 * glyph pass draws over the map (shaders/glyph.ts). Pure, so it can be unit-tested.
 */
import { THRONG_HEADINGS, type ThrongInkScale, type ThrongPayload } from './throng';
import { classId } from '../classes';
import { PackingOutcome } from './diagnostics';
import { LIFE_FOCUS_BIT, lifeFocusOf, type LifeFocus } from '../focus';
import { BODY_LIGHT, MAX_GLYPHS, packGlyph } from '../glyphs/select';
import { drawProcedural, sextantSplits } from '../glyphs/atlas';
import { sextantGlyphs, type Theme } from '../theme';
import { birdByte, birdFit, birdGlyph, birdInk, BirdPose, BIRD_SPECIES } from './birds';
import {
  agentBit,
  BIRD_SHADOW,
  CellBit,
  EVENT_PERSON_BITS,
  GROUND_SHADOW,
  LIFE_SHADOW,
  lifeClassFor,
  isWalker,
  UMBRELLA_MOTION,
  type AgentKind,
} from './config';
import { DOG_LENGTH_M, dogFit, dogGlyph, dogInk } from './dogs';
import { CAT_LENGTH_M, catGlyph, catInk } from './cats';
import { castGroundShadows } from './ground-shadows';
import { drawWakes } from './wakes';
import { headingOf, type Heading } from './masters';
import {
  FIGURE_HEIGHT_M,
  FIGURE_SIZE_M,
  figureFit,
  figureGlyph,
  figureInk,
  FLAP_PASSING,
  hasPassingPose,
  PAINT_NONE,
  passingGlyph,
  PersonPart,
  personByte,
  type PersonLook,
} from './people';
import type { LifeLineShape, VisibleAgent } from './simulate';
import type { Sun } from './sun';
import { hasTurnSignals, TURN_SIGNAL_BIT, type TurnSide } from './turn-signals';
import { BEACON_BIT, type Beacon } from './emergency';
import { BRAKE_LAMP } from './lamps';
import { puffGlyph, EMPTY_PUFFS, PUFF_STRIDE } from './exhaust';
import { lookOf } from './vehicle-plans';
import {
  PartsFlag,
  PartsQueue,
  partsTexel,
  SHADE_NIBBLE,
  withSextant,
  type LifePartsTarget,
} from './parts-layer';
import { PUFF_AGE_MASK, PUFF_KIND_BIT } from './puff-style';
import {
  placeCoarseGroup,
  placeCoarseLone,
  placeFirstRingGroup,
  type GroupPlacement,
  type LonePlacement,
} from './group-placement';
import {
  fineplanFor,
  miniSector,
  PART_GLYPHS,
  planPart,
  stepGlyph,
  planPartIn,
  SILHOUETTE_MIN_CELLS,
  STAMP_MIN_CELLS,
  VehiclePart,
  VEHICLES,
  isPeddlerCart,
  peddlerCartOffset,
  type VehicleSpec,
} from './vehicles';

export type LifeGrid = {
  cols: number;
  rows: number;
  /** Cell size in device pixels, for the heading's direction on screen. */
  cellWidth: number;
  cellHeight: number;
  /** A point's position on the grid, in fractional cells (passes.ts `GridPlacement.toCell`). */
  toCell: (lng: number, lat: number) => [number, number];
  /** Reject a complete ground agent when any of its ASCII cells crosses forbidden terrain. */
  allowsGroundCell?: ((agent: VisibleAgent, col: number, row: number) => boolean) & {
    /** Immutable geographic terrain identities, when supplied by a paired life frame. */
    terrainKey?: object;
    hardTerrainKey?: object;
  };
  /** Final painted agent index + 1; zero means no owner (including bird shadows). */
  owners?: Uint32Array;
  speakers?: SpeakerGrid;
  /** Diagnostic-only final outcome, one byte per supplied agent. */
  outcomes?: Uint8Array;
  /** Diagnostic attempt denial flags: collision 1, terrain 2 (both may be set). */
  denials?: Uint8Array;
  /** Successful detailed vehicle stamps, indexed by this frame's final agent array. */
  stampedVehicles?: Uint8Array;
};
/** Per-person packing, independent of cart and group owner identity. */
export type SpeakerGrid = { members: Uint8Array; points: Map<number, [number, number]> };

/**
 * A vehicle's or boat's paint (bits 0–3), part (4–6), and whether it is parked (bit 7: lamps
 * off), in the texel's last byte.
 */
export const vehicleByte = (paint: number, part: VehiclePart, parked = false, brake = false) =>
  ((part === VehiclePart.taillight
    ? (paint & ~BRAKE_LAMP) | (brake && !parked ? BRAKE_LAMP : 0)
    : paint) &
    15) |
  (part << 4) |
  (parked ? 128 : 0);

/**
 * A vehicle drawn from its plan may hang over open ground at a narrow road's edge, but never
 * over roofs or water; a boat never leaves the water (config.ts `cellBits`).
 */
const STAMP_BITS: Readonly<Partial<Record<AgentKind, number>>> = {
  vehicle: CellBit.vehicle | CellBit.person,
  boat: CellBit.boat,
  // A train is wider than its 1-cell track: it may cover the open ground beside it.
  train: CellBit.train | CellBit.person,
};

/** At most this many cells per vehicle (a bus at the closest zoom is well under). */
const MAX_STAMP_CELLS = 20_000;
/** The two middle sixths: what a thin vehicle's cell shows when no sixth falls inside it. */
const FORCED_BITS = [2, 3] as const;
const FORCED_SEXTANTS = 0b001100;
const NO_TEXEL = [0, 0, 0, 0] as const;
const COVERED_CART: VehicleSpec = {
  ...VEHICLES.cart,
  plan: VEHICLES.cart.plan.map((row) => row.replace(/[A-Z]/g, 'R')),
  fine: VEHICLES.cart.fine?.map((plan) => plan.map((row) => row.replace(/[A-Z]/g, 'R'))),
};

/**
 * Each vehicle part's glyph index (`PART_GLYPHS`), and each sextant mask's (`sextantGlyphs`), which
 * draw a vehicle once the part layer colors its sixths (life/parts-layer.ts).
 */
export type LifeGlyphs = { parts: Uint16Array; sextants: Uint16Array };

/**
 * The ground agent `packLife` is drawing (a vehicle or person): the cells it overwrote, and
 * whether one of them was already another ground agent's. A whole ground agent is omitted if
 * coarse ASCII cells would merge it with another. Drawing is synchronous, so one is enough.
 */
type MemberRaster = {
  expected: number;
  cells: { col: number; row: number; bytes: readonly number[] }[];
  point?: [number, number];
};
// Coarse draws capture into fixed scratch; rejected draws alone materialize payload objects.
const memberCells = new Float64Array(4 * 4 * 6);
const memberCounts = new Uint8Array(4);
const memberExpected = new Uint8Array(4);
const memberPoints = new Float64Array(8);
function capturedMembers(count: number): MemberRaster[] {
  return Array.from({ length: count }, (_, member) => ({
    expected: memberExpected[member]!,
    cells: Array.from({ length: memberCounts[member]! }, (_, cell) => {
      const at = (member * 4 + cell) * 6;
      return {
        col: memberCells[at]!,
        row: memberCells[at + 1]!,
        bytes: Array.from(memberCells.subarray(at + 2, at + 6)),
      };
    }),
    point: Number.isNaN(memberPoints[member * 2]!)
      ? undefined
      : ([memberPoints[member * 2]!, memberPoints[member * 2 + 1]!] as [number, number]),
  }));
}
function commitMembers(
  out: Uint8Array,
  cols: number,
  members: readonly MemberRaster[],
  offsets: readonly (readonly [number, number])[],
) {
  members.forEach((member, i) => {
    const [dx, dy] = offsets[i]!;
    for (const { col, row, bytes } of member.cells) {
      const cell = (row + dy) * cols + col + dx;
      out.set(bytes, cell * 4);
      groundCells[cell] = 1;
      if (drawingOwners) drawingOwners[cell] = drawingOwner;
      if (drawingSpeakers) drawingSpeakers.members[cell] = i + 1;
      drawingClockCells?.push(cell);
    }
    if (member.point)
      drawingSpeakers?.points.set(drawingOwner, [member.point[0] + dx, member.point[1] + dy]);
  });
}
const adjacentCells = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
/**
 * The cells a ground agent (or crowd figure) wrote, in write order, with the texel bytes, owner
 * and speaker member each replaced. One instance is reused for every agent: membership is a
 * per-cell stamp, so nothing is allocated per agent or per cell once it has grown.
 */
class CellJournal {
  /** Texel offsets (cell × 4). */
  cells = new Int32Array(64);
  bytes = new Uint8Array(256);
  owners = new Uint32Array(64);
  members = new Uint8Array(64);
  size = 0;
  private stamps = new Uint32Array(0);
  private stamp = 0;
  /** Start empty, over a grid of `cells` cells. */
  reset(cells: number) {
    if (this.stamps.length < cells) {
      this.stamps = new Uint32Array(cells);
      this.stamp = 0;
    }
    if (++this.stamp === 0xffffffff) {
      this.stamps.fill(0);
      this.stamp = 1;
    }
    this.size = 0;
  }
  has(at: number) {
    return this.stamps[at / 4] === this.stamp;
  }
  /** Record the texel at `at` before its first write. */
  add(out: Uint8Array, at: number, owner: number, member: number) {
    if (this.size === this.cells.length) {
      const grow = <T extends Int32Array | Uint8Array | Uint32Array>(from: T, to: T) => {
        to.set(from);
        return to;
      };
      const capacity = this.size * 2;
      this.cells = grow(this.cells, new Int32Array(capacity));
      this.bytes = grow(this.bytes, new Uint8Array(capacity * 4));
      this.owners = grow(this.owners, new Uint32Array(capacity));
      this.members = grow(this.members, new Uint8Array(capacity));
    }
    const slot = this.size++;
    this.cells[slot] = at;
    for (let b = 0; b < 4; b++) this.bytes[slot * 4 + b] = out[at + b]!;
    this.owners[slot] = owner;
    this.members[slot] = member;
    this.stamps[at / 4] = this.stamp;
  }
  /** Forget slot `slot` (its stamp too), keeping the others in order. */
  remove(slot: number) {
    this.stamps[this.cells[slot]! / 4] = 0;
    this.cells.copyWithin(slot, slot + 1, this.size);
    this.bytes.copyWithin(slot * 4, slot * 4 + 4, this.size * 4);
    this.owners.copyWithin(slot, slot + 1, this.size);
    this.members.copyWithin(slot, slot + 1, this.size);
    this.size--;
  }
}
type Journal = {
  before: CellJournal;
  denied: boolean;
  incomplete?: boolean;
  memberCount?: number;
  members?: MemberRaster[];
};
let journal: Journal | undefined;
/** One reused journal for ordinary ground agents and one for crowd figures. */
const groundJournal: Journal = { before: new CellJournal(), denied: false };
const crowdJournal: Journal = { before: new CellJournal(), denied: false };
function beginJournal(target: Journal, cells: number): Journal {
  target.before.reset(cells);
  target.denied = false;
  target.incomplete = undefined;
  target.memberCount = undefined;
  target.members = undefined;
  return target;
}
let fallbackStampedVehicles = new Uint8Array(0);
let detailedStamp = false;
let detailedPeopleStamp = false;
let drawingOwners: Uint32Array | undefined;
let drawingOwner = 0;
let drawingFocus = 0;
let drawingClockCells: number[] | undefined;
let clockCells: number[] | undefined;
const partsQueue = new PartsQueue();
/** While packing with a part layer outside crowds, the sextant glyphs to draw vehicles with. */
let layerSextants: Uint16Array | undefined;
/** The sun on vehicles' bodies, while it is up. */
let bodySun: Sun | undefined;
/** Which of its close-up plans the agent being drawn shows (life/vehicle-plans.ts). */
let drawingLook = 0;
const litPart = (part: number) =>
  part === VehiclePart.body || part === VehiclePart.roof || part === VehiclePart.accent;

export type LifePackMetadata = {
  /** Observe only the new rejection tier; never used to select a placement. */
  groupRetry?: (result: GroupPlacement) => void;
  loneRetry?: (result: LonePlacement) => void;
  owners?: Uint32Array;
  focus?: ReadonlySet<LifeFocus>;
  /** Only clocked candle writes; callers resolve final owners after all occlusion/rollback. */
  clockCells?: number[];
  throng?: ThrongPayload;
  throngMask?: Uint32Array;
  throngCells?: number[];
  /** Color vehicles sextant by sextant (life/parts-layer.ts); without it, one color per cell. */
  parts?: LifePartsTarget;
  /** Trail wakes behind moving boats (life/wakes.ts, quality.ts `waterDetail`). */
  wakes?: boolean;
};

/** Every complete texel write also replaces its frame-local owner. */
function writeCell(
  out: Uint8Array,
  at: number,
  glyph: number,
  cls: number,
  bits: number,
  byte: number,
) {
  [out[at], out[at + 1]] = packGlyph(glyph, cls);
  out[at + 2] = bits | drawingFocus;
  out[at + 3] = byte;
  if (drawingOwners) drawingOwners[at / 4] = drawingOwner;
  drawingClockCells?.push(at / 4);
}
/** Cells (texel offset / 4) held by ground agents already drawn this frame. */
let groundCells = new Uint8Array(0);
let drawingSpeakers: SpeakerGrid | undefined;
let drawingMember = 0;
let drawingMini = false;
/** Reused while one transitioning person's underlying figure is drawn synchronously. */
const figureCoverage = new Map<number, number>();
const figureMasks = new Map<string, number>();
let coverageWidth = 0;
let coverageHeight = 0;
let coveragePixels = new Uint8Array(0);

/** Conservative sixths of the actual procedural glyph, cached at the current atlas size. */
function figureCellMask(glyph: string, w: number, h: number): number {
  if (w !== coverageWidth || h !== coverageHeight) {
    coverageWidth = w;
    coverageHeight = h;
    coveragePixels = new Uint8Array(w * h);
    figureMasks.clear();
  }
  const cached = figureMasks.get(glyph);
  if (cached !== undefined) return cached;
  coveragePixels.fill(0);
  drawProcedural({ data: coveragePixels, stride: w, x0: 0, y0: 0, w, h }, glyph);
  let mask = 0;
  const { xs, ys } = sextantSplits(w, h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!coveragePixels[y * w + x]) continue;
      const row = y < ys[1] ? 0 : y < ys[2] ? 1 : 2;
      mask |= 1 << (row * 2 + Number(x >= xs[1]));
    }
  figureMasks.set(glyph, mask);
  return mask;
}

function rememberGroundCell(out: Uint8Array, at: number) {
  if (journal && !journal.before.has(at)) {
    if (groundCells[at / 4]) journal.denied = true;
    journal.before.add(
      out,
      at,
      drawingOwners?.[at / 4] ?? 0,
      drawingSpeakers?.members[at / 4] ?? 0,
    );
  }
  if (drawingSpeakers) drawingSpeakers.members[at / 4] = drawingMember;
}
/** Glyph indices belong to this atlas; density, DPR, and theme changes build another set. */
export function buildLifeGlyphs(glyphIndex: (glyph: string) => number): LifeGlyphs {
  const parts = new Uint16Array(VehiclePart.accent + 1);
  for (const [part, glyph] of Object.entries(PART_GLYPHS)) parts[Number(part)] = glyphIndex(glyph);
  return { parts, sextants: Uint16Array.from(sextantGlyphs, glyphIndex) };
}

/**
 * Pack `agents` into `out` (cols × rows × 4 bytes, cleared first). A vehicle that covers fewer
 * than `STAMP_MIN_CELLS` along its length is one glyph that follows its heading on screen (the
 * first glyph across, the second up or down); a bigger one is drawn at its real size from its
 * plan. People are figures (`drawPeople`); a vendor's cart is drawn like a vehicle, but stands
 * only where people may. Birds and dogs are drawn at their real size too (`drawBird`,
 * `drawDog`); a bird without a species takes the theme's glyph for its wing beat. With the `sun`
 * up, each flying bird first casts a
 * shadow on the ground away from it (`LIFE_SHADOW` texels, config.ts `BIRD_SHADOW`). Later
 * ground agents keep separate cells. Returns how many agents (each person in a group) landed on the grid.
 */
export function packLife(
  out: Uint8Array,
  grid: LifeGrid,
  agents: readonly VisibleAgent[],
  theme: Theme,
  glyphIndex: (glyph: string) => number,
  sun?: Sun | null,
  glyphs: LifeGlyphs = buildLifeGlyphs(glyphIndex),
  metadata: LifePackMetadata = {},
  puffs: Float64Array = EMPTY_PUFFS,
): number {
  const cells = grid.cols * grid.rows;
  if (grid.outcomes && grid.outcomes.length !== agents.length)
    throw new RangeError('Packing outcomes must match agents');
  grid.outcomes?.fill(PackingOutcome.outside);
  if (grid.denials && grid.denials.length !== agents.length)
    throw new RangeError('Packing denials must match agents');
  grid.denials?.fill(0);
  drawingOwners = metadata.owners ?? grid.owners;
  if (drawingOwners && drawingOwners.length !== cells)
    throw new RangeError('Life owners must match the cell grid');
  out.fill(0);
  if (metadata.throngMask) {
    if (metadata.throngCells)
      for (const cell of metadata.throngCells) metadata.throngMask.fill(0, cell * 8, cell * 8 + 8);
    else metadata.throngMask.fill(0);
  }
  if (metadata.throngCells) metadata.throngCells.length = 0;
  if (grid.stampedVehicles && grid.stampedVehicles.length < agents.length)
    throw new RangeError('Wrong stamped vehicle mask size');
  if (!grid.stampedVehicles && fallbackStampedVehicles.length < agents.length)
    fallbackStampedVehicles = new Uint8Array(agents.length);
  const stampedVehicles = grid.stampedVehicles ?? fallbackStampedVehicles;
  stampedVehicles.fill(0);
  drawingOwners?.fill(0);
  drawingOwner = 0;
  drawingFocus = 0;
  clockCells = metadata.clockCells;
  if (clockCells) clockCells.length = 0;
  drawingClockCells = undefined;
  journal = undefined;
  drawingSpeakers = grid.speakers;
  if (drawingSpeakers && (!drawingOwners || drawingSpeakers.members.length !== cells))
    throw new RangeError('Speaker packing requires matching owner and member grids');
  drawingSpeakers?.members.fill(0);
  drawingSpeakers?.points.clear();
  partsQueue.reset();
  layerSextants = metadata.parts && glyphs.sextants;
  bodySun = sun && sun.altitude > 0 ? sun : undefined;
  try {
    if (sun && sun.altitude > 0) drawShadows(out, grid, agents, sun, theme, glyphIndex);
    if (groundCells.length < cells) groundCells = new Uint8Array(cells);
    else groundCells.fill(0, 0, cells);
    let drawn = 0;
    // Reserve event scenery, then event actors, then ownerless crowds; parked cars,
    // vendor carts and ordinary movers follow in that order.
    // Owner indices still refer to the caller's original array.
    for (const priority of [-2, -1, 0, 1, 2, 3]) {
      if (priority === 0 && metadata.throng) {
        // A crowd keeps its one-color figures, whose ink is reused between cells.
        layerSextants = undefined;
        drawn += packThrong(out, grid, metadata.throng, theme, glyphIndex, glyphs, metadata);
        layerSextants = metadata.parts && glyphs.sextants;
      }
      for (let index = 0; index < agents.length; index++) {
        const agent = agents[index]!;
        const stage = agent.eventScenery
          ? -2
          : agent.event || agent.eventGround
            ? -1
            : agent.parked
              ? 1
              : agent.vehicle === 'cart'
                ? 2
                : 3;
        if (stage !== priority) continue;
        drawingOwner = index + 1;
        drawingClockCells =
          agent.candle && agent.effectClock !== undefined ? clockCells : undefined;
        drawingFocus = metadata.focus?.has(lifeFocusOf(agent)) ? LIFE_FOCUS_BIT : 0;
        drawingMember = 0;
        drawingMini = false;
        const clockStart = clockCells?.length ?? 0;
        const ground = !agent.aboard && (agent.kind === 'vehicle' || isWalker(agent.kind));
        journal = ground ? beginJournal(groundJournal, cells) : undefined;
        detailedStamp = false;
        detailedPeopleStamp = false;
        drawingLook = agent.inspectionId === undefined ? 0 : lookOf(agent.inspectionId);
        const coreMark = partsQueue.coreCount,
          softMark = partsQueue.softCount,
          shadowMark = partsQueue.shadowCount;
        const n = drawAgent(out, grid, agent, theme, glyphIndex, glyphs);
        const collision = journal?.denied ?? false;
        let cellDenied = false;
        if (journal && grid.allowsGroundCell)
          for (let slot = 0; slot < journal.before.size; slot++) {
            const at = journal.before.cells[slot]!;
            if (
              !grid.allowsGroundCell(agent, (at / 4) % grid.cols, Math.floor(at / 4 / grid.cols))
            ) {
              journal.denied = true;
              cellDenied = true;
              break;
            }
          }
        if (grid.outcomes)
          grid.outcomes[index] = collision
            ? PackingOutcome.collision
            : cellDenied
              ? PackingOutcome.cellGuard
              : n > 0
                ? PackingOutcome.drawn
                : PackingOutcome.outside;
        if (grid.denials) grid.denials[index] = (collision ? 1 : 0) | (cellDenied ? 2 : 0);
        if (!journal) drawn += n;
        else if (journal.denied) {
          partsQueue.rollback(coreMark, softMark, shadowMark);
          if (journal.memberCount !== undefined)
            journal.members = capturedMembers(journal.memberCount);
          const eligible =
            (n > 0 || !!journal.members?.length) &&
            !detailedPeopleStamp &&
            !agent.parked &&
            !agent.aboard &&
            agent.vehicle !== 'cart' &&
            !agent.prop &&
            !agent.line &&
            !agent.peddler &&
            !agent.people?.some((look) => look.figure === 'seated') &&
            ((agent.kind === 'vehicle' && drawingMini) ||
              (agent.kind === 'person' && !agent.vehicle) ||
              agent.kind === 'cat' ||
              agent.kind === 'dog');
          const retry =
            eligible &&
            !journal.incomplete &&
            journal.before.size <= (agent.kind === 'person' ? 16 : 4);
          // Save the already projected raster; retrying drawAgent would change its scale
          // and heading under an anisotropic projection.
          const before = journal.before;
          const payload = retry
            ? Array.from({ length: before.size }, (_, slot) => {
                const at = before.cells[slot]!;
                return {
                  at,
                  bytes: out.slice(at, at + 4),
                  member: drawingSpeakers?.members[at / 4] ?? 0,
                };
              })
            : undefined;
          const point = drawingSpeakers?.points.get(drawingOwner);
          const clocked = retry ? clockCells?.slice(clockStart) : undefined;
          if (clockCells) clockCells.length = clockStart;
          drawingSpeakers?.points.delete(drawingOwner);
          for (let slot = 0; slot < before.size; slot++) {
            // Ownership and the speaker member are CPU state, never texture bytes.
            const at = before.cells[slot]!;
            for (let byte = 0; byte < 4; byte++) out[at + byte] = before.bytes[slot * 4 + byte]!;
            if (drawingOwners) drawingOwners[at / 4] = before.owners[slot]!;
            if (drawingSpeakers) drawingSpeakers.members[at / 4] = before.members[slot]!;
          }
          let placed = false;
          if (payload) {
            const [col, row] = grid.toCell(agent.lng, agent.lat);
            const distance = ([dx, dy]: readonly [number, number]) =>
              (Math.floor(col) + dx + 0.5 - col) ** 2 + (Math.floor(row) + dy + 0.5 - row) ** 2;
            for (const [dx, dy] of [...adjacentCells].sort((a, b) => distance(a) - distance(b))) {
              if (
                !payload.every(({ at }) => {
                  const c = ((at / 4) % grid.cols) + dx,
                    r = Math.floor(at / 4 / grid.cols) + dy;
                  return (
                    c >= 0 &&
                    r >= 0 &&
                    c < grid.cols &&
                    r < grid.rows &&
                    !groundCells[r * grid.cols + c] &&
                    (!grid.allowsGroundCell || grid.allowsGroundCell(agent, c, r))
                  );
                })
              )
                continue;
              for (const { at, bytes, member } of payload) {
                const shifted = at + (dy * grid.cols + dx) * 4;
                out.set(bytes, shifted);
                groundCells[shifted / 4] = 1;
                if (drawingOwners) drawingOwners[shifted / 4] = drawingOwner;
                if (drawingSpeakers) drawingSpeakers.members[shifted / 4] = member;
              }
              if (point) drawingSpeakers?.points.set(drawingOwner, [point[0] + dx, point[1] + dy]);
              if (clocked) for (const cell of clocked) clockCells!.push(cell + dy * grid.cols + dx);
              if (grid.outcomes) grid.outcomes[index] = PackingOutcome.drawn;
              drawn += n;
              placed = true;
              break;
            }
          }
          const completeLonePayload =
            payload &&
            journal.members?.length === 1 &&
            journal.members[0]!.cells.length === journal.members[0]!.expected &&
            payload.length === journal.members[0]!.cells.length &&
            journal.members[0]!.cells.every((cell) =>
              payload.some(
                ({ at, bytes }) =>
                  at === (cell.row * grid.cols + cell.col) * 4 &&
                  cell.bytes.every((byte, i) => byte === bytes[i]),
              ),
            );
          if (
            !placed &&
            eligible &&
            !completeLonePayload &&
            journal.members &&
            journal.members.length <= 4 &&
            journal.members.reduce((sum, m) => sum + m.cells.length, 0) <= 16
          ) {
            // Reconstruct from each original member, never from overwritten texels.
            // Search only on rejection; every member stays within one cell of its anchor.
            const members = journal.members;
            const offsets = [[0, 0], ...adjacentCells] as const;
            const selected = placeFirstRingGroup(
              members,
              grid,
              offsets,
              (col, row) =>
                !groundCells[row * grid.cols + col] &&
                (!grid.allowsGroundCell || grid.allowsGroundCell(agent, col, row)),
            );
            if (selected) {
              commitMembers(out, grid.cols, members, selected);
              if (grid.outcomes) grid.outcomes[index] = PackingOutcome.drawn;
              drawn += members.length;
              placed = true;
            }
          }
          if (
            !placed &&
            eligible &&
            agent.kind === 'person' &&
            agent.mappedPersonMover === true &&
            (agent.people?.length ?? 1) === 1 &&
            !agent.people?.some((look) => look.figure === 'rower') &&
            journal.members?.length === 1
          ) {
            const member = journal.members[0]!;
            const result = placeCoarseLone(
              member,
              grid,
              (col, row) =>
                !groundCells[row * grid.cols + col] &&
                (!grid.allowsGroundCell || grid.allowsGroundCell(agent, col, row)),
            );
            if (result.offset) {
              commitMembers(out, grid.cols, [member], [result.offset]);
              if (grid.outcomes) grid.outcomes[index] = PackingOutcome.drawn;
              drawn++;
              placed = true;
            }
            if (result.rigidAttempts) metadata.loneRetry?.(result);
          }
          if (!placed && eligible && journal.members && journal.members.length >= 2) {
            const members = journal.members;
            const result = placeCoarseGroup(
              members,
              grid,
              (col, row) =>
                !groundCells[row * grid.cols + col] &&
                (!grid.allowsGroundCell || grid.allowsGroundCell(agent, col, row)),
            );
            if (result.offsets) {
              commitMembers(out, grid.cols, members, result.offsets);
              if (grid.outcomes) grid.outcomes[index] = PackingOutcome.drawn;
              drawn += members.length;
            }
            metadata.groupRetry?.(result);
          }
        } else {
          drawn += n;
          if (!agent.eventScenery)
            for (let slot = 0; slot < journal.before.size; slot++)
              groundCells[journal.before.cells[slot]! / 4] = 1;
          if (
            n &&
            detailedStamp &&
            (agent.kind === 'vehicle' || agent.peddler?.prop === 'fry-cart')
          )
            stampedVehicles[index] = 1;
        }
      }
    }
    journal = undefined;
    drawingOwner = 0;
    partsQueue.seal(out, drawingOwners, grid.cols, metadata.parts);
    if (bodySun && metadata.parts)
      castGroundShadows(
        out,
        metadata.parts,
        grid,
        partsQueue.shadows,
        partsQueue.shadowCount,
        bodySun,
        glyphs.sextants,
      );
    if (metadata.wakes) drawWakes(out, grid, agents, glyphIndex);
    drawPuffs(out, grid, puffs, glyphIndex, stampedVehicles);
    return drawn;
  } finally {
    journal = undefined;
    drawingOwners = undefined;
    drawingClockCells = clockCells = undefined;
    drawingOwner = 0;
    drawingFocus = 0;
    drawingSpeakers = undefined;
    drawingMember = 0;
    drawingMini = false;
    layerSextants = undefined;
    bodySun = undefined;
    drawingLook = 0;
  }
}

/** New figure looks prepared per frame; every cell sharing a look reuses its ink. */
export const MAX_COLD_THRONG_STAMPS = 128;
/** One look's complete ink, relative to its anchor cell; dynamic occupancy is checked on copy. */
type CrowdInk = {
  cells?: Int32Array;
  bytes?: Uint8Array;
  /** Most street-level figures occupy one texel: avoid two tiny typed allocations each. */
  single?: readonly [number, number, number];
  complete: boolean;
};
type InkTable = {
  theme: Theme;
  glyphs: LifeGlyphs;
  key: string;
  cellWidth: number;
  cellHeight: number;
  inks: Map<number, CrowdInk>;
};
/** Recent scales survive zooming back and forth. */
const inkTables: InkTable[] = [];
const MAX_INK_TABLES = 8;
function inkTable(theme: Theme, glyphs: LifeGlyphs, scale: ThrongInkScale, grid: LifeGrid) {
  let table = inkTables.find(
    (t) =>
      t.theme === theme &&
      t.glyphs === glyphs &&
      t.key === scale.key &&
      t.cellWidth === grid.cellWidth &&
      t.cellHeight === grid.cellHeight,
  );
  if (table) return table;
  table = {
    theme,
    glyphs,
    key: scale.key,
    cellWidth: grid.cellWidth,
    cellHeight: grid.cellHeight,
    inks: new Map(),
  };
  if (inkTables.length >= MAX_INK_TABLES) inkTables.shift();
  inkTables.push(table);
  return table;
}
let crowdInk = new Uint8Array(0);
let crowdInkGround = new Uint8Array(0);
/**
 * Draw one look (`ThrongCell.look`) centred on a cell of a small scratch patch, in a metric
 * frame at the shared ink scale, including any part that would leave the screen.
 */
function prepareCrowdInk(
  look: number,
  scale: ThrongInkScale,
  grid: LifeGrid,
  theme: Theme,
  glyphIndex: (glyph: string) => number,
  glyphs: LifeGlyphs,
): CrowdInk {
  const paint = look & 31,
    seated = !!((look >>> 7) & 1),
    angle = ((look >>> 8) / THRONG_HEADINGS) * 2 * Math.PI;
  const hx = Math.cos(angle),
    hy = Math.sin(angle);
  const agent: VisibleAgent = {
    kind: 'person',
    lng: 0,
    lat: 0,
    paint,
    flap: (look >>> 5) & 1,
    candle: !!((look >>> 6) & 1),
    eventGround: 'throng',
    ahead: [hx, hy],
    side: [hy, -hx],
    ...(seated && {
      eventRole: 'seated' as const,
      people: [{ figure: 'seated' as const, paint, lateral: 0, back: 0, flap: 0 }],
    }),
  };
  const pad = Math.ceil(3 * (Math.abs(scale.x) + Math.abs(scale.y))) + 4;
  const size = pad * 2 + 1;
  if (crowdInk.length < size * size * 4) {
    crowdInk = new Uint8Array(size * size * 4);
    crowdInkGround = new Uint8Array(size * size);
  }
  crowdInk.fill(0, 0, size * size * 4);
  crowdInkGround.fill(0, 0, size * size);
  const owners = drawingOwners,
    occupied = groundCells;
  drawingOwners = undefined;
  groundCells = crowdInkGround;
  const capture = beginJournal(crowdJournal, size * size);
  capture.incomplete = false;
  journal = capture;
  let n: number;
  try {
    n = drawAgent(
      crowdInk,
      {
        cols: size,
        rows: size,
        cellWidth: grid.cellWidth,
        cellHeight: grid.cellHeight,
        // Metres east/north of the anchor cell's centre.
        toCell: (x, y) => [pad + 0.5 + x * scale.x, pad + 0.5 - y * scale.y],
      },
      agent,
      theme,
      glyphIndex,
      glyphs,
    );
  } finally {
    drawingOwners = owners;
    groundCells = occupied;
    journal = undefined;
  }
  const singleCell = capture.before.size === 1;
  let single: readonly [number, number, number] | undefined;
  const cells = singleCell ? undefined : new Int32Array(capture.before.size * 2),
    bytes = singleCell ? undefined : new Uint8Array(capture.before.size * 4);
  let slot = 0;
  for (let index = 0; index < capture.before.size; index++) {
    const at = capture.before.cells[index]!;
    const dc = ((at / 4) % size) - pad,
      dr = Math.floor(at / 4 / size) - pad;
    if (singleCell)
      single = [
        dc,
        dr,
        crowdInk[at]! |
          (crowdInk[at + 1]! << 8) |
          (crowdInk[at + 2]! << 16) |
          (crowdInk[at + 3]! << 24),
      ];
    else {
      cells![slot * 2] = dc;
      cells![slot * 2 + 1] = dr;
      bytes!.set(crowdInk.subarray(at, at + 4), slot++ * 4);
    }
  }
  return { cells, bytes, single, complete: !!n && !capture.incomplete };
}
function packThrong(
  out: Uint8Array,
  grid: LifeGrid,
  payload: ThrongPayload,
  theme: Theme,
  glyphIndex: (glyph: string) => number,
  glyphs: LifeGlyphs,
  metadata: LifePackMetadata,
) {
  let used = 0,
    drawn = 0;
  const speakers = drawingSpeakers;
  drawingSpeakers = undefined;
  drawingOwner = 0;
  drawingFocus = 0;
  drawingClockCells = undefined;
  const reusable = crowdJournal;
  let prepared = 0;
  // A grid with a pan margin admits figures only where the screen draws from.
  const minCol = Math.max(0, payload.clip?.left ?? 0),
    minRow = Math.max(0, payload.clip?.top ?? 0),
    maxCol = Math.min(grid.cols, payload.clip?.right ?? grid.cols),
    maxRow = Math.min(grid.rows, payload.clip?.bottom ?? grid.rows);
  payload.stampPending = false;
  const table = payload.ink && inkTable(theme, glyphs, payload.ink, grid);
  for (const cell of payload.cells) {
    let n: number;
    if (table && cell.look !== undefined) {
      let ink = table.inks.get(cell.look);
      if (!ink && prepared >= MAX_COLD_THRONG_STAMPS) {
        payload.stampPending = true;
        // Until this scale's ink is ready, the same look from a recent scale stands in.
        for (let t = inkTables.length - 1; t >= 0 && !ink; t--) {
          const other = inkTables[t]!;
          if (other !== table && other.theme === theme && other.glyphs === glyphs)
            ink = other.inks.get(cell.look);
        }
        if (!ink) continue;
      } else if (!ink) {
        prepared++;
        ink = prepareCrowdInk(cell.look, payload.ink!, grid, theme, glyphIndex, glyphs);
        table.inks.set(cell.look, ink);
      }
      if (!ink.complete) continue;
      // Every texel of the figure stands on its own permitted, terrain-clear ground.
      if (cell.permitInk !== ink || cell.permitVersion !== payload.version) {
        const allows = payload.allows;
        let permitted = true;
        if (allows && ink.single)
          permitted = allows(cell.agent, cell.col + ink.single[0], cell.row + ink.single[1]);
        else if (allows)
          for (let i = 0; i < ink.cells!.length && permitted; i += 2)
            permitted = allows(
              cell.agent,
              cell.col + ink.cells![i]!,
              cell.row + ink.cells![i + 1]!,
            );
        cell.permitted = permitted;
        cell.permitInk = ink;
        cell.permitVersion = payload.version;
      }
      if (!cell.permitted) continue;
      if (ink.single) {
        const [dc, dr, value] = ink.single;
        const col = cell.col + dc,
          row = cell.row + dr;
        if (
          col < minCol ||
          row < minRow ||
          col >= maxCol ||
          row >= maxRow ||
          groundCells[row * grid.cols + col]
        )
          continue;
        if (used + 1 > payload.cap) break;
        used++;
        drawn++;
        const at = (row * grid.cols + col) * 4;
        for (let b = 0; b < 4; b++) out[at + b] = (value >>> (b * 8)) & 255;
        if (drawingOwners) drawingOwners[at / 4] = 0;
        groundCells[at / 4] = 1;
        metadata.throngMask?.set(FULL_CROWD_MASK, at * 2);
        metadata.throngCells?.push(at / 4);
        continue;
      }
      const cells = ink.cells!,
        bytes = ink.bytes!;
      let denied = false;
      for (let i = 0; i < cells.length; i += 2) {
        const col = cell.col + cells[i]!,
          row = cell.row + cells[i + 1]!;
        if (
          col < minCol ||
          row < minRow ||
          col >= maxCol ||
          row >= maxRow ||
          groundCells[row * grid.cols + col]
        ) {
          denied = true;
          break;
        }
      }
      if (denied) continue;
      if (used + cells.length / 2 > payload.cap) break;
      used += cells.length / 2;
      drawn++;
      for (let i = 0; i < cells.length; i += 2) {
        const col = cell.col + cells[i]!,
          row = cell.row + cells[i + 1]!;
        const at = (row * grid.cols + col) * 4;
        for (let b = 0; b < 4; b++) out[at + b] = bytes[i * 2 + b]!;
        if (drawingOwners) drawingOwners[at / 4] = 0;
        groundCells[at / 4] = 1;
        metadata.throngMask?.set(FULL_CROWD_MASK, at * 2);
        metadata.throngCells?.push(at / 4);
      }
      continue;
    } else {
      journal = beginJournal(reusable, grid.cols * grid.rows);
      reusable.incomplete = false;
      n = drawAgent(out, grid, cell.agent, theme, glyphIndex, glyphs);
      // Without a margin these cells were off the grid: unwritten, unchecked and uncounted.
      if (payload.clip)
        for (let slot = reusable.before.size - 1; slot >= 0; slot--) {
          const at = reusable.before.cells[slot]!,
            col = (at / 4) % grid.cols,
            row = Math.floor(at / 4 / grid.cols);
          if (col >= minCol && col < maxCol && row >= minRow && row < maxRow) continue;
          for (let b = 0; b < 4; b++) out[at + b] = reusable.before.bytes[slot * 4 + b]!;
          if (drawingOwners) drawingOwners[at / 4] = reusable.before.owners[slot]!;
          reusable.before.remove(slot);
        }
      if (payload.clip && !reusable.before.size) n = 0;
    }
    const attempt = journal;
    const written = attempt.before;
    if (!cell.mask && grid.allowsGroundCell)
      for (let slot = 0; slot < written.size; slot++) {
        const at = written.cells[slot]!;
        if (
          !grid.allowsGroundCell(cell.agent, (at / 4) % grid.cols, Math.floor(at / 4 / grid.cols))
        ) {
          attempt.denied = true;
          break;
        }
      }
    const overCapacity = used + written.size > payload.cap;
    if (!n || attempt.denied || attempt.incomplete || overCapacity) {
      for (let slot = 0; slot < written.size; slot++) {
        const at = written.cells[slot]!;
        for (let b = 0; b < 4; b++) out[at + b] = written.bytes[slot * 4 + b]!;
        if (drawingOwners) drawingOwners[at / 4] = written.owners[slot]!;
      }
      if (overCapacity) break;
      continue;
    }
    used += written.size;
    drawn++;
    for (let slot = 0; slot < written.size; slot++) {
      const i = written.cells[slot]! / 4;
      groundCells[i] = 1;
      if (metadata.throngMask) metadata.throngMask.set(cell.mask ?? FULL_CROWD_MASK, i * 8);
      metadata.throngCells?.push(i);
    }
  }
  journal = undefined;
  drawingSpeakers = speakers;
  return drawn;
}
const FULL_CROWD_MASK = new Uint32Array(8).fill(0xffffffff);

/** Decorative ink fills empty cells only after its detailed source was successfully admitted. */
function drawPuffs(
  out: Uint8Array,
  grid: LifeGrid,
  puffs: Float64Array,
  glyphIndex: (g: string) => number,
  stampedVehicles: Uint8Array,
) {
  for (let i = 0; i + PUFF_STRIDE <= puffs.length; i += PUFF_STRIDE) {
    // An owner of -1 is smoke, drawn at any zoom rather than following a stamped vehicle.
    const owner = puffs[i]!;
    if (owner !== -1 && !stampedVehicles[owner]) continue;
    const [x, y] = grid.toCell(puffs[i + 1]!, puffs[i + 2]!);
    const col = Math.floor(x),
      row = Math.floor(y);
    if (col < 0 || row < 0 || col >= grid.cols || row >= grid.rows) continue;
    const at = (row * grid.cols + col) * 4;
    if (out[at + 2] !== 0) continue;
    const age = Math.max(0, Math.min(1, puffs[i + 3]!));
    const glyph = glyphIndex(puffGlyph(age));
    if (glyph <= 0 || glyph > MAX_GLYPHS) continue;
    [out[at], out[at + 1]] = packGlyph(glyph, classId('life_person'));
    out[at + 2] = CellBit.vehicle | CellBit.person;
    out[at + 3] = personByte(
      Math.min(PUFF_AGE_MASK, Math.floor(age * (PUFF_AGE_MASK + 1))) |
        (puffs[i + 4] === 1 ? PUFF_KIND_BIT : 0),
      PersonPart.puff,
    );
  }
}

/** Draw one agent for `packLife`; returns how many landed on the grid (each person in a group). */
function drawAgent(
  out: Uint8Array,
  grid: LifeGrid,
  agent: VisibleAgent,
  theme: Theme,
  glyphIndex: (glyph: string) => number,
  { parts }: LifeGlyphs,
): number {
  const { cols, rows, toCell } = grid;
  if (agent.line) return drawLine(out, grid, agent.line, glyphIndex) ? 1 : 0;
  const [col, row] = toCell(agent.lng, agent.lat);
  if (agent.peddler && isPeddlerCart(agent.peddler.prop) && agent.ahead && agent.side) {
    const spec = VEHICLES[agent.peddler.prop],
      offset = peddlerCartOffset(agent.peddler.prop),
      [ax, ay] = toCell(...agent.ahead),
      [sx, sy] = toCell(...agent.side),
      along: [number, number] = [ax - col, ay - row],
      across: [number, number] = [sx - col, sy - row],
      cart: [number, number] = [col + along[0] * offset, row + along[1] * offset];
    drawingMember = 0;
    let drawn = false;
    if (Math.hypot(...along) * spec.length >= STAMP_MIN_CELLS) {
      drawn = stamp(out, grid, cart, along, across, spec, (part) => [
        parts[part]!,
        classId('life_vehicle'),
        CellBit.person,
        vehicleByte(agent.paint ?? 0, part),
      ]);
      detailedStamp = drawn;
    } else {
      const c = Math.floor(cart[0]),
        r = Math.floor(cart[1]),
        glyph = glyphIndex(spec.mini[0]);
      if (c >= 0 && r >= 0 && c < cols && r < rows && glyph > 0) {
        const at = (r * cols + c) * 4;
        rememberGroundCell(out, at);
        writeCell(
          out,
          at,
          glyph,
          classId('life_vehicle'),
          CellBit.person,
          vehicleByte(agent.paint ?? 0, VehiclePart.mini),
        );
        drawn = true;
      }
    }
    if (!drawn && journal) journal.denied = journal.incomplete = true;
    if (detailedStamp && agent.peddler.parasol > 0) {
      stampFigure(
        out,
        grid,
        cart,
        along,
        across,
        {
          figure: 'umbrella',
          paint: agent.paint ?? 0,
          lateral: 0,
          back: 0,
          flap: 0,
        },
        0,
        glyphIndex,
        (tone) => [
          classId('life_person'),
          CellBit.person,
          personByte(agent.paint ?? 0, tone ? PersonPart.rib : PersonPart.canopy),
        ],
        { size: 0.4 + 0.6 * agent.peddler.parasol },
      );
    }
    const pusher = drawPeople(out, grid, agent, [col, row], glyphIndex);
    if (!pusher && journal) journal.denied = journal.incomplete = true;
    drawingMember = 0;
    return drawn && pusher ? 1 : 0;
  }
  if (agent.prop === 'ball' || agent.prop === 'event') {
    const c = Math.floor(col),
      r = Math.floor(row),
      index = glyphIndex(agent.prop === 'event' ? agent.glyph! : '•');
    if (c < 0 || r < 0 || c >= cols || r >= rows || index <= 0 || index > MAX_GLYPHS) return 0;
    if (agent.eventFootprint && agent.prop === 'event' && agent.ahead && agent.side) {
      const [ax, ay] = toCell(...agent.ahead),
        [sx, sy] = toCell(...agent.side);
      const length = agent.eventFootprint.length,
        width = agent.eventFootprint.width;
      const offsets = [
        [-0.5, -0.5],
        [0.5, -0.5],
        [0.5, 0.5],
        [-0.5, 0.5],
      ];
      const corners = offsets.map(([x, y]) => [
        col + (ax - col) * length * x! + (sx - col) * width * y!,
        row + (ay - row) * length * x! + (sy - row) * width * y!,
      ]);
      const minX = Math.floor(Math.min(...corners.map((p) => p[0]!))),
        maxX = Math.floor(Math.max(...corners.map((p) => p[0]!)));
      const minY = Math.floor(Math.min(...corners.map((p) => p[1]!))),
        maxY = Math.floor(Math.max(...corners.map((p) => p[1]!)));
      let n = 0;
      for (let y = minY; y <= maxY; y++)
        for (let x = minX; x <= maxX; x++) {
          if (x < 0 || y < 0 || x >= cols || y >= rows) {
            if (journal) journal.incomplete = true;
            continue;
          }
          const at = (y * cols + x) * 4;
          rememberGroundCell(out, at);
          writeCell(
            out,
            at,
            index,
            classId(lifeClassFor.person),
            EVENT_PERSON_BITS,
            personByte(agent.paint ?? PAINT_NONE, PersonPart.figure, agent.candle),
          );
          n++;
        }
      return n ? 1 : 0;
    }
    const at = (r * cols + c) * 4;
    rememberGroundCell(out, at);
    writeCell(
      out,
      at,
      index,
      classId(lifeClassFor.person),
      agent.eventGround ? EVENT_PERSON_BITS : CellBit.person,
      personByte(agent.paint ?? PAINT_NONE, PersonPart.figure, agent.candle),
    );
    return 1;
  }
  const baseSpec = agent.vehicle ? VEHICLES[agent.vehicle] : undefined;
  const spec = agent.covered && agent.vehicle === 'cart' && baseSpec ? COVERED_CART : baseSpec;
  if (agent.kind === 'person' && !spec) return drawPeople(out, grid, agent, [col, row], glyphIndex);
  if ((agent.kind === 'dog' || agent.kind === 'cat') && agent.ahead) {
    const drawn = drawPet(out, grid, agent, [col, row], glyphIndex);
    if (drawn && agent.emoji) drawingSpeakers?.points.set(drawingOwner, [col, row]);
    return drawn ? 1 : 0;
  }
  // A vendor's cart is painted as a vehicle.
  const cls = spec && agent.kind === 'person' ? 'life_vehicle' : lifeClassFor[agent.kind];
  if (spec && agent.ahead && agent.side) {
    const [aheadCol, aheadRow] = toCell(agent.ahead[0], agent.ahead[1]);
    const [sideCol, sideRow] = toCell(agent.side[0], agent.side[1]);
    const along: [number, number] = [aheadCol - col, aheadRow - row];
    const across: [number, number] = [sideCol - col, sideRow - row];
    if (Math.hypot(...along) * spec.length >= STAMP_MIN_CELLS) {
      const bits = STAMP_BITS[agent.kind] ?? agentBit[agent.kind];
      const indicator =
        agent.kind === 'vehicle' &&
        !agent.parked &&
        hasTurnSignals(agent.vehicle) &&
        (agent.lamps?.kind === 'hazard' ? agent.lamps.on : agent.turnSignal?.on) &&
        Math.hypot(...across) * spec.width >= 2
          ? {
              sides:
                agent.lamps?.kind === 'hazard'
                  ? (['left', 'right'] as const)
                  : [agent.turnSignal!.side],
              glyph: parts[VehiclePart.headlight]!,
            }
          : undefined;
      const brake =
        agent.kind === 'vehicle' && hasTurnSignals(agent.vehicle) && agent.lamps?.kind === 'brake';
      const stamped = stamp(
        out,
        grid,
        [col, row],
        along,
        across,
        spec,
        (part) => [
          // Boats are drawn solid, so the water doesn't show through them.
          parts[agent.kind === 'boat' ? VehiclePart.body : part]!,
          classId(cls),
          bits,
          vehicleByte(agent.paint ?? 0, part, agent.parked, brake),
        ],
        indicator,
        agent.kind === 'vehicle' && (!agent.parked || agent.vehicle === 'firetruck') && agent.beacon
          ? { ...agent.beacon, glyph: parts[VehiclePart.headlight]! }
          : undefined,
        brake && !agent.parked,
      );
      detailedStamp = stamped;
      if (stamped && agent.emoji && agent.kind === 'vehicle')
        drawingSpeakers?.points.set(drawingOwner, [
          col + 0.25 * spec.length * along[0],
          row + 0.25 * spec.length * along[1],
        ]);
      // The vendor stands clear of the cart's side.
      const vendor = agent.people
        ? drawPeople(out, grid, agent, [col, row], glyphIndex, spec.width / 2)
        : 0;
      drawingMember = 0;
      return (stamped ? 1 : 0) + vendor;
    }
  }
  if (agent.bird && agent.ahead)
    return drawBird(out, grid, agent, [col, row], theme, glyphIndex) ? 1 : 0;
  const people = agent.people ? drawPeople(out, grid, agent, [col, row], glyphIndex) : 0;
  drawingMember = 0;
  const c = Math.floor(col);
  const r = Math.floor(row);
  if (c < 0 || r < 0 || c >= cols || r >= rows) return people;
  const mini = agent.glyph ? [agent.glyph] : (spec?.mini ?? theme.styles[cls]?.glyphs);
  if (!mini || mini.length === 0) return people;
  let variant = 0;
  if (agent.kind === 'bird') {
    variant = agent.flap;
  } else if (agent.ahead) {
    const [aheadCol, aheadRow] = toCell(agent.ahead[0], agent.ahead[1]);
    const x = (aheadCol - col) * grid.cellWidth;
    const y = (aheadRow - row) * grid.cellHeight;
    // Low quality keeps its two orientations (quality.ts `lifeDetail`).
    variant =
      layerSextants && mini.length === 4 ? miniSector(x, y) : Math.abs(x) >= Math.abs(y) ? 0 : 1;
  }
  const silhouette =
    spec &&
    layerSextants &&
    agent.ahead &&
    agent.side &&
    !agent.glyph &&
    (agent.kind === 'vehicle' || agent.kind === 'boat' || agent.kind === 'train')
      ? silhouetteGlyph(grid, spec, [col, row], agent.ahead, agent.side, c, r, cls, agent)
      : 0;
  const index = silhouette || glyphIndex(mini[Math.min(variant, mini.length - 1)]!);
  if (index <= 0 || index > MAX_GLYPHS) return people;
  const at = (r * cols + c) * 4;
  drawingMini = agent.kind === 'vehicle';
  rememberGroundCell(out, at);
  writeCell(
    out,
    at,
    index,
    classId(cls),
    agent.kind === 'vehicle' ? STAMP_BITS.vehicle! : agentBit[agent.kind],
    spec ? vehicleByte(agent.paint ?? 0, VehiclePart.mini, agent.parked) : 255,
  );
  if (
    agent.kind === 'vehicle' &&
    (!agent.parked || agent.vehicle === 'firetruck') &&
    agent.beacon?.half === 0
  ) {
    out[at + 2] = out[at + 2]! | BEACON_BIT;
    out[at + 3] = (out[at + 3]! & ~3) | agent.beacon.colors[0];
  }
  if (agent.emoji && agent.kind !== 'person')
    drawingSpeakers?.points.set(drawingOwner, [c + 0.5, r + 0.5]);
  return people + 1;
}

/**
 * Between one glyph and its plan (`SILHOUETTE_MIN_CELLS`), a vehicle's outline: the glyph its own
 * cell shows (0 outside that size range), and queued soft cells for the rest of it, all in its
 * one-glyph paint so it glows the same at night. It holds exactly the cell a glyph would.
 */
function silhouetteGlyph(
  grid: LifeGrid,
  spec: VehicleSpec,
  [cx, cy]: [number, number],
  ahead: readonly [number, number],
  side: readonly [number, number],
  coreCol: number,
  coreRow: number,
  cls: string,
  agent: VisibleAgent,
): number {
  const sextants = layerSextants!;
  const { cols, rows, toCell } = grid;
  const [aheadCol, aheadRow] = toCell(ahead[0], ahead[1]);
  const [sideCol, sideRow] = toCell(side[0], side[1]);
  const ax = aheadCol - cx,
    ay = aheadRow - cy,
    sx = sideCol - cx,
    sy = sideRow - cy;
  const cellsLong = Math.hypot(ax, ay) * spec.length;
  if (cellsLong < SILHOUETTE_MIN_CELLS || cellsLong >= STAMP_MIN_CELLS) return 0;
  const det = ax * sy - ay * sx;
  if (Math.abs(det) < 1e-9) return 0;
  const hl = spec.length / 2,
    hw = spec.width / 2;
  const extentX = Math.abs(ax) * hl + Math.abs(sx) * hw;
  const extentY = Math.abs(ay) * hl + Math.abs(sy) * hw;
  const c0 = Math.max(0, Math.floor(cx - extentX));
  const c1 = Math.min(cols - 1, Math.floor(cx + extentX));
  const r0 = Math.max(0, Math.floor(cy - extentY));
  const r1 = Math.min(rows - 1, Math.floor(cy + extentY));
  const byte = vehicleByte(agent.paint ?? 0, VehiclePart.mini, agent.parked);
  const id = classId(cls);
  const bits =
    (agent.kind === 'vehicle' ? STAMP_BITS.vehicle! : agentBit[agent.kind]) | drawingFocus;
  let core = 0;
  for (let r = r0; r <= r1; r++)
    for (let c = c0; c <= c1; c++) {
      let mask = 0;
      for (let bit = 0; bit < 6; bit++) {
        const qx = c + ((bit & 1) + 0.5) / 2 - cx;
        const qy = r + ((bit >> 1) + 0.5) / 3 - cy;
        const forward = (qx * sy - qy * sx) / det;
        const right = (ax * qy - ay * qx) / det;
        if (Math.abs(forward) >= hl || Math.abs(right) >= hw) continue;
        if (planPart(spec, forward / spec.length + 0.5, right / spec.width + 0.5) !== null)
          mask |= 1 << bit;
      }
      if (c === coreCol && r === coreRow) {
        core = mask;
        continue;
      }
      const glyph = sextants[mask]!;
      if (mask === 0 || glyph <= 0 || glyph > MAX_GLYPHS) continue;
      const [low, high] = packGlyph(glyph, id);
      partsQueue.addSoft(
        (r * cols + c) * 4,
        0,
        (low | (high << 8) | (bits << 16) | (byte << 24)) >>> 0,
        drawingOwner,
      );
    }
  // A thin vehicle can fall between its own cell's sixths: the one nearest its center shows.
  if (core === 0) {
    const across = cx - coreCol >= 0.5 ? 1 : 0;
    const down = Math.min(2, Math.max(0, Math.floor((cy - coreRow) * 3)));
    core = 1 << (down * 2 + across);
  }
  return sextants[core]!;
}

/**
 * Draw a person, a group walking together, or a vendor beside their cart (`clearance`: the
 * cart's half-width, m, which the vendor stands beyond; 0 for a one-glyph cart, which the vendor
 * stands in the next cell from). Each is a figure (life/people.ts) turned with the heading on
 * screen and stepping with `flap`, at its real size like a vehicle (`figureFit`): part of a cell
 * or a whole one, 2×2 cells, or stamped over as many as it covers (`stampFigure`). The members
 * of a group stand in slots beside (`lateral`, to the right) and behind (`back`) the first: a
 * slot's width apart on the grid (2 cells once any of them covers 2×2; the others then take the
 * cell of their slot nearest the first), or once any is stamped, the widest one's width apart.
 * Without `people`, the agent is one adult. Returns how many figures landed on the grid.
 */
function drawPeople(
  out: Uint8Array,
  grid: LifeGrid,
  agent: VisibleAgent,
  [col, row]: [number, number],
  glyphIndex: (glyph: string) => number,
  clearance = 0,
): number {
  const { cols, rows, toCell, cellWidth, cellHeight } = grid;
  const looks: readonly PersonLook[] = agent.people ?? [
    { figure: 'adult', paint: agent.paint ?? PAINT_NONE, lateral: 0, back: 0, flap: agent.flap },
  ];
  // The heading on the grid, snapped to its axis on screen (up, if it has none); a meter
  // forward and a meter to the right, in cells; and how big each figure is on screen (a whole
  // cell, without a heading).
  let [fx, fy] = [0, -1];
  let along: [number, number] = [0, 0];
  let right: [number, number] = [0, 0];
  let cellsPerMeter = 1;
  let fits = looks.map(() => figureFit('adult', 1));
  if (agent.ahead) {
    const [aheadCol, aheadRow] = toCell(agent.ahead[0], agent.ahead[1]);
    along = [aheadCol - col, aheadRow - row];
    const x = along[0] * cellWidth;
    const y = along[1] * cellHeight;
    [fx, fy] = Math.abs(x) >= Math.abs(y) ? [Math.sign(x) || 1, 0] : [0, Math.sign(y)];
    // Its own point to the right (a cart's), else a quarter turn clockwise on screen, in pixels
    // (rows run down the screen).
    if (agent.side) {
      const [sideCol, sideRow] = toCell(agent.side[0], agent.side[1]);
      right = [sideCol - col, sideRow - row];
    } else {
      right = [-y / cellWidth, x / cellHeight];
    }
    cellsPerMeter = Math.hypot(x, y) / cellWidth;
    fits = looks.map((look) => figureFit(look.figure, FIGURE_SIZE_M[look.figure] * cellsPerMeter));
  }
  const across = fx !== 0;
  const cls = classId(lifeClassFor.person);
  // People in a boat stand over the water; others where people may.
  const bits = agent.aboard ? CellBit.boat : agent.eventGround ? EVENT_PERSON_BITS : CellBit.person;
  const stroke = agent.stroke ?? 0;
  // A paddler's glyphs head up or right; turned half round, they are the other side's paddler at
  // the other end of the stroke (life/people.ts `ROWER`).
  const turned = fx < 0 || fy > 0;
  const stageOf = (look: PersonLook): 0 | 1 | undefined =>
    look.canopy ? (look.canopy.open < UMBRELLA_MOTION.stageCutoff ? 0 : 1) : undefined;
  let coverage: Map<number, number> | undefined;
  const byteOf = (look: PersonLook, tone = false) => {
    const umbrella = look.figure === 'umbrella';
    const part = tone
      ? umbrella
        ? PersonPart.rib
        : PersonPart.skin
      : umbrella
        ? PersonPart.canopy
        : PersonPart.figure;
    return personByte(look.paint, part, agent.candle);
  };
  let captured = -1;
  const put = (c: number, r: number, glyph: string, byte: number) => {
    const index = glyphIndex(glyph);
    if (!Number.isInteger(c) || !Number.isInteger(r) || index <= 0 || index > MAX_GLYPHS) {
      if (captured >= 0 && journal) journal.denied = journal.incomplete = true;
      return false;
    }
    if (captured >= 0) {
      const cell = memberCounts[captured]!;
      if (cell >= 4) journal!.denied = journal!.incomplete = true;
      else {
        const at = (captured * 4 + cell) * 6;
        memberCells[at] = c;
        memberCells[at + 1] = r;
        memberCells[at + 2] = index & 255;
        memberCells[at + 3] = (cls & 63) | ((index >> 8) << 6);
        memberCells[at + 4] = bits | drawingFocus;
        memberCells[at + 5] = byte;
        memberCounts[captured] = cell + 1;
      }
    }
    if (c < 0 || r < 0 || c >= cols || r >= rows) {
      if (captured >= 0 && journal) journal.incomplete = true;
      return false;
    }
    const at = (r * cols + c) * 4;
    if (captured >= 0 && journal?.before.has(at)) journal.denied = journal.incomplete = true;
    rememberGroundCell(out, at);
    writeCell(out, at, index, cls, bits, byte);
    coverage?.set(at, figureCellMask(glyph, cellWidth, cellHeight));
    return true;
  };
  /** A 2×2 figure with its top left cell at (`c`, `r`). */
  const putBig = (look: PersonLook, c: number, r: number) => {
    const swap = look.figure === 'rower' && turned ? 1 : 0;
    const frame = (((look.flap & 1) as 0 | 1) ^ swap) as 0 | 1;
    // Low quality keeps its two steps (quality.ts `lifeDetail`).
    const passing =
      layerSextants &&
      look.flap & FLAP_PASSING &&
      look.figure === 'adult' &&
      !look.pose &&
      !look.canopy;
    const pull = (stroke ^ swap) as 0 | 1;
    let any = false;
    for (const slice of [0, 1, 2, 3] as const) {
      const glyph = passing
        ? passingGlyph(across, slice)
        : figureGlyph(
            look.figure,
            across,
            frame,
            { slice },
            pull,
            headingOf(fx, fy),
            look.pose,
            stageOf(look),
          );
      if (put(c + (slice & 1), r + (slice >> 1), glyph, byteOf(look))) any = true;
    }
    return any;
  };
  /** A large figure's shadow; people aboard a boat and crowds have none. */
  const castFigure = (look: PersonLook, cx: number, cy: number) => {
    if (!layerSextants || !bodySun || agent.aboard || !agent.ahead) return;
    if (cellsPerMeter < GROUND_SHADOW.figureCellsPerMeter) return;
    const half = (FIGURE_SIZE_M[look.figure] * GROUND_SHADOW.figureFootprint) / 2;
    partsQueue.addShadow(
      cx,
      cy,
      along[0],
      along[1],
      right[0],
      right[1],
      half,
      half,
      FIGURE_HEIGHT_M[look.figure],
    );
  };
  const drawFit = (look: PersonLook, fit: ReturnType<typeof figureFit>, cx: number, cy: number) => {
    if (fit === 'stamp')
      return stampFigure(
        out,
        grid,
        [cx, cy],
        along,
        right,
        look,
        stroke,
        glyphIndex,
        (tone) => [cls, bits, byteOf(look, tone)],
        coverage ? { coverage } : undefined,
      );
    if (fit === 'big') return putBig(look, Math.round(cx) - 1, Math.round(cy) - 1);
    const glyph = figureGlyph(
      look.figure,
      across,
      (look.flap & 1) as 0 | 1,
      { scale: fit },
      0,
      headingOf(fx, fy),
      look.pose,
      stageOf(look),
    );
    return put(Math.floor(cx), Math.floor(cy), glyph, byteOf(look));
  };
  let drawn = 0;

  if (fits.includes('stamp')) {
    detailedPeopleStamp = true;
    // Laid out in meters, around the agent's own point.
    const spacing = Math.max(...looks.map((look) => FIGURE_SIZE_M[look.figure]));
    looks.forEach((look, i) => {
      drawingMember = i + 1;
      const beside =
        clearance > 0 && look.lateral !== 0
          ? Math.sign(look.lateral) * (clearance + FIGURE_SIZE_M[look.figure] / 2 + 0.1)
          : look.lateral * spacing;
      const back = look.back * spacing;
      const cx = col + right[0] * beside - along[0] * back;
      const cy = row + right[1] * beside - along[1] * back;
      if ((agent.speech || agent.emoji) && (agent.speech?.member ?? 0) === i)
        drawingSpeakers?.points.set(drawingOwner, [cx, cy]);
      const fit = fits[i]!;
      let any: boolean;
      if (fit === 'stamp' && look.canopy) {
        const under = {
          ...look,
          figure: look.canopy.figure,
          paint: look.canopy.paint,
          canopy: undefined,
        };
        const underFit = figureFit(under.figure, FIGURE_SIZE_M[under.figure] * cellsPerMeter);
        figureCoverage.clear();
        coverage = figureCoverage;
        any = drawFit(under, underFit, cx, cy);
        coverage = undefined;
        const canopy = stampFigure(
          out,
          grid,
          [cx, cy],
          along,
          right,
          look,
          stroke,
          glyphIndex,
          (tone) => [cls, bits, byteOf(look, tone)],
          {
            size:
              (UMBRELLA_MOTION.folded + (1 - UMBRELLA_MOTION.folded) * look.canopy.open) *
              FIGURE_SIZE_M.umbrella,
            underneath: figureCoverage,
          },
        );
        any = canopy || any;
      } else {
        any = drawFit(look, fit, cx, cy);
      }
      if (any) {
        drawn++;
        castFigure(look, cx, cy);
      }
    });
    return drawn;
  }

  // Laid out on the grid, a slot's width apart.
  const [rx, ry] = [-fy, fx];
  const size = fits.includes('big') ? 2 : 1;
  const [c0, r0] =
    size === 2 ? [Math.round(col) - 1, Math.round(row) - 1] : [Math.floor(col), Math.floor(row)];
  // The cart's half-width in cells, across its heading.
  const clear = clearance * Math.hypot(...right);
  if (
    journal &&
    !agent.vehicle &&
    !agent.peddler &&
    looks.length <= 4 &&
    c0 >= 0 &&
    r0 >= 0 &&
    c0 < cols &&
    r0 < rows
  ) {
    journal.memberCount = looks.length;
    memberCounts.fill(0);
    memberPoints.fill(NaN);
  }
  looks.forEach((look, i) => {
    drawingMember = i + 1;
    captured = journal?.memberCount !== undefined ? i : -1;
    if (captured >= 0) memberExpected[captured] = fits[i] === 'big' ? 4 : 1;
    const lateral =
      clearance > 0 && look.lateral !== 0
        ? Math.sign(look.lateral) * Math.max(size, Math.ceil(clear + size / 2))
        : look.lateral * size;
    const back = look.back * size;
    // Physical group rotations leave fractional slots (including tiny roundoff).
    // Typed-array addresses must be integer cells; keep those physical slots intact.
    const c = c0 + Math.round(rx * lateral - fx * back);
    const r = r0 + Math.round(ry * lateral - fy * back);
    const fit = fits[i]!;
    const [dc, dr] = fit !== 'big' && size === 2 ? [c0 < c ? 0 : 1, r0 < r ? 0 : 1] : [0, 0];
    if ((agent.speech || agent.emoji) && (agent.speech?.member ?? 0) === i) {
      const point: [number, number] = fit === 'big' ? [c + 1, r + 1] : [c + dc + 0.5, r + dr + 0.5];
      drawingSpeakers?.points.set(drawingOwner, point);
      if (captured >= 0) {
        memberPoints[captured * 2] = point[0];
        memberPoints[captured * 2 + 1] = point[1];
      }
    }
    let any: boolean;
    if (fit === 'big') {
      any = putBig(look, c, r);
      if (any) castFigure(look, c + 1, r + 1);
    } else {
      const glyph = figureGlyph(
        look.figure,
        across,
        (look.flap & 1) as 0 | 1,
        { scale: fit === 'stamp' ? 2 : fit },
        0,
        headingOf(fx, fy),
        look.pose,
        stageOf(look),
      );
      // In a 2×2 slot: its cell nearest the first of the group.
      any = put(c + dc, r + dr, glyph, byteOf(look));
    }
    if (any) drawn++;
  });
  return drawn;
}

type StampOptions = {
  size?: number;
  underneath?: ReadonlyMap<number, number>;
  coverage?: Map<number, number>;
};

/**
 * Stamp a figure at its real size (life/people.ts `FIGURE_SIZE_M`), like a vehicle from its plan
 * (`stamp`), centered on `center` with `along` and `right` the screen vectors (in cells) of a
 * meter forward and a meter to the right. Each cell it covers shows the sixths of it the figure
 * inks (a sextant glyph), in the ink most of them show: paint, or tone (skin, a canopy’s ribs).
 * Returns whether any cell landed on the grid.
 */
function stampFigure(
  out: Uint8Array,
  grid: LifeGrid,
  center: [number, number],
  along: [number, number],
  right: [number, number],
  look: PersonLook,
  stroke: 0 | 1,
  glyphIndex: (glyph: string) => number,
  texel: (tone: boolean) => [number, number, number],
  options?: StampOptions,
): boolean {
  const frame = (look.flap & 1) as 0 | 1;
  const passing =
    !!layerSextants &&
    (look.flap & FLAP_PASSING) !== 0 &&
    hasPassingPose(look.figure) &&
    !look.pose &&
    !look.canopy;
  // A canopy's thin ribs show in a cell where they are a third of its ink.
  const toneShare = look.figure === 'umbrella' ? 1 / 3 : 1 / 2;
  return stampMaster(
    out,
    grid,
    center,
    along,
    right,
    options?.size ?? FIGURE_SIZE_M[look.figure],
    (u, v, detail) => figureInk(look.figure, frame, u, v, detail, stroke, look.pose, passing),
    toneShare,
    glyphIndex,
    texel,
    options,
    look.figure === 'umbrella'
      ? [PersonPart.canopy, PersonPart.rib, PersonPart.rib]
      : [PersonPart.figure, PersonPart.skin, PersonPart.hair],
  );
}

/**
 * Stamp a square master `size` m across, centered on `center` with `along` and `right` the
 * screen vectors (in cells) of a meter forward and a meter to the right: each cell it covers
 * shows the sixths of it `ink` marks (`ink(u forward, v right, detail)`, both 0–1 across the
 * square, `detail` how many sixths it spans the fewer way; '.' is empty, 'o' tone), as a
 * sextant glyph, in tone where more than `toneShare` of its ink is. Returns whether any cell
 * landed on the grid.
 */
function stampMaster(
  out: Uint8Array,
  grid: LifeGrid,
  [cx, cy]: [number, number],
  [ax, ay]: [number, number],
  [sx, sy]: [number, number],
  size: number,
  ink: (u: number, v: number, detail: number) => string,
  toneShare: number,
  glyphIndex: (glyph: string) => number,
  texel: (tone: boolean) => [number, number, number],
  options?: Pick<StampOptions, 'underneath' | 'coverage'>,
  /** With the part layer: the value each sixth takes for its ink, paint, tone and hair. */
  inks?: readonly [number, number, number],
): boolean {
  const { cols, rows } = grid;
  const det = ax * sy - ay * sx;
  if (Math.abs(det) < 1e-9) return false;
  const half = size / 2;
  const c0 = Math.max(0, Math.floor(cx - (Math.abs(ax) + Math.abs(sx)) * half));
  const c1 = Math.min(cols - 1, Math.floor(cx + (Math.abs(ax) + Math.abs(sx)) * half));
  const r0 = Math.max(0, Math.floor(cy - (Math.abs(ay) + Math.abs(sy)) * half));
  const r1 = Math.min(rows - 1, Math.floor(cy + (Math.abs(ay) + Math.abs(sy)) * half));
  if (c1 < c0 || r1 < r0 || (c1 - c0 + 1) * (r1 - r0 + 1) > MAX_STAMP_CELLS) return false;
  // How many sixths (2 across a cell, 3 down it) the master spans, the fewer way.
  const detail = 2 * half * Math.min(Math.hypot(2 * ax, 3 * ay), Math.hypot(2 * sx, 3 * sy));
  let any = false;
  const layered = layerSextants && inks;
  const coreMark = partsQueue.coreCount;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      let mask = 0;
      let inked = 0;
      let tone = 0;
      let rgb = 0;
      for (let bit = 0; bit < 6; bit++) {
        // The sixth's center, in meters forward and to the right of the master's center.
        const px = c + ((bit & 1) + 0.5) / 2 - cx;
        const py = r + ((bit >> 1) + 0.5) / 3 - cy;
        const forward = (px * sy - py * sx) / det;
        const side = (ax * py - ay * px) / det;
        if (Math.abs(forward) >= half || Math.abs(side) >= half) continue;
        const mark = ink(forward / half / 2 + 0.5, side / half / 2 + 0.5, detail);
        if (mark === '.') continue;
        mask |= 1 << bit;
        inked++;
        // Without its sixths' own colors, hair reads as the skin it replaced.
        if (mark === 'o' || mark === 'h') tone++;
        if (layered) rgb = withSextant(rgb, bit, inks[mark === 'o' ? 1 : mark === 'h' ? 2 : 0]);
      }
      if (mask === 0) continue;
      const at = (r * cols + c) * 4;
      const underMask = options?.underneath?.get(at) ?? 0;
      // Count only newly covered sixths; retain the canopy's actual rib samples.
      let added = underMask & ~mask;
      if (layered)
        for (let bit = 0; bit < 6; bit++)
          if (added & (1 << bit)) rgb = withSextant(rgb, bit, inks[0]);
      while (added) {
        inked++;
        added &= added - 1;
      }
      mask |= underMask;
      const [cls, bits, byte] = texel(tone > inked * toneShare);
      const index = glyphIndex(sextantGlyphs[mask]!);
      if (index <= 0 || index > MAX_GLYPHS) continue;
      rememberGroundCell(out, at);
      writeCell(out, at, index, cls, bits, byte);
      if (layered) partsQueue.addCore(at, partsTexel(rgb, PartsFlag.valid));
      options?.coverage?.set(at, mask);
      any = true;
    }
  }
  if (layered) partsQueue.settleCore(out, coreMark);
  return any;
}

/**
 * Draw a bird at its real size (life/birds.ts `birdFit`, its wingspan on screen): far out the
 * theme's glyph for its pose, then a silhouette filling its cell turned to its heading on screen,
 * and closest up stamped over the cells it covers (`stampMaster`), in its species' colors.
 * Returns whether it landed on the grid.
 */
function drawBird(
  out: Uint8Array,
  grid: LifeGrid,
  agent: VisibleAgent,
  [col, row]: [number, number],
  theme: Theme,
  glyphIndex: (glyph: string) => number,
  shadow = false,
): boolean {
  const { cols, rows, toCell, cellWidth, cellHeight } = grid;
  const { species, pose } = agent.bird!;
  // Its shadow: the cells it covers, marked for the shader to darken, with no agent in them.
  const cls = shadow ? 0 : classId(lifeClassFor.bird);
  const bits = shadow ? 0 : agentBit.bird;
  const [aheadCol, aheadRow] = toCell(agent.ahead![0], agent.ahead![1]);
  const along: [number, number] = [aheadCol - col, aheadRow - row];
  const x = along[0] * cellWidth;
  const y = along[1] * cellHeight;
  const fit = birdFit((BIRD_SPECIES[species].wingspan * Math.hypot(x, y)) / cellWidth);
  if (fit === 'stamp') {
    // A quarter turn clockwise on screen, in pixels (rows run down the screen).
    const right: [number, number] = [-y / cellWidth, x / cellHeight];
    return stampMaster(
      out,
      grid,
      [col, row],
      along,
      right,
      BIRD_SPECIES[species].wingspan,
      (u, v, detail) => birdInk(species, pose, u, v, detail),
      1 / 2,
      glyphIndex,
      (tone) => [cls, bits, shadow ? LIFE_SHADOW : birdByte(species, tone)],
      undefined,
      // A bird's sixths: its body or its accent.
      shadow ? undefined : [0, 1, 1],
    );
  }
  const c = Math.floor(col);
  const r = Math.floor(row);
  if (c < 0 || r < 0 || c >= cols || r >= rows) return false;
  if (shadow) {
    const at = (r * cols + c) * 4;
    // Never over an agent (shadows are drawn first, but a stamped shadow may reach another's).
    if (out[at + 2] === 0) out[at + 3] = LIFE_SHADOW;
    return true;
  }
  let glyph: string | undefined;
  if (fit === 'cell') {
    glyph = birdGlyph(pose, headingOf(x, y));
  } else {
    // The theme's: wings spread, raised, and sitting.
    const glyphs = theme.styles[lifeClassFor.bird]?.glyphs ?? [];
    glyph = glyphs[Math.min(pose === BirdPose.perched ? 2 : pose, glyphs.length - 1)];
  }
  const index = glyph ? glyphIndex(glyph) : 0;
  if (index <= 0 || index > MAX_GLYPHS) return false;
  const at = (r * cols + c) * 4;
  rememberGroundCell(out, at);
  writeCell(out, at, index, cls, bits, birdByte(species, false, fit === 'cell'));
  return true;
}

/**
 * The flying birds' shadows (config.ts `BIRD_SHADOW`): each bird's shape, as big as it is drawn,
 * on the ground `altitude` over the tangent of the sun's altitude away from it (at most
 * `reach`), in `LIFE_SHADOW` texels the glyph shader darkens the map under (shaders/glyph.ts).
 */
function drawShadows(
  out: Uint8Array,
  grid: LifeGrid,
  agents: readonly VisibleAgent[],
  sun: Sun,
  theme: Theme,
  glyphIndex: (glyph: string) => number,
) {
  const tan = Math.tan((Math.max(sun.altitude, 1) * Math.PI) / 180);
  const meters = Math.min(BIRD_SHADOW.reach, BIRD_SHADOW.altitude / tan);
  const az = (sun.azimuth * Math.PI) / 180;
  // Away from the sun: east and north, m.
  const east = -Math.sin(az) * meters;
  const north = -Math.cos(az) * meters;
  const metersPerDegree = 111_320;
  for (const agent of agents) {
    if (!agent.bird || !agent.ahead || agent.bird.pose === BirdPose.perched) continue;
    const dLat = north / metersPerDegree;
    const dLng = east / (metersPerDegree * Math.cos((agent.lat * Math.PI) / 180));
    const moved: VisibleAgent = {
      ...agent,
      lng: agent.lng + dLng,
      lat: agent.lat + dLat,
      ahead: [agent.ahead[0] + dLng, agent.ahead[1] + dLat],
    };
    const at = grid.toCell(moved.lng, moved.lat);
    drawBird(out, grid, moved, at, theme, glyphIndex, true);
  }
}

/**
 * Draw a dog (life/dogs.ts) or cat (life/cats.ts) at its real size, like a bird: in one cell
 * turned to its heading on screen and stepping with `flap`, and closest up stamped over the
 * cells it covers, in its coat's paint (the people's class, `personPigment`; its nose and ears
 * the darker ink). Returns whether it landed on the grid.
 */
function drawPet(
  out: Uint8Array,
  grid: LifeGrid,
  agent: VisibleAgent,
  [col, row]: [number, number],
  glyphIndex: (glyph: string) => number,
): boolean {
  const { cols, rows, toCell, cellWidth, cellHeight } = grid;
  const cls = classId(lifeClassFor.dog);
  const bits = agentBit.dog;
  const paint = agent.paint ?? PAINT_NONE;
  const catFrame = Math.min(3, agent.flap);
  const dogFrame = agent.flap === 2 ? 2 : agent.flap === 1 ? 1 : 0;
  const art =
    agent.kind === 'cat'
      ? {
          size: CAT_LENGTH_M,
          ink: (u: number, v: number, detail: number) => catInk(catFrame, u, v, detail),
          glyph: (heading: Heading) => catGlyph(catFrame, heading),
        }
      : {
          size: DOG_LENGTH_M,
          ink: (u: number, v: number, detail: number) => dogInk(dogFrame, u, v, detail),
          glyph: (heading: Heading) => dogGlyph(dogFrame, heading),
        };
  const [aheadCol, aheadRow] = toCell(agent.ahead![0], agent.ahead![1]);
  const along: [number, number] = [aheadCol - col, aheadRow - row];
  const x = along[0] * cellWidth;
  const y = along[1] * cellHeight;
  if (dogFit((art.size * Math.hypot(x, y)) / cellWidth) === 'stamp') {
    const right: [number, number] = [-y / cellWidth, x / cellHeight];
    return stampMaster(
      out,
      grid,
      [col, row],
      along,
      right,
      art.size,
      art.ink,
      1 / 2,
      glyphIndex,
      (tone) => [cls, bits, personByte(paint, tone ? PersonPart.rib : PersonPart.canopy)],
      undefined,
      [PersonPart.canopy, PersonPart.rib, PersonPart.rib],
    );
  }
  const c = Math.floor(col);
  const r = Math.floor(row);
  if (c < 0 || r < 0 || c >= cols || r >= rows) return false;
  const index = glyphIndex(art.glyph(headingOf(x, y)));
  if (index <= 0 || index > MAX_GLYPHS) return false;
  const at = (r * cols + c) * 4;
  rememberGroundCell(out, at);
  // Drawn like a canopy: the full ink its paint, the tone ink darker (shaders/glyph.ts).
  writeCell(out, at, index, cls, bits, personByte(paint, PersonPart.canopy));
  return true;
}

/**
 * Draw a vehicle from its plan: every cell whose center falls inside its footprint, which is
 * centered on `center` with `along` and `across` the screen vectors (in cells) of a meter
 * forward and a meter to the right. Returns whether any cell landed on the grid.
 *
 * With the part layer (life/parts-layer.ts), those same cells hold the agent, but each shows only
 * the sixths of it inside the true footprint, each sixth its own part. Cells whose center misses
 * but whose edge is reached become soft cells, drawn after every agent is admitted, wherever no
 * agent stands. What the agent occupies, and so what it collides with, doesn't change.
 */
function stamp(
  out: Uint8Array,
  grid: LifeGrid,
  center: [number, number],
  along: [number, number],
  across: [number, number],
  spec: VehicleSpec,
  texel: (part: VehiclePart) => [number, number, number, number],
  indicator?: { sides: readonly TurnSide[]; glyph: number },
  beacon?: Beacon & { glyph: number },
  brake = false,
): boolean {
  const { cols, rows } = grid;
  const [ax, ay] = along;
  const [sx, sy] = across;
  const det = ax * sy - ay * sx;
  if (Math.abs(det) < 1e-9) return false;
  const length = spec.length;
  // At least a cell wide, so thin vehicles don't break up into gaps.
  const width = Math.max(spec.width, 1 / Math.max(1e-9, Math.hypot(sx, sy)));
  const hl = length / 2;
  const hw = width / 2;
  const [cx, cy] = center;
  const extentX = Math.abs(ax) * hl + Math.abs(sx) * hw;
  const extentY = Math.abs(ay) * hl + Math.abs(sy) * hw;
  const c0 = Math.max(0, Math.floor(cx - extentX));
  const c1 = Math.min(cols - 1, Math.floor(cx + extentX));
  const r0 = Math.max(0, Math.floor(cy - extentY));
  const r1 = Math.min(rows - 1, Math.floor(cy + extentY));
  if (c1 < c0 || r1 < r0 || (c1 - c0 + 1) * (r1 - r0 + 1) > MAX_STAMP_CELLS) return false;
  let any = false;
  const sextants = layerSextants;
  // Every sixth of the agent shares its class, kind bits, paint and whether it is parked.
  const [, layerCls, layerBits, bodyByte] = sextants ? texel(VehiclePart.body) : NO_TEXEL;
  const trueHw = spec.width / 2;
  const coreMark = partsQueue.coreCount;
  // Which cells it holds always follows the coarse plan; what they show may be finer.
  const shownPlan = sextants
    ? (fineplanFor(spec, drawingLook, Math.hypot(2 * ax, 3 * ay), Math.hypot(2 * sx, 3 * sy)) ??
      spec.plan)
    : spec.plan;
  const flags = PartsFlag.valid | (brake ? PartsFlag.brake : 0);
  // The sun's direction in the vehicle's own frame, on screen, where a meter is square.
  let sunForward = 0;
  let sunRight = 0;
  let shadeEdge = -Infinity;
  if (sextants && bodySun) {
    const az = (bodySun.azimuth * Math.PI) / 180;
    const toSunX = Math.sin(az);
    const toSunY = -Math.cos(az);
    const { cellWidth: w, cellHeight: h } = grid;
    const alongPx = Math.hypot(ax * w, ay * h) || 1;
    const acrossPx = Math.hypot(sx * w, sy * h) || 1;
    sunForward = (toSunX * ax * w + toSunY * ay * h) / alongPx;
    sunRight = (toSunX * sx * w + toSunY * sy * h) / acrossPx;
    const height = Math.sin((bodySun.altitude * Math.PI) / 180);
    shadeEdge = -(BODY_LIGHT.edgeLow + (BODY_LIGHT.edgeHigh - BODY_LIGHT.edgeLow) * height);
  }
  const barCells: { at: number; forward: number; right: number }[] | undefined = beacon
    ? []
    : undefined;
  // Nearest existing cells to front/rear corners: never enlarge the vehicle's footprint.
  const lamps = indicator
    ? indicator.sides.flatMap((side) => [
        {
          at: -1,
          score: Infinity,
          forward: -length * 0.4,
          side,
          right: (side === 'left' ? -1 : 1) * spec.width * 0.4,
        },
        {
          at: -1,
          score: Infinity,
          forward: length * 0.4,
          side,
          right: (side === 'left' ? -1 : 1) * spec.width * 0.4,
        },
      ])
    : undefined;
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      // The cell's center in meters forward and to the right of the vehicle's center.
      const px = c + 0.5 - cx;
      const py = r + 0.5 - cy;
      const forward = (px * sy - py * sx) / det;
      const right = (ax * py - ay * px) / det;
      const inside = Math.abs(forward) < hl && Math.abs(right) < hw;
      const part = inside ? planPart(spec, forward / length + 0.5, right / width + 0.5) : null;
      if (part === null && !sextants) continue;
      let mask = 0;
      let rgb = 0;
      if (sextants) {
        for (let bit = 0; bit < 6; bit++) {
          const qx = c + ((bit & 1) + 0.5) / 2 - cx;
          const qy = r + ((bit >> 1) + 0.5) / 3 - cy;
          const sampleForward = (qx * sy - qy * sx) / det;
          const sampleRight = (ax * qy - ay * qx) / det;
          if (Math.abs(sampleForward) >= hl || Math.abs(sampleRight) >= trueHw) continue;
          const shown = planPartIn(
            shownPlan,
            sampleForward / length + 0.5,
            sampleRight / spec.width + 0.5,
          );
          if (shown === null) continue;
          mask |= 1 << bit;
          const shaded =
            litPart(shown) &&
            (sampleForward / hl) * sunForward + (sampleRight / trueHw) * sunRight < shadeEdge;
          rgb = withSextant(rgb, bit, shaded ? shown | SHADE_NIBBLE : shown);
        }
        // A thin vehicle's own cell can miss every sixth: it still shows, without a gap.
        if (part !== null && mask === 0) {
          mask = FORCED_SEXTANTS;
          for (const bit of FORCED_BITS) rgb = withSextant(rgb, bit, part);
        }
        if (mask === 0) continue;
      }
      if (part === null) {
        const glyph = sextants![mask]!;
        if (glyph <= 0 || glyph > MAX_GLYPHS) continue;
        const [low, high] = packGlyph(glyph, layerCls);
        partsQueue.addSoft(
          (r * cols + c) * 4,
          partsTexel(rgb, flags),
          (low | (high << 8) | ((layerBits | drawingFocus) << 16) | ((bodyByte & 0x8f) << 24)) >>>
            0,
          drawingOwner,
        );
        continue;
      }
      const [glyph, cls, bits, byte] = sextants
        ? [sextants[mask]!, layerCls, layerBits, (bodyByte & 0x8f) | (part << 4)]
        : texel(part);
      if (glyph <= 0 || glyph > MAX_GLYPHS) continue;
      const at = (r * cols + c) * 4;
      rememberGroundCell(out, at);
      writeCell(out, at, glyph, cls, bits, byte);
      if (sextants) partsQueue.addCore(at, partsTexel(rgb, flags));
      barCells?.push({ at, forward, right });
      if (lamps)
        for (const lamp of lamps) {
          if (lamp.side === 'left' ? right >= 0 : right <= 0) continue;
          // Keep front and rear lamps on their own half, even when viewport clipping hides one.
          if (forward * lamp.forward <= 0) continue;
          const score = (forward - lamp.forward) ** 2 + (right - lamp.right) ** 2;
          if (score < lamp.score) {
            lamp.at = at;
            lamp.score = score;
          }
        }
      any = true;
    }
  }
  if (lamps && indicator && indicator.glyph > 0 && indicator.glyph <= MAX_GLYPHS)
    for (const lamp of lamps) {
      if (lamp.at < 0) continue;
      const cls = out[lamp.at + 1]! & 63;
      // With sextants the lamp keeps the cell's own edge, so it can't widen the vehicle.
      if (!sextants) [out[lamp.at], out[lamp.at + 1]] = packGlyph(indicator.glyph, cls);
      out[lamp.at + 2] = out[lamp.at + 2]! | TURN_SIGNAL_BIT;
    }
  if (beacon && barCells?.length && beacon.glyph > 0 && beacon.glyph <= MAX_GLYPHS) {
    const available = barCells.filter((cell) => !(out[cell.at + 2]! & TURN_SIGNAL_BIT));
    const selected: number[] = [];
    for (const half of [0, 1] as const) {
      const candidates = available.filter(
        (cell) => available.length === 1 || !selected.includes(cell.at),
      );
      const right = (half === 0 ? -1 : 1) * spec.width * 0.25;
      candidates.sort(
        (a, b) =>
          (a.forward - length * 0.1) ** 2 +
            (a.right - right) ** 2 -
            ((b.forward - length * 0.1) ** 2 + (b.right - right) ** 2) || a.at - b.at,
      );
      if (candidates[0]) selected.push(candidates[0].at);
    }
    const at = selected[beacon.half] ?? selected[0];
    if (at !== undefined) {
      [out[at], out[at + 1]] = packGlyph(beacon.glyph, out[at + 1]! & 63);
      out[at + 2] = out[at + 2]! | BEACON_BIT;
      out[at + 3] = (out[at + 3]! & ~3) | beacon.colors[beacon.half];
    }
  }
  if (sextants) {
    partsQueue.settleCore(out, coreMark);
    if (
      any &&
      bodySun &&
      Math.hypot(ax, (ay * grid.cellHeight) / grid.cellWidth) >= GROUND_SHADOW.vehicleCellsPerMeter
    )
      partsQueue.addShadow(cx, cy, ax, ay, sx, sy, hl, trueHw, spec.height);
  }
  return any;
}

/**
 * Draw a line (a rope or a pole) over the water, one cell thick: one cell per step along its
 * longer axis on the grid. A cell takes `─` or `│` where the line runs straight on to the next
 * cell, and `╱` or `╲` where it steps across a row and a column at once, so a slanted line reads
 * as a staircase rather than a band. Cells are painted in turn from its `paints`, and its tip
 * glyph goes in the last cell. A line shorter than a cell on screen, or one that stays within a
 * single cell, isn't drawn. Returns
 * whether any cell landed on the grid.
 */
function drawLine(
  out: Uint8Array,
  grid: LifeGrid,
  line: LifeLineShape,
  glyphIndex: (glyph: string) => number,
): boolean {
  const { cols, rows, toCell } = grid;
  const points = line.points.map(([lng, lat]) => toCell(lng, lat));
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  }
  if (total < 1 && !line.short) return false;
  // The cells it passes through, one per step along each stretch's longer axis.
  const path: [number, number][] = [];
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(bx - ax), Math.abs(by - ay))));
    for (let k = i === 1 ? 0 : 1; k <= steps; k++) {
      const cell: [number, number] = [
        Math.floor(ax + ((bx - ax) * k) / steps),
        Math.floor(ay + ((by - ay) * k) / steps),
      ];
      const last = path.at(-1);
      if (!last || last[0] !== cell[0] || last[1] !== cell[1]) path.push(cell);
    }
  }
  // A cell long, yet within one cell: no step to turn its glyph by.
  if (path.length < 2 && !line.short) return false;
  const cls = classId(line.layer?.cls ?? lifeClassFor.boat);
  const bit = line.layer?.bit ?? CellBit.boat;
  const [fx, fy] = points[0]!;
  const [tx, ty] = points[points.length - 1]!;
  const seen = new Set<number>();
  const marks: { at: number; glyph: number }[] = [];
  path.forEach(([c, r], k) => {
    if (c < 0 || r < 0 || c >= cols || r >= rows) return;
    const at = (r * cols + c) * 4;
    if (seen.has(at)) return;
    seen.add(at);
    // The step on to the next cell (from the one before, at the end); rows count down.
    // On a line of one cell, the step is the way the whole line runs.
    const [nc, nr] =
      path[k + 1] ??
      (path[k - 1]
        ? [2 * c - path[k - 1]![0], 2 * r - path[k - 1]![1]]
        : [c + Math.sign(Math.round(tx - fx)), r + Math.sign(Math.round(ty - fy))]);
    const [dc, dr] = [nc - c, nr - r];
    marks.push({ at, glyph: glyphIndex(stepGlyph(dc, dr)) });
  });
  marks.forEach(({ at, glyph }, k) => {
    const tip = line.tip && k === marks.length - 1 ? line.tip : undefined;
    const index = tip ? glyphIndex(tip.glyph) : glyph;
    if (index <= 0 || index > MAX_GLYPHS) return;
    rememberGroundCell(out, at);
    writeCell(
      out,
      at,
      index,
      cls,
      bit,
      vehicleByte(tip?.paint ?? line.paints[k % line.paints.length]!, VehiclePart.body),
    );
  });
  return marks.length > 0;
}
