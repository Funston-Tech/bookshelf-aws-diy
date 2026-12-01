import { mkdir } from "node:fs/promises";
import { build } from "esbuild";

await mkdir(".artifacts", { recursive: true });

await build({
  entryPoints: ["lambda/handler.ts"],
  outfile: "dist/lambda/index.cjs",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  sourcemap: false,
  minify: true,
  external: ["pg-native"],
  logLevel: "info",
});
