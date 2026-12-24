import { lngLatToTile } from '../../raster/tile-space';
import type { LngLatBounds } from '../procession';
import type { TileLife } from '../simulate';

/** The part of a tile that is on screen; all of it before anyone has said. */
export class LotView {
  private rect: { x0: number; y0: number; x1: number; y1: number } | undefined;
  constructor(private readonly life: TileLife) {}

  look(bounds: LngLatBounds | undefined) {
    if (!bounds) return (this.rect = undefined);
    const [west, south, east, north] = bounds,
      { tile } = this.life;
    const a = lngLatToTile(tile, west, north),
      b = lngLatToTile(tile, east, south);
    this.rect = { x0: a.x, y0: a.y, x1: b.x, y1: b.y };
    return;
  }
  /** Whether a place is on screen, or no farther than `margin` m off it. */
  has({ x, y }: { x: number; y: number }, margin = 0): boolean {
    const { rect } = this,
      by = margin * this.life.perMeter;
    return !rect || (x > rect.x0 - by && x < rect.x1 + by && y > rect.y0 - by && y < rect.y1 + by);
  }
  get all() {
    return !this.rect;
  }
}
