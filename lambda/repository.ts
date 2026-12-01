import {
  isStatus,
  type Book,
  type Note,
  type Status,
  type User,
} from "../store/schema";

export type QueryResult<Row> = {
  rows: Row[];
  rowCount: number | null;
};

export type Database = {
  query<Row>(text: string, values?: unknown[]): Promise<QueryResult<Row>>;
};

export type UserCredentials = {
  user: User;
  passwordHash: string;
};

export type CreateBookInput = {
  title: string;
  author: string;
  status: Status;
  rating: number | null;
};

export type UpdateBookInput = Partial<CreateBookInput>;

export type CreateNoteInput = {
  bookId: number;
  body: string;
  page: number | null;
};

export type UpdateNoteInput = Partial<Pick<CreateNoteInput, "body" | "page">>;

export interface LibraryRepository {
  findUserByEmail(email: string): Promise<UserCredentials | null>;
  createUser(email: string, passwordHash: string): Promise<User>;
  findUserBySession(tokenHash: Uint8Array, now: Date): Promise<User | null>;
  createSession(
    userId: number,
    tokenHash: Uint8Array,
    createdAt: Date,
    expiresAt: Date,
  ): Promise<void>;
  deleteSession(tokenHash: Uint8Array): Promise<void>;
  deleteExpiredSessions(now: Date): Promise<void>;

  listBooks(userId: number): Promise<Book[]>;
  getBook(userId: number, bookId: number): Promise<Book | null>;
  createBook(userId: number, input: CreateBookInput): Promise<Book>;
  updateBook(
    userId: number,
    bookId: number,
    input: UpdateBookInput,
  ): Promise<Book | null>;
  deleteBook(userId: number, bookId: number): Promise<boolean>;

  listNotes(userId: number, bookId?: number): Promise<Note[]>;
  getNote(userId: number, noteId: number): Promise<Note | null>;
  createNote(userId: number, input: CreateNoteInput): Promise<Note | null>;
  updateNote(
    userId: number,
    noteId: number,
    input: UpdateNoteInput,
  ): Promise<Note | null>;
  deleteNote(userId: number, noteId: number): Promise<boolean>;
}

type BookRow = {
  id: number | string;
  title: string;
  author: string;
  status: string;
  rating: number | string | null;
  added_at: Date | string;
};

type NoteRow = {
  id: number | string;
  book_id: number | string;
  body: string;
  page: number | string | null;
  created_at: Date | string;
};

type UserRow = {
  id: number | string;
  email: string;
};

const BOOK_COLUMNS = "id, title, author, status, rating, added_at";
const NOTE_COLUMNS = "n.id, n.book_id, n.body, n.page, n.created_at";

function iso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function userFromRow(row: UserRow): User {
  return { id: Number(row.id), email: row.email };
}

function bookFromRow(row: BookRow): Book {
  if (!isStatus(row.status)) throw new Error("Invalid book status in database");

  return {
    id: Number(row.id),
    title: row.title,
    author: row.author,
    status: row.status,
    rating: row.rating === null ? null : Number(row.rating),
    addedAt: iso(row.added_at),
  };
}

function noteFromRow(row: NoteRow): Note {
  return {
    id: Number(row.id),
    bookId: Number(row.book_id),
    body: row.body,
    page: row.page === null ? null : Number(row.page),
    createdAt: iso(row.created_at),
  };
}

export function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "23505"
  );
}

export class PostgresRepository implements LibraryRepository {
  constructor(private readonly database: Database) {}

  async findUserByEmail(email: string): Promise<UserCredentials | null> {
    const result = await this.database.query<UserRow & { password_hash: string }>(
      "SELECT id, email, password_hash FROM users WHERE email = $1",
      [email],
    );
    const row = result.rows[0];
    return row
      ? { user: userFromRow(row), passwordHash: row.password_hash }
      : null;
  }

  async createUser(email: string, passwordHash: string): Promise<User> {
    const result = await this.database.query<UserRow>(
      "INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id, email",
      [email, passwordHash],
    );
    return userFromRow(result.rows[0]);
  }

  async findUserBySession(
    tokenHash: Uint8Array,
    now: Date,
  ): Promise<User | null> {
    const result = await this.database.query<UserRow>(
      `SELECT u.id, u.email
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > $2`,
      [tokenHash, now],
    );
    const row = result.rows[0];
    if (!row) {
      await this.deleteSession(tokenHash);
      return null;
    }
    return userFromRow(row);
  }

  async createSession(
    userId: number,
    tokenHash: Uint8Array,
    createdAt: Date,
    expiresAt: Date,
  ): Promise<void> {
    await this.database.query(
      `INSERT INTO sessions (token_hash, user_id, created_at, expires_at)
       VALUES ($1, $2, $3, $4)`,
      [tokenHash, userId, createdAt, expiresAt],
    );
  }

  async deleteSession(tokenHash: Uint8Array): Promise<void> {
    await this.database.query("DELETE FROM sessions WHERE token_hash = $1", [
      tokenHash,
    ]);
  }

  async deleteExpiredSessions(now: Date): Promise<void> {
    await this.database.query("DELETE FROM sessions WHERE expires_at <= $1", [
      now,
    ]);
  }

  async listBooks(userId: number): Promise<Book[]> {
    const result = await this.database.query<BookRow>(
      `SELECT ${BOOK_COLUMNS} FROM books
       WHERE user_id = $1 ORDER BY added_at DESC, id DESC`,
      [userId],
    );
    return result.rows.map(bookFromRow);
  }

  async getBook(userId: number, bookId: number): Promise<Book | null> {
    const result = await this.database.query<BookRow>(
      `SELECT ${BOOK_COLUMNS} FROM books WHERE user_id = $1 AND id = $2`,
      [userId, bookId],
    );
    return result.rows[0] ? bookFromRow(result.rows[0]) : null;
  }

  async createBook(userId: number, input: CreateBookInput): Promise<Book> {
    const result = await this.database.query<BookRow>(
      `INSERT INTO books (user_id, title, author, status, rating)
       VALUES ($1, $2, $3, $4, $5) RETURNING ${BOOK_COLUMNS}`,
      [userId, input.title, input.author, input.status, input.rating],
    );
    return bookFromRow(result.rows[0]);
  }

  async updateBook(
    userId: number,
    bookId: number,
    input: UpdateBookInput,
  ): Promise<Book | null> {
    const values: unknown[] = [userId, bookId];
    const assignments: string[] = [];
    const set = (column: string, value: unknown) => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };

    if (input.title !== undefined) set("title", input.title);
    if (input.author !== undefined) set("author", input.author);
    if (input.status !== undefined) set("status", input.status);
    if (input.rating !== undefined) set("rating", input.rating);
    if (assignments.length === 0) return this.getBook(userId, bookId);

    const result = await this.database.query<BookRow>(
      `UPDATE books SET ${assignments.join(", ")}
       WHERE user_id = $1 AND id = $2 RETURNING ${BOOK_COLUMNS}`,
      values,
    );
    return result.rows[0] ? bookFromRow(result.rows[0]) : null;
  }

  async deleteBook(userId: number, bookId: number): Promise<boolean> {
    const result = await this.database.query(
      "DELETE FROM books WHERE user_id = $1 AND id = $2",
      [userId, bookId],
    );
    return result.rowCount === 1;
  }

  async listNotes(userId: number, bookId?: number): Promise<Note[]> {
    const values: unknown[] = [userId];
    const bookFilter = bookId === undefined ? "" : "AND n.book_id = $2";
    if (bookId !== undefined) values.push(bookId);

    const result = await this.database.query<NoteRow>(
      `SELECT ${NOTE_COLUMNS}
       FROM notes n JOIN books b ON b.id = n.book_id
       WHERE b.user_id = $1 ${bookFilter}
       ORDER BY n.created_at ASC, n.id ASC`,
      values,
    );
    return result.rows.map(noteFromRow);
  }

  async getNote(userId: number, noteId: number): Promise<Note | null> {
    const result = await this.database.query<NoteRow>(
      `SELECT ${NOTE_COLUMNS}
       FROM notes n JOIN books b ON b.id = n.book_id
       WHERE b.user_id = $1 AND n.id = $2`,
      [userId, noteId],
    );
    return result.rows[0] ? noteFromRow(result.rows[0]) : null;
  }

  async createNote(
    userId: number,
    input: CreateNoteInput,
  ): Promise<Note | null> {
    const result = await this.database.query<NoteRow>(
      `INSERT INTO notes AS n (book_id, body, page)
       SELECT b.id, $2, $3 FROM books b
       WHERE b.user_id = $1 AND b.id = $4
       RETURNING n.id, n.book_id, n.body, n.page, n.created_at`,
      [userId, input.body, input.page, input.bookId],
    );
    return result.rows[0] ? noteFromRow(result.rows[0]) : null;
  }

  async updateNote(
    userId: number,
    noteId: number,
    input: UpdateNoteInput,
  ): Promise<Note | null> {
    const values: unknown[] = [userId, noteId];
    const assignments: string[] = [];
    const set = (column: string, value: unknown) => {
      values.push(value);
      assignments.push(`${column} = $${values.length}`);
    };

    if (input.body !== undefined) set("body", input.body);
    if (input.page !== undefined) set("page", input.page);
    if (assignments.length === 0) return this.getNote(userId, noteId);

    const result = await this.database.query<NoteRow>(
      `UPDATE notes n SET ${assignments.join(", ")}
       FROM books b
       WHERE n.book_id = b.id AND b.user_id = $1 AND n.id = $2
       RETURNING n.id, n.book_id, n.body, n.page, n.created_at`,
      values,
    );
    return result.rows[0] ? noteFromRow(result.rows[0]) : null;
  }

  async deleteNote(userId: number, noteId: number): Promise<boolean> {
    const result = await this.database.query(
      `DELETE FROM notes n USING books b
       WHERE n.book_id = b.id AND b.user_id = $1 AND n.id = $2`,
      [userId, noteId],
    );
    return result.rowCount === 1;
  }
}
