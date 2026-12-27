import type { CellTargets, GL } from './gpu';
import type { Programs, ThemeResources } from './gpu-context';
import { screenArea, type Grid, type GridPlacement, type View } from './grid';
import { labelCandidate, labelScreenArea } from './label-candidates';
import { collectLabel } from './label-collection';
import { labelFitsArea, labelOverSigns, labelTouchesArea } from './label-layout';
import type { NameRules } from './label-names';
import { labelFocus, placementArea, retentionArea } from './label-stability';
import type { LabelArea, LabelCandidate } from './labels';
import {
  forgetLabelPlacement,
  labelMemory,
  labelOverlayChanged,
  labelsInView,
  overlayPass,
  transferLabelPlacement,
} from './passes';
import type { TileLabel } from './raster/geometry';

const noFocus: readonly number[] = [];
export type LabelSource = { labels: readonly TileLabel[]; zoom: number };
/**
 * How far a feature's name is seen from a place on the screen that is its own, both in canvas px, if it
 * is on something that leans (tilt.ts).
 */
export type NameLift = (
  id: number,
  at: readonly [number, number],
) => readonly [number, number] | undefined;
/** How far off, in cells, a name on a roof is left before it follows: more than rounding takes. */
const LIFT_SLACK = 0.6;

/** The labels from the last tile draw, so focus can replace only the overlay. */
export class AtlasLabels {
  /** `liftIn` is asked once an admission: undefined for a view where nothing leans. */
  constructor(
    private readonly liftIn?: (view: View) => NameLift | undefined,
    private readonly names?: NameRules,
    /** Where the billboards and such are seen, which names keep off (label-boards.ts); asked with `liftIn`. */
    private readonly signsIn?: (view: View, placement: GridPlacement) => LabelArea[],
  ) {}

  /** The ground that names keep off, in cells of the current window. */
  private clearCells: LabelArea[] = [];
  private signs: LabelArea[] = [];
  /** The selected feature, if its name waits: it shows only while selected. */
  private waitingShown = 0;

  private labels = new Map<number, TileLabel>();
  private visible: LabelCandidate[] = [];
  private targets: CellTargets | undefined;
  private labelWidth = 0;
  private labelHeight = 0;
  private candidates = new Map<number, LabelCandidate>();
  private prepared: LabelCandidate[] = [];
  /** Each label's projection into the current window (undefined: it cannot show there). */
  private copies = new Map<TileLabel, LabelCandidate | undefined>();
  /** Those on roofs that lean, where they are seen, and by how many cells each feature's are moved. */
  private lifted:
    { by: Map<number, readonly number[]>; copies: Map<TileLabel, LabelCandidate> } | undefined;
  private window:
    | {
        toCell: GridPlacement['toCell'];
        zoom: number;
        dpr: number;
        w: number;
        h: number;
      }
    | undefined;
  private windowArea = { left: 0, top: 0, right: 0, bottom: 0 };
  private sourceZooms = new Map<TileLabel, number>();
  private copyVisible = new Map<TileLabel, boolean>();
  private previous = new Map<number, TileLabel>();
  private admission = {
    area: { left: 0, top: 0, right: 0, bottom: 0 },
    retained: { left: 0, top: 0, right: 0, bottom: 0 },
    aspect: 1.8,
  };
  private screen: LabelArea = { left: 0, top: 0, right: 0, bottom: 0 };
  private placement: GridPlacement | undefined;
  private focused: readonly number[] = [];
  private observed = false;
  private observedArea = { left: 0, top: 0, right: 0, bottom: 0 };
  private inputs:
    | {
        selected: number;
        hover: number;
        originCol: number;
        originRow: number;
        shiftX: number;
        shiftY: number;
        left: number;
        top: number;
        right: number;
        bottom: number;
        zoom: number;
        width: number;
        height: number;
        dpr: number;
        w: number;
        h: number;
      }
    | undefined;

  /**
   * Prepare the labels of `sources` for `placement`'s window and admit those that fit on screen.
   * Each label's projected geometry is kept while the window stays frozen (same projection,
   * targets and label cells), so `readmit` after an in-margin pan never projects again.
   */
  collect(
    targets: CellTargets,
    view: View,
    placement: GridPlacement,
    sources: Iterable<LabelSource>,
  ): void {
    if (this.targets !== targets) {
      if (
        this.targets &&
        this.targets.labelCols === targets.labelCols &&
        this.targets.labelRows === targets.labelRows &&
        this.labelWidth === view.labelDev.w &&
        this.labelHeight === view.labelDev.h
      )
        transferLabelPlacement(this.targets, targets);
      else this.clear();
    }
    if (!this.sameWindow(targets, view, placement)) {
      this.copies.clear();
      this.window = {
        toCell: placement.toCell,
        zoom: view.camera.zoom,
        dpr: view.dpr,
        w: view.labelDev.w,
        h: view.labelDev.h,
      };
    }
    this.targets = targets;
    this.labelWidth = view.labelDev.w;
    this.labelHeight = view.labelDev.h;
    this.sourceZooms.clear();
    // Projected against the whole window: admission below decides what the screen shows.
    const area = this.windowArea;
    area.right = targets.labelCols;
    area.bottom = targets.labelRows;
    for (const { labels, zoom } of sources) {
      for (const label of labels) {
        if (!this.copies.has(label))
          this.copies.set(label, labelCandidate(label, view, placement, area, this.names));
        this.sourceZooms.set(label, Math.max(this.sourceZooms.get(label) ?? -Infinity, zoom));
      }
    }
    this.admit(targets, view, placement);
  }

  /**
   * Admit the collected labels again for an in-margin pan of the same window: screen admission,
   * copy choice, retained slots and reporting follow the new offset, from cached geometry.
   * False when the window changed, so the labels have to be collected again.
   */
  readmit(targets: CellTargets, view: View, placement: GridPlacement): boolean {
    if (this.targets !== targets || !this.sameWindow(targets, view, placement)) return false;
    this.admit(targets, view, placement);
    return true;
  }

  private sameWindow(targets: CellTargets, view: View, placement: GridPlacement): boolean {
    const window = this.window;
    return (
      this.targets === targets &&
      window?.toCell === placement.toCell &&
      window.zoom === view.camera.zoom &&
      window.dpr === view.dpr &&
      window.w === view.labelDev.w &&
      window.h === view.labelDev.h
    );
  }

  private admit(targets: CellTargets, view: View, placement: GridPlacement): void {
    this.placement = placement;
    this.observed = false;
    this.copyVisible.clear();
    this.previous.clear();
    const memory = labelMemory(targets);
    for (const [id, label] of this.labels) if (memory?.has(id)) this.previous.set(id, label);
    this.clearCells = (this.names?.clear(view.camera.zoom) ?? []).map(([w, s, e, n]) => {
      const [left, top] = placement.toCell(w, n),
        [right, bottom] = placement.toCell(e, s);
      return { left, top, right, bottom };
    });
    this.signs = this.signsIn?.(view, placement) ?? [];
    this.lift(view, placement.grid);
    this.prepareAdmission(view, placement.grid);
    this.screen = labelScreenArea(view, placement.grid);
    this.labels.clear();
    for (const label of this.sourceZooms.keys()) {
      const candidate = this.copyOf(label);
      if (this.fits(candidate, memory?.has(label.id) ?? false))
        collectLabel(
          this.labels,
          label,
          this.previous.get(label.id),
          this.onScreen,
          this.sourceZoom,
        );
    }
    this.candidates.clear();
    this.prepared.length = 0;
    for (const [id, label] of this.labels) {
      const prepared = this.copyOf(label);
      if (prepared) {
        this.candidates.set(id, prepared);
        this.prepared.push(prepared);
      }
    }
    // Layout applies its own priorities. Reporting keeps the ordinary rank/id order.
    this.prepared.sort((a, b) => a.rank - b.rank || a.id - b.id);
    this.copyVisible.clear();
    this.previous.clear();
  }

  /**
   * Moves the names on roofs that lean with them, by whole cells: as many as last time until the roof is
   * well past those, or a name would hop to and fro on the way.
   */
  private lift(view: View, { shiftX, shiftY }: Grid): void {
    const liftOf = this.liftIn?.(view);
    const last = this.lifted?.by;
    this.lifted = liftOf && { by: new Map(), copies: new Map() };
    if (!liftOf) return;
    const { w, h } = view.labelDev;
    for (const label of this.sourceZooms.keys()) {
      const copy = this.copies.get(label);
      const lift =
        copy && liftOf(label.id, [(copy.col + 0.5) * w - shiftX, (copy.row + 0.5) * h - shiftY]);
      if (!lift) continue;
      const was = last?.get(label.id);
      const by = [lift[0] / w, lift[1] / h].map((to, i) =>
        was && Math.abs(was[i]! - to) <= LIFT_SLACK ? was[i]! : Math.round(to),
      );
      this.lifted!.by.set(label.id, by);
      this.lifted!.copies.set(label, { ...copy, col: copy.col + by[0]!, row: copy.row + by[1]! });
    }
  }

  private copyOf(label: TileLabel): LabelCandidate | undefined {
    return this.lifted?.copies.get(label) ?? this.copies.get(label);
  }

  /** Forget the window's projected geometry and this pass's scratch. */
  private clearCopies(): void {
    this.copies.clear();
    this.lifted = undefined;
    this.sourceZooms.clear();
    this.copyVisible.clear();
    this.previous.clear();
    this.window = undefined;
  }

  private prepareAdmission(view: View, grid: Grid): void {
    screenArea(view, grid, view.labelDev, this.admission.area);
    retentionArea(this.admission.area, this.admission.retained);
    this.admission.aspect = view.labelDev.h / view.labelDev.w;
  }

  private fits(candidate: LabelCandidate | undefined, kept: boolean): boolean {
    return (
      candidate !== undefined &&
      labelFitsArea(
        candidate,
        placementArea(this.admission.area, this.admission.retained, kept),
        this.admission.aspect,
      )
    );
  }

  private onScreen = (label: TileLabel): boolean => {
    const known = this.copyVisible.get(label);
    if (known !== undefined) return known;
    const candidate = this.copyOf(label);
    const previous = this.targets && labelMemory(this.targets)?.get(label.id);
    const visible =
      candidate !== undefined &&
      labelTouchesArea(
        candidate,
        this.screen,
        placementArea(this.admission.area, this.admission.retained, previous !== undefined),
        this.admission.aspect,
        previous?.slot,
      ) &&
      // Another copy of it may lie beside the sign.
      !labelOverSigns(candidate, this.signs, this.admission.aspect);
    this.copyVisible.set(label, visible);
    return visible;
  };

  private sourceZoom = (label: TileLabel): number => this.sourceZooms.get(label) ?? 0;

  private focus(
    targets: CellTargets,
    view: View,
    grid: Grid,
    selected: number,
    hover: number,
  ): readonly number[] {
    if (selected <= 0 && hover <= 0) return noFocus;
    const memory = labelMemory(targets);
    this.prepareAdmission(view, grid);
    return labelFocus(selected, hover, (id) =>
      this.fits(this.candidates.get(id), memory?.has(id) ?? false),
    );
  }

  private waiting(selected: number): number {
    return this.candidates.get(selected)?.selectedVis === undefined ? 0 : selected;
  }

  /** Record misses too: an ineligible focus must not repeat geometry work every frame. */
  private observe(view: View, grid: Grid, selected: number, hover: number): boolean {
    const old = this.inputs;
    const sameView =
      old !== undefined &&
      old.originCol === grid.originCol &&
      old.originRow === grid.originRow &&
      old.zoom === view.camera.zoom &&
      old.width === view.width &&
      old.height === view.height &&
      old.dpr === view.dpr &&
      old.w === view.labelDev.w &&
      old.h === view.labelDev.h;
    const sameFocus = old?.selected === selected && old.hover === hover;
    if (
      this.observed &&
      sameView &&
      sameFocus &&
      old.shiftX === grid.shiftX &&
      old.shiftY === grid.shiftY
    )
      return false;
    const area =
      selected > 0 || hover > 0
        ? screenArea(view, grid, view.labelDev, this.observedArea)
        : undefined;
    const left = area?.left ?? 0,
      top = area?.top ?? 0,
      right = area?.right ?? 0,
      bottom = area?.bottom ?? 0;
    const changed =
      !this.observed ||
      !sameView ||
      !sameFocus ||
      old?.left !== left ||
      old.top !== top ||
      old.right !== right ||
      old.bottom !== bottom;
    const inputs = (this.inputs ??= {
      selected: 0,
      hover: 0,
      originCol: 0,
      originRow: 0,
      shiftX: 0,
      shiftY: 0,
      left: 0,
      top: 0,
      right: 0,
      bottom: 0,
      zoom: 0,
      width: 0,
      height: 0,
      dpr: 0,
      w: 0,
      h: 0,
    });
    inputs.selected = selected;
    inputs.hover = hover;
    inputs.originCol = grid.originCol;
    inputs.originRow = grid.originRow;
    inputs.shiftX = grid.shiftX;
    inputs.shiftY = grid.shiftY;
    inputs.left = left;
    inputs.top = top;
    inputs.right = right;
    inputs.bottom = bottom;
    inputs.zoom = view.camera.zoom;
    inputs.width = view.width;
    inputs.height = view.height;
    inputs.dpr = view.dpr;
    inputs.w = view.labelDev.w;
    inputs.h = view.labelDev.h;
    this.observed = true;
    return changed;
  }

  draw(
    gl: GL,
    targets: CellTargets,
    theme: ThemeResources,
    view: View,
    placement: GridPlacement,
    programs: Programs,
    selected: number,
    hover: number,
    commitMemory = true,
    focus = this.focus(targets, view, placement.grid, selected, hover),
  ): TileLabel[] {
    this.observe(view, placement.grid, selected, hover);
    overlayPass(gl, targets, theme, view, placement, this.prepared, programs, focus, commitMemory, {
      selected,
      clear: this.clearCells,
      signs: this.signs,
    });
    this.focused = focus;
    this.waitingShown = this.waiting(selected);
    return this.inView(targets, view, placement.grid);
  }

  relabel(
    gl: GL,
    targets: CellTargets,
    theme: ThemeResources,
    view: View,
    programs: Programs,
    selected: number,
    hover: number,
    grid: Grid,
  ): TileLabel[] | undefined {
    if (!this.placement || !this.observe(view, grid, selected, hover)) return;
    const focus = this.focus(targets, view, grid, selected, hover);
    // Selecting what the mouse is over leaves the focus alike, but may name a place that waits.
    if (
      this.waiting(selected) === this.waitingShown &&
      focus.length === this.focused.length &&
      focus.every((id, i) => id === this.focused[i])
    )
      return;
    const placement = { ...this.placement, grid };
    const labels = this.draw(
      gl,
      targets,
      theme,
      view,
      placement,
      programs,
      selected,
      hover,
      false,
      focus,
    );
    return labelOverlayChanged(targets) ? labels : undefined;
  }

  inView(targets: CellTargets, view: View, grid: Grid): TileLabel[] {
    const labels: TileLabel[] = [];
    for (const { id } of labelsInView(targets, view, grid, this.prepared, this.visible)) {
      const label = this.labels.get(id);
      if (label) labels.push(label);
    }
    return labels;
  }

  clear(): void {
    if (this.targets) forgetLabelPlacement(this.targets);
    this.targets = undefined;
    this.labelWidth = 0;
    this.labelHeight = 0;
    this.labels.clear();
    this.visible.length = 0;
    this.candidates.clear();
    this.prepared.length = 0;
    this.clearCopies();
    this.placement = undefined;
    this.inputs = undefined;
    this.observed = false;
    this.focused = [];
    this.waitingShown = 0;
    this.clearCells = [];
    this.signs = [];
  }
}
