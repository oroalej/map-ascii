/**
 * The sports complexes of a city (DATA.md `gatherings`), part of the still map: their lanes, field
 * and tiers in characters, drawn over the ground and the roof that OSM has there. Fetched with their
 * file once one is near (atlas/gatherings.ts). Who meets there is festive/meet's.
 */
import type { RuntimeVenue } from '@atlas/shared';
import type { DrawingFrame } from '../drawings/frame';
import type { CellTargets, GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { layStage, stageView } from '../stage-pass';
import { Stage } from '../scenes/stage';
import { drawStand, drawTrack, VENUE_WIDE } from './ground';

/** In how many steps grass is seen to dry out, and night to fall. */
const DRYNESS = 8;

export class Venues {
  private readonly stage = new Stage();
  /** What it was last drawn for. */
  private key = '';

  constructor(private readonly venues: readonly RuntimeVenue[]) {}

  /** Draws those that were there in a year, with grass so dry, 0-1. */
  draw(
    gl: GL,
    programs: Programs,
    targets: CellTargets,
    frame: DrawingFrame,
    year: number,
    dry: number,
  ) {
    const { stage, venues } = this;
    const view = stageView(frame);
    if (view.wide > VENUE_WIDE || frame.focused) return;
    const turned = Math.round(dry * DRYNESS) / DRYNESS;
    const night = Math.round((1 - frame.daylight) * DRYNESS) / DRYNESS;
    // Its characters stay on the ground as the map is dragged, but for the last digits.
    const [x, y] = view.project(...venues[0]!.track.center).map((v) => v.toFixed(3));
    const { tilt } = view;
    const key = [x, y, view.cols, view.rows, view.wide, year, turned, night, tilt?.each, tilt?.middle].join(); // prettier-ignore
    const same = key === this.key;
    if (!same) {
      this.key = key;
      stage.open(view, 0, night, true);
      for (const venue of venues) {
        if (venue.since !== undefined && year < venue.since) continue;
        drawTrack(stage, venue, turned);
        drawStand(stage, venue);
      }
    }
    layStage(gl, programs, targets, frame, stage, { same, ground: true });
  }
}
