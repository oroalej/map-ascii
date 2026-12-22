/** Import-free atlas constants avoid a theme → placement → geometry import cycle. */
export const SeasonalPart = {
  festiveTree: 32,
  festiveLight: 33,
  festiveOrnament: 34,
  festiveWire: 35,
  buildingLight: 36,
  buildingWire: 37,
  carnivalRoof: 38,
  carnivalGround: 39,
  carnivalFrame: 40,
  carnivalLight: 41,
  carouselMotion: 42,
  wheelMotion: 43,
  bumperMotion: 44,
  accessSurface: 45,
  candle: 46,
} as const;
/** Appended after legacy glyphs, for clear parking-bay labels. */
export const ACCESS_GLYPHS = ['P'] as const;
/** Appended after the complete existing atlas, including social/access/canopy/puff glyphs. */
export const CANDLE_GLYPHS = ['\ue228'] as const;
/** A lantern, foliage, a bulb and a bell, after every legacy glyph. */
export const SEASONAL_GLYPHS = ['\ue220', '\ue225', '\ue226', '\ue227'] as const;

export const SeasonalGlyph = {
  candle: CANDLE_GLYPHS[0],
  parol: SEASONAL_GLYPHS[0],
  foliage: SEASONAL_GLYPHS[1],
  bulb: SEASONAL_GLYPHS[2],
  bell: SEASONAL_GLYPHS[3],
} as const;
