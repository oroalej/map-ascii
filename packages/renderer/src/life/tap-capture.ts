import { cellAt } from '../grid';
import { unpackGlyph } from '../glyphs/select';
import { folkloreHit } from '../folklore-pass';
import { describeAgent } from './describe';
import { nameHides, pointedAgent } from './pointed';
import { LIFE_AGENT_MASK } from './turn-signals';
import { readLifeSurface, surfaceOf, type LifeSurfaceFrame } from './surface-visibility';
import type { Readback } from '../readback';
import type { FolkloreQuad } from '../folklore-pass';
import type { LifeTap } from './tap';
import { classId } from '../classes';
import { CellBit } from './config';
import { THRONG_MASK_SIDE, THRONG_MASK_WORDS } from './crowd-mask';

export type TapCaptureFrame = LifeSurfaceFrame & {
  generation: number;
  frame: number;
  folklore: readonly FolkloreQuad[];
  crowdMask?: Uint32Array;
};

/**
 * Captures the displayed frame independently of mouse hover and inspection. False when a label
 * takes the tap, so nothing will come of it.
 */
export function captureTap(
  point: readonly [number, number],
  tap: Omit<LifeTap, 'id' | 'agent' | 'folklore'>,
  f: TapCaptureFrame,
  readback: Pick<Readback, 'request'>,
  attachment: number,
  /** Whether those in the picture that was clicked are still the ones the map knows. */
  current: () => boolean,
  /** Called once: with nothing if they no longer are, or a read was dropped. */
  done: (tap: Omit<LifeTap, 'id'> | undefined) => void,
  /** Whether that picture is still there to be read, for what is only asked for after an answer. */
  shown: () => boolean = current,
): boolean {
  // A click doesn't wait for room among the reads: what it pushes out is a hover's or a bubble's,
  // which are asked for again.
  const reads: Pick<Readback, 'size' | 'request'> = {
    size: 0,
    request: (...read) => readback.request(...read),
  };
  if (nameHides(point, f)) return false;
  const folklore = folkloreHit(f.folklore, point, f.dpr);
  if (folklore && folklore.kind !== 'lower-half') {
    done(current() ? { ...tap, folklore: folklore.id } : undefined);
    return true;
  }
  // Whoever is in the pointed cell first, then its crowd and fixtures, then whose drawing is there.
  const own = pointedAgent(point, { ...f, reach: undefined });
  const { col, row, sx, sy } = own;
  const fixture = () => {
    if (!tap.signal && !tap.carnival && !tap.candle) {
      done(current() ? tap : undefined);
      return;
    }
    if (!shown()) return done(undefined);
    readLifeSurface(
      reads,
      attachment,
      surfaceOf(f),
      { col, row, sx, sy, cls: classId('life_person'), flags: CellBit.person, exposeCoarse: true },
      (visible, coarse) => {
        if (visible === undefined || !current()) return done(undefined);
        done(
          visible
            ? tap
            : {
                ...tap,
                signal: undefined,
                carnival: undefined,
                candle: coarse === classId('building_part') ? tap.candle : undefined,
              },
        );
      },
    );
  };
  let pointed = own;
  if (!own.agent || !describeAgent(own.agent)) {
    const [x, y] = cellAt(point, f.dpr, f.grid);
    const mx = Math.floor((x - col) * THRONG_MASK_SIDE);
    const my = Math.floor((y - row) * THRONG_MASK_SIDE);
    const bit = my * THRONG_MASK_SIDE + mx;
    const word = f.crowdMask?.[(row * f.targets.cols + col) * THRONG_MASK_WORDS + (bit >> 5)];
    // Snapshot the displayed mask bit before the mutable raster is packed again.
    const crowd =
      !f.hidden?.(point) &&
      col >= 0 &&
      col < f.targets.cols &&
      row >= 0 &&
      row < f.targets.rows &&
      word !== undefined &&
      (word & (1 << (bit & 31))) !== 0;
    if (crowd) {
      readLifeSurface(
        reads,
        attachment,
        surfaceOf(f),
        { col, row, sx, sy, cls: classId('life_person'), flags: CellBit.person },
        (visible) => {
          if (visible === undefined || !current()) return done(undefined);
          if (visible) done({ ...tap, crowd: true });
          else fixture();
        },
      );
      return true;
    }
    if (!own.agent && !tap.signal && !tap.carnival && !tap.candle) pointed = pointedAgent(point, f);
  }
  const { agent } = pointed;
  if (!agent || !describeAgent(agent)) {
    fixture();
    return true;
  }
  const offset = (pointed.row * f.targets.cols + pointed.col) * 4;
  readLifeSurface(
    reads,
    attachment,
    surfaceOf(f),
    {
      col: pointed.col,
      row: pointed.row,
      sx: pointed.sx,
      sy: pointed.sy,
      cls: unpackGlyph(f.life[offset]!, f.life[offset + 1]!).cls,
      flags: f.life[offset + 2]! & LIFE_AGENT_MASK,
    },
    (visible) => {
      if (visible === undefined || !current()) return done(undefined);
      if (visible) done({ ...tap, agent: f.agents.indexOf(agent) });
      else fixture();
    },
  );
  return true;
}
