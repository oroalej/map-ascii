/**
 * The golf course, the ponds, the landfill, the yard of road machines, the large fields, the open country and the building sites that a city's pack has traced
 * (`grounds/`), put together for the map (`<city>.grounds.json`, @atlas/shared grounds.ts): a tree at
 * each place along the course's rows, and sand by its greens, which no satellite picture shows well
 * enough to trace.
 */
import {
  cropDay,
  type ClearedGround,
  type ClosedRoad,
  type Depot,
  type GolfCourse,
  type Grounds,
  type Landfill,
  type LngLat,
  type LoadingYard,
  type Works,
  type OpenField,
  type Oval,
  type PowerLine,
  type PowerStation,
} from '@atlas/shared';
import type { LaidGrounds } from '@atlas/shared/schemas';
import type { Feature, Polygon, Position } from 'geojson';

type Golf = NonNullable<LaidGrounds['golf']>;
type Spot = readonly [x: number, y: number];

/** The pipeline's own dice: the same for the same names. */
function dice(...parts: readonly (string | number)[]): number {
  let hash = 2166136261;
  for (const letter of parts.join('/')) hash = Math.imul(hash ^ letter.charCodeAt(0), 16777619);
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 2 ** 32;
}

const TREES = {
  /** How much farther apart than a crown is wide trees of a row stand, and how far off its line at most, m. */
  apart: 1.05,
  off: 1.2,
  crown: 6,
  high: 8,
  /** How far a trunk keeps from a cart path or a road, and from a tree that the map has, m. */
  path: 2.5,
  tree: 4,
} as const;
/** Sand: how far from the edge of a green, m, and how large. */
const SAND = { off: [2, 4.5], long: [8, 13], wide: [4.5, 7] } as const;
/** How far from the middle of its fairway a bunker along it lies, as a share of half its width. */
const BESIDE = 0.86;

/** Meters east and south of a place. */
function plane([lng0, lat0]: LngLat) {
  const north = 110_574,
    east = 111_320 * Math.cos((lat0 * Math.PI) / 180);
  return {
    at: ([lng, lat]: Position): Spot => [(lng! - lng0) * east, (lat0 - lat!) * north],
    back: ([x, y]: Spot): LngLat => [round(lng0 + x / east, 6), round(lat0 - y / north, 6)],
  };
}
const round = (v: number, places: number) => Number(v.toFixed(places));

function toSegment([x, y]: Spot, [ax, ay]: Spot, [bx, by]: Spot): number {
  const [dx, dy] = [bx - ax, by - ay];
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}
const toLine = (at: Spot, line: readonly Spot[]) =>
  Math.min(...line.slice(1).map((to, i) => toSegment(at, line[i]!, to)));
const within = ([x, y]: Spot, ring: readonly Spot[]) =>
  ring.reduce((inside, [ax, ay], i) => {
    const [bx, by] = ring[(i || ring.length) - 1]!;
    return ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax ? !inside : inside;
  }, false);
const open = <T>(ring: readonly T[]) => ring.slice(0, -1);
/** A bearing, degrees clockwise from north, as an oval has it: radians from east round through south. */
const wayOf = (bearing: number) => round(((bearing - 90) * Math.PI) / 180, 3);

function courseOf(id: string, golf: Golf, mapped: readonly Feature[]): GolfCourse {
  const { at, back } = plane(golf.outline[0]!);
  const half = golf.fairway_m / 2;
  const holes = golf.holes.map(({ par, line, green }) => {
    const [lng, lat] = line.at(-1)!;
    const [long, wide] = green.size_m;
    return { par, line, green: [lng, lat, long / 2, wide / 2, wayOf(green.bearing_deg)] as Oval };
  });
  const lines = holes.map(({ line }) => line.map(at));
  const greens = holes.map(({ green }) => ({ at: at(green), reach: Math.max(green[2], green[3]) }));
  const outline = golf.outline.map(at);

  const oval = ({ at: [lng, lat], size_m: [long, wide], bearing_deg }: NonNullable<Golf['bunkers']>[number]): Oval => [lng, lat, long / 2, wide / 2, wayOf(bearing_deg)]; // prettier-ignore
  const made = holes.flatMap(({ par, green }, h): Oval[] => {
    const line = lines[h]!;
    const [gx, gy] = line.at(-1)!,
      [px, py] = line.at(-2)!;
    const comes = Math.atan2(gy - py, gx - px);
    const between = ([low, high]: readonly [number, number], ...by: (string | number)[]) => low + (high - low) * dice(id, h, ...by); // prettier-ignore
    const place = ([x, y]: Spot, way: number, tag: string): Oval => {
      const [lng, lat] = back([x, y]);
      return [lng, lat, round(between(SAND.long, tag, 'l') / 2, 1), round(between(SAND.wide, tag, 'w') / 2, 1), round(way, 3)]; // prettier-ignore
    };
    // To the left and the right of the green, and on every other one behind it: the way in is open.
    const sides = [0.55 + 0.2 * dice(id, h, 'left'), -0.55 - 0.2 * dice(id, h, 'right'), ...(h % 2 ? [] : [0.05])]; // prettier-ignore
    const by = sides.map((side, i): Oval => {
      const turn = comes + side * Math.PI * (i < 2 ? 0.75 : 1);
      const far = (green[2] + green[3]) / 2 + between(SAND.off, i) + SAND.wide[1] / 2;
      return place([gx + Math.cos(turn) * far, gy + Math.sin(turn) * far], turn + Math.PI / 2, `${i}`); // prettier-ignore
    });
    if (par < 4) return by;
    // And one by the fairway, about where a long drive ends.
    const [k, share] = [Math.max(1, Math.floor(line.length * 0.6)), 0.3 + 0.4 * dice(id, h, 'up')];
    const [a, b] = [line[k - 1]!, line[k]!];
    const way = Math.atan2(b[1] - a[1], b[0] - a[0]),
      side = dice(id, h, 'side') < 0.5 ? half * BESIDE : -half * BESIDE;
    return [...by, place([a[0] + (b[0] - a[0]) * share - Math.sin(way) * side, a[1] + (b[1] - a[1]) * share + Math.cos(way) * side], way, 'fairway')]; // prettier-ignore
  });
  // No sand on another hole's green or its tee, nor off the course.
  const bunkers = golf.bunkers?.map(oval) ?? made.filter(([lng, lat, long]) => {
    const here = at([lng, lat]);
    return within(here, outline) && greens.every((green) => Math.hypot(green.at[0] - here[0], green.at[1] - here[1]) > green.reach + long * 0.6) && lines.every((line) => Math.hypot(line[0]![0] - here[0], line[0]![1] - here[1]) > 9); // prettier-ignore
  }); // prettier-ignore

  const near = (place: Position) => {
    const [x, y] = at(place);
    return Math.hypot(x, y) < 3000;
  };
  const ways: Spot[][] = [],
    trunks: Spot[] = [];
  for (const { geometry, properties } of mapped) {
    const name = String(properties?.class);
    if (geometry.type === 'LineString' && /^(road_|path$)/.test(name) && geometry.coordinates.some(near)) ways.push(geometry.coordinates.map(at)); // prettier-ignore
    if (geometry.type === 'Point' && name === 'tree' && near(geometry.coordinates)) trunks.push(at(geometry.coordinates)); // prettier-ignore
  }
  const roofs = golf.buildings.map(({ ring, height_m }) => ({ ring: open(ring), high: height_m }));
  const trees: GolfCourse['trees'] = [];
  for (const [
    r,
    { line, crown_m: wide = TREES.crown, height_m: high = TREES.high },
  ] of golf.rows.entries()) {
    const row = line.map(at);
    let since = wide / 2;
    for (let i = 1; i < row.length; i++) {
      const [a, b] = [row[i - 1]!, row[i]!];
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (; since < long; since += wide * TREES.apart) {
        const own = [id, r, i, Math.round(since)] as const;
        const off = [dice(...own, 'x'), dice(...own, 'y')].map((v) => (2 * v - 1) * TREES.off);
        const spot: Spot = [a[0] + ((b[0] - a[0]) * since) / long + off[0]!, a[1] + ((b[1] - a[1]) * since) / long + off[1]!]; // prettier-ignore
        const played =
          lines.some((line) => toLine(spot, line) < half + 0.5) ||
          greens.some(({ at: [x, y], reach }) => Math.hypot(x - spot[0], y - spot[1]) < reach + 3) ||
          bunkers.some(([lng, lat, long]) => Math.hypot(at([lng, lat])[0] - spot[0], at([lng, lat])[1] - spot[1]) < long); // prettier-ignore
        if (
          played ||
          !within(spot, outline) ||
          ways.some((way) => toLine(spot, way) < TREES.path) ||
          trunks.some(([x, y]) => Math.hypot(x - spot[0], y - spot[1]) < TREES.tree) ||
          roofs.some(({ ring }) => within(spot, ring.map(at)))
        )
          continue;
        trunks.push(spot);
        const size = 0.82 + 0.36 * dice(...own, 'size');
        trees.push([...back(spot), round(high * size, 1), round(wide * size, 1)]);
      }
      since -= long;
    }
  }
  return {
    id,
    outline: open(golf.outline),
    wide: golf.fairway_m,
    holes,
    bunkers,
    ...(golf.range && { range: { ring: open(golf.range.ring), mats: golf.range.mats } }),
    roofs,
    trees,
  };
}

type Dump = NonNullable<LaidGrounds['landfill']>;
const landfillOf = (
  id: string,
  { yard, heap, pit, way, face, deep_m, push, hours, from }: Dump,
): Landfill => ({
  id: id.replace('grounds/', ''),
  yard: open(yard),
  heap: open(heap),
  ...(pit && { pit: open(pit) }),
  ...{ way, face, deep: deep_m, hours },
  ...(push && { push }),
  ...(from !== undefined && { from }),
});
type Cleared = NonNullable<LaidGrounds['site']>;
const DAY = 86_400_000;
const siteOf = (id: string, { ring, from, regrown, work }: Cleared): ClearedGround => ({
  id: id.replace('grounds/', ''),
  ring: open(ring),
  ...(from !== undefined && { from }),
  ...(regrown && { regrown: { ...regrown, bare: regrown.bare.map(open), hollows: regrown.hollows.map(open) } }), // prettier-ignore
  ...(work && workOf(work)),
});
const workOf = ({ buildings, ...work }: NonNullable<Cleared['work']>) => ({
  ...work,
  // Along its front, with that on the left.
  buildings: buildings.map(({ at, front_deg, size_m: [long, deep], storeys, began, days }) => ({
    ...{ at, way: wayOf((front_deg + 90) % 360), long, deep, storeys },
    ...{ began: Date.parse(began) / DAY, days },
  })),
});

/** To a meter: satellite pictures are good to some 10. */
const toMeter = (places: LngLat[]) =>
  places.map(([lng, lat]): LngLat => [round(lng, 5), round(lat, 5)]);
const lineOf = ({ line, wide_m }: { line: LngLat[]; wide_m: number }) => ({
  line: toMeter(line),
  wide: wide_m,
});
type Yard = NonNullable<LaidGrounds['depot']>;
const faced = ({ at, bearing_deg }: Yard['in']): Depot['in'] => [...at, wayOf(bearing_deg)];
const depotOf = (
  id: string,
  { yard, bare, row, lane_m, stands, things, hours, ...gate }: Yard,
): Depot => ({
  id: id.replace('grounds/', ''),
  yard: open(yard),
  bare: open(bare),
  ...{ in: faced(gate.in), out: faced(gate.out), loads: faced(gate.loads), digger: faced(gate.digger) }, // prettier-ignore
  row: { from: row.from, to: row.to, crafts: row.crafts, way: wayOf(row.bearing_deg) },
  ...{ lane: lane_m, hours, heap: 0 },
  stands: stands.map((one) => ({ craft: one.craft, at: faced(one) })),
  things: things.map(({ kind, size_m: [long, wide], ...one }) => ({ kind, at: faced(one), long, wide })), // prettier-ignore
});
const docksOf = (
  id: string,
  { bare, paved, row, lane_m, wall_m, ...yard }: NonNullable<LaidGrounds['docks']>,
): LoadingYard => ({
  ...yard,
  id: id.replace('grounds/', ''),
  ...(bare && { bare: toMeter(open(bare)) }),
  ...(paved && { paved: toMeter(open(paved)) }),
  ...{ in: faced(yard.in), out: faced(yard.out), lane: lane_m, wall: wall_m },
  row: { from: row.from, to: row.to, bays: row.bays, way: wayOf(row.bearing_deg) },
});
const worksOf = (
  id: string,
  { bare, gravel, things, round, parked, haul, hours }: NonNullable<LaidGrounds['works']>,
): Works => ({
  id: id.replace('grounds/', ''),
  ...(bare && { bare: toMeter(open(bare)) }),
  ...(gravel && { gravel }),
  things: things.map(({ kind, size_m: [long, wide], high_m, roof_m = 0, to, many, paint, ...at }) => ({ kind, at: faced(at), long, wide, high: high_m, on: roof_m, ...(to && { to }), ...(many && { many }), ...(paint && { paint: parseInt(paint.slice(1), 16) }) })),
  ...(round && { round: toMeter(round) }),
  parked: parked.map(({ craft, paint, ...at }) => ({ craft, at: faced(at), ...(paint && { paint }) })),
  ...(haul && { haul: { ...haul, digger: faced(haul.digger) } }),
  hours,
}); // prettier-ignore
/** A road's pieces, each with a name of its own; those of one road that meet share the place where they do. */
const roadsOf = (id: string, roads: NonNullable<LaidGrounds['roads']>): ClosedRoad[] =>
  roads.flatMap(({ name, width_m, pieces }, r) =>
    pieces.map(({ line, made, from, shut }, i) => ({
      id: `${id.replace('grounds/', '')}/${r + 1}-${i + 1}`,
      ...(name && { name }),
      line,
      wide: width_m,
      made,
      ...(from !== undefined && { from }),
      ...(shut && { shut }),
    })),
  );
const stationOf = (id: string, station: NonNullable<LaidGrounds['station']>): PowerStation => {
  const { name, yard, gravel, gates, frames, buses, banks, transformers, height_m } = station;
  return {
    id: id.replace('grounds/', ''),
    name,
    yard: open(yard),
    gravel: gravel.map(open),
    ...{ gates, frames, buses },
    banks: banks.map(open),
    units: transformers.map(({ at: [lng, lat], bearing_deg }) => [lng, lat, wayOf(bearing_deg)]),
    high: height_m,
  };
};
const linesOf = (id: string, lines: NonNullable<LaidGrounds['power_lines']>): PowerLine[] =>
  lines.map(({ name, kv, towers, height_m, wires, tied }, i) => ({
    id: `${id.replace('grounds/', '')}/line-${i + 1}`,
    ...{ name, kv, towers, high: height_m, wires },
    ...(tied && { tied }),
  }));

/** What the map file of a city has, by its pack and what is mapped round it. */
export const groundsOf = (packs: readonly LaidGrounds[], mapped: readonly Feature[]): Grounds => ({
  courses: packs.flatMap(({ id, golf }) => golf ? [courseOf(id.replace('grounds/', ''), golf, mapped)] : []), // prettier-ignore
  ponds: packs.flatMap(({ ponds = [] }) => ponds.map(({ ring, from }) => ({ ring: open(ring), ...(from !== undefined && { from }) }))), // prettier-ignore
  landfills: packs.flatMap(({ id, landfill }) => (landfill ? [landfillOf(id, landfill)] : [])),
  depots: packs.flatMap(({ id, depot }) => (depot ? [depotOf(id, depot)] : [])),
  docks: packs.flatMap(({ id, docks }) => (docks ? [docksOf(id, docks)] : [])),
  works: packs.flatMap(({ id, works }) => (works ? [worksOf(id, works)] : [])),
  tilled: packs.flatMap(({ tilled = [] }) => tilled.map(({ ring, bearing_deg, worked, lies }) => ({ ring: open(ring), way: wayOf(bearing_deg), ...(worked && { worked }), lies }))), // prettier-ignore
  open: {
    fields: packs.flatMap(({ open: all }) => all?.fields ?? []).map(({ ring, bearing_deg, year, palms, ...life }) => ({
      ...{ ring: toMeter(open(ring)), way: wayOf(bearing_deg), ...life },
      year: year.map(({ from, is }): OpenField['year'][number] => [cropDay(from), is]),
      ...(palms && { palms: toMeter(palms) }),
    })), // prettier-ignore
    gullies: packs.flatMap(({ open: all }) => all?.gullies ?? []).map(lineOf),
    tracks: packs.flatMap(({ open: all }) => all?.tracks ?? []).map(lineOf),
  },
  roads: packs.flatMap(({ id, roads }) => (roads ? roadsOf(id, roads) : [])),
  stations: packs.flatMap(({ id, station }) => (station ? [stationOf(id, station)] : [])),
  lines: packs.flatMap(({ id, power_lines }) => (power_lines ? linesOf(id, power_lines) : [])),
  sites: packs.flatMap(({ id, site }) => (site ? [siteOf(id, site)] : [])),
});

/** What of them says where nothing else may be drawn (`takenBy`, greens.ts): mown ground, and water. */
export function groundFeatures(packs: readonly LaidGrounds[]): Feature<Polygon>[] {
  const area = (name: string, ring: readonly Position[]): Feature<Polygon> => ({ type: 'Feature', properties: { class: name }, geometry: { type: 'Polygon', coordinates: [[...ring]] } }); // prettier-ignore
  return packs.flatMap(({ golf, ponds = [] }) => {
    const found = ponds.map(({ ring }) => area('water_area', ring));
    if (!golf) return found;
    const { at, back } = plane(golf.outline[0]!);
    const half = golf.fairway_m / 2;
    const round = ([x, y]: Spot, reach: number) =>
      Array.from({ length: 13 }, (_, i) => {
        const turn = (i * Math.PI) / 6;
        return back([x + Math.cos(turn) * reach, y + Math.sin(turn) * reach]);
      });
    found.push(area('grass', golf.outline));
    if (golf.range) found.push(area('pitch', golf.range.ring));
    for (const { line, green } of golf.holes) {
      const spots = line.map(at);
      spots.forEach((b, i) => {
        found.push(area('pitch', round(b, i === spots.length - 1 ? Math.max(half, green.size_m[0] * 0.7) : half))); // prettier-ignore
        const a = spots[i - 1];
        if (!a) return;
        const far = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const [nx, ny] = [(-(b[1] - a[1]) / far) * half, ((b[0] - a[0]) / far) * half];
        const corners: Spot[] = [[a[0] + nx, a[1] + ny], [b[0] + nx, b[1] + ny], [b[0] - nx, b[1] - ny], [a[0] - nx, a[1] - ny], [a[0] + nx, a[1] + ny]]; // prettier-ignore
        found.push(area('pitch', corners.map(back)));
      });
    }
    return found;
  });
}
