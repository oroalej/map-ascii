/**
 * Which buildings are people's homes, by their size alone: the layout the tile worker writes and
 * drawings/homes.ts reads. A record each, in the tile that holds the home's middle: its feature index
 * (what the id buffer says), its middle (tile units), and a number that is its own for every visitor.
 */
export const HOME_STRIDE = 4;
/** From a hut to a large house with its extensions, m². More is a hall or a block of flats. */
export const HOME_AREA = [12, 480] as const;

export const isHome = (className: string, height: number, area: number) =>
  className === 'building' && height > 0 && area >= HOME_AREA[0] && area <= HOME_AREA[1];
