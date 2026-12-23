import * as z from 'zod';
import { ATLAS_CLASSES, CAMERA_RANGES, OSM_ID_PATTERN } from './constants';
import { shownIn } from './history';
import { DateCertainty, Sources, Year, localizedText } from './schemas';

const Position = z.tuple([z.number().min(-180).max(180), z.number().min(-85).max(85)]);
const Ring = z.array(Position).min(4);
const Geometry = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: Position }),
  z.object({ type: z.literal('LineString'), coordinates: z.array(Position).min(2) }),
  z.object({ type: z.literal('Polygon'), coordinates: z.array(Ring).min(1) }),
  z.object({ type: z.literal('MultiPolygon'), coordinates: z.array(z.array(Ring).min(1)).min(1) }),
]);

const HistoryId = z.string().regex(/^history\/[a-z0-9-]+$/, 'expected history/<slug>');
const endsLater = (v: { start_year: number; end_year?: number | undefined }) =>
  v.end_year === undefined || v.end_year > v.start_year;
const late = { message: 'end_year must be greater than start_year', path: ['end_year'] };

/** Where the camera stands: `at` is the middle of the view. */
const View = z.strictObject({
  at: Position,
  zoom: z.number().min(CAMERA_RANGES.zoom[0]).max(CAMERA_RANGES.zoom[1]),
});

/** A city pack's `history/timeline.json`: every claim in it carries its sources. */
export function historyTimeline(languages?: readonly string[]) {
  const text = localizedText(languages);
  const Feature = z
    .strictObject({
      id: HistoryId,
      class: z.enum(ATLAS_CLASSES),
      kind: z.string().optional(),
      name: text.optional(),
      start_year: Year,
      end_year: Year.optional(),
      certainty: DateCertainty,
      /** The outline or spot is an estimate, whatever the date's certainty. */
      placement: z.enum(['mapped', 'approximate']),
      height: z.number().positive().max(255).optional(),
      width: z.number().positive().max(500).optional(),
      replaces: z.array(z.string().min(1)).optional(),
      geometry: Geometry,
      sources: Sources,
    })
    .refine(endsLater, late);
  /**
   * An area filled with illustrated houses, or with today's buildings standing in for the ones
   * seen from above: the place is sourced, each house is not.
   */
  const Settlement = z
    .strictObject({
      id: HistoryId,
      name: text.optional(),
      start_year: Year,
      end_year: Year.optional(),
      houses: z.union([z.int().min(1).max(600), z.literal('today')]),
      /** How many of the illustrated houses, 0–1, have an iron roof instead of palm thatch. */
      iron: z.number().min(0).max(1).optional(),
      /** One outline, without holes: houses keep clear of what stands in it by themselves. */
      geometry: z.object({ type: z.literal('Polygon'), coordinates: z.array(Ring).length(1) }),
      sources: Sources,
    })
    .refine(endsLater, late);
  return z
    .strictObject({
      map_from: Year,
      keep: z.array(z.enum(ATLAS_CLASSES)),
      countryside: z.boolean().optional(),
      subdivisions_from: Year.optional(),
      stops: z
        .array(
          z.strictObject({
            year: Year,
            label: text.optional(),
            title: text,
            note: text,
            approximate: z.boolean().optional(),
            view: View.optional(),
            sources: Sources,
          }),
        )
        .min(1),
      features: z.array(Feature),
      settlements: z.array(Settlement),
    })
    .superRefine((value, ctx) => {
      value.stops.forEach((stop, i) => {
        if (i > 0 && stop.year <= value.stops[i - 1]!.year)
          ctx.addIssue({
            code: 'custom',
            path: ['stops', i, 'year'],
            message: 'stops must be in year order',
          });
      });
      const seen = new Set<string>();
      for (const [list, records] of [
        ['features', value.features],
        ['settlements', value.settlements],
      ] as const)
        records.forEach((record, i) => {
          if (seen.has(record.id))
            ctx.addIssue({
              code: 'custom',
              path: [list, i, 'id'],
              message: `duplicate id "${record.id}"`,
            });
          seen.add(record.id);
        });
    });
}
export type HistoryTimeline = z.infer<ReturnType<typeof historyTimeline>>;

/**
 * A city pack's `history/moments.json`: the events and buildings the timeline visits, in order.
 * An event is told at the first stop after it, which is the first map that can show it.
 */
export function historyMoments(languages?: readonly string[]) {
  const text = localizedText(languages);
  const Moment = z.strictObject({
    id: z.string().regex(/^moment\/[a-z0-9-]+$/, 'expected moment/<slug>'),
    stop: Year,
    year: Year,
    /** How the date is written, when it says more than the year. */
    date: text.optional(),
    certainty: DateCertainty,
    title: text,
    text,
    feature: z.union([HistoryId, z.string().regex(OSM_ID_PATTERN)]).optional(),
    ...View.shape,
    sources: Sources,
  });
  return z.strictObject({ moments: z.array(Moment) });
}
export type HistoryMoments = z.infer<ReturnType<typeof historyMoments>>;

/** What is wrong with a pack's moments beside its timeline, one line each. */
export function momentIssues({ stops, features }: HistoryTimeline, { moments }: HistoryMoments) {
  const issues: string[] = [];
  const seen = new Set<string>();
  let last = -Infinity;
  for (const { id, stop, year, feature } of moments) {
    if (seen.has(id)) issues.push(`${id}: duplicate id`);
    seen.add(id);
    if (stop < last) issues.push(`${id}: moments must be in the order of their stops`);
    last = Math.max(last, stop);
    const at = stops.findIndex((s) => s.year === stop);
    if (at < 0) issues.push(`${id}: the timeline has no stop ${stop}`);
    else if (year > stop || (at > 0 && year <= stops[at - 1]!.year))
      issues.push(`${id}: ${year} is not between the stop before and ${stop}`);
    if (!feature?.startsWith('history/')) continue;
    const record = features.find((f) => f.id === feature);
    if (!record || !shownIn(record, stop)) issues.push(`${id}: ${feature} is not shown in ${stop}`);
  }
  return issues;
}

/** A city pack's `history/built-up.json`, generated by `pnpm data:built-up` (`BuiltUpGround`). */
export const BuiltUp = z
  .strictObject({
    source: z.object({
      title: z.string().min(1),
      url: z.url(),
      license: z.string().min(1),
    }),
    /** What counts as built-up, for anyone checking it. */
    method: z.string().min(1),
    years: z.array(Year).min(1).max(10),
    west: z.number().min(-180).max(180),
    north: z.number().min(-85).max(85),
    cell: z.number().positive(),
    rows: z.array(z.string().regex(/^[.\d]+$/)).min(1),
  })
  .superRefine(({ years, rows }, ctx) => {
    if (years.some((year, i) => i > 0 && year <= years[i - 1]!))
      ctx.addIssue({ code: 'custom', path: ['years'], message: 'years must be in order' });
    rows.forEach((row, i) => {
      if (row.length !== rows[0]!.length)
        ctx.addIssue({ code: 'custom', path: ['rows', i], message: 'rows must be equally long' });
      if ([...row].some((cell) => cell !== '.' && Number(cell) >= years.length))
        ctx.addIssue({ code: 'custom', path: ['rows', i], message: 'a cell names no year' });
    });
  });
export type BuiltUp = z.infer<typeof BuiltUp>;

/** A city pack's `history/first-seen.json`, generated by `pnpm data:first-seen`. */
export const FirstSeen = z.strictObject({
  source: z.object({ title: z.string().min(1), url: z.url(), license: z.string().min(1) }),
  /** How a year was decided, for anyone checking it. */
  method: z.string().min(1),
  /** The first and last yearly picture read. */
  years: z.tuple([Year, Year]),
  buildings: z.strictObject({
    /** Buildings already seen in the first year, first seen later, and never seen clearly. */
    first_year: z.int().min(0),
    later: z.int().min(0),
    unseen: z.int().min(0),
  }),
  /** Year → ids of the buildings first seen that year (never the first year). */
  first_seen: z.record(z.string().regex(/^\d{4}$/), z.array(z.string().min(1))),
});
export type FirstSeen = z.infer<typeof FirstSeen>;
