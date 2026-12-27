import type { Tool, ToolChange } from '@atlas/renderer';
import { create } from 'zustand';

/** What a click on the map sets off now, if anything, and what the last one did (`Atlas.setTool`). */
export const useToolStore = create<{ on: Tool | null; said?: ToolChange['said'] }>()(() => ({
  on: null,
}));

export const toolChanged = ({ on, said }: ToolChange) => useToolStore.setState({ on, said });
