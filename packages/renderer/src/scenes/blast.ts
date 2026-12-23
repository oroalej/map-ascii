import { billow, SMOKE, type Puff } from './clouds';
import { clamp, dimmed, ease, leanOf, mix, On, type Ink, type Stage } from './stage';

const TURN = Math.PI * 2;
/** Balls of fire that make up the blast, round the one in its middle. */
const BALLS = 9;
const DEBRIS = 16;
const SOIL = [0x5e4a36, 0x47382b, 0x33291f];

/** What an explosion leaves: burnt ground in a rim of soil, and embers in it. */
function crater(stage: Stage, x: number, y: number, radius: number, time: number, tag: number) {
  const { wide, tall } = stage;
  const reach = radius * 0.62 * ease(0, 0.3, time);
  for (let row = Math.floor((y - reach) / tall); row <= (y + reach) / tall; row++)
    for (let col = Math.floor((x - reach) / wide); col <= (x + reach) / wide; col++) {
      const grain = stage.grain(col, row, tag);
      const off = Math.hypot((col + 0.5) * wide - x, (row + 0.5) * tall - y) / reach + 0.35 * (grain - 0.5); // prettier-ignore
      if (off > 1) continue;
      if (off > 0.76) {
        stage.set(col, row, grain > 0.5 ? '#' : '%', SOIL[grain > 0.75 ? 0 : 1]!);
        continue;
      }
      // Embers die down, but never all of them.
      const glows = grain > 0.7 + 0.18 * ease(3, 20, time);
      const pulse = 0.5 + 0.5 * Math.sin(stage.time * 2.2 + grain * 60);
      if (glows) stage.set(col, row, '%', mix(0x8a2508, 0xff8a2c, pulse), On.lit);
      else stage.set(col, row, grain > 0.35 ? '&' : ':', SOIL[2]!);
    }
}

/** What flies out of it in arcs, and stays where it falls. */
function debris(stage: Stage, x: number, y: number, radius: number, time: number, tag: number) {
  for (let i = 0; i < DEBRIS; i++) {
    const [angle, far] = [(i + stage.dice(i, tag)) * (TURN / DEBRIS), stage.dice(i, tag + 1)];
    const flight = 0.7 + 0.9 * far;
    const at = Math.min(1, time / flight);
    const out = radius * (0.7 + 1.1 * far) * at;
    const [bx, by] = [x + Math.cos(angle) * out, y + Math.sin(angle) * out];
    if (at === 1) {
      stage.mark(bx, by, '%o&,'[i & 3]!, SOIL[0]!);
      continue;
    }
    // Seen from above, what is high up is a little further up the screen.
    const high = radius * 0.7 * 4 * at * (1 - at);
    const hot = mix(0xffc65a, 0x8a5a3a, at);
    stage.mark(bx - Math.cos(angle) * stage.wide * 1.5, by - high * 0.95 + stage.tall * 0.4, "'", dimmed(hot, 0.4), On.lit); // prettier-ignore
    stage.mark(bx, by - high, i & 1 ? '#' : '%', hot, On.lit);
  }
}

/** Clods in the fountain of earth it throws up, and how long that hangs in the air, s. */
const CLODS = 54;
const HANGS = 1.7;
/** Earth goes up in a sheaf out of the crater, comes to a stand, and rains down again. */
function fountain(stage: Stage, x: number, y: number, radius: number, time: number, tag: number) {
  if (time > HANGS) return;
  for (let i = 0; i < CLODS; i++) {
    const [aside, force, late] = [stage.dice(i, tag + 9) - 0.5, stage.dice(i, tag + 10), stage.dice(i, tag + 11)]; // prettier-ignore
    const at = (time - 0.05 - 0.2 * late) / (HANGS * (0.55 + 0.4 * force));
    if (at < 0 || at > 1) continue;
    const high = radius * (0.7 + 1.5 * force * (1 - 1.4 * Math.abs(aside)));
    const [cx, cy] = [x + aside * radius * 2.6 * at ** 0.8, y - high * 4 * at * (1 - at)];
    const ink = mix(0xc79a62, 0x5e4a36, clamp(at * 1.3 - 0.2 * late));
    stage.mark(cx, cy, at < 0.75 ? '#%&8'[i & 3]! : 'o:,.'[i & 3]!, ink);
    // Loose soil trails behind the larger ones.
    if (i % 3 === 0 && at < 0.5) stage.mark(cx - aside * stage.wide * 2, cy + stage.tall, ':', dimmed(ink, 0.3)); // prettier-ignore
  }
}

/** The ring of air that runs ahead of it. */
function shockRing(stage: Stage, x: number, y: number, reach: number, color: Ink) {
  // So many marks that none of them is left out.
  const steps = Math.ceil((TURN * reach) / (stage.wide * 0.8));
  for (let i = 0; i < steps; i++) {
    const angle = (i / steps) * TURN;
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    stage.mark(x + dx * reach, y + dy * reach, leanOf(-dy, dx), color, On.lit);
  }
}

/**
 * One explosion, `time` s after it went off; `tag` makes it unlike the next one. Its smoke has blown
 * away after `clears` s, but for what still comes out of the crater if that `smolders`.
 */
export function blast(
  stage: Stage,
  x: number,
  y: number,
  radius: number,
  time: number,
  tag: number,
  { clears = 9, smolders = true } = {},
) {
  if (time < 0 || !stage.sees(x, y, radius * 6)) return;
  crater(stage, x, y, radius, time, tag);
  debris(stage, x, y, radius, time, tag);
  if (time < 0.55)
    shockRing(stage, x, y, radius * (0.5 + 2.4 * ease(0, 0.6, time)), mix(0xfff1c9, 0x6a5a48, time / 0.55)); // prettier-ignore

  const grown = 1 - Math.exp(-time * 4.5);
  const puffs: Puff[] = [];
  for (let i = 0; i < BALLS && time < clears; i++) {
    const [turn, size] = [stage.dice(i, tag + 2), stage.dice(i, tag + 3)];
    const angle = (i + turn * 0.7) * (TURN / (BALLS - 1));
    const out = i ? radius * (0.45 + 0.3 * size) * grown : 0;
    // It cools from its edge inwards, and what is hot goes up and off with the air.
    const cools = 0.7 + 0.9 * stage.dice(i, tag + 4) + (i ? 0 : 0.5);
    const lift = Math.max(0, time - 0.35);
    puffs.push({
      x: x + Math.cos(angle) * out + lift * radius * 0.07 * (1 + size),
      y: y + Math.sin(angle) * out * 0.85 - lift * radius * 0.1 * (1 + turn),
      r: radius * (0.34 + 0.22 * size) * grown * (1 + 0.09 * lift),
      heat: 1.15 * (1 - ease(0.1, cools + 0.5, time)),
      thin: ease(1.6 + 2 * size, clears, time),
      own: i,
    });
  }
  // A thin column goes on rising out of the crater.
  if (time > 1.5 && (smolders || time < clears))
    for (let i = 0; i < 5; i++) {
      const at = (time / 5 + i / 5) % 1;
      if (time - at * 5 < 1.5) continue;
      puffs.push({
        x: x + radius * (0.9 * at + 0.12 * Math.sin(i * 2 + time)),
        y: y - radius * 1.3 * at,
        r: radius * (0.13 + 0.3 * at),
        thin: 0.3 + 0.62 * at,
        own: BALLS + i,
      });
    }
  puffs.sort((a, b) => a.r - b.r);
  billow(stage, puffs, SMOKE, { tag });
  fountain(stage, x, y, radius, time, tag);

  const glare = time < 0.12 ? 0.8 : 0.8 * Math.exp(-(time - 0.12) * 3);
  if (glare > 0.02) stage.glow(x, y, radius * 5, 0xffb060, glare);
  if (!smolders && time > clears) return;
  stage.glow(
    x,
    y,
    radius * 1.4,
    0xff7a2a,
    0.18 * clamp(time * 2) * (0.8 + 0.2 * Math.sin(time * 7)),
  );
}
