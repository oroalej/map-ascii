import type { ProcessionRoute, RuntimeSeasonConfig } from '@atlas/shared';
import { stillWind } from '../life/wind';
import { Stage, type StageView } from '../scenes/stage';
import { LETTERS } from '../shaders/ascii';
import type { FestiveFrame, Festivity } from './types';
import { DRY } from './weather';

/** A place so many meters east and south of the top left corner of the stages below. */
const DEGREE = 111_320;
export const place = (east: number, south: number) => [east / DEGREE, -south / DEGREE] as const;

/** A view of `wide` by `tall` meters a character. */
export function viewOf(cols = 100, rows = 50, wide = 1, tall = 2): StageView {
  const project = (lng: number, lat: number) =>
    [(lng * DEGREE) / wide, (-lat * DEGREE) / tall] as const;
  return { cols, rows, wide, tall, base: [0, 0], project };
}

/** A clear noon up close with nothing on, but for what `over` says. */
export function frameOf(over: Partial<FestiveFrame> = {}): FestiveFrame {
  const [east, south] = place(100, 100);
  return {
    ...{ time: 0, zoom: 19, bounds: [0, south, east, 0], night: 0 },
    ...{
      minutes: 12 * 60,
      month: 9,
      day: 1,
      date: 21_063,
      preview: false,
      wind: stillWind({ from: 45, strength: 'breeze' }),
      weather: DRY,
    },
    ...{ agents: [], fixtures: [], tiles: [], dark: () => false },
    ...over,
  };
}

/** An event of a kind that goes straight east through the middle, or as `over` says. */
export const eventOf = (kind: ProcessionRoute['kind'], progress = 0.5, over = {}) => ({
  route: {
    ...{ id: kind, name: kind, kind, path: [place(0, 50), place(100, 50)], length: 100 },
    ...over,
  } as unknown as ProcessionRoute,
  progress,
  replay: false,
});
export const seasonOf = (id: string, over: object = {}) =>
  ({ id, label: id, ...over }) as unknown as RuntimeSeasonConfig;

/** What a part draws in a frame: its rows of characters, and the stage. */
export function drawn(part: Festivity, frame: FestiveFrame, view = viewOf()) {
  const stage = new Stage();
  stage.open(view, frame.time);
  if (part.on(frame)) part.draw(stage, frame);
  const { cols, rows, marks } = stage;
  const glyphs = Array.from({ length: cols * rows }, (_, i) => {
    const mark = marks[i * 4 + 3]!;
    return mark ? LETTERS[mark - 1]! : ' ';
  });
  const lines = Array.from({ length: rows }, (_, row) =>
    glyphs.slice(row * cols, (row + 1) * cols).join(''),
  );
  return { stage, lines, count: (of: string) => glyphs.filter((g) => of.includes(g)).length };
}
