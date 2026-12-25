/** A house on fire for tests, and what is drawn of it. */
import { ASCII, characterMeters } from '../characters';
import type { Blaze } from './blaze';
import { Cells } from './cells';
import type { View } from './view';

/** 12 m wide and 9 m deep, burning from near its west end; north is up. */
export const blazeOf = (more: Partial<Blaze> = {}): Blaze => ({
  ...{ id: 1, seed: 77, seat: [-2, 1], age: 40, heat: 1, wet: 0, burnt: 0.3, faded: 0 },
  house: {
    ...{ id: 'osm:way/1', at: [123.19, 13.62], area: 108, high: 4 },
    ring: [[-6, -4.5], [6, -4.5], [6, 4.5], [-6, 4.5]], // prettier-ignore
  },
  ...more,
});

export type Seen = { glyph: string; col: number; row: number; color: number; glows: boolean };
type Draw = (cells: Cells, blaze: Blaze, view: View) => void;
/** Every character that `draws` leave at a zoom, with where it is, m east and south of the middle. */
export function seenOf(
  draws: readonly Draw[],
  blaze: Blaze,
  { zoom = 19.5, time = 100, night = 0, lean = [0, 0] }: Partial<View> = {},
) {
  const [lng, lat] = blaze.house.at;
  const wide = characterMeters({ lng, lat, zoom });
  const tall = wide * ASCII.tall;
  const cells = new Cells(wide, tall);
  for (const draw of draws) draw(cells, blaze, { zoom, time, night, lean });
  const all: (Seen & { x: number; y: number })[] = [];
  const mark = (glyph: string, col: number, row: number, color: number, glows = false) =>
    all.push({ glyph, col, row, color, glows, x: col * wide, y: row * tall });
  cells.draw({ mark, night });
  return { all, wide, tall };
}

/** How bright a color is to the eye, 0-1. */
export const luminance = (color: number) =>
  [0.2126, 0.7152, 0.0722].reduce((sum, share, i) => {
    const part = ((color >> (16 - 8 * i)) & 255) / 255;
    return sum + share * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
  }, 0);
