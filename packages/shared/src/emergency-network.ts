/** Optional illustrative dispatch geography. This codec has no schema or Node dependency. */
import { packVarints, unpackVarints } from './varints';

export type EmergencyPoint = [number, number];
export type EmergencyTargetKind = 'hospital' | 'police' | 'fire' | 'building';
export const EMERGENCY_TARGET_KINDS = ['hospital', 'police', 'fire', 'building'] as const;
export type EmergencyEdge = {
  from: number;
  to: number;
  length: number;
  /** Radians, east/south, at the canonical start and end. */
  bearing: EmergencyPoint;
  oneway: -1 | 0 | 1;
  shape: EmergencyPoint[];
};
export type EmergencyTarget = {
  id: string;
  kind: EmergencyTargetKind;
  at: EmergencyPoint;
  edge: number;
  t: number;
  side: -1 | 1;
  road: string;
  /** Unit tangent in east/north metres, along the canonical edge. */
  tangent: EmergencyPoint;
};
export type EmergencyNetwork = {
  nodes: EmergencyPoint[];
  edges: EmergencyEdge[];
  targets: EmergencyTarget[];
  source: string;
};
export type PackedEmergencyTarget = [
  string,
  number,
  number,
  number,
  number,
  number,
  number,
  string,
  number,
];
/**
 * Version 2 leaves out what the shape of an edge says already: of its length and its two bearings only
 * how far they are from `alongShape`, mostly nothing. Version 1 has them in full, and mixes the counts
 * and the two axes of `geometry`. Both decode to the same network.
 */
export type EmergencyData = {
  version: 1 | 2;
  origin: EmergencyPoint;
  /** Columnar signed varints, base64. Coordinates use 1e-5 degrees. */
  nodes: string;
  /** Six columns: delta-from, to-from, metres, two 5-degree bearings, one-way. */
  edges: string;
  /** Interior shape counts, then the deltas east and those north, in edge order. */
  geometry: string;
  /** How many metres 1e-5 degrees are to the east, in version 2. */
  east?: number;
  /** Targets use 1e-6 degrees, 1e-4 progress and one-degree canonical tangents. */
  targets: PackedEmergencyTarget[];
  source: string;
};
/** Metres in 1e-5 degrees to the north. */
const NORTH = 1.11195;
/** So many steps of 5 degrees round, close by. The same on every machine, which `Math.atan2` isn't. */
function steps(x: number, y: number) {
  const [a, b] = [Math.abs(x), Math.abs(y)];
  const t = Math.min(a, b) / (Math.max(a, b) || 1),
    u = t * t;
  let turn = (((-0.0464964749 * u + 0.15931422) * u - 0.327622764) * u + 1) * t * (36 / Math.PI);
  if (b > a) turn = 18 - turn;
  if (x < 0) turn = 36 - turn;
  return Math.round(y < 0 ? -turn : turn);
}
/** What the length and the bearings of an edge come to along its shape, `xs` and `ys` in 1e-5 degrees. */
function alongShape(xs: readonly number[], ys: readonly number[], east: number) {
  const leg = (i: number) => [(xs[i]! - xs[i - 1]!) * east, (ys[i - 1]! - ys[i]!) * NORTH] as const;
  let length = 0;
  for (let i = 1; i < xs.length; i++) {
    const [x, y] = leg(i);
    length += Math.sqrt(x * x + y * y);
  }
  return [Math.max(1, Math.round(length)), steps(...leg(1)), steps(...leg(xs.length - 1))] as const;
}
const pointValid = (p: EmergencyPoint) =>
  Number.isFinite(p[0]) &&
  Number.isFinite(p[1]) &&
  Math.abs(p[0]) <= 180 &&
  Math.abs(p[1]) <= 85.051129;

export function encodeEmergency(network: EmergencyNetwork): EmergencyData {
  const origin: EmergencyPoint = network.nodes[0] ? [...network.nodes[0]] : [0, 0];
  const coordinate = (p: EmergencyPoint) => p.map((n, i) => Math.round((n - origin[i]!) * 1e5));
  const columns = [[], []] as number[][];
  let previous = [0, 0];
  for (const p of network.nodes) {
    const q = coordinate(p);
    for (let i = 0; i < 2; i++) columns[i]!.push(q[i]! - previous[i]!);
    previous = q;
  }
  const edgeColumns = Array.from({ length: 6 }, () => [] as number[]),
    counts: number[] = [],
    deltas = [[], []] as number[][];
  const east = Math.round(NORTH * Math.cos((origin[1] * Math.PI) / 180) * 1e4) / 1e4;
  let from = 0;
  for (const edge of network.edges) {
    const interior = edge.shape.slice(1, -1);
    const shape = [network.nodes[edge.from]!, ...interior, network.nodes[edge.to]!].map(coordinate);
    const [length, start, end] = alongShape(
      shape.map((q) => q[0]!),
      shape.map((q) => q[1]!),
      east,
    );
    const bearing = edge.bearing.map((r) => Math.round((r * 180) / Math.PI / 5));
    const row = [
      edge.from - from,
      edge.to - edge.from,
      Math.max(1, Math.round(edge.length)) - length,
      bearing[0]! - start,
      bearing[1]! - end,
      edge.oneway,
    ];
    row.forEach((n, i) => edgeColumns[i]!.push(n));
    from = edge.from;
    counts.push(interior.length);
    for (let i = 1; i <= interior.length; i++)
      deltas.forEach((axis, a) => axis.push(shape[i]![a]! - shape[i - 1]![a]!));
  }
  return {
    version: 2,
    origin,
    east,
    nodes: packVarints(columns.flat()),
    edges: packVarints(edgeColumns.flat()),
    geometry: packVarints([...counts, ...deltas.flat()]),
    targets: network.targets.map((target) => [
      target.id,
      EMERGENCY_TARGET_KINDS.indexOf(target.kind),
      Math.round((target.at[0] - origin[0]) * 1e6),
      Math.round((target.at[1] - origin[1]) * 1e6),
      target.edge,
      Math.round(target.t * 1e4),
      target.side,
      target.road,
      Math.round((Math.atan2(target.tangent[1], target.tangent[0]) * 180) / Math.PI),
    ]),
    source: network.source,
  };
}

/** Throws on malformed optional data. isEmergencyData is the nonthrowing boundary guard. */
export function decodeEmergency(data: EmergencyData): EmergencyNetwork {
  const { east = 0 } = data,
    derived = data.version === 2;
  if (
    (derived ? !(east > 0 && east < 2) : data.version !== 1) ||
    !pointValid(data.origin) ||
    !data.source.trim()
  )
    throw new Error('invalid emergency header');
  const values = unpackVarints(data.nodes),
    n = values.length / 2;
  if (!Number.isInteger(n) || !n || n > 100_000) throw new Error('invalid emergency nodes');
  const nodes: EmergencyPoint[] = [],
    grid: EmergencyPoint[] = [];
  let x = 0,
    y = 0;
  for (let i = 0; i < n; i++) {
    x += values[i]!;
    y += values[i + n]!;
    const p: EmergencyPoint = [data.origin[0] + x / 1e5, data.origin[1] + y / 1e5];
    if (!pointValid(p)) throw new Error('invalid emergency coordinate');
    nodes.push(p);
    grid.push([x, y]);
  }
  const rows = unpackVarints(data.edges),
    count = rows.length / 6,
    shapes = unpackVarints(data.geometry);
  if (!Number.isInteger(count) || !count || count > 100_000)
    throw new Error('invalid emergency edges');
  const edges: EmergencyEdge[] = [];
  // In version 2 all counts come first, then one axis after the other.
  let from = 0,
    cursor = derived ? count : 0;
  const inner = derived ? (shapes.length - count) / 2 : 0;
  for (let i = 0; i < count; i++) {
    from += rows[i]!;
    const to = from + rows[i + count]!,
      oneway = rows[i + 5 * count]!;
    if (from < 0 || from >= n || to < 0 || to >= n || ![-1, 0, 1].includes(oneway))
      throw new Error('invalid emergency edge reference');
    const interior = shapes[derived ? i : cursor++];
    if (
      interior === undefined ||
      interior < 0 ||
      interior > 100_000 ||
      cursor + (derived ? inner : interior) + interior > shapes.length
    )
      throw new Error('invalid emergency shape');
    const shape: EmergencyPoint[] = [[...nodes[from]!]];
    const xs = [grid[from]![0]],
      ys = [grid[from]![1]];
    for (let j = 0; j < interior; j++, cursor += derived ? 1 : 2) {
      xs.push(xs[j]! + shapes[cursor]!);
      ys.push(ys[j]! + shapes[cursor + (derived ? inner : 1)]!);
      const p: EmergencyPoint = [
        data.origin[0] + xs[j + 1]! / 1e5,
        data.origin[1] + ys[j + 1]! / 1e5,
      ];
      if (!pointValid(p)) throw new Error('invalid emergency shape coordinate');
      shape.push(p);
    }
    const along = derived
      ? alongShape([...xs, grid[to]![0]], [...ys, grid[to]![1]], east)
      : ([0, 0, 0] as const);
    const length = along[0] + rows[i + 2 * count]!;
    if (length <= 0 || length > 1_000_000) throw new Error('invalid emergency length');
    const bearing: EmergencyPoint = [
      ((along[1] + rows[i + 3 * count]!) * Math.PI) / 36,
      ((along[2] + rows[i + 4 * count]!) * Math.PI) / 36,
    ];
    if (bearing.some((a) => Math.abs(a) > Math.PI)) throw new Error('invalid emergency bearing');
    shape.push([...nodes[to]!]);
    edges.push({ from, to, length, bearing, oneway: oneway as -1 | 0 | 1, shape });
  }
  if (cursor + inner !== shapes.length || data.targets.length > 4096)
    throw new Error('invalid emergency geometry length');
  const ids = new Set<string>();
  const targets = data.targets.map((row): EmergencyTarget => {
    if (
      row.length !== 9 ||
      typeof row[0] !== 'string' ||
      !row[0] ||
      ids.has(row[0]) ||
      typeof row[7] !== 'string' ||
      !row[7] ||
      row.slice(1, 7).some((v) => !Number.isSafeInteger(v)) ||
      !Number.isSafeInteger(row[8])
    )
      throw new Error('invalid emergency target');
    ids.add(row[0]);
    const kind = EMERGENCY_TARGET_KINDS[row[1]],
      at: EmergencyPoint = [data.origin[0] + row[2] / 1e6, data.origin[1] + row[3] / 1e6];
    if (
      !kind ||
      !pointValid(at) ||
      row[4] < 0 ||
      row[4] >= count ||
      row[5] < 0 ||
      row[5] > 10000 ||
      (row[6] !== -1 && row[6] !== 1) ||
      Math.abs(row[8]) > 180
    )
      throw new Error('invalid emergency target reference');
    const angle = (row[8] * Math.PI) / 180;
    return {
      id: row[0],
      kind,
      at,
      edge: row[4],
      t: row[5] / 10000,
      side: row[6],
      road: row[7],
      tangent: [Math.cos(angle), Math.sin(angle)],
    };
  });
  return { nodes, edges, targets, source: data.source };
}

/**
 * The network's outer shape, without decoding it: enough for the page, which only passes it on to
 * the Life worker. The worker decodes it and drops a malformed one (`isEmergencyData`).
 */
export function isEmergencyShape(value: unknown): value is EmergencyData {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Partial<EmergencyData>;
  return (
    (record.version === 1 || record.version === 2) &&
    Array.isArray(record.origin) &&
    record.origin.length === 2 &&
    typeof record.nodes === 'string' &&
    typeof record.edges === 'string' &&
    typeof record.geometry === 'string' &&
    typeof record.source === 'string' &&
    Array.isArray(record.targets) &&
    record.targets.every(Array.isArray)
  );
}

export function isEmergencyData(value: unknown): value is EmergencyData {
  if (!isEmergencyShape(value)) return false;
  try {
    decodeEmergency(value);
    return true;
  } catch {
    return false;
  }
}
