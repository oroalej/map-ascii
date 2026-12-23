import type { Act } from '../act';
import { lighten } from '../sprite';
import { clamp, dimmed, mix, On, type Ink, type Stage } from '../stage';

/** Seconds from one stroke to the next, when nothing else is said, and of a swing on its own. */
const STROKE = 2.2;
/** How far it swings to a side, radians. */
const SWING = 0.5;
/** How high the bell is, in rows of characters: it stands for one far too small to be seen. */
const HIGH = 9;
/** How far a stroke is heard, in columns, and how fast that goes, columns a second. */
const REACH = 34;
const SOUND = 13;

const BRONZE: Ink = 0xe0a03c;
const SHINE: Ink = 0xffe9a8;
const DARK: Ink = 0x8a5418;
const BEAM: Ink = 0xa87848;
const WARM: Ink = 0xffd27a;

/** How far to its sides a bell reaches, `down` 0-1 from its crown to its lip, by its height. */
function halfWide(down: number) {
  if (down < 0.12) return 0.09;
  const shoulder = Math.sqrt(clamp((down - 0.1) / 0.18));
  return 0.27 * shoulder + 0.05 * down + 0.2 * clamp((down - 0.6) / 0.4) ** 1.5;
}

function drawBell(stage: Stage, x: number, y: number, tilt: number, clapper: number) {
  const { wide, tall } = stage;
  // It hangs from its beam, right above the place.
  const high = HIGH * tall;
  const first = Math.floor((y - high - tall) / tall);
  const top = first * tall;
  const middle = Math.floor(x / wide);
  const pivot = (middle + 0.5) * wide;
  const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
  /** Where on the bell a character is: from its middle to its lip, and from its crown down. */
  const placeOf = (col: number, row: number): [number, number] => {
    const [dx, dy] = [(col + 0.5) * wide - pivot, (row + 0.5) * tall - top];
    return [(dx * cos + dy * sin) / high, (dy * cos - dx * sin) / high];
  };
  const within = ([across, down]: [number, number], more = 0) =>
    down > -more && down < 1 + more && Math.abs(across) < halfWide(clamp(down)) + more;
  const margin = (wide * 1.5) / high;
  const reach = Math.ceil((high * 1.1) / wide);
  // The clapper hangs inside; its ball swings below the lip.
  const ball = 1.09 * high;
  const [ballCol, ballRow] = [
    Math.floor((pivot - Math.sin(clapper) * ball) / wide),
    Math.floor((top + Math.cos(clapper) * ball) / tall),
  ];
  for (let row = first; row <= first + HIGH + 2; row++)
    for (let col = middle - reach; col <= middle + reach; col++) {
      const at = placeOf(col, row);
      if (within(at)) {
        const [across, down] = at;
        // 0 where the light falls on it, 1 on the side turned away.
        const side = clamp(0.5 + across / (2 * halfWide(down)));
        const glint = side > 0.16 && side < 0.36 && down > 0.12;
        const lip = down > 0.87;
        const band = down > 0.28 && down < 0.39;
        const color = glint ? SHINE : mix(BRONZE, DARK, clamp(side * 1.5 - 0.5));
        const glyph = lip ? 'M' : band ? 'X' : glint ? '8' : side < 0.72 ? '#' : '%';
        stage.set(col, row, glyph, lip ? mix(color, SHINE, 0.3) : color, On.lit);
      } else if (within(at, margin) || Math.hypot(col - ballCol, (row - ballRow) * 2) < 3)
        stage.clear(col, row, On.lit);
    }
  ['(', '@', ')'].forEach((glyph, i) =>
    stage.set(ballCol + i - 1, ballRow, glyph, i === 1 ? SHINE : BRONZE, On.lit),
  );
  for (let i = -7; i <= 7; i++) {
    stage.set(middle + i, first - 1, Math.abs(i) > 5 ? '#' : '=', BEAM, On.lit);
    stage.clear(middle + i, first - 2, On.lit);
  }
}

/** The sound of a stroke `age` s ago: a ring of light that goes out over the town. */
function drawRing(stage: Stage, x: number, y: number, age: number) {
  const { wide, tall } = stage;
  const out = SOUND * age;
  const left = 1 - out / REACH;
  if (left <= 0 || out < 5) return;
  const radius = out * wide;
  if (!stage.sees(x, y, radius)) return;
  const steps = Math.ceil((radius * 2 * Math.PI) / wide);
  const glyph = left > 0.7 ? 'O' : left > 0.45 ? 'o' : left > 0.2 ? '*' : '.';
  let last = -1;
  for (let i = 0; i < steps; i++) {
    const turn = (i / steps) * 2 * Math.PI;
    const col = Math.floor((x + Math.cos(turn) * radius) / wide),
      row = Math.floor((y + Math.sin(turn) * radius) / tall);
    if (col < 0 || row < 0 || col >= stage.cols || row >= stage.rows) continue;
    if (row * stage.cols + col === last) continue;
    last = row * stage.cols + col;
    lighten(stage, col, row, WARM, 0.5 * left);
    // It breaks up as it dies away.
    if (stage.grain(col, row, 5) > 0.35 + left) continue;
    stage.set(col, row, glyph, dimmed(WARM, 0.75 * (1 - left)), On.lit);
  }
}

export const bells: Act<'bells'> = (stage, { at, every = STROKE }, time) => {
  const [x, y] = stage.spot(at);
  const { wide } = stage;
  if (!stage.sees(x, y, REACH * wide)) return;
  const hang = y - (HIGH / 2 + 1) * stage.tall;
  const strokes = Math.floor(time / every);
  for (let n = Math.max(0, strokes - Math.ceil(REACH / SOUND / every)); n <= strokes; n++)
    drawRing(stage, x, hang, time - n * every);
  const since = time - strokes * every;
  stage.glow(x, hang, 16 * wide, WARM, 0.5 * (1 - clamp(since / 1.4)) + 0.12);
  // Rung without a pause it swings from stroke to stroke; else it comes to rest in between.
  const [turn, rest] =
    every < 3.4 ? [Math.PI / every, 1] : [Math.PI / STROKE, Math.exp(-since / 2)];
  const phase = every < 3.4 ? time * turn : since * turn;
  const tilt = SWING * rest * Math.cos(phase);
  // It strikes the side the bell has swung to, and comes after it on the way back.
  drawBell(stage, x, y, tilt, tilt + 0.34 * rest * Math.cos(phase - 0.6));
};
