import { join } from 'node:path';
import { type ProcessionRoute } from '@atlas/shared';
import { CityProcessions } from '@atlas/shared/schemas';
import type { Feature, Geometry } from 'geojson';
import { simplifyLine } from './lib/geo';
import { readFeatures, readJson, writeJson } from './lib/io';
import { Territory, geometryOutsideVoid } from './lib/territory';
import { routeProcessions } from './lib/procession';
import { files, type Step } from './step';

/** Rounding moves a point this far anyway, m, so one this near the line without it says nothing. */
const ROUNDING_M = 0.06;

/** Sub-metre coordinate precision for new event geography; legacy fluvial data stays exact. */
export function quantizeGroundRoutes(routes: readonly ProcessionRoute[]): ProcessionRoute[] {
  const point = (q: readonly [number, number]): [number, number] => [
    Math.round(q[0] * 1e6) / 1e6,
    Math.round(q[1] * 1e6) / 1e6,
  ];
  const line = (points: readonly [number, number][]) => points.map(point);
  const rings = (polygons: readonly [number, number][][]) =>
    polygons.map((points) => {
      const rounded = line(points);
      if (
        rounded.length < 4 ||
        rounded[0]![0] !== rounded.at(-1)![0] ||
        rounded[0]![1] !== rounded.at(-1)![1]
      )
        return rounded;
      const vertices = rounded
        .slice(0, -1)
        .filter((p, i) => i === 0 || p[0] !== rounded[i - 1]![0] || p[1] !== rounded[i - 1]![1]);
      for (let i = 0; i < vertices.length && vertices.length > 3;) {
        const a = vertices[(i + vertices.length - 1) % vertices.length]!,
          b = vertices[i]!,
          c = vertices[(i + 1) % vertices.length]!;
        const dx = Math.round(b[0] * 1e6) - Math.round(a[0] * 1e6),
          dy = Math.round(b[1] * 1e6) - Math.round(a[1] * 1e6),
          ex = Math.round(c[0] * 1e6) - Math.round(b[0] * 1e6),
          ey = Math.round(c[1] * 1e6) - Math.round(b[1] * 1e6);
        if (dx * ey - dy * ex === 0 && dx * ex + dy * ey >= 0) vertices.splice(i, 1);
        else i++;
      }
      if (vertices.length < 3) return rounded;
      const ring = [...vertices, vertices[0]!],
        simple = simplifyLine(ring, ROUNDING_M);
      return simple.length > 3 ? simple : ring;
    });
  return routes.map((route): ProcessionRoute => {
    if (route.kind === 'fluvial')
      return {
        ...route,
        ...(route.crowd_ground && {
          crowd_ground: {
            grounds: rings(route.crowd_ground.grounds),
            blocked: rings(route.crowd_ground.blocked),
            water: rings(route.crowd_ground.water),
            bridges: rings(route.crowd_ground.bridges),
            ...(route.crowd_ground.closure_zone && {
              closure_zone: rings(route.crowd_ground.closure_zone),
            }),
          },
        }),
      };
    if (route.kind === 'mass')
      return {
        ...route,
        site: {
          ...route.site,
          location: point(route.site.location),
          anchor: point(route.site.anchor),
          grounds: rings(route.site.grounds),
          ...(route.site.closure_zone && { closure_zone: rings(route.site.closure_zone) }),
          ...(route.site.seated_grounds && { seated_grounds: rings(route.site.seated_grounds) }),
          ...(route.site.altar_ground && { altar_ground: rings(route.site.altar_ground) }),
          ...(route.site.altar && {
            altar: { ...route.site.altar, at: point(route.site.altar.at) },
          }),
          blocked: rings(route.site.blocked),
          approaches: rings(route.site.approaches),
          roads: route.site.roads.map((road) => ({ ...road, line: line(road.line) })),
        },
      };
    return {
      ...route,
      route: line(route.route),
      blocked: rings(route.blocked),
      ...(route.crowd_grounds && { crowd_grounds: rings(route.crowd_grounds) }),
      ...(route.water && { water: rings(route.water) }),
      ...(route.bridges && { bridges: rings(route.bridges) }),
    };
  });
}

export function validateRouteTerritory(routes: readonly ProcessionRoute[], territory: Territory) {
  const point = (coordinates: number[]): Geometry => ({ type: 'Point', coordinates });
  const line = (coordinates: number[][]): Geometry => ({ type: 'LineString', coordinates });
  const polygons = (rings: number[][][]): Geometry[] =>
    rings.map((r) => ({ type: 'Polygon', coordinates: [r] }));
  for (const route of routes) {
    const geometries: Geometry[] =
      route.kind === 'mass'
        ? [
            point(route.site.location),
            point(route.site.anchor),
            ...polygons(route.site.grounds),
            ...polygons(route.site.blocked),
            ...route.site.approaches.map(line),
            ...route.site.roads.map((r) => line(r.line)),
          ]
        : [
            line(route.route),
            ...(route.kind === 'fluvial'
              ? []
              : [
                  ...polygons(route.blocked),
                  ...polygons(route.water ?? []),
                  ...polygons(route.bridges ?? []),
                ]),
          ];
    if (geometries.some((g) => !geometryOutsideVoid(g, territory)))
      throw new Error(`Procession ${route.id}: emitted geography crosses the territory void`);
  }
}

// Build <city>.processions.json: river and street routes, and outdoor Mass permissions.
export const step: Step = {
  name: '07-processions',
  async run({ city, content, buildDir, outDir }) {
    if (content.processions.length === 0) {
      console.log('  no processions');
      return;
    }
    const features: Feature<Geometry, Record<string, unknown>>[] = [];
    for await (const f of readFeatures(join(buildDir, files.merged))) {
      features.push(f as Feature<Geometry, Record<string, unknown>>);
    }
    const { routes, warnings } = routeProcessions(features, content.processions);
    for (const warning of warnings) console.warn(`  warning: ${warning}`);
    const emitted = quantizeGroundRoutes(routes);
    validateRouteTerritory(
      emitted,
      Territory.parse(await readJson(join(buildDir, files.territory))),
    );
    await writeJson(
      join(outDir, `${city.slug}.processions.json`),
      CityProcessions.parse({ processions: emitted }),
    );
    for (const r of routes) {
      console.log(
        r.kind === 'mass'
          ? `  ${r.id}: gathering at ${r.site.id} (${r.status})`
          : `  ${r.id}: ${r.length_m} m ${r.kind}, ${r.route.length} points (${r.status})`,
      );
    }
  },
};
