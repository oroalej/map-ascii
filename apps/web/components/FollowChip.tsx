'use client';

import { useEffect, useRef } from 'react';
import { useSmallScreen } from '@/lib/screen';
import { useAtlasInstance } from '@/state/store';
import { useUiStore } from '@/state/ui';
import { useChipLift } from './useChipLift';
import styles from './FollowChip.module.css';

const LOST_NOTICE_MS = 4000;

/** Who the camera rides along with, and a button to stop; briefly, that they went out of sight. */
export function FollowChip() {
  const following = useUiStore((s) => s.following);
  const factsVisible = useUiStore((s) => s.factsVisible);
  const small = useSmallScreen();

  useEffect(() => {
    if (!following?.lost) return;
    const timer = window.setTimeout(() => useUiStore.setState({ following: null }), LOST_NOTICE_MS);
    return () => window.clearTimeout(timer);
  }, [following]);

  // On phones the facts sheet takes the bottom of the screen.
  if (!following || (small && factsVisible)) return null;
  return <Chip label={following.label} lost={following.lost ?? false} />;
}

function Chip({ label, lost }: { label: string; lost: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useChipLift(ref);

  return (
    <div ref={ref} className={`${styles.place} ${styles.chip}`} data-speech-obstacle>
      <p className={styles.text} role="status">
        {lost ? `${label.replace(/ \(simulated\)$/, '')} went out of sight` : `Following: ${label}`}
      </p>
      {!lost && <StopButton />}
    </div>
  );
}

function StopButton() {
  const atlas = useAtlasInstance((s) => s.atlas);
  const focused = useRef(false);
  // However the ride ends, the keyboard goes back to the map rather than nowhere.
  useEffect(
    () => () => {
      if (focused.current)
        document
          .querySelector<HTMLCanvasElement>('canvas[tabindex="0"]')
          ?.focus({ preventScroll: true });
    },
    [],
  );
  return (
    <button
      type="button"
      className={styles.button}
      title="Stop following (dragging the map or Esc also stops)"
      onFocus={() => (focused.current = true)}
      onBlur={(e) => {
        // Going away with the button isn't leaving it.
        if (e.currentTarget.isConnected) focused.current = false;
      }}
      onClick={(e) => {
        // Safari doesn't focus a clicked button.
        e.currentTarget.focus();
        atlas?.stopFollowing();
      }}
    >
      Stop
    </button>
  );
}
