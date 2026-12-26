import { reachOf, type BBox, type Garden } from '@atlas/shared';

/** What a pack calls the outline of a ground, and the line of a road or of pylons. */
const GROUND = new Set(['ring', 'outline', 'yard', 'line', 'towers']);
type LaidGarden = {
  maze: { at: [number, number]; cells: Garden['maze']['cells']; cell_m: number };
  paths: [number, number][][];
  playground?: { at: [number, number] };
};
const gardenIn = ({ maze, paths, playground }: LaidGarden) =>
  reachOf({ at: maze.at, cells: maze.cells, pitch: maze.cell_m }, paths, playground?.at);
/** The outlines in a pack's `grounds/`, wherever in it they are. */
function ringsIn(value: unknown): (readonly [number, number])[][] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, part]) =>
    key === 'garden'
      ? [gardenIn(part as LaidGarden)]
      : GROUND.has(key)
        ? [part as [number, number][]]
        : ringsIn(part),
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
