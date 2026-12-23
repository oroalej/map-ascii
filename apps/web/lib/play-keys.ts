import type { PlayKind, PlaySteer } from '@atlas/renderer';
import { spacePresses, typingInField } from './dom';

type Way = 'up' | 'down' | 'left' | 'right';

/**
 * Arrows by what they mean, so that a number pad's work too; letters by where they are, so that
 * they lie together on every keyboard layout.
 */
const WAYS: Partial<Record<string, Way>> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
  KeyW: 'up',
  KeyS: 'down',
  KeyA: 'left',
  KeyD: 'right',
};

/** What the arrow keys move or scroll while it has the focus. */
const ARROWS_USED =
  'input[type="range"], input[type="radio"], [role="slider"], [role="tablist"], [role="region"][tabindex="0"]';

const focusWithin = (selector: string) => Boolean(document.activeElement?.closest(selector));

/** Whether a key already does something where the focus is. Fields and dialogs use them all. */
const keyTaken = (key: string) =>
  typingInField() ||
  focusWithin('[role="dialog"], dialog') ||
  (key === ' ' ? spacePresses() : key.startsWith('Arrow') && focusWithin(ARROWS_USED));

/**
 * The keys of whoever the visitor is (SPEC.md §3 "Playing"): arrows or WASD to move, Shift to be
 * faster, Space to act, Escape to stop. They work wherever the focus is, except where the keys
 * already do something. This hears them before the map, a tour and the timeline do, and keeps
 * what it uses from them.
 */
export function attachPlayKeys({
  kind,
  steer,
  act,
  stop,
}: {
  kind: PlayKind;
  steer: (steer: PlaySteer) => void;
  act: () => void;
  stop: () => void;
}): () => void {
  /** The movement keys that are down, by where they are: what a key means can change meanwhile. */
  const held = new Map<string, Way>();
  let shift = false;
  let last: PlaySteer = { x: 0, y: 0, by: kind === 'car' ? 'wheel' : 'aim', fast: false };

  const report = () => {
    const ways = new Set(held.values());
    const x = Number(ways.has('right')) - Number(ways.has('left'));
    const y = Number(ways.has('up')) - Number(ways.has('down'));
    // A wheel and a pedal are apart; a direction is one thing, as long whichever way it points.
    const length = last.by === 'aim' ? Math.hypot(x, y) || 1 : 1;
    const next = { ...last, x: x / length, y: y / length, fast: shift && (x !== 0 || y !== 0) };
    if (next.x === last.x && next.y === last.y && next.fast === last.fast) return;
    last = next;
    steer(next);
  };
  const release = () => {
    held.clear();
    shift = false;
    report();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // macOS never tells of a key let go while Command is down.
    if (e.key === 'Meta') release();
    if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    shift = e.shiftKey || e.key === 'Shift';
    const way = WAYS[e.key] ?? WAYS[e.code];
    if ((way || e.key === ' ') && !keyTaken(e.key)) {
      e.preventDefault();
      e.stopPropagation();
      // A repeat is of a press that was let go since, or was meant for something else.
      if (!e.repeat) {
        if (way) held.set(e.code || e.key, way);
        else act();
      }
    }
    report();
  };
  // Only once the components have heard it, so that an open list or panel closes first.
  const onEscape = (e: KeyboardEvent) => {
    if (e.key !== 'Escape' || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
    if (keyTaken(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!e.repeat) stop();
  };
  // Wherever the focus is by now, and with whatever else is down.
  const onKeyUp = (e: KeyboardEvent) => {
    shift = e.shiftKey;
    if (held.delete(e.code || e.key)) {
      e.preventDefault();
      e.stopPropagation();
    }
    report();
  };
  const onVisibility = () => {
    if (document.hidden) release();
  };

  window.addEventListener('keydown', onKeyDown, true);
  document.addEventListener('keydown', onEscape);
  window.addEventListener('keyup', onKeyUp, true);
  window.addEventListener('blur', release);
  // Its menu takes the keys, and the page never hears of one let go meanwhile.
  window.addEventListener('contextmenu', release);
  window.addEventListener('pagehide', release);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('keydown', onKeyDown, true);
    document.removeEventListener('keydown', onEscape);
    window.removeEventListener('keyup', onKeyUp, true);
    window.removeEventListener('blur', release);
    window.removeEventListener('contextmenu', release);
    window.removeEventListener('pagehide', release);
    document.removeEventListener('visibilitychange', onVisibility);
    release();
  };
}
