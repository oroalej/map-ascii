/**
 * Flashing light harms some people (WCAG 2.3.1): no place may get brighter more than twice within a
 * second. What sees to that for whatever billows and burns, a character at a time.
 */

/** What a character shows: `glows` if it shines by itself in the dark. */
export type Shows = { glyph: string; color: number; glows: boolean };

/** How much brighter counts as a flash, of all there is; and how bright the city is on average. */
const RISE = 0.1,
  GROUND = 0.05;
/** A place is known for at least so many frames after it showed anything: some seconds. */
const KEEPS = 300;
/** How bright each amount of a color is to the eye, 0-1. */
const LIGHT = Array.from({ length: 256 }, (_, i) =>
  i <= 10 ? i / 255 / 12.92 : ((i / 255 + 0.055) / 1.055) ** 2.4,
);
/** What has no light of its own is as dark as the night. */
const lightOf = ({ glyph, color, glows }: Shows, night: number) =>
  glyph === ' '
    ? 0
    : (0.2126 * LIGHT[(color >> 16) & 255]! +
        0.7152 * LIGHT[(color >> 8) & 255]! +
        0.0722 * LIGHT[color & 255]!) *
      (glows ? 1 : 1 - 0.5 * night);

/** What is known of a place: what it shows, in which frame, and since its last turn how bright or dark it got. */
type Place<Mark> = { put: Mark; frame: number; up: boolean; edge: number; rises: [number, number] };

/**
 * Sees to it that no place gets brighter more than twice within a second (WCAG 2.3.1), whatever flames,
 * smoke and water do there together. Where one would, it stays as it was for that long.
 */
export class Calm<Mark extends Shows = Shows> {
  private readonly places = new Map<number, Place<Mark>>();
  private frame = 0;
  private wide = 1;

  /** The next frame, with characters so wide, m: the places are others when that changes. */
  next(wide: number) {
    if (Math.abs(wide / this.wide - 1) > 0.01) {
      this.places.clear();
      this.wide = wide;
    }
    this.frame++;
    // What has shown nothing for long is forgotten.
    if (this.frame % KEEPS === 0)
      for (const [key, { frame }] of this.places)
        if (frame < this.frame - KEEPS) this.places.delete(key);
  }
  /** What a place may show instead of `put`. */
  keep(key: number, put: Mark, time: number, night: number) {
    let place = this.places.get(key);
    if (!place) {
      place = { put, frame: 0, up: false, edge: 0, rises: [-Infinity, -Infinity] };
      this.places.set(key, place);
    }
    const there = place.frame === this.frame - 1;
    // In between there was only the ground, which nobody can keep from showing.
    if (!there) Object.assign(place, { up: false, edge: Math.min(place.edge, GROUND) });
    const calm = turns(place, lightOf(put, night), time);
    if (calm) place.put = put;
    if (calm || there) place.frame = this.frame;
    return calm || there ? place.put : undefined;
  }
}
/** A place gets so bright; but not if it did so twice within the last second already. */
function turns(place: Place<unknown>, bright: number, time: number): boolean {
  // The clock was set back.
  if (time < place.rises[1]) place.rises = [-Infinity, -Infinity];
  const { up, edge, rises } = place;
  if (up ? bright < edge - RISE : bright <= edge + RISE) {
    place.edge = up ? bright : Math.min(edge, bright);
    place.up = false;
  } else if (up) {
    // It goes on getting brighter, however slowly: that is still the same rise, but it is now.
    if (bright > edge) Object.assign(place, { edge: bright, rises: [rises[0], time] });
  } else {
    if (time - rises[0] <= 1.02) return false;
    Object.assign(place, { up: true, edge: bright, rises: [rises[1], time] });
  }
  return true;
}

type Spot = Shows & { col: number; row: number };
/** All that rises over the map in a frame, one character to a place, and calm together. */
export class Together {
  private readonly spots = new Map<number, Spot>();
  private readonly calm = new Calm<Spot>();
  private idle = true;

  /** `col` and `row` count from one place on the ground, whatever the view. */
  put(col: number, row: number, glyph: string, color: number, glows: boolean) {
    this.spots.set(row * 2 ** 26 + col, { col, row, glyph, color, glows });
  }
  /** Shows what was put since the last time. */
  show(wide: number, time: number, night: number, mark: (spot: Spot) => void) {
    if (!this.spots.size && this.idle) return;
    this.idle = !this.spots.size;
    this.calm.next(wide);
    for (const [key, spot] of this.spots) {
      const kept = this.calm.keep(key, spot, time, night);
      if (kept) mark(kept);
    }
    this.spots.clear();
  }
}
