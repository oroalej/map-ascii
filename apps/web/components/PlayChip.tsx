'use client';

import type { PlayKind } from '@atlas/renderer';
import { mapCanvas } from '@/lib/focus';
import chip from './FollowChip.module.css';
import styles from './PlayChip.module.css';

type Words = { doing: string; keys: string; action: string; title: string };

const WORDS: Record<PlayKind, Words> = {
  person: {
    doing: 'You are walking',
    keys: 'Arrows or WASD: up to walk, down to step back, left and right to turn. Shift to run, Space to wave',
    action: 'Wave',
    title: 'Wave at the people near you (Space)',
  },
  car: {
    doing: 'You are driving',
    keys: 'Arrows or WASD: up for gas, down to brake and reverse, left and right to turn. Shift for speed, Space to honk',
    action: 'Honk',
    title: 'Honk at whoever is in the way (Space)',
  },
  bird: {
    doing: 'You are flying',
    keys: 'Arrows or WASD: up to fly on, down to slow down, left and right to turn. Shift for speed, Space to land',
    action: 'Land',
    title: 'Come down right here (Space)',
  },
};
const SITTING: Words = {
  doing: 'You are sitting',
  keys: 'Arrows, WASD or Space to take off',
  action: 'Take off',
  title: 'Fly on (Space)',
};

/** Who the visitor is (SPEC.md §3 "Playing"), how to move, what else they can do, and Stop. */
export function PlayChip({
  kind,
  perched,
  touch,
  act,
  stop,
}: {
  kind: PlayKind;
  perched: boolean;
  /** Fingers rather than keys: the action is a bigger button above the chip. */
  touch: boolean;
  act: () => void;
  stop: () => void;
}) {
  const words = kind === 'bird' && perched ? SITTING : WORDS[kind];
  return (
    <div className={`${chip.chip} ${styles.chip}`} data-touch={touch} data-speech-obstacle>
      <div className={styles.words}>
        <p className={chip.text} role="status">
          {words.doing}
        </p>
        {!touch && <p className={styles.keys}>{words.keys}</p>}
      </div>
      <button
        type="button"
        className={`${chip.button} ${styles.action}`}
        title={words.title}
        data-speech-obstacle
        // On the press, since browsers make no click of a second finger while the first is on the
        // pad. A click without one comes from the keyboard or a screen reader.
        onPointerDown={(e) => {
          if (e.button === 0) act();
        }}
        onClick={(e) => {
          if (e.detail === 0) act();
        }}
      >
        {words.action}
      </button>
      <button
        type="button"
        className={chip.button}
        title="Stop playing (Esc also stops)"
        onClick={() => {
          stop();
          mapCanvas()?.focus({ preventScroll: true });
        }}
      >
        Stop
      </button>
    </div>
  );
}
