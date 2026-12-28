import type { Importer } from "./types.js";

/** A run that read every selected row and drafted nothing is an answer, not a broken source. */
export const readableWhenEmpty = (importer: Importer, rows: number): Importer => ({
  ...importer,
  async import(context) {
    const output = await importer.import(context);
    return output.rules.length ? output : { ...output, sourceRows: rows };
  },
});
