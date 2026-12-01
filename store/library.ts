import type { Library, Book, Note } from "./schema";

export function listBooks(library: Library): Book[] {
  return [...library.books].sort((a, b) => b.addedAt.localeCompare(a.addedAt));
}

export function getBook(library: Library, id: number): Book | null {
  return library.books.find((book) => book.id === id) ?? null;
}

export function listNotes(library: Library, bookId: number): Note[] {
  return library.notes
    .filter((note) => note.bookId === bookId)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}
