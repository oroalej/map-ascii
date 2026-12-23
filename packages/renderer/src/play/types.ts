/**
 * Being someone in the city (SPEC.md §3 "Playing"): the visitor walks as a person, drives a car or
 * flies as a bird. What the parts of it share, kept apart from them because only this much loads
 * with the map.
 *
 * Places are in play meters: x east and y south of a fixed spot (frame.ts), so a heading of (0, -1)
 * points north, and screen, tile and simulation directions all agree.
 */
import type { Body, Point } from '../life/occupancy';

/** What the visitor can be. */
export type PlayKind = 'person' | 'car' | 'bird';

/** The room a visitor on foot takes, each way, m: a little less than others, to get through a crowd. */
export const ON_FOOT_M = 0.5;

/**
 * What the visitor's controls ask for, until they ask for something else. All of it is seen from
 * the visitor, as the map is while they play: up is on ahead, whichever way they face.
 */
export type PlaySteer = {
  /** Right and up, -1 to 1 each; on a pad no longer than 1 together. */
  x: number;
  y: number;
  /**
   * `wheel` (keys, and the pad of a person or a bird): left and right turn, up goes on ahead, and
   * down steps back, brakes and then reverses, or slows down to a glide.
   * `aim` (the pad of a car): go where it points, by whatever streets lead there; pointing back
   * brakes and then reverses, as with the keys.
   */
  by: 'aim' | 'wheel';
  /** Run, or step on it. */
  fast: boolean;
};

export const NO_STEER: PlaySteer = { x: 0, y: 0, by: 'aim', fast: false };

/** Who the visitor is now, or null; and for a bird, whether it sits. */
export type PlayState = { kind: PlayKind | null; perched: boolean };

/** What the visitor is and how they move; `stepAvatar` (avatar.ts) moves it on. */
export type Avatar = {
  kind: PlayKind;
  /** The middle of them, play meters. */
  x: number;
  y: number;
  /** Where they face: a unit vector, y south. */
  hx: number;
  hy: number;
  /** m/s along the heading; less than 0 for a car in reverse and a person who steps back. */
  speed: number;
  /** Meters gone since the start, for the gait. */
  walked: number;
  /** A car's front wheels, or how someone on foot turns: -1 (full left) to 1 (full right). */
  wheel: number;
  /** A car slowing down, for its brake lights. */
  braking: boolean;
  /** A bird that sits. */
  perched: boolean;
};

/** The ground of the loaded map, for someone who can't go everywhere (ground.ts). */
export type PlayGround = {
  /** Whether the map under a place has loaded; until then nothing is known to be in the way. */
  ready(at: Point): boolean;
  /** Whether a body here would stand in a building, a wall, or water without a bridge. */
  blocked(body: Body): boolean;
  /** Whether a place is on a street. */
  onStreet(at: Point): boolean;
  /** The nearest place to drive within `within` meters: in the right lane, facing along it. */
  nearestLane(
    at: Point,
    within: number,
  ): { x: number; y: number; hx: number; hy: number } | undefined;
};

/** Someone or something near the visitor that moves, as last drawn. */
export type PlayNeighbor = { kind: 'person' | 'vehicle' | 'animal'; body: Body };

export type PlayWorld = {
  ground: PlayGround;
  neighbors: readonly PlayNeighbor[];
  /** The city's bounds, play meters. */
  bounds: { x0: number; y0: number; x1: number; y1: number };
};

/**
 * The visitor, as the simulation is told of them each step (life/player.ts), so that drivers stop
 * for them, dogs come along and a horn clears the way.
 */
export type PlayerPresence = {
  kind: PlayKind;
  at: readonly [lng: number, lat: number];
  /** Where they face: a unit vector, x east and y south. */
  heading: readonly [x: number, y: number];
  /** m/s along the heading. */
  speed: number;
  /** How often they have waved or honked; one more than last time is a new one. */
  calls: number;
};
