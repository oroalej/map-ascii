type Box = { left: number; right: number; top: number; bottom: number };

const GAP = 8;

/** How far up the chip moves from its resting box to clear every obstacle in its way. */
export function chipLift(chip: Box, obstacles: readonly Box[]): number {
  let lift = 0;
  for (const box of [...obstacles].sort((a, b) => b.top - a.top)) {
    const hit =
      box.right > box.left &&
      box.left < chip.right + GAP &&
      box.right > chip.left - GAP &&
      box.top < chip.bottom - lift + GAP &&
      box.bottom > chip.top - lift - GAP;
    if (hit) lift = chip.bottom - box.top + GAP;
  }
  return lift;
}
