import type { HistoryPosition, SceneActOf, ScenePerson } from '@atlas/shared';
import type { Act } from '../act';
import { billow, DUST, type Puff } from '../clouds';
import { footprint, roundAt, thickness, type Footprint } from '../footprint';
import { noise } from '../noise';
import { person } from '../people';
import { clamp, dimmed, ease, leanOf, mix, On, type Ink, type Stage } from '../stage';
import {
  besides,
  carriers,
  derrick,
  floorsOf,
  floorsUp,
  heap,
  heapReach,
  hoist,
  isFront,
  nearest,
  scaffold,
  scaffolder,
  shell,
  stack,
  stair,
  STANDS_OFF,
  stump,
} from '../yard';

type Look = {
  /** Its roof in the sun, away from it, and along its ridge. */
  sunny: Ink;
  shaded: Ink;
  ridge: Ink;
  wall: Ink;
  /** What it is built of, before it has a roof. */
  frame: Ink;
  /** Walls this many characters thick. */
  thick: number;
  who: ScenePerson;
};
const LOOKS: Readonly<Record<SceneActOf<'building'>['look'], Look>> = {
  bamboo: {
    sunny: 0xe0b868,
    shaded: 0x8f6c3a,
    ridge: 0xffe2a0,
    wall: 0xb8935a,
    frame: 0xd8b46a,
    thick: 1,
    who: 'villager',
  },
  stone: {
    sunny: 0xe8794a,
    shaded: 0x94452a,
    ridge: 0xffc9a0,
    wall: 0xded4c2,
    frame: 0xb08a5a,
    thick: 1.7,
    who: 'villager',
  },
  brick: {
    sunny: 0xd98a5c,
    shaded: 0x7a3a26,
    ridge: 0xf0b890,
    wall: 0xe08a62,
    frame: 0xb08a5a,
    thick: 2,
    who: 'villager',
  },
  modern: {
    sunny: 0xdfe8f2,
    shaded: 0x8f9cae,
    ridge: 0xffffff,
    wall: 0xf4f2ea,
    frame: 0xd08a5a,
    thick: 1,
    who: 'worker',
  },
};
const SOIL = 0x7a6040;
/** How long it takes to go up, or to come down, if the scene doesn't say. */
const RISES = 9,
  FALLS = 5;
/** When a ruin fell, s ago: its dust has settled. */
const FALLEN = 60;
/** What reaches no further than so many characters from its middle is a tower. */
const TOWER = 9;
/** m between posts, and how much of a wall goes up or comes down at once. */
const POSTS = 3,
  SECTION = 4;

/** Planks on a scaffold by the way they lie. */
const PLANKS: Readonly<Record<string, string>> = { '-': '=', '|': 'H', '/': '/', '\\': '\\' };

/** The characters of sheets, tiles or thatch that run down a slope the way (`nx`, `ny`). */
function slopeOf(stage: Stage, nx: number, ny: number, sunny: boolean) {
  const lean = Math.abs(ny / stage.tall) / Math.max(1e-3, Math.abs(nx / stage.wide));
  if (lean < 0.62) return sunny ? '=' : '-';
  return lean > 2.4 ? '|' : nx * ny > 0 ? '\\' : '/';
}

/** A roof's character at a place: its ridge, or rows of what it is covered with down its slopes. */
function roof(
  stage: Stage,
  plan: Footprint,
  i: number,
  { look, cross: church }: SceneActOf<'building'>,
): [string, Ink] {
  const { sunny, shaded, ridge, wall } = LOOKS[look];
  const [col, row] = [plan.left + (i % plan.cols), plan.top + Math.floor(i / plan.cols)];
  const { nx, ny } = plan.walls[plan.wall[i]!]!;
  const deep = plan.inside[i]!;
  const grain = stage.grain(col, row, 5);
  if (look === 'modern' && deep < thickness(stage, plan.walls[plan.wall[i]!]!)) return ['#', wall];
  if (look === 'modern' && !church) {
    // A flat roof in its panels, behind a low wall.
    const joint = plan.ridge[i]! || deep % 5 < stage.tall * 0.7;
    const worn = noise((col - plan.left) / 9, (row - plan.top) / 5, 3);
    return [joint ? '+' : '=', mix(shaded, sunny, joint ? 0.9 : 0.2 + 0.4 * worn)];
  }
  const ridged = plan.ridge[i]!;
  if (ridged)
    return [look === 'bamboo' ? '#' : String.fromCharCode(ridged === 45 ? 61 : ridged), ridge];
  // The light comes from the upper left.
  const light = -(nx + ny) * Math.SQRT1_2;
  const lit = light > 0.15;
  const course = Math.floor(deep / Math.max(1.6, stage.tall * 1.2));
  const color = mix(shaded, sunny, clamp(0.2 + 0.75 * light + (course & 1 ? 0 : 0.16)));
  if (look === 'bamboo') {
    // Thatch lies in thick bundles, each course over the one below it.
    const [bright, dark] = course & 1 ? ['%', '='] : ['#', '%'];
    return [lit ? bright : dark, dimmed(color, 0.25 * grain)];
  }
  return [slopeOf(stage, nx, ny, lit), dimmed(color, 0.16 * grain)];
}

/** The side of it that shows below its roof, from a little to the south: windows in a wall. */
function side(stage: Stage, plan: Footprint, i: number, { wall }: Look): [string, Ink] | undefined {
  if (plan.inside[i]! > 0) return undefined;
  const above = i - plan.cols - 1;
  if (i % plan.cols === 0 || above < 0 || plan.inside[above]! <= 0) return undefined;
  const window = Math.floor(plan.along[i]! / (stage.wide * 1.5)) % 3 === 1;
  return window ? ['"', 0xd8b878] : ['#', dimmed(wall, 0.62)];
}

const CROSS = [' ## ', '####', ' ## ', ' ## '];
const SMALL_CROSS = [' # ', '###', ' # '];
function cross(stage: Stage, { x, y, deep }: Footprint, aside = 0, down = 0) {
  const rows = deep * 2 > stage.wide * 12 ? CROSS : SMALL_CROSS;
  const [left, top] = [Math.round(x / stage.wide - rows[0]!.length / 2), Math.round(y / stage.tall - rows.length / 2)]; // prettier-ignore
  for (let row = -1; row <= rows.length; row++)
    for (let col = -1; col <= rows[0]!.length; col++) {
      const glyph = rows[row]?.[col] ?? ' ';
      stage.set(left + col + aside, top + row + down, glyph, 0xfff6dc);
    }
}

type Drawn = { stage: Stage; plan: Footprint; act: SceneActOf<'building'>; look: Look };

/** What it looks like when it stands. */
function standing({ stage, plan, act, look }: Drawn) {
  for (let i = 0; i < plan.cols * plan.rows; i++) {
    const mark = plan.inside[i]! > 0 ? roof(stage, plan, i, act) : side(stage, plan, i, look);
    if (!mark) continue;
    const [col, row] = [plan.left + (i % plan.cols), plan.top + Math.floor(i / plan.cols)];
    stage.set(col, row, ...mark);
  }
  if (act.cross) cross(stage, plan);
}

/** Who builds it: each works along a stretch of the walls, and steps back once it is done. */
function builders({ stage, plan, act, look }: Drawn, time: number, done: number, seed: number) {
  const count = Math.round(clamp(plan.round / 13, 4, 9));
  const gone = ease(done, done + 2.5, time);
  const at = Math.min(1, time / done);
  const floors = floorsOf(stage, plan);
  const who = act.who ?? look.who;
  for (let n = 0; n < count; n++) {
    const own = seed * 512 + n;
    const pace = 0.35 + 0.3 * stage.dice(own, 7);
    const swing = Math.sin(time * pace + stage.dice(own, 8) * 6);
    const along = ((n + 0.5) / count) * plan.round + swing * Math.min(4, plan.round / count / 3);
    const walks = time < done && Math.abs(Math.cos(time * pace + stage.dice(own, 8) * 6)) > 0.75;
    const wall = roundAt(plan, along);
    // Those in front of it are up on the scaffold, as high as it is by now.
    const floor = isFront(wall) ? Math.min(1 + (n % floors), floorsUp(floors, at, along / plan.round)) : 0; // prettier-ignore
    if (floor) {
      const stands = roundAt(plan, along, stage.tall * STANDS_OFF);
      scaffolder(stage, who, own, [stands.x, stands.y], floor);
      continue;
    }
    const out = stage.tall * 1.5 + gone * (stage.tall * 1.6 + 2 * stage.dice(own, 9));
    const { x, y, nx, ny } = roundAt(plan, along, out);
    const angle = Math.atan2(-ny, -nx);
    person(stage, who, own, x, y, angle, {
      ...(walks || (gone > 0 && gone < 1)
        ? { walks: stage.beat(3, stage.dice(own, 2)) & 3 }
        : { stands: time < done ? stage.beat(3, stage.dice(own, 2)) & 1 : 0 }),
      small: true,
    });
    // A hammer's spark now and then, where the hammer falls.
    if (time < done && !walks && stage.dice(stage.beat(3.2, stage.dice(own, 3)), own) > 0.62) {
      const hit = roundAt(plan, along, 0.2);
      stage.mark(hit.x, hit.y, '*', 0xfff0b0, On.lit);
      stage.mark(hit.x + nx * stage.wide, hit.y - stage.tall, "'", 0xffc860, On.lit);
    }
  }
}

/** What it is built from lies beside it, and whoever fetches that; it is used up in the end. */
function site({ stage, plan, act, look }: Drawn, time: number, seconds: number, seed: number) {
  const gone = ease(seconds, seconds + 2.5, time);
  if (gone === 1) return;
  const at = time / seconds;
  const [x, y] = act.yard ? stage.spot(act.yard) : besides(stage, plan);
  const reach = heapReach(stage);
  const left = clamp(1.04 - at) ** 0.8;
  const wall = nearest(plan, [x, y], stage.tall * (STANDS_OFF + 1.4));
  const toward = Math.sign(plan.x - x) || 1;
  if (left > 0.05) stack(stage, act.look, x - toward * reach * 0.9, y + reach * 0.95, left);
  if (left > 0.05) heap(stage, act.look, x, y, left);
  if (at < 0.96)
    carriers(stage, act.who ?? look.who, [x + toward * reach * 1.3, y], wall, time, seed, act.look === 'modern' ? 2 : 3); // prettier-ignore
  scaffold(stage, plan, at, look.frame, look.wall);
  if (act.look !== 'modern') hoist(stage, plan, at, time, look.wall);
}

/** The derrick of a modern building stands between the heap and the walls. */
function lifts({ stage, plan, act, look }: Drawn, time: number, seconds: number) {
  if (act.look !== 'modern') return;
  const [x, y] = act.yard ? stage.spot(act.yard) : besides(stage, plan);
  const wall = nearest(plan, [x, y], stage.tall * 3);
  const foot: [number, number] = [wall[0], wall[1]];
  const up = ease(0, 1.2, time) * (1 - ease(seconds + 0.5, seconds + 3, time));
  derrick(stage, foot, [x, y], [plan.x, plan.y], time, up, look.wall);
}

function rises(drawn: Drawn, time: number, seconds: number, seed: number) {
  const { stage, plan, act, look } = drawn;
  if (time >= seconds) {
    standing(drawn);
    site(drawn, time, seconds, seed);
    builders(drawn, time, seconds, seed);
    lifts(drawn, time, seconds);
    return;
  }
  const at = time / seconds;
  const sections = Math.max(3, Math.round(plan.round / SECTION));
  /** When the wall there goes up: from two corners at once, not every stretch as fast. */
  const starts = (along: number) => {
    const section = Math.floor((along / plan.round) * sections);
    const order = ((section * 2) % sections) / sections;
    return 0.1 + 0.2 * order + 0.07 * stage.dice(section, seed + 11);
  };
  // The roof closes from its eaves up to its ridge.
  const front = ease(0.48, 0.93, at) * (plan.deep + 1.5) - 0.01;
  const off = STANDS_OFF * stage.tall;
  for (let i = 0; i < plan.cols * plan.rows; i++) {
    const deep = plan.inside[i]!,
      along = plan.along[i]!;
    const [col, row] = [plan.left + (i % plan.cols), plan.top + Math.floor(i / plan.cols)];
    const wall = plan.walls[plan.wall[i]!]!;
    const line = thickness(stage, wall);
    const grain = stage.grain(col, row, 21);
    const post = Math.floor(along / POSTS) !== Math.floor((along - Math.max(line, stage.wide)) / POSTS); // prettier-ignore
    if (deep <= 0) {
      // Poles and planks to stand on, until the work is done.
      const [up, down] = [0.04 + 0.16 * (along / plan.round), 0.92 + 0.07 * grain];
      const behind = !isFront(wall);
      if (behind && deep <= -off && deep > -off - line && at > up && at < down) {
        if (post) stage.set(col, row, '#', mix(look.frame, 0xffffff, 0.15));
        else if (at > up + 0.05) stage.set(col, row, PLANKS[wall.lean]!, dimmed(look.frame, 0.45));
        continue;
      }
      if (deep > -off) {
        const shown = at > starts(along) + 0.12 && side(stage, plan, i, look);
        if (shown) stage.set(col, row, ...shown);
        else stage.clear(col, row);
      }
      continue;
    }
    if (deep < front - 1.2 * stage.dice(Math.floor(along / 2.5), seed + 12) || at > 0.94) {
      const edge = front - deep < line * 1.4 && at < 0.93;
      const [glyph, ink] = roof(stage, plan, i, act);
      stage.set(col, row, edge ? '#' : glyph, edge ? mix(ink, 0xffffff, 0.35) : ink);
      continue;
    }
    // Its walls, a stretch at a time.
    if (deep < line * look.thick) {
      const built = (at - starts(along)) / 0.12;
      if (built > 1) stage.set(col, row, '#', dimmed(look.wall, 0.15 * grain));
      else if (built > 0) stage.set(col, row, built > 0.55 ? '%' : '=', dimmed(look.wall, 0.45));
      else if (deep < line && post && at > 0.05 * (along / plan.round))
        stage.set(col, row, at > 0.1 + 0.08 * (along / plan.round) ? 'O' : '+', mix(look.frame, 0xffffff, 0.3)); // prettier-ignore
      else if (deep < line && at > 0.02 + 0.05 * (along / plan.round))
        stage.set(col, row, wall.lean, dimmed(look.frame, 0.35)); // prettier-ignore
      else stage.clear(col, row);
      continue;
    }
    // Beams from wall to ridge, once the walls carry them.
    const beams = at > 0.32 + 0.14 * (along / plan.round);
    if (beams && plan.ridge[i])
      stage.set(col, row, plan.ridge[i] === 45 ? '=' : String.fromCharCode(plan.ridge[i]!), mix(look.frame, 0xffffff, 0.25)); // prettier-ignore
    else if (beams && post) stage.set(col, row, leanOf(wall.nx, wall.ny), look.frame);
    else stage.set(col, row, grain > 0.82 ? ',' : grain > 0.55 ? '.' : ' ', dimmed(SOIL, 0.25));
  }
  // Its cross is let down onto the roof.
  if (act.cross && at > 0.93) cross(stage, plan, 0, Math.round(-9 * (1 - at) * 14.3 * (1 - at) * 14.3)); // prettier-ignore
  site(drawn, time, seconds, seed);
  builders(drawn, time, seconds, seed);
  lifts(drawn, time, seconds);
}

/** By then its whole roof lies on the floor, as a share of how long it takes. */
const CAVED = 0.8;
const RUBBLE = '#%&#%o&.';

/** It shudders and cracks, its roof caves in, its walls fall outwards; and it stays a ruin. */
function falls(drawn: Drawn, time: number, seconds: number, seed: number) {
  const { stage, plan, act, look } = drawn;
  const { sunny, shaded, wall: stone } = look;
  const hard = clamp(time / 0.5) * (1 - ease(0.45, 0.8, time / seconds));
  const swing = Math.round(1.5 * hard * Math.sin(time * 37) * Math.sin(time * 9 + 1));
  const at = time / seconds;
  /** Dust lies on what fell long ago, and what could be used again is gone. */
  const aged = act.does === 'ruined' ? 0.22 : 0;
  const spill = Math.min(6, plan.reach * 0.35);
  /** When the wall there gives way; some of it never does. */
  const gives = (along: number) => {
    const section = Math.floor(along / SECTION);
    return stage.dice(section, seed + 21) < 0.42 ? Infinity : 0.42 + 0.34 * stage.dice(section, seed + 22); // prettier-ignore
  };
  for (let i = 0; i < plan.cols * plan.rows; i++) {
    const deep = plan.inside[i]!,
      along = plan.along[i]!;
    const [u, v] = [i % plan.cols, Math.floor(i / plan.cols)];
    const [col, row] = [plan.left + u, plan.top + v];
    const wall = plan.walls[plan.wall[i]!]!;
    // The walls lie as far out as they were high, thinner toward the edge.
    const fell = deep > 0 ? 0 : at - gives(along);
    const out = deep > 0 ? 0 : -deep / (spill * ease(0, 0.16, fell) + 0.01);
    const shown = deep > 0 ? undefined : side(stage, plan, i, look);
    if (deep <= 0 && (fell < 0 || out >= 1)) {
      if (!shown) continue;
      if (fell < 0) stage.set(col + swing, row, ...shown);
      else stage.clear(col, row);
      continue;
    }
    const line = thickness(stage, wall);
    const grain = stage.grain(col, row, 31);
    const patch = at < CAVED ? noise(u / 7 + seed, v / 4, 33) : 0;
    const heap = noise(u / 3.2, v / 2, 35 + seed);
    const pick = stage.grain(col, row, 37);
    const rubble = (): [string, Ink] => {
      const glyph = RUBBLE[Math.floor(clamp(heap * 0.7 + pick * 0.4) * (RUBBLE.length - 0.01))]!;
      const of = pick > 0.62 ? sunny : pick > 0.45 ? look.frame : stone;
      return [glyph, dimmed(of, 0.2 + 0.5 * heap + aged)];
    };
    if (deep <= 0) {
      if (pick > out * 0.95 + 0.08) stage.set(col, row, ...rubble());
      else if (shown) stage.clear(col, row);
      continue;
    }
    // Its middle goes first.
    const caves = 0.3 + 0.3 * patch + 0.16 * (1 - deep / plan.deep);
    if (at < caves) {
      const crack = Math.abs(noise(u / 6 + 9, v / 3.4, 39 + seed) - 0.5) < 0.055 * ease(0.06, 0.3, at); // prettier-ignore
      const [glyph, ink] = roof(stage, plan, i, act);
      const sags = ease(caves - 0.08, caves, at);
      if (crack) stage.set(col + swing, row, ' ', 0);
      else stage.set(col + swing, row, sags > grain ? '%' : glyph, dimmed(ink, 0.5 * sags));
      continue;
    }
    if (deep < line * look.thick) {
      // What is left of a wall is broken off at its ends.
      const section = (along % SECTION) / SECTION;
      const stub = gives(along) === Infinity && grain > 0.4 * Math.abs(2 * section - 1) ** 3;
      if (stub || at < gives(along)) {
        stage.set(col, row, '#', dimmed(stone, 0.05 + 0.2 * grain));
        continue;
      }
    }
    if (at - caves < 0.05) stage.set(col, row, '*', mix(shaded, 0xffffff, 0.3));
    else if (heap < (aged ? 0.42 : 0.24))
      stage.set(col, row, grain > 0.5 ? ':' : ' ', dimmed(SOIL, 0.4));
    else stage.set(col, row, ...rubble());
  }
  if (act.cross && at < 0.3) cross(stage, plan, swing);
  // Roof beams stick out of the heap.
  const beams = Math.round(clamp(plan.round / 12, 4, 10));
  for (let n = 0; n < beams && at > 0.62; n++) {
    const from = roundAt(plan, (stage.dice(n, seed + 41) + n) * (plan.round / beams), -plan.deep * 0.35); // prettier-ignore
    const [turn, long] = [stage.dice(n, seed + 42) * Math.PI, 2.5 + 3 * stage.dice(n, seed + 43)];
    const [dx, dy] = [Math.cos(turn) * long, Math.sin(turn) * long * 0.8];
    if (at > 0.62 + 0.03 * n) stage.line([from.x, from.y], [from.x + dx, from.y + dy], dimmed(look.frame, 0.12), { glyph: Math.abs(dy) < 0.38 * long ? '=' : leanOf(dx, dy) }); // prettier-ignore
  }
  if (aged) return shell(stage, plan, stone, seed);
  pieces(drawn, time, seconds, seed);
  dust(stage, plan, time, seconds, seed);
}

/** Pieces that a wall throws out as it comes down. */
const PIECES = 26;
/** They leap out in arcs, and lie where they have rolled to. */
function pieces({ stage, plan, look }: Drawn, time: number, seconds: number, seed: number) {
  for (let n = 0; n < PIECES; n++) {
    const [own, far] = [stage.dice(n, seed + 71), stage.dice(n, seed + 72)];
    const since = time - seconds * (0.4 + 0.3 * own);
    if (since < 0) continue;
    const flight = 0.6 + 0.6 * far;
    const share = Math.min(1, since / flight);
    const from = roundAt(plan, ((n + own) / PIECES) * plan.round, 0);
    const out = plan.reach * (0.25 + 0.6 * far) * share;
    const high = plan.reach * 0.5 * share * (1 - share) * 2;
    const [x, y] = [from.x + from.nx * out, from.y + from.ny * out * 0.8 - high];
    const ink = dimmed(n & 1 ? look.sunny : look.wall, share < 1 ? 0.05 : 0.45);
    stage.mark(x, y, share < 1 ? '#' : '%o&,'[n & 3]!, ink);
    if (share < 1) stage.mark(x - from.nx * stage.wide * 1.5, y + stage.tall * 0.5, "'", dimmed(ink, 0.4)); // prettier-ignore
  }
}

/** The cloud that rolls out along the ground from where it came down, hangs there and settles. */
function dust(stage: Stage, plan: Footprint, time: number, seconds: number, seed: number) {
  const puffs: Puff[] = [];
  const count = 18;
  const size = clamp(plan.reach * 0.3, stage.wide * 4, 12);
  // Its front runs ahead all the way round, low and soon thin.
  const front = 22;
  for (let n = 0; n < front; n++) {
    const own = stage.dice(n, seed + 53);
    const age = time - seconds * (0.46 + 0.1 * own);
    if (age <= 0 || age > 6) continue;
    const from = roundAt(plan, ((n + own) / front) * plan.round, 0);
    const rolls = 1 - Math.exp(-age * 0.8);
    const out = plan.reach * (0.95 + 0.4 * own) * rolls;
    // Away from its middle, so it goes round the corners too.
    const [dx, dy] = [from.x - plan.x, from.y - plan.y];
    const far = Math.hypot(dx, dy) || 1;
    puffs.push({
      x: from.x + (from.nx * 0.4 + (dx / far) * 0.6) * out,
      y: from.y + (from.ny * 0.4 + (dy / far) * 0.6) * out * 0.85,
      r: size * (0.35 + 0.5 * rolls),
      thin: 0.05 + 0.95 * ease(0.7, 3.4 + 1.6 * own, age),
      own: 60 + n,
    });
  }
  for (let n = 0; n < count; n++) {
    const [own, far] = [stage.dice(n, seed + 51), stage.dice(n, seed + 52)];
    const age = time - seconds * (0.34 + 0.34 * own);
    if (age <= 0 || age > 10) continue;
    const rolls = 1 - Math.exp(-age * 0.9);
    const from = roundAt(plan, ((n + own) / count) * plan.round, -plan.deep * 0.6 * far);
    puffs.push({
      x: from.x + from.nx * plan.reach * (0.25 + 0.55 * far) * rolls + age * 0.4,
      y: from.y + from.ny * plan.reach * (0.25 + 0.45 * far) * rolls - age * 0.35,
      r: size * (0.45 + 0.75 * rolls) * (0.8 + 0.5 * own),
      thin: 0.08 + 0.92 * ease(0.8 + own, 5.5 + 3 * far, age),
      own: n,
    });
  }
  // Long after, a breath of it still comes off the heap.
  for (let n = 0; n < 3 && time > seconds + 3; n++) {
    const turn = time / 7 + n / 3;
    const [share, own] = [turn % 1, stage.dice(Math.floor(turn), seed + 60 + n)];
    const from = roundAt(plan, own * plan.round, -plan.deep * 0.5);
    puffs.push({
      x: from.x + share * 7,
      y: from.y - share * 4,
      r: size * (0.3 + 0.5 * share),
      thin: 0.55 + 0.45 * Math.abs(2 * share - 1),
      own: 40 + n,
    });
  }
  billow(stage, puffs, DUST, { tag: seed });
}

/** Bare ground where the map has a building, and the wall that shows below it. */
function cleared(stage: Stage, ring: readonly HistoryPosition[]) {
  const plan = footprint(stage, ring, stage.tall * 4);
  for (let i = 0; i < plan.cols * plan.rows; i++) {
    // The wall lies to the lower right of it.
    const above = i - 2 * plan.cols - 3;
    if (plan.inside[i]! < -stage.tall * 1.2 && (above < 0 || plan.inside[above]! < 0)) continue;
    const [col, row] = [plan.left + (i % plan.cols), plan.top + Math.floor(i / plan.cols)];
    const grain = stage.grain(col, row, 71);
    stage.set(col, row, BARE[Math.floor(grain * BARE.length)]!, dimmed(SOIL, 0.62 + 0.2 * stage.dice(col & 63, row & 63))); // prettier-ignore
  }
}
const BARE = '  .  ,. :  . ,  . "  ';

export const building: Act<'building'> = (stage, act, time, seed) => {
  if (act.clears) cleared(stage, act.clears);
  const look = LOOKS[act.look];
  const margin = Math.max(8, stage.tall * 4);
  const plan = footprint(stage, act.ring, margin);
  if (!stage.sees(plan.x, plan.y, plan.reach + margin)) return;
  const drawn = { stage, plan, act, look };
  if (act.does === 'rises') rises(drawn, time, act.seconds ?? RISES, seed);
  else if (act.does === 'falls') falls(drawn, time, act.seconds ?? FALLS, seed);
  // Long after it fell.
  else if (act.does === 'ruined' && plan.reach < TOWER * stage.wide)
    stump(stage, plan, look.wall, seed);
  else if (act.does === 'ruined') falls(drawn, time + FALLEN, FALLS, seed);
  else standing(drawn);
  if (act.stair) stair(stage, ...stage.spot(act.stair));
};
