'use client';

import { useProcessionPlayback } from './useProcessionPlayback';
import styles from './MenuPanel.module.css';

/** Plays an event as a time-lapse, once the simulated life it is part of can show. */
export function ProcessionPlayButton({ id, label }: { id: string; label: string }) {
  const { available, play } = useProcessionPlayback();
  return (
    <button
      type="button"
      className={styles.action}
      disabled={!available}
      title="Play it as a time-lapse"
      onClick={() => {
        void play(id);
      }}
    >
      ▶ {label}
    </button>
  );
}
