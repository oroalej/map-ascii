'use client';

import type { TideConfig, TideNow } from '@atlas/shared';
import { useId } from 'react';
import { useSmallScreen } from '@/lib/screen';
import { menuControls } from '@/state/menu';
import { useAtlasInstance } from '@/state/store';
import { useTide } from '@/state/weather';
import { goToWater, useAtRiver } from './MountainRow';
import styles from './MenuPanel.module.css';

/** What the tide does with the river. */
export const TIDES: Record<TideNow, string> = {
  rising: 'The tide is coming in, and holds the river up.',
  turned: 'The tide has turned the river round: it runs back up.',
  high: 'High tide. The river runs slowly.',
  falling: 'The tide is going out, and the river runs fast.',
  low: 'Low tide. The river runs down to the sea.',
  washed: 'Rain from the mountain pushes the tide back out.',
};

/** The river that the tide turns: what it does now, the way there, and to turn it. */
export function TideRow({ tide: { river } }: { tide: TideConfig }) {
  const noteId = useId();
  const small = useSmallScreen();
  const tide = useTide();
  const there = useAtRiver(river);
  const off = tide ? (tide === 'washed' ? TIDES.washed : undefined) : 'The river has not loaded.';
  const name = river.name.en!;
  // On phones the menu would cover where the map goes.
  const goThere = () => {
    if (!there) goToWater(river);
    if (small) menuControls.hide();
  };
  return (
    <div role="group" className={styles.setting} aria-label={name} aria-describedby={noteId}>
      <span className={styles.label} aria-hidden="true">
        {name}
      </span>
      <div className={styles.options}>
        <button
          type="button"
          className={styles.action}
          title="Fly to where boats are tied by the bank"
          onClick={() => {
            goToWater(river);
            if (small) menuControls.hide();
          }}
        >
          See the boats
        </button>
        <button
          type="button"
          className={styles.action}
          aria-disabled={off !== undefined}
          title={off ?? 'Turn the current round, and the boats and water hyacinths with it'}
          onClick={() => {
            if (off) return;
            goThere();
            useAtlasInstance.getState().atlas?.turnTide();
          }}
        >
          Turn the tide
        </button>
        <p id={noteId} className={`${styles.note} ${styles.steady}`}>
          {tide ? TIDES[tide] : 'The tide comes this far up the river.'}
        </p>
      </div>
    </div>
  );
}
