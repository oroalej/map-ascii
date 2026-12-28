'use client';

import type { Tool, ToolChange, ToolSaid } from '@atlas/renderer';
import { localMetricProjection } from '@atlas/shared';
import { useEffect } from 'react';
import { useMouse } from '@/lib/screen';
import { useLifeStore, type Jump } from '@/state/life';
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
  lightning: {
    how: 'a roof, a tree or a power pole to have lightning strike it (simulated).',
    none: 'Lightning goes for what is tall. Try a roof, a tree or a power pole.',
    full: 'Too many flashes there already. Try again in a moment.',
    soon: 'Lightning comes as soon as nothing else flashes there.',
    dims: 'The map is dimmed for the legend. Clear its Focus first, then click again.',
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
  letout: {
    how: 'a school or a church, and everyone comes out.',
    comes: 'The bell rings, and everyone comes out{off}.',
    none: 'Nobody to let out there. Try a school or a church.',
  },
  farm: {
    how: 'a rice field to move it on to its next work.',
    none: 'No rice grows there. Try a rice field.',
    wet: 'The rice is in. The farmers burn the straw once it is dry.',
    storm: 'The field moves on, but in this storm the farmers stay home.',
  },
  vendor: {
    how: 'a street, and a vendor comes by.',
    comes: 'A vendor is on the way to the marked spot{off}.',
    here: 'The vendor is there and calls. Whoever lives there comes out to buy.',
    lost: 'The vendor could not get there. Try another street.',
    none: 'No room there for a vendor. Try a street with houses.',
    full: 'That is as many vendors as there can be. Wait until one has left.',
    storm: 'Nobody sells anything in this storm.',
  },
  kites: {
    how: 'an open field, and children come to fly kites.',
    comes: 'Children come running to the marked spot{off} with a kite.',
    here: 'The children are there. Up goes the kite.',
    lost: 'The children have gone home again. Try another field.',
    none: 'No open field there. Try a large lawn, or rice fields after the harvest.',
    full: 'That is as many kites as there can be. Wait until some have gone home.',
    storm: 'Nobody flies a kite in this weather. Wait until it is dry.',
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
/** And where the code for it didn't come. */
const LOADED = 'That did not load. Try again in a moment.';
/** For how long it says that something comes, s: by then that is there. Some say so themselves. */
const LASTS: Partial<Record<Tool, number>> = {
  accident: 25,
  repair: 25,
  train: 40,
  letout: 20,
  farm: 45,
};
/** What a click has the farmers do. */
const WORK: Partial<Record<NonNullable<ToolChange['of']>, string>> = {
  water: 'Water comes in, and soon the field is soaked.',
  plow: 'Time to plow. A farmer comes with a carabao.',
  plant: 'Planting time. The planters walk in.',
  green: 'The rice stands green. A farmer comes to weed it.',
  gold: 'The rice is ripe, and the birds know it.',
  harvest: 'Harvest time. The reapers walk in.',
  burn: 'The rice is in, and the farmers burn the straw.',
};
const SLOW = 180;
/** And that one is there, or got lost, s. */
const CAME = 20;
/** Why the map shows another moment than before, for as long as it does. */
const JUMPS: Partial<Record<Tool, (when: string, of: ToolChange['of'], off: string) => string>> = {
  farm: (when) => `Morning on the farm: ${when}`,
  kites: (when) => `Kites by day: ${when}`,
  letout: (when, of, off) => `${of === 'church' ? 'Church' : 'School'} is out${off}: ${when}`,
};
const DAY = new Intl.DateTimeFormat('en', {
  ...{ weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' },
});
const HOUR = new Intl.DateTimeFormat('en', {
  ...{ hour: 'numeric', minute: '2-digit', timeZone: 'UTC' },
});
/** The day, if it is another one, and the hour. */
const whenOf = ({ day, minutes }: Jump) =>
  [
    ...(day === undefined ? [] : [DAY.format(day * 86_400_000)]),
    HOUR.format(minutes * 60_000),
  ].join(', ');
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
  const { on, said, place, of, cloud } = useToolStore();
  const jump = useLifeStore((s) => s.jump);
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
  const off = place ? offFrom(place) : '',
    jumped = jump && JUMPS[on]?.(whenOf(jump), of, off);
  const why =
    // Why it is another day says enough about who comes out.
    (on === 'letout' && said === 'comes' ? jumped : undefined) ??
    (said && more[said]?.replace('{off}', off)) ??
    (on === 'farm' && said === 'comes' && of ? WORK[of] : undefined) ??
    jumped ??
    (said === 'looks' ? LOOKS : said === 'loaded' ? LOADED : undefined);
  return (
    <MapNote
      text={why ?? `${mouse ? 'Click' : 'Tap'} ${how}`}
      spoken={why ? undefined : 'Enter on the map does it in the middle of the view.'}
      escapes
      onStop={() => atlas?.setTool(null)}
    />
  );
}
