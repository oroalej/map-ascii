/**
 * The sun on open ground (drawings/sunshine.ts), one fragment a character: what lies in it has a fuller
 * character in a brighter color, and what lies in the shadow of a building stays as it is, all but
 * black. So by day it is the ground that is bright and the streets that are dark, and shadows are where
 * the ground is missing.
 *
 * It goes by what is drawn there: a character keeps its own tone, so wet spots, stains, joints and worn
 * ways are still seen in it.
 */
import { utilitySeed } from '@atlas/shared';
import { FITS } from '../../characters';
import { SHADOW } from '../../glyphs/select';
import { SKY, skyNoiseGlsl } from '../../life/sky';
import { drawingGlsl, letter, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { dirtAtGlsl } from './dirt';
import { Ground, placeGlsl } from './streets';

/**
 * What each character of sunlit ground becomes, and for how many of them; the others stay. Lines,
 * waves and all that is not here keep their shape and only get brighter.
 */
export const SUNLIT: Record<
  'bare' | 'soil' | 'green',
  readonly (readonly [string, string, number])[]
> = {
  bare: [
    [' ', ':', 0.85],
    ['.', '+', 0.9],
    [',', ';', 1],
    ["'", '"', 1],
    [':', '+', 0.8],
    [';', '+', 0.6],
  ],
  // Earth is never as even as paving.
  soil: [
    [' ', ':', 0.5],
    ['.', '+', 0.55],
    [',', ';', 1],
    ["'", '"', 1],
    [':', '+', 0.5],
    [';', '+', 0.3],
  ],
  green: [
    [' ', ';', 0.7],
    ['.', 'v', 0.8],
    [',', 'v', 1],
    ["'", '"', 1],
    [';', 'v', 1],
    ['"', 'w', 0.8],
    ['v', 'w', 1],
    ['w', 'W', 0.5],
  ],
};

/** The color that full sun gives each kind of ground, and how far it leans to that. */
const LIT: Partial<Record<keyof typeof Ground, readonly [number, number, number, number]>> = {
  earth: [1, 0.8, 0.52, 0.45],
  spot: [1, 0.8, 0.52, 0.45],
  grass: [0.66, 0.95, 0.34, 0.45],
  paving: [1, 0.93, 0.8, 0.6],
  walk: [1, 0.93, 0.8, 0.5],
  parking: [0.9, 0.9, 0.9, 0.6],
  yard: [1, 0.93, 0.8, 0.6],
  court: [0.6, 0.95, 0.5, 0.4],
  field: [0.8, 0.95, 0.35, 0.15],
  seat: [1, 0.85, 0.6, 0.3],
  bed: [1, 0.88, 0.64, 0.4],
};

/**
 * Bare ground is what lies between houses and streets, and should not be louder than they are: over so
 * many m a character it goes from the full characters above to an even grain, and dimmer. The grain is
 * finer and darker in patches so many m wide, or a large lot would be a grid.
 */
export const EVEN = {
  over: [0.65 * FITS.kerbs, 1.2 * FITS.kerbs],
  light: [0.85, 0.68],
  patch: 18,
  worn: 0.7,
} as const;

/**
 * Grass grows in tufts, or a lawn would be a sheet of one character: thick and bright in them, thin and
 * dimmer between. There are tufts of three sizes, m, as each is only seen while it is a few characters
 * wide: how many m a character covers where the small ones are gone, and where only the large are left.
 * `broad` is how far apart whole parts of a field differ, and `share` how much.
 */
export const TUFTS = {
  small: 3,
  middle: 8,
  large: 16,
  near: [0.55, 1.1],
  far: [1.2, 2.6],
  broad: 32,
  share: 0.28,
  light: [0.6, 1],
} as const;
const noise = (meters: number, name: string) =>
  `skyNoise(meters, ${Math.round(SKY.wrap / meters)}, ${utilitySeed(`sunshine:${name}`)}u)`;

const kinds = Object.keys(LIT) as (keyof typeof LIT)[];

export const sunshineFragment = letters(/* glsl */ `${drawingGlsl}${placeGlsl}
uniform sampler2D u_picks;     // the characters as they are
uniform sampler2D u_casts;     // what buildings shade, in red (shadows.ts)
uniform bool u_shades;         // whether that is there
uniform bool u_afar;           // streets are lines there, and have no strips
uniform sampler2D u_shade;     // what the cells shade by themselves (shaders/select.ts), in red
uniform float u_sunny;         // 0-1: how much of the sun there is
uniform vec2 u_meterOrigin;    // the cells' corner on the ground, m, and a cell's size
uniform vec2 u_meterStep;
${cellHashGlsl}
${skyNoiseGlsl}
${dirtAtGlsl}
// How thick the grass is here, 0-1, where a character covers so many m.
float lushAt(vec2 meters, float across) {
  float near = 1.0 - smoothstep(${TUFTS.near.map(float).join(', ')}, across), far = smoothstep(${TUFTS.far.map(float).join(', ')}, across);
  float tufts = near * ${noise(TUFTS.small, 'small')} + (1.0 - near - far) * ${noise(TUFTS.middle, 'middle')} + far * ${noise(TUFTS.large, 'large')};
  return smoothstep(0.36, 0.62, mix(tufts, ${noise(TUFTS.broad, 'broad')}, ${float(TUFTS.share)}));
}
vec4 litAs(int made) {
${kinds.map((kind) => `  if (made == ${Ground[kind]}) return vec4(${LIT[kind]!.map(float).join(', ')});`).join('\n')}
  return vec4(-1.0);
}
${Object.entries(SUNLIT)
  .map(
    ([name, all]) => `int ${name}(int glyph, float dice) {
${all.map(([from, to, share]) => `  if (glyph == ${letter(from)}) return dice < ${float(share)} ? ${letter(to)} : glyph;`).join('\n')}
  return glyph;
}`,
  )
  .join('\n')}
void main() {
  vec2 mid = middle();
  int made = madeAt(mid);
  bool street = !u_afar && inside(mid) > 0.0;
  // A dirt road is bare earth, and as bright.
  if (street && dirtOf(strip(mid), mid) > 0.0) {
    street = false;
    made = ${Ground.earth};
  }
  vec4 to = litAs(made);
  if (to.a < 0.0 && !street) discard;
  vec4 pick = texelFetch(u_picks, ivec2(gl_FragCoord.xy), 0);
  if (sparked(sceneAt(mid, 1.5))) discard;
  int code = int(pick.a * 255.0 + 0.5), drawn = code & 128, glyph = code - drawn;
  uint hash = cellHash(site() + ivec2(401, 77));
  float dice = float(hash & 255u) / 255.0, die = float(hash >> 8u & 255u) / 255.0;
  // From afar, and until the shadows have programs of their own, they are the cells'.
  float cell = texelFetch(u_shade, ivec2((mid + u_shift) / u_cell), 0).r;
  float sun = u_sunny * clamp(1.0 - (1.0 - cell) / ${float(SHADOW.dark)}, 0.0, 1.0);
  if (u_shades) {
    vec2 at = vec2(mid.x, u_size.y * 2.0 - mid.y) / (u_size * 2.0), step_ = 0.25 * u_box / (u_size * 2.0);
    sun *= 1.0 - 0.5 * (textureLod(u_casts, at + step_, 0.0).r + textureLod(u_casts, at - step_, 0.0).r);
  }
  // Its edge is ragged, like that of any shadow.
  float lit = clamp(sun + 2.0 * (die - 0.5) * sun * (1.0 - sun), 0.0, 1.0);
  float peak = max(pick.r, max(pick.g, pick.b));
  if (peak <= 0.0 || (lit <= 0.02 && !street)) discard;
  // Nor is a puddle ground.
  if (glyph == '~' && made != ${Ground.field}) discard;
  bool grain = glyph == ' ' || glyph == '.' || glyph == ',' || glyph == ''' || glyph == ':' || glyph == ';';
  if (street) {
    // Asphalt drinks the light: only its kerbs and its paint have some.
    if (!grain) {
      // Its cracks, its joints and its drains stay as dark as they are.
      if (peak > 0.45) pick.rgb = min(pick.rgb * mix(1.0, 1.6, lit), 1.0);
    } else {
      if (glyph == ':' && die < 0.8 * u_sunny && asphaltAt(mid).z < 0.5) glyph = '.';
      pick.rgb *= 1.0 - 0.3 * u_sunny;
    }
    o_pick = vec4(pick.rgb, float(glyph + drawn) / 255.0);
    return;
  }
  bool grows_ = made == ${Ground.grass} || made == ${Ground.court} || (pick.g > 1.1 * pick.r && made != ${Ground.field});
  // How much of its light it has, and how far it is one even grain.
  float full = 1.0, even = 0.0;
  bool fine = false;
  vec2 meters = u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep;
  if (!u_afar && grows_) {
    float lush = lushAt(meters, u_box.x / u_perMeter);
    // Fewer of them get fuller between the tufts, and some of what stood there is only a stalk.
    dice += 0.75 * (1.0 - lush);
    if (die < lit && float(hash >> 16u & 255u) / 255.0 > 0.5 + lush) glyph = glyph == '"' || glyph == 'v' ? ',' : glyph == ',' || glyph == ';' || glyph == ''' ? '.' : glyph;
    full = mix(${TUFTS.light.map(float).join(', ')}, lush);
  } else if (!u_afar && made != ${Ground.field}) {
    even = smoothstep(${EVEN.over.map(float).join(', ')}, u_box.x / u_perMeter);
    full = mix(${EVEN.light.map(float).join(', ')}, even);
    float patch_ = ${noise(EVEN.patch, 'patch')};
    fine = patch_ + 0.2 * (dice - 0.5) < 0.5;
    full *= mix(1.0, mix(${float(EVEN.worn)}, 1.15, smoothstep(0.3, 0.7, patch_)), even);
  }
  if (u_afar) {
    // From afar it is what is between the houses: too much of it, and they are lost. Grass can be
    // most of what there is, and keeps two characters, or it would be one even sheet.
    lit *= grows_ ? 0.7 : 0.85;
    dice += grows_ ? 0.45 : u_box.x > 5.0 * u_perMeter ? 0.5 : 0.3;
  }
  if (grain && die < min(lit, even)) glyph = ((site().x + site().y) & 1) == 0 ? (fine ? '.' : ':') : fine ? ' ' : '.';
  else if (die < lit && made != ${Ground.field}) {
    bool earth = made == ${Ground.earth} || made == ${Ground.spot};
    glyph = grows_ ? green(glyph, dice) : earth ? soil(glyph, dice) : bare(glyph, dice);
  }
  // Flowers, fallen leaves and what is wet keep their own color.
  vec3 hue = pick.rgb / peak;
  hue = mix(hue, to.rgb, to.a * (1.0 - smoothstep(0.35, 0.6, distance(hue, to.rgb))));
  hue /= max(hue.r, max(hue.g, hue.b));
  vec3 ink = hue * clamp(0.5 + 1.2 * peak, 0.0, 1.0) * full;
  o_pick = vec4(mix(pick.rgb, ink, lit), float(glyph + drawn) / 255.0);
}
`);
