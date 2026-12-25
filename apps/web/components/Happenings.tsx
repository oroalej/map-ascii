'use client';

import type { Atlas } from '@atlas/renderer';
import { HAPPENING_ZOOM } from '@atlas/shared';
import { useEffect, useId, useState, useSyncExternalStore } from 'react';
import { useReducedMotion } from '@/lib/motion';
import { useSmallScreen } from '@/lib/screen';
import { useLifeStore } from '@/state/life';
import { menuControls } from '@/state/menu';
import { useAtlasInstance, useAtlasStore } from '@/state/store';
import { BrownoutToggle } from './BrownoutToggle';
import { MenuSection } from './MenuControls';
import styles from './MenuPanel.module.css';

/** Something that the visitor can have happen near the middle of the view, one at a time. */
type Happening = {
  /** What its button says, and while it goes on. */
  label: string;
  going: string;
  title: string;
  /** Why it did not happen after all: the map found no place for it. */
  none: string;
  /** What tells that it began or is over, or that nothing came of it. */
  change: 'firechange';
  goesOn: (atlas: Atlas) => boolean;
  /** False where it can't be just now. */
  start: (atlas: Atlas) => boolean;
};
const HAPPENINGS: readonly Happening[] = [
  {
    label: 'House fire',
    going: 'Burning',
    title: 'A house near the middle of the view catches fire, and fire trucks come (simulated)',
    none: 'No small house near the middle of the view. Move to one, or zoom out a little.',
    change: 'firechange',
    goesOn: (atlas) => atlas.isBurning(),
    start: (atlas) => atlas.startFire(),
  },
];
/** For how long the map may leave them without an answer, and how long a note about it stays, ms. */
const WAITS = 10_000,
  STAYS = 8000;

/** One button, and what came of it if nothing did. */
function HappeningButton({ of, why }: { of: Happening; why: string | undefined }) {
  const { label, going, title, none, change, goesOn, start } = of;
  const atlas = useAtlasInstance((s) => s.atlas);
  const small = useSmallScreen();
  const [asked, setAsked] = useState(false);
  const [note, setNote] = useState<string>();
  const on = useSyncExternalStore(
    (changed) => atlas?.on(change, changed) ?? (() => {}),
    () => !!atlas && goesOn(atlas),
    () => false,
  );

  useEffect(() => {
    if (!asked || !atlas) return;
    const answered = () => {
      setAsked(false);
      if (!goesOn(atlas)) setNote(none);
      // On a phone the menu covers what they asked to see.
      else if (small) menuControls.hide();
    };
    const off = atlas.on(change, answered);
    const timer = window.setTimeout(answered, WAITS);
    return () => {
      off();
      window.clearTimeout(timer);
    };
  }, [asked, atlas, change, goesOn, none, small]);
  useEffect(() => {
    if (!note) return;
    const timer = window.setTimeout(() => setNote(undefined), STAYS);
    return () => window.clearTimeout(timer);
  }, [note]);

  const ask = () => {
    if (!atlas || on) return;
    const starts = start(atlas);
    setAsked(starts);
    setNote(starts ? undefined : 'Not just now. Try again in a moment.');
  };
  return (
    <>
      <button
        type="button"
        className={styles.action}
        disabled={!!why}
        // Not `disabled`, which would drop the focus of whoever just pressed it.
        aria-disabled={on || undefined}
        title={why ?? title}
        onClick={ask}
      >
        {on ? going : label}
      </button>
      <div role="status" className={note && !on ? styles.note : undefined}>
        {on ? undefined : note}
      </div>
    </>
  );
}

/** What the visitor can have happen in today's city (SPEC.md §4 "House fires", and a brownout). */
export function Happenings() {
  const noteId = useId();
  const reduced = useReducedMotion();
  const life = useLifeStore((s) => s.enabled);
  const near = useAtlasStore((s) => (s.camera?.zoom ?? 0) >= HAPPENING_ZOOM);
  const why = reduced
    ? 'Off while your system asks for reduced motion.'
    : !life
      ? 'Turn Life on first.'
      : near
        ? undefined
        : 'Zoom in to a street for a house fire.';
  return (
    <MenuSection title="Make something happen">
      <div
        role="group"
        className={styles.options}
        aria-label="Make something happen"
        aria-describedby={why && noteId}
      >
        <BrownoutToggle describedBy={reduced || !life ? noteId : undefined} />
        {HAPPENINGS.map((of) => (
          <HappeningButton key={of.label} of={of} why={why} />
        ))}
        {why && (
          <p id={noteId} className={styles.note}>
            {why}
          </p>
        )}
      </div>
    </MenuSection>
  );
}
