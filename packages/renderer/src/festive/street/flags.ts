/** Those who walk ahead of the images with the banners of their parishes, in the street left clear. */
import type { StreetRoute } from '@atlas/shared';
import { formationLayout } from '../../life/formation-layout';
import { ProcessionGlyph } from '../../life/procession-glyphs';
import { On, scaleOf, type Ink, type Stage } from '../../scenes/stage';
import { wayOf } from './way';

/** Each has a banner of one of these, and all are in white. */
const BANNERS: readonly Ink[] = [0xffd84a, 0xffffff, 0x6fa4ff, 0xffd84a, 0xf0525a];
const SHIRT: Ink = 0xf4f0e8,
  HAIR: Ink = 0x86665a;
/** A banner as it ripples behind its pole. */
const RIPPLES = ['=~', '~=', '=-', '~='];

export const isFlag = ({ glyph }: { glyph?: string | undefined }) => glyph === ProcessionGlyph.flag;

export function banners(stage: Stage, route: StreetRoute, progress: number) {
  const layout = formationLayout(route);
  const way = wayOf(route);
  const head = layout.head(progress);
  const size = scaleOf(stage);
  layout.actors.forEach((actor, n) => {
    if (!isFlag(actor)) return;
    const s = head - actor.back;
    if (s < 0 || s > way.length) return;
    const { at } = way.after(s, actor.off);
    const [x, y] = stage.spot([at[0], at[1]]);
    if (!stage.sees(x, y, 4)) return;
    const [col, row] = [Math.floor(x / stage.wide), Math.floor(y / stage.tall)];
    const ink = BANNERS[n % BANNERS.length]!;
    if (size > 2) return stage.set(col, row, n % 2 ? '=' : '~', ink, On.land | On.lit);
    stage.set(col, row, '@', HAIR, On.land);
    stage.set(col - 1, row, '#', SHIRT, On.land);
    const cloth = RIPPLES[(stage.beat(3) + n) & 3]!;
    stage.set(col + 1, row, cloth[0]!, ink, On.land | On.lit);
    stage.set(col + 2, row, cloth[1]!, ink, On.land | On.lit);
  });
}
