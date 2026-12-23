/** Where the part of an event's formation is that is drawn but not simulated, for sound. */
import { localMetricProjection, type ProcessionRoute, type StreetRoute } from '@atlas/shared';
import { formationLayout } from './formation-layout';
import { routePolyline } from './procession';

/** So many people about a place in the formation. */
export type FormationPlace = { lng: number; lat: number; people: number };

/** One place for so much of the formation's length, m, and the people a meter of a crowd holds. */
const EVERY = 40;
const CROWD_PER_M = 1;

const lines = new WeakMap<StreetRoute, ReturnType<typeof lineOf>>();
function lineOf({ route }: StreetRoute) {
  const frame = localMetricProjection(route[0]!);
  return { frame, line: routePolyline(route.map(frame.to)) };
}

/**
 * The contingents of a parade, or the devotees behind a procession's images, `progress` (0-1) into
 * it. Everyone else at an event is an agent (procession-street.ts, procession.ts).
 */
export function formationPlaces(route: ProcessionRoute, progress: number): FormationPlace[] {
  if (route.kind !== 'parade' && route.kind !== 'procession') return [];
  let found = lines.get(route);
  if (!found) lines.set(route, (found = lineOf(route)));
  const { frame, line } = found;
  const { blocks, tail, head } = formationLayout(route);
  const front = head(progress);
  const out: FormationPlace[] = [];
  const add = (back: number, people: number) => {
    const s = front - back;
    if (s < 0 || s > line.along.at(-1)!) return;
    const { x, y } = line.at(s);
    const [lng, lat] = frame.from([x, y]);
    out.push({ lng, lat, people });
  };
  if (route.kind === 'parade')
    for (const { back, length, count } of blocks) {
      const parts = Math.ceil(length / EVERY);
      for (let i = 0; i < parts; i++) add(back + (length * (i + 0.5)) / parts, count / parts);
    }
  else for (let back = EVERY / 2; back < tail; back += EVERY) add(back, EVERY * CROWD_PER_M);
  return out;
}
