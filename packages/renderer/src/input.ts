/**
 * Pointer, wheel, and keyboard input on the canvas → camera intents. Listens on the canvas only;
 * the renderer never touches the rest of the DOM.
 */

type Point = { x: number; y: number };

/** What a press does while it is not yet known to be a tap, a drag or a hold. */
export type Press = {
  /** It has stayed put for `HOLD.showMs`. */
  waits: () => void;
  /** It has for `HOLD.ms`: what it takes hold of, if anything. */
  holds: () => Grip | undefined;
  /** It is over, or was something else. Not after `holds` gave a grip. */
  over: () => void;
};
/** What a hold has a grip of. */
export type Grip = {
  /**
   * With it the pointer is the grip's, and nothing pans. Without it a drag lets go, and pans: also
   * once it is gone, as the grip was lost before the pointer let go.
   */
  move?: (point: [number, number]) => void;
  /** `broken`: by a second finger, Esc or the browser, and not by letting go. */
  end: (broken: boolean) => void;
};
/** A quick drag: from where to where on the canvas, CSS px, and how fast at best, CSS px a ms. */
export type Flick = { from: [number, number]; to: [number, number]; speed: number };

export type InputIntents = {
  /** Move the map content by (dx, dy) CSS pixels; `pinch`: as the middle of a zoom does. */
  pan: (dx: number, dy: number, pinch?: boolean) => void;
  /** Change zoom by `delta` around `anchor`, the offset from the canvas center in CSS pixels. */
  zoom: (delta: number, anchor: [number, number]) => void;
  /** The mouse is over (x, y) CSS pixels from the canvas's top left, or has left (null). */
  hover: (point: [number, number] | null) => void;
  /** The same at every moment, also while it presses or drags. A finger takes it away. */
  mouse?: (point: [number, number] | null) => void;
  /** New idle mouse activity, distinct from pointerdown clearing hover. */
  pointerActivity?: (left: boolean) => void;
  /**
   * A click or tap at (x, y): a press and release that barely moved. `true`: it was for something that
   * is now over, and the next one is no second tap. `clicked`: when that was by its own clock, ms, however
   * late the page gets round to it.
   */
  tap: (point: [number, number], pointerType: string, clicked?: number) => unknown;
  /** Whether a quick second tap here is one more tap, as on someone being poked, and not a zoom. */
  poking?: (point: [number, number], pointerType: string) => boolean;
  /** Enter, for whoever has no pointer: whether it was for the map. */
  enter?: () => boolean;
  /** One pointer went down: what may come of it if it stays put, if anything. */
  press?: (point: [number, number], pointerType: string) => Press | undefined;
  /** A quick, long drag was let go. It has panned the map like any other. */
  flick?: (flick: Flick) => void;
};

/** A press that moves less than this (CSS px) and ends within `TAP_MS` is a tap. */
export const TAP_SLOP = 5;
const TAP_MS = 500;
/** A second tap this soon and close to the first zooms in instead. */
const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP = 20;

/** A press that stays put this long is a hold, ms, and from when on that shows; a finger trembles more. */
export const HOLD = { ms: TAP_MS, showMs: 200, slop: { mouse: TAP_SLOP, touch: 10 } } as const;
const holdSlop = (pointerType: string) =>
  pointerType === 'mouse' ? HOLD.slop.mouse : HOLD.slop.touch;
/**
 * A drag is a flick when it goes far enough, in views (their shorter side), and was fast enough just
 * before it was let go: over any `stretchMs` of its last `recentMs`, in CSS px a ms and views a second.
 * Not at the very end, where a hand with a mouse brakes.
 */
const FLICK = { reach: 0.2, speed: 1.2, views: 1, stretchMs: 80, recentMs: 300 } as const;
/** Where a drag began, and then its last `recentMs`. */
type Trail = (Point & { time: number })[];
const track = (trail: Trail, at: Trail[number]) => {
  while (trail.length > 1 && at.time - trail[1]!.time > FLICK.recentMs) trail.splice(1, 1);
  trail.push(at);
};

/** The flick a drag along `trail` was, on a canvas whose shorter side is `across` CSS px. */
export function flicked(trail: Readonly<Trail>, across: number): Flick | undefined {
  const from = trail[0],
    to = trail.at(-1);
  if (!from || !to || Math.hypot(to.x - from.x, to.y - from.y) < FLICK.reach * across) return;
  const recent = trail.filter(({ time }) => to.time - time <= FLICK.recentMs);
  let speed = 0;
  for (const [i, a] of recent.entries()) {
    const b = recent.find((p, j) => j > i && p.time - a.time >= FLICK.stretchMs) ?? to;
    const ms = Math.max(FLICK.stretchMs, b.time - a.time);
    speed = Math.max(speed, Math.hypot(b.x - a.x, b.y - a.y) / ms);
  }
  if (speed < Math.max(FLICK.speed, (FLICK.views * across) / 1000)) return;
  return { from: [from.x, from.y], to: [to.x, to.y], speed };
}

/** Whether a press was a tap: short, and barely moved. */
export const isTap = (moved: number, ms: number) => moved < TAP_SLOP && ms < TAP_MS;

/** Zoom change per wheel pixel, and the cap per event (a mouse notch is ~100 px). */
const WHEEL_ZOOM_PER_PIXEL = 1 / 300;
const WHEEL_MAX = 1;
const KEY_PAN = 100;

export function attachInput(canvas: HTMLCanvasElement, intents: InputIntents): () => void {
  const pointers = new Map<number, Point>();
  /** The current press, while only one pointer is down. */
  let press:
    | (Point & {
        id: number;
        type: string;
        time: number;
        moved: number;
        /** What may come of it if it stays put, and what it holds. */
        on?: Press;
        grip?: Grip;
        timer?: ReturnType<typeof setTimeout>;
        trail: Trail;
      })
    | null = null;
  let lastType = 'mouse';
  let lastTap: { x: number; y: number; time: number } | null = null;

  const local = (e: { clientX: number; clientY: number }): Point => {
    const rect = canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  };
  const fromCenter = (p: Point): [number, number] => {
    const rect = canvas.getBoundingClientRect();
    return [p.x - rect.width / 2, p.y - rect.height / 2];
  };
  /** Midpoint and spread of the active pointers. */
  const gesture = () => {
    const ps = [...pointers.values()];
    const mid = {
      x: ps.reduce((s, p) => s + p.x, 0) / ps.length,
      y: ps.reduce((s, p) => s + p.y, 0) / ps.length,
    };
    const [a, b] = ps;
    const spread = a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    return { mid, spread };
  };

  /** The press is no hold, or no longer one. */
  const settle = (broken: boolean) => {
    if (!press) return;
    clearTimeout(press.timer);
    const { on, grip } = press;
    press.on = press.grip = undefined;
    if (grip) grip.end(broken);
    else on?.over();
  };
  const forget = (id: number) => {
    pointers.delete(id);
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
  };
  const begin = ({ x, y }: Point, { pointerId, pointerType, timeStamp }: PointerEvent) => {
    const at = { x, y, time: timeStamp };
    const own: NonNullable<typeof press> = { ...at, id: pointerId, type: pointerType, moved: 0, trail: [at] }; // prettier-ignore
    press = own;
    own.on = intents.press?.([x, y], pointerType);
    if (!own.on) return;
    own.timer = setTimeout(() => {
      own.on?.waits();
      own.timer = setTimeout(() => {
        own.grip = own.on?.holds();
        own.on = undefined;
        // What it holds counts from where the finger is by now.
        if (own.grip) Object.assign(own, pointers.get(pointerId), { moved: 0 });
      }, HOLD.ms - HOLD.showMs);
    }, HOLD.showMs);
  };

  const onPointerDown = (e: PointerEvent) => {
    lastType = e.pointerType;
    if (lastType !== 'mouse') intents.mouse?.(null);
    // Only the main mouse button drags; the map never tilts or rotates (SPEC.md §3).
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    intents.hover(null);
    canvas.setPointerCapture(e.pointerId);
    const p = local(e);
    settle(true);
    press = null;
    pointers.set(e.pointerId, p);
    if (pointers.size === 1) begin(p, e);
  };

  const onPointerMove = (e: PointerEvent) => {
    // The button was let go where no one told the canvas.
    if (e.pointerType === 'mouse' && e.buttons === 0 && pointers.has(e.pointerId)) onPointerUp(e);
    const p = local(e);
    if (e.pointerType === 'mouse') intents.mouse?.([p.x, p.y]);
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse' && pointers.size === 0) {
        intents.pointerActivity?.(false);
        intents.hover([p.x, p.y]);
      }
      return;
    }
    const before = gesture();
    pointers.set(e.pointerId, p);
    if (press?.id === e.pointerId) {
      press.moved = Math.max(press.moved, Math.hypot(p.x - press.x, p.y - press.y));
      if (press.grip?.move) {
        press.grip.move([p.x, p.y]);
        return;
      }
      if (press.moved >= holdSlop(press.type)) settle(false);
      else if (press.grip) return;
      track(press.trail, { ...p, time: e.timeStamp });
    }
    const after = gesture();
    const [dx, dy] = [after.mid.x - before.mid.x, after.mid.y - before.mid.y];
    // A finger at rest sends moves too, as it presses harder or softer.
    if (dx || dy) intents.pan(dx, dy, pointers.size > 1);
    if (pointers.size === 2 && before.spread > 0 && after.spread > 0) {
      intents.zoom(Math.log2(after.spread / before.spread), fromCenter(after.mid));
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    forget(e.pointerId);
    if (press?.id !== e.pointerId) return;
    const { x, y, time, moved, grip, trail } = press;
    const up = e.type === 'pointerup';
    // By the events' own clocks: a busy page may have run the timers late or early.
    const tapped = up && isTap(moved, e.timeStamp - time);
    settle(!up || tapped);
    press = null;
    if (tapped) {
      const double =
        lastTap &&
        e.timeStamp - lastTap.time < DOUBLE_TAP_MS &&
        Math.hypot(x - lastTap.x, y - lastTap.y) < DOUBLE_TAP_SLOP &&
        !intents.poking?.([x, y], e.pointerType);
      if (double) {
        lastTap = null;
        intents.zoom(1, fromCenter({ x, y }));
      } else {
        const over = intents.tap([x, y], e.pointerType, e.timeStamp) === true;
        lastTap = over ? null : { x, y, time: e.timeStamp };
      }
    } else if (up && !grip && intents.flick) {
      track(trail, { ...local(e), time: e.timeStamp });
      const flick = flicked(trail, Math.min(canvas.clientWidth, canvas.clientHeight));
      if (flick) intents.flick(flick);
    }
  };

  const onPointerLeave = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') intents.mouse?.(null);
    if (e.pointerType === 'mouse' && pointers.size === 0) {
      intents.pointerActivity?.(true);
      intents.hover(null);
    }
  };

  /** Touch screens open the browser's menu for a hold. A mouse's takes the pointer from its press. */
  const onContextMenu = (e: Event) => {
    if (lastType !== 'mouse') return e.preventDefault();
    if (!press) return;
    settle(true);
    forget(press.id);
    press = null;
  };

  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    if (!press?.grip) settle(false);
    const pixels =
      e.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? e.deltaY * 40
        : e.deltaMode === WheelEvent.DOM_DELTA_PAGE
          ? e.deltaY * 800
          : e.deltaY;
    const delta = Math.max(-WHEEL_MAX, Math.min(WHEEL_MAX, -pixels * WHEEL_ZOOM_PER_PIXEL));
    intents.zoom(delta, fromCenter(local(e)));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === 'Escape' && press?.grip) {
      e.preventDefault();
      settle(true);
      press = null;
      return;
    }
    if (e.key === 'Enter') {
      if (!e.repeat && intents.enter?.()) e.preventDefault();
      return;
    }
    const actions: Record<string, () => void> = {
      '+': () => intents.zoom(1, [0, 0]),
      '=': () => intents.zoom(1, [0, 0]),
      '-': () => intents.zoom(-1, [0, 0]),
      ArrowUp: () => intents.pan(0, KEY_PAN),
      ArrowDown: () => intents.pan(0, -KEY_PAN),
      ArrowLeft: () => intents.pan(KEY_PAN, 0),
      ArrowRight: () => intents.pan(-KEY_PAN, 0),
    };
    const action = actions[e.key];
    if (!action) return;
    e.preventDefault();
    action();
  };

  canvas.addEventListener('pointerdown', onPointerDown);
  canvas.addEventListener('pointermove', onPointerMove);
  canvas.addEventListener('pointerup', onPointerUp);
  canvas.addEventListener('pointercancel', onPointerUp);
  canvas.addEventListener('pointerleave', onPointerLeave);
  canvas.addEventListener('contextmenu', onContextMenu);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  canvas.addEventListener('keydown', onKeyDown);
  return () => {
    settle(true);
    canvas.removeEventListener('pointerdown', onPointerDown);
    canvas.removeEventListener('pointermove', onPointerMove);
    canvas.removeEventListener('pointerup', onPointerUp);
    canvas.removeEventListener('pointercancel', onPointerUp);
    canvas.removeEventListener('pointerleave', onPointerLeave);
    canvas.removeEventListener('contextmenu', onContextMenu);
    canvas.removeEventListener('wheel', onWheel);
    canvas.removeEventListener('keydown', onKeyDown);
  };
}
