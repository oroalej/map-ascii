/** Turns that a vehicle has to choose together, as it can't stop between them. */
import { JUNCTION } from '../config';
import { hashString } from '../random';
import { VEHICLES } from '../vehicles';
import type { Mover } from './actors';
import { plannedExit } from './exits';
import { lastVertex } from './lines';
import type { TileLife } from './tile-life';

/**
 * Has a vehicle settle, along with its next exit, the ones after it that it has no room to stop
 * before: whoever goes into the first of two junctions a few meters apart has to know its way out
 * of the second.
 */
export function prepareChain(life: TileLife, m: Mover) {
  if (m.kind !== 'vehicle' || m.junctionRoute?.key || life.junctionIndex.linkedOn(m.line)) return;
  const first = m.junctionRoute?.exits[0] ?? m.routing?.plan?.exit ?? m.next;
  if (first === undefined || first < 0) return;
  const room = (VEHICLES[m.vehicle!].length + JUNCTION.chain) * life.perMeter;
  let shared = m.dir === 1 ? lastVertex(life, m.line) : life.first(m.line),
    left = room,
    exits: number[] | undefined;
  const known = m.junctionRoute?.exits;
  for (let i = 0; i < JUNCTION.chained; i++) {
    const code = exits?.[i] ?? known?.[i] ?? first,
      { line, dir, vertex } = life.directedExit(code, shared);
    shared = dir === 1 ? lastVertex(life, line) : life.first(line);
    left -= dir * (life.along[shared]! - life.along[vertex]!);
    // From here on it can stop and choose again.
    if (left <= 0 || life.junctionIndex.linkedOn(line)) break;
    if (known?.[i + 1] !== undefined) continue;
    const next = futureExit(life, m, i + 1, { line, dir, vertex }, shared);
    exits ??= known ? [...known] : [first];
    if (!next || exits.includes(next.exit)) break;
    exits.push(next.exit);
    // The room starts anew behind a junction.
    if (next.choice) left = room;
  }
  if (exits && exits.length > (known?.length ?? 1)) m.junctionRoute = { key: '', exits };
}

/** Where a vehicle will go at the end of a line that it comes to after `turns` more turns. */
function futureExit(
  life: TileLife,
  m: Mover,
  turns: number,
  { line, dir, vertex: from }: { line: number; dir: 1 | -1; vertex: number },
  vertex: number,
) {
  const future: Mover = {
    ...m,
    line,
    dir,
    from,
    d: 0,
    next: undefined,
    junctionRoute: undefined,
    routing: m.routing && { ...m.routing, turns: m.routing.turns + turns, plan: undefined },
  };
  const options = life.exitOptions(future, vertex);
  if (options.length < 2) return options.length ? { exit: options[0]!, choice: false } : undefined;
  const draw = hashString(`${life.routingSeed}/${m.rank}/${line}/${dir}`) / 0x1_0000_0000;
  return {
    exit:
      plannedExit(life, future, vertex, options)?.exit ??
      options[Math.floor(draw * options.length)]!,
    choice: true,
  };
}
