import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import type { APIGatewayProxyEventV2 } from "aws-lambda";
import { createApplication, type ApiResponse, type Application } from "../lambda/application";
import { apiRequestFromEvent, lambdaResultFromResponse } from "../lambda/aws-adapter";
import { PostgresRepository } from "../lambda/repository";
import { seedDatabase } from "../db/seed";
import type { Book, Library, Note, User } from "../store/schema";
import { createTestDatabase } from "./helpers";

async function call<T = Record<string, unknown>>(
  application: Application,
  method: string,
  path: string,
  body?: unknown,
  cookie?: string,
  headers: Record<string, string | undefined> = {},
): Promise<{ response: ApiResponse; value: T | null }> {
  const response = await application({
    method,
    path,
    headers: {
      cookie,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    response,
    value: response.body ? (JSON.parse(response.body) as T) : null,
  };
}

function sessionCookie(response: ApiResponse): string {
  const cookie = response.cookies?.[0];
  assert.ok(cookie, "Expected a session cookie");
  return cookie.split(";", 1)[0];
}

function syntheticPassword(): string {
  return randomBytes(24).toString("base64url");
}

test("Lambda API authentication, CRUD, ownership, and child relationships", async (t) => {
  const { client, database } = await createTestDatabase();
  const repository = new PostgresRepository(database);
  let currentTime = new Date("2026-08-01T12:00:00.000Z");
  const application = createApplication({
    repository,
    now: () => new Date(currentTime),
    sessionTtlSeconds: 3600,
    secureCookie: true,
    allowedOrigins: ["http://localhost:3000"],
  });
  const password = syntheticPassword();
  const email = "reader@example.test";
  let cookie = "";
  let bookId = 0;
  let noteId = 0;

  try {
    await t.test("rejects library reads and writes without a session", async () => {
      const read = await call(application, "GET", "/books");
      assert.equal(read.response.statusCode, 401);
      const write = await call(application, "POST", "/books", {
        title: "Unread",
        author: "Nobody",
      });
      assert.equal(write.response.statusCode, 401);
    });

    await t.test("rejects cross-site and non-JSON writes", async () => {
      const crossSite = await application({
        method: "POST",
        path: "/auth/logout",
        headers: { origin: "https://cross-site.example" },
      });
      assert.equal(crossSite.statusCode, 403);

      const plainText = await call(
        application,
        "POST",
        "/auth/register",
        { email: "plain@example.test", password: syntheticPassword() },
        undefined,
        { "content-type": "text/plain" },
      );
      assert.equal(plainText.response.statusCode, 415);
    });

    await t.test("registers with a salted password hash and an expiring cookie", async () => {
      const weak = await call(application, "POST", "/auth/register", {
        email,
        password: "short",
      });
      assert.equal(weak.response.statusCode, 400);

      const registered = await call<{ user: User }>(
        application,
        "POST",
        "/auth/register",
        { email: email.toUpperCase(), password },
      );
      assert.equal(registered.response.statusCode, 201);
      assert.equal(registered.value?.user.email, email);
      const setCookie = registered.response.cookies?.[0] ?? "";
      assert.match(setCookie, /HttpOnly/);
      assert.match(setCookie, /Secure/);
      assert.match(setCookie, /SameSite=Lax/);
      assert.match(setCookie, /Max-Age=3600/);
      cookie = sessionCookie(registered.response);

      const users = await database.query<{
        password_hash: string;
        token_hash?: Uint8Array;
      }>("SELECT password_hash FROM users WHERE email = $1", [email]);
      assert.equal(users.rows.length, 1);
      assert.match(users.rows[0].password_hash, /^scrypt\$16384\$8\$1\$/);
      assert.ok(!users.rows[0].password_hash.includes(password));

      const sessions = await database.query<{ token_hash: Uint8Array }>(
        "SELECT token_hash FROM sessions",
      );
      assert.equal(sessions.rows.length, 1);
      assert.equal(sessions.rows[0].token_hash.length, 32);

      const me = await call<{ user: User }>(application, "GET", "/auth/me", undefined, cookie);
      assert.equal(me.response.statusCode, 200);
      assert.equal(me.value?.user.email, email);
    });

    await t.test("creates, reads, and updates books", async () => {
      const created = await call<{ book: Book }>(
        application,
        "POST",
        "/books",
        { title: "A Field Guide", author: "Ada Example", status: "reading" },
        cookie,
      );
      assert.equal(created.response.statusCode, 201);
      assert.equal(created.value?.book.status, "reading");
      assert.equal(created.value?.book.rating, null);
      bookId = created.value?.book.id ?? 0;
      assert.ok(bookId > 0);

      const read = await call<{ book: Book }>(
        application,
        "GET",
        `/books/${bookId}`,
        undefined,
        cookie,
      );
      assert.equal(read.value?.book.title, "A Field Guide");

      const updated = await call<{ book: Book }>(
        application,
        "PATCH",
        `/books/${bookId}`,
        { status: "finished", rating: 5 },
        cookie,
      );
      assert.equal(updated.response.statusCode, 200);
      assert.equal(updated.value?.book.status, "finished");
      assert.equal(updated.value?.book.rating, 5);

      const library = await call<Library>(application, "GET", "/books", undefined, cookie);
      assert.equal(library.value?.books.length, 1);
      assert.equal(library.value?.books[0].status, "finished");

      const invalid = await call(
        application,
        "PATCH",
        `/books/${bookId}`,
        { status: "abandoned" },
        cookie,
      );
      assert.equal(invalid.response.statusCode, 400);
    });

    await t.test("creates, reads, updates, and deletes child notes", async () => {
      const created = await call<{ note: Note }>(
        application,
        "POST",
        `/books/${bookId}/notes`,
        { body: "First observation", page: 12 },
        cookie,
      );
      assert.equal(created.response.statusCode, 201);
      assert.equal(created.value?.note.bookId, bookId);
      noteId = created.value?.note.id ?? 0;

      const listed = await call<{ notes: Note[] }>(
        application,
        "GET",
        `/books/${bookId}/notes`,
        undefined,
        cookie,
      );
      assert.equal(listed.value?.notes.length, 1);

      const updated = await call<{ note: Note }>(
        application,
        "PATCH",
        `/notes/${noteId}`,
        { body: "Revised observation", page: null },
        cookie,
      );
      assert.equal(updated.value?.note.body, "Revised observation");
      assert.equal(updated.value?.note.page, null);

      const read = await call<{ note: Note }>(
        application,
        "GET",
        `/notes/${noteId}`,
        undefined,
        cookie,
      );
      assert.equal(read.value?.note.id, noteId);
    });

    await t.test("keeps every parent and child operation inside the owner's account", async () => {
      const otherPassword = syntheticPassword();
      const other = await call<{ user: User }>(
        application,
        "POST",
        "/auth/register",
        { email: "other@example.test", password: otherPassword },
      );
      assert.equal(other.response.statusCode, 201);
      const otherCookie = sessionCookie(other.response);

      const otherLibrary = await call<Library>(
        application,
        "GET",
        "/books",
        undefined,
        otherCookie,
      );
      assert.equal(otherLibrary.value?.books.length, 0);
      assert.equal(otherLibrary.value?.notes.length, 0);

      for (const attempt of [
        () => call(application, "GET", `/books/${bookId}`, undefined, otherCookie),
        () => call(application, "PATCH", `/books/${bookId}`, { title: "Taken" }, otherCookie),
        () => call(application, "DELETE", `/books/${bookId}`, undefined, otherCookie),
        () => call(application, "GET", `/books/${bookId}/notes`, undefined, otherCookie),
        () => call(application, "POST", `/books/${bookId}/notes`, { body: "Wrong owner" }, otherCookie),
        () => call(application, "GET", `/notes/${noteId}`, undefined, otherCookie),
        () => call(application, "PATCH", `/notes/${noteId}`, { body: "Wrong owner" }, otherCookie),
        () => call(application, "DELETE", `/notes/${noteId}`, undefined, otherCookie),
      ]) {
        assert.equal((await attempt()).response.statusCode, 404);
      }

      const hashes = await database.query<{ password_hash: string }>(
        "SELECT password_hash FROM users ORDER BY id",
      );
      const salts = hashes.rows.map((row) => row.password_hash.split("$")[4]);
      assert.equal(new Set(salts).size, 2);
    });

    await t.test("deletes notes explicitly and cascades remaining notes with their book", async () => {
      const removed = await call(
        application,
        "DELETE",
        `/notes/${noteId}`,
        undefined,
        cookie,
      );
      assert.equal(removed.response.statusCode, 204);
      assert.equal(
        (await call(application, "GET", `/notes/${noteId}`, undefined, cookie)).response.statusCode,
        404,
      );

      await call(
        application,
        "POST",
        `/books/${bookId}/notes`,
        { body: "This note should cascade", page: 99 },
        cookie,
      );
      const deleted = await call(
        application,
        "DELETE",
        `/books/${bookId}`,
        undefined,
        cookie,
      );
      assert.equal(deleted.response.statusCode, 204);

      const children = await database.query<{ count: number | string }>(
        "SELECT COUNT(*)::int AS count FROM notes WHERE book_id = $1",
        [bookId],
      );
      assert.equal(Number(children.rows[0].count), 0);
      assert.equal(
        (await call(application, "GET", `/books/${bookId}`, undefined, cookie)).response.statusCode,
        404,
      );
    });

    await t.test("enforces the child foreign key outside the API too", async () => {
      await assert.rejects(
        database.query(
          "INSERT INTO notes (book_id, body) VALUES ($1, $2)",
          [999999, "Orphan"],
        ),
        (error: unknown) =>
          typeof error === "object" && error !== null && "code" in error && error.code === "23503",
      );
    });

    await t.test("logs out and rejects expired session records", async () => {
      const loggedOut = await call(application, "POST", "/auth/logout", undefined, cookie);
      assert.equal(loggedOut.response.statusCode, 204);
      assert.match(loggedOut.response.cookies?.[0] ?? "", /Max-Age=0/);
      assert.equal(
        (await call(application, "GET", "/books", undefined, cookie)).response.statusCode,
        401,
      );

      const wrong = await call(application, "POST", "/auth/login", {
        email,
        password: syntheticPassword(),
      });
      assert.equal(wrong.response.statusCode, 401);

      const login = await call(application, "POST", "/auth/login", { email, password });
      assert.equal(login.response.statusCode, 200);
      cookie = sessionCookie(login.response);
      currentTime = new Date(currentTime.getTime() + 3601 * 1000);
      assert.equal(
        (await call(application, "GET", "/auth/me", undefined, cookie)).response.statusCode,
        401,
      );
      const sessions = await database.query<{ count: number | string }>(
        `SELECT COUNT(*)::int AS count FROM sessions s
         JOIN users u ON u.id = s.user_id WHERE u.email = $1`,
        [email],
      );
      assert.equal(Number(sessions.rows[0].count), 0);
    });
  } finally {
    await client.close();
  }
});

test("synthetic seeds are repeatable and preserve book-note relationships", async () => {
  const { client, database } = await createTestDatabase();
  const input = { email: "seed@example.test", password: syntheticPassword() };

  try {
    await seedDatabase(database, input);
    await seedDatabase(database, input);

    const counts = await database.query<{
      users: number;
      books: number;
      notes: number;
    }>(
      `SELECT
         (SELECT COUNT(*)::int FROM users) AS users,
         (SELECT COUNT(*)::int FROM books) AS books,
         (SELECT COUNT(*)::int FROM notes) AS notes`,
    );
    assert.deepEqual(counts.rows[0], { users: 1, books: 4, notes: 3 });

    const related = await database.query<{ count: number }>(
      "SELECT COUNT(*)::int AS count FROM notes WHERE book_id = 1",
    );
    assert.equal(related.rows[0].count, 2);

    await assert.rejects(
      seedDatabase(database, {
        email: "other-seed@example.test",
        password: syntheticPassword(),
      }),
      /belongs to another account/,
    );
    const owners = await database.query<{ count: number }>(
      `SELECT COUNT(*)::int AS count FROM books b
       JOIN users u ON u.id = b.user_id WHERE u.email = $1`,
      [input.email],
    );
    assert.equal(owners.rows[0].count, 4);
    const collisionUser = await database.query<{ count: number }>(
      "SELECT COUNT(*)::int AS count FROM users WHERE email = $1",
      ["other-seed@example.test"],
    );
    assert.equal(collisionUser.rows[0].count, 0);

    await database.query("DELETE FROM users WHERE email = $1", [input.email]);
    const remaining = await database.query<{ books: number; notes: number }>(
      `SELECT
         (SELECT COUNT(*)::int FROM books) AS books,
         (SELECT COUNT(*)::int FROM notes) AS notes`,
    );
    assert.deepEqual(remaining.rows[0], { books: 0, notes: 0 });
  } finally {
    await client.close();
  }
});

test("Function URL adapter preserves cookies, headers, paths, and JSON bodies", () => {
  const payload = JSON.stringify({ title: "Adapted" });
  const event = {
    rawPath: "/books/7",
    headers: { Origin: "http://localhost:3000", Cookie: "first=one" },
    cookies: ["bookshelf_session=token", "second=two"],
    requestContext: { http: { method: "POST" } },
    body: Buffer.from(payload).toString("base64"),
    isBase64Encoded: true,
  } as unknown as APIGatewayProxyEventV2;

  const request = apiRequestFromEvent(event);
  assert.equal(request.method, "POST");
  assert.equal(request.path, "/books/7");
  assert.equal(request.headers.origin, "http://localhost:3000");
  assert.equal(request.headers.cookie, "first=one; bookshelf_session=token; second=two");
  assert.equal(request.body, payload);

  const result = lambdaResultFromResponse({
    statusCode: 201,
    headers: { "content-type": "application/json" },
    body: payload,
    cookies: ["bookshelf_session=new; HttpOnly; Secure"],
  });
  assert.equal(result.statusCode, 201);
  assert.equal(result.body, payload);
  assert.deepEqual(result.cookies, ["bookshelf_session=new; HttpOnly; Secure"]);
});
