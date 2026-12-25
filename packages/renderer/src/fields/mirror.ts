/**
 * What a flooded plot mirrors (shader.ts): the sky over it, a character each. At dusk and dawn that is
 * gold toward the sun, and through rose and violet a deep blue away from it; by night the moon, one in
 * each plot, or a few stars; by day blue with white clouds. In a lull the water lies flat, in long even
 * rows. A gust that crosses breaks it into small waves, and each of those catches another piece of the
 * sky.
 *
 * The colors are worked out here once a frame, off how high the sun stands (`skyAt`), and nowhere else:
 * whoever changes the light over the city needs to touch nothing but `SKIES`.
 */
import type { DrawingFrame } from '../drawings/frame';
import { OCTAVES, cloudLine, ramp } from '../life/sky';
import { moonAltitude, moonShown } from '../life/moon';
import { solarPosition } from '../life/sun';
import { float } from '../shaders/float';

type Ink = readonly [number, number, number];
type Sky = {
  /** The sun's altitude, degrees. */
  at: number;
  /** From right over the sun to the other side of the sky. */
  sky: readonly [Ink, Ink, Ink, Ink, Ink];
  /** The clouds, near the sun and away from it. */
  clouds: readonly [Ink, Ink];
};

/** The sky right over the city by night, without a moon. */
const NIGHT: Ink = [0.09, 0.13, 0.24];
/** The sky's colors as the sun goes down, and as it comes up; between two of these they blend. */
export const SKIES: readonly Sky[] = [
  {
    at: 16,
    sky: [[0.5, 0.78, 0.98], [0.36, 0.67, 0.95], [0.28, 0.58, 0.9], [0.23, 0.5, 0.84], [0.19, 0.43, 0.77]], // prettier-ignore
    clouds: [[0.98, 0.99, 1], [0.82, 0.9, 0.97]], // prettier-ignore
  },
  {
    at: 8,
    sky: [[1, 0.88, 0.56], [0.95, 0.8, 0.62], [0.72, 0.73, 0.78], [0.42, 0.6, 0.86], [0.26, 0.47, 0.8]], // prettier-ignore
    clouds: [[1, 0.95, 0.78], [0.98, 0.84, 0.76]], // prettier-ignore
  },
  {
    at: 3,
    sky: [[1, 0.8, 0.28], [1, 0.62, 0.24], [0.96, 0.5, 0.42], [0.64, 0.46, 0.76], [0.28, 0.42, 0.82]], // prettier-ignore
    clouds: [[1, 0.95, 0.66], [1, 0.62, 0.62]], // prettier-ignore
  },
  {
    at: 0,
    sky: [[1, 0.68, 0.16], [1, 0.44, 0.13], [0.95, 0.3, 0.36], [0.6, 0.3, 0.68], [0.22, 0.29, 0.72]], // prettier-ignore
    clouds: [[1, 0.88, 0.46], [1, 0.42, 0.56]], // prettier-ignore
  },
  {
    at: -2.5,
    sky: [[1, 0.5, 0.12], [0.93, 0.3, 0.18], [0.74, 0.22, 0.42], [0.42, 0.22, 0.6], [0.16, 0.2, 0.54]], // prettier-ignore
    clouds: [[1, 0.36, 0.2], [0.86, 0.28, 0.5]], // prettier-ignore
  },
  {
    at: -4.5,
    sky: [[1, 0.43, 0.12], [0.84, 0.26, 0.19], [0.62, 0.2, 0.42], [0.34, 0.2, 0.56], [0.15, 0.18, 0.5]], // prettier-ignore
    clouds: [[0.88, 0.26, 0.18], [0.56, 0.2, 0.42]], // prettier-ignore
  },
  {
    at: -6,
    sky: [[1, 0.42, 0.12], [0.8, 0.25, 0.2], [0.58, 0.2, 0.42], [0.33, 0.2, 0.56], [0.15, 0.18, 0.5]], // prettier-ignore
    clouds: [[0.62, 0.17, 0.16], [0.3, 0.13, 0.32]], // prettier-ignore
  },
  {
    at: -9,
    sky: [[0.98, 0.4, 0.13], [0.74, 0.24, 0.21], [0.52, 0.2, 0.42], [0.32, 0.21, 0.56], [0.16, 0.19, 0.48]], // prettier-ignore
    clouds: [[0.5, 0.15, 0.16], [0.24, 0.12, 0.29]], // prettier-ignore
  },
  {
    // The last of the glow has gone, and all of it is alike.
    at: -13,
    sky: [NIGHT, NIGHT, NIGHT, NIGHT, NIGHT],
    clouds: [[0.05, 0.06, 0.1], [0.05, 0.06, 0.1]], // prettier-ignore
  },
];

/**
 * How much of a sky that has closed is left of its colors, and how bright it is over a day: a rainy
 * evening is gray.
 */
const GRAY = { left: 0.12, ink: [0.94, 0.98, 1.06], day: 0.66, night: 0.12 } as const;
/** From how many clouds on the sky counts as closing, to where it has: a shower closes it by itself. */
const CLOSES = [0.75, 1] as const;
/** The night's sky under a full moon, times as bright as without one, and its clouds. */
const MOONLIT_SKY = { sky: [1.7, 1.9, 2.1], clouds: [[0.42, 0.5, 0.64], [0.24, 0.3, 0.42]] } as const; // prettier-ignore

/** What glitters in it: the sun as it goes down, higher up, and the moon. */
const SUN = { low: [1, 0.88, 0.5], high: [1, 0.98, 0.86], plots: 0.6 } as const;
const MOON = { ink: [0.84, 0.92, 1], plots: 0.88 } as const;
/** How far it lies in the water along its way and across that, m, still and in waves; and its own size. */
const PATH = { along: [7, 10], across: [0.8, 2.4], disc: 1.15 } as const;
/**
 * The mirrored clouds are so many times smaller on the ground than their shadows: they are as far below
 * the water as they are above it, and flatter, for one looks at them aslant. Whole numbers, or they would
 * jump where the sky wraps round.
 */
const DEPTH = [5, 9] as const;
/** How far ahead of a place a gust that has just left it is, m. */
const PASSED = 10;
/** From how much ground to a character, m, the moon in a plot is only a glint: there are too many. */
const GLINTS = 5;

const RAD = Math.PI / 180;
const mix = (a: number, b: number, at: number) => a + (b - a) * at;
const mixed = (a: readonly number[], b: readonly number[], at: number) => a.map((v, i) => mix(v, b[i]!, at)); // prettier-ignore
const eased = (v: number, a: number, b: number) => {
  const t = ramp(v, a, b);
  return t * t * (3 - 2 * t);
};

/** How high the sun stands, degrees, by the `daylight` it makes (life/sun.ts): −6 to 6. */
export const altitudeOf = (daylight: number) => 12 * Math.sin(Math.asin(2 * daylight - 1) / 3);

/** The sky's five colors and its clouds' two, as the water shows them. */
export function skyAt(altitude: number, cover: number, moon: number) {
  const last = SKIES.length - 1;
  let i = 0;
  while (i < last - 1 && altitude < SKIES[i + 1]!.at) i++;
  const [high, low] = [SKIES[i]!, SKIES[i + 1]!];
  const down = ramp(-altitude, -high.at, -low.at);
  const closed = eased(cover, ...CLOSES);
  const day = eased(altitude, -7, 8);
  // The moon only tells once the sun's glow has gone.
  const moonlit = moon * eased(-altitude, 5, 12);
  const gray = mix(GRAY.night + 0.12 * moonlit, GRAY.day, day);
  const finish = (ink: readonly number[], lit: readonly number[], shade: number) =>
    mixed(mixed(ink, lit, moonlit), GRAY.ink.map((v) => v * gray * shade), closed * (1 - GRAY.left)); // prettier-ignore
  return {
    sky: high.sky.flatMap((ink, n) => {
      const now = mixed(ink, low.sky[n]!, down);
      return finish(now, now.map((v, part) => v * MOONLIT_SKY.sky[part]!), 1.08 - 0.09 * n); // prettier-ignore
    }),
    clouds: high.clouds.flatMap((ink, n) =>
      finish(mixed(ink, low.clouds[n]!, down), MOONLIT_SKY.clouds[n]!, 0.72 - 0.1 * n),
    ),
  };
}

/** The city's day and time, which say where in the sky its lights are (index.ts `FieldView`). */
export type Moment = {
  /** Minutes past midnight, and when that was, in real seconds, while the map shows the hour it is. */
  minutes: number;
  midnight?: number | undefined;
  /** Real seconds; none where nothing moves. */
  time?: number | undefined;
  /** What grows goes by this day, which a visitor may have chosen: only for want of another. */
  calendar: { year: number; dayOfYear: number };
};

const DAY = 86_400;
/**
 * That as a date: today, whatever month the fields are shown in, for the sun and the moon keep to it
 * too. At an hour that only the map shows, the city is taken to keep the time of its longitude.
 */
export function dateOf({ minutes, midnight, time, calendar }: Moment, lng: number): Date {
  if (midnight !== undefined) return new Date((midnight + minutes * 60) * 1000);
  const ahead = Math.round(lng / 15) * 3600;
  const day =
    time === undefined
      ? Date.UTC(calendar.year, 0, 1 + calendar.dayOfYear) / 1000
      : Math.floor((time + ahead) / DAY) * DAY;
  return new Date((day + minutes * 60 - ahead) * 1000);
}

/** The way to the moon as the map lies, x east and y south: whoever goes there sees it rise. */
export function wayToMoon(date: Date, lng: number, lat: number): [number, number] {
  const step = 0.5;
  const rises = (x: number, y: number) =>
    moonAltitude(date, lng + x / Math.cos(lat * RAD), lat + y) -
    moonAltitude(date, lng - x / Math.cos(lat * RAD), lat - y);
  const [east, north] = [rises(step, 0), rises(0, step)];
  const far = Math.hypot(east, north) || 1;
  return [east / far, -north / far];
}

/** What `mirrorGlsl` asks for. */
export function mirrorUniforms(
  { sun, daylight, moon, weather, view }: Pick<DrawingFrame, 'sun' | 'daylight' | 'moon' | 'weather' | 'view'>, // prettier-ignore
  moment: Moment,
) {
  const { lng, lat } = view.camera;
  const date = dateOf(moment, lng);
  // Once it is down, the frame has only what is left of its light, and later not even that.
  const position = sun ?? solarPosition(date, lng, lat);
  const altitude = sun
    ? sun.altitude
    : daylight > 0
      ? altitudeOf(daylight)
      : Math.min(-6, position.altitude);
  const cover = weather.cloudCover ?? 0;
  const [open, moonlight] = [1 - eased(cover, ...CLOSES), moonShown(moon, daylight)];
  const { sky, clouds } = skyAt(altitude, cover, moonlight);
  // The sun's way is that of its colors too, after it is down. While it is up it is what glitters: less
  // so once it stands high.
  const toSun = [Math.sin(position.azimuth * RAD), -Math.cos(position.azimuth * RAD)];
  const bright = eased(altitude, -1, 1.5) * (1 - 0.8 * eased(altitude, 9, 24)) * open;
  const orb =
    altitude > -1
      ? {
          u_orb: [...mixed(SUN.low, SUN.high, ramp(altitude, 0, 10)), bright],
          u_orbWay: [...toSun, SUN.plots],
        }
      : {
          u_orb: [...MOON.ink, moonlight * eased(-altitude, 1, 3.5) * open],
          u_orbWay: [...wayToMoon(date, lng, lat), MOON.plots],
        };
  return {
    ...orb,
    u_sky: sky,
    u_cloudInk: clouds,
    // Overcast has thicker clouds and thinner ones, too.
    u_cloudLine: cloudLine(Math.min(cover, 0.6)),
    u_cloudSeed: weather.cloudSeed ?? 0,
    u_cloudOffset: weather.cloudOffset ?? [0, 0],
    u_toward: toSun,
    u_stars: eased(-altitude, 6, 10) * (1 - moonlight) * open,
    u_dusk: eased(-altitude, -10, -3) * (1 - 0.5 * eased(-altitude, 8, 13)) * open,
  };
}

/** A random byte out of a hash, 0-1. */
const die = (hash: string, bit = 0) => `(float(${hash} >> ${bit}u & 255u) / 255.0)`;
/** Two of the clouds' noises (life/sky.ts), as deep in the water as they are high. */
const mirroredCloud = OCTAVES.slice(0, 2)
  .map(({ cells, weight, purpose }) => {
    const place = `meters * vec2(${DEPTH.map(float).join(', ')}) - u_cloudOffset`;
    return `${weight} * skyNoise(${place}, ${cells}, u_cloudSeed ^ ${purpose}u)`;
  })
  .join(' +\n    ');

/** A plot's water. Needs `drawingGlsl`, `cellHashGlsl`, `skyNoiseGlsl` and `gustGlsl`, and `u_time`. */
export const mirrorGlsl = /* glsl */ `
uniform vec3 u_sky[5];         // the sky's colors, from over the sun to the other side
uniform vec3 u_cloudInk[2];    // the clouds', near the sun and away from it
uniform float u_cloudLine;     // from where on their noise is a cloud
uniform uint u_cloudSeed;
uniform vec2 u_cloudOffset;
uniform vec2 u_toward;         // the way to the sun, or to where it went down: x east, y south
uniform vec4 u_orb;            // what glitters in it, the sun or the moon: its color, and how bright
uniform vec3 u_orbWay;         // the way to that, and in how many of the plots it is
uniform float u_stars;         // 0-1: how plain they are
uniform float u_dusk;          // 0-1: how dark whatever stands before the sky in it is
vec3 skyColor(float away) {
  float at = clamp(away, 0.0, 1.0) * 4.0;
  int stop = min(int(at), 3);
  return mix(u_sky[stop], u_sky[stop + 1], at - float(stop));
}
// Which piece of the sky a place in a plot shows, 0 over the sun to 1: off is how far from the plot's
// middle it is and size how large that is, m. No plot lies quite as the next one.
float skyPart(vec2 off, vec2 size, float tilt) {
  return 0.5 - 0.78 * dot(off / size, u_toward) + 0.62 * (tilt - 0.5);
}
vec3 skyOver(vec2 off, vec2 size, ivec2 plot) {
  return skyColor(skyPart(off, size, ${die('cellHash(plot + 4099)')}));
}
// Whether this is a piece of the sun or the moon in it: nothing grows so tall that it would hide that.
bool ofOrb(int glyph) { return glyph == 'O' || glyph == '0' || glyph == '(' || glyph == ')'; }
// The character on the water there, and its color. A character is so wide on the ground, m, and lean says
// how much the dikes there run aslant: down the map to a meter across it, and across to one down.
int mirrored(vec2 meters, vec2 off, vec2 size, vec2 lean, ivec2 plot, vec2 wide, vec2 press, out vec3 ink) {
  ivec2 here = site();
  uint own = cellHash(plot + 4099), row = cellHash(ivec2(here.y, 411));
  float tilt = ${die('own')};
  // Still water shows in runs along a row, a few characters that are alike.
  uint run = cellHash(ivec2((here.x + int(row & 15u)) >> 2, here.y) + 1733), one = cellHash(here + 977);
  float dice = ${die('run')}, grain = ${die('one')};
  // Small waves, a character or two each, turn this way and that a few times a second.
  ivec2 facet = ivec2((here.x + int(row >> 4u & 1u)) >> 1, here.y);
  float flash = ${die('cellHash(facet + int(floor(u_time * 4.0 + dice)) * ivec2(7919, 104729))')};
  float push = min(length(press), 1.0);
  float passed = u_wind > 0.0 ? min(u_wind, 1.0) * gustOver(meters + ${float(PASSED)} * u_windDir) : 0.0;
  float chop = smoothstep(0.08, 0.5, push + 0.25 * push * (grain - 0.5));
  // Between the gusts a breeze stirs it here and there, and where one has just passed it is calming.
  float swell = skyNoise(meters * vec2(1.0, 2.0) - u_gustOffset * 0.12, 1638, 91u);
  float stir = max(smoothstep(0.35, 1.3, u_wind) * smoothstep(0.46, 0.7, swell), 0.8 * passed) * (1.0 - chop);

  float away = skyPart(off, size, tilt) + 0.3 * (swell - 0.5) + 0.12 * (dice - 0.5);
  away += (0.7 * flash - 0.15) * chop + (grain - 0.5) * 0.4 * stir;
  ink = skyColor(away);
  float cloud = ${mirroredCloud} +
    0.15 * swell + 0.03 * (dice - 0.5) - u_cloudLine;
  cloud += (flash - 0.5) * 0.25 * chop;
  bool clouded = cloud > 0.0;
  // A cloud is brightest along its rim, where the light comes through, and has the sky's blue in its middle.
  if (clouded) ink = mix(mix(u_cloudInk[0], u_cloudInk[1], clamp(away, 0.0, 1.0)), skyColor(away + 0.3), 0.8 * smoothstep(0.02, 0.14, cloud));

  // The sun's or the moon's path: long rows of light where it is still, glints far and wide in waves.
  float rough = max(chop, 0.6 * stir), lit = 0.0;
  if (u_orb.a > 0.0 && tilt < u_orbWay.z) {
    vec2 center = (vec2(${die('own', 8)}, ${die('own', 16)}) - 0.5) * 0.5 * size + 0.12 * size * u_orbWay.xy;
    vec2 to = off - center;
    // On the screen's rows, not along the dikes, or it would come apart between two of them.
    to -= lean * to.yx;
    vec2 side = vec2(-u_orbWay.y, u_orbWay.x);
    float thin = max(mix(${float(PATH.across[0])}, ${float(PATH.across[1])}, rough), 0.5 * dot(abs(side), wide));
    vec2 far = vec2(dot(to, u_orbWay.xy) / mix(${float(PATH.along[0])}, ${float(PATH.along[1])}, rough), dot(to, side) / thin);
    float glade = exp(-dot(far, far));
    ink += 0.45 * u_orb.a * u_orb.rgb * exp(-dot(to, to) / 90.0);
    lit = glade * u_orb.a > mix(0.12 + 0.75 * dice, 0.2 + 0.8 * flash, rough) ? 1.0 : 0.0;
    // Itself, round, until a gust breaks it: laid out in whole characters, so it is as wide on either side.
    if (u_orb.a > 0.25 && flash >= chop) {
      ivec2 cell = ivec2(floor(to / wide + 0.5));
      cell.x += int(floor((${die('row', 4)} - 0.5) * 4.0 * chop + 0.5));
      float level = float(cell.y) * wide.y;
      int reach = level * level > ${float(PATH.disc * PATH.disc)} ? -1 : int(sqrt(${float(PATH.disc * PATH.disc)} - level * level) / wide.x + 0.5);
      if (abs(cell.x) <= reach) {
        ink = min(u_orb.rgb * 1.25, vec3(1.0));
        return reach == 0 ? (wide.x < ${float(GLINTS)} ? 'O' : '=') : abs(cell.x) < reach ? '0' : cell.x < 0 ? '(' : ')';
      }
    }
  }
  if (lit > 0.0) {
    ink = mix(ink, u_orb.rgb, 0.55 + 0.45 * u_orb.a);
    return chop > 0.4 ? (grain < 0.8 ? '~' : '*') : stir > 0.3 && grain < 0.5 ? '~' : '=';
  }
  if (u_stars > 0.0 && !clouded && (one >> 12u & 4095u) < 9u && chop + stir < 0.4) {
    float twinkle = 0.5 + 0.5 * sin(u_time * (1.5 + 2.0 * dice) + 6.28 * grain);
    ink = vec3(0.8, 0.88, 1.0) * u_stars * (0.35 + 0.65 * twinkle);
    return twinkle > 0.8 ? '+' : '.';
  }
  if (chop > 0.2) {
    // A gust comes on with a bright front, where the waves are steepest: each facet that leans to the
    // light flashes, and the others show the dark of the sky.
    float front = 4.0 * chop * (1.0 - chop) * smoothstep(-0.1, 0.25, push - passed);
    if (flash > 0.78 - 0.42 * front) {
      ink = min(1.15 * max(ink, skyColor(0.45 * dice)) + (tilt < u_orbWay.z ? 0.5 * u_orb.a * u_orb.rgb : vec3(0.0)), vec3(1.0));
      return grain < 0.55 ? '~' : grain < 0.85 ? '=' : '^';
    }
    return grain < 0.35 ? '^' : grain < 0.6 ? '~' : grain < 0.8 ? '-' : grain < 0.92 ? ''' : ' ';
  }
  // By day only its clouds are as light as this: a sheet of bright blue rows would be a roof.
  float bright = dot(ink, vec3(0.32, 0.55, 0.13)) + 0.2 * u_dusk;
  if (stir > 0.3) return dice < 0.5 ? '~' : bright > 0.55 ? '=' : '-';
  return bright > 0.54 + 0.12 * dice ? '=' : bright > 0.2 + 0.08 * dice || (here.x + here.y * 2 & 3) == 0 ? '-' : dice < 0.4 ? '-' : ' ';
}
`;
