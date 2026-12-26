import { EMOJI_ZOOM, SIGN_ZOOM, SPEECH_ZOOM } from '@atlas/shared';
import { asciiBox } from '../ascii';
import { cellAt } from '../grid';
import type { CueFrame } from '../life/cue';
import { CueReadback } from '../life/cue-readback';
import type { EmojiCue } from '../life/emoji';
import { EmojiController, type EmojiInView, moodOf } from '../life/emoji-view';
import { FIGURE_HEIGHT_M } from '../life/people';
import { isAfloat } from '../life/pointed';
import { SpeechController, type SpeechInView } from '../life/speech';
import { labelCovers, lifeRaster } from '../passes';
import { raisedOf, seenAt } from '../tilt';
import { cellDev } from './picture';
import { type AtlasState, lifeActive } from './state';
import { inPast } from './timeline';
import { cssSize, onScreen, tiltSeen } from './view';
import { riverUnder } from './wild';

/** Bubbles rest while the camera moves, and this long after. */
const CUES_REST_MS = 150;

/** Words and moods over whoever has them, on screen. */
export class BubblesState {
  speechEnabled: boolean;
  emojiEnabled: boolean;
  speechPoints: readonly (readonly [number, number])[] = [];

  /** What whoever moves says, and what the festive do (festive.ts), which go out together; so do moods. */
  said: SpeechInView[] = [];
  festiveSaid: SpeechInView[] = [];
  festiveMoods: EmojiInView[] = [];
  readonly cueReads = new CueReadback();
  readonly speech: SpeechController;

  /** The moods over whoever moves, and those over what was clicked (touch.ts), which go out together. */
  moods: EmojiInView[] = [];
  touchMoods: EmojiInView[] = [];
  readonly emoji: EmojiController;
  readonly speechSpeakers = {
    members: new Uint8Array(0),
    points: new Map<number, [number, number]>(),
  };

  constructor(atlas: AtlasState) {
    this.speechEnabled = atlas.options.speech ?? true;
    this.emojiEnabled = atlas.options.emoji ?? true;
    this.speech = new SpeechController(
      atlas.readback,
      atlas.gl.COLOR_ATTACHMENT0,
      (cues) => {
        atlas.bubbles.speechPoints = cues.map((c) => c.point);
        atlas.bubbles.said = overHead(atlas, cues);
        atlas.emit('speechchange', [...atlas.bubbles.said, ...atlas.bubbles.festiveSaid]);
      },
      () => performance.now(),
      this.cueReads,
    );
    this.emoji = new EmojiController(
      atlas.readback,
      atlas.gl.COLOR_ATTACHMENT0,
      (cues) => {
        atlas.bubbles.moods = overHead(atlas, cues);
        tellMoods(atlas);
      },
      () => performance.now(),
      this.cueReads,
      () => atlas.bubbles.speechPoints,
    );
  }
}

/** Whoever moves stands upright (drawings/agents.ts): the cue goes over their head. */
const overHead = <Cue extends { point: readonly [number, number] }>(
  atlas: AtlasState,
  cues: Cue[],
): Cue[] => {
  const up = asciiBox(atlas.camera.zoom, 1)[1];
  const tilt = atlas.modules.stand && tiltSeen(atlas);
  // On a map that leans their head is seen elsewhere than they stand.
  const head = raisedOf(FIGURE_HEIGHT_M.adult);
  return cues.map((cue) => {
    const [x, y] = seenAt(tilt, cue.point, head);
    return { ...cue, point: [x, y - up] };
  });
};

const tellMoods = (atlas: AtlasState) =>
  atlas.emit('emojichange', [
    ...atlas.bubbles.moods,
    ...atlas.bubbles.touchMoods,
    ...atlas.bubbles.festiveMoods,
  ]);

/** Where whoever floats on a river under the streets is seen, for their bubbles; none while none is. */
const afloatSeen = (atlas: AtlasState): CueFrame['afloat'] => {
  const low = atlas.modules.tiltRead?.low;
  const river = low ? riverUnder(atlas) : undefined;
  if (!low || !river) return undefined;
  const tilt = tiltSeen(atlas);
  return (agent, point) =>
    isAfloat(agent) && river.onRiver([agent.lng, agent.lat]) ? seenAt(tilt, point, -low) : point;
};

export const reportCues = (atlas: AtlasState, kind: 'speech' | 'emoji', now: number) => {
  const { bubbles, picture, cells, people } = atlas;
  const controller = kind === 'speech' ? bubbles.speech : bubbles.emoji;
  const raster = picture.targets && lifeRaster(picture.targets);
  if (
    !raster ||
    picture.programs?.boot ||
    (kind === 'speech'
      ? !bubbles.speechEnabled || !atlas.options.dialogue
      : !bubbles.emojiEnabled) ||
    inPast(atlas) ||
    // Nobody of today speaks over a story.
    atlas.timeline.playbill.story ||
    now - Math.max(atlas.lastInput, atlas.travel.rideMovedAt) < CUES_REST_MS ||
    !lifeActive(atlas) ||
    !atlas.watch.watched() ||
    atlas.camera.zoom < (kind === 'speech' ? SPEECH_ZOOM : EMOJI_ZOOM) ||
    !picture.targets ||
    !cells.placement ||
    !people.lifeAgents.length ||
    bubbles.speechSpeakers.members.length !== raster.owners.length
  ) {
    controller.clear();
    return;
  }
  const cell = cellDev(atlas),
    label = picture.themeRes!.label.cellDev;
  // The raster belongs to the last drawn camera, even while a newer one waits to draw.
  const shown = atlas.view.drawnCamera ?? atlas.camera;
  controller.update(
    {
      targets: picture.targets,
      dpr: atlas.dpr,
      agents: people.lifeAgents,
      conceals: atlas.events.festive?.conceals,
      packed: people.packedAgents,
      owners: raster.owners,
      speakers: bubbles.speechSpeakers,
      life: raster.life,
      geometry: `${picture.targetsGeneration}/${cells.speechGeometry}/${shown.lng}/${shown.lat}/${shown.zoom}`,
      grid: {
        shiftX: cells.grid.shiftX,
        shiftY: cells.grid.shiftY,
        cellWidth: cell.w,
        cellHeight: cell.h,
      },
      toCell: cells.placement.toCell,
      carried: atlas.holds.carried?.id,
      size: cssSize(atlas),
      hidden: atlas.modules.tiltRead?.hidden,
      afloat: afloatSeen(atlas),
      labelsCover: (point) =>
        labelCovers(
          picture.targets!,
          ...cellAt(point, atlas.dpr, {
            shiftX: cells.labelGrid.shiftX,
            shiftY: cells.labelGrid.shiftY,
            cellWidth: label.w,
            cellHeight: label.h,
          }),
        ),
    },
    now,
  );
};

/**
 * Whoever comes to a window has a bubble of their own, which stays over the window. So has whoever
 * the camera moves with, once clicked: all other bubbles rest until it stands still.
 */
export const reportTouchMoods = (atlas: AtlasState) => {
  const { travel, people, bubbles } = atlas;
  const riding =
    performance.now() - travel.rideMovedAt < CUES_REST_MS &&
    travel.ride?.find(people.lifeAgents)?.agent;
  const along = riding && riding.emoji?.poke ? riding : undefined;
  const over = [...atlas.answers.touching, ...(atlas.storm.sights?.touches ?? [])].filter(
    ({ bubble }) => bubble,
  );
  if (!over.length && !along && !bubbles.touchMoods.length) return;
  const next: EmojiInView[] = [];
  const add = (
    cue: EmojiCue,
    at: readonly [number, number],
    { up = 1, sign, high: raised }: { up?: number; sign?: boolean; high?: number } = {},
  ) => {
    const [x, y] = onScreen(atlas, at, raised);
    const high = up * asciiBox(atlas.camera.zoom, 1)[1];
    // What a sign stands over is to be seen, whichever side of it there is room.
    const under = sign && { under: Math.round(2 * high) };
    next.push({ ...cue, point: [Math.round(x), Math.round(y - high)], ...under });
  };
  const near = atlas.camera.zoom >= EMOJI_ZOOM,
    signs = atlas.camera.zoom >= SIGN_ZOOM;
  if (bubbles.emojiEnabled && !inPast(atlas) && atlas.view.drawnCamera) {
    for (const { id, at, age, bubble, high } of over) {
      const { subject = 'person', mood, from, to, up, sign, afar, wordless, says } = bubble!;
      if (age < from || age >= to || !(near || afar || (sign && signs))) continue;
      // From farther out only the emoji can be read.
      const line = near && says && people.moments.dialogue?.find((of) => of.profile === says);
      const words = line ? { says: line.id } : (wordless || says) && { wordless: true as const };
      add({ id: `touch/${id}`, subject, mood, ...words }, at, { up, sign, high });
    }
    if (along && near) add(moodOf(along, along.emoji!), [along.lng, along.lat]);
  }
  const same = (a: EmojiInView, b: EmojiInView | undefined) =>
    a.id === b?.id && a.mood === b.mood && a.point.join() === b.point.join();
  if (
    next.length === bubbles.touchMoods.length &&
    next.every((cue, i) => same(cue, bubbles.touchMoods[i]))
  )
    return;
  bubbles.touchMoods = next;
  tellMoods(atlas);
};

/** What the people of events and seasons say and feel, each over their place. */
export const reportFestiveBubbles = (atlas: AtlasState, now: number) => {
  const { events, bubbles } = atlas;
  const shows =
    events.festive?.busy &&
    atlas.view.drawnCamera &&
    atlas.watch.watched() &&
    atlas.camera.zoom >= SPEECH_ZOOM &&
    now - Math.max(atlas.lastInput, atlas.travel.rideMovedAt) >= CUES_REST_MS;
  const told = shows ? events.festive!.bubbles(atlas.people.moments.dialogue) : [];
  if (!told.length && !bubbles.festiveSaid.length && !bubbles.festiveMoods.length) return;
  const up = asciiBox(atlas.camera.zoom, 1)[1];
  const [saying, feeling]: [SpeechInView[], EmojiInView[]] = [[], []];
  for (const bubble of told) {
    // Over whichever is farther up the screen, their feet or their head: it opens upward from there.
    const foot = onScreen(atlas, bubble.at);
    const head = bubble.high ? onScreen(atlas, bubble.at, raisedOf(bubble.high)) : foot;
    const [x, y] = head[1] < foot[1] ? head : foot;
    const over = { id: `festive/${bubble.id}`, point: [Math.round(x), Math.round(y - up)] as [number, number] }; // prettier-ignore
    if ('mood' in bubble) {
      if (bubbles.emojiEnabled) feeling.push({ ...over, subject: 'person', mood: bubble.mood });
    } else if (bubbles.speechEnabled)
      saying.push({ ...over, exchangeId: bubble.exchangeId, line: 0 });
  }
  if (JSON.stringify(saying) !== JSON.stringify(bubbles.festiveSaid)) {
    bubbles.festiveSaid = saying;
    atlas.emit('speechchange', [...bubbles.said, ...bubbles.festiveSaid]);
  }
  if (JSON.stringify(feeling) !== JSON.stringify(bubbles.festiveMoods)) {
    bubbles.festiveMoods = feeling;
    tellMoods(atlas);
  }
};
