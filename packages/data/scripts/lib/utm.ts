/** Universal Transverse Mercator, the grid that Sentinel-2's pictures are on: Krüger's series on WGS 84, good to a millimeter. */
const A = 6_378_137;
const F = 1 / 298.257_223_563;
const N = F / (2 - F);
const RECTIFYING = (A / (1 + N)) * (1 + N ** 2 / 4 + N ** 4 / 64);
const ALPHA = [
  N / 2 - (2 * N ** 2) / 3 + (5 * N ** 3) / 16,
  (13 * N ** 2) / 48 - (3 * N ** 3) / 5,
  (61 * N ** 3) / 240,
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
const SCALE = 0.9996;
const FALSE_EAST = 500_000;
const FALSE_NORTH = 10_000_000;

export type UtmZone = { zone: number; south: boolean };

/** East and north on the grid of a zone, m. */
export function toUtm([lng, lat]: readonly number[], { zone, south }: UtmZone): [number, number] {
  const phi = (lat! * Math.PI) / 180;
  const lambda = ((lng! - (zone * 6 - 183)) * Math.PI) / 180;
  const k = (2 * Math.sqrt(N)) / (1 + N);
  const t = Math.sinh(Math.atanh(Math.sin(phi)) - k * Math.atanh(k * Math.sin(phi)));
  const xi = Math.atan2(t, Math.cos(lambda));
  const eta = Math.atanh(Math.sin(lambda) / Math.sqrt(1 + t * t));
  let [east, north] = [eta, xi];
  ALPHA.forEach((alpha, i) => {
    const j = 2 * (i + 1);
    east += alpha * Math.cos(j * xi) * Math.sinh(j * eta);
    north += alpha * Math.sin(j * xi) * Math.cosh(j * eta);
  });
  return [
    FALSE_EAST + SCALE * RECTIFYING * east,
    (south ? FALSE_NORTH : 0) + SCALE * RECTIFYING * north,
  ];
}

/** The longitude and latitude of what `toUtm` gives. */
export function fromUtm(
  [east, north]: readonly number[],
  { zone, south }: UtmZone,
): [number, number] {
  const y = (north! - (south ? FALSE_NORTH : 0)) / (SCALE * RECTIFYING);
  const x = (east! - FALSE_EAST) / (SCALE * RECTIFYING);
  let [xi, eta] = [y, x];
  BETA.forEach((b, i) => {
    const k = 2 * (i + 1);
    xi -= b * Math.sin(k * y) * Math.cosh(k * x);
    eta -= b * Math.cos(k * y) * Math.sinh(k * x);
  });
  const conformal = Math.asin(Math.sin(xi) / Math.cosh(eta));
  let lat = conformal;
  DELTA.forEach((d, i) => (lat += d * Math.sin(2 * (i + 1) * conformal)));
  const lambda = Math.atan2(Math.sinh(eta), Math.cos(xi));
  return [zone * 6 - 183 + (lambda * 180) / Math.PI, (lat * 180) / Math.PI];
}
