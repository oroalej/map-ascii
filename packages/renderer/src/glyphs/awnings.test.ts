import { expect, it } from 'vitest';
import { packGlyph, unpackGlyph } from './select';
import { mapGlyphs, themes } from '../theme';
import { classId, renderClasses } from '../classes';
import { CellBit, cellBits } from '../life/config';

it('colors eligible classes above 31 without aliasing unrelated classes', () => {
  const bits = cellBits();
  expect(classId('building_station')).toBeGreaterThan(31);
  for (const cls of renderClasses)
    expect(Number((bits[classId(cls)]! & CellBit.frontage) !== 0)).toBe(
      Number(cls.startsWith('building') || cls === 'furniture'),
    );
  const packed = packGlyph(290, classId('building_station'));
  expect(unpackGlyph(...packed)).toEqual({ glyph: 290, cls: classId('building_station') });
});
it('adds only one map glyph and eight awning paints per theme', () => {
  const channel = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const luminance = (rgb: readonly number[]) =>
    rgb.slice(0, 3).reduce((y, c, i) => y + channel(c) * [0.2126, 0.7152, 0.0722][i]!, 0);
  for (const theme of Object.values(themes)) {
    expect(mapGlyphs(theme).filter((glyph) => glyph === '¤')).toHaveLength(1);
    expect(theme.awningPaints).toHaveLength(8);
    expect(theme.styles.furniture!.glyphs.slice(9, 12)).toEqual(['¤', '¤', '¤']);
    const back = luminance(theme.background);
    for (const paint of theme.awningPaints) {
      const ink = luminance([
        ((paint >> 16) & 255) / 255,
        ((paint >> 8) & 255) / 255,
        (paint & 255) / 255,
      ]);
      expect((Math.max(back, ink) + 0.05) / (Math.min(back, ink) + 0.05)).toBeGreaterThanOrEqual(3);
    }
  }
});
