import { reachOf, type BBox, type Garden } from '@atlas/shared';

/** What a pack calls the outline of a ground, and the line of a road or of pylons. */
const GROUND = new Set(['ring', 'outline', 'yard', 'bare', 'paved', 'lawn', 'line', 'towers']);
type LaidGarden = {
  maze: { at: [number, number]; cells: Garden['maze']['cells']; cell_m: number };
  paths: [number, number][][];
  playground?: { at: [number, number] };
};
const gardenIn = ({ maze, paths, playground }: LaidGarden) =>
  reachOf({ at: maze.at, cells: maze.cells, pitch: maze.cell_m }, paths, playground?.at);
type Place = [lng: number, lat: number];
type LaidWorks = { things: { at: Place; to?: Place }[]; round?: Place[]; parked?: { at: Place }[]; bare?: Place[]; haul?: { there: Place[]; home: Place[] } }; // prettier-ignore
const worksIn = ({ things, round = [], parked = [], bare = [], haul }: LaidWorks): Place[] =>
  [...things.flatMap(({ at, to }) => (to ? [at, to] : [at])), ...round, ...parked.map(({ at }) => at), ...bare, ...(haul ? [...haul.there, ...haul.home] : [])]; // prettier-ignore
/** The outlines in a pack's `grounds/`, wherever in it they are. */
function ringsIn(value: unknown): (readonly [number, number])[][] {
  if (!value || typeof value !== 'object') return [];
  return Object.entries(value).flatMap(([key, part]) =>
    key === 'garden'
      ? [gardenIn(part as LaidGarden)]
      : key === 'works'
        ? [worksIn(part as LaidWorks)]
        : GROUND.has(key)
          ? [part as [number, number][]]
          : ringsIn(part),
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
