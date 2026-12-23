'use client';

import type { PlayKind } from '@atlas/renderer';
import { useSmallScreen } from '@/lib/screen';
import { menuControls } from '@/state/menu';
import { PLAY_CHOICES, playControls, usePlayBlock, usePlayStore } from '@/state/play';
import { MenuSection, Picks } from './MenuControls';

const CHOICES = ['off', ...PLAY_CHOICES] as const;

const LABELS: Record<PlayKind | 'off', { label: string; title: string }> = {
  off: { label: 'Off', title: 'Look at the city from above' },
  person: { label: 'Person', title: 'Walk around the city, and wave at people' },
  car: { label: 'Car', title: 'Drive around the city' },
  bird: { label: 'Bird', title: 'Fly over the city' },
};

/** Be someone in the city (SPEC.md §3 "Playing"). The rest of it loads with PlayLayer.tsx. */
export function PlayControls() {
  const kind = usePlayStore((s) => s.kind);
  const { all, car } = usePlayBlock();
  const small = useSmallScreen();

  const choose = (next: PlayKind | 'off') => {
    if (next === 'off') {
      playControls.stop();
      return;
    }
    playControls.start(next);
    if (small) menuControls.hide();
  };
  return (
    <MenuSection title="Be a local">
      <Picks
        label="Play as"
        value={kind ?? 'off'}
        options={CHOICES.map((value) => ({
          value,
          ...LABELS[value],
          disabled: value === 'car' && car !== undefined,
        }))}
        disabled={all !== undefined}
        note={all ?? car}
        onChoose={choose}
      />
    </MenuSection>
  );
}
