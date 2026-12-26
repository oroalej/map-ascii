/**
 * Where the trees of a mapped wood stand: maps have its outline, and no trees. Every site of a lattice
 * (trees.ts `woodsLattice`) may have one, by how thick the wood is there (life/woods.ts), so there are
 * dense and thin patches and clearings; toward its edge they get fewer and smaller, and a few young
 * ones stand just outside it. The crowns (trees.ts) and their shadows (shadows.ts) both ask here.
 */
import { BANDS, classId, type RenderClass } from '../classes';
import { SUB } from '../glyphs/select';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { woodsGlsl } from '../life/woods';
import { float } from './float';

export const WOOD = {
  /** How far from its site a tree may stand, by the room between the sites. */
  off: 0.95,
  /** Its crown's radius by that room, at least and at most; one in `giants` outgrows the others. */
  crown: [0.34, 0.8],
  giants: 14,
  giant: 1.3,
  /** The least of a wall's trees, which stand close enough to hide what is behind them. */
  wall: 0.85,
  /** How far around it the wood is looked for, by that room: near and farther. */
  round: [0.45, 1.05],
  /** The share of the sites just outside that have a young one, and how large it is to the others. */
  young: [0.3, 0.45],
} as const;

/** Whether the ground is one of these: a shader's `cls == 3 || cls == 4`. */
const among = (...names: RenderClass[]) =>
  names.map((name) => `cls == ${classId(name)}`).join(' || ');

/**
 * Needs `cellHashGlsl` before it, and `u_perMeter`, `u_baseClass`, `u_shift`, `u_cell`, `u_meterOrigin`
 * and `u_meterStep`.
 */
export const woodsPlaceGlsl = /* glsl */ `${skyNoiseGlsl}
${woodsGlsl}
// The ground there, off the screen what is at its edge: its class, and more about it (shaders/cell.ts).
vec2 groundOf(vec2 at) {
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return texelFetch(u_baseClass, clamp(ivec2(sub), ivec2(0), textureSize(u_baseClass, 0) - 1), 0).rg;
}
int groundAt(vec2 at) { return int(groundOf(at).r * 255.0 + 0.5); }
bool isWood(int cls) { return ${among('trees', 'shrubs')}; }
bool isOpen(int cls) { return cls == 0 || ${among('grass', 'park')}; }
// How much of the ground around is woods, 0-1, so far out in px: near and farther. A creek that runs
// through one is no edge of it.
float woodsRound(vec2 at, vec2 far, bool creeks) {
  float all = 0.0;
  for (int i = 0; i < 8; i++) {
    float turn = float(i) * 0.7853982;
    int cls = groundAt(at + vec2(cos(turn), sin(turn)) * ((i & 1) == 0 ? far.x : far.y));
    all += float(isWood(cls) || (creeks && cls == ${classId('water_stream')}));
  }
  return all / 8.0;
}
// Which sites of a lattice are the same where the meters wrap: its dice go by those.
ivec2 sameSite(ivec2 site, float apart) { return site & (int(${SKY.wrap}.0 / apart + 0.5) - 1); }
struct WoodTree { vec2 trunk; float radius; uint seed; bool wall; };
// The tree of a site, px, with no radius where none stands. \`come\`: how far the newest have grown in.
WoodTree woodTree(ivec2 site, float apart, float come) {
  ivec2 same = sameSite(site, apart);
  // It keeps its dice from one lattice level to the next.
  int bits = same.x | same.y;
  uint h = cellHash(ivec2(vec2(same) / float(max(bits & -bits, 1))));
  vec4 dice = vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0;
  // The trees already there shrink to make room for the new ones between them.
  bool fresh = (bits & 1) != 0;
  float share = fresh ? come : 2.0 - come, room = apart * u_perMeter * (fresh ? 1.0 : share);
  vec2 meters = (vec2(site) + (dice.xy - 0.5) * ${float(WOOD.off)} * (fresh ? 1.0 : share)) * apart;
  WoodTree tree = WoodTree((meters - u_meterOrigin) / u_meterStep * u_cell - u_shift, 0.0, h & 0xffffffu, false);
  vec2 ground = groundOf(tree.trunk);
  int cls = int(ground.r * 255.0 + 0.5);
  bool within = isWood(cls);
  if (!within && !isOpen(cls)) return tree;
  float deep = woodsRound(tree.trunk, vec2(${WOOD.round.map(float).join()}) * room, within);
  if (deep == 0.0) return tree;
  // A band has no clearings, being as narrow as one, and a wall not even a thin place.
  float thick = within ? woodsAt(meters) : 1.0;
  tree.wall = within && abs(ground.g - ${float(BANDS.wall)}) < 0.05;
  if (tree.wall) thick = deep = 1.0;
  else if (within && ground.g > 0.5) { thick = 0.5 + 0.5 * thick; deep = 0.5 + 0.5 * deep; }
  float stands = within ? woodsStand(thick) * (0.35 + 0.65 * deep) : ${float(WOOD.young[0])} * smoothstep(0.0, 0.5, deep);
  // The last to stand at a thin place are the smallest there.
  float grown = smoothstep(0.0, 0.3, stands * 1.02 - dice.w);
  if (grown == 0.0) return tree;
  tree.radius = apart * u_perMeter * share * mix(tree.wall ? ${float(WOOD.wall)} : ${float(WOOD.crown[0])}, ${float(WOOD.crown[1])}, dice.z * dice.z) * (0.5 + 0.5 * grown)
    * (within ? (0.6 + 0.4 * deep) * (0.8 + 0.25 * thick) : ${float(WOOD.young[1])});
  if (within && h % ${WOOD.giants}u == 0u) tree.radius *= mix(1.0, ${float(WOOD.giant)}, deep);
  return tree;
}
`;
