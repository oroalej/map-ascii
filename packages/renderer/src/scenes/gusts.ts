/**
 * The gusts of a storm in a scene: fronts that cross the town one after the other. Rain, trees and
 * whatever flies ask the same ones, so all of it gets harder where one passes.
 */
import { noise } from './noise';
import { clamp, type Stage } from './stage';

/** How far apart they are, how fast they go, characters (a second), and how ragged their edge is. */
const FRONTS = { apart: 250, speed: 72, ragged: 34 };
/** How long one takes to come and to die down, as shares of the way to the next. */
const COMES = 0.03;
const DIES = 0.36;

/** Which way something blows that goes `toward` degrees from north, on the screen. */
export function windToward(toward: number): readonly [number, number] {
  const turn = (toward * Math.PI) / 180;
  return [Math.sin(turn), -Math.cos(turn)];
}

/** The first character of the ground, so that nothing slides along when the map pans. */
export function homeOf(stage: Stage): readonly [number, number] {
  const [x, y] = stage.spot([0, 0]);
  return [Math.round(x / stage.wide), Math.round(y / stage.tall)];
}

/** How hard a front blows now at a character of the screen, 0-1. */
export function frontsOf(stage: Stage, [windX, windY]: readonly [number, number]) {
  const [homeX, homeY] = homeOf(stage);
  const high = stage.tall / stage.wide;
  const gone = stage.time * FRONTS.speed;
  return (col: number, row: number) => {
    const [x, y] = [col - homeX, (row - homeY) * high];
    const beside = y * windX - x * windY;
    const along = x * windX + y * windY + noise(beside * 0.035, 7, 35) * FRONTS.ragged;
    const past = (gone - along) / FRONTS.apart;
    const lag = past - Math.floor(past);
    return lag > 1 - COMES ? (lag - 1 + COMES) / COMES : clamp(1 - lag / DIES) ** 1.6;
  };
}
