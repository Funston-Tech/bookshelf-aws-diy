import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import type { Database } from "../lambda/repository";

export async function createTestDatabase() {
  const client = new PGlite();
  const schema = await readFile(
    new URL("../db/migrations/001_initial.sql", import.meta.url),
    "utf8",
  );
  await client.exec(schema);

  const database: Database = {
    query: async <Row>(text: string, values?: unknown[]) => {
      const result = await client.query<Row>(text, values);
      return {
        rows: result.rows,
        rowCount: result.affectedRows ?? result.rows.length,
      };
    },
  };

  return { client, database };
}
