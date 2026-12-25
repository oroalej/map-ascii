/**
 * The shadow of a mountain that the sun comes up behind (SPEC.md §4 "The mountain's morning shadow"):
 * from everywhere on the map, how high the land stands in the way of the sun. By that alone it lies
 * over the town when the sun rises, and pulls back up the slopes as that climbs, along another way in
 * every month.
 */
import { reliefAt, type Heights, type Relief } from '@atlas/shared';
import { ramp } from '../life/sky';
import type { LngLatBounds } from '../life/procession';
import type { Sun } from '../life/sun';

export const SHADOW = {
  /** Where on the way to the sun the land is looked at, m: the first look, how much farther each next one is, and the last. */
  first: 500,
  grows: 1.08,
  last: 26_000,
  /** The sun is so wide, degrees: as far as the edge of the shadow is soft. */
  sun: 0.53,
  /** It comes with the light of the sun, and there is none left of it by day but gorges: its altitudes, degrees. */
  comes: [-0.6, 1],
  goes: [20, 32],
  /** For how many degrees the horizon is kept, for whoever moves the clock to and fro. */
  kept: 40,
  /** How far the sun may be below or above the edge of the land for the shader to know by how much, degrees. */
  span: 4,
  /** With the sun so many degrees over all land there is none, not even of its ragged edge. */
  near: 1,
} as const;

const RAD = Math.PI / 180;
const DEGREE = 111_320;
/** How far the earth has curved away at a distance, m, by how much of that the air bends light. */
const curved = (far: number) => (0.87 * far * far) / 2 / 6_371_000;

/** `reliefAt` for a great many places at once: at how many columns and rows from the north-west corner. */
function reader({ bounds, cols, rows, unit, heights }: Heights) {
  const [west, south, east, north] = bounds;
  const known = Float32Array.from(heights, (height) => height * unit);
  const [perLng, perLat] = [cols / (east - west), rows / (north - south)];
  return (lng: number, lat: number): number => {
    const x = Math.max(0, Math.min(cols - 1.001, (lng - west) * perLng - 0.5)),
      y = Math.max(0, Math.min(rows - 1.001, (north - lat) * perLat - 0.5));
    const col = x | 0,
      row = y | 0;
    const f = x - col,
      at = row * cols + col;
    const top = known[at]! + (known[at + 1]! - known[at]!) * f;
    const bottom = known[at + cols]! + (known[at + cols + 1]! - known[at + cols]!) * f;
    return top + (bottom - top) * (y - row);
  };
}

/** The land inside a relief and all around it, as far as that is known. */
export function landReader(relief: Relief): (lng: number, lat: number) => number | undefined {
  const [west, south, east, north] = relief.bounds;
  const near = reader(relief),
    beyond = relief.around && reader(relief.around);
  return (lng, lat) =>
    lng > west && lng < east && lat > south && lat < north ? near(lng, lat) : beyond?.(lng, lat);
}

/** How high the land stands toward `azimuth`, degrees above the horizon, from the middle of each of the relief's cells. */
export function horizon(relief: Relief, azimuth: number): Float32Array {
  const { bounds, cols, rows, unit } = relief;
  const [west, south, east, north] = bounds;
  const lng = Math.sin(azimuth * RAD) / (DEGREE * Math.cos((RAD * (south + north)) / 2)),
    lat = Math.cos(azimuth * RAD) / DEGREE;
  const land = landReader(relief);
  const looks: number[] = [];
  for (let far: number = SHADOW.first; far < SHADOW.last; far *= SHADOW.grows) looks.push(far);
  return Float32Array.from({ length: cols * rows }, (_, i) => {
    const x = west + (((i % cols) + 0.5) / cols) * (east - west),
      y = north - ((Math.floor(i / cols) + 0.5) / rows) * (north - south);
    // As high as the ground there may be: a step of the relief is no hill.
    const eye = relief.heights[i]! * unit + unit;
    let steepest = 0;
    for (const far of looks) {
      const high = land(x + lng * far, y + lat * far);
      if (high === undefined) break;
      steepest = Math.max(steepest, (high - eye - curved(far)) / far);
    }
    return Math.atan(steepest) / RAD;
  });
}

export class MountainShadow {
  /** The horizon toward whole degrees of the compass, for as many as a morning goes through. */
  private known = new Map<number, Float32Array>();
  private azimuth = -1;
  private altitude = -90;
  /** 0–1: how plain it is now. */
  strength = 0;
  /** For the shader: how far the land is over the sun in each cell, 128 at 0 and `SHADOW.span` at 255. */
  readonly over: Uint8Array;
  /** Changes with `over`. */
  version = 0;

  constructor(private relief: Relief) {
    this.over = new Uint8Array(relief.cols * relief.rows);
  }

  /** The sun is there now, with so much of its light let through by the clouds, 0–1. */
  follow({ azimuth, altitude }: Sun, open: number) {
    // In the evening it falls the other way.
    this.strength =
      azimuth < 180
        ? open * ramp(altitude, ...SHADOW.comes) * (1 - ramp(altitude, ...SHADOW.goes))
        : 0;
    // A picked hour stands still.
    if (this.strength <= 0 || (azimuth === this.azimuth && altitude === this.altitude)) return;
    this.azimuth = azimuth;
    this.altitude = altitude;
    const from = Math.floor(azimuth),
      t = azimuth - from;
    const [a, b] = [from, from + 1].map((degree) => {
      let there = this.known.get(degree);
      if (!there) this.known.set(degree, (there = horizon(this.relief, degree)));
      return there;
    }) as [Float32Array, Float32Array];
    for (const degree of this.known.keys())
      if (this.known.size > SHADOW.kept) this.known.delete(degree);
    let changed = false;
    for (let i = 0; i < this.over.length; i++) {
      const by = (a[i]! + (b[i]! - a[i]!) * t - altitude) / SHADOW.span;
      const next = Math.round(128 + 127 * Math.max(-1, Math.min(1, by)));
      changed ||= next !== this.over[i];
      this.over[i] = next;
    }
    if (changed) this.version++;
  }

  /** Whether any of the land in a view is in it, or so nearly that its ragged edge is: most of a morning only gorges are. */
  fallsIn([west, south, east, north]: LngLatBounds): boolean {
    if (this.strength <= 0) return false;
    const { bounds, cols, rows } = this.relief;
    const [perLng, perLat] = [cols / (bounds[2] - bounds[0]), rows / (bounds[3] - bounds[1])];
    // Between the cells' middles it is read smoothly, so one more on every side counts, and past the relief its last.
    const cell = (at: number, count: number) => Math.max(0, Math.min(count - 1, Math.floor(at)));
    const [left, right] = [
      cell((west - bounds[0]) * perLng - 1, cols),
      cell((east - bounds[0]) * perLng + 1, cols),
    ];
    const lowest = cell((bounds[3] - south) * perLat + 1, rows);
    const least = 128 - (127 * SHADOW.near) / SHADOW.span;
    for (let row = cell((bounds[3] - north) * perLat - 1, rows); row <= lowest; row++)
      for (let col = left; col <= right; col++)
        if (this.over[row * cols + col]! > least) return true;
    return false;
  }

  /** How far a place is in it, 0–1. */
  at(lng: number, lat: number): number {
    if (this.strength <= 0) return 0;
    const { bounds, cols, rows } = this.relief;
    const over = reliefAt({ bounds, cols, rows, unit: 1, heights: this.over }, lng, lat);
    const by = ((over - 128) / 127) * SHADOW.span;
    return this.strength * Math.max(0, Math.min(1, by / SHADOW.sun + 0.5));
  }
  /** How high the sun stands, for what goes by that. */
  get sun(): number {
    return this.altitude;
  }
}
