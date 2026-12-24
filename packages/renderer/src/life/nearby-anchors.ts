import { inTile, PLACE_CODES, PLACE_STRIDE, type LifeGeometry } from './geometry';
import type { MomentAnchor } from './moments';
import { BANK_STRIDE } from './river-level';

export const NEARBY = {
  /** The largest church or school people remark on from beside it, by its radius, m. */
  largest: 40,
  /** A market's stalls and doors around its center, m. */
  market: 30,
  /** Between one point of a river's bank and the next, m: close enough to be near one all along it. */
  bank: 18,
  /** Whoever has said something about the river goes so far before they do again, m. */
  stretch: 120,
} as const;

/** The churches, schools, markets and river banks of a tile that people have something to say about. */
export function nearbyAnchors(
  geo: Pick<LifeGeometry, 'places' | 'markets' | 'banks'>,
  perMeter: number,
  wanted: (kind: MomentAnchor['kind']) => boolean,
): MomentAnchor[] {
  const anchors: MomentAnchor[] = [];
  const add = (anchor: MomentAnchor) => {
    if (inTile(anchor)) anchors.push(anchor);
  };
  const { places, markets, banks } = geo;
  for (let i = 0; i < places.length; i += PLACE_STRIDE) {
    const kind = PLACE_CODES[places[i + 2]!];
    if ((kind !== 'worship' && kind !== 'school') || !wanted(kind)) continue;
    const radius = Math.min(places[i + 3]! / perMeter, NEARBY.largest);
    add({ x: places[i]!, y: places[i + 1]!, source: i / PLACE_STRIDE, kind, radius });
  }
  if (wanted('market'))
    for (let i = 0; i < markets.length; i += 2)
      add({
        x: markets[i]!,
        y: markets[i + 1]!,
        source: -30000 - i,
        kind: 'market',
        radius: NEARBY.market,
      });
  if (banks && wanted('river')) {
    let last: { x: number; y: number } | undefined;
    for (let i = 0; i < banks.length; i += BANK_STRIDE) {
      const [x, y] = [banks[i]!, banks[i + 1]!];
      const begins = banks[i + 7] === 1;
      if (!begins && last && Math.hypot(x - last.x, y - last.y) < NEARBY.bank * perMeter) continue;
      last = { x, y };
      add({ x, y, source: -40000 - i, kind: 'river', stretch: NEARBY.stretch });
    }
  }
  return anchors;
}
