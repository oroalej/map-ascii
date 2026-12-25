/**
 * Where creeks pour into a river (SPEC.md §4 "Water"): once the rain has filled one, a brown fan opens
 * from its mouth, keeps to that bank and is pulled down the river, wider and thinner, with an edge that
 * curls, until it is lost in the water; up the river while the tide has turned that. It lingers for a
 * minute or two after the creek has dropped. The mud from the mountain (silt/) lies in the same
 * texture, so whatever draws the water knows of both (life/river-look.ts `muddyGlsl`).
 */
import { METERS_PER_DEGREE } from '@atlas/shared';
import type { DrawingFrame } from '../drawings/frame';
import { createTexture, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { ramp } from '../life/sky';
import { clamp, lerp } from '../math';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { inside } from '../wildlife/plane';
import type { LngLat } from '../wildlife/scene';
import type { LngLatBounds } from '../life/procession';
import type { Creek, LaidCreeks } from './creeks';
import { streakVertex } from './current';
import { fanFragment } from './fan-shader';
import { slotOf, Strips } from './strips';
import { WAYS, type Step, type Way } from './ways';

export const FANS = {
  /** How far from a river's bank a creek may end on the map and still run into it, m. */
  mouth: 14,
  /** How far down the river a fan reaches, m, in slow water and in fast, and how fast that is, m/s. */
  long: [80, 220],
  fast: [0.2, 1.6],
  /** From how high a creek stands on it brings mud, to where it brings all it can, 0-1. */
  brings: [0.08, 0.6],
  /** How fast it opens, of the river's own pace, and at least, m/s; how fast it darkens and clears, s. */
  opens: [1.4, 1.2],
  darkens: 8,
  clears: 110,
  /** Slower than this it doesn't turn round, m/s. */
  turns: 0.05,
} as const;

/** A creek's mouth: on which side of the river it lies, 1 for its right, and what lies in the water there. */
export type Fan = {
  creek: Creek;
  way: Way;
  at: number;
  side: 1 | -1;
  /** Whether it goes down the river, and by which places. */
  down: boolean;
  path: readonly { step: Step; gone: number }[];
  /** How far it has opened, m, and how much mud is in it, 0-1. */
  front: number;
  strong: number;
};

const between = (a: LngLat, b: LngLat) =>
  Math.hypot((a[0] - b[0]) * Math.cos((a[1] * Math.PI) / 180), a[1] - b[1]) * METERS_PER_DEGREE;

/** The step of the rivers' ways that is beside a place, and how far to the right of it that is, m. */
function besideOf(ways: readonly Way[], [lng, lat]: LngLat) {
  const perLng = METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180);
  let found: { way: Way; at: number; off: number } | undefined,
    least: number = WAYS.step;
  for (const way of ways)
    way.steps.forEach(({ at, east, south, left, right }, i) => {
      const [x, y] = [(lng - at[0]) * perLng, (at[1] - lat) * METERS_PER_DEGREE];
      const along = Math.abs(x * east + y * south),
        off = y * east - x * south;
      if (along >= least || off > right + FANS.mouth || -off > left + FANS.mouth) return;
      least = along;
      found = { way, at: i, off };
    });
  return found;
}

/**
 * Where on the rivers' ways a creek runs into one, if it does. The map draws most creeks on to the
 * middle of the river, or past it: the bank is the one that it comes over.
 */
export function mouthOf(ways: readonly Way[], { steps }: Pick<Creek, 'steps'>) {
  let mouth: Pick<Fan, 'way' | 'at' | 'side'> | undefined;
  for (let i = steps.length - 1; i >= 0; i--) {
    const beside = besideOf(ways, steps[i]!.at);
    if (!beside) break;
    const { way, at, off } = beside;
    mouth = { way, at, side: off < 0 ? -1 : 1 };
    if (off > way.steps[at]!.right || -off > way.steps[at]!.left) break;
  }
  return mouth;
}

/** The places of a river from one on, down it or up, over the edges of tiles, for so many m. */
export function pathOf(ways: readonly Way[], from: Way, at: number, down: boolean, long: number) {
  const path: { step: Step; gone: number }[] = [];
  let [way, i, gone] = [from, at, 0];
  while (path.length < 256) {
    const step = way.steps[i];
    if (!step) {
      const end = path.at(-1)!.step.at;
      const next = ways.find((other) => other !== way && between((down ? other.steps[0] : other.steps.at(-1))!.at, end) < WAYS.joins); // prettier-ignore
      if (!next) break;
      way = next;
      // Its first place is the one that the last had already.
      i = down ? 1 : next.steps.length - 2;
      continue;
    }
    const last = path.at(-1);
    if (last) gone += between(last.step.at, step.at);
    path.push({ step, gone });
    if (gone >= long) break;
    i += down ? 1 : -1;
  }
  return path;
}

/** One that was laid out again: seeds are handed on along a creek, and so are no name. */
const same = (a: Creek, b: Creek) => a.steps[0]!.at.join() === b.steps[0]!.at.join();

type Target = { slots: string; own?: WebGLTexture; framebuffer: WebGLFramebuffer };
/** Goes with the program, and so with the context. */
const targets = new WeakMap<ProgramInfo, Target>();
const strips = new Strips();

export class Fans {
  private fans: Fan[] = [];
  private from: { ways: readonly Way[]; laid: readonly LaidCreeks[] } | undefined;

  /** Those that there is anything of. */
  get all(): readonly Fan[] {
    return this.fans.filter(({ strong }) => strong > 0);
  }

  /**
   * On by `dt` s; `speed` is how fast the river runs where so much of the tide gets, m/s.
   */
  step(
    dt: number,
    creeks: { readonly high: boolean; readonly laid: readonly LaidCreeks[] },
    { ways, done }: { readonly ways: readonly Way[]; readonly done: boolean },
    speed: (share: number) => number,
  ) {
    if (!creeks.high && !this.fans.some(({ strong }) => strong > 0)) return;
    // Not while the rivers are still being laid out, a bit with each frame.
    if (done && (this.from?.ways !== ways || this.from.laid !== creeks.laid)) {
      const old = this.fans;
      this.fans = creeks.laid.flatMap(({ creeks: all }) =>
        all.flatMap((creek): Fan[] => {
          const mouth = mouthOf(ways, creek);
          if (!mouth) return [];
          const had = old.find((fan) => fan.creek === creek || same(fan.creek, creek));
          // One that pours already as the map comes to it has been at it for a while.
          const poured = !had && creek.risen > 0.5;
          const down = had?.down ?? speed(mouth.way.steps[mouth.at]!.share) >= 0;
          const path = pathOf(ways, mouth.way, mouth.at, down, FANS.long[1]);
          return [{ creek, ...mouth, down, path, front: had?.front ?? (poured ? FANS.long[1] : 0), strong: had?.strong ?? Number(poured) }]; // prettier-ignore
        }),
      );
      this.from = { ways, laid: creeks.laid };
    }
    for (const fan of this.fans) {
      const brings = ramp(fan.creek.risen, ...FANS.brings);
      const pace = speed(fan.way.steps[fan.at]!.share);
      fan.strong += clamp(brings - fan.strong, -dt / FANS.clears, dt / FANS.darkens);
      if (!fan.strong) {
        fan.front = 0;
        continue;
      }
      if (Math.abs(pace) > FANS.turns && pace > 0 !== fan.down) {
        fan.down = pace > 0;
        fan.path = pathOf(ways, fan.way, fan.at, fan.down, FANS.long[1]);
        fan.front = 0;
      }
      const long = lerp(...FANS.long, ramp(Math.abs(pace), ...FANS.fast));
      const [faster, least] = FANS.opens;
      fan.front += clamp(long - fan.front, -4 * dt, Math.max(least, faster * Math.abs(pace)) * dt);
    }
  }
  clear() {
    this.fans = [];
    this.from = undefined;
  }

  /**
   * Draws those in view into the mud there is (`DrawingFrame.mud`), or into a texture of its own while
   * there is none; returns whichever has it.
   */
  draw(
    gl: GL,
    programs: Programs,
    frame: DrawingFrame,
    bounds: LngLatBounds,
    mud: WebGLTexture | undefined,
  ): WebGLTexture | undefined {
    if (frame.focused || !this.lay(frame, bounds)) return mud;
    const info = optionalProgram(gl, programs, 'fans', streakVertex, fanFragment);
    if (!info) return mud;
    const { slots, box, metersPerPx } = frame;
    let target = targets.get(info);
    if (!target) targets.set(info, (target = { slots: '', framebuffer: gl.createFramebuffer() }));
    if (!mud && target.slots !== slots.join()) {
      if (target.own) gl.deleteTexture(target.own);
      gl.activeTexture(gl.TEXTURE0);
      target.own = createTexture(gl, gl.RG8, gl.RG, ...slots);
      target.slots = slots.join();
    }
    const into = mud ?? target.own!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, into, 0);
    gl.viewport(0, 0, ...slots);
    if (!mud) gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    strips.draw(gl, programs, info, {
      u_slots: slots,
      u_time: frame.time,
      u_base: frame.base.map((at) => at & 4095),
      u_wide: [box[0] * metersPerPx, box[1] * metersPerPx],
    });
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    return into;
  }

  private lay(frame: DrawingFrame, bounds: LngLatBounds): boolean {
    const [wide, tall] = frame.box.map((px) => px * frame.metersPerPx) as [number, number];
    strips.clear();
    for (const { side, down, path, front, strong, creek } of this.fans) {
      if (!strong || !path.some(({ step }) => inside(bounds, step.at, 60))) continue;
      const turn = down ? 1 : -1;
      const add = ({ at, east, south, left, right }: Step, gone: number, back: number) => {
        const [x, y] = slotOf(frame, at[0], at[1]);
        const [ahead, down_] = [(-turn * back * east) / wide, (-turn * back * south) / tall];
        strips.room(2);
        for (const to of [-1, 1]) {
          const off = to < 0 ? -1.2 * left - 6 : 1.2 * right + 6;
          // How far it is over from the bank that the creek is on, m; and how wide the river is.
          const over = side > 0 ? right - off : left + off;
          strips.point(x - (south * off) / wide + ahead, y + (east * off) / tall + down_, gone - back, over, left + right, turn, front, strong, side, creek.seed); // prettier-ignore
        }
      };
      add(path[0]!.step, 0, 8);
      for (const { step, gone } of path) {
        add(step, gone, 0);
        if (gone > front) break;
      }
      strips.end();
    }
    return strips.all.length > 0;
  }
}
