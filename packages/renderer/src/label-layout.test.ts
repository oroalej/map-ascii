import { describe, expect, it } from 'vitest';
import {
  createOverlay,
  LabelRank,
  repeatDistance,
  resetOverlay,
  type LabelCandidate,
} from './labels';
import {
  labelFitsArea,
  labelIntersectsArea,
  labelTouchesArea,
  layoutLabels,
  rotatedLabelBox,
  TAKEN_PAD,
  ROTATED_HALO_HEIGHT,
} from './label-layout';
import { screenArea, type View } from './grid';
import { labelScreenArea } from './label-candidates';
import {
  KEEP_OVERHANG,
  STREET_REPEAT,
  retentionArea,
  type LabelSlot,
  type LabelMemory,
  type PlaceStability,
} from './label-stability';

const area = { left: 0, top: 0, right: 20, bottom: 1 };
const label = (over: Partial<LabelCandidate> = {}): LabelCandidate => ({
  id: 1,
  text: 'ABCDE',
  rank: LabelRank.landmark,
  col: 0,
  row: 0,
  ...over,
});
const repeat = repeatDistance;
const remember = (id: number, slot: LabelSlot): LabelMemory =>
  new Map([[id, { slot, visible: true }]]);
const ids = (labels: readonly { label: LabelCandidate }[]) => labels.map(({ label }) => label.id);
const place = (candidates: LabelCandidate[], stability: PlaceStability = {}, at = area) =>
  layoutLabels(createOverlay(at.right, at.bottom), candidates, at, 1.8, stability, repeat);

describe('stable placement layouts', () => {
  it.each([LabelRank.landmark, LabelRank.monument])(
    'checks cross-kind repeats by the incoming rank, including reversed focus (other rank %s)',
    (rank) => {
      const at = { left: 0, top: 0, right: 100, bottom: 10 };
      for (const distance of [30, 60]) {
        const street = label({ id: 1, rank: LabelRank.roadMajor, col: 10, row: 4 });
        const other = label({ id: 2, rank, col: 10 + distance, row: 4 });
        for (const candidates of [
          [street, other],
          [other, street],
        ]) {
          const otherFirst = distance < STREET_REPEAT ? [2] : [2, 1];
          expect(ids(place(candidates, {}, at))).toEqual(
            rank < LabelRank.roadMajor ? otherFirst : [1],
          );
          expect(ids(place(candidates, { focus: [2] }, at))).toEqual(otherFirst);
          expect(ids(place(candidates, { focus: [1] }, at))).toEqual([1]);
        }
      }
    },
  );
  it.each([
    { edge: 'left', col: -5, row: 0, outsideCol: -6, outsideRow: 0, bottom: 1, slot: 2 },
    { edge: 'right', col: 24, row: 0, outsideCol: 25, outsideRow: 0, bottom: 1, slot: 3 },
    { edge: 'top', col: 10, row: -4, outsideCol: 10, outsideRow: -5, bottom: 20, slot: 0 },
    { edge: 'bottom', col: 10, row: 23, outsideCol: 10, outsideRow: 24, bottom: 20, slot: 1 },
  ] as const)('retains exactly three cells and rejects four at the $edge edge', (fixture) => {
    const at = { ...area, bottom: fixture.bottom };
    const kept = place([label(fixture)], { memory: remember(1, fixture.slot) }, at);
    expect(kept).toHaveLength(1);
    expect(kept[0]?.slot).toBe(fixture.slot);
    const box = kept[0]!.textBounds;
    const overhang =
      fixture.edge === 'left'
        ? -box.left
        : fixture.edge === 'top'
          ? -box.top
          : fixture.edge === 'right'
            ? box.left + box.width - 20
            : box.top + box.height - fixture.bottom;
    expect(overhang).toBe(3);
    expect(
      place(
        [label({ col: fixture.outsideCol, row: fixture.outsideRow })],
        {
          memory: remember(1, fixture.slot),
        },
        at,
      ),
    ).toEqual([]);
    expect(place([label(fixture)], {}, at)).toEqual([]);
  });
  it('measures the retained margin from fully visible cells during a fractional shift', () => {
    const view: View = {
      camera: { lng: 0, lat: 0, zoom: 18 },
      width: 200,
      height: 18,
      dpr: 1,
      cellDev: { w: 5, h: 9 },
      labelDev: { w: 10, h: 18 },
      detailZoom: 19,
    };
    const grid = { originCol: 0, originRow: 0, shiftX: 5, shiftY: 0 };
    const admission = screenArea(view, grid, view.labelDev);
    const screen = labelScreenArea(view, grid);
    const kept = place([label({ col: -4 })], { memory: remember(1, 2), screen }, admission);
    expect(admission.left).toBe(1);
    expect(screen.left).toBe(0.5);
    expect(kept[0]?.textBounds.left).toBe(-2);
    expect(screen.left - kept[0]!.textBounds.left).toBe(2.5);
    expect(place([label({ col: -5 })], { memory: remember(1, 2), screen }, admission)).toEqual([]);
    expect(TAKEN_PAD).toBe(KEEP_OVERHANG + 1);
  });
  it.each([false, true])(
    'keeps the visible street during repeated small pans (reversed=%s)',
    (reversed) => {
      const at = { left: 0, top: 0, right: 80, bottom: 30 };
      const memory: LabelMemory = new Map([
        [10, { slot: 0, visible: true }],
        [20, { slot: 0, visible: true }],
      ]);
      for (const shift of [-5, -3, -5, -3, -5, -3]) {
        const candidates = [10, 20].map((id, i) =>
          label({
            id,
            text: 'Elias St',
            rank: LabelRank.street,
            col: 30,
            row: 2 + i * 16 + shift,
          }),
        );
        if (reversed) candidates.reverse();
        const layouts = place(candidates, { memory, screen: at }, at);
        expect(
          ids(layouts.filter(({ textBounds }) => labelIntersectsArea(textBounds, at))),
        ).toEqual([20]);
        expect(memory.get(20)).toEqual({ slot: 0, visible: true });
        if (memory.has(10)) expect(memory.get(10)?.visible).toBe(false);
      }
    },
  );
  it('keeps the original rotated rounding at negative and near-integer edges', () => {
    for (const angle of [-Math.PI / 2, -1.1, 0, 0.3, Math.PI / 2])
      for (const aspect of [0.6, 1, 1.8, 2.5, 5])
        for (const width of [1, 5, 7, 18]) {
          const c = Math.abs(Math.cos(angle)),
            s = Math.abs(Math.sin(angle));
          const w = c * (width + 2) + s * aspect * ROTATED_HALO_HEIGHT;
          const h = (s * (width + 2)) / aspect + c * ROTATED_HALO_HEIGHT;
          for (const col of [-100, -1, 0, 100, w / 2 - 0.5, w / 2 - 0.5 + Number.EPSILON]) {
            const row = -3;
            const left = Math.floor(col + 0.5 - w / 2),
              top = Math.floor(row + 0.5 - h / 2);
            expect(rotatedLabelBox(col, row, width, angle, aspect)).toEqual({
              left,
              top,
              width: Math.ceil(col + 0.5 + w / 2) - left,
              height: Math.ceil(row + 0.5 + h / 2) - top,
            });
          }
        }
  });
  it('keeps the existing winner ahead of a new equal-rank duplicate', () => {
    const memory: LabelMemory = new Map();
    place([label({ id: 5 })], { memory });
    expect(ids(place([label(), label({ id: 5 })], { memory }))).toEqual([5]);
    expect(ids(place([label(), label({ id: 5 })]))).toEqual([1]);
  });
  it('places a new higher rank before a retained lower rank', () => {
    const memory: LabelMemory = remember(5, 2);
    const placed = place(
      [label({ id: 5, text: 'FGHIJ', rank: LabelRank.street }), label({ rank: LabelRank.city })],
      { memory },
    );
    expect(placed[0]?.label.id).toBe(1);
    expect(placed[0]?.slot).toBe(2);
    expect(memory.get(5)?.slot).not.toBe(2);
  });
  it('keeps its above slot after the below blocker is removed', () => {
    const memory: LabelMemory = new Map();
    const target = label({ col: 10, row: 1 }),
      blocker = label({ id: 2, text: 'Block', rank: 0, col: 10, row: 1 });
    const roomy = { ...area, bottom: 3 };
    const first = place([target, blocker], { memory }, roomy);
    expect(first.find(({ label }) => label.id === 1)?.slot).toBe(1);
    expect(place([target], { memory }, roomy)[0]?.slot).toBe(1);
    expect(place([target], {}, roomy)[0]?.slot).toBe(0);
  });
  it('retains text two cells past the edge and drops it beyond the overhang', () => {
    const memory: LabelMemory = new Map();
    const starting = label({ col: -2 });
    expect(place([starting], { memory })[0]?.slot).toBe(2);
    const panned = { ...starting, col: -4 };
    expect(place([panned], { memory })[0]?.slot).toBe(2);
    expect(place([panned])).toEqual([]);
    const target = label({ col: 15, text: 'ABCDE' });
    expect(place([target], { memory: remember(1, 2) })[0]?.slot).toBe(2);
    expect(place([target]).some(({ slot }) => slot === 2)).toBe(false);
    // Put every slot beyond the right edge, including the left fallback.
    const outside = label({ col: area.right + KEEP_OVERHANG + 1 + 6 });
    expect(place([outside], { memory: remember(1, 2) })).toEqual([]);
  });
  it('uses strict admission for new text and expanded admission for retained text', () => {
    const onlyRight = label({ col: -4 });
    expect(labelFitsArea(onlyRight, area)).toBe(false);
    expect(labelFitsArea(onlyRight, retentionArea(area), 1.8)).toBe(true);
  });
  it('puts a focused landmark ahead of a city, and selection ahead of hover', () => {
    const landmark = label({ id: 5 }),
      city = label({ rank: LabelRank.city });
    expect(ids(place([city, landmark], { focus: [5] }))).toEqual([5]);
    expect(ids(place([city, landmark], { focus: [1, 5] }))).toEqual([1]);
  });
  it('repeats streets by pixel distance and keeps a remembered duplicate', () => {
    const a = label({ rank: LabelRank.street, col: 10, row: 3 }),
      b = { ...a, id: 2, col: 30 };
    const roomy = { left: 0, top: 0, right: 80, bottom: 40 };
    expect(ids(place([a, b], {}, roomy))).toEqual([1]);
    expect(ids(place([a, { ...b, col: a.col + STREET_REPEAT }], {}, roomy))).toEqual([1, 2]);
    expect(ids(place([a, { ...b, col: a.col, row: 29 }], {}, roomy))).toEqual([1, 2]);
    expect(ids(place([a, b], { memory: remember(2, 0) }, roomy))).toEqual([2]);
    expect(
      ids(
        place(
          [
            { ...a, rank: LabelRank.landmark },
            { ...b, col: 70, rank: LabelRank.landmark },
          ],
          {},
          roomy,
        ),
      ),
    ).toEqual([1]);
  });
  it('refills exactly the accepted ids and slots and clears stale memory', () => {
    const memory: LabelMemory = remember(99, 1);
    const street = label({
      mode: 'rotated',
      col: 10,
      row: 5,
      rank: LabelRank.street,
      runCells: 20,
    });
    place([street], { memory }, { ...area, bottom: 10 });
    expect([...memory]).toEqual([[1, { slot: -1, visible: true }]]);
    place([], { memory });
    expect(memory.size).toBe(0);
  });
  it('restores rotation when the run starts fitting', () => {
    const overlay = createOverlay(60, 30),
      memory: LabelMemory = new Map();
    const street = label({
      col: 30,
      row: 15,
      mode: 'rotated',
      rank: LabelRank.street,
      runCells: 2,
    });
    const at = { left: 0, top: 0, right: 60, bottom: 30 };
    expect(layoutLabels(overlay, [street], at, 1.8, { memory }, repeat)).toEqual([]);
    expect(layoutLabels(overlay, [street], at, 1.8, { memory, focus: [1] }, repeat)[0]?.slot).toBe(
      0,
    );
    resetOverlay(overlay);
    expect(
      layoutLabels(overlay, [{ ...street, runCells: 20 }], at, 1.8, { memory }, repeat)[0]?.slot,
    ).toBe(-1);
    resetOverlay(overlay);
    expect(layoutLabels(overlay, [{ ...street, runCells: 20 }], at, 1.8, {}, repeat)[0]?.slot).toBe(
      -1,
    );
  });
  it('reserves complete halos while reporting text that intersects the physical screen', () => {
    const kept = place([label({ col: 0, row: -2 })], { memory: remember(1, 0) })[0]!;
    expect(kept).toBeDefined();
    expect(labelIntersectsArea(kept.textBounds, area)).toBe(false);
    expect(labelIntersectsArea({ ...kept.textBounds, top: -0.5 }, area)).toBe(true);
  });
  it('restores rotation after edge entry and after a collision blocker disappears', () => {
    const roomy = { left: 0, top: 0, right: 60, bottom: 30 };
    const street = label({
      col: -2,
      row: 15,
      mode: 'rotated',
      rank: LabelRank.street,
      runCells: 20,
    });
    const memory: LabelMemory = new Map();
    expect(place([street], { memory }, roomy)).toEqual([]);
    expect(place([{ ...street, col: 30 }], { memory }, roomy)[0]?.slot).toBe(-1);
    memory.clear();
    const centered = { ...street, col: 30 };
    const blocker = label({ id: 2, text: 'Block', col: 30, row: 13, rank: LabelRank.city });
    expect(ids(place([centered, blocker], { memory }, roomy))).toEqual([2]);
    expect(place([centered], { memory }, roomy)[0]?.slot).toBe(-1);
  });
  it('leaves the ground on either side of a slanted name to others', () => {
    const roomy = { left: 0, top: 0, right: 60, bottom: 30 };
    const street = label({
      text: 'A street that is long',
      col: 30,
      row: 15,
      mode: 'rotated',
      angle: 1,
      rank: LabelRank.street,
    });
    const at = (col: number, row: number) =>
      ids(place([street, label({ id: 2, rank: LabelRank.streetMinor, col, row })], {}, roomy));
    const { box } = place([street], {}, roomy)[0]!;
    const corner = [box.left + box.width - 3, box.top] as const;
    expect(at(...corner)).toEqual([1, 2]);
    expect(place([street, label({ id: 2, col: 30, row: 14 })], {}, roomy)).toHaveLength(1);
  });
  it('reads but does not replace durable memory during temporary focus placement', () => {
    const memory: LabelMemory = new Map();
    const candidates = [label(), label({ id: 5, text: 'FGHIJ' })];
    const before = place(candidates, { memory });
    const snapshot = [...memory];
    const focused = place(candidates, { memory, focus: [5], commitMemory: false });
    expect(focused[0]?.label.id).toBe(5);
    expect([...memory]).toEqual(snapshot);
    expect(place(candidates, { memory, commitMemory: false })).toEqual(before);
    place([], { memory, commitMemory: false });
    expect([...memory]).toEqual(snapshot);
  });
  it.each([LabelRank.street, LabelRank.landmark])(
    'ignores wholly offscreen repeat owners at rank %s',
    (rank) => {
      const roomy = { left: 0, top: 0, right: 80, bottom: 20 };
      for (const mode of ['beside', 'rotated'] as const) {
        const ghost = label({ col: 10, row: -2, rank, mode, runCells: 20 });
        const visible = { ...ghost, id: 2, col: 30, row: 5 };
        const memory: LabelMemory = remember(1, mode === 'rotated' ? -1 : 0);
        const placed = place([ghost, visible], { memory }, roomy);
        expect(ids(placed)).toEqual([1, 2]);
        expect(
          ids(placed.filter(({ textBounds }) => labelIntersectsArea(textBounds, roomy))),
        ).toEqual([2]);
        expect(memory.has(1)).toBe(true);
      }
    },
  );
  it('lets partially visible text claim a name using fractional screen bounds', () => {
    const admission = { left: 0, top: 1, right: 80, bottom: 20 };
    const screen = { ...admission, top: 0.5 };
    const first = label({ col: 10, row: -1 });
    const second = { ...first, id: 2, col: 30, row: 5 };
    expect(ids(place([first, second], { memory: remember(1, 0), screen }, admission))).toEqual([1]);
    expect(ids(place([first, second], { memory: remember(1, 0) }, admission))).toEqual([1, 2]);
  });
  it('checks fallback visibility when a remembered rotated slot no longer fits its run', () => {
    const street = label({ col: 10, mode: 'rotated', runCells: 2 });
    expect(labelTouchesArea(street, area, area, 1.8, -1)).toBe(true);
  });
  it('matches cell and box collision lookup outside the padded grid', () => {
    const candidates = Array.from({ length: 200 }, (_, id) =>
      label({
        id,
        text: `Name ${id}`,
        col: (id % 28) - 4,
        row: (id % 9) - 2,
        mode: id % 4 === 0 ? 'rotated' : 'beside',
        angle: (id % 5) * 0.2,
        runCells: 20,
      }),
    );
    const memory: LabelMemory = new Map(
      candidates.map(({ id }) => [id, { slot: 0, visible: true }]),
    );
    const padded = createOverlay(20, 6),
      byBoxes = { ...createOverlay(20, 6), takenCells: undefined };
    const at = { ...area, bottom: 6 };
    const a = layoutLabels(
      padded,
      candidates,
      at,
      1.8,
      { memory: new Map(memory), focus: [7, 19] },
      repeat,
    );
    const b = layoutLabels(
      byBoxes,
      candidates,
      at,
      1.8,
      { memory: new Map(memory), focus: [7, 19] },
      repeat,
    );
    expect(ids(a)).toEqual(ids(b));
    expect(padded.taken).toEqual(byBoxes.taken);
    expect(a.length).toBeGreaterThan(1);
    for (const layouts of [a, b]) {
      for (let i = 0; i < layouts.length; i++)
        for (const other of layouts.slice(i + 1)) {
          const box = layouts[i]!.collision,
            next = other.collision;
          expect(
            box.left < next.left + next.width &&
              next.left < box.left + box.width &&
              box.top < next.top + next.height &&
              next.top < box.top + box.height,
          ).toBe(false);
        }
    }
  });
});
