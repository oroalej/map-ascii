import type { Tool, ToolChange } from '@atlas/renderer';
import { create } from 'zustand';

/** What a click on the map sets off now, if anything, and what the last one did (`Atlas.setTool`). */
export const useToolStore = create<{
  on: Tool | null;
  said?: ToolChange['said'];
  place?: ToolChange['place'];
  /** The visitor's little rain cloud is out, and the next click sends it off. */
  cloud: boolean;
}>()(() => ({ on: null, cloud: false }));

export const cloudChanged = (cloud: boolean) => useToolStore.setState({ cloud });
export const toolChanged = ({ on, said, place }: ToolChange) =>
  useToolStore.setState({ on, said, place });
