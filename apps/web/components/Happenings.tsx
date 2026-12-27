'use client';

import type { Tool } from '@atlas/renderer';
import { useId } from 'react';
import { useReducedMotion } from '@/lib/motion';
import { useSmallScreen } from '@/lib/screen';
import { useLifeStore } from '@/state/life';
import { menuControls } from '@/state/menu';
import { useAtlasInstance } from '@/state/store';
import { useToolStore } from '@/state/tools';
import { tourControls } from '@/state/tour';
import { MenuLine, Toggle } from './MenuControls';
import styles from './MenuPanel.module.css';

/** What a click can set off, and whether it needs a map that moves. */
const TOOLS: readonly { id: Tool; label: string; title: string; moves?: true }[] = [
  {
    id: 'brownout',
    label: 'Brownout',
    title: 'Then click a block to cut its power, and again to bring it back',
  },
  {
    id: 'fire',
    label: 'Fire',
    title: 'Then click a building to set it on fire, and fire trucks come (simulated)',
    moves: true,
  },
];

/**
 * What the visitor can set off in today's city (SPEC.md §4 "Set off"): while one is on, clicks on the map
 * do that and nothing else. It is neither remembered nor in the URL.
 */
export function Happenings() {
  const noteId = useId();
  const atlas = useAtlasInstance((s) => s.atlas);
  const on = useToolStore((s) => s.on);
  const reduced = useReducedMotion();
  const life = useLifeStore((s) => s.enabled);
  const small = useSmallScreen();
  const why = !life
    ? 'Turn Life on first.'
    : reduced
      ? 'No fires while your system asks for reduced motion.'
      : undefined;
  return (
    <MenuLine
      label="Set off"
      role="group"
      aria-label="Set something off with a click"
      aria-describedby={why && noteId}
    >
      <div className={styles.options}>
        {TOOLS.map(({ id, label, title, moves }) => (
          <Toggle
            key={id}
            label={label}
            on={on === id}
            disabled={!life || (!!moves && reduced)}
            title={title}
            onToggle={() => {
              if (on === id) return atlas?.setTool(null);
              tourControls.grab();
              atlas?.setTool(id);
              // On a phone the open menu lies over what they are to click.
              if (small) menuControls.hide();
            }}
          />
        ))}
        {why && (
          <p id={noteId} className={styles.note}>
            {why}
          </p>
        )}
      </div>
    </MenuLine>
  );
}
