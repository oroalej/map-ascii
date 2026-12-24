/** People who walk with candles round an image they carry: on the evenings of a novena, or at dawn. */
import { bearerAt, burden, spanOf } from '../../../scenes/andas';
import { flame, isGone, person, roomOf } from '../../../scenes/people';
import { ease, On } from '../../../scenes/stage';
import { along, type Shows } from './kit';

/** How fast they walk, m/s; how far apart two are beside and behind each other, m; how many carry. */
const PACE = 0.55,
  BESIDE = 2.6,
  BEHIND = 2.4,
  CARRY = 6;
/** How fast the light goes from one candle to the next after a click, m/s, and how long it stays, s. */
const GOES = 16,
  STAYS = 7;

export const vigil: Shows = (stage, show, { frame: { time, night }, since, at }) => {
  const { path, count = 60 } = show;
  const lead = time * PACE;
  const route = stage.route(path);
  const place = (gone: number) =>
    route.after(((gone % route.length) + route.length) % route.length);
  const image = place(lead);
  if (!isGone(stage)) {
    const [wide, tall] = roomOf(stage);
    const close = 0.62 * Math.max(wide, tall);
    const behind = Math.max(BEHIND, close),
      beside = Math.max(BESIDE, close) / 2;
    const gap = spanOf(stage, 'image', CARRY, image.angle) / 2 + behind;
    const most = 2 * Math.floor((route.length - 2 * gap) / behind);
    const all = Math.min(count, most);
    // Half of them go before it, and half behind.
    for (let n = 0; n < all; n++) {
      const rank = n >> 2;
      const back = (gap + rank * behind) * (n & 2 ? 1 : -1);
      const { x, y, angle } = place(lead - back + 0.5 * (stage.dice(n, 121) - 0.5));
      const side = (n & 1 ? 1 : -1) * beside + 0.4 * (stage.dice(n, 122) - 0.5);
      const [px, py] = [x - Math.sin(angle) * side, y + Math.cos(angle) * side];
      if (!stage.sees(px, py, 6)) continue;
      person(stage, n % 5 ? 'pilgrim' : 'nun', 1800 + n, px, py, angle, { with: 'candle', walks: stage.beat(2.4, stage.dice(n, 123)) & 3 }); // prettier-ignore
      const late = since - Math.hypot(px - at[0], py - at[1]) / GOES;
      const flares = ease(0, 0.5, late) * (1 - ease(STAYS - 2, STAYS, late));
      if (flares < 0.05) continue;
      stage.glow(px, py, 5.5, 0xffb050, 0.8 * flares);
      const [col, row] = [Math.floor(px / stage.wide), Math.floor(py / stage.tall)];
      for (const [over, down] of [
        [-2, 0],
        [2, 0],
        [0, -1],
        [0, 1],
      ] as const)
        // prettier-ignore
        if (stage.isFree(col + over, row + down)) flame(stage, n * 4 + over, col + over, row + down);
    }
    stage.glow(image.x, image.y, 9, 0xffd090, 0.35 + 0.5 * night);
    burden(stage, 'image', image.x, image.y, image.angle);
    for (let n = 0; n < CARRY; n++)
      person(stage, 'mourner', 1990 + n, ...bearerAt(stage, 'image', [n, CARRY], image), image.angle, { walks: stage.beat(2.4) & 3, bare: true }); // prettier-ignore
  } else if (stage.sees(image.x, image.y, route.length)) {
    // From far off all one sees of them is a line of light.
    const each = stage.wide * 1.5;
    const long = Math.min(route.length, (count / 2) * BEHIND);
    for (let gone = -long / 2; gone < long / 2; gone += each) {
      const { x, y } = place(lead + gone);
      stage.mark(x, y, Math.abs(gone) < each / 2 ? '@' : '*', Math.abs(gone) < each / 2 ? 0xffe0a0 : 0xe09040, On.lit); // prettier-ignore
    }
  }
  return {
    hit: (x, y) => {
      const long = Math.min(route.length / 2, (count / 4) * BEHIND + 6);
      for (let gone = -long; gone < long; gone += 3) {
        const spot = place(lead + gone);
        if (Math.hypot(spot.x - x, spot.y - y) < 4.5 + stage.wide) return true;
      }
      return false;
    },
    heard: along(path, lead),
    others: along(path, lead - 12),
  };
};
