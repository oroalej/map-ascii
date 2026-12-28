/** What lies where the visitor clicked, read back from the cells' own classes and features. */
import type { FeatureInfo } from '../raster/geometry';
import { classId, PAINT_MASK, renderClasses, roofClasses, type RenderClass } from '../classes';
import { SUB } from '../glyphs/select';
import type { CellTargets } from '../gpu';
import { FLOOD, WADE } from '../life/flood';
import type { Meters } from '../life/sky';
import { woodsStand } from '../life/woods';
import { featureIndex, unpackId } from '../raster/tile-space';
import type { Readback } from '../readback';

/** What answers a click by itself, whoever may be around: `flood` is a street or open ground under water. */
export type GroundKind = 'crown' | 'water' | 'flood' | 'bed' | 'grass' | 'building';

const KINDS: Record<Exclude<GroundKind, 'flood'>, readonly RenderClass[]> = {
  crown: ['tree_crown', 'tree', 'trees'],
  water: ['water_river', 'water_stream', 'water_area', 'water_sea'],
  bed: ['river_bed'],
  grass: ['grass', 'park', 'pitch', 'farmland', 'planting', 'shrubs'],
  building: [...roofClasses, 'building_part', 'building_woodwork'],
};
const kindOf = new Map<number, GroundKind>(
  (Object.keys(KINDS) as (keyof typeof KINDS)[]).flatMap((kind) =>
    KINDS[kind].map((cls) => [classId(cls), kind] as const),
  ),
);

const WOODS = classId('trees');
/** So few of a wood's trees stand in what is one of its clearings. */
const CLEARED = 0.15;

/** What lies as low as a street does; everything else is a kerb higher. */
const STREETS: readonly (RenderClass | undefined)[] = ['road_major', 'road_mid', 'road_minor'];
/** Whether water that stands `depth` deep on a street covers this ground too: fields hold their own. */
const floods = (kind: GroundKind | undefined, cls: RenderClass | undefined, depth: number) =>
  (!kind || (kind === 'grass' && cls !== 'farmland')) &&
  depth - (STREETS.includes(cls) ? 0 : FLOOD.kerb) > WADE.wet;

/** How far round the click the ground is read, m, and at most how many samples each way. */
export const TOUCH_REACH_M = 24;
const SAMPLES = 160;

/** What lies so many meters east and south of the middle of what was read. */
export type Patch = {
  /** Undefined past what was read, as is the class. */
  kindAt: (east: number, south: number) => GroundKind | undefined;
  classAt: (east: number, south: number) => RenderClass | undefined;
  featureAt: (east: number, south: number) => FeatureInfo | null;
  /** Whether anything was read there. */
  readAt: (east: number, south: number) => boolean;
  /**
   * The paint of the pitched roof there, and how far across from its ridge it is, -1 to 1: the one side
   * or the other of it.
   */
  slopeAt?: (east: number, south: number) => { paint: number; across: number } | undefined;
};
export type TouchedGround = Pick<Patch, 'kindAt' | 'classAt' | 'readAt'> & {
  kind: GroundKind;
  at: readonly [number, number];
  /** What is there: a tree, a stretch of water, a building or a part of one. */
  feature: FeatureInfo | null;
  /** What tells it from others of its kind where no feature does. */
  name?: string;
  /** Whether the feature that was clicked is there too: for a building its parts count. */
  sameAt: (east: number, south: number) => boolean;
};

export type GroundFrame = {
  targets: Pick<CellTargets, 'sub'>;
  /** The click on the grid, in fractional cells. */
  cell: readonly [number, number];
  /** Ground meters across and down a cell. */
  cellMeters: readonly [number, number];
  /** Of the class and the feature index attachments. */
  attachments: readonly [number, number];
  featureAt: (index: number) => FeatureInfo | null;
  /** Where the click is on the ground, m, as the woods lie by it (life/woods.ts). */
  meters: Meters;
  /** How deep the flood stands on a street there, m. */
  flooded?: number;
};

/**
 * Reads the ground `reachM` meters each way across and down from `at`, up to `most` samples. `done`
 * is called once, in a later frame: with nothing if it is not in view, or the read was dropped.
 */
export function readPatch(
  reads: Pick<Readback, 'request'>,
  at: readonly [number, number],
  { targets: { sub }, cell, cellMeters, attachments, featureAt: featureOf, meters }: GroundFrame,
  reachM: readonly [number, number],
  done: (patch: Patch | undefined) => void,
  most = SAMPLES,
) {
  const perMeter = [SUB.cols / cellMeters[0], SUB.rows / cellMeters[1]] as const;
  const middle = [cell[0] * SUB.cols, cell[1] * SUB.rows] as const;
  const reach = perMeter.map((per, i) => Math.min(most, Math.ceil(per * reachM[i]!)));
  const [x, y] = [
    Math.max(0, Math.floor(middle[0]) - reach[0]!),
    Math.max(0, Math.floor(middle[1]) - reach[1]!),
  ];
  const width = Math.min(sub.width, Math.floor(middle[0]) + reach[0]! + 1) - x,
    height = Math.min(sub.height, Math.floor(middle[1]) + reach[1]! + 1) - y;
  if (width <= 0 || height <= 0) {
    done(undefined);
    return;
  }
  const texels: (Uint8Array | undefined)[] = [];
  let left = attachments.length;
  const settled = () => {
    if (--left) return;
    const [classes, ids] = texels;
    if (!classes || !ids) {
      done(undefined);
      return;
    }
    const texelAt = (east: number, south: number) => {
      const [col, row] = [
        Math.floor(middle[0] + east * perMeter[0]) - x,
        Math.floor(middle[1] + south * perMeter[1]) - y,
      ];
      return col < 0 || row < 0 || col >= width || row >= height ? -1 : (row * width + col) * 4;
    };
    const featureAt = (east: number, south: number) => {
      const texel = texelAt(east, south);
      return texel < 0 ? null : featureOf(featureIndex(unpackId(ids.subarray(texel, texel + 4))));
    };
    done({
      kindAt(east, south) {
        const texel = texelAt(east, south);
        const kind = kindOf.get(classes[texel] ?? 0);
        // No crown is over a wood's clearing; the bands along the creeks have none (shaders/cell.ts).
        if (classes[texel] === WOODS && !classes[texel + 1])
          return woodsStand([meters[0] + east, meters[1] + south]) < CLEARED ? 'grass' : kind;
        // Without a height it is a campus or a churchyard, which is ground.
        return kind === 'building' && !featureAt(east, south)?.height ? undefined : kind;
      },
      classAt: (east, south) => renderClasses[(classes[texelAt(east, south)] ?? 0) - 1],
      featureAt,
      readAt: (east, south) => texelAt(east, south) >= 0,
      slopeAt(east, south) {
        // As the cells keep it beside the class (glyphs/roofs.ts).
        const texel = texelAt(east, south);
        if (kindOf.get(classes[texel] ?? 0) !== 'building' || !classes[texel + 2]) return;
        const root = (classes[texel + 1]! / 255) * 2 - 1;
        return { paint: ids[texel + 3]! & PAINT_MASK, across: root * Math.abs(root) };
      },
    });
  };
  attachments.forEach((attachment, i) =>
    reads.request(
      sub.fbo,
      attachment,
      { x, y, width, height },
      (data) => (texels[i] = data),
      settled,
    ),
  );
}

/**
 * Reads the ground round a click. `done` is called once, in a later frame: with no ground where nothing
 * answers a click, or the read was dropped, and with the feature there all the same.
 */
export function readGround(
  reads: Pick<Readback, 'request'>,
  at: readonly [number, number],
  frame: GroundFrame,
  done: (ground: TouchedGround | undefined, feature: FeatureInfo | null) => void,
) {
  readPatch(reads, at, frame, [TOUCH_REACH_M, TOUCH_REACH_M], (patch) => {
    const dry = patch?.kindAt(0, 0);
    const kind = floods(dry, patch?.classAt(0, 0), frame.flooded ?? 0) ? 'flood' : dry;
    const feature = patch?.featureAt(0, 0) ?? null;
    if (!patch || !kind) {
      done(undefined, feature);
      return;
    }
    const { kindAt, classAt, featureAt, readAt } = patch;
    const idAt = (east: number, south: number) => {
      const feature = featureAt(east, south);
      return feature?.parentId ?? feature?.id;
    };
    const own = idAt(0, 0);
    const sameAt = (east: number, south: number) => own !== undefined && idAt(east, south) === own;
    done({ kind, at, feature, kindAt, classAt, sameAt, readAt }, feature);
  });
}
