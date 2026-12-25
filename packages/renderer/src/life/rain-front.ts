/**
 * The edge of a rain that comes over the city (SPEC.md §4 "Rain comes over the roofs"): a hard rain
 * doesn't begin everywhere at once, but sweeps down the wind from one side of the view to the other.
 * Before it all is dry, and behind it it pours at once. `frontGlsl` is for the drawings, which ask
 * `showerGlsl` (cloudburst.ts), and the drops; whoever listens goes by `behindFront`.
 */
import { localMetricProjection } from '@atlas/shared';
import type { DrawingFrame } from '../drawings/frame';
import { clamp } from '../math';
import { float } from '../shaders/float';
import { WETNESS } from './rain';
import type { Meters } from './sky';

type LngLat = readonly [number, number];

export const FRONT = {
  /** It takes so many seconds over a view, whatever its size, but goes no slower than this, m/s. */
  crosses: 9,
  slowest: 12,
  /** Only a rain this hard has one: a drizzle comes out of nowhere. */
  from: 0.4,
  /** It is over the whole city by then, s: it gets faster and faster, for whoever zooms out meanwhile. */
  most: 30,
  /** Behind its edge it rains as hard as it does after so many seconds, and is as wet after so many. */
  pours: 0.35,
  soaks: 5,
  /** How far its edge runs in and out, and between which two lengths, as shares of a second's way. */
  uneven: 0.22,
  waves: [0.75, 0.31],
} as const;

export type RainFront = {
  /** Where on the ground the middle of the view was as it began, and the way it goes, east and south. */
  at: LngLat;
  way: Meters;
  /** How far on that way its edge is from there, m, and how fast it goes. */
  far: number;
  speed: number;
  /** Seconds since it began, and how hard it rains behind it, 0-1. */
  age: number;
  rain: number;
  /** How wet the ground before it still is from an earlier rain, 0-1. */
  damp: number;
};
/** What can be seen: its middle, and half of its width and height, m. */
export type Seen = { at: LngLat; half: Meters };

const reachOf = ({ half: [x, y] }: Seen, [east, south]: Meters) =>
  Math.abs(east) * x + Math.abs(south) * y;

/** A rain that begins now, on the side of the view that the wind (`way`) blows from. */
export function beginFront(seen: Seen, way: Meters, rain: number, damp = 0): RainFront {
  const reach = reachOf(seen, way);
  const speed = Math.max(FRONT.slowest, (2 * reach) / FRONT.crosses);
  return { at: seen.at, way, far: -reach, speed, age: 0, rain, damp };
}

/** How far behind its edge a place is, m: less than 0 where the rain is still to come. */
export function behindFront({ at, way: [east, south], far }: RainFront, place: LngLat): number {
  const [x, north] = localMetricProjection(at).to(place);
  return far - (x * east - north * south);
}

/** `dt` seconds later, or undefined once it has gone over all that is seen and the ground is as wet everywhere. */
export function stepFront(
  front: RainFront,
  dt: number,
  seen: Seen,
  rain: number,
): RainFront | undefined {
  const age = front.age + dt;
  const far = front.far + front.speed * dt * (1 + (age / FRONT.crosses) ** 3);
  const next = { ...front, age, far, rain };
  const last = behindFront(next, seen.at) - reachOf(seen, front.way);
  const over = age >= WETNESS.start && last > FRONT.soaks * (1 + FRONT.uneven) * front.speed;
  return over || age >= FRONT.most ? undefined : next;
}

/** How hard it rains so far behind the edge, 0-1. */
export const poursAt = ({ speed, rain }: RainFront, behind: number) =>
  rain * clamp(behind / (FRONT.pours * speed));

/** How hard it rains in the middle of the view, 0-1, for what has one rain all over. */
export const rainMid = ({ weather, view }: Pick<DrawingFrame, 'weather' | 'view'>) => {
  const { front, rain } = weather;
  return front ? poursAt(front, behindFront(front, [view.camera.lng, view.camera.lat])) : rain;
};

const NONE = { u_front: [0, 0, 1, 0], u_fronted: [0, 0, 1, 0] };
/** What `frontGlsl` asks for. */
export function frontUniforms({
  weather: { front, wet = 0 },
  placement,
  view,
  grid,
  metersPerPx,
}: Pick<DrawingFrame, 'weather' | 'view' | 'grid' | 'metersPerPx'> & {
  placement?: DrawingFrame['placement'] | undefined;
}) {
  if (!front || !placement) return NONE;
  const [col, row] = placement.toCell(...front.at);
  const { way, speed } = front;
  const corner = [col * view.cellDev.w - grid.shiftX, row * view.cellDev.h - grid.shiftY];
  const u_front = [...corner.map((at, i) => at + (way[i]! * front.far) / metersPerPx), ...way];
  return { u_front, u_fronted: [front.rain, wet, (FRONT.pours * speed) / metersPerPx, front.damp] };
}

export const frontGlsl = /* glsl */ `
uniform vec4 u_front;          // a place on the edge of a rain that comes over the city, canvas px, and its way
uniform vec4 u_fronted;        // how hard it rains and how wet it is behind it, 0-1, how far behind, px, and how wet before it; 0: no edge
// How far behind the edge a place is, px: less than 0 where the rain is still to come.
float behindFront(vec2 at) {
  vec2 off = at - u_front.xy;
  float aside = dot(off, vec2(-u_front.w, u_front.z)), second = u_fronted.z / ${float(FRONT.pours)};
  vec2 turn = aside / second / vec2(${FRONT.waves.map(float).join(', ')});
  return -dot(off, u_front.zw) + ${float(FRONT.uneven / 2)} * second * (sin(turn.x) + sin(turn.y + 1.7));
}
float frontRain(vec2 at) { return u_fronted.x > 0.0 ? u_fronted.x * clamp(behindFront(at) / u_fronted.z, 0.0, 1.0) : 0.0; }
float frontWet(vec2 at) { return u_fronted.x > 0.0 ? mix(min(u_fronted.w, u_fronted.y), u_fronted.y, clamp(behindFront(at) / u_fronted.z * ${float(FRONT.pours / FRONT.soaks)}, 0.0, 1.0)) : 0.0; }
`;
