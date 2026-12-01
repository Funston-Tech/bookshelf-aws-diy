import { loadEnvConfig } from "@next/env";
import { createApplication } from "./application";
import { createEnvironmentRepository } from "./database";
import { listen } from "./server";

loadEnvConfig(process.cwd());

const port = Number(process.env.API_PORT ?? 3001);
const repository = await createEnvironmentRepository();
const application = createApplication({
  repository,
  sessionTtlSeconds: Number(process.env.SESSION_TTL_SECONDS ?? 604800),
  secureCookie: process.env.COOKIE_SECURE !== "false",
  allowedOrigins: process.env.ALLOWED_ORIGIN ? [process.env.ALLOWED_ORIGIN] : [],
});

await listen(application, port);
console.log(`Library API listening on http://127.0.0.1:${port}`);
