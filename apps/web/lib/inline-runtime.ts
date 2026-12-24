import type { DialogueChoice, Dish, RuntimeCityLife, RuntimeDialogueCatalog } from '@atlas/shared';
import { gunzipSync, strFromU8 } from 'fflate';

/** Validated pack data transported inline, with the same values consumed by the renderer/HUD. */
export type InlineRuntime = {
  dishes?: readonly Dish[] | undefined;
  cityLife?: RuntimeCityLife | undefined;
  dialogue?: RuntimeDialogueCatalog | undefined;
};

/** The same, with the hundreds of lines people may say written column by column: a seventh smaller. */
export type PackedRuntime = Omit<InlineRuntime, 'dialogue'> & {
  dialogue?: Omit<RuntimeDialogueCatalog, 'choices'> & { columns: Columns<DialogueChoice> };
};
/** What rows have under each key, and nothing (`null`) where one doesn't have it. */
type Columns<Row> = { [K in keyof Row]?: (Row[K] | null)[] };

function rowsOf<Row extends object>(columns: Columns<Row>): Row[] {
  const rows: Partial<Row>[] = [];
  for (const key in columns)
    for (const [i, value] of columns[key]!.entries()) {
      const row = (rows[i] ??= {});
      if (value !== null) row[key] = value;
    }
  return rows as Row[];
}

/** Decode synchronously before rendering consumers; no network or delayed initialization. */
export function decodeInlineRuntime(gzipBase64: string): InlineRuntime {
  const bytes = Uint8Array.from(atob(gzipBase64), (char) => char.charCodeAt(0));
  const { dialogue, ...rest } = JSON.parse(strFromU8(gunzipSync(bytes))) as PackedRuntime;
  if (!dialogue) return rest;
  const { columns, ...catalog } = dialogue;
  return { ...rest, dialogue: { ...catalog, choices: rowsOf(columns) } };
}
