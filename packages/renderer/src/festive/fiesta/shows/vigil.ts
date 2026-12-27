/** People who walk with candles round an image they carry: on the evenings of a novena, or at dawn. */
import { bearerAt, burden, spanOf } from '../../../scenes/andas';
import { flame, isGone, isMark, person, roomOf } from '../../../scenes/people';
import { ease, On } from '../../../scenes/stage';
import { brolly, goer, sheet, yields } from '../../shelter';
import { umbrellasOf } from '../../weather';
import { along, type Shows } from './kit';

/** How fast they walk, m/s; how far apart two are beside and behind each other, m; how many carry. */
const PACE = 0.55,
  BESIDE = 2.6,
  BEHIND = 2.4,
  CARRY = 6;
/** How fast the light goes from one candle to the next after a click, m/s, and how long it stays, s. */
const GOES = 16,
  STAYS = 7;

/** How many stay away from it in the rain, and in a storm: a vow is kept. */
const HOME = { rain: 0.1, storm: 0.3 } as const;

export const vigil: Shows = (stage, show, { frame, since, at, walked }) => {
  const { night, weather } = frame;
  const { cover, gale } = weather;
  let umbrellas = 0;
  const { path, count = 60 } = show;
  const lead = walked * PACE;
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
      if (yields(n, 174, HOME.rain * cover + HOME.storm * gale)) continue;
      const who = n % 5 ? 'pilgrim' : 'nun';
      const walks = stage.beat(2.4, stage.dice(n, 123)) & 3;
      if (yields(n, 131, umbrellasOf(0.8, weather))) {
        // Its light stays under the umbrella, comes through it, and shows at the edge of it.
        stage.glow(px, py, 2.8, 0xffa040, 0.75);
        brolly(stage, 1800 + n, px, py, night, 0, 0xffb050, `vigil${n}`);
        if (n % 3) flame(stage, n, Math.floor(px / stage.wide) + (isMark(stage) ? -1 : 2), Math.floor(py / stage.tall)); // prettier-ignore
        umbrellas++;
      } else if (cover > stage.dice(n, 175)) {
        // A hand is held round the flame, or it is out.
        goer(stage, who, 1800 + n, px, py, angle, { walks }, frame, 0);
        if (n & 1) flame(stage, n, Math.floor(px / stage.wide) + 1, Math.floor(py / stage.tall));
      } else person(stage, who, 1800 + n, px, py, angle, { with: 'candle', walks });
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
    burden(stage, 'image', image.x, image.y, image.angle, false, 'vigil');
    for (let n = 0; n < CARRY; n++)
      person(stage, 'mourner', 1990 + n, ...bearerAt(stage, 'image', [n, CARRY], image), image.angle, { walks: stage.beat(2.4) & 3, bare: true }); // prettier-ignore
    // White canvas on four poles over the image, lit from below.
    if (cover > 0.4)
      sheet(stage, { x: image.x, y: image.y, cos: Math.cos(image.angle), sin: Math.sin(image.angle) }, [2.2, 1.5], 0, frame, { ink: 0xe8e4d8, lamp: 0xffc850 }); // prettier-ignore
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
    umbrellas,
  };
};
