'use client';

import type { Tool, ToolSaid } from '@atlas/renderer';
import { useMouse } from '@/lib/screen';
import { useAtlasInstance } from '@/state/store';
import { useToolStore } from '@/state/tools';
import { MapNote } from './MapNote';

/** What there is to do, after "Click" or "Tap", and what to say to a click that did nothing. */
const TEXTS: Record<Tool, { how: string } & Partial<Record<ToolSaid, string>>> = {
  brownout: { how: 'a block to cut its power, and again to bring it back.' },
  fire: {
    how: 'a building to set it on fire (simulated).',
    none: 'Nothing there can burn. Try a house.',
    full: 'That is as many fires as there can be. Wait until one is out.',
  },
};

/** What a click on the map sets off now, and the way out of that (SPEC.md §4 "Set off"), or that it sends the rain cloud off. */
export function ToolStatus() {
  const { on, said, cloud } = useToolStore();
  const atlas = useAtlasInstance((s) => s.atlas);
  const mouse = useMouse();
  if (!on)
    return cloud ? (
      <MapNote text={`${mouse ? 'Click' : 'Tap'} the map to send the rain cloud away.`} />
    ) : null;
  const { how, ...more } = TEXTS[on];
  const why = said && more[said];
  return (
    <MapNote
      text={why ?? `${mouse ? 'Click' : 'Tap'} ${how}`}
      spoken={why ? undefined : 'Enter on the map does it in the middle of the view.'}
      escapes
      onStop={() => atlas?.setTool(null)}
    />
  );
}
