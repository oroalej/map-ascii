import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { ContentBundle } from '@atlas/content';
import { Landmark, SubdivisionAreas } from '@atlas/shared/schemas';
import type { SubdivisionArea } from '@atlas/shared';
import type { Polygon } from 'geojson';
import booleanPointInPolygon from '@turf/boolean-point-in-polygon';
import turfCentroid from '@turf/centroid';
import type { Geography } from './02-convert';
import type { AtlasFeature } from './03-normalize';
import { placeArt } from './lib/art';
import {
  applyBuildingHeights,
  curatedHeights,
  readBuildingHeights,
  standingCells,
} from './lib/building-heights';
import { canopyFeatures } from './lib/canopy';
import { fetchCanopy } from './lib/canopy-fetch';
import { planParts } from './lib/plan';
import { enrichRoofs } from './lib/roofs';
import { tracedFeatures, tracedOf } from './lib/greens';
import { landcoverFeatures, applyLandcoverTreeOverrides } from './lib/landcover';
import { mergeCemeteries } from './lib/cemeteries';
import { finalizeDetailSelections, mergeSiteDetails } from './lib/site-detail';
import { mergeLifeSites } from './lib/life-sites';
import { openBuildingFeatures } from './lib/open-buildings';
import { mergeTracedRoofs } from './lib/traced-roofs';
import { laidFeatures } from './lib/laid-estates';
import { splitHouses } from './lib/beyond';
import { SEEN_ID_PREFIX, seenHouses } from './lib/seen-houses';
import type { OpenBuildings } from './lib/open-buildings-fetch';
import { mergeTraffic } from './lib/traffic';
import { applyRoadExclusions } from './lib/streets';
import { detailBounds } from './lib/geo';
import { readFeatures, readJson, writeFeatures, writeJson } from './lib/io';
import { files, type Step } from './step';
import { writeDetailLayouts } from './lib/detail-layout';
import { Territory, inTerritory, removeVoid } from './lib/territory';
import { shopAnchor } from './lib/frontage';

/** The OSM buildings a curated outline replaces, first one first. */
const replacedBy = (landmark: ContentBundle['landmarks'][number]) => [landmark.replaces!].flat();

/**
 * Swap each OSM building that curated landmark outlines `replace` for those outlines, in place.
 * An outline inherits its first replaced building's normalized properties and tile layer, so it
 * is drawn, roofed and lit like any other building; its feature id is the landmark id.
 */
function replaceWithCuratedOutlines(
  features: AtlasFeature[],
  landmarks: ContentBundle['landmarks'],
) {
  const curated = landmarks.filter((l) => l.replaces);
  if (curated.length === 0) return;
  const attached = new Set(landmarks.map((l) => l.osm_id));
  const targets = new Map<string, AtlasFeature>();
  for (const landmark of curated) {
    if (landmark.geometry!.type !== 'Polygon')
      throw new Error(`Curated landmark outline is not a Polygon: ${landmark.id}`);
    for (const target of replacedBy(landmark)) {
      if (attached.has(target))
        throw new Error(`Replaced feature ${target} also hosts a landmark (${landmark.id})`);
      const feature = features.find((f) => f.properties.id === target);
      if (
        !feature ||
        feature.properties.class !== 'building' ||
        feature.geometry.type !== 'Polygon'
      )
        throw new Error(`Replaced feature is not a building polygon in the data: ${target}`);
      targets.set(target, feature);
    }
  }
  for (let i = features.length - 1; i >= 0; i--) {
    if (targets.has(features[i]!.properties.id)) features.splice(i, 1);
  }
  for (const landmark of curated) {
    const { properties, tippecanoe } = targets.get(replacedBy(landmark)[0]!)!;
    const { name: _name, osm_name: _osmName, ...inherited } = properties;
    features.push({
      type: 'Feature',
      geometry: landmark.geometry as AtlasFeature['geometry'],
      properties: { ...inherited, id: landmark.id },
      tippecanoe: { ...tippecanoe },
    });
  }
}

type Placement = { territory: Territory; subdivisions: readonly SubdivisionArea[] };

/** The subdivision containing a point, for features the pipeline places itself. */
function subdivisionAt(lng: number, lat: number, subdivisions: readonly SubdivisionArea[]) {
  const area = subdivisions.find(
    (a) =>
      (a.geometry.type === 'Polygon' || a.geometry.type === 'MultiPolygon') &&
      booleanPointInPolygon([lng, lat], a.geometry as Parameters<typeof booleanPointInPolygon>[1]),
  );
  return area && { subdivision: area.name, subdivision_approx: area.approximate };
}

/**
 * A curated outline that stands alone (an arch, a gate) rather than replacing an OSM building:
 * a small building of its curated height, whose feature id is the landmark id.
 */
function curatedStructure(
  landmark: ContentBundle['landmarks'][number],
  placement: Placement | undefined,
): AtlasFeature {
  if (!placement) throw new Error(`Curated outline ${landmark.id} requires territory admission`);
  const ring = (landmark.geometry as Polygon).coordinates[0]!;
  if (ring.some(([lng, lat]) => !inTerritory(lng!, lat!, placement.territory)))
    throw new Error(`Curated outline ${landmark.id} is outside the territory`);
  const [lng, lat] = turfCentroid(landmark.geometry as Polygon).geometry.coordinates as [
    number,
    number,
  ];
  return {
    type: 'Feature',
    geometry: landmark.geometry as Polygon,
    properties: {
      id: landmark.id,
      class: 'building',
      height: landmark.height_m!,
      ...subdivisionAt(lng, lat, placement.subdivisions),
    },
    tippecanoe: { layer: 'buildings', minzoom: 12, maxzoom: 16 },
  };
}

/**
 * Join curated landmarks onto features: by `osm_id`, as curated outlines replacing an OSM
 * building, or as standalone curated outlines. Curated names and dates win over OSM's.
 * Present-day food tenants can have independent Point identities; other standalone geometry
 * remains outside this merge.
 */
export function mergeContent(
  features: AtlasFeature[],
  content: ContentBundle,
  placement?: Placement,
): AtlasFeature[] {
  replaceWithCuratedOutlines(features, content.landmarks);
  const byOsmId = new Map<string, ContentBundle['landmarks'][number]>();
  const points: AtlasFeature[] = [];
  for (const raw of content.landmarks) {
    const landmark = Landmark.parse(raw);
    if (landmark.replaces) {
      byOsmId.set(landmark.id, landmark);
      continue;
    }
    if (landmark.osm_id) {
      if (byOsmId.has(landmark.osm_id))
        throw new Error(`Duplicate landmark osm_id: ${landmark.osm_id}`);
      byOsmId.set(landmark.osm_id, landmark);
      continue;
    }
    if (landmark.height_m !== undefined) {
      if (features.some((f) => f.properties.id === landmark.id))
        throw new Error(`Duplicate feature identity: ${landmark.id}`);
      features.push(curatedStructure(landmark, placement));
      byOsmId.set(landmark.id, landmark);
      continue;
    }
    if (landmark.type !== 'food' || landmark.geometry?.type !== 'Point')
      throw new Error(`Standalone landmark geometry is not supported yet: ${landmark.id}`);
    if (!placement) throw new Error(`Point landmark ${landmark.id} requires territory admission`);
    const [lng, lat] = landmark.geometry.coordinates as [number, number];
    if (!inTerritory(lng, lat, placement.territory))
      throw new Error(`Point landmark ${landmark.id} is outside the territory`);
    if (features.some((f) => f.properties.id === landmark.id))
      throw new Error(`Duplicate feature identity: ${landmark.id}`);
    const feature: AtlasFeature = {
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: {
        id: landmark.id,
        class: 'furniture',
        variant: 'shop_food',
        name: landmark.name.en,
        landmark: true,
        landmark_id: landmark.id,
        ...subdivisionAt(lng, lat, placement.subdivisions),
      },
      tippecanoe: { layer: 'poi', minzoom: 16, maxzoom: 16 },
    };
    Object.assign(feature.properties, shopAnchor(feature));
    points.push(feature);
  }
  const joined = new Set<string>();
  for (const feature of features) {
    const landmark = byOsmId.get(feature.properties.id);
    if (!landmark) continue;
    joined.add(landmark.id);
    const p = feature.properties;
    p.landmark = true;
    p.landmark_id = landmark.id;
    if (landmark.type === 'heritage' || landmark.heritage) p.heritage = true;
    else delete p.heritage;
    // Curated landmarks (with facts) and heritage sites draw the ◆ and join the Landmark legend;
    // other records only carry site details and keep their own class marker. Food places keep
    // their facts dialog but stay out of the Landmark group.
    if ((landmark.facts && landmark.type !== 'food') || p.heritage) p.notable = true;
    else delete p.notable;
    if (p.name && p.name !== landmark.name.en) p.osm_name = p.name;
    p.name = landmark.name.en;
    if (landmark.start_year !== undefined || landmark.end_year !== undefined) {
      delete p.start_year;
      delete p.end_year;
      if (landmark.start_year !== undefined) p.start_year = landmark.start_year;
      if (landmark.end_year !== undefined) p.end_year = landmark.end_year;
      if (landmark.certainty !== 'unknown') p.certainty = landmark.certainty;
    }
  }

  const missing = content.landmarks.filter((l) => l.osm_id && !joined.has(l.id));
  if (missing.length > 0) {
    const list = missing.map((l) => `${l.id} (${l.osm_id})`).join(', ');
    throw new Error(`Landmarks not found in the OSM data (outside the detail bbox?): ${list}`);
  }

  const merged = [...features, ...points];
  for (const feature of merged) addLabelAnchor(feature);
  return merged;
}

/**
 * Give named landmarks, monuments, and places a label anchor: a point's own position, or an
 * area's centroid. It is computed once from the full geometry, before tiling clips it, so the
 * label lands in the same place whichever tile the renderer reads it from. (Street names follow
 * their street's geometry instead.)
 */
export function addLabelAnchor(feature: AtlasFeature) {
  const p = feature.properties;
  if (!p.name || !(p.landmark || p.class === 'monument' || p.class === 'place_label')) return;
  const [lng, lat] = turfCentroid(feature).geometry.coordinates as [number, number];
  p.label_lng = Math.round(lng * 1e7) / 1e7;
  p.label_lat = Math.round(lat * 1e7) / 1e7;
}

const cameraProblem = (where: string, lng: number, lat: number, territory: Territory) =>
  inTerritory(lng, lat, territory)
    ? []
    : [
        `${where}: camera ${lat}, ${lng} is outside the ${territory.territory ? 'territory' : 'region'}`,
      ];

/** Camera admission can fail before generating any curated display parts. */
export function checkTourCameras(tours: ContentBundle['tours'], territory: Territory): string[] {
  return tours.flatMap((tour) =>
    tour.steps.flatMap((step, i) =>
      cameraProblem(`${tour.id} step ${i + 1}`, step.camera.lng, step.camera.lat, territory),
    ),
  );
}

/** Check completed survivor identities; camera admission is checked before enrichment. */
export function checkTours(
  features: readonly AtlasFeature[],
  tours: ContentBundle['tours'],
): string[] {
  const ids = new Set(features.map((f) => f.properties.id));
  const problems: string[] = [];
  for (const tour of tours) {
    tour.steps.forEach((step, i) => {
      const where = `${tour.id} step ${i + 1}`;
      for (const id of [...(step.select ? [step.select] : []), ...(step.highlight ?? [])]) {
        if (!ids.has(id)) problems.push(`${where}: ${id} is not in the data`);
      }
    });
  }
  return problems;
}

// Join the city pack's curated content onto features
export const step: Step = {
  name: '04-merge-content',
  async run(ctx) {
    const { city, content, rawDir, buildDir, outDir } = ctx;
    let features: AtlasFeature[] = [];
    for await (const f of readFeatures(join(buildDir, files.normalized))) {
      features.push(f as AtlasFeature);
    }
    features = applyRoadExclusions(features, city.streets?.exclusions);
    const { bounds, regionBounds } = await readJson<Geography>(join(buildDir, files.geography));
    const detailBbox = detailBounds(city, bounds, regionBounds);
    const territory = Territory.parse(await readJson(join(buildDir, files.territory)));
    const subdivisions = SubdivisionAreas.parse(await readJson(join(buildDir, files.subdivisions)));
    const cameraProblems = checkTourCameras(content.tours, territory);
    if (cameraProblems.length > 0)
      throw new Error(`Tours don't match the data:\n  ${cameraProblems.join('\n  ')}`);
    for (const site of city.life?.sites ?? []) {
      if (site.position && !inTerritory(...site.position, territory))
        throw new Error(`Life site ${site.id}: position is outside the territory`);
    }
    const merged = applyLandcoverTreeOverrides(
      mergeTraffic(
        mergeLifeSites(
          mergeContent(features, content, { territory, subdivisions }),
          city.life?.sites,
          regionBounds,
        ),
        city.life?.signals,
        city.streets,
        (stats) => console.log(`  streets: ${JSON.stringify(stats)}`),
      ),
      content.landcover,
    );
    // Plan-view landmark parts (belfries, domes, tiered bases) as their own small footprints.
    const { parts, warnings } = planParts(merged, content.plans);
    // Curated trees and land cover that OSM doesn't have yet.
    const landcover = landcoverFeatures(merged, content.landcover);
    // Standing detail parts and approaches reserve their ground before representative
    // burial rows are placed, including memorials added inside a mapped cemetery.
    const detail = mergeSiteDetails(
      [...merged, ...parts, ...landcover.features],
      content.details,
      subdivisions,
    );
    const cemeteries = mergeCemeteries(detail.features, content.cemeteries);
    if (cemeteries.stats.length) console.log(`  cemeteries: ${JSON.stringify(cemeteries.stats)}`);
    for (const warning of [...warnings, ...landcover.warnings, ...detail.warnings]) {
      console.warn(`  warning: ${warning}`);
    }
    // The ground that a season's installations need free.
    const seasonal = (city.life?.seasons ?? []).flatMap((s) =>
      (s.grounds ?? []).map((g) => g.ring),
    );
    // Houses past the city's line are found as well (19-beyond).
    const everywhere = { ...territory, territory: null, void: null };
    const buildings = city.open_buildings
      ? await readJson<OpenBuildings>(join(rawDir, files.rawOpenBuildings)).then(
          (saved) => saved.buildings,
          (cause: unknown) => {
            throw new Error('No saved open buildings to merge; rerun from step 01', { cause });
          },
        )
      : [];
    if (content.roofs.length) {
      const roofs = mergeTracedRoofs(
        cemeteries.features,
        content.roofs,
        buildings,
        subdivisions,
        city.open_buildings?.offsets_m,
      );
      cemeteries.features = roofs.features;
      console.log(`  traced roofs: ${JSON.stringify(roofs.stats)}`);
    }
    // Late, so every mapped or curated feature has already taken its ground.
    if (city.open_buildings) {
      const open = openBuildingFeatures(
        cemeteries.features,
        buildings,
        city.open_buildings,
        everywhere,
        subdivisions,
        seasonal,
        { tombs: !!city.seen_houses },
      );
      for (const feature of open.features) cemeteries.features.push(feature);
      console.log(`  open buildings: ${JSON.stringify(open.stats)}`);
    }
    const heights =
      city.building_heights &&
      (await readBuildingHeights(
        detailBbox,
        city.building_heights.year,
        join(rawDir, files.rawTemporal),
      ));
    if (city.seen_houses && heights) {
      const seen = openBuildingFeatures(
        cemeteries.features,
        seenHouses(heights.presence, standingCells(cemeteries.features, heights.presence), (at) =>
          inTerritory(...at, everywhere),
        ),
        { min_confidence: 0 },
        everywhere,
        subdivisions,
        seasonal,
        { idPrefix: SEEN_ID_PREFIX, tombs: true },
      );
      for (const feature of seen.features) cemeteries.features.push(feature);
      console.log(`  seen houses: ${JSON.stringify(seen.stats)}`);
    }
    // Once every building is on the map: they are what the picture is lined up with.
    if (city.building_heights && heights) {
      const { mistyped, misread } = city.building_heights;
      const applied = applyBuildingHeights(cemeteries.features, heights, {
        curated: curatedHeights(content),
        mistyped,
        misread,
      });
      for (const warning of applied.warnings) console.warn(`  warning: ${warning}`);
      console.log(`  building heights: ${JSON.stringify(applied.stats)}`);
    }
    for (const { properties } of cemeteries.features) delete properties.height_mapped;
    // What is newer than that picture, or it would be measured there as empty ground.
    if (city.seen_houses) {
      const laid = laidFeatures(cemeteries.features, content.grounds, territory, subdivisions, seasonal); // prettier-ignore
      for (const feature of laid.features) cemeteries.features.push(feature);
      console.log(`  newer estates: ${JSON.stringify(laid.stats)}`);
    }
    // Last, so that no trunk stands in a building or on anything mapped.
    if (city.canopy) {
      const canopy = canopyFeatures(
        cemeteries.features,
        await fetchCanopy(detailBbox, join(rawDir, files.rawCanopy), { offline: true }),
        city.canopy,
        // Farther out nothing is mapped that a tree could keep off.
        { ...territory, regionBounds: detailBbox },
        subdivisions,
        seasonal,
        tracedFeatures(tracedOf(city, content.grounds)),
      );
      for (const feature of canopy.features) cemeteries.features.push(feature);
      console.log(`  canopy: ${JSON.stringify(canopy.stats)}`);
    }
    const roofs = enrichRoofs(cemeteries.features);
    finalizeDetailSelections(cemeteries.features);
    const tourIds = new Set(
      content.tours.flatMap((tour) =>
        tour.steps.flatMap((step) => [
          ...(step.select ? [step.select] : []),
          ...(step.highlight ?? []),
        ]),
      ),
    );
    const tourProblems = content.tours.length
      ? checkTours(
          cemeteries.features.filter(
            (f) => tourIds.has(f.properties.id) && removeVoid(f, territory) !== undefined,
          ),
          content.tours,
        )
      : [];
    if (tourProblems.length > 0)
      throw new Error(`Tours don't match the data:\n  ${tourProblems.join('\n  ')}`);
    console.log(`  roofs: ${JSON.stringify(roofs)}`);
    const [held, past] = splitHouses(cemeteries.features, territory);
    await writeFeatures(join(buildDir, files.merged), held);
    await writeFeatures(join(buildDir, files.pastHouses), past);
    console.log(
      `  joined ${content.landmarks.length} landmarks; ${parts.length} landmark parts; ` +
        `${landcover.features.length} curated trees and areas; checked ${content.tours.length} tours`,
    );

    // Landmark art, placed on its features, for the renderer (<city>.art.json).
    const art = placeArt(features, content.art);
    await mkdir(outDir, { recursive: true });
    await writeJson(join(outDir, `${city.slug}.art.json`), art);
    await writeJson(join(outDir, `${city.slug}.landmarks.json`), content.landmarks);
    await writeJson(join(outDir, `${city.slug}.tours.json`), content.tours);
    await writeDetailLayouts(ctx);
    const drafts = art.pieces.filter((p) => p.status === 'draft').length;
    console.log(`  placed ${art.pieces.length} art pieces (${drafts} draft)`);
  },
};
