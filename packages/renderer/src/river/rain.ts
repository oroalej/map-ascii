/**
 * Rain on open water (SPEC.md §4 "Water"). Every drop opens a ring in the map's own characters, which
 * widens, thins out and is gone. In a drizzle each has the water for itself: a few slow, wide ones. The
 * harder it rains the more there are and the smaller, since the next one breaks them up, until in a
 * downpour rings lie over rings everywhere and what splashes up between them hides the water.
 *
 * All of it follows from the place and the time (life/rings.ts), so nothing is kept between frames.
 */
import { showerGlsl } from '../life/cloudburst';
import { ringGlsl } from '../life/rings';
import { placeGlsl } from '../shaders/drawings/streets';
import { drawingGlsl, letters } from '../shaders/drawings';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';

type Ramp = readonly [from: number, to: number, most: number];
type Drops = {
  /** Its blocks of characters, as powers of two, and where they begin: one drop at a time in each. */
  block: readonly [number, number];
  shift: readonly [number, number];
  /** How often there is another, s, and how long its ring is there, a share of that. */
  every: number;
  lasts: number;
  /** How wide the ring gets, characters: at most half a block, or its rim would be cut off. */
  widest: number;
  /** The blocks that have one, by how hard it rains; and how many of those a downpour drowns. */
  share: Ramp;
  drowned?: Ramp;
};

export const POURS: readonly Drops[] = [
  { block: [4, 3], shift: [0, 0], every: 2.5, lasts: 0.78, widest: 5.2, share: [0, 0.5, 0.8], drowned: [0.55, 0.9, 0.7] }, // prettier-ignore
  { block: [3, 2], shift: [3, 1], every: 1.25, lasts: 0.8, widest: 2.9, share: [0.12, 0.6, 0.95] },
  { block: [3, 2], shift: [7, 3], every: 0.95, lasts: 0.85, widest: 2.4, share: [0.42, 0.85, 1] },
];
/** What splashes up between the rings: in this share of all characters, and for so long, s. */
export const SPLASHES = { share: [0.4, 0.95, 0.5] as Ramp, lasts: 0.3 } as const;
/** How much darker the water between them is, so that they stand out from its own waves. */
const BEATEN: Ramp = [0.3, 0.9, 0.5];

const ramped = ([from, to, most]: Ramp, rain: number) =>
  most * Math.min(1, Math.max(0, (rain - from) / (to - from)));
/** The share of its blocks that have a drop, when it rains so hard (0-1). */
export const dropsIn = ({ share, drowned }: Drops, rain: number) =>
  ramped(share, rain) * (drowned ? 1 - ramped(drowned, rain) : 1);

const ramp = ([from, to, most]: Ramp) =>
  `${float(most)} * clamp((rain - ${float(from)}) / ${float(to - from)}, 0.0, 1.0)`;
const calls = POURS.map(
  ({ block, shift, every, lasts, widest, share, drowned }, i) =>
    `  rings(at + ivec2(${shift.join(', ')}), ivec2(${block.join(', ')}), ${i * 3701}, vec3(${float(every)}, ${float(lasts)}, ${float(widest)}), ${ramp(share)}${drowned ? ` * (1.0 - ${ramp(drowned)})` : ''});`,
).join('\n');

export const rainFragment = letters(/* glsl */ `${drawingGlsl}
${placeGlsl}
${cellHashGlsl}
uniform float u_time;
uniform float u_rain;
uniform float u_near;          // 0-1: how far the river's own part draws at all (draw.ts)
uniform sampler2D u_banks;
uniform sampler2D u_glow;
uniform sampler2D u_ground;
${ringGlsl}${showerGlsl}
int part = -1;
float aged = 1.0;
// The youngest ring over this character, of the drops in the four blocks that are nearest: which part of
// it, and how far it is on its way.
void rings(ivec2 at, ivec2 size, int salt, vec3 how, float share) {
  ivec2 wide = ivec2(1) << size, first = (at - wide / 2) >> size;
  for (int i = 0; i < 4; i++) {
    ivec2 block = first + ivec2(i & 1, i >> 1);
    float beat = u_time / how.x + float(cellHash(block + salt) & 255u) / 256.0, age = fract(beat) / how.y;
    if (age >= min(aged, 1.0)) continue;
    uint hash = cellHash(block + salt + int(floor(beat)) * ivec2(7919, 104729));
    if (float(hash >> 8u & 255u) / 256.0 >= share) continue;
    ivec2 to = (block << size) + (ivec2(int(hash), int(hash >> 4u)) & wide - 1);
    int here = ringPart(vec2(at - to), age * how.z);
    if (here >= 0) { part = here; aged = age; }
  }
}
void main() {
  ivec2 here = ivec2(gl_FragCoord.xy), at = site();
  vec4 banks = texelFetch(u_banks, here, 0);
  if (banks.a < 0.75) discard;
  vec2 mid = middle();
  float rain = max(u_rain, showerAt(mid)) * u_near;
  if (rain < 0.02) discard;
  look(mid);
${calls}
  float beat = u_time / ${float(SPLASHES.lasts)} + float(cellHash(at + 5003) & 255u) / 256.0;
  uint hash = cellHash(at + 5003 + int(floor(beat)) * ivec2(7919, 104729));
  if (float(hash & 1023u) / 1024.0 < ${ramp(SPLASHES.share)} && (part < 0 || part == ' ')) {
    float up = fract(beat);
    part = up < 0.35 ? ((hash >> 10u & 1u) == 0u ? '*' : '"') : up < 0.7 ? ''' : '.';
    aged = 0.7 * up;
  }
  vec3 lit = texelFetch(u_glow, here, 0).rgb + banks.rgb;
  float strong = min(1.0, max(lit.r, max(lit.g, lit.b)));
  if (part < 0) {
    // What lies in the water of a lamp is still there, only broken up.
    if (strong > 0.1) discard;
    float beaten = ${ramp(BEATEN)};
    if (beaten == 0.0) discard;
    vec4 ground = texelFetch(u_ground, here, 0);
    put(int(ground.a * 255.0 + 0.5) - 128, ground.rgb * (1.0 - beaten), seen);
    return;
  }
  // It keeps its light until it has nearly run out.
  float fresh = 1.0 - aged * aged;
  put(part, clear(vec3(0.74, 0.92, 1.0)) * (0.55 + 0.75 * fresh) * mix(1.0, 0.6 + 0.3 * u_moonlight, u_lamps) * (1.0 - 0.5 * strong) + lit * (0.4 + 0.7 * fresh), seen);
}
`);
