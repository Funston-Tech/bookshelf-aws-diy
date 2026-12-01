import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright-core";
import { createApplication } from "../lambda/application";
import { PostgresRepository } from "../lambda/repository";
import { listen } from "../lambda/server";
import { seedDatabase } from "../db/seed";
import { createTestDatabase } from "./helpers";

const executablePath = process.env.CHROME_BIN;
if (!executablePath) throw new Error("CHROME_BIN must point to an installed Chrome or Chromium browser");

const webPort = Number(process.env.BROWSER_TEST_PORT ?? 3100);
const origin = `http://127.0.0.1:${webPort}`;
const email = `browser-${randomBytes(6).toString("hex")}@example.test`;
const password = randomBytes(24).toString("base64url");
const artifacts = path.join(process.cwd(), ".artifacts", "browser");
await mkdir(artifacts, { recursive: true });

const { client, database } = await createTestDatabase();
const application = createApplication({
  repository: new PostgresRepository(database),
  sessionTtlSeconds: 3600,
  secureCookie: false,
  allowedOrigins: [origin],
});
const api = await listen(application, 0);
const web = spawn(
  process.execPath,
  [
    path.join(process.cwd(), "node_modules", "next", "dist", "bin", "next"),
    "dev",
    "--hostname",
    "127.0.0.1",
    "--port",
    String(webPort),
  ],
  {
    cwd: process.cwd(),
    env: {
      ...process.env,
      BOOKSHELF_API_URL: `http://127.0.0.1:${api.port}`,
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  },
);
let webOutput = "";
web.stdout.on("data", (chunk: Buffer) => {
  webOutput = `${webOutput}${chunk.toString()}`.slice(-20_000);
});
web.stderr.on("data", (chunk: Buffer) => {
  webOutput = `${webOutput}${chunk.toString()}`.slice(-20_000);
});

let browser: Awaited<ReturnType<typeof chromium.launch>> | undefined;

try {
  let ready = false;
  for (let attempt = 0; attempt < 240; attempt += 1) {
    if (web.exitCode !== null) throw new Error(`Next.js exited early:\n${webOutput}`);
    try {
      await fetch(origin);
      ready = true;
      break;
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  if (!ready) throw new Error(`Next.js did not start:\n${webOutput}`);

  browser = await chromium.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox"],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const browserApiRequests: string[] = [];
  const directApiRequests: string[] = [];
  page.on("request", (request) => {
    const url = new URL(request.url());
    if (url.origin === origin && url.pathname.startsWith("/api/")) {
      browserApiRequests.push(`${request.method()} ${url.pathname}`);
    }
    if (url.origin === `http://127.0.0.1:${api.port}`) directApiRequests.push(url.href);
  });

  await page.goto(origin);
  await page.getByRole("button", { name: "Create an account", exact: true }).click();
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Create account", exact: true }).click();
  await page.getByRole("heading", { name: "Reading list", exact: true }).waitFor();
  await page.getByText("Nothing here yet. Add the first book.", { exact: true }).waitFor();

  await seedDatabase(database, { email, password });
  await page.reload();
  await page.getByText("The Left Hand of Darkness", { exact: true }).waitFor();
  await page.getByText("Station Eleven", { exact: true }).waitFor();

  const mainLayout = await page.locator("main").evaluate((element) => {
    const style = getComputedStyle(element);
    return {
      maxWidth: style.maxWidth,
      paddingLeft: style.paddingLeft,
      paddingTop: style.paddingTop,
      titleSize: getComputedStyle(element.querySelector("h1")!).fontSize,
    };
  });
  assert.deepEqual(mainLayout, {
    maxWidth: "672px",
    paddingLeft: "24px",
    paddingTop: "48px",
    titleSize: "24px",
  });
  await page.screenshot({ path: path.join(artifacts, "reading-list.png"), fullPage: true });

  await page.getByRole("link", { name: "Add a book", exact: true }).click();
  await page.getByPlaceholder("Title", { exact: true }).fill("The Master and Margarita");
  await page.getByPlaceholder("Author", { exact: true }).fill("Mikhail Bulgakov");
  await page.getByLabel("Status").selectOption("reading");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await page.waitForURL((url) => url.origin === origin && url.pathname === "/");
  await page.getByText("The Master and Margarita", { exact: true }).click();

  await page.getByPlaceholder("Add a note", { exact: true }).fill("A note saved through the API.");
  await page.getByPlaceholder("Page", { exact: true }).fill("42");
  await page.getByRole("button", { name: "Save note", exact: true }).click();
  await page.getByText("A note saved through the API.", { exact: false }).waitFor();

  const patchResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "PATCH" &&
      new URL(response.url()).pathname.startsWith("/api/books/"),
  );
  const refreshResponse = page.waitForResponse(
    (response) =>
      response.request().method() === "GET" &&
      new URL(response.url()).pathname === "/api/books",
  );
  await page.locator("select").selectOption("finished");
  await Promise.all([patchResponse, refreshResponse]);

  await page.reload();
  await page.getByText("A note saved through the API.", { exact: false }).waitFor();
  assert.equal(await page.locator("select").inputValue(), "finished");
  await page.screenshot({ path: path.join(artifacts, "book-notes.png"), fullPage: true });

  const stored = await database.query<{ title: string; status: string; notes: number }>(
    `SELECT b.title, b.status, COUNT(n.id)::int AS notes
     FROM books b JOIN users u ON u.id = b.user_id
     LEFT JOIN notes n ON n.book_id = b.id
     WHERE u.email = $1 AND b.title = $2
     GROUP BY b.id, b.title, b.status`,
    [email, "The Master and Margarita"],
  );
  assert.deepEqual(stored.rows[0], {
    title: "The Master and Margarita",
    status: "finished",
    notes: 1,
  });

  assert.equal(await page.evaluate(() => localStorage.length), 0);
  assert.equal(directApiRequests.length, 0);
  assert.ok(browserApiRequests.includes("POST /api/books"));
  assert.ok(browserApiRequests.some((entry) => /^POST \/api\/books\/\d+\/notes$/.test(entry)));
  assert.ok(browserApiRequests.some((entry) => /^PATCH \/api\/books\/\d+$/.test(entry)));

  await page.getByRole("link", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await page.getByRole("heading", { name: "Sign in", exact: true }).waitFor();

  console.log("Browser registration, seeded reads, book creation, note creation, status update, reload persistence, and sign-out passed.");
  console.log(`Screenshots: ${artifacts}`);
} catch (error) {
  console.error(webOutput);
  throw error;
} finally {
  await browser?.close();
  web.kill("SIGTERM");
  await new Promise<void>((resolve) => {
    if (web.exitCode !== null) resolve();
    else web.once("exit", () => resolve());
  });
  await new Promise<void>((resolve, reject) =>
    api.server.close((error) => (error ? reject(error) : resolve())),
  );
  await client.close();
}
