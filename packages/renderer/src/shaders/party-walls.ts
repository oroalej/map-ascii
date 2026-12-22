import { classId, Flags, roofClasses } from '../classes';
import { wallJoinGlsl } from './wall-mask';

/** Bits of the roof classes' ids, for ids 0-31 and 32-63. */
const roofBits = [0, 1].map((word) =>
  roofClasses
    .map(classId)
    .filter((id) => id >> 5 === word)
    .reduce((bits, id) => (bits | (1 << (id & 31))) >>> 0, 0),
);

/**
 * CPU twin: glyphs/party-walls.ts. Sets of cells are 5x5 bit masks (shaders/wall-mask.ts); only
 * the ids need an array. `wallMask` (shaders/select.ts) fills them, reading past the 3x3 only at
 * compatible contacts.
 */
export const partyWallsGlsl = /* glsl */ `
${wallJoinGlsl}
bool roofBuilding(int cls) {
  return ((cls < 32 ? ${roofBits[0]}u : ${roofBits[1]}u) >> uint(cls & 31) & 1u) != 0u;
}
// Whether a cell's outline is a party wall's: a roof that stands and has a wall style.
bool partyWalled(int cls, vec4 attr, int style) {
  return roofBuilding(cls) && attr.r > 0.0 && style >= 0;
}
bool partyBit(int cells, int i) { return ((cells >> i) & 1) != 0; }
// The way to the neighbor on a side (N/E/S/W) in a 5x5 mask.
int partyStep(int side) { return side == 0 ? -5 : side == 1 ? 1 : side == 2 ? 5 : -1; }
// Cells whose neighbor to the east (beside) or south (below) is another member feature's.
bool partyActive(int i, int outer, int members, int beside, int below) {
  return partyBit(members, i) && (outer >= 0 || partyBit(beside | below, i));
}
bool partyProposes(int i, int side, int outer, int outside, int beside, int below) {
  if ((max(0, outer) & (1 << side)) != 0) return true;
  int q = i + partyStep(side);
  // Along a contact that runs down (or across), the wall goes on while the next cell has one.
  bool upright = (side & 1) == 0;
  int along = upright ? beside : below;
  int across = upright ? below : beside;
  if (!partyBit(along, i)) return false;
  return partyBit(along, q) || ((side == 0 || side == 3) && partyBit(across, q)) ||
    partyBit(outside, q + (upright ? 1 : 5));
}
// The wall at a contact: -1 means interior; otherwise N/E/S/W join bits.
int partyWallMask(int members, int outside, uint ids[25]) {
  int beside = 0;
  int below = 0;
  // Every use is within the inner cells, whose east and south neighbors are in the 5x5.
  for (int i = 0; i < 20; i++) {
    if (!partyBit(members, i)) continue;
    uint id = ids[i];
    if (i % 5 < 4 && partyBit(members, i + 1) && ids[i + 1] != id) beside |= 1 << i;
    if (partyBit(members, i + 5) && ids[i + 5] != id) below |= 1 << i;
  }
  int center = joinMask(outside, 12);
  if (!partyActive(12, center, members, beside, below)) return -1;
  int mask = 0;
  for (int side = 0; side < 4; side++) {
    int q = 12 + partyStep(side);
    int outer = joinMask(outside, q);
    if (partyActive(q, outer, members, beside, below) &&
        (partyProposes(12, side, center, outside, beside, below) ||
         partyProposes(q, (side + 2) % 4, outer, outside, beside, below))) mask |= 1 << side;
  }
  return mask;
}
bool partySeam(ivec2 p, int cls, vec4 attr) {
  if (!roofBuilding(cls) || attr.r<=0.0 || wallRowFor(u_kind[cls],attr,cls)>=0) return false;
  uint id=unpackId(groundIdAt(p));
  for (int side=0;side<2;side++) {
    ivec2 q=p+(side==0 ? ivec2(1,0) : ivec2(0,1));
    int c=groundClassAt(q);
    if (!roofBuilding(c)) continue;
    vec4 a=groundAttrAt(q);
    if (a.r==attr.r && wallRowFor(u_kind[c],a,c)<0
      && (int(a.g*255.0+0.5) & ${Flags.landmark}) == (int(attr.g*255.0+0.5) & ${Flags.landmark})
      && unpackId(groundIdAt(q))!=id) return true;
  }
  return false;
}
`;
