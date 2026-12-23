'use client';

import type { Atlas, PlayKind, PlaySteer } from '@atlas/renderer';
import { useEffect } from 'react';
import { attachPlayKeys } from '@/lib/play-keys';
import { playBlocked, playControls, usePlayBlock, usePlayStore } from './play';
import { useAtlasInstance } from './store';
import { useUiStore } from './ui';

const isReady = (atlas: Atlas) => {
  const { startup } = useUiStore.getState();
  return startup?.atlas === atlas && startup.status === 'ready';
};

/**
 * Keep the map and the store at one on who the visitor is, once the map is ready. The map takes a
 * moment to begin, but says at once that it stopped: when it says so with someone still asked for,
 * it could not begin, or ended it by itself (a flight, a lost context).
 */
export function attachPlay(atlas: Atlas): () => void {
  let asked: PlayKind | null = null;

  const ask = () => {
    const { kind } = usePlayStore.getState();
    if (kind === asked || (kind !== null && !isReady(atlas))) return;
    asked = kind;
    atlas.play(kind);
  };

  const offPlay = atlas.on('playchange', ({ kind, perched }) => {
    if (kind !== null) {
      if (kind === asked) usePlayStore.setState({ perched });
    } else if (asked !== null) {
      asked = null;
      playControls.stop();
    }
  });
  const offStore = usePlayStore.subscribe(ask);
  const offReady = useUiStore.subscribe((s, prev) => {
    if (s.startup !== prev.startup) ask();
  });
  ask();

  return () => {
    offPlay();
    offStore();
    offReady();
    // One that was replaced has been destroyed.
    if (asked !== null && useAtlasInstance.getState().atlas === atlas) atlas.play(null);
  };
}

const NO_STEER: PlaySteer = { x: 0, y: 0, by: 'aim', fast: false };
const steer = (next: PlaySteer | null) =>
  useAtlasInstance.getState().atlas?.steer(next ?? NO_STEER);
/** Wave, honk, or land and take off. */
const act = () => useAtlasInstance.getState().atlas?.playAction();
const { stop } = playControls;

/**
 * Be who the store says (SPEC.md §3 "Playing"), with the keys, until the visitor stops, the map
 * ends it, or it can't be any longer. For the play layer, which loads when there is someone to be.
 */
export function usePlay() {
  const atlas = useAtlasInstance((s) => s.atlas);
  const kind = usePlayStore((s) => s.kind);
  const perched = usePlayStore((s) => s.perched);
  const block = usePlayBlock();
  const blocked = kind !== null && playBlocked(block, kind);

  // Before the next one, so that nobody starts who can't be.
  useEffect(() => {
    if (blocked) stop();
  }, [blocked]);
  useEffect(() => (atlas ? attachPlay(atlas) : undefined), [atlas]);
  useEffect(
    () => (atlas && kind ? attachPlayKeys({ kind, steer, act, stop }) : undefined),
    [atlas, kind],
  );

  return { kind, perched, act, stop, steer };
}
