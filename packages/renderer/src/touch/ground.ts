/** What lies where the visitor clicked, read back from the cells' own classes and features. */
import type { FeatureInfo } from '../raster/geometry';
import { classId, roofClasses, type RenderClass } from '../classes';
import { SUB } from '../glyphs/select';
import type { CellTargets } from '../gpu';
import { featureIndex, unpackId } from '../raster/tile-space';
import type { Readback } from '../readback';

/** What answers a click by itself, whoever may be around. */
export type GroundKind = 'crown' | 'water' | 'grass' | 'building';

const KINDS: Record<GroundKind, readonly RenderClass[]> = {
  crown: ['tree_crown', 'tree', 'trees'],
  water: ['water_river', 'water_stream', 'water_area', 'water_sea'],
  grass: ['grass', 'park', 'pitch', 'farmland', 'planting', 'shrubs'],
  building: [...roofClasses, 'building_part', 'building_woodwork'],
};
const kindOf = new Map<number, GroundKind>(
  (Object.keys(KINDS) as GroundKind[]).flatMap((kind) =>
    KINDS[kind].map((cls) => [classId(cls), kind] as const),
  ),
);

/** How far round the click the ground is read, m, and at most how many samples each way. */
export const TOUCH_REACH_M = 24;
const SAMPLES = 160;

export type TouchedGround = {
  kind: GroundKind;
  at: readonly [number, number];
  /** What is there: a tree, a stretch of water, a building or a part of one. */
  feature: FeatureInfo | null;
  /** What lies so many meters east and south of the click; undefined past what was read. */
  kindAt: (east: number, south: number) => GroundKind | undefined;
  /** The class there (classes.ts `classId`), 0 where nothing is or was read. */
  classAt: (east: number, south: number) => number;
  /** Whether the feature that was clicked is there too: for a building its parts count. */
  sameAt: (east: number, south: number) => boolean;
  /** Whether anything was read there. */
  readAt: (east: number, south: number) => boolean;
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
};

/**
 * Reads the ground round `at`. `done` is called once, in a later frame: with nothing where nothing
 * answers a click, or the read was dropped.
 */
export function readGround(
  reads: Pick<Readback, 'request'>,
  at: readonly [number, number],
  { targets: { sub }, cell, cellMeters, attachments, featureAt }: GroundFrame,
  done: (ground: TouchedGround | undefined) => void,
) {
  const perMeter = [SUB.cols / cellMeters[0], SUB.rows / cellMeters[1]] as const;
  const middle = [cell[0] * SUB.cols, cell[1] * SUB.rows] as const;
  const reach = perMeter.map((per) => Math.min(SAMPLES, Math.ceil(per * TOUCH_REACH_M)));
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
    const classAt = (east: number, south: number) => classes[texelAt(east, south)] ?? 0;
    const found = (east: number, south: number) => {
      const texel = texelAt(east, south);
      return texel < 0 ? null : featureAt(featureIndex(unpackId(ids.subarray(texel, texel + 4))));
    };
    const kindAt = (east: number, south: number) => {
      const kind = kindOf.get(classAt(east, south));
      // Without a height it is a campus or a churchyard, which is ground.
      return kind === 'building' && !found(east, south)?.height ? undefined : kind;
    };
    const kind = kindAt(0, 0);
    if (!kind) {
      done(undefined);
      return;
    }
    const idAt = (east: number, south: number) => {
      const feature = found(east, south);
      return feature?.parentId ?? feature?.id;
    };
    const feature = found(0, 0);
    const own = feature?.parentId ?? feature?.id;
    done({
      kind,
      at,
      feature,
      classAt,
      kindAt,
      sameAt: (east, south) => own !== undefined && idAt(east, south) === own,
      readAt: (east, south) => texelAt(east, south) >= 0,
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
