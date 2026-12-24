/**
 * Where Christmas hangs along the streets: at the gates of the houses on both sides of each, found once
 * per tile from its lines, on a lattice that all tiles share. Everything of one keeps to its `own`
 * number, so nothing changes places while the map pans.
 */
import { DEFAULT_ROAD_WIDTH_M } from '@atlas/shared';
import { LifeLine, type LifeGeometry } from '../../life/geometry';
import type { LifeTile } from '../../life/simulate';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../../raster/tile-space';
import { sample } from '../../life/exhaust';
import type { Stage } from '../../scenes/stage';
import type { LngLat } from '../types';

/** How far apart the gates are along a street, m, and how much of its ends has none: a junction. */
const EACH = 12,
  JUNCTION = 6;

/** The gates of a tile, a number each: `count` of them. */
export type Gates = {
  count: number;
  /** The middle of the street before it, tile units, and the way from there to the gate. */
  x: Float32Array;
  y: Float32Array;
  nx: Float32Array;
  ny: Float32Array;
  /** Half the street, m. */
  half: Float32Array;
  /** Its own number, and that of its place along the street: both sides have the same. */
  own: Uint32Array;
  row: Int32Array;
  /** Whether it is on the street's right, and whether the street is one of the larger ones. */
  right: Uint8Array;
  large: Uint8Array;
  /** Whether the next gate on its side is the next one along the same street too. */
  goes: Uint8Array;
  /** A number of the street's own. */
  street: Uint16Array;
};

const found = new WeakMap<LifeGeometry, Gates>();
export function gatesOf({ tile, life }: LifeTile): Gates {
  let gates = found.get(life);
  if (gates) return gates;
  const per = metersPerUnit(tile);
  // The lattice is laid over the ground of the closest tiles, whichever these are.
  const world = 2 ** (16 - tile.z);
  const step = EACH / per;
  const out: number[][] = Array.from({ length: 10 }, () => []);
  const { coords, starts, kinds, widths } = life;
  for (let line = 0; line < kinds.length; line++) {
    if (kinds[line]! > LifeLine.roadMinor || life.navigationOnly?.[line]) continue;
    const half = (widths[line] || DEFAULT_ROAD_WIDTH_M) / 2;
    const [first, last] = [starts[line]!, starts[line + 1]! - 1];
    const clear = JUNCTION / per;
    const nearEnd = (x: number, y: number) =>
      [first, last].some((v) => Math.hypot(coords[v * 2]! - x, coords[v * 2 + 1]! - y) < clear);
    for (let v = first + 1; v <= last; v++) {
      const [ax, ay] = [coords[v * 2 - 2]!, coords[v * 2 - 1]!];
      const [dx, dy] = [coords[v * 2]! - ax, coords[v * 2 + 1]! - ay];
      const long = Math.hypot(dx, dy);
      if (!long) continue;
      const across = Math.abs(dx) >= Math.abs(dy);
      const from = across ? tile.x * EXTENT + ax : tile.y * EXTENT + ay,
        run = across ? dx : dy;
      const [low, high] = [Math.min(from, from + run), Math.max(from, from + run)];
      for (let n = Math.ceil(low / step); n * step < high; n++) {
        const u = (n * step - from) / run;
        const [x, y] = [ax + dx * u, ay + dy * u];
        if (x < 0 || y < 0 || x >= EXTENT || y >= EXTENT || nearEnd(x, y)) continue;
        const seed = Math.floor(
          sample(
            Math.round(((tile.x * EXTENT + x) * world) / 24) & 0xffff,
            Math.round(((tile.y * EXTENT + y) * world) / 24) & 0xffff,
            7,
          ) * 0x3fffffff,
        );
        for (const side of [-1, 1])
          [x, y, (-dy / long) * side, (dx / long) * side, half, seed * 2 + Number(side > 0), n, Number(side > 0), Number(kinds[line]! < LifeLine.roadMinor), line] // prettier-ignore
            .forEach((value, i) => out[i]!.push(value));
      }
    }
  }
  const [x, y, nx, ny, half] = out.slice(0, 5).map((list) => Float32Array.from(list)) as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array]; // prettier-ignore
  gates = {
    ...{ count: x.length, x, y, nx, ny, half },
    own: Uint32Array.from(out[5]!),
    row: Int32Array.from(out[6]!),
    right: Uint8Array.from(out[7]!),
    large: Uint8Array.from(out[8]!),
    goes: Uint8Array.from(x, (_, i) =>
      Number(
        out[9]![i] === out[9]![i + 2] &&
          Math.abs(out[6]![i]! - out[6]![i + 2]!) === 1 &&
          Math.hypot(x[i]! - x[i + 2]!, y[i]! - y[i + 2]!) * per < 1.5 * EACH,
      ),
    ),
    street: Uint16Array.from(out[9]!, (line) => (coords[starts[line]! * 2]! * 31 + coords[starts[line]! * 2 + 1]! * 17) & 0xffff), // prettier-ignore
  };
  found.set(life, gates);
  return gates;
}

/** Where the `i`th of a tile's gates has the middle of its street. */
export const placeOf = ({ tile }: LifeTile, { x, y }: Gates, i: number): LngLat =>
  tileToLngLat(tile, { x: x[i]!, y: y[i]! });

/** From a tile's units to m on the stage. */
export type Onto = { x: number; y: number; by: number; down: number };
export function ontoStage(stage: Stage, { tile }: LifeTile): Onto {
  const [x, y] = stage.spot([...tileToLngLat(tile, { x: 0, y: 0 })]);
  const [east, south] = stage.spot([...tileToLngLat(tile, { x: EXTENT, y: EXTENT })]);
  return { x, y, by: (east - x) / EXTENT, down: (south - y) / EXTENT };
}

/** What place is at so many m on the stage, not too far from one that is known. */
export function placeAt(stage: Stage, near: LngLat, x: number, y: number): LngLat {
  const STEP = 1e-3;
  const [nx, ny] = stage.spot([...near]);
  const [east] = stage.spot([near[0] + STEP, near[1]]);
  const [, north] = stage.spot([near[0], near[1] + STEP]);
  return [
    near[0] + (STEP * (x - nx)) / (east - nx || 1),
    near[1] + (STEP * (y - ny)) / (north - ny || 1),
  ];
}

/** One of the pack's churches: where it is, which way its front looks, and the streets that lead there. */
export type Church = {
  id: string;
  at: LngLat;
  /** The street nearest to its middle, which its front is taken to look at, and the way along that. */
  front: LngLat;
  /** Unit vector from the church to that street, and how far that is, m. */
  fx: number;
  fy: number;
  far: number;
  half: number;
  /** Where people walk to it: places on the streets, each with the way it runs to the church. */
  ways: readonly { at: LngLat; ux: number; uy: number; half: number; row: number; far: number }[];
};
/** How far from a church its streets are full of those who come, m. */
const COMES_FROM = 170;

let kept: { tiles: readonly LifeTile[]; names: readonly string[]; churches: Church[] } | undefined;
/** The churches among these tiles, by the names the pack has for them. */
export function churchesIn(tiles: readonly LifeTile[], names: readonly string[]): Church[] {
  if (kept?.tiles === tiles && kept.names === names) return kept.churches;
  const found = new Map<string, LngLat>();
  for (const { tile, life } of tiles)
    for (const [place, id] of life.placeLandmarks ?? [])
      if (names.includes(id))
        found.set(id, tileToLngLat(tile, { x: life.places[place * 5]!, y: life.places[place * 5 + 1]! })); // prettier-ignore
  const churches = [...found].flatMap(([id, at]) => churchAt(id, at, tiles) ?? []);
  kept = { tiles, names, churches };
  return churches;
}
function churchAt(id: string, at: LngLat, tiles: readonly LifeTile[]): Church | undefined {
  const ways: Church['ways'][number][] = [];
  let near: (Church['ways'][number] & { dx: number; dy: number }) | undefined;
  for (const tile of tiles) {
    const per = metersPerUnit(tile.tile);
    const { x: cx, y: cy } = lngLatToTile(tile.tile, ...at);
    const gates = gatesOf(tile);
    // Each place on a street once: the gates to its right.
    for (let i = 1; i < gates.count; i += 2) {
      const [dx, dy] = [(cx - gates.x[i]!) * per, (cy - gates.y[i]!) * per];
      const far = Math.hypot(dx, dy);
      if (far > COMES_FROM) continue;
      const [sx, sy] = [gates.ny[i]!, -gates.nx[i]!];
      const to = sx * dx + sy * dy < 0 ? -1 : 1;
      // Its number goes up along the axis that the street runs along.
      const up = (Math.abs(sx) >= Math.abs(sy) ? sx : sy) * to < 0 ? -1 : 1;
      const way = { at: placeOf(tile, gates, i), ux: sx * to, uy: sy * to, half: gates.half[i]!, row: gates.row[i]! * up, far }; // prettier-ignore
      ways.push(way);
      if (!near || far < near.far) near = { ...way, dx, dy };
    }
  }
  if (!near) return undefined;
  // Straight to the street, not to that place on it.
  const away = near.dy * near.ux - near.dx * near.uy;
  const side = away < 0 ? -1 : 1;
  const [fx, fy] = [near.uy * side, -near.ux * side];
  const far = Math.abs(away);
  return { id, at, front: near.at, fx, fy, far, half: near.half, ways };
}
