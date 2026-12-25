/** Clicks on made-up ground, and what they look like, for the tests of touch.ts. */
import type { FeatureInfo } from '../raster/geometry';
import type { RenderClass } from '../classes';
import type { GroundKind, Patch, TouchedGround } from './ground';
import type { Pen, Touch, TouchScene } from './touches';

const LETTERS: Record<string, readonly [GroundKind | undefined, RenderClass]> = {
  t: ['crown', 'tree_crown'],
  w: ['water', 'water_river'],
  m: ['bed', 'river_bed'],
  g: ['grass', 'grass'],
  f: ['grass', 'farmland'],
  o: ['grass', 'trees'],
  '#': ['building', 'building'],
  '.': [undefined, 'road_minor'],
};

/**
 * Ground from a drawing of it, a letter to a meter: `t`ree, `w`ater, `m`ud, `g`rass, `f`ield, a w`o`od's clearing, `#` house, `.`
 * street, read from its middle.
 */
export function patchFrom(rows: readonly string[]): Patch {
  const letterAt = (east: number, south: number) =>
    LETTERS[
      rows[Math.floor(rows.length / 2 + south)]?.[Math.floor(rows[0]!.length / 2 + east)] ?? '.'
    ]!;
  return {
    kindAt: (east, south) => letterAt(east, south)[0],
    classAt: (east, south) => letterAt(east, south)[1],
    featureAt: () => null,
    readAt: () => true,
  };
}

/** The same with a click on the letter in the middle. */
export function groundFrom(rows: readonly string[], feature: Partial<FeatureInfo> = {}) {
  const { kindAt, classAt, readAt } = patchFrom(rows);
  const kind = kindAt(0, 0);
  if (!kind) throw new Error('The click is on no ground that answers');
  const ground: TouchedGround = {
    kind,
    at: [123.19, 13.62],
    feature: { id: 'osm:way/1', class: classAt(0, 0)!, height: 4, ...feature },
    kindAt,
    classAt,
    sameAt: (east, south) => kindAt(east, south) === kind,
    readAt,
  };
  return ground;
}

export const sceneOf = (more: Partial<TouchScene> = {}): TouchScene => ({
  zoom: 20,
  night: 0,
  minutes: 12 * 60,
  wind: null,
  past: false,
  mud: 0,
  factual: () => false,
  rings: () => false,
  dark: false,
  again: 0,
  chance: (tag) => (tag * 0.37 + 0.21) % 1,
  ...more,
});

export type Mark = { glyph: string; across: number; down: number; color: number; glows: boolean };
/** What of `touches` is drawn at an age, a character each; a bird is a `v`. */
export function marksAt(touches: readonly Touch[], age: number, pen: Partial<Pen> = {}): Mark[] {
  const marks: Mark[] = [];
  for (const { draw, seconds } of touches)
    if (age < seconds)
      draw?.({
        age,
        wide: 0.7,
        tall: 1.26,
        night: 0,
        mark: (glyph, across, down, color, glows = false) =>
          marks.push({ glyph, across: Math.round(across), down: Math.round(down), color, glows }),
        bird: (across, down) =>
          marks.push({
            glyph: 'v',
            across: Math.round(across),
            down: Math.round(down),
            color: 0,
            glows: false,
          }),
        // As drawings/agents.ts lays it out: in its first color but for what is in another.
        art({ art }, across, down, [paint, accent = paint, crown = paint]) {
          const rows = art();
          rows.forEach(([glyphs, roles], row) =>
            [...roles].forEach((role, col) => {
              if (role === ' ') return;
              const color = 'au'.includes(role) ? accent : role === 'c' ? crown : paint;
              marks.push({
                glyph: glyphs[col]!,
                across: Math.round(across + (1 - roles.length) / 2) + col,
                down: Math.round(down + (1 - rows.length) / 2) + row,
                color,
                glows: false,
              });
            }),
          );
        },
        ...pen,
      });
  return marks;
}

/** The same as text, `reach` characters each way from the click: what the map would show. */
export function pictureAt(
  touches: readonly Touch[],
  age: number,
  reach: readonly [number, number] = [12, 6],
  pen: Partial<Pen> = {},
): string {
  const rows = Array.from({ length: reach[1] * 2 + 1 }, () =>
    Array<string>(reach[0] * 2 + 1).fill(' '),
  );
  for (const { glyph, across, down } of marksAt(touches, age, pen)) {
    const row = rows[down + reach[1]];
    if (row?.[across + reach[0]] !== undefined) row[across + reach[0]] = glyph;
  }
  return rows.map((row) => row.join('').trimEnd()).join('\n');
}
