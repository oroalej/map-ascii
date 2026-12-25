/** What the bubbles are told about who is where and doing what. */
import { BIRD_SPECIES } from '../birds';
import type { EmojiObservation } from '../emoji';
import { gathererShare } from '../gatherer-share';
import { inTile } from '../geometry';
import { EMOJI_MOVER_KINDS, type LifeEnv, type Mover, vendorAttendance, viewIn } from './actors';
import type { TileLife } from './tile-life';

export function releaseEmojiInputs(life: TileLife) {
  for (const input of life.emojiInputs) life.clearEmojiInput(input);
  life.emojiInputs.length = 0;
}

function emojiInput(
  life: TileLife,
  owner: EmojiObservation['owner'],
  subject: EmojiObservation['subject'],
  eligible: boolean,
): EmojiObservation {
  const index = life.emojiInputs.length;
  const input = life.emojiInputPool[index] ?? (life.emojiInputPool[index] = {});
  input.owner = owner;
  input.subject = subject;
  input.eligible = eligible;
  input.speaking = subject === 'bird' ? false : life.momentHost.speaking(owner);
  // Required fields are populated before lending this pooled record to the observer.
  const observation = input as EmojiObservation;
  life.emojiInputs.push(observation);
  return observation;
}

function emojiArrival(life: TileLife, mover: Mover): boolean {
  for (const event of life.scenes.speechEvents)
    if (event.kind === 'arrival' && event.mover === mover) return true;
  return false;
}

/** `TileLife.emojiObservations`. */
export function emojiObservations(
  life: TileLife,
  env: LifeEnv,
  near?: (x: number, y: number) => boolean,
  owns?: (p: { x: number; y: number }) => boolean,
): EmojiObservation[] {
  releaseEmojiInputs(life);
  const levels = env.emojiView?.levels ?? env.levels;
  const crowd = env.emojiView?.crowd ?? 1;
  const visible = viewIn(life.tile, env.emojiView?.bounds, 0);
  const eligible = (p: { x: number; y: number }) =>
    inTile(p) && (!owns || owns(p)) && visible(p.x, p.y) && (!near || near(p.x, p.y));
  const observations = life.emojiInputs;
  const visits = life.scenes.visits.size > 0;
  const services = life.scenes.services.size > 0;
  const arrivals = life.scenes.speechEvents.length > 0;
  for (const m of life.movers) {
    if (m.train || !EMOJI_MOVER_KINDS.has(m.kind)) continue;
    const subject = m.kind === 'vehicle' ? 'driver' : (m.kind as 'person' | 'dog' | 'cat');
    if (subject === 'person' && !m.group) continue;
    const admitted = eligible(m) && life.visibleMover(m, levels, crowd);
    if (!admitted && life.emoji.memory.get(m)?.clock === undefined) continue;
    const input = emojiInput(life, m, subject, admitted);
    input.cursorShaded = subject === 'person' && life.scenes.cursorShaded(m);
    input.mover = m;
    input.wading = life.wading;
    input.figure = m.group?.[0]?.figure;
    input.vendor = undefined;
    input.visit = visits ? life.scenes.visits.get(m) : undefined;
    input.held = services ? life.scenes.held(m) : false;
    input.passenger = services ? life.scenes.services.get(m)?.passenger : undefined;
    input.arrival = arrivals ? emojiArrival(life, m) : false;
    input.still = m.pause > 0 || (!!input.visit && life.scenes.still(m));
  }
  for (const g of life.gatherers) {
    if (g.carabao !== undefined) continue;
    const admitted = eligible(g) && (!levels || g.rank < gathererShare(g, levels) * crowd);
    if (!admitted && life.emoji.memory.get(g)?.clock === undefined) continue;
    const input = emojiInput(life, g, 'person', admitted);
    input.cursorShaded = life.scenes.cursorShaded(g);
    input.gatherer = g;
    input.wading = life.wading;
    input.figure = g.walker.figure;
    input.held = input.arrival = input.still = input.vendor = undefined;
  }
  for (const s of life.seasonalStalls.length ? life.allStalls() : life.stalls) {
    const admitted = eligible(s) && vendorAttendance(s, levels, crowd);
    if (!admitted && life.emoji.memory.get(s)?.clock === undefined) continue;
    const input = emojiInput(life, s, 'person', admitted);
    input.cursorShaded = life.scenes.cursorShaded(s);
    input.figure = 'adult';
    input.vendor = true;
    input.held = input.arrival = input.still = undefined;
  }
  for (const flock of life.birdEmojiOwners) {
    const spec = BIRD_SPECIES[flock.species];
    const share = levels ? (spec.nocturnal ? levels.night : levels.bird) : 1;
    const admitted = eligible(flock) && flock.rank < share * crowd;
    emojiInput(life, flock, 'bird', admitted);
  }
  return observations;
}

export function clearBirdEmojiOwners(life: TileLife) {
  for (const flock of life.birdEmojiOwners) life.emoji.memory.get(flock)?.edges.clear();
  life.birdEmojiOwners.clear();
}
