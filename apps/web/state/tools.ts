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
  /** The visitor's little rain cloud is out, and the next click sends it off. */
  cloud: boolean;
}>()(() => ({ on: null, cloud: false }));

export const cloudChanged = (cloud: boolean) => useToolStore.setState({ cloud });
/** A jump in time is for as long as the tool is on that asked for it. */
export const toolChanged = ({ on, said, place, moment, of }: ToolChange) => {
  const { on: before, of: last } = useToolStore.getState();
  useToolStore.setState({ on, said, place, of: of ?? (on === before ? last : undefined) });
  if (moment) useLifeStore.setState({ jump: moment });
  else if (on !== before && useLifeStore.getState().jump)
    useLifeStore.setState({ jump: undefined });
};
