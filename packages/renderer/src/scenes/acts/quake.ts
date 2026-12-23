import type { Act } from '../act';
import { billow, DUST, type Puff } from '../clouds';
import { footprint, roundAt } from '../footprint';
import { noise } from '../noise';
import { clamp, dimmed, ease, On, type Stage } from '../stage';
import { tremor } from '../tremor';

/** How far from it the ground hops, m. */
const HOPS = 120;
/** Tiles that come off a building in the hardest quake, and the clouds of dust out of its walls. */
const TILES = 44,
  PUFFS = 24;
/** How far from its middle a roof stays whole, m. */
const CROSS = 3;
const SOIL = 0xc9a878;

/** Dust and grit that dance on the ground and on the roofs. */
function grit(stage: Stage, x: number, y: number, hard: number, time: number) {
  const { cols, rows, wide, tall } = stage;
  const [left, top] = [Math.max(0, Math.floor((x - HOPS) / wide)), Math.max(0, Math.floor((y - HOPS) / tall))]; // prettier-ignore
  const [right, bottom] = [Math.min(cols, (x + HOPS) / wide), Math.min(rows, (y + HOPS) / tall)];
  for (let row = top; row < bottom; row++)
    for (let col = left; col < right; col++) {
      const off = Math.hypot((col + 0.5) * wide - x, (row + 0.5) * tall - y) / HOPS;
      const grain = stage.grain(col, row, 63);
      if (grain > 0.16 * hard * (1 - off)) continue;
      const hop = (time * 1.9 + grain * 300) % 1;
      stage.set(col, row, hop < 0.2 ? '*' : hop < 0.8 ? "'" : '.', dimmed(SOIL, 0.55 * off + 0.3 * hop)); // prettier-ignore
    }
}

export const quake: Act<'quake'> = (stage, act, time, seed) => {
  const { at, seconds, every, ring } = act;
  const [x, y] = stage.spot(at);
  const hard = tremor(time, act);
  if (hard > 0.05) grit(stage, x, y, hard, time);
  /** How much damage there is so far: most of it comes with the first blow. */
  const done = act.strength * ease(0.4, seconds * 0.7, time);
  if (!ring) {
    // Cracks open in the ground.
    for (let n = 0; n < 4; n++) {
      let [cx, cy] = [x, y];
      const turn = (n + 0.6 * stage.dice(n, seed + 1)) * (Math.PI / 2);
      const steps = Math.round(12 * done * (0.6 + 0.6 * stage.dice(n, seed + 2)));
      for (let step = 0; step < steps; step++) {
        const bend = turn + (stage.dice(step, seed + 3 + n) - 0.5) * 1.9;
        const [tx, ty] = [cx + Math.cos(bend) * 2.6, cy + Math.sin(bend) * 2.6];
        stage.line([cx, cy], [tx, ty], dimmed(SOIL, 0.25 + 0.5 * (step / 12)), { on: On.land });
        [cx, cy] = [tx, ty];
      }
    }
    return;
  }

  const plan = footprint(stage, ring, stage.tall * 2);
  // Cracks run through its roof, and stay.
  for (let i = 0; i < plan.cols * plan.rows; i++) {
    if (plan.inside[i]! <= 0) continue;
    const [col, row] = [plan.left + (i % plan.cols), plan.top + Math.floor(i / plan.cols)];
    const [dx, dy] = [(col + 0.5) * stage.wide - plan.x, (row + 0.5) * stage.tall - plan.y];
    // What stands at its middle, a cross on a church, stays whole.
    if (Math.hypot(dx, dy) < CROSS) continue;
    const vein = Math.abs(noise(dx / 7 + 3, dy / 7, seed + 5) - 0.5);
    if (vein < 0.034 * done && noise(dx / 16, dy / 16, seed + 6) > 0.46) stage.set(col, row, ' ', 0, On.roofs); // prettier-ignore
  }
  // Tiles slide off its eaves one by one, more of them the harder it shakes.
  for (let n = 0; n < TILES * act.strength; n++) {
    const falls = 0.5 + stage.dice(n, seed + 7) * seconds * 0.75;
    const age = time - falls;
    if (age < 0) continue;
    const slides = ease(0, 0.7, age),
      drops = clamp((age - 0.6) / 0.45);
    const out = -3.5 * (1 - slides) + drops * (1.5 + 2.5 * stage.dice(n, seed + 8));
    const { x: tx, y: ty } = roundAt(plan, stage.dice(n, seed + 9) * plan.round, out);
    const lies = drops >= 1;
    stage.mark(tx, ty, lies ? '%o,'[n % 3]! : '#', dimmed(0xe88a5a, lies ? 0.45 : 0));
    if (age > 1.05 && age < 1.6) stage.mark(tx + 0.6, ty, '*', SOIL);
  }
  // Dust comes out of its walls while it shakes, and hangs there a while.
  const puffs: Puff[] = [];
  const cycle = every ? time % every : time;
  for (let n = 0; n < PUFFS; n++) {
    const own = stage.dice(n, seed + 10);
    const age = cycle - 0.4 - own * seconds * 0.6;
    if (age < 0 || age > 5) continue;
    const from = roundAt(plan, ((n + own) / PUFFS) * plan.round, 0.5);
    puffs.push({
      x: from.x + from.nx * 5 * (1 - Math.exp(-age)) + age * 0.5,
      y: from.y + from.ny * 5 * (1 - Math.exp(-age)) - age * 0.5,
      r: (3 + 4.5 * act.strength) * (0.5 + 0.7 * (1 - Math.exp(-age * 1.4))),
      thin: 1 - 0.75 * act.strength * (1 - ease(0.6, 4.6, age)),
      own: n,
    });
  }
  billow(stage, puffs, DUST, { tag: seed });
};
