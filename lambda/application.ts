import {
  clearSessionCookie,
  createSessionToken,
  hashPassword,
  hashSessionToken,
  sessionCookie,
  sessionTokenFromCookie,
  verifyPassword,
} from "./auth";
import {
  isUniqueViolation,
  type CreateBookInput,
  type CreateNoteInput,
  type LibraryRepository,
  type UpdateBookInput,
  type UpdateNoteInput,
} from "./repository";
import { isStatus, type User } from "../store/schema";

export type ApiRequest = {
  method: string;
  path: string;
  headers: Record<string, string | undefined>;
  body?: string;
};

export type ApiResponse = {
  statusCode: number;
  headers: Record<string, string>;
  body: string;
  cookies?: string[];
};

export type Application = (request: ApiRequest) => Promise<ApiResponse>;

export type ApplicationOptions = {
  repository: LibraryRepository;
  now?: () => Date;
  sessionTtlSeconds?: number;
  secureCookie?: boolean;
  allowedOrigins?: string[];
};

class HttpError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

function json(statusCode: number, value: unknown, cookies?: string[]): ApiResponse {
  return {
    statusCode,
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "no-store",
    },
    body: JSON.stringify(value),
    ...(cookies ? { cookies } : {}),
  };
}

function empty(statusCode: number, cookies?: string[]): ApiResponse {
  return {
    statusCode,
    headers: { "cache-control": "no-store" },
    body: "",
    ...(cookies ? { cookies } : {}),
  };
}

function bodyObject(body: string | undefined): Record<string, unknown> {
  if (!body || body.length > 64 * 1024) {
    throw new HttpError(400, "A JSON body smaller than 64 KiB is required.");
  }

  try {
    const value: unknown = JSON.parse(body);
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new Error("not an object");
    }
    return value as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "The request body must be a JSON object.");
  }
}

function requiredText(
  value: unknown,
  field: string,
  maximumLength: number,
): string {
  if (typeof value !== "string") {
    throw new HttpError(400, `${field} is required.`);
  }
  const text = value.trim();
  if (!text || text.length > maximumLength) {
    throw new HttpError(
      400,
      `${field} must contain between 1 and ${maximumLength} characters.`,
    );
  }
  return text;
}

function emailFrom(value: unknown): string {
  const email = requiredText(value, "Email", 320).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpError(400, "Email must be a valid email address.");
  }
  return email;
}

function passwordFrom(value: unknown): string {
  if (typeof value !== "string" || value.length < 12 || value.length > 1024) {
    throw new HttpError(400, "Password must contain between 12 and 1024 characters.");
  }
  return value;
}

function idFrom(value: string | undefined): number {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) {
    throw new HttpError(404, "Not found.");
  }
  return id;
}

function ratingFrom(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 5) {
    throw new HttpError(400, "Rating must be null or a whole number from 1 to 5.");
  }
  return Number(value);
}

function pageFrom(value: unknown): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || Number(value) < 1 || Number(value) > 2_147_483_647) {
    throw new HttpError(400, "Page must be null or a positive whole number.");
  }
  return Number(value);
}

function createBookInput(body: Record<string, unknown>): CreateBookInput {
  const status = body.status ?? "want-to-read";
  if (!isStatus(status)) throw new HttpError(400, "Status is not valid.");
  return {
    title: requiredText(body.title, "Title", 300),
    author: requiredText(body.author, "Author", 300),
    status,
    rating: ratingFrom(body.rating),
  };
}

function updateBookInput(body: Record<string, unknown>): UpdateBookInput {
  const input: UpdateBookInput = {};
  if ("title" in body) input.title = requiredText(body.title, "Title", 300);
  if ("author" in body) input.author = requiredText(body.author, "Author", 300);
  if ("status" in body) {
    if (!isStatus(body.status)) throw new HttpError(400, "Status is not valid.");
    input.status = body.status;
  }
  if ("rating" in body) input.rating = ratingFrom(body.rating);
  if (Object.keys(input).length === 0) {
    throw new HttpError(400, "No supported book fields were provided.");
  }
  return input;
}

function createNoteInput(
  bookId: number,
  body: Record<string, unknown>,
): CreateNoteInput {
  return {
    bookId,
    body: requiredText(body.body, "Note", 10_000),
    page: pageFrom(body.page),
  };
}

function updateNoteInput(body: Record<string, unknown>): UpdateNoteInput {
  const input: UpdateNoteInput = {};
  if ("body" in body) input.body = requiredText(body.body, "Note", 10_000);
  if ("page" in body) input.page = pageFrom(body.page);
  if (Object.keys(input).length === 0) {
    throw new HttpError(400, "No supported note fields were provided.");
  }
  return input;
}

export function createApplication(options: ApplicationOptions): Application {
  const repository = options.repository;
  const now = options.now ?? (() => new Date());
  const sessionTtlSeconds = options.sessionTtlSeconds ?? 7 * 24 * 60 * 60;
  const secureCookie = options.secureCookie ?? true;
  const allowedOrigins = options.allowedOrigins ?? [];

  if (
    !Number.isInteger(sessionTtlSeconds) ||
    sessionTtlSeconds < 1 ||
    sessionTtlSeconds > 365 * 24 * 60 * 60
  ) {
    throw new Error("SESSION_TTL_SECONDS must be a positive integer no greater than one year");
  }

  async function authenticatedUser(request: ApiRequest): Promise<User> {
    const token = sessionTokenFromCookie(request.headers.cookie);
    if (!token) throw new HttpError(401, "Sign in is required.");
    const user = await repository.findUserBySession(hashSessionToken(token), now());
    if (!user) throw new HttpError(401, "The session has expired or is not valid.");
    return user;
  }

  async function startSession(user: User): Promise<string> {
    const createdAt = now();
    const expiresAt = new Date(createdAt.getTime() + sessionTtlSeconds * 1000);
    const token = createSessionToken();
    await repository.deleteExpiredSessions(createdAt);
    await repository.createSession(
      user.id,
      hashSessionToken(token),
      createdAt,
      expiresAt,
    );
    return sessionCookie(token, expiresAt, sessionTtlSeconds, secureCookie);
  }

  return async (request: ApiRequest): Promise<ApiResponse> => {
    try {
      const method = request.method.toUpperCase();
      const origin = request.headers.origin;
      if (origin && !allowedOrigins.includes(origin)) {
        throw new HttpError(403, "The request origin is not allowed.");
      }

      const path = request.path.length > 1 ? request.path.replace(/\/+$/, "") : request.path;
      const segments = path.split("/").filter(Boolean).map(decodeURIComponent);
      const body = () => {
        const contentType = request.headers["content-type"]
          ?.split(";", 1)[0]
          .trim()
          .toLowerCase();
        if (contentType !== "application/json") {
          throw new HttpError(415, "Content-Type must be application/json.");
        }
        return bodyObject(request.body);
      };

      if (segments[0] === "auth" && segments.length === 2) {
        const action = segments[1];

        if (action === "register" && method === "POST") {
          const input = body();
          const email = emailFrom(input.email);
          const password = passwordFrom(input.password);
          if (await repository.findUserByEmail(email)) {
            throw new HttpError(409, "An account with that email already exists.");
          }

          try {
            const user = await repository.createUser(email, await hashPassword(password));
            return json(201, { user }, [await startSession(user)]);
          } catch (error) {
            if (isUniqueViolation(error)) {
              throw new HttpError(409, "An account with that email already exists.");
            }
            throw error;
          }
        }

        if (action === "login" && method === "POST") {
          const input = body();
          const email = emailFrom(input.email);
          const password = passwordFrom(input.password);
          const credentials = await repository.findUserByEmail(email);
          if (
            !credentials ||
            !(await verifyPassword(password, credentials.passwordHash))
          ) {
            throw new HttpError(401, "Email or password is incorrect.");
          }
          return json(200, { user: credentials.user }, [
            await startSession(credentials.user),
          ]);
        }

        if (action === "logout" && method === "POST") {
          const token = sessionTokenFromCookie(request.headers.cookie);
          if (token) await repository.deleteSession(hashSessionToken(token));
          return empty(204, [clearSessionCookie(secureCookie)]);
        }

        if (action === "me" && method === "GET") {
          return json(200, { user: await authenticatedUser(request) });
        }
      }

      const user = await authenticatedUser(request);

      if (segments[0] === "books" && segments.length === 1) {
        if (method === "GET") {
          const [books, notes] = await Promise.all([
            repository.listBooks(user.id),
            repository.listNotes(user.id),
          ]);
          return json(200, { books, notes });
        }
        if (method === "POST") {
          const book = await repository.createBook(user.id, createBookInput(body()));
          return json(201, { book });
        }
      }

      if (segments[0] === "books" && segments.length >= 2) {
        const bookId = idFrom(segments[1]);

        if (segments.length === 2) {
          if (method === "GET") {
            const book = await repository.getBook(user.id, bookId);
            if (!book) throw new HttpError(404, "Book not found.");
            return json(200, { book });
          }
          if (method === "PATCH") {
            const book = await repository.updateBook(
              user.id,
              bookId,
              updateBookInput(body()),
            );
            if (!book) throw new HttpError(404, "Book not found.");
            return json(200, { book });
          }
          if (method === "DELETE") {
            if (!(await repository.deleteBook(user.id, bookId))) {
              throw new HttpError(404, "Book not found.");
            }
            return empty(204);
          }
        }

        if (segments.length === 3 && segments[2] === "notes") {
          if (method === "GET") {
            if (!(await repository.getBook(user.id, bookId))) {
              throw new HttpError(404, "Book not found.");
            }
            return json(200, { notes: await repository.listNotes(user.id, bookId) });
          }
          if (method === "POST") {
            const note = await repository.createNote(
              user.id,
              createNoteInput(bookId, body()),
            );
            if (!note) throw new HttpError(404, "Book not found.");
            return json(201, { note });
          }
        }
      }

      if (segments[0] === "notes" && segments.length === 2) {
        const noteId = idFrom(segments[1]);
        if (method === "GET") {
          const note = await repository.getNote(user.id, noteId);
          if (!note) throw new HttpError(404, "Note not found.");
          return json(200, { note });
        }
        if (method === "PATCH") {
          const note = await repository.updateNote(
            user.id,
            noteId,
            updateNoteInput(body()),
          );
          if (!note) throw new HttpError(404, "Note not found.");
          return json(200, { note });
        }
        if (method === "DELETE") {
          if (!(await repository.deleteNote(user.id, noteId))) {
            throw new HttpError(404, "Note not found.");
          }
          return empty(204);
        }
      }

      throw new HttpError(404, "Not found.");
    } catch (error) {
      if (error instanceof HttpError) {
        return json(error.statusCode, { error: error.message });
      }
      console.error("Library API request failed", error);
      return json(500, { error: "The library API could not complete the request." });
    }
  };
}
