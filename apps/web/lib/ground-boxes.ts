import type { BBox } from '@atlas/shared';

/** What a pack calls the outline of a ground, and the line of a road or of pylons. */
const GROUND = new Set(['ring', 'outline', 'yard', 'bare', 'paved', 'line', 'towers']);
/** The outlines in a pack's `grounds/`, wherever in it they are. */
function ringsIn(value: unknown): (readonly [number, number])[][] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, part]) =>
    GROUND.has(key) ? [part as [number, number][]] : ringsIn(part),
  );
}

const least = (all: number[]) => Math.floor(Math.min(...all) * 1e4) / 1e4;
const most = (all: number[]) => Math.ceil(Math.max(...all) * 1e4) / 1e4;
/**
 * What each of a city's grounds covers, so that the map fetches `<city>.grounds.json` only for a view
 * of one of them; nothing in a city without any. Out to the next 11 m or so, as they are part of the page.
 */
export function groundBoxes(packs: readonly unknown[]): BBox[] | undefined {
  const boxes = packs.flatMap((pack): BBox[] => {
    const places = ringsIn(pack).flat();
    const [lngs, lats] = [places.map(([lng]) => lng), places.map(([, lat]) => lat)];
    return places.length ? [[least(lngs), least(lats), most(lngs), most(lats)]] : [];
  });
  return boxes.length ? boxes : undefined;
}
