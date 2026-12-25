/**
 * Universal Transverse Mercator on the northern half of the world (WGS 84), which Sentinel-2's
 * pictures are laid out on: Krüger's series, good to well under a millimeter in a zone.
 */
import type { LngLat } from '@atlas/shared';

const EQUATOR_M = 6_378_137;
const FLATTENING = 1 / 298.257223563;
const SCALE = 0.9996;
const FALSE_EAST = 500_000;

const N = FLATTENING / (2 - FLATTENING);
const RADIUS = (EQUATOR_M / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const ALPHA = [
  N / 2 - (2 / 3) * N ** 2 + (5 / 16) * N ** 3,
  (13 / 48) * N ** 2 - (3 / 5) * N ** 3,
  (61 / 240) * N ** 3,
];
const BETA = [
  N / 2 - (2 / 3) * N ** 2 + (37 / 96) * N ** 3,
  N ** 2 / 48 + N ** 3 / 15,
  (17 / 480) * N ** 3,
];
const DELTA = [
  2 * N - (2 / 3) * N ** 2 - 2 * N ** 3,
  (7 / 3) * N ** 2 - (8 / 5) * N ** 3,
  (56 / 15) * N ** 3,
];
const ROOT = (2 * Math.sqrt(N)) / (1 + N);
const radians = Math.PI / 180;
const middleOf = (zone: number) => (zone * 6 - 183) * radians;

/** Meters east and north in a zone. */
export function toUtm([lng, lat]: LngLat, zone: number): LngLat {
  const sine = Math.sin(lat * radians);
  const t = Math.sinh(Math.atanh(sine) - ROOT * Math.atanh(ROOT * sine));
  const off = lng * radians - middleOf(zone);
  const xi = Math.atan2(t, Math.cos(off));
  const eta = Math.atanh(Math.sin(off) / Math.hypot(1, t));
  let [x, y] = [eta, xi];
  ALPHA.forEach((a, i) => {
    const k = 2 * (i + 1);
    x += a * Math.cos(k * xi) * Math.sinh(k * eta);
    y += a * Math.sin(k * xi) * Math.cosh(k * eta);
  });
  return [FALSE_EAST + SCALE * RADIUS * x, SCALE * RADIUS * y];
}

export function fromUtm([east, north]: LngLat, zone: number): LngLat {
  const y = north / (SCALE * RADIUS);
  const x = (east - FALSE_EAST) / (SCALE * RADIUS);
  let [xi, eta] = [y, x];
  BETA.forEach((b, i) => {
    const k = 2 * (i + 1);
    xi -= b * Math.sin(k * y) * Math.cosh(k * x);
    eta -= b * Math.cos(k * y) * Math.sinh(k * x);
  });
  const conformal = Math.asin(Math.sin(xi) / Math.cosh(eta));
  let lat = conformal;
  DELTA.forEach((d, i) => (lat += d * Math.sin(2 * (i + 1) * conformal)));
  const lng = middleOf(zone) + Math.atan2(Math.sinh(eta), Math.cos(xi));
  return [lng / radians, lat / radians];
}
