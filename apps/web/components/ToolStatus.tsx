'use client';

import type { Tool, ToolChange, ToolSaid } from '@atlas/renderer';
import { localMetricProjection } from '@atlas/shared';
import { useEffect } from 'react';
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
  rain: {
    how: 'a place to park a rain cloud over it, or a cloud to send it off. Rain puts out fires.',
    full: 'That is as many clouds as there can be. Send one off first.',
  },
  accident: {
    how: 'a street, and two cars bump into each other there (simulated).',
    comes: 'Watch the marked spot{off}. Two cars are about to bump into each other.',
    slow: 'Watch the marked spot{off}. It can take a minute or two until two cars come by.',
    none: 'No street with room for that. Try another one.',
    full: 'There is an accident there already, or as many as there can be.',
  },
  repair: {
    how: 'a street, and a crew comes to lay new asphalt there.',
    comes: 'A crew is on its way to the marked spot{off}.',
    none: 'No street with room for a crew. Try another one.',
    full: 'There is a crew there already, or as many as there can be.',
  },
  train: {
    how: 'the railway, and a train comes by.',
    comes: 'A train is coming.',
    slow: 'Another train is on that track. Yours comes once it has left.',
    none: 'No railway there. Try closer to the tracks.',
  },
  garbage: {
    how: 'a street, and the garbage truck comes ringing its bell.',
    comes: 'The garbage truck is on its way to the marked spot{off}. It can take a few minutes.',
    here: 'The garbage truck is there. It drives on once the bags are in.',
    lost: 'The garbage truck could not get through to that street. Try another one.',
    none: 'No street there that the truck gets to. Try another one.',
    full: 'That is as many garbage trucks as there can be. Wait until one has left.',
  },
};
/** Where it takes a moment to find out whether and where any of them can come. */
const LOOKS = 'Looking for the nearest place with room for that.';
/** For how long it says that something comes, s: by then that is there. Some say so themselves. */
const LASTS: Partial<Record<Tool, number>> = { accident: 25, repair: 25, train: 40 };
const SLOW = 180;
/** And that one is there, or got lost, s. */
const CAME = 20;
/** So near to the click, m, nobody has to be told where it is. */
const BESIDE = 25;
const WAYS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
/** Where that is from the click, if it isn't right there. */
function offFrom({ from, at }: NonNullable<ToolChange['place']>): string {
  const [east, north] = localMetricProjection([...from]).to([...at]),
    far = Math.hypot(east, north);
  if (far < BESIDE) return '';
  const way = WAYS[Math.round(Math.atan2(east, north) / (Math.PI / 4) + 8) % 8];
  return `, ${Math.round(far / 10) * 10} m to the ${way}`;
}

/** What a click on the map sets off now, and the way out of that (SPEC.md §4 "Set off"), or that it sends the rain cloud off. */
export function ToolStatus() {
  const { on, said, place, cloud } = useToolStore();
  const atlas = useAtlasInstance((s) => s.atlas);
  const mouse = useMouse();
  useEffect(() => {
    const came = said === 'here' || said === 'lost',
      lasts = came ? CAME : said === 'slow' ? SLOW : said === 'comes' ? LASTS[on!] : undefined;
    if (!lasts) return;
    const over = () => useToolStore.setState({ said: undefined, place: undefined });
    const timer = setTimeout(over, 1000 * lasts);
    return () => clearTimeout(timer);
  }, [on, said, place]);
  if (!on)
    return cloud ? (
      <MapNote text={`${mouse ? 'Click' : 'Tap'} the map to send the rain cloud away.`} />
    ) : null;
  const { how, ...more } = TEXTS[on];
  const why =
    said === 'looks' ? LOOKS : said && more[said]?.replace('{off}', place ? offFrom(place) : '');
  return (
    <MapNote
      text={why ?? `${mouse ? 'Click' : 'Tap'} ${how}`}
      spoken={why ? undefined : 'Enter on the map does it in the middle of the view.'}
      escapes
      onStop={() => atlas?.setTool(null)}
    />
  );
}
