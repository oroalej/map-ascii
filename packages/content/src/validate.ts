import { access, readdir, readFile } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  type DialogueCatalog,
  processionReferenceErrors,
  resolveProcessionSchedules,
  ProcessionScheduleError,
} from '@atlas/shared';
import {
  BuiltUp,
  City,
  contentSchemas,
  dialogueCatalog,
  moodWords,
  FirstSeen,
  historyMoments,
  HistoryScenes,
  historyTimeline,
  momentIssues,
  MapSpots,
  TilesLock,
  type HistoryMoments,
  type HistoryTimeline,
  type MoodWordsFile,
} from '@atlas/shared/schemas';
import type { z } from 'zod';

/**
 * Absolute path of `packages/content`. City packs live in its `cities/` folder. (Not
 * `new URL('..', import.meta.url)`: bundlers such as Turbopack treat that as an asset import.)
 */
export const contentRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

type Schemas = ReturnType<typeof contentSchemas>;

const collections = {
  dishes: 'Dish',
  landmarks: 'Landmark',
  events: 'Event',
  'name-history': 'NameHistory',
  tours: 'Tour',
  art: 'LandmarkArt',
  plans: 'LandmarkPlan',
  landcover: 'Landcover',
  grounds: 'LaidGrounds',
  roofs: 'TracedRoofs',
  details: 'SiteDetail',
  cemeteries: 'Cemetery',
  processions: 'Procession',
} as const satisfies Record<string, keyof Schemas>;

type Collections = typeof collections;

export type ContentBundle = { [K in keyof Collections]: z.infer<Schemas[Collections[K]]>[] };

/**
 * A registered city: its validated config and content, and where its published tiles are
 * (`tiles.lock.json`, written by `pnpm data:publish`), if they have been published.
 */
export type CityPack = {
  city: City;
  content: ContentBundle;
  dialogue?: DialogueCatalog;
  moodWords?: MoodWordsFile;
  tilesLock?: TilesLock;
  /** The fixed views that before and after pictures show (`spots.json`). */
  spots?: MapSpots;
  /**
   * The year timeline (`history/`): the sourced past, the events and buildings it visits, what
   * plays on the map at them, the ground satellites measured as built-up, and when buildings were first seen.
   */
  history?: {
    timeline: HistoryTimeline;
    moments?: HistoryMoments;
    scenes?: HistoryScenes;
    builtUp?: BuiltUp;
    firstSeen?: FirstSeen;
  };
};

export type ContentError = { file: string; message: string };

async function listJson(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true, recursive: true });
    return entries
      .filter((e) => e.isFile() && e.name.endsWith('.json'))
      .map((e) => join(e.parentPath, e.name))
      .sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

async function exists(path: string): Promise<boolean> {
  try {
    await access(path);
    return true;
  } catch {
    return false;
  }
}

async function listDirs(dir: string): Promise<string[]> {
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    return entries
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort();
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
}

/** Parse and validate one JSON file, recording every problem in `errors`. */
async function readValid<T>(
  path: string,
  schema: z.ZodType<T>,
  file: string,
  errors: ContentError[],
): Promise<T | undefined> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(path, 'utf8'));
  } catch (err) {
    const missing = (err as NodeJS.ErrnoException).code === 'ENOENT';
    errors.push({ file, message: missing ? 'missing' : `invalid JSON: ${(err as Error).message}` });
    return undefined;
  }
  const result = schema.safeParse(raw);
  if (!result.success) {
    for (const issue of result.error.issues) {
      errors.push({ file, message: `${issue.path.join('.') || '(root)'}: ${issue.message}` });
    }
    return undefined;
  }
  return result.data;
}

/**
 * Load and validate every city pack under `<root>/cities/` (or only `only`, a city slug).
 * A pack is its `city.json` plus content collections, whose localized fields may use only the
 * city's declared languages. Returns the valid packs plus every validation error, so callers
 * can report everything at once and then fail.
 */
export async function loadCityPacks(
  root: string = contentRoot,
  { only }: { only?: string } = {},
): Promise<{ packs: CityPack[]; errors: ContentError[] }> {
  const packs: CityPack[] = [];
  const errors: ContentError[] = [];
  const toFile = (path: string) => relative(root, path).split(sep).join('/');
  const citiesDir = join(root, 'cities');

  const slugs = (await listDirs(citiesDir)).filter((slug) => only === undefined || slug === only);
  if (only !== undefined && slugs.length === 0) {
    errors.push({ file: `cities/${only}`, message: 'no such city pack' });
  }

  for (const slug of slugs) {
    const dir = join(citiesDir, slug);
    const configFile = toFile(join(dir, 'city.json'));
    const city = await readValid(join(dir, 'city.json'), City, configFile, errors);
    if (!city) continue;
    if (city.slug !== slug) {
      errors.push({
        file: configFile,
        message: `slug "${city.slug}" must match its folder "${slug}"`,
      });
      continue;
    }

    const schemas = contentSchemas(city.languages);
    const content: ContentBundle = {
      dishes: [],
      landmarks: [],
      events: [],
      'name-history': [],
      tours: [],
      art: [],
      plans: [],
      landcover: [],
      grounds: [],
      roofs: [],
      details: [],
      cemeteries: [],
      processions: [],
    };
    const seenIds = new Map<string, string>();
    const before = errors.length;
    let invalidProcession = false;

    for (const [name, schemaName] of Object.entries(collections) as [
      keyof Collections,
      Collections[keyof Collections],
    ][]) {
      for (const path of await listJson(join(dir, name))) {
        const file = toFile(path);
        const record = await readValid(path, schemas[schemaName] as z.ZodType, file, errors);
        if (record === undefined) {
          if (name === 'processions') invalidProcession = true;
          continue;
        }
        const { id, osm_id } = record as { id?: string; osm_id?: string };
        const key = id ?? `${name}:${osm_id}`;
        const previous = seenIds.get(key);
        if (previous) {
          errors.push({ file, message: `duplicate id "${key}" (also in ${previous})` });
          continue;
        }
        seenIds.set(key, file);
        (content[name] as unknown[]).push(record);
      }
    }

    // Schema failures already identify the bad event. Resolve references only after
    // all records parse, so an existing invalid predecessor is not called missing.
    const references = invalidProcession
      ? []
      : processionReferenceErrors(content.processions, city.life?.seasons ?? []);
    for (const issue of references)
      errors.push({ file: seenIds.get(issue.id) ?? configFile, message: issue.message });
    if (!invalidProcession && references.length === 0) {
      try {
        resolveProcessionSchedules(content.processions);
      } catch (error) {
        if (!(error instanceof ProcessionScheduleError)) throw error;
        errors.push({ file: seenIds.get(error.id) ?? configFile, message: error.message });
      }
    }

    for (const { id, estate, overgrown } of content.grounds)
      if ((estate || overgrown) && !city.seen_houses)
        errors.push({
          file: seenIds.get(id) ?? configFile,
          message: 'estate and overgrown ground need seen_houses: they ship with those houses',
        });

    const landmarks = new Map(content.landmarks.map((l) => [l.id, l]));
    const instead = new Map(
      content.landmarks.flatMap(({ id, replaces }) =>
        [replaces ?? []].flat().map((gone) => [gone, id] as const),
      ),
    );
    city.facades?.forEach(({ building }, i) => {
      const id = instead.get(building);
      if (id || (building.startsWith('landmark/') && !landmarks.has(building)))
        errors.push({
          file: configFile,
          message: `facades.${i}.building: ${id ? `the map has "${id}" in the place of` : 'there is no'} "${building}"`,
        });
    });
    const dishes = new Set(content.dishes.map((dish) => dish.id));
    const tourGroups = new Set(city.tour_groups?.map((group) => group.id));
    for (const tour of content.tours) {
      const message = city.tour_groups
        ? tour.group === undefined
          ? 'group: required when the city declares tour_groups'
          : !tourGroups.has(tour.group)
            ? `group: no tour group "${tour.group}" in this city`
            : undefined
        : tour.group !== undefined
          ? 'group: the city does not declare tour_groups'
          : undefined;
      if (message) errors.push({ file: seenIds.get(tour.id) ?? configFile, message });
    }
    for (const landmark of content.landmarks)
      landmark.known_for?.forEach((id, index) => {
        if (!dishes.has(id))
          errors.push({
            file: seenIds.get(landmark.id) ?? configFile,
            message: `known_for.${index}: no dish "${id}" in this city`,
          });
      });
    for (const [index, season] of (city.life?.seasons ?? []).entries())
      for (const [where, ids = []] of [
        ['congregations', season.congregations?.landmarks],
        ['christmas.dawn', season.christmas?.dawn?.landmarks],
      ] as const)
        for (const id of ids) {
          const wrong = !landmarks.has(id)
            ? `no landmark "${id}"`
            : landmarks.get(id)!.type !== 'church' && `landmark "${id}" is not a church`;
          if (wrong)
            errors.push({
              file: configFile,
              message: `life.seasons.${index}.${where}.landmarks: ${wrong}`,
            });
        }

    for (const [sound, type] of [
      ['bells', 'church'],
      ['market', 'market'],
    ] as const)
      for (const id of city.life?.sounds?.[sound]?.places ?? [])
        if (!content.landmarks.some((l) => l.type === type && l.osm_id === id))
          errors.push({
            file: configFile,
            message: `life.sounds.${sound}.places: no ${type} landmark at "${id}"`,
          });
    if (city.names) {
      const known = new Set(content.landmarks.map((l) => l.id));
      const { first, clear = [] } = city.names;
      for (const id of [...first, ...clear.flatMap((c) => c.landmark ?? [])])
        if (!known.has(id))
          errors.push({ file: configFile, message: `names: no landmark "${id}" in this city` });
    }
    if (city.demo) {
      const { landmark, season, tour } = city.demo;
      const known = {
        landmark: content.landmarks.some((l) => l.osm_id === landmark),
        season: city.life?.seasons?.some((s) => s.id === season),
        tour: content.tours.some((t) => t.id === tour),
      };
      for (const key of ['landmark', 'season', 'tour'] as const)
        if (!known[key])
          errors.push({
            file: configFile,
            message: `demo.${key}: no ${key} "${city.demo[key]}" in this city`,
          });
    }

    const dialoguePath = join(dir, 'dialogue.json');
    const dialogue = (await exists(dialoguePath))
      ? await readValid(dialoguePath, dialogueCatalog(city.languages), toFile(dialoguePath), errors)
      : undefined;
    const wordsPath = join(dir, 'mood-words.json');
    const words = (await exists(wordsPath))
      ? await readValid(wordsPath, moodWords(city.languages), toFile(wordsPath), errors)
      : undefined;
    if (words && !(await exists(dialoguePath)))
      errors.push({
        file: toFile(wordsPath),
        message: 'nobody says these words in a city without a dialogue.json',
      });
    const ends = new Set(city.life?.routes?.ends.map((end) => end.id));
    words?.words.forEach(({ bound }, i) => {
      if (bound && !ends.has(bound))
        errors.push({
          file: toFile(wordsPath),
          message: `words.${i}.bound: no end "${bound}" in this city's life.routes`,
        });
    });
    const seasons = new Set(city.life?.seasons?.map((season) => season.id));
    for (const { id, conditions } of dialogue?.exchanges ?? []) {
      for (const season of conditions?.seasons ?? [])
        if (!seasons.has(season))
          errors.push({
            file: toFile(dialoguePath),
            message: `${id}: no season "${season}" in this city`,
          });
      if (conditions?.clouds && !city.climate?.mountain)
        errors.push({
          file: toFile(dialoguePath),
          message: `${id}: clouds need a mountain (climate.mountain) in this city`,
        });
      if (conditions?.mountainRain && !city.climate?.mountain?.rain)
        errors.push({
          file: toFile(dialoguePath),
          message: `${id}: mountainRain needs rain on a mountain (climate.mountain.rain) in this city`,
        });
    }
    const lockPath = join(dir, 'tiles.lock.json');
    const tilesLock = (await exists(lockPath))
      ? await readValid(lockPath, TilesLock, toFile(lockPath), errors)
      : undefined;
    const spotsPath = join(dir, 'spots.json');
    const spots = (await exists(spotsPath))
      ? await readValid(spotsPath, MapSpots, toFile(spotsPath), errors)
      : undefined;

    const timelinePath = join(dir, 'history', 'timeline.json');
    const timeline = (await exists(timelinePath))
      ? await readValid(timelinePath, historyTimeline(city.languages), toFile(timelinePath), errors)
      : undefined;
    const momentsPath = join(dir, 'history', 'moments.json');
    const moments = (await exists(momentsPath))
      ? await readValid(momentsPath, historyMoments(city.languages), toFile(momentsPath), errors)
      : undefined;
    if (timeline && moments)
      for (const message of momentIssues(timeline, moments))
        errors.push({ file: toFile(momentsPath), message });
    const scenesPath = join(dir, 'history', 'scenes.json');
    const scenes = (await exists(scenesPath))
      ? await readValid(scenesPath, HistoryScenes, toFile(scenesPath), errors)
      : undefined;
    for (const id of Object.keys(scenes?.scenes ?? {}))
      if (!moments?.moments.some((moment) => moment.id === id))
        errors.push({ file: toFile(scenesPath), message: `${id}: there is no such moment` });
    for (const year of Object.keys(scenes?.life ?? {}))
      if (!timeline?.stops.some((stop) => stop.year === +year && stop.year < timeline.map_from))
        errors.push({
          file: toFile(scenesPath),
          message: `life.${year}: the timeline has no such stop before the present-day map`,
        });
    const builtUpPath = join(dir, 'history', 'built-up.json');
    const builtUp = (await exists(builtUpPath))
      ? await readValid(builtUpPath, BuiltUp, toFile(builtUpPath), errors)
      : undefined;
    const measured = builtUp?.years.at(-1);
    if (timeline && measured !== undefined && measured >= timeline.map_from)
      errors.push({
        file: toFile(builtUpPath),
        message: `years: ${measured} must be before the timeline's map_from, ${timeline.map_from}`,
      });
    const firstSeenPath = join(dir, 'history', 'first-seen.json');
    const firstSeen = (await exists(firstSeenPath))
      ? await readValid(firstSeenPath, FirstSeen, toFile(firstSeenPath), errors)
      : undefined;

    if (errors.length === before)
      packs.push({
        city,
        content,
        ...(dialogue && { dialogue }),
        ...(words && { moodWords: words }),
        ...(tilesLock && { tilesLock }),
        ...(spots && { spots }),
        ...(timeline && {
          history: {
            timeline,
            ...(moments && { moments }),
            ...(scenes && { scenes }),
            ...(builtUp && { builtUp }),
            ...(firstSeen && { firstSeen }),
          },
        }),
      });
  }

  return { packs, errors };
}
