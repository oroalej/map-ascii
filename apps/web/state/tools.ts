import type { Tool, ToolChange } from '@atlas/renderer';
import { create } from 'zustand';
import { useLifeStore } from './life';

/** What a click on the map sets off now, if anything, and what the last one did (`Atlas.setTool`). */
export const useToolStore = create<{
  on: Tool | null;
  said?: ToolChange['said'];
  place?: ToolChange['place'];
  /** What was let out last, or the last work on a farm. */
  of?: ToolChange['of'];
  /** Something came of a click while it is on. */
  came?: boolean;
  /** The visitor's little rain cloud is out, and the next click sends it off. */
  cloud: boolean;
}>()(() => ({ on: null, cloud: false }));

export const cloudChanged = (cloud: boolean) => useToolStore.setState({ cloud });
/**
 * A jump in time is for as long as the tool is on that asked for it, unless nothing came of it. A click
 * that missed meanwhile leaves it to the one before.
 */
export const toolChanged = ({ on, said, place, moment, of, waits }: ToolChange) => {
  const { on: before, of: last, came: did } = useToolStore.getState(),
    same = on === before,
    came =
      (same && did) || said === 'comes' || said === 'wet' || (on === 'farm' && said === 'storm');
  useToolStore.setState({ on, said, place, came, of: of ?? (same ? last : undefined) });
  if (moment) useLifeStore.setState({ jump: moment });
  else if ((!same || (said === 'none' && !came && !waits)) && useLifeStore.getState().jump)
    useLifeStore.setState({ jump: undefined });
};
