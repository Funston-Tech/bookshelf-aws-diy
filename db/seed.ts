import { hashPassword } from "../lambda/auth";
import type { Database } from "../lambda/repository";

const SEED_TIME = "2026-07-22T09:00:00.000Z";

function daysAgo(days: number): string {
  return new Date(Date.parse(SEED_TIME) - days * 86_400_000).toISOString();
}

const books = [
  [1, "The Left Hand of Darkness", "Ursula K. Le Guin", "finished", 5, daysAgo(60)],
  [2, "Piranesi", "Susanna Clarke", "reading", null, daysAgo(21)],
  [3, "The Order of Time", "Carlo Rovelli", "want-to-read", null, daysAgo(9)],
  [4, "Station Eleven", "Emily St. John Mandel", "want-to-read", null, daysAgo(3)],
] as const;

const notes = [
  [1, 1, "The winter setting does so much work here.", 48, daysAgo(58)],
  [2, 1, "Ended up rereading the last three chapters.", null, daysAgo(55)],
  [3, 2, "Keeping a list of the statues as they come up.", 32, daysAgo(19)],
] as const;

export async function seedDatabase(
  database: Database,
  input: { email: string; password: string },
): Promise<void> {
  const email = input.email.trim().toLowerCase();
  if (!email || input.password.length < 12) {
    throw new Error("SEED_EMAIL is required and SEED_PASSWORD must have at least 12 characters");
  }

  await database.query("BEGIN");
  try {
    const passwordHash = await hashPassword(input.password);
    const userResult = await database.query<{ id: number | string }>(
      `INSERT INTO users (email, password_hash, created_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
       RETURNING id`,
      [email, passwordHash, SEED_TIME],
    );
    const userId = Number(userResult.rows[0].id);

    for (const [id, title, author, status, rating, addedAt] of books) {
      const result = await database.query(
        `INSERT INTO books (id, user_id, title, author, status, rating, added_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (id) DO UPDATE SET
           title = EXCLUDED.title,
           author = EXCLUDED.author,
           status = EXCLUDED.status,
           rating = EXCLUDED.rating,
           added_at = EXCLUDED.added_at
         WHERE books.user_id = EXCLUDED.user_id
         RETURNING id`,
        [id, userId, title, author, status, rating, addedAt],
      );
      if (result.rowCount !== 1) {
        throw new Error(`Seed book ID ${id} belongs to another account`);
      }
    }

    for (const [id, bookId, body, page, createdAt] of notes) {
      const result = await database.query(
        `INSERT INTO notes (id, book_id, body, page, created_at)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO UPDATE SET
           body = EXCLUDED.body,
           page = EXCLUDED.page,
           created_at = EXCLUDED.created_at
         WHERE notes.book_id = EXCLUDED.book_id
         RETURNING id`,
        [id, bookId, body, page, createdAt],
      );
      if (result.rowCount !== 1) {
        throw new Error(`Seed note ID ${id} belongs to another book`);
      }
    }

    for (const table of ["users", "books", "notes"]) {
      await database.query(
        `SELECT setval(
           pg_get_serial_sequence('${table}', 'id'),
           (SELECT COALESCE(MAX(id), 1) FROM ${table})
         )`,
      );
    }

    await database.query("COMMIT");
  } catch (error) {
    await database.query("ROLLBACK");
    throw error;
  }
}
