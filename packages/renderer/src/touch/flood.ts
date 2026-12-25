/**
 * A click on a street under water (life/flood.ts): it splashes and opens rings as on a river, in the
 * flood's own colors, and what it throws up falls back round it. No fish has come up here.
 */
import { FOAM } from '../life/flood';
import { RINGS } from '../life/rings';
import { between, easeOut } from './ink';
import type { Pen, React } from './touches';
import { OPENED, plop, rings } from './water';

/**
 * The drops that are thrown the highest: how many, how far off each comes down, characters, when, s
 * after the click, and how long the ring lasts that it opens there.
 */
const FALLS = { count: 5, far: [3.5, 6], after: [0.3, 0.6], ring: 0.5 } as const;
type Drop = { turn: number; far: number; lands: number };

function fall({ turn, far, lands }: Drop, { age, mark }: Pen) {
  const [across, down] = [Math.cos(turn) * far, (Math.sin(turn) * far) / RINGS.aspect];
  if (age < lands) {
    // It is only seen as it comes away from the middle, or it would be a dot among the first drops.
    const flown = easeOut(age / lands, 1.5);
    if (flown > 0.5) mark("'", across * flown, down * flown, FOAM.crest);
  } else if (age < lands + 0.15) mark('o', across, down, FOAM.crest);
  else if (age < lands + FALLS.ring) {
    mark('(', across - 1, down, FOAM.water);
    mark(')', across + 1, down, FOAM.water);
  }
}

export const slosh: React = ({ at }, { chance }) => {
  const drops = Array.from({ length: FALLS.count }, (_, i): Drop => ({
    turn: (2 * Math.PI * (i + chance(20 + i))) / FALLS.count,
    far: between(FALLS.far, chance(30 + i)),
    lands: between(FALLS.after, chance(40 + i)),
  }));
  return {
    touches: [
      {
        at,
        seconds: OPENED,
        layer: 'flood',
        draw(pen) {
          rings(pen, FOAM.crest);
          for (const drop of drops) fall(drop, pen);
          plop(pen, FOAM.crest);
        },
      },
    ],
    reply: { kind: 'flood' },
  };
};
