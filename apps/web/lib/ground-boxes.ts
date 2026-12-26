import type { BBox } from '@atlas/shared';

/** What a pack calls the outline of a ground, and the line of a road or of pylons. */
const GROUND = new Set(['ring', 'outline', 'yard', 'line', 'towers']);
/** The outlines in a pack's `grounds/`, wherever in it they are. */
function ringsIn(value: unknown): (readonly [number, number])[][] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, part]) =>
    GROUND.has(key) ? [part as [number, number][]] : ringsIn(part),
  );
}

/**
 * What each of a city's grounds covers, so that the map fetches `<city>.grounds.json` only for a view
 * of one of them; nothing in a city without any.
 */
export function groundBoxes(packs: readonly unknown[]): BBox[] | undefined {
  const boxes = packs.flatMap((pack): BBox[] => {
    const places = ringsIn(pack).flat();
    const [lngs, lats] = [places.map(([lng]) => lng), places.map(([, lat]) => lat)];
    return places.length
      ? [[Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)]]
      : [];
  });
  return boxes.length ? boxes : undefined;
}
