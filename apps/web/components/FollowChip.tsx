'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { chipLift } from '@/lib/follow-chip';
import { useSmallScreen } from '@/lib/screen';
import { useAtlasInstance } from '@/state/store';
import { useTourStore } from '@/state/tour';
import { useUiStore } from '@/state/ui';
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
  const touring = useTourStore((s) => s.active !== null);
  const grabbed = useTourStore((s) => s.active?.run.grabbed ?? false);

  // Sit above the HUD and the tour card wherever they reach the bottom center.
  useLayoutEffect(() => {
    const chip = ref.current;
    if (!chip) return;
    const obstacles = [...document.querySelectorAll('[data-follow-obstacle]')];
    let lift = 0;
    const place = () => {
      const { left, right, top, bottom } = chip.getBoundingClientRect();
      const resting = { left, right, top: top + lift, bottom: bottom + lift };
      lift = chipLift(
        resting,
        obstacles.map((element) => element.getBoundingClientRect()),
      );
      chip.style.setProperty('--follow-lift', `${lift}px`);
    };
    chip.style.setProperty('--follow-lift', '0px');
    place();
    const observer = new ResizeObserver(place);
    for (const element of [chip, ...obstacles]) observer.observe(element);
    window.addEventListener('resize', place);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', place);
    };
  }, [touring, grabbed]);

  return (
    <div ref={ref} className={styles.chip} data-speech-obstacle>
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
