import {
  GetSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import { Pool, type PoolConfig } from "pg";
import { PostgresRepository, type Database } from "./repository";

type DatabaseSecret = {
  username: string;
  password: string;
  host?: string;
  port?: number;
  dbname?: string;
};

async function poolConfiguration(): Promise<PoolConfig> {
  if (process.env.DATABASE_URL) {
    return {
      connectionString: process.env.DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 10_000,
    };
  }

  const secretArn = process.env.DATABASE_SECRET_ARN;
  if (!secretArn) {
    throw new Error("DATABASE_URL or DATABASE_SECRET_ARN must be configured");
  }

  const client = new SecretsManagerClient({});
  const response = await client.send(
    new GetSecretValueCommand({ SecretId: secretArn }),
  );
  if (!response.SecretString) throw new Error("The database secret has no string value");

  const secret = JSON.parse(response.SecretString) as DatabaseSecret;
  const host = process.env.DB_HOST ?? secret.host;
  const database = process.env.DB_NAME ?? secret.dbname;
  if (!host || !database || !secret.username || !secret.password) {
    throw new Error("The database connection configuration is incomplete");
  }

  return {
    host,
    port: Number(process.env.DB_PORT ?? secret.port ?? 5432),
    user: secret.username,
    password: secret.password,
    database,
    ssl: { rejectUnauthorized: false },
    max: 5,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  };
}

export async function createEnvironmentRepository(): Promise<PostgresRepository> {
  const pool = new Pool(await poolConfiguration());
  const database: Database = {
    query: async <Row>(text: string, values?: unknown[]) => {
      const result = await pool.query(text, values);
      return { rows: result.rows as Row[], rowCount: result.rowCount };
    },
  };
  return new PostgresRepository(database);
}
