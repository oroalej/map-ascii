import type { Act } from '../act';
import { noise } from '../noise';
import { isMark, person, roomOf } from '../people';
import { clamp, dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../stage';

/** The part of it that gives way, as shares of its length. */
const GIVES = [0.2, 0.8] as const;
/** How long a piece of its deck is, m, and how long one takes to fall, s. */
const PIECE = 2.4,
  FALLS = 0.75;
/** Seconds before it gives way that it is heard to creak, a jolt each. */
const CREAKS = [-2.5, -1.5, -0.75];
const STEEL = 0xa9b4c0,
  TIMBER = 0xa07a4e;
const CLOTHES = [0xf6f2e6, 0xe2584a, 0x4f94e0, 0xf2cc48, 0x6cc27c, 0xee8fb4, 0xf39a4a, 0xb48ae0];
const SKIN = 0xf0c49c;
/** Seconds a ring on the water lasts. */
const RINGS = 3.4;
/** Half as long as a piece of its truss that sticks out of the water, m, and as a plank. */
const WRECK = 5,
  PLANK = 1.1;
const FOAM = 0xe4f4ff,
  DEEP = 0x2b63a4;

/** A ring that widens on the water up to `most` m, and wears off. */
function ripple(
  stage: Stage,
  x: number,
  y: number,
  age: number,
  most: number,
  on: (x: number, y: number) => number,
) {
  const at = age / RINGS;
  if (at > 0 && at < 1) {
    const reach = 1 + most * (1 - (1 - at) ** 2);
    const steps = Math.ceil((Math.PI * 2 * reach) / (stage.wide * 0.8));
    for (let i = 0; i < steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
      const [px, py] = [x + dx * reach, y + dy * reach];
      stage.mark(px, py, leanOf(-dy, dx), mix(FOAM, DEEP, 0.25 + 0.75 * at), on(px, py));
    }
  }
}

/** One of the crowd, who looks down at the water: from further off no more than a head. */
function onlooker(stage: Stage, col: number, row: number, own: number, waves: boolean) {
  if (!isMark(stage)) {
    const [x, y] = [(col + 0.5) * stage.wide, (row + 0.5) * stage.tall];
    person(stage, 'townsfolk', own, x, y, (own & 1 ? 1 : -1) * Math.PI / 2, { bare: true, ...(waves && { does: 'kerchief' }) }); // prettier-ignore
    return;
  }
  const pick = <T,>(list: readonly T[], tag: number) => list[Math.floor(stage.dice(own, tag) * list.length)]!; // prettier-ignore
  stage.set(col, row, stage.dice(own, 3) > 0.5 ? 'o' : '0', waves ? SKIN : pick(CLOTHES, 1));
}

export const bridge: Act<'bridge'> = (stage, act, time, seed) => {
  const { line, width, people, holds, flows = 180 } = act;
  const [[ax, ay], [bx, by]] = [stage.spot(line[0]!), stage.spot(line.at(-1)!)];
  const long = Math.hypot(bx - ax, by - ay);
  const [mx, my] = [(ax + bx) / 2, (ay + by) / 2];
  if (!stage.sees(mx, my, long)) return;
  const [dx, dy] = [(bx - ax) / long, (by - ay) / long];
  const { wide, tall } = stage;
  const since = time - holds;
  const place = (u: number, v: number) => [ax + dx * u - dy * v, ay + dy * u + dx * v] as const;
  const [from, to] = [GIVES[0] * long, GIVES[1] * long];
  const pieces = Math.max(3, Math.round((to - from) / PIECE));
  /** When the piece there falls: the middle first, and it tears on toward both ends. */
  const fallsAt = (piece: number) => {
    const off = Math.abs((piece + 0.5) / pieces - 0.5) * 2;
    return 0.75 * off + 0.12 * stage.dice(piece, seed + 1);
  };
  const jolt = CREAKS.some((at) => since > at && since < at + 0.13) ? 1 : 0;
  const half = width / 2;
  const rail = Math.max(1.1, Math.abs(dy) * wide + Math.abs(dx) * tall);
  const reach = half + rail;
  /** Whether the bridge was there: the map has it under this, not the water. */
  const over = (x: number, y: number) => {
    const [u, v] = [(x - ax) * dx + (y - ay) * dy, (y - ay) * dx - (x - ax) * dy];
    return since > 0 && u > from && u < to && Math.abs(v) < reach + tall;
  };
  const wet = (x: number, y: number) => (over(x, y) ? 0 : On.water);

  // Grit falls off it as it creaks.
  if (since < 0)
    for (const [i, at] of CREAKS.entries())
      if (since > at) ripple(stage, ...place(long * (0.4 + 0.1 * i), reach + 1.5), since - at, 5, wet); // prettier-ignore

  // Its deck and rails, and the water where they are gone.
  const [spanX, spanY] = [
    (Math.abs(dx) * long) / 2 + Math.abs(dy) * (reach + tall) + wide,
    (Math.abs(dy) * long) / 2 + Math.abs(dx) * (reach + tall) + tall,
  ];
  const [midCol, midRow] = [Math.floor(mx / wide), Math.floor(my / tall)];
  // As close as they can stand.
  const [apart, behind] = isMark(stage) ? [2, 1] : roomOf(stage).map((room, i) => Math.round((room / (i ? tall : wide)) * 0.8)) as [number, number]; // prettier-ignore
  const crowd: { col: number; row: number; u: number; v: number; own: number }[] = [];
  for (let row = -Math.ceil(spanY / tall); row <= spanY / tall; row++)
    for (let col = -Math.ceil(spanX / wide); col <= spanX / wide; col++) {
      const x = (midCol + col + 0.5) * wide - ax,
        y = (midRow + row + 0.5) * tall - ay;
      const u = x * dx + y * dy,
        v = y * dx - x * dy;
      if (u < 0 || u > long) continue;
      const own = (row + 200) * 400 + col + 200;
      const jag = 1.3 * (stage.dice(row + 40, seed + 2) - 0.5) * (Math.abs(dx) > 0.5 ? 1 : 0.4);
      const piece = Math.floor(((u + jag - from) / (to - from)) * pieces);
      const gone = piece >= 0 && piece < pieces && since > fallsAt(piece);
      const [atCol, atRow] = [midCol + col, midRow + row];
      if (gone) {
        // Boats that were under it are still there.
        if (Math.abs(v) > reach + tall || stage.taken(atCol, atRow)) continue;
        const wave = noise((col + stage.time * 0.7) / 5, row * 1.7, seed + 3);
        stage.set(atCol, atRow, wave > 0.6 ? '~' : wave > 0.34 ? '-' : ' ', wave > 0.6 ? 0x3a86d6 : DEEP); // prettier-ignore
        continue;
      }
      if (Math.abs(v) > reach) continue;
      if (Math.abs(v) > half) {
        // A truss of steel down each side.
        const strut = ((Math.floor(u / wide) % 3) + 3) % 3 === 0;
        stage.set(atCol, atRow + jolt, strut ? 'X' : '=', strut ? STEEL : dimmed(STEEL, 0.3));
        continue;
      }
      stage.set(atCol, atRow + jolt, '=', dimmed(TIMBER, since > 0.4 ? 0.2 : 0.45));
      // Head by head across the deck.
      if ((row + 400) % behind === 0 && (col + 400 + (((row + 400) / behind) & 1) * (apart >> 1)) % apart === 0 && Math.abs(v) < half - 0.35 * tall) crowd.push({ col: atCol, row: atRow, u, v, own }); // prettier-ignore
    }

  const share = people / Math.max(1, crowd.length);
  const standing = crowd.filter(({ own }) => stage.dice(own & 0xffff, seed + 4) < share);
  for (const { col, row, u, v, own } of standing) {
    const piece = Math.floor(((u - from) / (to - from)) * pieces);
    if (piece >= 0 && piece < pieces) {
      if (since > fallsAt(piece)) continue;
      const waves = since < -2.6 && stage.dice(stage.beat(1.7, stage.dice(own, 5)), own) > 0.8;
      onlooker(stage, col, row + jolt, own, waves);
      continue;
    }
    // Those at the ends get off it, and stay on the bank.
    const first = u < long / 2;
    const starts = 0.35 + 0.8 * stage.dice(own, 6);
    const goes = since > starts;
    const way = (first ? u : long - u) + 3 + 11 * stage.dice(own, 7);
    const gone = goes ? ease(0, way / 3.4, since - starts) : 0;
    const spread = v * (1 + 2.6 * gone * stage.dice(own, 8));
    const [px, py] = place(first ? u - way * gone : u + way * gone, spread);
    if (gone * way > (first ? u : long - u) + 1) {
      // Off it they have room, and turn round to the water.
      const away = Math.atan2(dy, dx) + (first === gone < 1 ? Math.PI : 0);
      person(stage, 'townsfolk', own, px, py, away, {
        ...(gone < 1 ? { walks: stage.beat(5, stage.dice(own, 5)) & 3 } : { stands: 0 }),
      });
      continue;
    }
    const waves = since < -2.6 && stage.dice(stage.beat(1.7, stage.dice(own, 5)), own) > 0.8;
    const [atCol, atRow] = goes ? [Math.floor(px / wide), Math.floor(py / tall)] : [col, row + jolt]; // prettier-ignore
    onlooker(stage, atCol, atRow, own, waves);
  }

  if (since < 0) return;

  // What is left of a truss sticks out of the water.
  const wreck = ease(1.1, 1.7, since);
  if (wreck > 0.5)
    for (const [at, side, turn] of [
      [0.36, -0.5, 0.5],
      [0.66, 0.6, -0.4],
    ] as const) {
      const [wx, wy] = place(at * long, side * half);
      const [cx, cy] = [dx * Math.cos(turn) - dy * Math.sin(turn), dy * Math.cos(turn) + dx * Math.sin(turn)]; // prettier-ignore
      // It sinks away at one end.
      const steps = Math.max(2, Math.round((WRECK * 2) / wide));
      for (let step = 0; step <= steps; step++) {
        const out = (step / steps - 0.5) * 2 * WRECK;
        stage.mark(wx + cx * out, wy + cy * out, step & 1 ? '=' : 'X', dimmed(STEEL, 0.15 + (0.65 * step) / steps)); // prettier-ignore
      }
    }

  const heading = (flows * Math.PI) / 180;
  const [sx, sy] = [Math.sin(heading), -Math.cos(heading)];
  for (let piece = 0; piece < pieces; piece++) {
    const age = since - fallsAt(piece);
    if (age < 0) continue;
    const u = from + ((piece + 0.5) / pieces) * (to - from);
    const [turn, aside] = [(stage.dice(piece, seed + 5) - 0.5) * 2, stage.dice(piece, seed + 6) - 0.5]; // prettier-ignore
    if (age < FALLS) {
      // It tilts, slides toward the middle and drops away: smaller and darker.
      const at = age / FALLS;
      const slides = (long / 2 - u) * 0.25 * at * at;
      const [cx, cy] = place(u + slides, aside * at * 2);
      const tilt = Math.atan2(dy, dx) + Math.PI / 2 + turn * 0.9 * at;
      const [tx, ty] = [Math.cos(tilt), Math.sin(tilt)];
      const reaches = half * (1 - 0.35 * at);
      for (let step = -reaches; step <= reaches; step += wide * 0.7)
        for (const thick of [-0.5, 0.5]) {
          const off = thick * PIECE * (1 - 0.6 * at) * 0.8;
          stage.mark(cx + tx * step - ty * off, cy + ty * step + tx * off, thick < 0 ? '#' : '=', dimmed(TIMBER, 0.05 + 0.5 * at)); // prettier-ignore
        }
      continue;
    }
    // Then there is only the water.
    const hit = age - FALLS;
    for (const side of [-0.6, 0.1, 0.65]) {
      const own = piece * 8 + Math.round(side * 3) + 4;
      const late = 0.22 * stage.dice(own, seed + 7);
      const [px, py] = place(u + (stage.dice(own, seed + 8) - 0.5) * PIECE, side * half * 1.25);
      splash(stage, px, py, hit - late, own, wet);
    }
    if (piece % 3 === 1) ripple(stage, ...place(u, aside * width), hit - 0.1, 11, wet);
    // Planks go off with the stream.
    for (let n = 0; n < 2; n++) {
      const own = piece * 4 + n;
      const drifts = Math.max(0, hit - 0.3) * (0.55 + 0.5 * stage.dice(own, seed + 9));
      const [px, py] = place(u + (stage.dice(own, seed + 10) - 0.5) * 3, (stage.dice(own, seed + 11) - 0.5) * width); // prettier-ignore
      const sway = Math.sin(hit * 0.5 + own) * 0.8;
      const turns = own * 1.3 + hit * 0.12;
      const [tx, ty] = [Math.cos(turns) * PLANK, Math.sin(turns) * PLANK];
      const [cx, cy] = [px + sx * drifts + sy * sway, py + sy * drifts - sx * sway];
      stage.line([cx - tx, cy - ty], [cx + tx, cy + ty], dimmed(TIMBER, 0.15), { on: wet(cx, cy), ...(Math.abs(ty) < 0.4 && { glyph: '=' }) }); // prettier-ignore
    }
  }
  // For a while the water won't be still.
  const calms = 1 - ease(5, 16, since);
  for (let n = 0; n < 4; n++) {
    const turn = since / RINGS + n / 4;
    const own = Math.floor(turn) * 4 + n;
    if (since < 3 || stage.dice(own, seed + 12) > calms) continue;
    const [px, py] = place(from + stage.dice(own, seed + 13) * (to - from), (stage.dice(own, seed + 14) - 0.5) * width * 1.8); // prettier-ignore
    ripple(stage, px, py, (turn % 1) * RINGS, 6, wet);
  }
};

const DROPS = '#%8*o*o:.';
/** Water thrown up where something falls into it. */
function splash(
  stage: Stage,
  x: number,
  y: number,
  age: number,
  own: number,
  on: (x: number, y: number) => number,
) {
  if (age < 0 || age > 1.1) return;
  const at = age / 1.1;
  const ink = (dark: number): Ink => mix(FOAM, DEEP, clamp(dark));
  for (let i = 0; i < 16; i++) {
    const angle = (i + stage.dice(own + i, 31)) * 0.393;
    const far = (0.3 + 2.8 * stage.dice(own + i, 32)) * (0.35 + 0.8 * at);
    const [px, py] = [x + Math.cos(angle) * far, y + Math.sin(angle) * far];
    // Dense where it is thrown up, then single drops.
    const drop = Math.floor((at * 0.75 + 0.35 * stage.dice(own + i, 34)) * DROPS.length);
    stage.mark(px, py, DROPS[drop] ?? '.', ink(at * 0.9), on(px, py));
  }
}
