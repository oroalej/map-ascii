'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { mapCanvas, useFocusReturn } from '@/lib/focus';
import { useSmallScreen, useTouchScreen } from '@/lib/screen';
import { menuControls } from '@/state/menu';
import { useAtlasStore } from '@/state/store';
import { useUiStore } from '@/state/ui';
import { usePlay } from '@/state/usePlay';
import { PlayChip } from './PlayChip';
import { PlayPad } from './PlayPad';
import { useChipLift } from './useChipLift';
import chip from './FollowChip.module.css';
import styles from './PlayLayer.module.css';

const PAD_LABELS = {
  person: 'Push up to walk, down to step back, to a side to turn',
  car: 'Push up to drive on, down to brake and reverse, to a side to turn into the next street there',
  bird: 'Push up to fly on, down to slow down, to a side to turn',
};

/** Playing as someone in the city (SPEC.md §3 "Playing"): it loads once somebody is chosen. */
export function PlayLayer() {
  const { kind, perched, act, stop, steer } = usePlay();
  const hasMap = useAtlasStore((s) => s.camera !== null);
  const factsVisible = useUiStore((s) => s.factsVisible);
  const small = useSmallScreen();
  const touch = useTouchScreen();

  const timelineOpen = useAtlasStore((s) => s.timelineOpen);

  // The menu, which starts open on wide screens and comes back when the timeline closes, would lie
  // over the pad.
  useEffect(() => {
    if (touch && kind) menuControls.hide();
  }, [touch, kind, timelineOpen]);

  // That someone went out of sight is told in the same place (FollowChip.tsx).
  useEffect(() => useUiStore.setState({ following: null }), []);

  // On phones the facts sheet takes the bottom of the screen.
  if (!kind || !hasMap || (small && factsVisible)) return null;
  return (
    <Bottom touch={touch}>
      {touch && (
        <PlayPad label={PAD_LABELS[kind]} by={kind === 'car' ? 'aim' : 'wheel'} steer={steer} />
      )}
      <PlayChip kind={kind} perched={perched} touch={touch} act={act} stop={stop} />
    </Bottom>
  );
}

function Bottom({ touch, children }: { touch: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useChipLift(ref);
  useFocusReturn(ref, mapCanvas);
  return (
    <div ref={ref} className={`${chip.place} ${styles.layer}`} data-touch={touch}>
      {children}
    </div>
  );
}
