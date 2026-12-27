/**
 * Lays a frame out: everybody in it, and what goes over and under them, in the order that decides who
 * is on top.
 */
import { TINY } from '../../characters';
import type { CellTargets, GL } from '../../gpu';
import { CellBit } from '../../life/config';
import { PUFF_KINDS, PUFF_STRIDE } from '../../life/exhaust';
import { FLOOD } from '../../life/flood';
import { isAloft, parasolsOn } from '../../life/pointed';
import type { VisibleAgent } from '../../life/simulate';
import type { DrawingFrame } from '../frame';
import { GLIDES } from '../glide';
import { layTrails } from '../spray';
import type { Stand } from '../stand';
import { stepAside } from './aside';
import { held, pxOf } from './facing';
import { LAID, LAMPED } from './figures';
import { forget, wash } from './known';
import { layOne } from './lay';
import { inLight } from './lights';
import { again, count, clearTaken, OVER_ALL, startOver } from './list';
import { isKite, isPut } from './looks';
import { Pen } from './pen';
import { HEIGHT, type Sheet } from './sheet';
import { plume, smoke, SMOKES } from './smoke';
import { mark } from './stamp';
import { bracket, inHand, isCarried, stars, touched } from './visitor';

/**
 * The characters of vehicles drawn anew in a frame, at most. While the map zooms the rest keep the
 * size they had, or wait a frame, so no frame has to draw a whole street of them.
 */
const FRESH = 4000;

const afoot = (agent: VisibleAgent) => !['vehicle', 'boat', 'train'].includes(agent.kind);

/**
 * Lays the frame's agents out in characters into `list`, those who glide between the ground's own if
 * `gliding`. Returns whether all of them are as they should be, or some have to wait for the next
 * frame.
 */
export function layOut(
  gl: GL,
  sheet: Sheet,
  targets: CellTargets,
  frame: DrawingFrame,
  gliding: boolean,
  poles: boolean,
  stand?: Stand,
) {
  const { slots, box, puffs = [] } = frame;
  // The tail of the sheet is for what a frame can still add; then it starts over.
  let fresh = FRESH;
  if (sheet.next.y > HEIGHT * 0.75) {
    sheet.slots.clear();
    sheet.raised.clear();
    sheet.next = { x: 0, y: 0, tallest: 0 };
    fresh = Infinity;
  }
  startOver();
  const parasols = parasolsOn(targets);
  parasols.clear();
  const pen = new Pen(gl, sheet, frame, gliding, poles, parasols, fresh, stand);
  const { time, wide, size, metersPerPx, lng0, lat0, origin, east, south } = pen;
  clearTaken(slots);
  forget();
  if (time && frame.flooded) {
    wash.begin(time, {
      degrees: [1 / (east * metersPerPx), 1 / (south * metersPerPx)],
      cell: [box[0] * metersPerPx, box[1] * metersPerPx],
    });
    // First, so that whatever goes, stands or floats there is over them.
    pen.glides = gliding && GLIDES.touches;
    pen.below = true;
    const { flooded } = frame;
    wash.each((glyph, lng, lat, color) => {
      // It runs up no shore, and over no kerb that is out of the water.
      const deep = flooded(lng, lat);
      if (deep <= 0) return;
      pen.flags = deep > FLOOD.kerb ? LAID.flood : CellBit.vehicle;
      pen.anchor = undefined;
      mark(pen, glyph, ...pxOf(pen, lng, lat), color);
    });
    pen.glides = pen.below = false;
  } else wash.clear();
  // Always in the same order, or who gives way to whom would change as the map pans. One with its
  // beacon on gives way to nobody.
  frame.agents
    .filter((agent) => isPut(agent) && wide <= TINY.parked)
    .sort((a, b) => +!!b.beacon - +!!a.beacon || (a.inspectionId ?? 0) - (b.inspectionId ?? 0))
    .forEach((agent) => layOne(pen, agent));
  // Those who stand up are all painted once more anyway (draw.ts).
  if (!stand) again(count, slots);
  for (const agent of frame.agents)
    if (
      !isPut(agent) &&
      !isAloft(agent) &&
      (wide <= TINY.foot || agent.event || !afoot(agent)) &&
      !isCarried(pen, agent) &&
      (agent.staged || !frame.staged?.(agent))
    )
      layOne(pen, agent);

  // Nothing from here on belongs to the one before it.
  pen.owner = -1;
  pen.who = undefined;
  if (time && frame.weather.waterFeatures) {
    // It lies on the ground, under everybody, and beside the road where a puddle was thrown there.
    pen.long = 0;
    pen.body = pen.glides = pen.followed = false;
    pen.below = pen.flat = pen.standing = true;
    pen.flags = CellBit.vehicle | CellBit.person | held(pen, 'traffic');
    layTrails(frame, { lng: lng0, lat: lat0, x: origin[0], y: origin[1], east, south }, (...drop) =>
      mark(pen, ...drop),
    );
    pen.below = pen.flat = pen.standing = false;
  }

  pen.body = pen.standing = pen.followed = false;
  pen.glides = gliding && GLIDES.vehicles;
  pen.tied = OVER_ALL;
  for (const [as, drop] of pen.flung) {
    [pen.flags, pen.anchor] = [as, undefined];
    mark(pen, ...drop);
  }
  pen.tied = undefined;
  pen.glides = false;
  // The smoke of what is close enough to have a tailpipe, and of fires in the fields.
  for (let at = 0; at + PUFF_STRIDE <= puffs.length; at += PUFF_STRIDE) {
    if (size > LAMPED && puffs[at] !== -1) continue;
    const look = puffs[at + 4]!;
    const [fresh, thin] = SMOKES[look % PUFF_KINDS.length]!;
    smoke(
      pen,
      ...pxOf(pen, puffs[at + 1]!, puffs[at + 2]!),
      puffs[at + 3]!,
      fresh,
      thin,
      look >= PUFF_KINDS.length,
    );
  }

  // Over the whole train, which is laid out by now.
  if (time && size <= LAMPED)
    for (const agent of frame.agents)
      if (agent.vehicle === 'locomotive' && agent.speed !== undefined) plume(pen, agent);

  // Whoever was laid out last may be dizzy.
  pen.spin = 0;
  const { followed: leader } = frame;
  if (leader && leader.kind !== 'bird' && !isCarried(pen, leader)) bracket(pen, leader);
  touched(pen, false);
  // Under the birds: some take off right where the leaves fall.
  touched(pen, true);
  for (const agent of frame.agents)
    if (isAloft(agent)) {
      if (wide <= TINY.foot || !isKite(agent)) layOne(pen, agent);
    } else if (agent.dizzy && !isCarried(pen, agent)) stars(pen, agent);
  if (leader?.kind === 'bird') bracket(pen, leader);
  touched(pen, true, true);
  if (frame.carried) inHand(pen, frame.carried);
  if (frame.light && frame.light.strength >= 0.5) inLight(pen, frame.light);
  if (gliding) stepAside(box, time);
  return !pen.late;
}
