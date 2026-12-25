import type { CarriedLook } from '../carry';
import { folkloreHit } from '../folklore-pass';
import type { Grip } from '../input';
import { describeAgent } from '../life/describe';
import { nameHides, pointedAgent } from '../life/pointed';
import { lateLife } from '../late-loader';
import type { Hand, HandMap } from '../touch/hand';
import type { Hold, HoldMap, HoldThing } from '../touch/hold';
import { shownFrame } from './clicks';
import { cutPower, mainsAt } from './mains';
import { lifeView, posed } from './people';
import { type AtlasState, lifeRunning } from './state';
import { groundAt, onScreen } from './view';
import { worldWind } from './weather';

/** A press that stays put: petting, lifting, a brownout or a little cloud. */
export class HoldsState {
  /** The press under way, once it may become a hold, and when what it carries last moved. */
  hold: Hold | undefined;
  holdGeneration: number | undefined;
  carriedAt = -Infinity;

  /** The hand that pets or carries someone (touch/hand.ts), and how whoever is in it looks now. */
  hand: Hand | undefined;
  carried: CarriedLook | undefined;
  readonly handMap: HandMap;

  /** Who takes what a hold is on, each by its own rules. */
  readonly takers: {
    [Act in HoldThing['act']]?: (
      thing: Extract<HoldThing, { act: Act }>,
      point: [number, number],
      pointerType: string,
    ) => Grip | undefined;
  };

  /** What a press that stays put is on (touch/hold.ts), and which part takes it. */
  readonly holdMap: HoldMap;

  constructor(atlas: AtlasState) {
    this.handMap = {
      groundAt: (point) => groundAt(atlas, point),
      generation: () => atlas.people.drawnLife?.generation,
      zoom: () => atlas.camera.zoom,
      find: (id) => lifeView(atlas)?.agents.find(({ inspectionId }) => inspectionId === id),
      shown: (id) => posed(atlas).agents.some(({ inspectionId }) => inspectionId === id),
      drop: () => dropHold(atlas),
      stir: (stirred, at) => atlas.answers.touches!.add(stirred, at),
      heard: (what) => atlas.emit('interact', what),
    };
    this.takers = {
      pet: (...on) => atlas.holds.hand!.take(...on),
      lift: (...on) => atlas.holds.hand!.take(...on),
      brownout(_thing, point, pointerType) {
        const from = mainsAt(atlas, point, pointerType);
        if (!from) return;
        cutPower(atlas, from);
        return { end() {} };
      },
      // It can't be led: a drag lets go of the cloud, which finishes by itself, and pans the map.
      rain({ at }) {
        const now = performance.now();
        const release = atlas.answers.clouds?.start(
          at,
          atlas.camera.zoom,
          worldWind(atlas, (now - atlas.start) / 1000),
          now,
        );
        return release && { end: () => release(performance.now()) };
      },
    };
    this.holdMap = {
      whoAt(point, reach) {
        const shown = shownFrame(atlas);
        if (
          !shown ||
          nameHides(point, shown) ||
          folkloreHit(atlas.events.folkloreQuads, point, atlas.dpr)
        )
          return;
        const [across, down] = shown.reach!;
        const { agent } = pointedAgent(point, { ...shown, reach: [across * reach, down * reach] });
        return agent && describeAgent(agent) ? agent : null;
      },
      find: (id) => atlas.people.lifeAgents.find(({ inspectionId }) => inspectionId === id),
      seen(agent, done) {
        const shown = shownFrame(atlas),
          mine = atlas.holds.hold;
        if (!shown) return;
        const { generation, frame } = shown;
        const at = [agent.lng, agent.lat] as const;
        lateLife()!.captureTap(
          onScreen(atlas, at),
          { generation, frame, at, pointer: 'hold', cellMeters: 1 },
          shown,
          atlas.readback,
          atlas.gl.COLOR_ATTACHMENT0,
          () => atlas.holds.hold === mine,
          ({ agent: found }) => done(found !== undefined),
        );
      },
      groundAt: (point) => groundAt(atlas, point),
      groundAct: (point, pointerType) => (mainsAt(atlas, point, pointerType) ? 'brownout' : 'rain'),
      take(thing, point, pointerType) {
        const grip = atlas.holds.takers[thing.act]?.(thing as never, point, pointerType);
        if (!grip) return;
        atlas.emit('input', { ...atlas.camera });
        if (!grip.move) return grip;
        atlas.canvas.style.cursor = 'grabbing';
        return {
          move(at) {
            atlas.holds.carriedAt = performance.now();
            grip.move!(at);
          },
          end(broken) {
            atlas.canvas.style.cursor = atlas.pointer.hoverCursor = '';
            grip.end(broken);
          },
        };
      },
    };
  }
}

export const dropHold = (atlas: AtlasState) => {
  atlas.holds.hold?.drop();
  atlas.holds.hold = undefined;
};

/** Whether a hold and a quick drag do anything here (SPEC.md §4 "Holds"). */
export const handsOn = (atlas: AtlasState) =>
  !!atlas.modules.touch &&
  lifeRunning(atlas) &&
  !atlas.travel.flight &&
  atlas.camera.zoom >= atlas.modules.touch.TOUCH_ZOOM;
