import type { SeasonalBuntingRunRecord, SeasonalRecord } from './seasons';
import { z } from 'zod';
import {
  CARNIVAL_RIDES,
  CARNIVAL_STYLES,
  type CarnivalComponent,
  type CarnivalRide,
} from './seasonal-record';
import { MercatorPosition as point, OsmId as feature, OsmWayId as way } from './schema-primitives';

const carnival = {
  style: z.enum(CARNIVAL_STYLES),
  at: point,
  size_m: z.tuple([z.number().min(3).max(120), z.number().min(3).max(120)]),
  angle_deg: z.number().min(-180).max(180),
};
const validCarnival = (v: Omit<CarnivalComponent, 'id'>) =>
  (v.style === 'midway' || v.size_m.every((n) => n <= 30)) &&
  (v.style !== 'carousel' || v.size_m[0] === v.size_m[1]);
export const CarnivalComponentSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z][a-z0-9-]*$/),
    ...carnival,
  })
  .refine(
    validCarnival,
    'rides are at most 30 m; carousel footprints must be circular',
  ) satisfies z.ZodType<CarnivalComponent>;
export const CarnivalRideSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  ...carnival,
  style: z.enum(CARNIVAL_RIDES),
  size_m: z.tuple([z.number().min(3).max(30), z.number().min(3).max(30)]),
}) satisfies z.ZodType<CarnivalRide>;
export const BuntingCorridorSchema = z
  .strictObject({
    id: z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/),
    ways: z
      .array(way)
      .min(1)
      .max(100)
      .refine((v) => new Set(v).size === v.length, 'duplicate ways'),
    from: feature.optional(),
    to: feature.optional(),
    spacing_m: z.number().min(3).max(80),
    style: z.literal('red-yellow-rectangles'),
  })
  .refine((v) => !v.from || v.from !== v.to, 'endpoints must differ');
export const SeasonalBuntingRecordSchema = z
  .strictObject({
    version: z.literal(1),
    kind: z.literal('bunting'),
    id: z.string().min(1),
    season: z.string().min(1),
    corridor: z.string().min(1),
    road: way,
    from: point,
    to: point,
    segment: z.tuple([point, point]),
    seed: z.int().min(0).max(0xffffffff),
  })
  .refine((v) => v.from[0] !== v.to[0] || v.from[1] !== v.to[1], 'empty span')
  .refine(
    (v) => v.segment[0][0] !== v.segment[1][0] || v.segment[0][1] !== v.segment[1][1],
    'empty source segment',
  );
export const SeasonalBuntingRunSchema = z
  .strictObject({
    version: z.literal(1),
    kind: z.literal('bunting-run'),
    id: z.string().min(1),
    season: z.string().min(1),
    corridor: z.string().min(1),
    road: way,
    segment: z.tuple([point, point]),
    start_m: z.number().min(0).max(80),
    spacing_m: z.number().min(3).max(80),
    count: z.int().min(1).max(10000),
    reach_m: z.number().min(0.5).max(40),
    seed: z.int().min(0).max(0xffffffff),
  })
  .refine(
    (v) => v.segment[0][0] !== v.segment[1][0] || v.segment[0][1] !== v.segment[1][1],
    'empty source segment',
  ) satisfies z.ZodType<SeasonalBuntingRunRecord>;

const installation = {
  version: z.literal(1),
  id: z.string().min(1),
  season: z.string().min(1),
  installation: z.string().min(1),
  anchor: feature,
  seed: z.int().min(0).max(0xffffffff),
};
export const SeasonalRecordSchema = z.union([
  SeasonalBuntingRecordSchema,
  z
    .strictObject({
      ...installation,
      kind: z.literal('access-path'),
      style: z.enum(['walkway', 'driveway', 'parking']),
      from: point,
      to: point,
      width_m: z.number().min(1).max(12),
    })
    .refine((v) => v.from[0] !== v.to[0] || v.from[1] !== v.to[1], 'empty access segment')
    .refine((v) => v.style !== 'parking' || v.width_m >= 5.5, 'parking requires bays and access'),
  z
    .strictObject({ ...installation, kind: z.literal('carnival'), ...carnival })
    .refine(validCarnival, 'invalid carnival footprint'),
  z.strictObject({
    ...installation,
    kind: z.enum(['christmas-tree', 'decorated-canopy']),
    at: point,
    radius_m: z.number().min(0.5).max(20),
  }),
  z
    .strictObject({
      ...installation,
      kind: z.literal('light-string'),
      from: point,
      to: point,
      mount: z.enum(['building', 'canopy']).optional(),
      bulb_spacing_m: z.number().min(0.3).max(3).optional(),
      palette: z.enum(['warm', 'christmas']).optional(),
    })
    .refine((v) => v.from[0] !== v.to[0] || v.from[1] !== v.to[1], 'empty light string'),
]) satisfies z.ZodType<SeasonalRecord>;
/** What the seasonal tile layer carries: any seasonal record, or a bunting run. */
export const SeasonalTileRecordSchema = z.union([SeasonalRecordSchema, SeasonalBuntingRunSchema]);
