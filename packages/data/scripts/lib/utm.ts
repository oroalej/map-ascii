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
const SCALE = 0.9996;
const FALSE_EAST = 500_000;
const FALSE_NORTH = 10_000_000;

/** East and north on the grid of a zone, m. */
export function toUtm(
  [lng, lat]: readonly number[],
  { zone, south }: { zone: number; south: boolean },
): [number, number] {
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
