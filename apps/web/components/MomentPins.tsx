'use client';

import { useEffect, useRef } from 'react';
import { momentsAt, stopIndex } from '@/lib/timeline';
import { usePlayStore } from '@/state/play';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { timelineControls, useTimelineStore } from '@/state/timeline';
import styles from './MomentPins.module.css';

/**
 * The shown stop's moments as numbers on the map, `[1]`, each at its place. They follow the
 * camera without rendering again. The timeline's list of events is their text alternative, so
 * the keyboard and screen readers skip them.
 */
export function MomentPins() {
  const atlas = useAtlasInstance((s) => s.atlas);
  const canvas = useAtlasInstance((s) => s.canvas);
  const history = useTimelineStore((s) => s.history);
  const index = useAtlasStore((s) => (history ? stopIndex(history.stops, s.year) : 0));
  const selectedId = useAtlasStore((s) => s.selectedId);
  const flying = useTimelineStore((s) => s.flying);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!atlas || !canvas || !history) return;
    const moments = momentsAt(history, index);
    let frame: number | null = null;
    const place = () => {
      frame = null;
      // Playing moves the camera with every frame, but `camerachange` comes only now and then.
      if (usePlayStore.getState().kind !== null) schedule();
      const { left, top, width, height } = canvas.getBoundingClientRect();
      const taken: [number, number][] = [];
      [...(root.current?.children ?? [])].forEach((child, i) => {
        const pin = child as HTMLElement;
        const moment = moments[i];
        if (!moment) return;
        const [across, y] = atlas.project(moment.at);
        let x = across;
        // Two moments at one place stand side by side.
        while (taken.some(([a, b]) => Math.abs(a - x) < PIN_WIDTH && Math.abs(b - y) < PIN_HEIGHT))
          x += PIN_WIDTH;
        taken.push([x, y]);
        pin.hidden = x < 0 || y < 0 || x > width || y > height;
        pin.style.transform = `translate(${left + x}px, ${top + y}px) translate(-50%, -50%)`;
      });
    };
    const schedule = () => {
      frame ??= requestAnimationFrame(place);
    };
    const off = atlas.on('camerachange', schedule);
    const offPlay = usePlayStore.subscribe(schedule);
    window.addEventListener('resize', schedule);
    place();
    return () => {
      if (frame !== null) cancelAnimationFrame(frame);
      off();
      offPlay();
      window.removeEventListener('resize', schedule);
    };
  }, [atlas, canvas, history, index]);

  if (!history) return null;
  return (
    <div ref={root} aria-hidden="true">
      {momentsAt(history, index).map((moment, i) => (
        <button
          key={moment.id}
          type="button"
          tabIndex={-1}
          hidden
          className={styles.pin}
          title={moment.title}
          // Its dialog points at the place, which the number would cover.
          data-open={moment.id === selectedId && !flying}
          data-current={moment.id === selectedId}
          onClick={() => timelineControls.toMoment(moment.id)}
        >
          [{i + 1}]
        </button>
      ))}
    </div>
  );
}

/** The room a pin takes, in px (MomentPins.module.css). */
const PIN_WIDTH = 28;
const PIN_HEIGHT = 18;
