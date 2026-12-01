import type { Book, Library, Note, Status, User } from "./schema";

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function request<T>(path: string, init?: {
  method?: "POST" | "PATCH" | "DELETE";
  body?: unknown;
}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: init?.method ?? "GET",
      credentials: "same-origin",
      cache: "no-store",
      headers: {
        accept: "application/json",
        ...(init?.body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(init?.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  } catch {
    throw new ApiError("The library API is unavailable.", 0);
  }

  if (response.status === 204) return undefined as T;
  const result: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof result === "object" &&
      result !== null &&
      "error" in result &&
      typeof result.error === "string"
        ? result.error
        : "The library API could not complete the request.";
    throw new ApiError(message, response.status);
  }
  return result as T;
}

export const libraryApi = {
  async me(): Promise<User> {
    return (await request<{ user: User }>("/auth/me")).user;
  },

  async login(email: string, password: string): Promise<User> {
    return (
      await request<{ user: User }>("/auth/login", {
        method: "POST",
        body: { email, password },
      })
    ).user;
  },

  async register(email: string, password: string): Promise<User> {
    return (
      await request<{ user: User }>("/auth/register", {
        method: "POST",
        body: { email, password },
      })
    ).user;
  },

  async logout(): Promise<void> {
    return request<void>("/auth/logout", { method: "POST" });
  },

  async getLibrary(): Promise<Library> {
    return request<Library>("/books");
  },

  async createBook(input: {
    title: string;
    author: string;
    status: Status;
  }): Promise<Book> {
    return (
      await request<{ book: Book }>("/books", { method: "POST", body: input })
    ).book;
  },

  async updateBookStatus(id: number, status: Status): Promise<Book> {
    return (
      await request<{ book: Book }>(`/books/${id}`, {
        method: "PATCH",
        body: { status },
      })
    ).book;
  },

  async createNote(input: {
    bookId: number;
    body: string;
    page: number | null;
  }): Promise<Note> {
    const { bookId, ...note } = input;
    return (
      await request<{ note: Note }>(`/books/${bookId}/notes`, {
        method: "POST",
        body: note,
      })
    ).note;
  },
};
