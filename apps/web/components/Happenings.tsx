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
  {
    id: 'lightning',
    label: 'Lightning',
    title: 'Then click a roof, a tree or a power pole, and lightning strikes it (simulated)',
    moves: true,
  },
  {
    id: 'rain',
    label: 'Rain',
    title: 'Then click a place to park a rain cloud over it, and the cloud to send it off',
    moves: true,
  },
  {
    id: 'accident',
    label: 'Accident',
    title: 'Then click a street, and two cars bump into each other there (simulated)',
    moves: true,
  },
  {
    id: 'repair',
    label: 'Road repair',
    title: 'Then click a street, and a crew comes to lay new asphalt there',
    moves: true,
  },
  {
    id: 'train',
    label: 'Train',
    title: 'Then click the railway, and a train comes by',
    moves: true,
  },
  {
    id: 'garbage',
    label: 'Garbage truck',
    title: 'Then click a street, and the garbage truck comes ringing its bell',
    moves: true,
  },
  {
    id: 'letout',
    label: 'Let out',
    title: 'Then click a school or a church, and everyone comes out',
    moves: true,
  },
  {
    id: 'farm',
    label: 'Farm work',
    title: 'Then click a rice field, and it goes on from water to planting to harvest',
    moves: true,
  },
  {
    id: 'vendor',
    label: 'Vendor',
    title: 'Then click a street, and a vendor comes by: taho in the morning, balut at night',
    moves: true,
  },
  {
    id: 'kites',
    label: 'Kites',
    title: 'Then click an open field, and children come to fly kites',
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
      ? 'Only Brownout works while your system asks for reduced motion.'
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
