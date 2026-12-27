import type {
  UtilityPole as UtilityPoleType,
  UtilitySpan as UtilitySpanType,
  UtilityRecord as UtilityRecordType,
} from './utilities';
import * as z from 'zod';
import { PEDDLER_PROPS, PEDDLER_SERVINGS, peddlerHourParts, SHOUT_SYLLABLE } from './peddlers';
import { isEmergencyData, type EmergencyData } from './emergency-network';
import { ROOF_COLORS } from './roof-colors';
import { isRunoffData, type RunoffData } from './runoff';
import type { EmergencyConfig } from './rhythm';
import { OsmId, OsmAreaId, OsmWayId, MercatorPosition } from './schema-primitives';
export { OsmId } from './schema-primitives';
import { TERMINAL_CRAFTS } from './crowds';
import { isDetailSelection, type DetailSelection } from './detail-selection';
import { SignalPosition } from './signal-layout';
import {
  CLOUD_LOOKS,
  RAIN_KINDS,
  WIND_MANNERS,
  WIND_STRENGTHS,
  CROP_STAGES,
  FIELD_PLANTS,
  STRIP_PLANTS,
  FIELD_STAGES,
  UPLAND_PLANTS,
  cropDate,
  cropDay,
  type FieldCropConfig,
  type UplandConfig,
  type GardenConfig,
  type PastureConfig,
  type HedgeConfig,
  type StripsConfig,
  type CropCalendar,
  type ClimateConfig,
  MAX_LOWLANDS,
  type OldTrees,
  type TreeSpecies,
  MOST_TREE_SPECIES,
  OLD_TREE_LOOKS,
  treeKinds,
  TREE_LOOKS,
  TREE_PLACES,
} from './climate';
import {
  FACADE_FACES,
  FACADE_GROUNDS,
  FACADE_MATERIALS,
  FACADE_SHOPS,
  FACADE_SIGN,
  FACADE_STYLES,
  MOST_FACADES,
  SHOP_FRONTS,
} from './facades';
import { BILLBOARD, MOST_BILLBOARDS, MOST_BOARD_LAMPS } from './billboards';
import { MOST_SCREENS, SCREEN } from './screens';
import {
  DEFAULT_RHYTHM,
  FLYWAY_SPECIES,
  FOLKLORE_SITE_KINDS,
  RHYTHM_DISTRICTS,
  RHYTHM_KINDS,
  SEASON_ANCHOR_KINDS,
  curveAt,
  runtimeCityLife,
  type CityLifeConfig,
  type RuntimeCityLife,
} from './rhythm';
import {
  FIREWORK_VARIANTS,
  SEASON_SHOWS,
  validMonthDay,
  epochDay,
  occurrence,
  seasonContains,
  composeSeasonInstallations,
  type FireworksConfig,
  type MonthDay,
  type NthWeekday,
  type SeasonChristmas,
  type SeasonConfig,
  type SeasonGrounds,
  type SeasonShow,
  type SeasonWindow,
  NO_SEASON,
} from './seasons';
import {
  EMOJI_SUBJECTS,
  EMOJI_MOODS,
  DRINKING_MOODS,
  EMOJI_EVENING,
  THINGS_MOODS,
  type SeasonEmojiEntry,
} from './emoji';
import {
  BuntingCorridorSchema,
  CarnivalComponentSchema,
  CarnivalRideSchema,
} from './seasonal-schema';
export {
  BuntingCorridorSchema,
  SeasonalRecordSchema,
  SeasonalBuntingRunSchema,
  SeasonalTileRecordSchema,
} from './seasonal-schema';
import { LIFE_SITE_KINDS, TRANSIT_MODES, type LifeSiteConfig } from './life-sites';
import type { MountainConfig } from './mountain';
import { ringsOverlap } from './flat-geometry';
import { isHills, type Hills } from './hills';
import { isRelief, type Relief } from './relief';
import type { OverlayCover } from './overlay-cover';
import { readQuarters, type QuartersFile } from './quarters';
import { readRoofColors, unpackRoofColors, type PackedRoofColors } from './roof-colors';
import { isSilt, type Silt } from './silt';
import { decodeLay, type LayFile } from './lay';
import { DEPOT_CRAFTS, DEPOT_THINGS, isGrounds, LOOK_LASTS, MOST_BENDS, OPEN_LOOKS, TILLED, WORKS_CRAFTS, WORKS_THINGS, YARD_CRAFTS, YARD_PAINTS, type Grounds } from './grounds'; // prettier-ignore
import { GATHERINGS, isGatheringsShape, TRACK_SURFACES, type CityGatherings, type GatheringsConfig } from './gatherings'; // prettier-ignore
import {
  artChars,
  ART_CHARACTERS,
  ATLAS_CLASSES,
  FRONTAGE_KINDS,
  CAMERA_RANGES,
  BOAT_TYPES,
  VEHICLE_TYPES,
  YEAR_RANGE,
  RoofShape,
  PROCESSION_LIMITS,
  processionActorCount,
  TODO_VERIFY,
  PROCESSION_DEFAULTS,
  PROCESSION_VEHICLES,
  CLOCK_TIME_PATTERN,
  TIME_ZONE_PATTERN,
  type TrafficMix,
} from './constants';

export const Frontage = z.enum(FRONTAGE_KINDS);
const RoofShapeSchema = z.enum(
  Object.keys(RoofShape) as [keyof typeof RoofShape, ...(keyof typeof RoofShape)[]],
);
/** Scalars retained through vector-tile clipping; all three must be supplied together. */
export const ShopAnchor = z.object({
  shop_lng: z.number().finite().min(-180).max(180),
  shop_lat: z.number().finite().min(-85.051129).max(85.051129),
  shop_radius_m: z.number().finite().positive(),
});
export type ShopAnchor = z.infer<typeof ShopAnchor>;

/** A BCP 47-style language code: "fil", "bcl", "pt-BR". */
export const LanguageCode = z
  .string()
  .regex(/^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, 'expected a language code like "fil" or "pt-BR"');

/**
 * Localized text. English is always required. With `languages` (a city's declared languages),
 * the only other keys allowed are those; without it, any valid language code passes.
 */
export function localizedText(languages?: readonly string[]) {
  const allowed = languages && new Set(languages);
  return z
    .object({ en: z.string().min(1) })
    .catchall(z.string().min(1))
    .superRefine((value, ctx) => {
      for (const key of Object.keys(value)) {
        if (key === 'en') continue;
        if (!LanguageCode.safeParse(key).success) {
          ctx.addIssue({ code: 'custom', path: [key], message: `"${key}" is not a language code` });
        } else if (allowed && !allowed.has(key)) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `language "${key}" is not declared in the city's languages`,
          });
        }
      }
    });
}

export const LocalizedText = localizedText();
export type LocalizedText = z.infer<typeof LocalizedText>;

export const Source = z.object({
  title: z.string().min(1),
  url: z.url().optional(),
  note: z.string().optional(),
});
export type Source = z.infer<typeof Source>;

export const Sources = z.array(Source).min(1, 'at least one source is required');

export const Certainty = z.enum(['exact', 'circa', 'unknown']);
export type Certainty = z.infer<typeof Certainty>;

/** Certainty for a known date; "unknown" makes no sense when a year is given. */
export const DateCertainty = z.enum(['exact', 'circa']);
export type DateCertainty = z.infer<typeof DateCertainty>;

export const Year = z.int().min(YEAR_RANGE[0]).max(YEAR_RANGE[1]);

export const Photo = z.object({
  src: z.string().min(1),
  year: Year.optional(),
  caption: z.string().optional(),
  credit: z.string().min(1),
  license: z.string().min(1),
});
export type Photo = z.infer<typeof Photo>;

/** Loose GeoJSON geometry; full validation happens in the data pipeline. */
export const GeoJsonGeometry = z.looseObject({
  type: z.enum(['Point', 'MultiPoint', 'LineString', 'MultiLineString', 'Polygon', 'MultiPolygon']),
  coordinates: z.array(z.unknown()),
});
export type GeoJsonGeometry = z.infer<typeof GeoJsonGeometry>;

const inRange = ([min, max]: readonly [number, number]) => z.number().min(min).max(max);

/** The map is always flat and north-up (SPEC.md §3), so a camera is just where and how close. */
export const CameraState = z.strictObject({
  lat: inRange(CAMERA_RANGES.lat),
  lng: inRange(CAMERA_RANGES.lng),
  zoom: inRange(CAMERA_RANGES.zoom),
});
export type CameraState = z.infer<typeof CameraState>;

/** Marks draft text that still has to be checked against sources (SPEC.md §6). */
export { TODO_VERIFY } from './constants';

/** The longest flight a tour step may ask for, in ms. */
export const MAX_TOUR_FLY_MS = 15_000;

const endAfterStart = (v: { start_year?: number | undefined; end_year?: number | undefined }) =>
  v.start_year === undefined || v.end_year === undefined || v.end_year > v.start_year;

export const LandmarkType = z.enum([
  'food',
  'church',
  'school',
  'plaza',
  'market',
  'government',
  'bridge',
  'station',
  'monument',
  'heritage',
  'other',
]);
export type LandmarkType = z.infer<typeof LandmarkType>;

export const LandmarkId = z.string().regex(/^landmark\/[a-z0-9-]+$/, 'expected landmark/<slug>');
/** OSM features and independently placed, present-day landmarks share selection behavior. */
export const SelectableFeatureId = z.union([OsmId, LandmarkId]);
export const DishId = z.string().regex(/^dish\/[a-z0-9-]+$/, 'expected dish/<slug>');

export const NameHistoryEntry = z
  .object({
    name: z.string().min(1),
    from: Year.optional(),
    to: Year.optional(),
    certainty: DateCertainty,
  })
  .refine((v) => v.from === undefined || v.to === undefined || v.to > v.from, {
    message: 'to must be greater than from',
    path: ['to'],
  });
export type NameHistoryEntry = z.infer<typeof NameHistoryEntry>;

export { ART_CHARACTERS } from './constants';

/** Colors an art piece can use; each theme defines them. */
export const ArtRole = z.enum([
  'stone',
  'wall',
  'roof',
  'wood',
  'gold',
  'glass',
  'foliage',
  'accent',
]);
export type ArtRole = z.infer<typeof ArtRole>;

/**
 * One size of an art piece. `rows` is the drawing; `colors` has the same shape, each character
 * a key into the piece's palette, or a space for the first palette role.
 */
export const ArtVariant = z
  .object({
    rows: z.array(z.string()).min(1),
    colors: z.array(z.string()).min(1),
  })
  .superRefine((v, ctx) => {
    const width = artChars(v.rows[0]!).length;
    if (width === 0) ctx.addIssue({ code: 'custom', path: ['rows', 0], message: 'empty row' });
    v.rows.forEach((row, i) => {
      if (artChars(row).length !== width) {
        ctx.addIssue({ code: 'custom', path: ['rows', i], message: `row is not ${width} wide` });
      }
      const bad = artChars(row).filter((c) => !ART_CHARACTERS.has(c));
      if (bad.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['rows', i],
          message: `characters not allowed in art: ${[...new Set(bad)].join(' ')}`,
        });
      }
    });
    if (v.colors.length !== v.rows.length) {
      ctx.addIssue({
        code: 'custom',
        path: ['colors'],
        message: 'colors must have one row per row',
      });
    }
    v.colors.forEach((row, i) => {
      if (artChars(row).length !== width) {
        ctx.addIssue({ code: 'custom', path: ['colors', i], message: `row is not ${width} wide` });
      }
    });
  });
export type ArtVariant = z.infer<typeof ArtVariant>;

/** One plan-view part of a landmark (see `LandmarkPlan`). */
export const PlanPart = z.object({
  kind: z.enum(['dome', 'cupola', 'belfry', 'tower', 'tier', 'pedestal']),
  shape: z.enum(['circle', 'hexagon', 'square']),
  /** Width across, in meters. */
  size_m: z.number().positive().max(200),
  height_m: z.number().positive().max(255),
  /**
   * Area features: `along` runs from the back (-1) to the front (+1) of the footprint's long
   * axis; `across` from the left (-1) to the right (+1) edge of the footprint at that point, as
   * seen by someone looking at the front.
   */
  at: z.object({ along: z.number().min(-1).max(1), across: z.number().min(-1).max(1) }).optional(),
  /** Point features: meters east and north of the point. */
  offset_m: z.tuple([z.number(), z.number()]).optional(),
});
export type PlanPart = z.infer<typeof PlanPart>;

/** A position as `[lng, lat]`, GeoJSON order. */
export const LngLat = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
export type LngLat = z.infer<typeof LngLat>;

/** Tree kinds with their own glyphs (SPEC.md §4); unset draws the generic tree. */
export const TreeKind = z.enum(['broadleaved', 'palm', 'needleleaved']);
export type TreeKind = z.infer<typeof TreeKind>;

const treeShape = {
  kind: TreeKind.optional(),
  /** Crown diameter in meters (default: typical for the kind). */
  crown_m: z.number().positive().max(60).optional(),
  height_m: z.number().positive().max(255).optional(),
};

/** One curated tree (`Landcover`). */
export const CuratedTree = z.strictObject({ at: LngLat, ...treeShape });

/** Refine a mapped tree's appearance while preserving its surveyed identity and position. */
export const CuratedTreeOverride = z
  .strictObject({ osm_id: OsmId, ...treeShape })
  .refine(
    (v) => v.crown_m !== undefined || v.height_m !== undefined || v.kind !== undefined,
    'needs an appearance override',
  );

/** A curated line of trees, drawn a crown every crown's width (`Landcover`). */
export const CuratedTreeRow = z.strictObject({ line: z.array(LngLat).min(2), ...treeShape });

/** A curated ground cover; woods use `trees`, and farmland uses the existing crop class. */
export const LandCover = z.enum(['grass', 'parking', 'woods', 'shrubs', 'planting', 'farmland']);
export type LandCover = z.infer<typeof LandCover>;

/**
 * A curated area (`Landcover`): a closed ring (first position repeated last) and what covers
 * it. Only woods have a tree `kind`.
 */
export const CuratedArea = z
  .strictObject({
    ring: z.array(LngLat).min(4),
    cover: LandCover,
    kind: TreeKind.optional(),
    /** A raised planting bed, inaccessible to ground agents. */
    raised: z.boolean().optional(),
  })
  .refine(({ ring }) => ring[0]![0] === ring.at(-1)![0] && ring[0]![1] === ring.at(-1)![1], {
    message: 'the ring must end where it starts',
    path: ['ring'],
  })
  .refine(({ cover, kind }) => kind === undefined || cover === 'woods', {
    message: 'only woods have a tree kind',
    path: ['kind'],
  });

const DetailKey = z.string().regex(/^[a-z0-9-]+$/);
const DetailLine = z
  .array(LngLat)
  .min(2)
  .refine(
    (line) => line.slice(1).every((p, i) => p[0] !== line[i]![0] || p[1] !== line[i]![1]),
    'consecutive positions must differ',
  );

/** A simple, closed, nonzero-area geographic ring. */
export const SimpleRing = z
  .array(LngLat)
  .min(4)
  .superRefine((ring, ctx) => {
    if (ring.length < 4) return;
    const first = ring[0]!,
      last = ring.at(-1)!;
    const fail = () =>
      ctx.addIssue({ code: 'custom', message: 'expected a simple, closed, nonzero-area ring' });
    if (first[0] !== last[0] || first[1] !== last[1]) {
      fail();
      return;
    }
    const cross = (a: LngLat, b: LngLat, c: LngLat) =>
      (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const on = (a: LngLat, b: LngLat, p: LngLat) =>
      cross(a, b, p) === 0 &&
      p[0] >= Math.min(a[0], b[0]) &&
      p[0] <= Math.max(a[0], b[0]) &&
      p[1] >= Math.min(a[1], b[1]) &&
      p[1] <= Math.max(a[1], b[1]);
    let area = 0;
    const count = ring.length - 1;
    for (let i = 0; i < count; i++) {
      const a = ring[i]!,
        b = ring[i + 1]!;
      if (a[0] === b[0] && a[1] === b[1]) {
        fail();
        return;
      }
      area += cross(first, a, b);
      for (let j = i + 2; j < count; j++) {
        if (i === 0 && j === count - 1) continue;
        const c = ring[j]!,
          d = ring[j + 1]!;
        if (
          (cross(a, b, c) * cross(a, b, d) < 0 && cross(c, d, a) * cross(c, d, b) < 0) ||
          on(a, b, c) ||
          on(a, b, d) ||
          on(c, d, a) ||
          on(c, d, b)
        ) {
          fail();
          return;
        }
      }
    }
    if (area === 0) fail();
  });

/** An oval on the ground, by its middle: how long and wide it is, m, and which way its length lies, degrees clockwise from north. */
const GroundOval = z.strictObject({
  at: LngLat,
  size_m: z.tuple([z.number().min(2).max(80), z.number().min(2).max(80)]),
  bearing_deg: z.number().min(0).max(360).default(0),
});
/** A golf course (`LaidGrounds`): its holes in the order they are played, each from the tee to the middle of the green. */
export const GolfGrounds = z.strictObject({
  outline: SimpleRing,
  fairway_m: z.number().min(8).max(60),
  holes: z
    .array(
      z.strictObject({
        par: z.int().min(3).max(6),
        line: z.array(LngLat).min(2),
        green: GroundOval.omit({ at: true }),
      }),
    )
    .min(1)
    .max(18),
  /** Where its sand lies, if it could be made out; else the pipeline puts some by each green. */
  bunkers: z.array(GroundOval).optional(),
  /** The driving range, and the line that people hit from, its left end first. */
  range: z.strictObject({ ring: SimpleRing, mats: z.tuple([LngLat, LngLat]) }).optional(),
  /** The club's own roofs, where no map has them. */
  buildings: z
    .array(z.strictObject({ ring: SimpleRing, height_m: z.number().min(2).max(60) }))
    .default([]),
  rows: z.array(CuratedTreeRow).default([]),
});
/** One of a group of ponds, and the year it was dug if that is after the map begins. */
export const PondGround = z.strictObject({ ring: SimpleRing, from: Year.optional() });
/** The yard of a terminal or the like, where OSM has nothing and the map would let grass grow. */
export const PavedYardGround = z.strictObject({ ring: SimpleRing });
/** A landfill, as satellites show it, and the lines along which its trucks and bulldozers work (grounds.ts). */
export const LandfillGround = z.strictObject({
  osm_id: OsmAreaId.optional(),
  yard: SimpleRing,
  heap: SimpleRing,
  pit: SimpleRing.optional(),
  way: z.array(LngLat).min(2),
  face: z.tuple([LngLat, LngLat]),
  deep_m: z.number().min(10).max(80),
  push: z.tuple([LngLat, LngLat]).optional(),
  hours: z.tuple([z.number().min(0).max(24), z.number().min(0).max(24)]),
  from: Year.optional(),
});
/** Where something stands, and which way it faces. */
const Faced = z.strictObject({ at: LngLat, bearing_deg: z.number().min(0).lt(360) });
/** A yard of road machines: how its trucks go in and out, and what stands where (grounds.ts `Depot`). */
export const DepotGround = z
  .strictObject({
    osm_id: OsmAreaId.optional(),
    serves: z.literal('power').optional(),
    yard: SimpleRing,
    bare: SimpleRing,
    store: SimpleRing.optional(),
    in: Faced,
    out: Faced,
    row: z.strictObject({
      from: LngLat,
      to: LngLat,
      crafts: z.array(z.enum(DEPOT_CRAFTS).nullable()).min(2).max(24).refine((all) => all.at(-1), 'The row ends with a machine'), // prettier-ignore
      bearing_deg: z.number().min(0).lt(360),
    }),
    lane_m: z.number().min(7).max(14),
    loads: Faced,
    digger: Faced,
    stands: z.array(Faced.extend({ craft: z.enum(DEPOT_CRAFTS) })).default([]),
    things: z
      .array(
        Faced.extend({
          kind: z.enum(DEPOT_THINGS),
          size_m: z.tuple([z.number().min(0.3).max(14), z.number().min(0.3).max(14)]),
        }),
      )
      .min(1),
    hours: z.tuple([z.number().min(0).max(24), z.number().min(0).max(24)]),
  })
  .refine(({ serves, things }) => things[0]!.kind === (serves ? 'reels' : 'gravel'), {
    message: 'the first of its things is what its trucks are loaded with: gravel, or reels of wire',
    path: ['things'],
  })
  .refine(({ serves, row }) => row.crafts.every((craft) => !craft || !serves === (craft !== 'linetruck')), {
    message: 'repair trucks stand in the yard of the power company, road machines in the other',
    path: ['row'],
  }); // prettier-ignore
/** Where trucks are unloaded behind a store or before a warehouse (grounds.ts `LoadingYard`). */
export const LoadingYardGround = z.strictObject({
  bare: SimpleRing.optional(),
  paved: SimpleRing.optional(),
  in: Faced,
  out: Faced,
  row: z.strictObject({
    from: LngLat,
    to: LngLat,
    bays: z.number().int().min(2).max(12),
    bearing_deg: z.number().min(0).lt(360),
  }),
  lane_m: z.number().min(7).max(14),
  wall_m: z.number().min(4).max(20),
  craft: z.enum(YARD_CRAFTS),
  /** They come empty and are loaded there, and all of them are of this color. */
  loads: z.literal(true).optional(),
  paint: z.enum(YARD_PAINTS).optional(),
  forklifts: z.number().int().min(1).max(4),
  hours: z.tuple([z.number().min(0).max(24), z.number().min(0).max(24)]),
});
/** What a thing is painted. */
const Paint = z.string().regex(/^#[0-9a-f]{6}$/, 'expected a color such as #c8242c');
/** What stands in the open or on the roofs where something is made or raised (grounds.ts `Works`). */
export const WorksGround = z.strictObject({
  bare: SimpleRing.optional(),
  /** That ground is of pale gravel, not of earth. */
  gravel: z.literal(true).optional(),
  things: z
    .array(
      Faced.extend({
        kind: z.enum(WORKS_THINGS),
        size_m: z.tuple([z.number().positive().max(40), z.number().positive().max(40)]),
        high_m: z.number().positive().max(30),
        /** How high the roof is that it stands on. */
        roof_m: z.number().positive().max(30).optional(),
        /** A row of so many, evenly from there to here; or where a belt goes up to `high_m`, from `roof_m` at its near end. */
        to: LngLat.optional(),
        many: z.int().min(2).max(24).optional(),
        paint: Paint.optional(),
      }).refine(
        ({ kind, to, many }) =>
          kind === 'belt' ? to && !many : kind === 'lamp' ? !to && !many : !to === !many,
        {
          message:
            'a row needs both where it ends and how many it has, a belt only where it ends, a lamp neither',
          path: ['many'],
        },
      ),
    )
    .min(1),
  round: z.array(LngLat).min(2).optional(),
  parked: z
    .array(Faced.extend({ craft: z.enum(WORKS_CRAFTS), paint: z.enum(YARD_PAINTS).optional() }))
    .default([]),
  /** An excavator that loads a dump truck, which tips it elsewhere: `home` begins where it does and ends where it is loaded, as `there` begins. */
  haul: z
    .strictObject({
      digger: Faced,
      heap: LngLat,
      there: z.array(LngLat).min(3),
      home: z.array(LngLat).min(3),
    }) // prettier-ignore
    .refine(({ there, home }) => String(there[0]) === String(home.at(-1)), {
      message: 'the way there begins where the way home ends',
      path: ['there'],
    })
    .optional(),
  hours: z.tuple([z.number().min(0).max(24), z.number().min(0).max(24)]),
});
/** A field that tractors work, along lines of this bearing. */
export const TilledGround = z.strictObject({
  ring: SimpleRing,
  bearing_deg: z.number().min(0).lt(180),
  worked: z.literal(true).optional(),
  lies: z.enum(TILLED),
});
/**
 * Hot springs that people bathe in (grounds.ts): their pools, how warm each is and where its steps go in,
 * the paved ground round them, and the ways there. The first path begins at the gate.
 */
export const SpringsGround = z
  .strictObject({
    lawn: SimpleRing,
    decks: z.array(SimpleRing).min(1),
    pools: z
      .array(
        z.strictObject({
          ring: SimpleRing,
          heat_c: z.number().min(10).max(60),
          depth_m: z.number().min(0.2).max(3),
          steps: LngLat,
        }),
      )
      .min(1)
      .max(12),
    paths: z.array(z.array(LngLat).min(2)).min(1),
    bridges: z.array(z.tuple([LngLat, LngLat])).default([]),
    lamps: z.array(LngLat).default([]),
    trees: z
      .array(
        z.strictObject({
          at: LngLat,
          height_m: z.number().min(2).max(40),
          crown_m: z.number().min(1).max(20),
        }),
      )
      .default([]),
    hours: z.tuple([z.number().min(0).max(24), z.number().min(0).max(24)]),
    from: Year.optional(),
  })
  .refine(({ hours: [opens, closes] }) => opens < closes, 'hot springs open before they close')
  .refine(({ paths, pools }) => {
    // Every place that one gets to from the gate, by corners that paths share.
    const met = new Set([String(paths[0]![0])]);
    for (let before = 0; before < met.size;) {
      before = met.size;
      for (const path of paths)
        if (path.some((at) => met.has(String(at)))) for (const at of path) met.add(String(at));
    }
    return pools.every(({ steps }) => met.has(String(steps)));
  }, "paths lead from the gate to every pool's steps");
/** The work on ground cleared to build on, most of it made up (grounds.ts). */
const BuildingWork = z.strictObject({
  haul: z.array(LngLat).min(2),
  push: LngLat,
  trucks: z.int().min(1).max(4),
  digs: z
    .array(z.tuple([LngLat, LngLat]))
    .max(4)
    .default([]),
  buildings: z
    .array(
      z.strictObject({
        at: LngLat,
        /** Which way its yard and its crane are, degrees clockwise from north. */
        front_deg: z.number().min(0).lt(360),
        size_m: z.tuple([z.number().min(22).max(60), z.number().min(12).max(28)]),
        storeys: z.int().min(1).max(8),
        began: z.iso.date(),
        days: z.int().min(30).max(2000),
      }),
    )
    .max(8)
    .default([]),
  hours: z.tuple([z.number().min(0).max(24), z.number().min(0).max(24)]),
});
/** Ground cleared to build on, as satellites show it: where grass came back, or who works there. */
export const BuildingSiteGround = z.strictObject({
  osm_id: OsmAreaId.optional(),
  ring: SimpleRing,
  from: Year.optional(),
  regrown: z
    .strictObject({
      from: Year,
      bare: z.array(SimpleRing).max(12),
      hollows: z.array(SimpleRing).max(4).default([]),
    })
    .optional(),
  work: BuildingWork.optional(),
});
const GroundLine = z.strictObject({
  line: z.array(LngLat).min(2),
  wide_m: z.number().min(3).max(40),
});
/** Large fields that look different from month to month, as satellites saw them, and what runs through them. */
export const OpenGround = z.strictObject({
  fields: z
    .array(
      z.strictObject({
        ring: SimpleRing,
        bearing_deg: z.number().min(0).lt(180),
        year: z
          .array(
            z.strictObject({
              from: z.string().refine((day) => !!cropDate(day), 'expected MM-DD'),
              is: z.enum(OPEN_LOOKS),
            }),
          )
          .min(1)
          .refine(
            (year) => year.every(({ from }, i) => !i || from > year[i - 1]!.from),
            'the days of a year must follow each other',
          )
          .refine(
            (year) => year.length < 2 || year.every(({ from, is }, i) => {
              const last = year.at(i - 1)!;
              const lasted = cropDay(from) - cropDay(last.from) + (i ? 0 : 365);
              return is !== last.is && lasted >= LOOK_LASTS && (is !== 'tassels' || last.is === 'corn');
            }),
            `a look must last ${LOOK_LASTS} days and give way to another, and tassels come after corn`,
          ), // prettier-ignore
        cattle: z.int().min(2).max(60).optional(),
        egrets: z.int().min(1).max(8).optional(),
        /** Coconut palms that stand in it. */
        palms: z.array(LngLat).max(60).optional(),
      }),
    )
    .min(1)
    .refine(
      (fields) => !fields.some((a, i) => fields.slice(0, i).some((b) => ringsOverlap(a.ring.slice(0, -1), b.ring.slice(0, -1)))),
      'two fields overlap',
    ), // prettier-ignore
  /** Lines of trees with a bed between them, from uphill down. */
  gullies: z
    .array(
      GroundLine.extend({
        line: z.array(LngLat).min(2).max(MOST_BENDS),
        wide_m: z.number().min(8).max(40),
      }),
    )
    .optional(),
  tracks: z.array(GroundLine).optional(),
});
/** One of the ends of a line of places. */
const LineEnd = z.enum(['start', 'end']);
/** A road that isn't open yet, in the pieces that satellites saw one after the other (grounds.ts). */
export const ClosedRoadGround = z
  .strictObject({
    name: z.string().min(1).optional(),
    osm_ids: z.array(OsmWayId).min(1).optional(),
    /** The streets that the map has there, which this one takes the place of. */
    replaces: z.array(OsmWayId).min(1).optional(),
    width_m: z.number().min(2).max(40),
    /** Concrete that they pour from its last point back, over a last piece of earth. */
    paving: z
      .strictObject({ since: z.iso.date(), m_per_day: z.number().min(0.1).max(50) })
      .optional(),
    pieces: z
      .array(
        z.strictObject({
          line: z.array(LngLat).min(2),
          made: z.enum(['concrete', 'earth']),
          from: Year.optional(),
          /** Where a barrier stands across it. */
          shut: z.array(LineEnd).min(1).optional(),
        }),
      )
      .min(1),
  })
  .refine(({ paving, pieces }) => !paving || pieces.at(-1)!.made === 'earth', {
    message: 'only a road whose last piece is earth is still to be paved',
    path: ['paving'],
  });
/** A street of the map that is rebuilt while traffic goes on (grounds.ts). */
export const RebuiltStreetGround = z
  .strictObject({
    name: z.string().min(1),
    osm_id: OsmWayId,
    width_m: z.number().min(5).max(40),
    /** About where its two ends are, first the one that they begin at. */
    line: z.tuple([LngLat, LngLat]),
    since: z.iso.date(),
    until: z.iso.date(),
  })
  .refine(({ since, until }) => since < until, {
    message: 'ends before it begins',
    path: ['until'],
  });
/** Two different places, as the ends of a straight row. */
const LineOfTwo = z.tuple([LngLat, LngLat]).refine(([a, b]) => a[0] !== b[0] || a[1] !== b[1], 'expected two places'); // prettier-ignore
/**
 * What has been built since every list of footprints was made, as pictures from above show it (step 04).
 * They show rows of roofs, streets and halls; the single houses of a row are made up along it.
 */
export const EstateGround = z.strictObject({
  /** The year of the first picture that has it. */
  from: Year,
  /** The ground it took: no field or tree of older maps is left there. */
  sites: z.array(SimpleRing).min(1),
  /** An end this near to a street that is mapped joins it. */
  streets: z
    .array(
      z.strictObject({
        line: z.array(LngLat).min(2),
        width_m: z.number().min(2).max(20),
        made: z.enum(['concrete', 'earth']).optional(),
      }),
    )
    .default([]),
  /** Along the middle of a row, or of `backs` rows back to back, `deep_m` across all of them. */
  rows: z
    .array(
      z.strictObject({
        line: LineOfTwo,
        deep_m: z.number().min(4).max(40),
        backs: z.union([z.literal(1), z.literal(2)]),
        /** How long a roof is along the row. */
        house_m: z.number().min(3).max(60),
        roof: z.enum(ROOF_COLORS),
        height_m: z.number().min(2).max(15).default(4),
        /** How much of it is built, where the lots fill up one by one. */
        share: z.number().gt(0).lt(1).optional(),
      }),
    )
    .default([]),
  /** Buildings with an outline of their own. */
  halls: z
    .array(
      z.strictObject({
        ring: SimpleRing,
        height_m: z.number().min(2).max(60),
        roof: z.enum(ROOF_COLORS),
      }),
    ) // prettier-ignore
    .default([]),
  /** Bare ground that is driven on, and the trucks that stand there. */
  yards: z
    .array(
      z.strictObject({
        ring: SimpleRing,
        trucks: z
          .array(z.strictObject({ at: LngLat, bearing_deg: z.number().min(0).lt(360) }))
          .default([]),
      }),
    )
    .default([]),
});
/** Streets that were laid for houses that never came: grass grows over them, and cattle graze there. */
export const OvergrownGround = z.strictObject({
  ring: SimpleRing,
  /** Those of its streets that are clear all along, though nobody drives there either. */
  clear: z.array(OsmWayId).default([]),
});
/** Solar lights set into a road of the map: `length_m` of it, from the first point of `line` on (grounds.ts). */
export const StudsGround = z.strictObject({
  name: z.string().min(1),
  /** The pieces of the road that they lie on, in that order. */
  osm_ids: z.array(OsmWayId).min(1),
  /** About how they run: from one end of the first piece on, and as far north, south and so on as they go. */
  line: z.array(LngLat).min(2),
  length_m: z.number().min(20).max(50_000),
  /** From one to the next along the road. */
  every_m: z.number().min(2).max(60),
  width_m: z.number().min(3).max(40),
});
/** A yard of the power grid, as OpenStreetMap has its frames and wires (grounds.ts). */
export const PowerStationGround = z.strictObject({
  name: z.string().min(1),
  osm_id: OsmAreaId.optional(),
  yard: SimpleRing,
  gravel: z.array(SimpleRing).min(1),
  gates: z.array(LngLat).default([]),
  frames: z.array(z.array(LngLat).min(2)).min(1),
  buses: z.array(z.array(LngLat).min(2)).default([]),
  banks: z.array(SimpleRing).default([]),
  transformers: z
    .array(z.strictObject({ at: LngLat, bearing_deg: z.number().min(0).lt(180) }))
    .default([]),
  height_m: z.number().min(4).max(60),
});
/** A line of pylons (grounds.ts), as far as the map reaches. */
export const PowerLineGround = z.strictObject({
  name: z.string().min(1),
  osm_id: OsmWayId.optional(),
  kv: z.number().min(0).max(1200),
  towers: z.array(LngLat).min(2),
  height_m: z.number().min(6).max(120),
  wires: z.int().min(1).max(12),
  tied: z.array(LineEnd).min(1).optional(),
});
/** A garden with a maze of hedges (grounds.ts): its way in is at the end of the middle row that the bearing points to. */
export const GardenGround = z.strictObject({
  osm_id: OsmAreaId.optional(),
  maze: z.strictObject({
    at: LngLat,
    bearing_deg: z.number().min(0).lt(360),
    cells: z.tuple([z.int().min(5).max(31), z.int().min(5).max(31)]),
    /** From the middle of one hedge to that of the next. */
    cell_m: z.number().min(2.5).max(8),
  }),
  /** The first leads from the gate to the maze. */
  paths: z.array(z.array(LngLat).min(2)).min(1),
  path_m: z.number().min(1).max(6),
  beds: z.array(GroundOval).default([]),
  playground: z.strictObject({ at: LngLat, bearing_deg: z.number().min(0).lt(180) }).optional(),
  hours: z.tuple([z.number().min(0).max(24), z.number().min(0).max(24)]),
});
/** A forest that was planted on what used to be a dump, instead of the grown wood that the map has there (grounds.ts). */
export const YoungForestGround = z.strictObject({
  name: z.string().min(1),
  /** The wood on the map that this is instead of. */
  osm_id: OsmAreaId,
  ring: SimpleRing,
  bearing_deg: z.number().min(0).lt(360),
  rows_m: z.number().min(2).max(20),
  trees_m: z.number().min(2).max(20),
  /** The year the dump was closed. */
  dump_until: Year,
  /** How much of it was planted by when, row by row from the side to the right of the bearing. */
  planted: z.array(z.strictObject({ by: Year, share: z.number().gt(0).max(1) })).min(1),
  /** The year of the newest picture that shows how far its trees have grown. */
  seen: Year,
  gate: LngLat,
});

/** A plan-view beam, support, platform, or roof; overhead parts leave the ground walkable. */
export const SiteStructure = z
  .strictObject({
    id: DetailKey,
    ring: SimpleRing,
    /** Open interiors, e.g. a running track surrounding a lawn. */
    holes: z.array(SimpleRing).max(16).optional(),
    height_m: z.number().positive().max(255),
    material: z.enum(['wood', 'stone', 'roof', 'paving', 'pitch', 'water']),
    overhead: z.boolean(),
    /** Explicit roof wing on a standing mapped building; generic ridges follow this outline. */
    roof_shape: RoofShapeSchema.optional(),
    roof_osm_id: OsmId.optional(),
    /** Explicit paving replacing a coarse ground fill; omitted preserves legacy priority. */
    ground_override: z.boolean().optional(),
  })
  .refine((part) => !['paving', 'pitch', 'water'].includes(part.material) || !part.overhead, {
    path: ['overhead'],
    message: 'ground surfaces cannot be overhead',
  })
  .refine((part) => part.ground_override === undefined || part.material === 'paving', {
    path: ['ground_override'],
    message: 'only paving can override ground fill',
  })
  .refine(
    (part) =>
      (part.roof_shape === undefined && part.roof_osm_id === undefined) ||
      (part.roof_shape !== undefined &&
        part.roof_osm_id !== undefined &&
        part.material === 'roof' &&
        part.overhead),
    'roof wings need a shape, mapped building and overhead roof material',
  );
export type SiteStructure = z.infer<typeof SiteStructure>;

/** Canonical metadata for selection of linked detail surfaces. */
export const DetailSelectionSchema = z.custom<DetailSelection>(
  isDetailSelection,
  'invalid detail selection metadata',
);

/** Sourced outdoor detail, anchored to OSM; coordinates are GeoJSON order. */
export const SiteDetail = z
  .strictObject({
    id: z.string().regex(/^detail\/[a-z0-9-]+$/),
    osm_id: OsmId,
    title: z.string().min(1),
    surface: z.enum(['paving', 'keep']),
    /** Optional site outline containing a complete area, point or line parent. */
    grounds: SimpleRing.optional(),
    /** Detail confined to part of an existing area parent; preserves the complete parent. */
    extent: SimpleRing.optional(),
    /** Curated landmark selected by this site, when different from its geometry anchor. */
    selection_osm_id: OsmId.optional(),
    structures: z.array(SiteStructure).default([]),
    /** Fixed, illustrative parking inventory, visible independently of simulated Life. */
    parked_vehicles: z
      .array(
        z.strictObject({
          id: DetailKey,
          at: LngLat,
          bearing: z.number().min(0).lt(360),
          kind: z.enum(['car', 'bus']),
        }),
      )
      .max(200)
      .default([]),
    /** Sourced height corrections retain the mapped building identity and footprint. */
    building_overrides: z
      .array(z.strictObject({ osm_id: OsmId, height_m: z.number().positive().max(255) }))
      .default([]),
    /** Replace an inaccurate generic roof inference, without changing the OSM footprint. */
    roof_overrides: z
      .array(
        z.strictObject({
          osm_id: OsmId,
          shape: RoofShapeSchema,
        }),
      )
      .default([]),
    /** Curated positions for existing mapped flagpoles, retaining their OSM identity. */
    flagpoles: z
      .array(z.strictObject({ osm_id: OsmId, at: LngLat, flag: z.literal('PH').optional() }))
      .default([]),
    walks: z
      .array(
        z.strictObject({
          id: DetailKey,
          line: DetailLine,
          width_m: z.number().positive().max(20),
        }),
      )
      .default([]),
    seating: z
      .array(
        z
          .strictObject({
            id: DetailKey,
            line: DetailLine,
            width_m: z.number().positive().max(3),
            height_m: z.number().positive().max(2),
            /** Which side of the directed seating line faces accessible paving. */
            facing: z.enum(['left', 'right']),
            /** Inclusive vertex indices for wider seating sections; [] is a rim without seats. */
            bench_spans: z
              .array(
                z.strictObject({
                  id: DetailKey,
                  start: z.int().nonnegative(),
                  end: z.int().positive(),
                  width_m: z.number().positive().max(3),
                }),
              )
              .optional(),
          })
          .superRefine((seat, ctx) => {
            const spans = seat.bench_spans ?? [];
            if (new Set(spans.map((span) => span.id)).size !== spans.length)
              ctx.addIssue({
                code: 'custom',
                path: ['bench_spans'],
                message: 'duplicate bench span id',
              });
            for (const [i, span] of spans.entries()) {
              if (span.start >= span.end || span.end >= seat.line.length)
                ctx.addIssue({
                  code: 'custom',
                  path: ['bench_spans', i],
                  message: 'invalid bench span vertex range',
                });
              if (span.width_m < seat.width_m)
                ctx.addIssue({
                  code: 'custom',
                  path: ['bench_spans', i, 'width_m'],
                  message: 'bench must be at least as wide as the rim',
                });
              if (
                spans.slice(0, i).some((other) => span.start < other.end && span.end > other.start)
              )
                ctx.addIssue({
                  code: 'custom',
                  path: ['bench_spans', i],
                  message: 'overlapping bench spans',
                });
            }
          }),
      )
      .default([]),
    lamps: z
      .array(
        z.strictObject({
          id: DetailKey,
          at: LngLat,
          bearing: z.number().min(0).lt(360),
          reach_m: z.number().positive().max(3),
          heads: z.int().min(1).max(4),
          style: z.enum(['streetlight', 'lantern']).default('streetlight'),
        }),
      )
      .default([]),
    status: z.enum(['draft', 'verified']),
    credit: z.string().min(1),
    sources: Sources,
  })
  .superRefine((v, ctx) => {
    if (v.grounds && v.extent)
      ctx.addIssue({
        code: 'custom',
        path: ['extent'],
        message: 'choose grounds or a contained extent',
      });
    if (
      new Set(v.building_overrides.map((building) => building.osm_id)).size !==
      v.building_overrides.length
    )
      ctx.addIssue({
        code: 'custom',
        path: ['building_overrides'],
        message: 'duplicate building target',
      });
    if (new Set(v.roof_overrides.map((roof) => roof.osm_id)).size !== v.roof_overrides.length)
      ctx.addIssue({ code: 'custom', path: ['roof_overrides'], message: 'duplicate roof target' });
    if (new Set(v.flagpoles.map((pole) => pole.osm_id)).size !== v.flagpoles.length)
      ctx.addIssue({ code: 'custom', path: ['flagpoles'], message: 'duplicate flagpole target' });
    for (const key of ['walks', 'seating', 'lamps', 'structures', 'parked_vehicles'] as const) {
      if (new Set(v[key].map((item) => item.id)).size !== v[key].length)
        ctx.addIssue({ code: 'custom', path: [key], message: 'duplicate detail id' });
    }
  });
export type SiteDetail = z.infer<typeof SiteDetail>;

/** Sourced burial layouts; row endpoints are marker centres, not a cemetery boundary. */
export const Cemetery = z
  .strictObject({
    id: z.string().regex(/^cemetery\/[a-z0-9-]+$/),
    osm_id: OsmId,
    title: z.string().min(1).max(512),
    rows: z
      .array(
        z
          .strictObject({
            id: DetailKey,
            line: z
              .tuple([LngLat, LngLat])
              .refine(([a, b]) => a[0] !== b[0] || a[1] !== b[1], 'row endpoints must differ'),
            count: z.int().min(1).max(200),
            kind: z.enum(['flush', 'slab', 'vault']),
            width_m: z.number().positive().max(6),
            length_m: z.number().positive().max(10),
            height_m: z.number().nonnegative().max(5),
          })
          .refine((row) => (row.kind === 'flush' ? row.height_m === 0 : row.height_m > 0), {
            path: ['height_m'],
            message: 'flush markers must be ground-level; slabs and vaults must be raised',
          }),
      )
      .min(1)
      .max(500),
    status: z.enum(['draft', 'verified']),
    credit: z.string().min(1),
    sources: Sources,
  })
  .superRefine((pack, ctx) => {
    if (new Set(pack.rows.map((row) => row.id)).size !== pack.rows.length)
      ctx.addIssue({ code: 'custom', path: ['rows'], message: 'duplicate burial row id' });
    if (pack.rows.reduce((count, row) => count + row.count, 0) > 15_000)
      ctx.addIssue({ code: 'custom', path: ['rows'], message: 'too many burial markers' });
  });
export type Cemetery = z.infer<typeof Cemetery>;

/** When a procession runs (the `Procession` schema's `schedule`). */
/** An IANA time zone, e.g. "Asia/Manila". */
export const TimeZone = z.string().regex(TIME_ZONE_PATTERN, 'expected an IANA time zone');

export const ProcessionSchedule = z.strictObject({
  month: z.int().min(1).max(12),
  /** 0 = Sunday … 6 = Saturday. */
  weekday: z.int().min(0).max(6),
  /** Which one of that weekday in the month, 1–5. */
  nth: z.int().min(1).max(5),
  /** Days after that weekday; -1 is the day before. */
  offset_days: z
    .int()
    .min(PROCESSION_LIMITS.schedule.offset_days[0])
    .max(PROCESSION_LIMITS.schedule.offset_days[1]),
  /** Local start time, HH:MM. */
  start: z.string().regex(CLOCK_TIME_PATTERN, 'expected HH:MM'),
  duration_min: z
    .int()
    .min(PROCESSION_LIMITS.schedule.duration_min[0])
    .max(PROCESSION_LIMITS.schedule.duration_min[1]),
  /** IANA time zone the start time is in, e.g. "Asia/Manila". */
  timezone: TimeZone,
});
export type ProcessionSchedule = z.infer<typeof ProcessionSchedule>;

/** A procession's boats: paddle-boat columns and ranks ahead of the pagoda, and escorts. */
const formationCount = (range: readonly [number, number]) => z.int().min(range[0]).max(range[1]);
export const ProcessionFormation = z
  .strictObject({
    columns: formationCount(PROCESSION_LIMITS.fluvial.columns).optional(),
    ranks: formationCount(PROCESSION_LIMITS.fluvial.ranks).optional(),
    escorts: formationCount(PROCESSION_LIMITS.fluvial.escorts).optional(),
    followers: formationCount(PROCESSION_LIMITS.fluvial.followers).optional(),
  })
  .refine(
    (f) => processionActorCount('fluvial', f) <= PROCESSION_LIMITS.actors,
    'physical formation exceeds actor budget',
  );
export type ProcessionFormation = z.infer<typeof ProcessionFormation>;
const ProcessionId = z.string().regex(/^procession\/[a-z0-9-]+$/, 'expected procession/<slug>');
export const FollowingSchedule = z.strictObject({
  follows: ProcessionId,
  duration_min: z
    .int()
    .min(PROCESSION_LIMITS.schedule.duration_min[0])
    .max(PROCESSION_LIMITS.schedule.duration_min[1]),
});
export const StreetFormation = z
  .strictObject({
    columns: formationCount(PROCESSION_LIMITS.procession.columns).optional(),
    images: formationCount(PROCESSION_LIMITS.procession.images).optional(),
    bearers: formationCount(PROCESSION_LIMITS.procession.bearers).default(
      PROCESSION_DEFAULTS.procession.bearers,
    ),
    ranks: formationCount(PROCESSION_LIMITS.procession.ranks).default(
      PROCESSION_DEFAULTS.procession.ranks,
    ),
    marshals: formationCount(PROCESSION_LIMITS.procession.marshals).default(
      PROCESSION_DEFAULTS.procession.marshals,
    ),
  })
  .refine(
    (f) => processionActorCount('procession', f) <= PROCESSION_LIMITS.actors,
    'physical formation exceeds actor budget',
  );
export const ParadeFormation = z
  .strictObject({
    columns: formationCount(PROCESSION_LIMITS.parade.columns).optional(),
    bands: formationCount(PROCESSION_LIMITS.parade.bands).optional(),
    contingents: formationCount(PROCESSION_LIMITS.parade.contingents).default(
      PROCESSION_DEFAULTS.parade.contingents,
    ),
    ranks: formationCount(PROCESSION_LIMITS.parade.ranks).default(PROCESSION_DEFAULTS.parade.ranks),
    band: formationCount(PROCESSION_LIMITS.parade.band).default(PROCESSION_DEFAULTS.parade.band),
    color_guard: formationCount(PROCESSION_LIMITS.parade.color_guard).default(
      PROCESSION_DEFAULTS.parade.color_guard,
    ),
    vehicles: z.array(z.enum(PROCESSION_VEHICLES)).max(PROCESSION_LIMITS.vehicles).default([]),
  })
  .refine(
    (f) => processionActorCount('parade', f) <= PROCESSION_LIMITS.actors,
    'physical formation exceeds actor budget',
  );
const EventPoint = LngLat;
const EventRing = z
  .array(EventPoint)
  .min(4)
  .refine(
    (r) => !!r[0] && r[0][0] === r.at(-1)![0] && r[0][1] === r.at(-1)![1],
    'expected closed ring',
  );
const EventAltar = z.strictObject({
  at: EventPoint,
  radius_m: z.number().positive().max(PROCESSION_LIMITS.altar.radius),
});
const CrowdGround = z.strictObject({
  grounds: z.array(EventRing),
  blocked: z.array(EventRing),
  water: z.array(EventRing),
  bridges: z.array(EventRing),
  /** Car-free while the event plays: the owner-marked crowd ground on roads. */
  closure_zone: z.array(EventRing).optional(),
});
export const ProcessionSite = z.strictObject({
  closure_zone: z.array(EventRing).optional(),
  seated_grounds: z.array(EventRing).optional(),
  altar_ground: z.array(EventRing).optional(),
  altar: EventAltar.extend({ images: formationCount(PROCESSION_LIMITS.altar.images) }).optional(),
  id: OsmId,
  location: EventPoint,
  anchor: EventPoint,
  radius_m: z.number().positive().max(PROCESSION_LIMITS.radius),
  grounds: z.array(EventRing).min(1),
  blocked: z.array(EventRing),
  approaches: z.array(z.array(EventPoint).min(2)).min(1),
  roads: z.array(
    z.strictObject({ line: z.array(EventPoint).min(2), width_m: z.number().positive() }),
  ),
});

/**
 * Schemas for a city pack's content. Pass the city's declared `languages` to reject localized
 * fields in any other language; omit it for language-agnostic validation.
 */
export function contentSchemas(languages?: readonly string[]) {
  const text = localizedText(languages);

  const LandmarkFact = z
    .strictObject({
      text: text.refine((value) => value.en.length <= 240, {
        message: 'English fact text must be at most 240 characters',
        path: ['en'],
      }),
      year: Year.optional(),
      certainty: DateCertainty.optional(),
      source: z.number().int().nonnegative(),
    })
    .refine((fact) => fact.certainty === undefined || fact.year !== undefined, {
      message: 'certainty requires year',
      path: ['certainty'],
    });

  const Dish = z
    .object({
      id: DishId,
      name: text,
      origin: z.enum(['local', 'regional', 'contested', 'elsewhere', 'unknown']),
      description: text,
      facts: z.array(LandmarkFact).min(3).max(5),
      sources: Sources,
    })
    .superRefine((dish, ctx) => {
      dish.facts.forEach((fact, index) => {
        if (fact.source >= dish.sources.length)
          ctx.addIssue({
            code: 'custom',
            path: ['facts', index, 'source'],
            message: 'fact source must reference a dish source',
          });
      });
    });
  const MenuItem = z.strictObject({
    name: z.string().trim().min(1),
    note: z.string().trim().min(1).optional(),
    source: z.int().nonnegative(),
  });

  const Landmark = z
    .object({
      id: LandmarkId,
      osm_id: OsmId.optional(),
      geometry: GeoJsonGeometry.optional(),
      /**
       * OSM building(s) that curated `geometry` supersedes: one way mapped over two ruins, or one
       * building mapped as several street-front units (then listed, first one setting its style).
       */
      replaces: z.union([OsmId, z.array(OsmId).min(2)]).optional(),
      /** Height of a standalone curated outline (an arch, a gate), drawn as its own structure. */
      height_m: z.number().positive().max(60).optional(),
      name: text,
      type: LandmarkType,
      /** A listed heritage site of another type (a church, a school): joins the Heritage legend. */
      heritage: z.literal(true).optional(),
      start_year: Year.optional(),
      end_year: Year.optional(),
      certainty: Certainty,
      story: text.optional(),
      photos: z.array(Photo).optional(),
      facts: z.array(LandmarkFact).min(3).max(5).optional(),
      known_for: z.array(DishId).min(1).optional(),
      signatures: z.array(MenuItem).optional(),
      pasalubong: z.array(MenuItem).optional(),
      sources: Sources,
    })
    .refine(endAfterStart, {
      message: 'end_year must be greater than start_year',
      path: ['end_year'],
    })
    .refine((v) => v.osm_id !== undefined || v.geometry !== undefined, {
      message: 'a landmark needs either osm_id or geometry',
      path: ['osm_id'],
    })
    .refine((v) => v.osm_id === undefined || v.geometry === undefined, {
      message: 'a landmark has either osm_id or geometry, not both',
      path: ['geometry'],
    })
    .refine((v) => v.replaces === undefined || v.geometry !== undefined, {
      message: 'replaces requires curated geometry',
      path: ['replaces'],
    })
    .refine(
      (v) =>
        v.geometry?.type !== 'Polygon' || (v.replaces === undefined) !== (v.height_m === undefined),
      {
        message: 'a curated outline either replaces an OSM building or stands alone with height_m',
        path: ['height_m'],
      },
    )
    .refine((v) => v.height_m === undefined || v.geometry?.type === 'Polygon', {
      message: 'height_m belongs to a curated Polygon outline',
      path: ['height_m'],
    })
    .refine((v) => v.heritage === undefined || v.type !== 'heritage', {
      message: 'a heritage-type landmark is already heritage',
      path: ['heritage'],
    })
    .superRefine((landmark, ctx) => {
      for (const field of ['signatures', 'pasalubong'] as const)
        landmark[field]?.forEach((item, index) => {
          if (item.source >= landmark.sources.length)
            ctx.addIssue({
              code: 'custom',
              path: [field, index, 'source'],
              message: `${field} source must reference a landmark source`,
            });
        });
      if (landmark.type === 'food' && !landmark.osm_id) {
        if (
          landmark.geometry?.type !== 'Point' ||
          !MercatorPosition.safeParse(landmark.geometry.coordinates).success
        )
          ctx.addIssue({
            code: 'custom',
            path: ['geometry'],
            message: 'standalone food landmarks require a valid Point',
          });
        if (landmark.start_year !== undefined || landmark.end_year !== undefined)
          ctx.addIssue({
            code: 'custom',
            path: ['start_year'],
            message:
              'standalone food landmarks represent present-day locations; dates belong in facts',
          });
      }
      landmark.facts?.forEach((fact, index) => {
        if (fact.source >= landmark.sources.length) {
          ctx.addIssue({
            code: 'custom',
            message: `fact ${index} source must reference a landmark source`,
            path: ['facts', index, 'source'],
          });
        }
      });
    });

  const NameHistory = z.object({
    osm_id: OsmId,
    names: z.array(NameHistoryEntry).min(1),
    sources: Sources,
  });

  const Event = z.object({
    id: z.string().regex(/^event\/[a-z0-9-]+$/, 'expected event/<slug>'),
    year: Year,
    date: z.iso.date().optional(),
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
    title: text,
    story: text,
    sources: Sources,
  });

  const TourStep = z.object({
    camera: CameraState,
    /** How long the step holds once the camera arrives. */
    duration_ms: z.int().positive(),
    /** The flight's duration; without it, the renderer's 0.8–3 s rule (SPEC.md §3). */
    fly_ms: z.int().positive().max(MAX_TOUR_FLY_MS).optional(),
    narration: text,
    year: Year.optional(),
    select: SelectableFeatureId.optional(),
    highlight: z.array(SelectableFeatureId).max(64).optional(),
    audio: z.string().min(1).optional(),
    /** Where the narration's claims come from; required once the tour is verified. */
    sources: Sources.optional(),
  });

  /**
   * A guided tour (SPEC.md §6). Narration stays `draft` (and may hold `TODO(verify)`
   * placeholders) until it is checked against sources; a `verified` tour has no placeholders
   * and cites sources on every step.
   */
  const Tour = z
    .object({
      id: z.string().regex(/^tour\/[a-z0-9-]+$/, 'expected tour/<slug>'),
      title: text,
      description: text.optional(),
      group: z
        .string()
        .regex(/^[a-z0-9-]+$/)
        .optional(),
      status: z.enum(['draft', 'verified']),
      steps: z.array(TourStep).min(1),
    })
    .superRefine((tour, ctx) => {
      if (tour.status !== 'verified') return;
      tour.steps.forEach((step, i) => {
        if (Object.values(step.narration).some((t) => t.includes(TODO_VERIFY))) {
          ctx.addIssue({
            code: 'custom',
            path: ['steps', i, 'narration'],
            message: `a verified tour cannot contain ${TODO_VERIFY}`,
          });
        }
        if (!step.sources) {
          ctx.addIssue({
            code: 'custom',
            path: ['steps', i, 'sources'],
            message: 'every step of a verified tour needs sources',
          });
        }
      });
    });

  /**
   * An ASCII drawing of a landmark or monument, shown on the map at close zoom in place of its
   * outline. Drawings are stylized from the reference images in `sources`; `status` stays
   * `draft` until someone who knows the place has checked it.
   */
  const LandmarkArt = z
    .object({
      id: z.string().regex(/^art\/[a-z0-9-]+$/, 'expected art/<slug>'),
      osm_id: OsmId,
      title: z.string().min(1),
      /** From smallest to largest; the renderer picks the largest that fits the footprint. */
      variants: z.array(ArtVariant).min(1),
      /**
       * Approximate width in meters, for point features (statues, monuments) whose OSM
       * geometry has no size. Areas use their mapped footprint instead.
       */
      footprint_m: z.number().positive().max(500).optional(),
      /** When drawings would overlap, the higher priority is drawn (default 0). */
      priority: z.int().min(0).max(100).optional(),
      /** Color keys used in `colors`, each mapped to a theme role. The first is the default. */
      palette: z.record(z.string().length(1), ArtRole),
      status: z.enum(['draft', 'verified']),
      sources: Sources,
    })
    .superRefine((art, ctx) => {
      const keys = new Set(Object.keys(art.palette));
      if (keys.size === 0) ctx.addIssue({ code: 'custom', path: ['palette'], message: 'empty' });
      let previous = 0;
      art.variants.forEach((variant, v) => {
        const width = artChars(variant.rows[0] ?? '').length;
        if (width <= previous) {
          ctx.addIssue({
            code: 'custom',
            path: ['variants', v],
            message: 'variants must grow in width, smallest first',
          });
        }
        previous = width;
        variant.colors.forEach((row, i) => {
          const unknown = artChars(row).filter((c) => c !== ' ' && !keys.has(c));
          if (unknown.length > 0) {
            ctx.addIssue({
              code: 'custom',
              path: ['variants', v, 'colors', i],
              message: `color keys not in the palette: ${[...new Set(unknown)].join(' ')}`,
            });
          }
        });
      });
    });

  /**
   * Plan-view parts of a landmark, drawn on the map from above: belfries, domes, a monument's
   * tiered base. The pipeline turns each part into a `building_part` footprint. Parts of an
   * area feature are placed with `at`, relative to its long axis pointing to `front`; parts of
   * a point feature with `offset_m`.
   */
  const LandmarkPlan = z
    .object({
      id: z.string().regex(/^plan\/[a-z0-9-]+$/, 'expected plan/<slug>'),
      osm_id: OsmId,
      title: z.string().min(1),
      /** Which way the front faces, for area features. */
      front: z.enum(['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw']).optional(),
      parts: z.array(PlanPart).min(1),
      status: z.enum(['draft', 'verified']),
      /** Attribution for reference imagery, shown with the map credits. */
      credit: z.string().trim().min(1).optional(),
      sources: Sources,
    })
    .refine(
      (plan) => plan.parts.every((p) => (p.at === undefined) !== (p.offset_m === undefined)),
      {
        message: 'each part needs exactly one of at or offset_m',
        path: ['parts'],
      },
    );

  /**
   * Trees and land cover (grass, parking, woods, shrubs) that OSM doesn't have yet, traced from imagery
   * (DATA.md §2 step 04). The pipeline adds them as features of their atlas class and drops a
   * tree once OSM maps one at the same spot. `credit` is shown with the map attribution;
   * `status` stays `draft` until someone has checked the tracing on the ground or against
   * newer imagery.
   */
  const Landcover = z
    .object({
      id: z.string().regex(/^landcover\/[a-z0-9-]+$/, 'expected landcover/<slug>'),
      title: z.string().min(1),
      trees: z.array(CuratedTree).default([]),
      tree_overrides: z.array(CuratedTreeOverride).default([]),
      rows: z.array(CuratedTreeRow).default([]),
      areas: z.array(CuratedArea).default([]),
      status: z.enum(['draft', 'verified']),
      credit: z.string().min(1),
      sources: Sources,
    })
    .refine((v) => v.trees.length + v.rows.length + v.areas.length + v.tree_overrides.length > 0, {
      message: 'needs at least one tree, row, area, or mapped tree override',
      path: ['trees'],
    });

  /**
   * Grounds that somebody laid out and OSM lacks: a golf course, with its holes from tee to green, a
   * group of ponds, a landfill, a yard of road machines, fields that tractors work, open country, hot springs or ground cleared to build on. Traced as `Landcover` is; step 16 puts them together for the map (DATA.md §2),
   * and what was built or left to the grass since goes with the houses (steps 04 and 18).
   */
  const LaidGrounds = z
    .strictObject({
      id: z.string().regex(/^grounds\/[a-z0-9-]+$/, 'expected grounds/<slug>'),
      title: z.string().min(1),
      golf: GolfGrounds.optional(),
      ponds: z.array(PondGround).min(1).optional(),
      landfill: LandfillGround.optional(),
      depot: DepotGround.optional(),
      docks: LoadingYardGround.optional(),
      works: WorksGround.optional(),
      tilled: z.array(TilledGround).min(1).optional(),
      springs: SpringsGround.optional(),
      open: OpenGround.optional(),
      roads: z.array(ClosedRoadGround).min(1).optional(),
      rebuilt: RebuiltStreetGround.optional(),
      studs: StudsGround.optional(),
      station: PowerStationGround.optional(),
      power_lines: z.array(PowerLineGround).min(1).optional(),
      estate: EstateGround.optional(),
      overgrown: OvergrownGround.optional(),
      site: BuildingSiteGround.optional(),
      garden: GardenGround.optional(),
      forest: YoungForestGround.optional(),
      yards: z.array(PavedYardGround).min(1).optional(),
      status: z.enum(['draft', 'verified']),
      credit: z.string().min(1),
      sources: Sources,
    })
    .refine(
      (v) =>
        [
          v.golf,
          v.ponds,
          v.landfill,
          v.depot,
          v.docks,
          v.works,
          v.tilled,
          v.springs,
          v.open,
          v.site,
          v.roads,
          v.rebuilt,
          v.studs,
          v.station,
          v.power_lines,
          v.estate,
          v.overgrown,
          v.garden,
          v.forest,
          v.yards,
        ].some(Boolean),
      {
        message:
          'needs a golf course, ponds, a landfill, a yard of road machines or for loading, what stands at a factory or a farm, tilled or open fields, hot springs, a building site, a closed road, a rebuilt street, lights in a road, a power station, a power line, an estate, overgrown streets, a garden, a young forest or a paved yard',
        path: ['golf'],
      },
    );

  /**
   * Authored fluvial processions, street processions, parades and outdoor Masses (SPEC.md §4).
   * Step 07 resolves routes or safe exterior gathering grounds from complete OSM geography.
   * Events play on demand and run live on their annual schedule, or after a predecessor ends.
   * They stay `draft` (and may hold `TODO(verify)`) until arrangements and timing are sourced.
   */
  const eventBase = {
    id: ProcessionId,
    title: text,
    story: text,
    status: z.enum(['draft', 'verified']),
    season: z.string().min(1).optional(),
    label: text.optional(),
    schedule: z.union([ProcessionSchedule, FollowingSchedule]),
    sources: Sources.optional(),
  };
  const streetRoute = z.strictObject({
    from: OsmId,
    to: OsmId,
    via: z.array(OsmWayId).min(1).optional(),
    /** Ordered stops: each leg is the shortest path to the next, so loops keep their order. */
    through: z.array(OsmId).min(1).optional(),
  });
  const Procession = z
    .discriminatedUnion('kind', [
      z.strictObject({
        ...eventBase,
        kind: z.literal('fluvial'),
        route: z
          .strictObject({
            to: OsmId,
            from: OsmId.optional(),
            upstream_m: z.number().positive().max(20_000).optional(),
            /** River kept past `to` (the landing) for the boats ahead of the pagoda, m. */
            beyond_m: z.number().positive().max(2_000).optional(),
            /** River kept behind `from` (the departure) for the boats following the pagoda, m. */
            before_m: z.number().positive().max(2_000).optional(),
          })
          .refine((r) => (r.from === undefined) !== (r.upstream_m === undefined), {
            message: 'give exactly one of from and upstream_m',
          }),
        formation: ProcessionFormation.optional(),
        /** Owner-marked crowd ground beyond the river sides, closed to traffic. */
        crowd_rings: z.array(EventRing).min(1).optional(),
        /** Where the riverside crowd reaches further inland, such as beside a bridge. */
        crowd_focus: z
          .array(
            z.strictObject({
              near: OsmId,
              radius_m: z.number().positive().max(500),
              reach_m: z.number().positive().max(40),
            }),
          )
          .min(1)
          .optional(),
      }),
      z.strictObject({
        ...eventBase,
        kind: z.literal('procession'),
        route: streetRoute,
        formation: StreetFormation.optional(),
        crowd_areas: z.array(OsmAreaId).optional(),
        /** Areas the roadside crowd stays out of, such as private grounds beside the route. */
        crowd_exclude: z.array(OsmAreaId).optional(),
      }),
      z.strictObject({
        ...eventBase,
        kind: z.literal('parade'),
        route: streetRoute,
        formation: ParadeFormation.optional(),
        crowd_areas: z.array(OsmAreaId).optional(),
        /** Areas the roadside crowd stays out of, such as private grounds beside the route. */
        crowd_exclude: z.array(OsmAreaId).optional(),
      }),
      z.strictObject({
        ...eventBase,
        kind: z.literal('mass'),
        site: OsmId,
        crowd_boundary: EventRing.optional(),
        /** Car-free precinct while the Mass lasts; defaults to the crowd boundary. */
        traffic_closure: EventRing.optional(),
        altar: EventAltar.optional(),
        grounds: z.array(OsmAreaId).min(1),
        /** Authored exterior forecourt; the pipeline snaps only to safe connected cells. */
        gathering_anchor: LngLat.optional(),
        radius_m: z.number().positive().max(PROCESSION_LIMITS.radius),
      }),
    ])
    .superRefine((p, ctx) => {
      if (p.season && !p.label?.en?.trim())
        ctx.addIssue({
          code: 'custom',
          path: ['label'],
          message: 'a seasonal procession needs an English label',
        });
      if (p.status !== 'verified') return;
      if (
        [
          ...Object.values(p.title),
          ...Object.values(p.story),
          ...Object.values(p.label ?? {}),
        ].some((t) => t.includes(TODO_VERIFY))
      )
        ctx.addIssue({
          code: 'custom',
          path: ['story'],
          message: `a verified procession cannot contain ${TODO_VERIFY}`,
        });
      if (!p.sources)
        ctx.addIssue({
          code: 'custom',
          path: ['sources'],
          message: 'a verified procession needs sources',
        });
    });

  /**
   * The true roofs of large buildings that OSM draws wrong or not at all, traced from a picture
   * (DATA.md "Traced roofs"). They take the place of every footprint that they cover.
   */
  const TracedRoofs = z
    .strictObject({
      id: z.string().regex(/^roofs\/[a-z0-9-]+$/, 'expected roofs/<slug>'),
      title: z.string().min(1),
      buildings: z
        .array(
          z.strictObject({
            /** The mapped building that this is, whose name and use it keeps, or a name of its own. */
            id: z.union([OsmId, z.string().regex(/^roof\/[a-z0-9-]+$/, 'expected roof/<slug>')]),
            /** What it is, unless OSM has it right: a mall's roof is a slab with machines on it. */
            class: z.enum(['building', 'building_market']).optional(),
            color: z.enum(ROOF_COLORS),
            halls: z
              .array(
                z.strictObject({
                  ring: SimpleRing,
                  /** So many equal gables side by side, their ridges along the ring's first side. */
                  spans: z.int().min(2).max(12).optional(),
                }),
              )
              .min(1),
          }),
        )
        .min(1),
      status: z.enum(['draft', 'verified']),
      sources: Sources,
    })
    .refine(({ buildings }) => new Set(buildings.map(({ id }) => id)).size === buildings.length, {
      message: 'a building is traced twice',
      path: ['buildings'],
    });

  return {
    TracedRoofs,
    Dish,
    LandmarkFact,
    Landmark,
    NameHistory,
    Event,
    TourStep,
    Tour,
    LandmarkArt,
    LandmarkPlan,
    Landcover,
    LaidGrounds,
    SiteDetail,
    Cemetery,
    Procession,
  };
}

export const {
  Dish,
  LandmarkFact,
  Landmark,
  NameHistory,
  Event,
  TourStep,
  Tour,
  LandmarkArt,
  LandmarkPlan,
  Landcover,
  LaidGrounds,
  TracedRoofs,
  Procession,
} = contentSchemas();
export type Dish = z.infer<typeof Dish>;
export type Procession = z.infer<typeof Procession>;
export type Landcover = z.infer<typeof Landcover>;
export type LaidGrounds = z.infer<typeof LaidGrounds>;
export type TracedRoofs = z.infer<typeof TracedRoofs>;
export type LandmarkPlan = z.infer<typeof LandmarkPlan>;
export type LandmarkArt = z.infer<typeof LandmarkArt>;
export type LandmarkFact = z.infer<typeof LandmarkFact>;
export type Landmark = z.infer<typeof Landmark>;
export type NameHistory = z.infer<typeof NameHistory>;
export type Event = z.infer<typeof Event>;
export type TourStep = z.infer<typeof TourStep>;
export type Tour = z.infer<typeof Tour>;

/**
 * A city's generated `<slug>.processions.json` (DATA.md §2 step 07): fluvial and street
 * processions, parades and outdoor Masses with resolved geography and annual schedules.
 */
const generatedEventBase = {
  id: z.string().min(1),
  title: LocalizedText,
  status: z.enum(['draft', 'verified']),
  season: z.string().min(1).optional(),
  label: LocalizedText.optional(),
  schedule: ProcessionSchedule,
  sources: Sources.optional(),
  follows: z.string().min(1).optional(),
};
const movingEventBase = { route: z.array(EventPoint).min(2), length_m: z.number().positive() };
const streetEventBase = {
  ...movingEventBase,
  segments: z
    .array(
      z
        .strictObject({
          id: OsmId,
          width_m: z.number().positive(),
          clear_m: z.number().positive().optional(),
          verge_m: z
            .strictObject({
              left: z.number().min(0).max(PROCESSION_LIMITS.verge),
              right: z.number().min(0).max(PROCESSION_LIMITS.verge),
            })
            .optional(),
          // Legacy symmetric allowance; new archives carry route-relative sides.
          sidewalk_m: z.number().min(0),
          sidewalks_m: z
            .strictObject({ left: z.number().min(0), right: z.number().min(0) })
            .optional(),
        })
        .refine(
          (s) => s.clear_m === undefined || s.clear_m <= s.width_m,
          'clear_m exceeds width_m',
        ),
    )
    .min(1),
  crowd_grounds: z.array(EventRing).optional(),
  blocked: z.array(EventRing),
  water: z.array(EventRing).optional(),
  bridges: z.array(EventRing).optional(),
};
export const CityProcessions = z.object({
  processions: z.array(
    z
      .discriminatedUnion('kind', [
        z.strictObject({
          ...generatedEventBase,
          ...movingEventBase,
          kind: z.literal('fluvial'),
          /** Where the pagoda stops, m along the route; the river beyond it holds the boats ahead. */
          landing_m: z.number().positive().optional(),
          /** Where the pagoda sets off, m along the route; the river behind it holds its followers. */
          departure_m: z.number().positive().optional(),
          crowd_ground: CrowdGround.optional(),
          banks: z.array(z.tuple([z.number().min(0), z.number().min(0)])).optional(),
          formation: ProcessionFormation.optional(),
        }),
        z.strictObject({
          ...generatedEventBase,
          ...streetEventBase,
          kind: z.literal('procession'),
          formation: StreetFormation.optional(),
        }),
        z.strictObject({
          ...generatedEventBase,
          ...streetEventBase,
          kind: z.literal('parade'),
          formation: ParadeFormation.optional(),
        }),
        z.strictObject({ ...generatedEventBase, kind: z.literal('mass'), site: ProcessionSite }),
      ])
      .superRefine((p, ctx) => {
        if (p.season && !p.label?.en?.trim())
          ctx.addIssue({
            code: 'custom',
            path: ['label'],
            message: 'a seasonal procession needs an English label',
          });
        if (p.kind === 'fluvial' && p.banks && p.banks.length !== p.route.length)
          ctx.addIssue({
            code: 'custom',
            path: ['banks'],
            message: 'one bank pair per route point',
          });
        if (
          (p.kind === 'procession' || p.kind === 'parade') &&
          p.segments.length !== p.route.length - 1
        )
          ctx.addIssue({
            code: 'custom',
            path: ['segments'],
            message: 'one source segment per route edge',
          });
        if (p.status === 'verified') {
          if (!p.sources)
            ctx.addIssue({
              code: 'custom',
              path: ['sources'],
              message: 'a verified procession needs sources',
            });
          if (
            [...Object.values(p.title), ...Object.values(p.label ?? {})].some((t) =>
              t.includes(TODO_VERIFY),
            )
          )
            ctx.addIssue({
              code: 'custom',
              path: ['title'],
              message: 'verified title or label contains TODO(verify)',
            });
        }
      }),
  ),
});
export type CityProcessions = z.infer<typeof CityProcessions>;
export type ProcessionRoute = CityProcessions['processions'][number];
export type FluvialRoute = Extract<ProcessionRoute, { kind: 'fluvial' }>;
export type StreetRoute = Extract<ProcessionRoute, { kind: 'procession' | 'parade' }>;
export type MassRoute = Extract<ProcessionRoute, { kind: 'mass' }>;

/** [west, south, east, north] in degrees. */
export const BBox = z
  .tuple([
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
    z.number().min(-180).max(180),
    z.number().min(-90).max(90),
  ])
  .refine(([, south, , north]) => south < north, { message: 'south must be less than north' });
export type BBox = z.infer<typeof BBox>;

/**
 * A city's traffic mix for the life layer (SPEC.md §4): per road class, relative weights of the
 * vehicle types seen there. It sets the look of simulated traffic; it is not traffic data.
 */
const weights = <T extends string>(types: readonly [T, ...T[]]) =>
  z
    .partialRecord(z.enum(types), z.number().min(0))
    .refine((w) => Object.values(w).some((v) => ((v as number | undefined) ?? 0) > 0), {
      message: 'at least one type needs a weight above 0',
    })
    .optional();
const VehicleWeights = weights(VEHICLE_TYPES);
const Compass = z.number().min(0).lt(360);

const PrevailingWindSchema = z.strictObject({
  /** Where the wind blows from, in compass degrees (0 north, 90 east). */
  from: Compass,
  strength: z.enum(WIND_STRENGTHS),
  manner: z.enum(WIND_MANNERS).optional(),
});

/** A span of the day in hours, starting before it ends. */
const HourSpanSchema = z
  .tuple([z.number().min(0).max(24), z.number().min(0).max(24)])
  .refine(([start, end]) => start < end, { message: 'start must come before end' });

const HarvestSchema = z.strictObject({
  dryingHours: HourSpanSchema,
  burningHours: HourSpanSchema.optional(),
  nightBurning: HourSpanSchema.optional(),
  tractors: z.boolean(),
  ducks: z.boolean(),
  source: z.string().min(1),
});

const StaggerSchema = z.strictObject({
  days: z.int().min(0).max(90),
  offSeason: z.number().min(0).max(1),
  source: z.string().min(1),
});

const MistSchema = z.strictObject({
  months: z.array(z.number().min(0).max(1)).length(12),
  source: z.string().min(1),
});

const MapView = z.strictObject({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  zoom: z.number().min(0).max(22),
});
/** The mountain that makes its own clouds (mountain.ts). */
const MountainSchema = z.strictObject({
  name: LocalizedText,
  altNames: z.array(z.string().min(1)).min(1).optional(),
  view: MapView,
  foot: z.number().min(0).max(9000),
  clouds: z.strictObject({
    hours: z
      .array(
        z.tuple([z.number().min(0).lt(24), z.number().min(0).max(1), z.number().min(0).max(9000)]),
      )
      .min(2)
      .refine((points) => points.every(([hour], i) => i === 0 || hour > points[i - 1]![0]), {
        message: 'hours must be ascending',
      }),
    months: z.array(z.number().min(0).max(1)).length(12),
    cap: z.array(z.number().min(0).max(1)).length(12),
  }),
  pours: z
    .strictObject({
      over: z.number().min(0).max(9000),
      hours: z
        .array(z.tuple([z.number().min(0).lt(24), z.number().min(0).max(1)]))
        .min(2)
        .refine((points) => points.every(([hour], i) => i === 0 || hour > points[i - 1]![0]), {
          message: 'hours must be ascending',
        }),
      months: z.array(z.number().min(0).max(1)).length(12),
      source: z.string().min(1),
      notes: z.string().optional(),
    })
    .optional(),
  rain: z
    .strictObject({
      river: z.strictObject({ name: LocalizedText, view: MapView }),
      meets: z.strictObject({ name: LocalizedText, view: MapView }).optional(),
      source: z.string().min(1),
      notes: z.string().optional(),
    })
    .optional(),
  falls: z
    .array(
      z.strictObject({
        name: LocalizedText,
        lip: LngLat,
        pool: LngLat,
        out: LngLat,
        half: z.tuple([z.number().positive().max(100), z.number().positive().max(100)]),
        view: MapView,
        source: z.string().min(1),
        notes: z.string().optional(),
      }),
    )
    .min(1)
    .optional(),
  source: z.string().min(1),
  notes: z.string().optional(),
}) satisfies z.ZodType<MountainConfig>;

/** `<city>.relief.json`: how high the ground lies (relief.ts). */
export const CityRelief = z.custom<Relief>(isRelief, 'invalid relief');

/** `<city>.hills.json`: the ridges and ravines of its mountain (hills.ts). */
export const CityHills = z.custom<Hills>(isHills, 'invalid hills');

/** `<city>.quarters.json`: what kind of place each part of the city is (quarters.ts). */
export const CityQuarters = z.custom<QuartersFile>(
  (value) => !!readQuarters(value),
  'invalid quarters',
);

/** `<city>.houses.json`, `<city>.beyond.json`: the map tiles that the archive beside it has something in (overlay-cover.ts). */
export const CityOverlayCover: z.ZodType<OverlayCover> = z
  .strictObject({
    z: z.int().nonnegative(),
    x: z.int().nonnegative(),
    y: z.int().nonnegative(),
    rows: z.array(z.string().regex(/^[.#]+$/)).min(1),
    from: z.int().nonnegative(),
  })
  .refine(
    ({ rows }) => rows.every((row) => row.length === rows[0]!.length),
    'rows differ in length',
  );

/** `<city>.roofs.json`: what color its roofs are (roof-colors.ts). */
export const CityRoofs = z.custom<PackedRoofColors>((value) => !!readRoofColors(unpackRoofColors(value)), 'invalid roof colors'); // prettier-ignore

/** `<city>.lay.json`: which way the plots of its fields lie (lay.ts). */
export const CityLay = z.custom<LayFile>((value) => {
  try {
    return !!decodeLay(value);
  } catch {
    return false;
  }
}, 'invalid lay');
/** `<city>.grounds.json`: a golf course, ponds, a landfill, large fields, hot springs and building sites that no map has (grounds.ts). */
export const CityGrounds = z.custom<Grounds>(isGrounds, 'invalid grounds');
/** `<city>.gatherings.json`: where its schools gather, and when (gatherings.ts). */
export const CityGatheringsFile = z.custom<CityGatherings>(isGatheringsShape, 'invalid gatherings');
/** `<city>.silt.json`: the rivers that carry the mountain's mud (silt.ts). */
export const CitySilt = z.custom<Silt>(isSilt, 'invalid silt');

const share = z.number().min(0).max(1);
/** A value for the middle of each month (climate.ts `monthlyAt`). */
const monthly = (value = share) => z.array(value).length(12);
const dye = z.string().regex(/^#[0-9a-f]{6}$/i, 'expected a color as #rrggbb');

/** Which names the map shows first and where they keep off (names.ts). */
export const Names = z.strictObject({
  first: z
    .array(LandmarkId)
    .min(1)
    .refine((all) => new Set(all).size === all.length, 'duplicate landmarks'),
  clear: z
    .array(
      z.strictObject({
        landmark: LandmarkId.optional(),
        area: z
          .tuple([
            z.number().min(-180).max(180),
            z.number().min(-90).max(90),
            z.number().min(-180).max(180),
            z.number().min(-90).max(90),
          ])
          .refine(([w, s, e, n]) => w < e && s < n, 'expected [west, south, east, north]'),
      }),
    )
    .max(32)
    .optional(),
});

/** Words that the walls' shader can write (`SIGN_LETTERS`). */
const wallSign = z
  .string()
  .regex(/^[A-Z0-9&'.-]+( [A-Z0-9&'.-]+)*$/, 'expected words in capitals')
  .max(FACADE_SIGN);

/** What a building's walls look like, for one that somebody described (facades.ts). */
export const Facade = z
  .strictObject({
    building: z.union([OsmAreaId, LandmarkId]),
    /** Whose walls they are, for whoever reads the pack. */
    name: z.string().min(1),
    color: dye.optional(),
    trim: dye.optional(),
    base: dye.optional(),
    glass: dye.optional(),
    material: z.enum(FACADE_MATERIALS).optional(),
    style: z.enum(FACADE_STYLES).optional(),
    ground: z.enum(FACADE_GROUNDS).optional(),
    storeys: z.int().min(1).max(60).optional(),
    height: z.number().min(2).max(255).optional(),
    old: z.literal(true).optional(),
    faces: z.array(z.number().min(0).lt(360)).min(1).max(FACADE_FACES).optional(),
    sign: wallSign.optional(),
    shops: z
      .array(
        z.strictObject({
          sign: wallSign.optional(),
          color: dye.optional(),
          ink: dye.optional(),
          front: z.enum(SHOP_FRONTS).optional(),
        }),
      )
      .min(1)
      .max(FACADE_SHOPS)
      .optional(),
    /** Who says so, or shows it. */
    source: Source,
  })
  .refine(({ shops, ground }) => !shops || !ground || ground === 'shops', {
    message: 'shops on a ground floor that has none',
    path: ['shops'],
  });

/** Whether the lower edge of what stands on steel is over where that begins, and under its upper edge. */
const stands = (foot: number, low: number, top: number) => foot <= low && low < top;

/** A big LED screen beside a street or on a roof (screens.ts). */
export const Screen = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'expected a slug'),
    /** The middle of its foot: off the street, and clear of the houses unless it is on the roof of one. */
    at: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
    facing: z.number().min(0).lt(360),
    width: z.number().min(3).max(20).optional(),
    tall: z.number().min(2).max(12).optional(),
    high: z.number().min(4).max(25).optional(),
    foot: z.number().min(0).max(25).optional(),
    hours: z
      .tuple([z.string().regex(CLOCK_TIME_PATTERN), z.string().regex(CLOCK_TIME_PATTERN)])
      .refine(([from, to]) => from !== to, { message: 'it is never on' })
      .optional(),
    /** Who says that it stands there, or that nobody does: "Illustrative: …". */
    source: z.string().min(1),
  })
  .refine(
    ({ tall = SCREEN.tall, high = SCREEN.high, foot = 0 }) =>
      stands(foot, high - tall / 2, high + tall / 2),
    { message: 'it reaches below its foot' },
  );

const boardLamps = z.array(z.number().min(0).max(1)).min(1).max(MOST_BOARD_LAMPS);
/** A big billboard beside a street or on a roof (billboards.ts). */
export const Billboard = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'expected a slug'),
    /** The middle of its foot: off the street, and clear of the houses unless it is on the roof of one. */
    at: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
    facing: z.number().min(0).lt(360),
    width: z.number().min(6).max(24).optional(),
    low: z.number().min(2).max(28).optional(),
    top: z.number().min(6).max(30).optional(),
    foot: z.number().min(0).max(28).optional(),
    single: z.boolean().optional(),
    empty: z.boolean().optional(),
    /** Its floodlights, by their places along either edge; `{}` if it has none. An empty one's burn for nobody. */
    lamps: z
      .strictObject({
        top: boardLamps.optional(),
        foot: boardLamps.optional(),
        reach: z.number().min(0.3).max(4).optional(),
      })
      .optional(),
    /** Who says that it stands there, or that nobody does: "Illustrative: …". */
    source: z.string().min(1),
  })
  .refine(({ low = BILLBOARD.low, top = BILLBOARD.top, foot = 0 }) => stands(foot, low, top), {
    message: 'its lower edge has to be over its foot and under its upper edge',
  });

const treeYear = {
  flowers: z
    .strictObject({
      color: dye,
      months: monthly(),
      carpet: share,
      fluff: z.literal(true).optional(),
    })
    .optional(),
  leaves: monthly().optional(),
  young: dye.optional(),
  turning: z.strictObject({ color: dye, months: monthly() }).optional(),
};
/** What is wrong with a kind whose new leaves have a color but never come out. */
const sproutsUnseen = (kind: Pick<TreeSpecies, 'young' | 'leaves'>, ctx: z.RefinementCtx) => {
  if (kind.young && !kind.leaves)
    ctx.addIssue({
      code: 'custom',
      path: ['young'],
      message: 'only a tree that loses its leaves grows new ones',
    });
};
const TreeSpeciesSchema = z
  .strictObject({
    name: z.string().min(1),
    look: z.enum(TREE_LOOKS),
    share: z.number().gt(0).max(1),
    ...treeYear,
    source: z.string().min(1),
  })
  .superRefine((kind, ctx) => {
    sproutsUnseen(kind, ctx);
    if (kind.look !== 'palm' && kind.look !== 'needle') return;
    for (const field of ['flowers', 'leaves', 'turning'] as const)
      if (kind[field])
        ctx.addIssue({
          code: 'custom',
          path: [field],
          message: 'palms and conifers are drawn the same all year',
        });
  }) satisfies z.ZodType<TreeSpecies>;

const SpeciesListSchema = z
  .array(TreeSpeciesSchema)
  .max(MOST_TREE_SPECIES)
  .superRefine((kinds, ctx) => {
    for (const look of TREE_LOOKS) {
      const shares = kinds.filter((kind) => kind.look === look).map((kind) => kind.share);
      if (shares.reduce((sum, own) => sum + own, 0) > 1 + 1e-9)
        ctx.addIssue({
          code: 'custom',
          message: `the kinds that look ${look} have shares above 1`,
        });
    }
  });

/** Each has a crown and a part of the shaders' kinds to itself, by its look. */
const OldTreesSchema = z.strictObject({
  share: z.number().gt(0).max(1),
  kinds: z
    .array(
      z
        .strictObject({
          name: z.string().min(1),
          look: z.enum(OLD_TREE_LOOKS),
          share: z.number().gt(0).max(1),
          ...treeYear,
          source: z.string().min(1),
        })
        .superRefine(sproutsUnseen),
    )
    .min(1)
    .refine((kinds) => new Set(kinds.map(({ look }) => look)).size === kinds.length, {
      message: 'each look is one kind of old tree',
    })
    .refine((kinds) => kinds.reduce((sum, kind) => sum + kind.share, 0) <= 1 + 1e-9, {
      message: 'the old trees have shares above 1',
    }),
  roosts: z.strictObject({ source: z.string().min(1) }).optional(),
}) satisfies z.ZodType<OldTrees>;

const PlaceMixSchema = z.strictObject({
  of: z
    .record(z.string().min(1), z.number().gt(0).max(1))
    .refine((of) => Object.values(of).reduce((sum, share) => sum + share, 0) <= 1 + 1e-9, {
      message: 'the trees of a place have shares above 1',
    }),
  planted: share.optional(),
  source: z.string().min(1),
});

const ShowersSchema = z.strictObject({
  rainyDays: z.array(z.number().min(0).max(31)).length(12),
  kinds: z
    .strictObject({
      shares: z
        .record(z.enum(RAIN_KINDS), monthly())
        .refine(
          (shares) => shares.drizzle.every((_, i) => RAIN_KINDS.some((kind) => shares[kind][i]!)),
          { message: 'needs a kind with a weight above 0 in every month' },
        ),
      source: z.string().min(1),
    })
    .optional(),
  source: z.string().min(1),
});

const CloudsSchema = z.strictObject({
  looks: z.array(z.enum(CLOUD_LOOKS)).length(12),
  gray: monthly(),
  source: z.string().min(1),
});

const FloodsSchema = z.strictObject({
  lowlands: z
    .array(
      z.strictObject({
        name: z.string().min(1),
        at: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
        radius: z.number().min(10).max(3000),
      }),
    )
    .min(1)
    .max(MAX_LOWLANDS),
  source: z.string().min(1),
  notes: z.string().optional(),
});

const calendarOf = <Stage extends string>(stages: readonly Stage[]) =>
  z
    .array(
      z.strictObject({
        from: z
          .string()
          .refine((from) => cropDate(from) !== undefined, 'expected canonical real MM-DD'),
        stage: z.enum(stages),
      }),
    )
    .min(2);
const startsYearly = (
  { calendar }: { calendar: readonly { from: string }[] },
  ctx: z.RefinementCtx,
) => {
  const seen = new Set<string>();
  calendar.forEach(({ from }, i) => {
    if (seen.has(from))
      ctx.addIssue({
        code: 'custom',
        path: ['calendar', i, 'from'],
        message: 'duplicate stage start',
      });
    seen.add(from);
  });
  if (!calendar.some(({ from }) => from !== '02-29'))
    ctx.addIssue({
      code: 'custom',
      path: ['calendar'],
      message: 'needs an annually occurring stage start',
    });
};
const CropAreas = z
  .array(
    z.strictObject({
      share: z.number().min(0).max(1),
      bounds: BBox.refine(([west, , east]) => west < east, {
        message: 'west must be less than east',
      }).optional(),
    }),
  )
  .min(1);
export const UplandSchema = z.strictObject({
  areas: CropAreas,
  plants: z
    .partialRecord(z.enum(UPLAND_PLANTS), z.number().min(0))
    .refine((plants) => Object.values(plants).some((weight) => weight > 0), {
      message: 'needs a plant with a weight above 0',
    }),
  source: z.string().min(1),
  notes: z.string().optional(),
}) satisfies z.ZodType<UplandConfig>;
const sourced = { source: z.string().min(1), notes: z.string().optional() };
const fieldShare = z.number().min(0).max(1);
export const GardenSchema = z.strictObject({ share: fieldShare, ...sourced }) satisfies z.ZodType<GardenConfig>; // prettier-ignore
export const PastureSchema = z.strictObject({ areas: CropAreas, ...sourced }) satisfies z.ZodType<PastureConfig>; // prettier-ignore
export const HedgeSchema = z.strictObject({ share: fieldShare, tree: z.string().min(1), ...sourced }) satisfies z.ZodType<HedgeConfig>; // prettier-ignore
export const StripsSchema = z.strictObject({
  areas: z
    .array(
      z.strictObject({
        middle: LngLat,
        bearing: z.number().min(0).lt(180),
        // Some farms long and wide at the least; the plots' texture has room for so many (renderer fields/lay.ts).
        size: z.tuple([z.number().min(200).max(4000), z.number().min(200).max(4000)]),
      }),
    )
    .min(1)
    .max(4),
  plants: z
    .partialRecord(z.enum(STRIP_PLANTS), z.number().min(0))
    .refine((plants) => Object.values(plants).some((weight) => weight > 0), {
      message: 'needs a plant with a weight above 0',
    }),
  stagger: StaggerSchema.optional(),
  ...sourced,
}) satisfies z.ZodType<StripsConfig>;
export const FieldCropSchema = z
  .strictObject({
    plant: z.enum(FIELD_PLANTS),
    areas: CropAreas,
    calendar: calendarOf(FIELD_STAGES),
    stagger: StaggerSchema.optional(),
    source: z.string().min(1),
    notes: z.string().optional(),
  })
  .superRefine(startsYearly) satisfies z.ZodType<FieldCropConfig>;
export const CropCalendarSchema = z
  .strictObject({
    calendar: calendarOf(CROP_STAGES),
    source: z.string().min(1),
    notes: z.string().optional(),
    harvest: HarvestSchema.optional(),
    stagger: StaggerSchema.optional(),
  })
  .superRefine(startsYearly) satisfies z.ZodType<CropCalendar>;

/** A city's seasonal wind and optional crop calendar (climate.ts). */
export const Climate = z
  .strictObject({
    wind: z.array(
      PrevailingWindSchema.extend({
        name: z.string().min(1).optional(),
        months: z.array(z.int().min(1).max(12)).min(1),
        cool: z.boolean().optional(),
      }),
    ),
    default: PrevailingWindSchema,
    source: z.string().min(1),
    crops: z
      .strictObject({
        rice: CropCalendarSchema.optional(),
        others: z.array(FieldCropSchema).min(1).optional(),
        upland: UplandSchema.optional(),
        gardens: GardenSchema.optional(),
        pastures: PastureSchema.optional(),
        hedges: HedgeSchema.optional(),
        strips: StripsSchema.optional(),
        whirls: z.strictObject(sourced).optional(),
        lay: z.literal(true).optional(),
      })
      .refine(({ rice, ...others }) => Object.values(others).every((of) => !of) || !!rice, {
        path: ['rice'],
        message: 'needs rice, whose farms they take some of',
      })
      .refine(({ gardens, lay }) => !gardens || !!lay, {
        path: ['gardens'],
        message: 'needs lay, which says what lies beside water',
      })
      .refine(({ strips, lay }) => !strips || !!lay, {
        path: ['strips'],
        message: 'needs lay, among whose lines they lie',
      })
      .superRefine(({ strips, others }, ctx) => {
        for (const plant of FIELD_PLANTS)
          if (strips?.plants[plant] && !others?.some((crop) => crop.plant === plant))
            ctx.addIssue({
              code: 'custom',
              path: ['strips', 'plants', plant],
              message: 'has no calendar in others',
            });
      })
      .optional(),
    mist: MistSchema.optional(),
    showers: ShowersSchema.optional(),
    clouds: CloudsSchema.optional(),
    floods: FloodsSchema.optional(),
    mountain: MountainSchema.optional(),
    trees: z
      .strictObject({
        mix: z
          .partialRecord(z.enum(TREE_LOOKS), z.number().min(0))
          .refine((mix) => Object.values(mix).some((weight) => weight > 0), {
            message: 'needs a look with a weight above 0',
          }),
        kinds: SpeciesListSchema.optional(),
        banks: z
          .strictObject({
            name: z.string().min(1),
            look: z.literal('bamboo'),
            share: z.number().gt(0).max(1),
            leaves: treeYear.leaves,
            young: treeYear.young,
            turning: treeYear.turning,
            source: z.string().min(1),
          })
          .superRefine(sproutsUnseen)
          .optional(),
        old: OldTreesSchema.optional(),
        shower: z.strictObject({ months: monthly(), source: z.string().min(1) }).optional(),
        floor: z.strictObject({ leaves: monthly(), source: z.string().min(1) }).optional(),
        creeks: z
          .strictObject({ share: z.number().gt(0).max(1), source: z.string().min(1) })
          .optional(),
        places: z.partialRecord(z.enum(TREE_PLACES), PlaceMixSchema).optional(),
        source: z.string().min(1),
      })
      .refine((trees) => treeKinds(trees).length <= MOST_TREE_SPECIES, {
        message: `more than ${MOST_TREE_SPECIES} kinds of tree, with those of the banks and the old ones`,
      })
      .superRefine(({ mix, kinds = [], places = {} }, ctx) => {
        for (const [place, { of }] of Object.entries(places))
          for (const name of Object.keys(of)) {
            const look = kinds.find((kind) => kind.name === name)?.look ?? name;
            if (!((mix as Record<string, number | undefined>)[look]! > 0))
              ctx.addIssue({
                code: 'custom',
                path: ['places', place, 'of', name],
                message: 'neither one of the kinds nor a look in the mix',
              });
          }
      })
      .optional(),
    grass: z.strictObject({ dry: monthly(), source: z.string().min(1) }).optional(),
    overgrowth: z.strictObject({ months: monthly(), source: z.string().min(1) }).optional(),
    rivers: z
      .strictObject({
        level: monthly(z.number().min(-1).max(1)),
        tide: z
          .strictObject({
            lag: z.number().min(0).max(12.42),
            reach: z
              .strictObject({
                at: LngLat,
                full: z.number().nonnegative(),
                none: z.number().positive(),
              })
              .refine(({ full, none }) => none > full, 'the tide ends before it is weaker'),
            river: z.strictObject({ name: LocalizedText, view: MapView }),
            source: z.string().min(1),
            notes: z.string().min(1).optional(),
          })
          .optional(),
        plants: z
          .strictObject({
            ...{ bloom: monthly(), jams: monthly(), weeds: monthly() },
            source: z.string().min(1),
            notes: z.string().min(1).optional(),
          })
          .optional(),
        source: z.string().min(1),
      })
      .optional(),
    termites: z.strictObject({ months: monthly(), source: z.string().min(1) }).optional(),
    swallows: z.strictObject({ months: monthly(), source: z.string().min(1) }).optional(),
    runoff: z.strictObject({ source: z.string().min(1) }).optional(),
  })
  .superRefine((climate, ctx) => {
    const tree = climate.crops?.hedges?.tree;
    if (tree && !climate.trees?.kinds?.some(({ name }) => name === tree))
      ctx.addIssue({
        code: 'custom',
        path: ['crops', 'hedges', 'tree'],
        message: `${tree} is none of climate.trees.kinds`,
      });
    if (climate.mountain?.rain && !climate.rivers)
      ctx.addIssue({
        code: 'custom',
        path: ['mountain', 'rain'],
        message: 'rain on the mountain raises the rivers: climate.rivers is missing',
      });
    const seen = new Set<number>();
    climate.wind.forEach((season, i) => {
      for (const month of season.months) {
        if (seen.has(month)) {
          ctx.addIssue({
            code: 'custom',
            path: ['wind', i, 'months'],
            message: `month ${month} is in two seasons`,
          });
        }
        seen.add(month);
      }
    });
  }) satisfies z.ZodType<ClimateConfig>;

/** A daily rhythm curve (rhythm.ts): [hour 0–24, share 0–1] points, hours ascending. */
const RhythmCurve = z
  .array(z.tuple([z.number().min(0).lt(24), z.number().min(0).max(1)]))
  .min(1)
  .refine((points) => points.every(([hour], i) => i === 0 || hour > points[i - 1]![0]), {
    message: 'hours must be ascending',
  });

/**
 * How many homes have come so far in an evening (rhythm.ts `EveningConfig`): [hour 12–36, share]
 * points, both ascending.
 */
const EveningCurve = z
  .array(z.tuple([z.number().min(12).max(36), z.number().min(0).max(1)]))
  .min(2)
  .refine((points) => points.every(([hour], i) => i === 0 || hour > points[i - 1]![0]), {
    message: 'hours must be ascending',
  });
const RisingCurve = EveningCurve.refine(
  (points) => points.every(([, share], i) => i === 0 || share >= points[i - 1]![1]),
  { message: 'shares must not fall' },
);

/** Curves by agent kind, and by district as factors on the people out (rhythm.ts). */
const CityRhythm = z.partialRecord(z.enum([...RHYTHM_KINDS, ...RHYTHM_DISTRICTS]), RhythmCurve);

const ClockTime = z.string().regex(CLOCK_TIME_PATTERN, 'expected HH:MM');
const Weekdays = z
  .array(z.int().min(0).max(6))
  .min(1)
  .refine((days) => new Set(days).size === days.length, { message: 'duplicate weekday' });

/** An interaction site: a mapped OSM feature annotated by the city pack, or a sourced point. */
export const LifeSite = z
  .strictObject({
    id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a kebab-case id'),
    kind: z.enum(LIFE_SITE_KINDS),
    osm_id: z
      .string()
      .regex(/^osm:(node|way|relation)\/\d+$/)
      .optional(),
    position: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).optional(),
    modes: z.array(z.enum(TRANSIT_MODES)).min(1).optional(),
    covered: z.boolean().optional(),
    source: z.string().min(1),
  })
  .superRefine((site, ctx) => {
    if (!!site.osm_id === !!site.position)
      ctx.addIssue({ code: 'custom', message: 'provide either osm_id or position' });
    if (site.kind !== 'shelter' && !site.modes?.length)
      ctx.addIssue({
        code: 'custom',
        path: ['modes'],
        message: 'transit sites require vehicle modes',
      });
    if (site.kind === 'shelter' && site.covered === false)
      ctx.addIssue({ code: 'custom', path: ['covered'], message: 'a shelter is covered' });
  }) satisfies z.ZodType<LifeSiteConfig>;

/**
 * A city's life beyond traffic mix and winds: its daily rhythm, and when places fill up
 * (rhythm.ts).
 */
const MonthDaySchema = z
  .strictObject({ month: z.int().min(1).max(12), day: z.int().min(1).max(31) })
  .refine(validMonthDay, 'expected a real month/day');
export const EmojiSubjectSchema = z.enum(EMOJI_SUBJECTS);
export const EmojiMoodSchema = z.enum(EMOJI_MOODS);
export const SeasonEmojiEntrySchema = z
  .strictObject({
    mood: EmojiMoodSchema,
    subjects: z
      .array(EmojiSubjectSchema)
      .min(1)
      .refine((subjects) => !subjects.includes('bird'), 'birds do not support seasonal emoji')
      .refine(
        (subjects) => !subjects.some((subject) => THINGS_MOODS[subject]),
        'clouds and water do not support seasonal emoji',
      )
      .refine((subjects) => new Set(subjects).size === subjects.length, 'duplicate emoji subject'),
    hours: z
      .tuple([z.int().min(0).max(1439), z.int().min(0).max(1440)])
      .refine(([from, to]) => from !== to, 'empty emoji hour window')
      .optional(),
    days: z
      .array(MonthDaySchema)
      .min(1)
      .max(4)
      .refine(
        (days) => new Set(days.map((d) => `${d.month}/${d.day}`)).size === days.length,
        'duplicate emoji date',
      )
      .optional(),
    figure: z.enum(['adult', 'child']).optional(),
    weight: z.number().positive().max(5).default(1),
  })
  .superRefine((entry, ctx) => {
    const person = entry.subjects.length === 1 && entry.subjects[0] === 'person';
    if (entry.figure && !person)
      ctx.addIssue({ code: 'custom', path: ['figure'], message: 'figure requires only person' });
    if (DRINKING_MOODS.some((mood) => mood === entry.mood)) {
      const hours = entry.hours;
      if (
        !person ||
        entry.figure !== 'adult' ||
        !hours ||
        hours[0] < EMOJI_EVENING.start ||
        (hours[1] < hours[0] && hours[1] > EMOJI_EVENING.end)
      )
        ctx.addIssue({
          code: 'custom',
          message: 'drinking requires adult people and evening hours',
        });
    }
  }) satisfies z.ZodType<SeasonEmojiEntry>;
export const SeasonWindowSchema = z.union([
  z.strictObject({ from: MonthDaySchema, to: MonthDaySchema }),
  z.strictObject({
    anchor: z.strictObject({
      month: z.int().min(1).max(12),
      weekday: z.int().min(0).max(6),
      nth: z.int().min(1).max(5),
      offset_days: z.int().min(-31).max(31),
    }),
    days_before: z.int().min(0).max(60),
    days_after: z.int().min(0).max(60),
  }),
]) satisfies z.ZodType<SeasonWindow>;
const NthWeekdaySchema = z.strictObject({
  month: z.int().min(1).max(12),
  weekday: z.int().min(0).max(6),
  nth: z.int().min(1).max(5),
  offset_days: z.int().min(-31).max(31),
}) satisfies z.ZodType<NthWeekday>;
const HoursOfDay = z
  .tuple([z.int().min(0).max(1440), z.int().min(0).max(1440)])
  .refine(([from, to]) => from < to, 'it ends after it begins, on the same day');
/** What the city's schools gather for, and when (gatherings.ts). */
export const GatheringsSchema = z.strictObject({
  calendar: z.strictObject({
    terms: z
      .array(z.strictObject({ from: MonthDaySchema, to: MonthDaySchema }))
      .min(1)
      .max(8),
    holidays: z.array(z.union([MonthDaySchema, NthWeekdaySchema])).max(40),
    sources: Sources,
  }),
  ceremony: z
    .strictObject({
      weekday: z.int().min(1).max(5),
      at: z.int().min(300).max(1080),
      flag: z.literal('PH'),
      also: z
        .array(z.strictObject({ school: OsmAreaId, near: LngLat }))
        .min(1)
        .optional(),
      uniforms: z
        .array(z.strictObject({ school: OsmAreaId, shirt: dye, legs: dye }))
        .min(1)
        .optional(),
      sources: Sources,
    })
    .optional(),
  venues: z
    .array(
      z
        .strictObject({
          id: z.string().regex(/^[a-z][a-z0-9-]*$/),
          title: LocalizedText,
          stand: z
            .strictObject({
              center: LngLat,
              length_m: z.number().min(10).max(250),
              depth_m: z.number().min(4).max(60),
              height_m: z.number().min(1).max(40),
            })
            .optional(),
          track: z.strictObject({
            center: LngLat,
            bearing: z.number().min(0).lt(180),
            length_m: z.number().min(60).max(220),
            width_m: z.number().min(30).max(120),
            lanes: z.int().min(4).max(10),
            lane_m: z.number().min(0.9).max(1.5),
            surface: z.enum(TRACK_SURFACES).optional(),
          }),
          field: z.strictObject({
            center: LngLat,
            length_m: z.number().min(20).max(120),
            width_m: z.number().min(10).max(90),
          }),
          meets: z
            .strictObject({
              starts: z.array(NthWeekdaySchema).min(1).max(12),
              days: z.int().min(1).max(7),
              hours: HoursOfDay,
            })
            .optional(),
          practice: z
            .strictObject({
              joggers: HoursOfDay.optional(),
              classes: HoursOfDay.optional(),
              games: HoursOfDay.optional(),
            })
            .refine((on) => Object.values(on).some(Boolean), 'something goes on')
            .optional(),
          since: z.int().optional(),
          sources: Sources,
        })
        .refine(
          ({ track: { length_m, width_m, lanes, lane_m } }) =>
            length_m > width_m && width_m > 2.5 * lanes * lane_m,
          'an oval is longer than it is wide, and has ground within its lanes',
        )
        .refine(({ meets, stand }) => !meets || stand, 'a meet is watched from a stand'),
    )
    .min(1)
    .max(8)
    .optional(),
  climb: z
    .strictObject({
      title: LocalizedText,
      trail: z.string().regex(/^osm:way\/\d+$/),
      camp: LngLat,
      groups: z.int().min(1).max(4),
      each: z.int().min(1).max(12),
      hours: z
        .strictObject({ up: HoursOfDay, climb: HoursOfDay, back: HoursOfDay, down: HoursOfDay })
        .refine(
          ({ climb, back, down }) => climb[1] <= back[0] && back[1] <= down[0],
          'they climb, come back and go down one after the other',
        ),
      sources: Sources,
    })
    .optional(),
}) satisfies z.ZodType<GatheringsConfig>;
const SeasonPlaces = z
  .array(z.enum(SEASON_ANCHOR_KINDS))
  .min(1)
  .refine((places) => new Set(places).size === places.length, 'duplicate place kind');
const SeasonGeometryId = z.string().regex(/^[a-z][a-z0-9-]*$/);
const SeasonInstallationBase = {
  id: SeasonGeometryId,
  anchor: OsmId,
  label: z.string().trim().min(1),
  sources: Sources,
  grounds: SeasonGeometryId.optional(),
};
export const SeasonGroundsSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9-]*$/),
  anchor: OsmAreaId,
  // Reuse the simple, closed, nonzero-area ring contract from plan-view structures.
  ring: SiteStructure.shape.ring.max(64),
  sources: Sources,
}) satisfies z.ZodType<SeasonGrounds>;
export const FireworksSchema = z.strictObject({
  label: z.string().trim().min(1),
  variants: z
    .array(z.enum(FIREWORK_VARIANTS))
    .min(1)
    .max(FIREWORK_VARIANTS.length)
    .refine((v) => new Set(v).size === v.length, 'duplicate firework variants'),
}) satisfies z.ZodType<FireworksConfig>;
export const SeasonShowSchema = z
  .strictObject({
    id: SeasonGeometryId,
    kind: z.enum(SEASON_SHOWS),
    label: z.string().trim().min(1),
    path: z.array(MercatorPosition).min(1).max(64),
    hours: z.tuple([z.int().min(0).max(1440), z.int().min(0).max(1440)]),
    days: z.array(z.int().min(-60).max(60)).min(1).optional(),
    count: z.int().min(1).max(400).optional(),
    grounds: z.array(SiteStructure.shape.ring.max(64)).min(1).max(8).optional(),
    sources: Sources,
  })
  .refine(({ hours: [from, to] }) => from < to, 'a show ends after it begins, on the same day')
  .refine((v) => v.kind === 'dance' || v.path.length > 1, 'only dancers may stay in one place')
  .refine((v) => (v.kind === 'concert') === !!v.grounds, 'a concert, and nothing else, has grounds')
  .refine((v) => v.kind !== 'concert' || v.path.length === 2, 'a concert has a stage and an end') satisfies z.ZodType<SeasonShow>; // prettier-ignore
const SeasonId = z
  .string()
  .regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'expected a lowercase slug')
  .refine((id) => id !== 'auto' && id !== NO_SEASON, 'auto and none are reserved');
/** From one minute of the day to another, over midnight if the second is the smaller. */
const DayMinutes = z
  .tuple([z.int().min(0).max(1439), z.int().min(0).max(1439)])
  .refine(([from, to]) => from !== to, 'hours must describe a nonempty window');
/** When a bell rings, in minutes past midnight. */
const BellMinutes = z
  .array(z.int().min(0).max(1439))
  .min(1)
  .max(8)
  .refine((v) => new Set(v).size === v.length, 'duplicate bell times');
const ChristmasSchema = z.strictObject({
  carolers: z.strictObject({ hours: DayMinutes }).optional(),
  pastoras: z.strictObject({ hours: DayMinutes }).optional(),
  dawn: z
    .strictObject({
      from: MonthDaySchema,
      to: MonthDaySchema,
      mass: DayMinutes.refine(([from, to]) => from < to, 'a Mass ends after it begins'),
      bells: BellMinutes.optional(),
      landmarks: z
        .array(z.string().regex(/^landmark\/[a-z0-9-]+$/, 'expected landmark/<slug>'))
        .min(1)
        .max(16)
        .refine((v) => new Set(v).size === v.length, 'duplicate landmarks'),
    })
    // The map follows a dawn Mass from the first who set out (festive/christmas/hours.ts).
    .refine(
      ({ mass: [from, to], bells = [] }) => bells.every((at) => at >= from - 45 && at < to),
      'the bells ring from 45 minutes before a dawn Mass until its end',
    )
    .optional(),
  feast: z.strictObject({ eve: MonthDaySchema, hours: DayMinutes }).optional(),
}) satisfies z.ZodType<SeasonChristmas>;
const MAX_SEASON_INSTALLATIONS = 32;
/** How many days a season's last is after its first, in a leap year if that makes more. */
function lengthOf({ from, to }: Extract<SeasonWindow, { from: MonthDay }>) {
  const wraps = from.month * 32 + from.day > to.month * 32 + to.day;
  return epochDay(2000, to.month, to.day) - epochDay(2000 - Number(wraps), from.month, from.day);
}
export const Season = z
  .strictObject({
    id: SeasonId,
    title: LocalizedText,
    window: SeasonWindowSchema,
    moment: z.strictObject({ day: z.int(), at: z.int().min(0).max(1439) }).optional(),
    includes: z.array(SeasonId).min(1).optional(),
    emoji: z.array(SeasonEmojiEntrySchema).min(1).max(20).optional(),
    fireworks: FireworksSchema.optional(),
    grounds: z
      .array(SeasonGroundsSchema)
      .min(1)
      .max(16)
      .refine(
        (grounds) => new Set(grounds.map((g) => g.id)).size === grounds.length,
        'duplicate grounds ids',
      )
      .optional(),
    installations: z
      .array(
        z.discriminatedUnion('kind', [
          z
            .strictObject({
              ...SeasonInstallationBase,
              anchor: OsmAreaId,
              grounds: SeasonGeometryId,
              kind: z.literal('access-path'),
              style: z.enum(['walkway', 'driveway', 'parking']),
              width_m: z.number().min(1).max(12),
              points: z
                .array(MercatorPosition)
                .min(2)
                .max(32)
                .refine(
                  (points) =>
                    points
                      .slice(1)
                      .every((p, i) => p[0] !== points[i]![0] || p[1] !== points[i]![1]),
                  'empty access segment',
                ),
            })
            .refine(
              (v) => v.style !== 'parking' || v.width_m >= 5.5,
              'parking requires bays and access',
            ),
          z.strictObject({
            ...SeasonInstallationBase,
            anchor: OsmAreaId,
            grounds: SeasonGeometryId,
            kind: z.literal('carnival'),
            components: z
              .array(CarnivalComponentSchema)
              .min(1)
              .max(48)
              .refine(
                (v) => new Set(v.map((c) => c.id)).size === v.length,
                'duplicate carnival components',
              )
              .refine((v) => v.filter((c) => c.style === 'midway').length <= 1, 'only one midway'),
            rides: z
              .array(CarnivalRideSchema)
              .min(1)
              .max(16)
              .refine((v) => new Set(v.map((c) => c.id)).size === v.length, 'duplicate rides')
              .optional(),
            hours: DayMinutes.optional(),
          }),
          z.strictObject({
            ...SeasonInstallationBase,
            kind: z.literal('christmas-tree'),
            radius_m: z.number().min(1).max(12),
            hours: DayMinutes.optional(),
          }),
          z.strictObject({
            ...SeasonInstallationBase,
            kind: z.literal('light-string'),
            layout: z.enum(['paths', 'perimeter', 'building-perimeter', 'canopy']),
            spacing_m: z.number().min(0.75).max(12),
            mount: z.literal('canopy').optional(),
            bulb_spacing_m: z.number().min(0.3).max(3).optional(),
            palette: z.enum(['warm', 'christmas']).optional(),
            exclude_tree_crowns: z.boolean().optional(),
          }),
          z.strictObject({
            ...SeasonInstallationBase,
            kind: z.literal('decorated-canopy'),
            trees: z.enum(['inside', 'overlapping']).optional(),
          }),
        ]),
      )
      .min(1)
      .max(MAX_SEASON_INSTALLATIONS)
      .refine((v) => new Set(v.map((i) => i.id)).size === v.length, 'duplicate installation ids')
      .optional(),
    lanterns: z
      .strictObject({
        label: z.string().trim().min(1),
        shape: z.literal('star'),
        near: SeasonPlaces.optional(),
        radius_m: z.number().min(50).max(3000).optional(),
      })
      .refine(
        (v) => (v.near === undefined) === (v.radius_m === undefined),
        'give near and radius_m together',
      )
      .optional(),
    bunting: z
      .strictObject({
        label: z.string().trim().min(1),
        near: SeasonPlaces,
        radius_m: z.number().min(50).max(1000),
        spacing_m: z.number().min(15).max(80),
        corridors: z
          .array(BuntingCorridorSchema)
          .min(1)
          .max(32)
          .refine((v) => new Set(v.map((c) => c.id)).size === v.length, 'duplicate corridor ids')
          .optional(),
      })
      .optional(),
    stalls: z
      .strictObject({
        label: z.string().trim().min(1),
        near: SeasonPlaces,
        radius_m: z.number().min(50).max(600),
        per_tile: z.int().min(1).max(24),
      })
      .optional(),
    candles: z
      .strictObject({
        label: z.string().trim().min(1),
        share: z.number().gt(0).max(1),
        bells: BellMinutes.optional(),
      })
      .optional(),
    visitors: z
      .strictObject({
        label: z.string().trim().min(1),
        share: z.number().gt(0).max(1),
        per_grave_family: z
          .tuple([z.int().min(1).max(8), z.int().min(1).max(8)])
          .refine(([min, max]) => min <= max, 'expected [min, max]'),
        max_per_tile: z.int().min(1).max(150),
        hours: RhythmCurve,
      })
      .optional(),
    congregations: z
      .strictObject({
        label: z.string().trim().min(1),
        landmarks: z
          .array(z.string().regex(/^landmark\/[a-z0-9-]+$/, 'expected landmark/<slug>'))
          .min(1)
          .max(16)
          .refine((v) => new Set(v).size === v.length, 'duplicate landmarks'),
        extra: z.int().min(1).max(100),
        hours: RhythmCurve,
      })
      .optional(),
    revels: z
      .strictObject({
        label: z.string().trim().min(1),
        eve: MonthDaySchema,
        hours: RhythmCurve,
        gathers: z
          .array(z.strictObject({ at: LngLat, radius_m: z.number().min(6).max(60) }))
          .max(12)
          .optional(),
      })
      .optional(),
    vigils: z
      .array(
        z.strictObject({
          eve: MonthDaySchema,
          until_min: z.int().min(1).max(360),
          share: z.number().gt(0).max(1),
        }),
      )
      .min(1)
      .max(8)
      .optional(),
    shows: z
      .array(SeasonShowSchema)
      .min(1)
      .max(16)
      .refine((v) => new Set(v.map((show) => show.id)).size === v.length, 'duplicate shows')
      .optional(),
    christmas: ChristmasSchema.optional(),
    gathering: z.enum(GATHERINGS).optional(),
    sources: Sources,
  })
  .superRefine((season, ctx) => {
    const { window, christmas } = season;
    const days = [
      ...[season.revels?.eve, ...(season.vigils ?? []).map(({ eve }) => eve)],
      ...[christmas?.feast?.eve, christmas?.dawn?.from, christmas?.dawn?.to],
    ];
    for (const date of days) {
      const day = date && occurrence(2001, date);
      if (day !== undefined && !seasonContains(window, 2001, day))
        ctx.addIssue({ code: 'custom', message: "an eve must be one of the season's days" });
    }
    const { from, to } = christmas?.dawn ?? {};
    if (from && to && from.month * 32 + from.day > to.month * 32 + to.day)
      ctx.addIssue({
        code: 'custom',
        path: ['christmas', 'dawn'],
        message: 'the dawn Masses end after they begin, in the same year',
      });
    // The first and the last day of the season, counted as a show's are (`seasonDay`).
    const [first, last] =
      'from' in window ? [-lengthOf(window), 0] : [-window.days_before, window.days_after];
    if (season.moment && (season.moment.day < first || season.moment.day > last))
      ctx.addIssue({
        code: 'custom',
        path: ['moment', 'day'],
        message: "a season's moment must be on one of its days",
      });
    for (const [index, show] of (season.shows ?? []).entries())
      if (show.days?.some((day) => day < first || day > last))
        ctx.addIssue({
          code: 'custom',
          path: ['shows', index, 'days'],
          message: "a show's days must be days of its season",
        });
    for (const [index, entry] of (season.emoji ?? []).entries())
      for (const date of entry.days ?? [])
        for (let year = 2000; year < 2400; year++) {
          const day = occurrence(year, date);
          if (day === undefined) continue;
          if (!seasonContains(season.window, year, day)) {
            ctx.addIssue({
              code: 'custom',
              path: ['emoji', index, 'days'],
              message: 'emoji dates must fit every occurrence of their authored season window',
            });
            break;
          }
        }
    for (const [index, installation] of (season.installations ?? []).entries()) {
      if (installation.kind === 'light-string') {
        if (installation.layout !== 'canopy' && installation.spacing_m < 3)
          ctx.addIssue({
            code: 'custom',
            path: ['installations', index, 'spacing_m'],
            message: 'only canopy rows may be closer than 3 m',
          });
        if (installation.layout === 'canopy' && installation.mount !== 'canopy')
          ctx.addIssue({
            code: 'custom',
            path: ['installations', index, 'mount'],
            message: 'canopy rows must be mounted above the ground',
          });
      }
      if (
        installation.kind === 'light-string' &&
        installation.layout === 'building-perimeter' &&
        (installation.grounds || installation.mount)
      )
        ctx.addIssue({
          code: 'custom',
          path: ['installations', index, 'grounds'],
          message: 'building lights use the mapped building without grounds or canopy mounting',
        });
      if (!installation.grounds) continue;
      const grounds = season.grounds?.find((g) => g.id === installation.grounds);
      if (!grounds || grounds.anchor !== installation.anchor)
        ctx.addIssue({
          code: 'custom',
          path: ['installations', index, 'grounds'],
          message: 'grounds must exist and share the installation anchor',
        });
    }
    if (
      !season.lanterns &&
      !season.bunting &&
      !season.stalls &&
      !season.installations?.length &&
      !season.fireworks &&
      !season.emoji?.length &&
      !season.candles &&
      !season.visitors &&
      !season.congregations &&
      !season.revels &&
      !season.shows &&
      !season.christmas &&
      !season.gathering
    )
      ctx.addIssue({ code: 'custom', message: 'a season needs at least one decoration' });
  }) satisfies z.ZodType<SeasonConfig>;
export type Season = z.infer<typeof Season>;

const FolkloreCounts = z
  .tuple([z.int().min(1).max(16), z.int().min(1).max(16)])
  .refine(([low, high]) => low <= high, 'counts must be ascending');
export const Folklore = z.strictObject({
  hours: z
    .strictObject({ from: z.int().min(0).max(1439), to: z.int().min(0).max(1439) })
    .refine((hours) => hours.from !== hours.to, 'hours must describe a nonempty window'),
  ghosts: z.strictObject({
    sites: z
      .array(z.enum(FOLKLORE_SITE_KINDS))
      .min(1)
      .refine((sites) => new Set(sites).size === sites.length, 'duplicate folklore site'),
    per_cemetery: FolkloreCounts,
    undas_per_cemetery: FolkloreCounts,
    undas_season: z.string().min(1),
    site_share: z.number().min(0).max(1),
    range_m: z
      .tuple([z.number().positive().max(200), z.number().positive().max(200)])
      .refine(([low, high]) => low <= high, 'range must be ascending'),
  }),
  manananggal: z.strictObject({
    window: SeasonWindowSchema,
    night_chance: z.number().min(0).max(1),
  }),
  sources: Sources,
});

const EmergencySeconds = z
  .tuple([z.number().finite().positive(), z.number().finite().positive()])
  .refine(([min, max]) => min <= max, 'minimum must not exceed maximum');
const EmergencyRun = { max: z.int().min(0).max(3), interval_s: EmergencySeconds };
export const EmergencyConfigSchema = z
  .strictObject({
    ambulance: z.strictObject({ ...EmergencyRun, dwell_s: EmergencySeconds }).optional(),
    police: z
      .strictObject({ ...EmergencyRun, call_every_s: EmergencySeconds, call_s: EmergencySeconds })
      .optional(),
    fire: z.strictObject({ ...EmergencyRun, dwell_s: EmergencySeconds }).optional(),
    exclude: z.array(OsmId).optional(),
    source: z.string().min(1),
  })
  .refine(
    (config) => !!(config.ambulance || config.police || config.fire),
    'at least one emergency kind is required',
  ) satisfies z.ZodType<EmergencyConfig>;
/** The runtime codec validates the bounded packed graph, including every cross-reference. */
export const CityEmergency = z.custom<EmergencyData>(isEmergencyData, 'invalid emergency network');
/** The same for the streams that rain makes in the streets. */
export const CityRunoff = z.custom<RunoffData>(isRunoffData, 'invalid runoff');

/** Local hours (0–24), wrapping midnight when `to` comes before `from`. */
const LocalHours = z
  .strictObject({
    from: z.number().min(0).lt(24),
    to: z.number().min(0).max(24),
  })
  .refine((h) => h.from !== h.to, 'empty hours');
export const Peddler = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/),
  label: z.string().trim().min(1),
  prop: z.enum(PEDDLER_PROPS),
  hours: z.union([
    LocalHours,
    z
      .array(LocalHours)
      .min(1)
      .max(2)
      .refine((windows) => {
        const parts = windows
          .flatMap(peddlerHourParts)
          .filter(([a, b]) => a < b)
          .sort((a, b) => a[0] - b[0]);
        return parts.every((p, i) => i === 0 || p[0] >= parts[i - 1]![1]);
      }, 'overlapping hours'),
  ]),
  lines: z
    .array(z.enum(['street', 'path', 'plaza']))
    .min(1)
    .refine((v) => new Set(v).size === v.length, 'duplicate walking kind'),
  perTile: z.union([z.literal(1), z.literal(2)]),
  share: z.number().min(0).max(1).optional(),
  call: z.enum(['voice', 'bell']).optional(),
  shout: z.array(z.string().regex(SHOUT_SYLLABLE)).min(1).max(4).optional(),
  serves: z.enum(PEDDLER_SERVINGS).optional(),
  buyers: z
    .strictObject({
      who: z.enum(['adults', 'children']).optional(),
      most: z.int().min(1).max(5).optional(),
      pace: z.enum(['walk', 'run']).optional(),
      when: z.literal('hot-afternoon').optional(),
    })
    .optional(),
  weather: z
    .strictObject({
      rain: z.number().min(0).max(1).optional(),
      heat: z.number().min(0).max(1).optional(),
      wind: z.number().min(0).max(1).optional(),
    })
    .optional(),
  near: z
    .strictObject({ kind: z.enum(['stop', 'terminal']), reach: z.number().positive().max(200) })
    .optional(),
  lamp: z.boolean().optional(),
  steam: z.boolean().optional(),
  parasol: z.boolean().optional(),
  emoji: z.strictObject({ heat: z.literal('cool').optional() }).optional(),
  source: Sources,
});

const FlywayWindow = z
  .tuple([ClockTime, ClockTime])
  .refine(([from, to]) => from < to, { message: 'a window must end after it starts' });

/** A roost and the lines birds fly to it (rhythm.ts `FlywayConfig`). */
const Flyway = z.strictObject({
  species: z.enum(FLYWAY_SPECIES),
  roost: LngLat,
  bearings: z.array(z.number().min(0).lt(360)).min(1).max(8),
  distance_m: z.number().min(500).max(30_000),
  dusk: FlywayWindow,
  dawn: FlywayWindow,
  source: z.string().min(1),
});

/** When lots and curbs fill, and who waves cars into their bays (rhythm.ts `ParkingConfig`). */
const Parking = z
  .strictObject({
    lot: RhythmCurve,
    /** Lots of malls and big stores; without it they keep `lot`'s hours. */
    mall: RhythmCurve.optional(),
    /** Busier or quieter days at those lots, as a factor on `mall`. */
    mall_days: z
      .array(z.strictObject({ weekdays: Weekdays, factor: z.number().min(0.5).max(1.5) }))
      .min(1)
      .optional(),
    centre: RhythmCurve,
    home: RhythmCurve,
    attendant: z.strictObject({ hours: LocalHours, source: z.string().min(1) }).optional(),
    source: z.string().min(1),
  })
  .superRefine((parking, ctx) => {
    if (parking.mall_days && !parking.mall)
      ctx.addIssue({
        code: 'custom',
        path: ['mall_days'],
        message: 'mall_days needs a mall curve to change',
      });
    const days = new Set<number>();
    parking.mall_days?.forEach(({ weekdays }, index) => {
      for (const weekday of weekdays) {
        if (days.has(weekday))
          ctx.addIssue({
            code: 'custom',
            path: ['mall_days', index, 'weekdays'],
            message: `weekday ${weekday} has two factors`,
          });
        days.add(weekday);
      }
    });
  });

/** What only the pack can place or time for the ambient sound (rhythm.ts `LifeSoundsConfig`). */
const LifeSounds = z.strictObject({
  bells: z
    .strictObject({
      places: z
        .array(OsmAreaId)
        .min(1)
        .refine((ids) => new Set(ids).size === ids.length, 'duplicate bell place'),
      angelus: z
        .array(ClockTime)
        .min(1)
        .refine((times) => new Set(times).size === times.length, 'duplicate angelus time')
        .optional(),
      source: z.string().min(1),
    })
    .optional(),
  roosters: z.strictObject({ hours: LocalHours, source: z.string().min(1) }).optional(),
  geckos: z.strictObject({ hours: LocalHours, source: z.string().min(1) }).optional(),
  cicadas: z
    .strictObject({
      hours: LocalHours,
      months: z
        .array(z.number().int().min(1).max(12))
        .min(1)
        .refine((months) => new Set(months).size === months.length, 'duplicate cicada month')
        .optional(),
      source: z.string().min(1),
    })
    .optional(),
  market: z
    .strictObject({
      places: z
        .array(OsmAreaId)
        .min(1)
        .refine((ids) => new Set(ids).size === ids.length, 'duplicate market'),
      hours: LocalHours,
      source: z.string().min(1),
    })
    .optional(),
  videoke: z.strictObject({ hours: LocalHours, source: z.string().min(1) }).optional(),
});

/** Working hours within one day. */
const WorkHours = z
  .strictObject({ from: z.number().min(0).lt(24), to: z.number().gt(0).max(24) })
  .refine((h) => h.from < h.to, 'work must end after it starts, on the same day');
/** The garbage round, road repairs and construction sites (works.ts). */
const StreetWorks = z
  .strictObject({
    collection: z.strictObject({ hours: WorkHours, source: Sources }).optional(),
    repairs: z
      .strictObject({
        hours: WorkHours,
        share: z.number().gt(0).max(1),
        potholes: z
          .strictObject({ months: z.array(z.number().min(0).max(1)).length(12), source: Sources })
          .optional(),
        source: Sources,
      })
      .optional(),
    concreting: z
      .strictObject({ hours: WorkHours, share: z.number().gt(0).max(1), source: Sources })
      .optional(),
    checkpoints: z
      .strictObject({
        hours: z.strictObject({ from: z.number().min(12).lt(24), until: z.number().gt(0).max(12) }),
        share: z.number().gt(0).max(1),
        source: Sources,
      })
      .optional(),
    construction: z
      .strictObject({
        hours: WorkHours,
        share: z.number().gt(0).max(1),
        days: z.number().int().min(14).max(365).optional(),
        source: Sources.optional(),
      })
      .optional(),
  })
  .refine((works) => Object.values(works).some(Boolean), 'no work at all')
  .refine(
    (works) => works.repairs || !works.checkpoints,
    'checkpoints stand where a repair crew has room, so they need repairs',
  );
const PackId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a kebab-case id');
const TransitRoutes = z
  .strictObject({
    ends: z
      .array(
        z.strictObject({
          id: PackId,
          at: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
          source: Source,
        }),
      )
      .min(2)
      .max(40),
    lines: z
      .array(
        z.strictObject({
          id: PackId,
          modes: z.array(z.enum(TRANSIT_MODES)).min(1),
          ends: z.tuple([PackId, PackId]),
          source: Source,
        }),
      )
      .min(1)
      .max(40),
  })
  .superRefine(({ ends, lines }, ctx) => {
    const known = new Set(ends.map(({ id }) => id));
    if (known.size !== ends.length || new Set(lines.map(({ id }) => id)).size !== lines.length)
      ctx.addIssue({ code: 'custom', message: 'duplicate route or end id' });
    lines.forEach((line, i) => {
      if (line.ends[0] === line.ends[1] || line.ends.some((id) => !known.has(id)))
        ctx.addIssue({
          code: 'custom',
          path: ['lines', i, 'ends'],
          message: 'a route goes between two different known ends',
        });
    });
  });

/** Where tricycles or jeepneys are known to wait in line (`crowds.ts`). */
const TransitStand = z
  .strictObject({
    id: PackId,
    mode: z.enum(['tricycle', 'jeepney']),
    from: LngLat,
    to: LngLat,
    side: z.enum(['left', 'right']).optional(),
    bound: PackId.optional(),
    source: z.string().min(1),
  })
  .refine(({ from, to }) => from[0] !== to[0] || from[1] !== to[1], {
    message: 'a stand must run from one place to another',
  });

const Bearing = z.number().min(0).lt(360);
/** The yard of a terminal of jeepneys or vans (`crowds.ts`). */
const Terminal = z
  .strictObject({
    id: PackId,
    hours: WorkHours,
    rows: z
      .array(
        z.strictObject({
          ...{ craft: z.enum(TERMINAL_CRAFTS), from: LngLat, to: LngLat, facing: Bearing },
        }),
      )
      .min(1)
      .max(12),
    lines: z
      .array(
        z.strictObject({
          ...{ row: z.int().min(0), bay: LngLat, facing: Bearing },
          ...{ enters: z.array(LngLat).min(2).max(8), leaves: z.array(LngLat).min(2).max(8) },
          ...{ queue: z.array(LngLat).min(2).max(6), walks: z.array(LngLat).min(1).max(8) },
          by: z.array(LngLat).min(1).max(8).optional(),
          bound: z.array(PackId).min(1).optional(),
          every: z.number().positive().max(60).optional(),
          busy: z
            .strictObject({
              ...{ from: z.number().min(0).lt(24), to: z.number().gt(0).max(24) },
              waiting: z.int().min(1).max(40),
            })
            .refine(({ from, to }) => from < to, 'the busy hours must end after they begin')
            .optional(),
        }),
      )
      .min(1)
      .max(4),
    drive: z.tuple([LngLat, LngLat]).optional(),
    source: z.string().min(1),
  })
  .refine(({ rows, lines }) => lines.every(({ row }) => row < rows.length), {
    message: 'a line of a terminal must have one of its rows',
  });

/** Two cars that bump, and whoever clears them away (works.ts). */
const Accidents = z.strictObject({
  every: z
    .tuple([z.number().min(1).max(240), z.number().min(1).max(240)])
    .refine(([from, to]) => from <= to, 'the longest wait must not be shorter than the shortest'),
  source: Sources,
});

const WorldSide = z.enum(['north', 'east', 'south', 'west']);
const StallRows = z
  .array(
    z
      .strictObject({
        id: PackId,
        roads: z
          .array(OsmWayId)
          .min(1)
          .refine((ids) => new Set(ids).size === ids.length, 'duplicate road'),
        hours: LocalHours,
        spacing_m: z.number().min(3).max(60).optional(),
        side: WorldSide.optional(),
        shoppers: z
          .strictObject({
            per_100m: z.number().min(1).max(150),
            hours: RhythmCurve,
            stroll: z.strictObject({ pace_mps: z.number().min(1.5).max(6), view: WorldSide.optional() }).optional(), // prettier-ignore
          })
          .optional(),
        source: z.union([Source, z.array(Source).min(1)]),
      })
      .refine(
        (row) => row.spacing_m ?? row.shoppers,
        'a row needs stalls (spacing_m), shoppers or both',
      )
      .refine((row) => !row.side || row.spacing_m, 'a side is for stalls, which need spacing_m'),
  )
  .min(1)
  .max(12)
  .refine((rows) => new Set(rows.map(({ id }) => id)).size === rows.length, 'duplicate stall row');

/** The share of the tables that are taken through an evening (nightlife.ts): nobody is there at either end. */
const NightCurve = EveningCurve.refine((points) => points[0]![1] === 0 && points.at(-1)![1] === 0, {
  message: 'an evening begins and ends with nobody',
});
const NightStreets = z
  .array(
    z.strictObject({
      id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'expected a kebab-case id'),
      roads: z
        .array(OsmWayId)
        .min(1)
        .refine((ids) => new Set(ids).size === ids.length, 'duplicate road'),
      tables: NightCurve,
      busy: z.strictObject({ weekdays: Weekdays, tables: NightCurve }).optional(),
      heart: z
        .strictObject({
          at: LngLat,
          radius_m: z.number().min(20).max(2000),
          elsewhere: z.number().min(0).max(1),
        })
        .optional(),
      strollers: z
        .strictObject({
          per_100m: z.number().min(1).max(150),
          pace_mps: z.number().min(1.5).max(6),
        })
        .optional(),
      source: z.union([Source, z.array(Source).min(1)]),
    }),
  )
  .min(1)
  .max(12)
  .refine((all) => new Set(all.map(({ id }) => id)).size === all.length, 'duplicate night street');

/** Tricycles by the color of their area, and pedicabs (rides.ts). */
const Rides = z
  .strictObject({
    colors: z.record(z.string().min(1), z.string().regex(/^#[0-9a-f]{6}$/i, 'expected #rrggbb')),
    tricycles: z
      .array(
        z.strictObject({
          areas: z.array(z.string().min(1)).min(1),
          colors: z
            .record(z.string().min(1), z.number().positive())
            .refine((all) => Object.keys(all).length > 0, 'at least one color'),
          source: z.string().min(1),
        }),
      )
      .min(1)
      .optional(),
    pedicabs: z
      .strictObject({
        label: z.string().trim().min(1).max(24),
        share: z.number().min(0).max(1),
        areas: z
          .array(
            z.strictObject({
              name: z.string().min(1),
              at: LngLat,
              reach_m: z.number().min(60).max(2000),
              colors: z.array(z.string().min(1)).min(1).max(2).optional(),
              source: z.string().min(1),
            }),
          )
          .min(1)
          .max(60),
        source: z.string().min(1),
      })
      .optional(),
  })
  .superRefine(({ colors, tricycles = [], pedicabs }, ctx) => {
    const used = [
      ...tricycles.flatMap((zone) => Object.keys(zone.colors)),
      ...(pedicabs?.areas.flatMap((area) => area.colors ?? []) ?? []),
    ];
    for (const name of new Set(used))
      if (!Object.hasOwn(colors, name))
        ctx.addIssue({ code: 'custom', path: ['colors'], message: `no color "${name}"` });
    const areas = tricycles.flatMap((zone) => zone.areas);
    if (new Set(areas).size < areas.length)
      ctx.addIssue({ code: 'custom', path: ['tricycles'], message: 'an area has one zone' });
  });

export const CityLife = z
  .strictObject({
    routes: TransitRoutes.optional(),
    stalls: StallRows.optional(),
    nightlife: NightStreets.optional(),
    peddlers: z
      .array(Peddler)
      .max(8)
      .refine((v) => new Set(v.map((p) => p.id)).size === v.length, 'duplicate peddler id')
      .refine((v) => v.every((p) => p.serves || !p.buyers), 'buyers of nothing')
      .optional(),
    folklore: Folklore.optional(),
    emergency: EmergencyConfigSchema.optional(),
    seasons: z
      .array(Season)
      .refine(
        (seasons) => new Set(seasons.map((s) => s.id)).size === seasons.length,
        'duplicate season id',
      )
      .superRefine((seasons, ctx) => {
        const byId = new Map(seasons.map((season) => [season.id, season]));
        for (const [index, season] of seasons.entries()) {
          if (!season.includes) continue;
          const seen = new Set<string>();
          const includedInstallations: (typeof season.installations)[] = [];
          for (const [includeIndex, id] of season.includes.entries()) {
            const included = byId.get(id);
            const message = !included
              ? 'included season must exist'
              : id === season.id
                ? 'a season cannot include itself'
                : seen.has(id)
                  ? 'duplicate included season'
                  : included.includes
                    ? 'included seasons cannot include another season'
                    : undefined;
            if (message)
              ctx.addIssue({
                code: 'custom',
                path: [index, 'includes', includeIndex],
                message,
              });
            else if (included) includedInstallations.push(included.installations);
            seen.add(id);
          }
          const installations = composeSeasonInstallations(
            season.installations,
            includedInstallations,
          );
          const emojiCount =
            (season.emoji?.length ?? 0) +
            [...seen].reduce((count, id) => count + (byId.get(id)?.emoji?.length ?? 0), 0);
          if (emojiCount > 20)
            ctx.addIssue({
              code: 'custom',
              path: [index, 'includes'],
              message: 'a composed season accepts at most 20 emoji entries',
            });
          if (new Set(installations.map((i) => i.id)).size !== installations.length)
            ctx.addIssue({
              code: 'custom',
              path: [index, 'includes'],
              message: 'composed installations must have unique ids',
            });
          if (installations.length > MAX_SEASON_INSTALLATIONS)
            ctx.addIssue({
              code: 'custom',
              path: [index, 'includes'],
              message: `a composed season accepts at most ${MAX_SEASON_INSTALLATIONS} installations`,
            });
        }
      })
      .optional(),
    signals: z
      .strictObject({
        derive: z.boolean().optional(),
        add: z
          .array(
            z.strictObject({
              id: z.string().min(1),
              position: z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]),
              linked_junctions: z
                .array(SignalPosition)
                .min(1)
                .refine(
                  (points) => new Set(points.map((p) => p.join(','))).size === points.length,
                  'duplicate linked junction',
                )
                .optional(),
              source: z.string().min(1),
            }),
          )
          .refine(
            (items) => new Set(items.map((i) => i.id)).size === items.length,
            'duplicate signal id',
          )
          .optional(),
        remove: z
          .array(
            z
              .strictObject({
                id: z.string().min(1),
                osm_id: z.int().positive().optional(),
                position: z
                  .tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])
                  .optional(),
                source: z.string().min(1),
              })
              .refine(
                (item) => !!item.osm_id !== !!item.position,
                'provide either osm_id or position',
              ),
          )
          .optional(),
        /** When they only blink amber, late at night. */
        rest: z.strictObject({ hours: WorkHours, source: z.string().min(1) }).optional(),
      })
      .optional(),
    sites: z
      .array(LifeSite)
      .refine((sites) => new Set(sites.map((s) => s.id)).size === sites.length, {
        message: 'duplicate life site id',
      })
      .refine(
        (sites) => {
          const ids = sites.flatMap((s) => (s.osm_id ? [s.osm_id] : []));
          return new Set(ids).size === ids.length;
        },
        { message: 'duplicate life site osm_id' },
      )
      .optional(),
    rhythm: CityRhythm.optional(),
    /** Curves for some days of the week, replacing `rhythm`'s on those days. */
    rhythm_days: z.array(z.strictObject({ weekdays: Weekdays, rhythm: CityRhythm })).optional(),
    schedules: z
      .strictObject({
        /** Services at places of worship: weekdays (0 = Sunday) and local start times. */
        worship: z
          .array(z.strictObject({ weekdays: Weekdays, times: z.array(ClockTime).min(1) }))
          .optional(),
        /** School days and hours. */
        school: z
          .strictObject({ weekdays: Weekdays, in: ClockTime, out: ClockTime })
          .refine((s) => s.in < s.out, { message: 'classes must end after they start' })
          .optional(),
        /** Shops' typical opening and closing times (each keeps its own around them). */
        shops: z.strictObject({ open: ClockTime, close: ClockTime }).optional(),
        /** A bakery's typical opening and closing times, in place of `shops`. */
        bakery: z.strictObject({ open: ClockTime, close: ClockTime }).optional(),
      })
      .optional(),
    /** How many windows show lit through the night, per kind of building (rhythm.ts). */
    windows: z
      .strictObject({
        home: RhythmCurve,
        daytime: RhythmCurve,
        market: RhythmCurve,
        worship: RhythmCurve,
        hospital: RhythmCurve,
        station: RhythmCurve,
        source: z.string().min(1),
      })
      .optional(),
    /** What the houses do in the evening, which lights their windows one by one (rhythm.ts). */
    evening: z
      .strictObject({
        home: RisingCurve,
        bed: RisingCurve,
        rise: RisingCurve,
        dinner: z
          .tuple([z.number().min(12).max(36), z.number().min(12).max(36)])
          .refine(([from, to]) => from < to, { message: 'dinner must end after it starts' }),
        tv: EveningCurve,
        source: z.string().min(1),
      })
      .optional(),
    /** How full lots, commercial curbs and home curbs are through the day. */
    parking: Parking.optional(),
    flyways: z.array(Flyway).max(8).optional(),
    /** Students walking home from schools on school days (`schedules.school`). */
    dismissal: z.strictObject({ source: z.string().min(1) }).optional(),
    sounds: LifeSounds.optional(),
    works: StreetWorks.optional(),
    accidents: Accidents.optional(),
    waving: z.strictObject({ hours: WorkHours, source: z.string().min(1) }).optional(),
    /** Crowds that go somewhere together (`crowds.ts`). */
    crowds: z
      .strictObject({
        tide: z.strictObject({
          weekdays: z.array(z.int().min(0).max(6)).min(1),
          morning: WorkHours,
          evening: WorkHours,
        }),
        lines: WorkHours,
        stands: z.array(TransitStand).min(1).max(40).optional(),
        terminals: z.array(Terminal).min(1).max(20).optional(),
        source: z.string().min(1),
      })
      .optional(),
    /** Tricycles by the color of their area, and pedicabs (`rides.ts`). */
    rides: Rides.optional(),
    source: z.string().min(1),
  })
  .superRefine((life, ctx) => {
    const days = new Set<number>();
    life.rhythm_days?.forEach((day, index) => {
      for (const weekday of day.weekdays) {
        if (days.has(weekday))
          ctx.addIssue({
            code: 'custom',
            path: ['rhythm_days', index, 'weekdays'],
            message: `weekday ${weekday} has two rhythms`,
          });
        days.add(weekday);
      }
      // Agents show by the curve's share: a jump at midnight would make them pop in or out.
      for (const key of [...RHYTHM_KINDS, ...RHYTHM_DISTRICTS]) {
        const curve = day.rhythm[key];
        if (!curve) continue;
        const everyday =
          life.rhythm?.[key] ?? (key === 'centre' || key === 'home' ? [] : DEFAULT_RHYTHM[key]);
        if (Math.abs(curveAt(curve, 0) - curveAt(everyday, 0)) > 0.01)
          ctx.addIssue({
            code: 'custom',
            path: ['rhythm_days', index, 'rhythm', key],
            message: "a day's curve must meet the everyday curve at midnight",
          });
      }
    });
    const stands = life.crowds?.stands ?? [];
    stands.forEach(({ id, bound }, index) => {
      const at = ['crowds', 'stands', index];
      if (stands.findIndex((one) => one.id === id) !== index)
        ctx.addIssue({ code: 'custom', path: [...at, 'id'], message: 'duplicate stand id' });
      if (bound && !life.routes?.ends.some((end) => end.id === bound))
        ctx.addIssue({
          code: 'custom',
          path: [...at, 'bound'],
          message: 'a stand is bound for a known end of a route',
        });
    });
    life.crowds?.terminals?.forEach(({ lines }, index) => {
      for (const id of lines.flatMap(({ bound = [] }) => bound))
        if (!life.routes?.ends.some((end) => end.id === id))
          ctx.addIssue({
            code: 'custom',
            path: ['crowds', 'terminals', index],
            message: `no route ends at ${id}`,
          });
    });
    if (
      life.folklore &&
      !life.seasons?.some((season) => season.id === life.folklore!.ghosts.undas_season)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['folklore', 'ghosts', 'undas_season'],
        message: 'Undas season must exist',
      });
  }) satisfies z.ZodType<CityLifeConfig>;
export type CityLife = z.infer<typeof CityLife>;
export const RuntimeCityLifeSchema = CityLife.transform(
  runtimeCityLife,
) satisfies z.ZodType<RuntimeCityLife>;

export const Traffic = z.strictObject({
  road_major: VehicleWeights,
  road_mid: VehicleWeights,
  road_minor: VehicleWeights,
  /** Boats on rivers. */
  river: weights(BOAT_TYPES),
  /** Boats on canals. */
  canal: weights(BOAT_TYPES),
  /** Vehicles in parking lots and along curbs. */
  parked: VehicleWeights,
}) satisfies z.ZodType<TrafficMix>;
export type Traffic = z.infer<typeof Traffic>;

/**
 * A city pack's config (`cities/<slug>/city.json`). Geography is looked up in OSM by the
 * pipeline. Coordinates are allowed for a region bbox without a usable OSM relation, and for
 * independently sourced life sites missing from OSM.
 */
/** The roads of one surface, as OpenStreetMap ways (surfaces.ts). */
const SurfaceWays = z.strictObject({
  ways: z
    .array(z.string().regex(/^osm:way\/[1-9]\d*$/, 'expected osm:way/<id>'))
    .min(1)
    .refine((ways) => new Set(ways).size === ways.length, 'duplicate road of a surface'),
  source: z.string().trim().min(1),
});
/** Optional city policy for derived street details; explicit policy is sourced. */
export const CityStreets = z
  .strictObject({
    utilities: z.strictObject({ derive: z.boolean(), source: z.string().trim().min(1) }).optional(),
    /** Speed humps placed by rule, near schools and between homes, where hardly any are mapped. */
    humps: z.strictObject({ derive: z.boolean(), source: z.string().trim().min(1) }).optional(),
    /** Sourced display corrections, applied before roads generate traffic or utilities. */
    exclusions: z
      .array(
        z.strictObject({
          osm_id: z.string().regex(/^osm:way\/\d+$/, 'expected osm:way/<id>'),
          source: z.string().trim().min(1),
        }),
      )
      .refine(
        (items) => new Set(items.map((item) => item.osm_id)).size === items.length,
        'duplicate road exclusion target',
      )
      .optional(),
    directions: z
      .array(
        z.strictObject({
          osm_id: z.string().regex(/^osm:way\/\d+$/, 'expected osm:way/<id>'),
          /** Relative to the original OSM coordinate order; zero explicitly restores two-way. */
          oneway: z.union([z.literal(-1), z.literal(0), z.literal(1)]),
          source: z.string().trim().min(1),
        }),
      )
      .refine(
        (items) => new Set(items.map((item) => item.osm_id)).size === items.length,
        'duplicate road direction target',
      )
      .optional(),
    sidewalks: z
      .strictObject({
        derive: z.boolean().default(true),
        source: z.string().trim().min(1),
      })
      .optional(),
    /** Roads and tracks whose surface is dirt, for how they look; any other is not known to be paved. */
    unpaved: SurfaceWays.optional(),
    /** Streets of concrete slabs; any other that is paved is drawn as asphalt. */
    concrete: SurfaceWays.optional(),
    /** Streets by the water with a row of lanterns along both curbs (surfaces.ts `PromenadeConfig`). */
    promenades: z
      .array(
        z.strictObject({
          id: PackId,
          roads: z.array(OsmWayId).min(1),
          lanterns_m: z.number().min(8).max(60),
          source: z.union([Source, z.array(Source).min(1)]),
        }),
      )
      .min(1)
      .refine((all) => {
        const roads = all.flatMap(({ roads }) => roads);
        return new Set(roads).size === roads.length;
      }, 'a road twice among the promenades')
      .refine((all) => new Set(all.map(({ id }) => id)).size === all.length, 'duplicate promenade')
      .optional(),
  })
  .refine(
    ({ unpaved, concrete }) => !concrete?.ways.some((way) => unpaved?.ways.includes(way)),
    'a road is either dirt or concrete',
  );

const ShiftM = z.number().min(-20).max(20);

export const City = z
  .strictObject({
    slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, 'expected a lowercase slug'),
    name: LocalizedText,
    country: z.string().regex(/^[A-Z]{2}$/, 'expected an ISO 3166-1 alpha-2 code'),
    /** Overpass lookup for the city's boundary relation; it must match exactly one. */
    boundary: z.strictObject({
      name: z.string().min(1),
      admin_level: z.int().min(2).max(11),
      /** Name of an enclosing admin area, to disambiguate the lookup. */
      within: z.string().min(1).optional(),
    }),
    detail_buffer_km: z.number().min(0).max(50),
    /**
     * Fill in buildings OSM lacks from Overture Maps' machine-mapped footprints (Google Open
     * Buildings and Microsoft ML Buildings). Without it, the city shows OSM's buildings only.
     */
    open_buildings: z
      .strictObject({
        /** Drop detections their source is less sure of (only Google scores them). */
        min_confidence: z.number().min(0).max(1),
        /** East and north shift in meters by source dataset, to line it up with OSM. */
        offsets_m: z.record(z.string().min(1), z.tuple([ShiftM, ShiftM])).optional(),
        /** Shown with the map attribution. */
        credit: z.string().trim().min(1),
        source: z.string().trim().min(1),
      })
      .optional(),
    /**
     * Has the pipeline work out what kind of place each part of the city is, by how its buildings
     * stand (quarters.ts), so that its neighborhoods differ in their roofs and yards. Without it they
     * all look alike.
     */
    quarters: z
      .strictObject({
        /** The places that OSM names as a developer's estates, and how far round each it goes, m. */
        estates: z
          .array(z.strictObject({ id: OsmId, reach_m: z.number().min(40).max(800) }))
          .default([]),
        source: z.string().min(1),
        /** The colors of its bare earth, 0–1 each, on the plain and in the uplands. */
        soils: z
          .strictObject({
            plain: z.tuple([
              z.number().min(0).max(1),
              z.number().min(0).max(1),
              z.number().min(0).max(1),
            ]),
            upland: z.tuple([
              z.number().min(0).max(1),
              z.number().min(0).max(1),
              z.number().min(0).max(1),
            ]),
            /** Between which heights, m, the one gives way to the other. */
            from_m: z.tuple([z.number().min(0), z.number().positive()]).refine(([low, high]) => low < high), // prettier-ignore
            source: z.string().min(1),
          })
          .optional(),
      })
      .optional(),
    /**
     * What its schools gather for: the flag ceremony in every school's yard, which the pipeline finds,
     * and meets at a sports complex, by the school calendar (gatherings.ts). Without it there are none.
     */
    gatherings: GatheringsSchema.optional(),
    /**
     * Give its roofs the colors that they have in Sentinel-2's satellite pictures: large ones their
     * own, and small ones the mix of their block (roof-colors.ts). Without it they are made up.
     */
    roof_colors: z
      .strictObject({
        /** The pictures to read, all of one tile and with few clouds; the middle value of each pixel counts. */
        scenes: z
          .array(
            z
              .string()
              .regex(
                /^S2[A-D]_\d{2}[C-X][A-Z]{2}_\d{8}_\d_L2A$/,
                'expected S2B_51PWR_20260418_0_L2A',
              ),
          ) // prettier-ignore
          .min(3)
          .max(15)
          .refine((scenes) => new Set(scenes).size === scenes.length, 'a scene is named twice'),
        /** How far east and north the map's buildings have to go to lie on the pictures', m. */
        shift_m: z.tuple([ShiftM, ShiftM]).default([0, 0]),
        /** Shown with the map attribution. */
        credit: z.string().trim().min(1),
        source: z.string().trim().min(1),
      })
      .optional(),
    /**
     * Give buildings whose height nobody mapped the one Google's Open Buildings 2.5D Temporal
     * measured from satellite pictures. Without it, they have their class's default.
     */
    building_heights: z
      .strictObject({
        /** The year's picture to read. */
        year: z.int().min(2016).max(2023),
        /** Buildings whose height in OSM is plainly mistyped: the picture's replaces it. */
        mistyped: z.array(OsmId).default([]),
        /**
         * Buildings that the picture reads wrong: they keep their mapped storeys, or else get the
         * usual height of others like them.
         */
        misread: z
          .array(
            z.union([
              OsmId,
              z.string().regex(/^(open|seen):[0-9a-f]{12}$/, 'expected open:<id> or seen:<id>'),
            ]),
          )
          .default([]),
        /** Shown with the map attribution. */
        credit: z.string().trim().min(1),
        source: z.string().trim().min(1),
      })
      .optional(),
    /**
     * Add the houses that neither OSM nor `open_buildings` has a footprint of, where the picture that
     * `building_heights` reads shows a roof (seen-houses.ts), and the tombs of mapped cemeteries.
     * They ship in a file of their own, `<city>.houses.pmtiles`.
     */
    seen_houses: z
      .strictObject({
        /** Shown with the map attribution. */
        credit: z.string().trim().min(1),
        source: z.string().trim().min(1),
      })
      .optional(),
    /**
     * Part rows of houses that the map has as one long building into their houses (row-houses.ts):
     * whatever OSM has as `building=terrace`, in `areas` every long and narrow building, and `ways`.
     * Tiles learn of them from `seen_houses`' archive.
     */
    row_houses: z
      .strictObject({
        /** How long a house is along its row. */
        house_m: z.number().min(3).max(20),
        areas: z.array(BBox).optional(),
        /** Rows by their OSM way, which neither of these finds. */
        ways: z
          .array(z.string().regex(/^osm:way\/[1-9]\d*$/, 'expected osm:way/<id>'))
          .min(1)
          .optional(),
        source: z.string().trim().min(1),
      })
      .optional(),
    /**
     * Fill in the trees and woods that OSM and the pack lack from Meta and WRI's canopy height map.
     * Without it, the city shows mapped and curated trees only.
     */
    canopy: z
      .strictObject({
        /** Leave out whatever is lower: shrubs, crops, and the map's own noise. */
        min_height_m: z.number().min(2).max(20),
        /** Shown with the map attribution. */
        credit: z.string().trim().min(1),
        source: z.string().trim().min(1),
      })
      .optional(),
    /**
     * Draw the woods, grass and fields that nobody mapped (`<city>.greens.pmtiles`), told apart in
     * Sentinel-2's pictures of these days. Without it, such ground is bare earth.
     */
    greens: z
      .strictObject({
        /** The names of clear pictures from all through the year, all of one square of its grid. */
        scenes: z
          .array(
            z
              .string()
              .regex(
                /^S2[A-D]_\d{1,2}[C-X][A-Z]{2}_\d{8}_\d+_L2A$/,
                'expected a Sentinel-2 L2A picture',
              ),
          ) // prettier-ignore
          .min(6)
          .max(24)
          .refine((scenes) => new Set(scenes).size === scenes.length, 'a picture is named twice'),
        /**
         * What somebody has traced by eye, where the pictures alone mislead: areas beside each other,
         * and walls of trees between fields, by the line they stand on.
         */
        traced: z
          .strictObject({
            // The map draws no area over another, whatever their order.
            areas: z
              .array(
                z.strictObject({
                  is: z.enum(['trees', 'grass', 'farmland']),
                  ring: z.array(LngLat).min(3),
                }),
              )
              .refine(
                (areas) => !areas.some((a, i) => areas.slice(0, i).some((b) => ringsOverlap(a.ring, b.ring))),
                'two traced areas overlap',
              ), // prettier-ignore
            walls: z.array(
              z.strictObject({
                line: z
                  .array(LngLat)
                  .min(2)
                  .refine(
                    (line) => !line.some(([x, y], i) => i && line[i - 1]![0] === x && line[i - 1]![1] === y),
                    'a point is named twice in a row',
                  ), // prettier-ignore
                wide_m: z.number().min(4).max(40),
              }),
            ),
            source: z.string().trim().min(1),
          })
          .optional(),
        /** Shown with the map attribution. */
        credit: z.string().trim().min(1),
        source: z.string().trim().min(1),
      })
      .optional(),
    region: z.union([
      z.strictObject({
        name: z.string().min(1),
        osm_relation: z.string().regex(/^\d+$/, 'expected a numeric relation id').optional(),
      }),
      z.strictObject({
        bbox: BBox,
        /** Also take in the whole city boundary. Land outside both is left empty. */
        include_boundary: z.literal(true).optional(),
      }),
    ]),
    subdivision: z.strictObject({
      admin_level: z.int().min(2).max(11),
      /** Local term shown in the UI, e.g. "barangay". */
      label: LocalizedText,
    }),
    /** Menu sections, in display order; tour group references are checked by the pack loader. */
    tour_groups: z
      .array(z.object({ id: z.string().regex(/^[a-z0-9-]+$/), label: LocalizedText }))
      .min(1)
      .optional(),
    /** Content languages besides English, which is always required. */
    languages: z
      .array(LanguageCode)
      .refine((langs) => !langs.includes('en'), { message: '"en" is implicit; do not list it' })
      .refine((langs) => new Set(langs).size === langs.length, { message: 'duplicate language' }),
    /** Name the e2e smoke test searches for. */
    smoke_landmark: z.string().min(1),
    /**
     * What the README clip shows: a landmark, by its OSM id, for its street life, a season of
     * `life.seasons` and a tour.
     */
    demo: z
      .strictObject({
        landmark: OsmId,
        season: z.string().min(1),
        tour: z.string().min(1),
      })
      .optional(),
    /**
     * Where the city opens: an OSM feature (e.g. the main plaza) whose center the pipeline
     * resolves into the meta's default camera. Without it, the boundary centroid is used.
     */
    focus: z.strictObject({ osm_id: OsmId, zoom: CameraState.shape.zoom }).optional(),
    /**
     * Admin level of the provinces or states named at Region level (default 4, which fits most
     * countries).
     */
    province_admin_level: z.int().min(2).max(11).optional(),
    /** The simulated traffic's vehicle mix (default: cars, motorcycles, buses, and trucks). */
    traffic: Traffic.optional(),
    /** The winds by season (default: a breeze from the east all year). */
    climate: Climate.optional(),
    /** Which names the map shows first and where they keep off (names.ts). */
    names: Names.optional(),
    /** The walls of buildings somebody described, for the tilted map (facades.ts). */
    facades: z
      .array(Facade)
      .max(MOST_FACADES)
      .refine((all) => new Set(all.map((one) => one.building)).size === all.length, {
        message: 'duplicate building',
      })
      .optional(),
    /** Its big LED screens (screens.ts). */
    screens: z
      .array(Screen)
      .max(MOST_SCREENS)
      .refine((all) => new Set(all.map(({ id }) => id)).size === all.length, {
        message: 'duplicate id',
      })
      .optional(),
    /** The billboards beside its streets and on its roofs, for the tilted map (billboards.ts). */
    billboards: z
      .array(Billboard)
      .max(MOST_BILLBOARDS)
      .refine((all) => new Set(all.map(({ id }) => id)).size === all.length, {
        message: 'duplicate id',
      })
      .optional(),
    /**
     * The city's time zone: the clock its daily rhythm, fixed times of day, and seasons follow
     * (default: the sun's time at the city's longitude).
     */
    timezone: TimeZone.optional(),
    /** The daily rhythm of the life layer (default: rhythm.ts `DEFAULT_RHYTHM`). */
    life: CityLife.optional(),
    streets: CityStreets.optional(),
  })
  .superRefine((city, ctx) => {
    if (city.seen_houses && !city.building_heights)
      ctx.addIssue({
        code: 'custom',
        path: ['seen_houses'],
        message: 'needs building_heights: the houses are read from its picture',
      });
    if (city.row_houses && !city.seen_houses)
      ctx.addIssue({
        code: 'custom',
        path: ['row_houses'],
        message: 'needs seen_houses: the rows ship in its archive',
      });
    // The city's own localized fields follow the same language rule as its content.
    const text = localizedText(city.languages);
    const fields = [
      [['name'], city.name],
      [['subdivision', 'label'], city.subdivision.label],
      ...(city.climate?.mountain
        ? ([[['climate', 'mountain', 'name'], city.climate.mountain.name]] as const)
        : []),
      ...(city.climate?.mountain?.rain
        ? ([
            [
              ['climate', 'mountain', 'rain', 'river', 'name'],
              city.climate.mountain.rain.river.name,
            ],
          ] as const)
        : []),
    ] as const;
    for (const [path, value] of fields) {
      for (const issue of text.safeParse(value).error?.issues ?? []) {
        ctx.addIssue({ code: 'custom', path: [...path, ...issue.path], message: issue.message });
      }
    }
    const groupIds = new Set<string>();
    for (const [index, group] of (city.tour_groups ?? []).entries()) {
      if (groupIds.has(group.id))
        ctx.addIssue({
          code: 'custom',
          path: ['tour_groups', index, 'id'],
          message: `duplicate tour group "${group.id}"`,
        });
      groupIds.add(group.id);
      for (const issue of text.safeParse(group.label).error?.issues ?? [])
        ctx.addIssue({
          code: 'custom',
          path: ['tour_groups', index, 'label', ...issue.path],
          message: issue.message,
        });
    }
    for (const [index, season] of (city.life?.seasons ?? []).entries()) {
      for (const issue of text.safeParse(season.title).error?.issues ?? [])
        ctx.addIssue({
          code: 'custom',
          path: ['life', 'seasons', index, 'title', ...issue.path],
          message: issue.message,
        });
    }
  });
export type City = z.infer<typeof City>;

/** A city's generated `<slug>.meta.json`: what the web app needs before loading tiles. */
export const CityMeta = z.object({
  slug: z.string().min(1),
  name: LocalizedText,
  subdivisionLabel: LocalizedText,
  languages: z.array(LanguageCode),
  /** The city boundary's bbox. */
  bounds: BBox,
  /** The camera is clamped to this. */
  regionBounds: BBox,
  defaultCamera: CameraState,
  /** Earliest year with dated data, and the build year. */
  yearRange: z.tuple([Year, Year]),
  /** Map source credits, including one standalone OpenStreetMap credit. */
  attribution: z.array(z.string().min(1)),
});
export type CityMeta = z.infer<typeof CityMeta>;

const Sha256 = z.string().regex(/^[0-9a-f]{64}$/, 'expected a hex sha256');

/** `<city>.detail-layouts.json`: geometry/selection fingerprints used by smoke tests. */
export const DetailLayouts = z.record(z.string().regex(/^detail\/[a-z0-9-]+$/), Sha256);
export type DetailLayouts = z.infer<typeof DetailLayouts>;

/**
 * A city pack's `tiles.lock.json` (DATA.md §9): which GitHub release holds the city's generated
 * files, and each file's sha256, so builds fetch exactly the tiles that were published.
 */
export const TilesLock = z.object({
  /** `owner/name` of the GitHub repository with the release. */
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/, 'expected owner/name'),
  /** The release tag, e.g. `tiles-naga-20260929-1930`. */
  tag: z.string().regex(/^tiles-[a-z0-9-]+$/, 'expected tiles-<slug>-<stamp>'),
  /** Release asset name (a file in `apps/web/public/tiles/`) → its sha256. */
  files: z
    .record(z.string().regex(/^\w[\w.-]*$/, 'expected a plain file name'), Sha256)
    .refine((files) => Object.keys(files).length > 0, 'at least one file'),
});
export type TilesLock = z.infer<typeof TilesLock>;

/**
 * A city's `spots.json`: the fixed views `pnpm spots` compares before and after a visual change,
 * and the weekly check times. Moving one breaks its comparison with earlier pictures of it.
 */
export const MapSpots = z.strictObject({
  spots: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-z0-9-]+$/, 'expected lowercase letters, digits and dashes'),
        /** What to look at there. */
        shows: z.string().trim().min(1),
        camera: CameraState,
        /** The looks in which the weekly check times the map here. */
        timed: z
          .array(z.enum(['day', 'night', 'rain']))
          .min(1)
          .optional(),
      }),
    )
    .min(1)
    .refine((all) => new Set(all.map((one) => one.id)).size === all.length, 'duplicate id'),
});
export type MapSpots = z.infer<typeof MapSpots>;

/**
 * A city's generated `<slug>.art.json`: its landmark art, placed. `bbox` is the feature's
 * footprint (or, for a point, its `footprint_m` around it) and `anchor` its label anchor.
 */
export const CityArt = z.object({
  pieces: z.array(
    z.object({
      id: z.string().min(1),
      osm_id: OsmId,
      title: z.string().min(1),
      status: z.enum(['draft', 'verified']),
      priority: z.int().min(0).max(100),
      bbox: BBox,
      anchor: z.tuple([z.number(), z.number()]),
      palette: z.record(z.string().length(1), ArtRole),
      variants: z.array(ArtVariant).min(1),
    }),
  ),
});
export type CityArt = z.infer<typeof CityArt>;

/** Feature classes the pipeline assigns and the renderer themes (DATA.md §3, SPEC.md §4). */
export const AtlasClass = z.enum(ATLAS_CLASSES);
export type AtlasClass = z.infer<typeof AtlasClass>;

/** Vector tile layers, one per class group. */
export const TileLayer = z.enum([
  'utilities',
  'water',
  'roads',
  'buildings',
  'landuse',
  'terrain',
  'poi',
  'admin',
  'labels',
  'events',
]);
export type TileLayer = z.infer<typeof TileLayer>;

/** Utility identities and coordinates survive MVT clipping as a validated JSON property. */
const UtilityPosition = MercatorPosition;
const UtilityDirection = z
  .tuple([z.number(), z.number()])
  .refine((v) => Math.abs(Math.hypot(...v) - 1) < 0.001, 'expected unit direction');
export const UtilityPoleSchema = z.strictObject({
  id: z.string().min(1),
  road: z.string().min(1),
  component: z.string().min(1),
  at: UtilityPosition,
  heading: UtilityDirection,
  normal: UtilityDirection,
  transformer: z.boolean(),
  sharedLamp: z.string().min(1).optional(),
  partner: z.string().min(1).optional(),
}) satisfies z.ZodType<UtilityPoleType>;
export const UtilitySpanSchema = z
  .strictObject({
    id: z.string().min(1),
    kind: z.enum(['corridor', 'crossing', 'junction']),
    from: UtilityPoleSchema,
    to: UtilityPoleSchema,
    seed: z.int().min(0).max(0xffffffff),
  })
  .refine((v) => v.from.id !== v.to.id, 'self span') satisfies z.ZodType<UtilitySpanType>;
export const UtilityRecordSchema = z.discriminatedUnion('kind', [
  z.strictObject({ version: z.literal(1), kind: z.literal('pole'), pole: UtilityPoleSchema }),
  z.strictObject({ version: z.literal(1), kind: z.literal('span'), span: UtilitySpanSchema }),
]) satisfies z.ZodType<UtilityRecordType>;
