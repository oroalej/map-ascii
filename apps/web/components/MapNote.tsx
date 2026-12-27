'use client';

import { useRef } from 'react';
import { mapCanvas, useFocusReturn } from '@/lib/focus';
import { useMouse } from '@/lib/screen';
import styles from './MapMenu.module.css';
import panel from './MenuPanel.module.css';

/**
 * What clicks on the map do just now that they don't do otherwise, under the menu's buttons or in the
 * menu, and if it has an end the way out of it. `escapes`: Esc is another one.
 */
export function MapNote({
  text,
  spoken,
  onStop,
  escapes = false,
}: {
  text: string;
  /** What only a screen reader says after it. */
  spoken?: string | undefined;
  onStop?: (() => void) | undefined;
  escapes?: boolean;
}) {
  const mouse = useMouse();
  const ref = useRef<HTMLDivElement>(null);
  useFocusReturn(ref, mapCanvas);
  return (
    <div className={styles.status} ref={ref}>
      <p role="status">
        {text}
        {spoken && <span className={panel.visuallyHidden}> {spoken}</span>}
      </p>
      {onStop && (
        <button
          type="button"
          className={styles.button}
          aria-keyshortcuts={escapes ? 'Escape' : undefined}
          onClick={onStop}
        >
          Stop {escapes && mouse && <kbd aria-hidden="true">Esc</kbd>}
        </button>
      )}
    </div>
  );
}
