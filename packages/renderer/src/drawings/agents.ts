/**
 * Whoever moves or is parked, as ASCII drawings (drawings.ts): vehicles, boats and trains, people,
 * animals and stalls. Each is one quad of whole characters with its drawing (stamps.ts) taken from a
 * small texture, which holds every one drawn so far at this zoom. What is parked goes into the picks,
 * on the ground's own characters; whoever moves glides between them (glide.ts).
 *
 * In movers/: a frame starts in draw.ts, layout.ts goes through its agents, and lay.ts sends each one
 * to the file of its kind, which puts drawings in the frame's list (list.ts) with stamp.ts.
 */
export { drawMoving, layMoving, linkAgents, printMoving } from './movers/draw';
export { isKite, isPut } from './movers/looks';
