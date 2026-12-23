'use client';

import type { PlaySteer } from '@atlas/renderer';
import { useEffect, useEffectEvent, useRef, type PointerEvent } from 'react';
import { padSteer } from '@/lib/play-pad';
import styles from './PlayPad.module.css';

/** The finger on the pad, and the pad's middle and radius in px, as they were when it landed. */
type Thumb = { id: number; x: number; y: number; radius: number };

/** A round pad to steer with a thumb (SPEC.md §3 "Playing"), for screens without keys. */
export function PlayPad({
  label,
  by,
  steer,
}: {
  label: string;
  by: PlaySteer['by'];
  steer: (steer: PlaySteer | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const thumb = useRef<Thumb | null>(null);

  const push = (next: PlaySteer | null) => {
    // Straight to the element: a push comes with every frame, and is nothing to render for.
    const pad = ref.current;
    pad?.style.setProperty('--x', String(next?.x ?? 0));
    pad?.style.setProperty('--y', String(next?.y ?? 0));
    pad?.toggleAttribute('data-fast', next?.fast ?? false);
    steer(next);
  };
  const follow = (e: PointerEvent) => {
    const at = thumb.current;
    if (at?.id === e.pointerId) push(padSteer(e.clientX - at.x, e.clientY - at.y, at.radius, by));
  };
  const release = (e: PointerEvent) => {
    if (thumb.current?.id !== e.pointerId) return;
    thumb.current = null;
    push(null);
  };

  // The pad can go away under the thumb: for the facts sheet, or when the playing ends.
  const letGo = useEffectEvent(() => {
    if (thumb.current) steer(null);
  });
  useEffect(() => () => letGo(), []);

  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      className={styles.pad}
      data-speech-obstacle
      onPointerDown={(e) => {
        if (thumb.current || e.button !== 0) return;
        // The focus stays where it is.
        e.preventDefault();
        const { left, top, width } = e.currentTarget.getBoundingClientRect();
        const radius = width / 2;
        thumb.current = { id: e.pointerId, x: left + radius, y: top + radius, radius };
        e.currentTarget.setPointerCapture(e.pointerId);
        follow(e);
      }}
      onPointerMove={follow}
      onPointerUp={release}
      onPointerCancel={release}
      onLostPointerCapture={release}
    >
      <span className={styles.marks} aria-hidden="true">
        <span>^</span>
        <span>&lt;</span>
        <span>&gt;</span>
        <span>v</span>
      </span>
      <span className={styles.knob} aria-hidden="true">
        o
      </span>
    </div>
  );
}
