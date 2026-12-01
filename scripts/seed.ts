import { loadEnvConfig } from "@next/env";
import { Client } from "pg";
import { seedDatabase } from "../db/seed";
import type { Database } from "../lambda/repository";

loadEnvConfig(process.cwd());

const connectionString = process.env.DATABASE_URL;
const email = process.env.SEED_EMAIL;
const password = process.env.SEED_PASSWORD;
if (!connectionString || !email || !password) {
  throw new Error("DATABASE_URL, SEED_EMAIL, and SEED_PASSWORD must be configured");
}

const client = new Client({ connectionString });
await client.connect();
const database: Database = {
  query: async <Row>(text: string, values?: unknown[]) => {
    const result = await client.query(text, values);
    return { rows: result.rows as Row[], rowCount: result.rowCount };
  },
};

try {
  await seedDatabase(database, { email, password });
  console.log(`Seeded synthetic books and notes for ${email.trim().toLowerCase()}`);
} finally {
  await client.end();
}
