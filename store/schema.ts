export const STATUSES = ["want-to-read", "reading", "finished"] as const;

export type Status = (typeof STATUSES)[number];

export type User = {
  id: number;
  email: string;
};

export type Book = {
  id: number;
  title: string;
  author: string;
  status: Status;
  rating: number | null;
  addedAt: string;
};

export type Note = {
  id: number;
  bookId: number;
  body: string;
  page: number | null;
  createdAt: string;
};

export type Library = {
  books: Book[];
  notes: Note[];
};

export const STATUS_LABELS: Record<Status, string> = {
  "want-to-read": "Want to read",
  reading: "Reading",
  finished: "Finished",
};

export function isStatus(value: unknown): value is Status {
  return (
    typeof value === "string" &&
    (STATUSES as readonly string[]).includes(value)
  );
}

export function emptyLibrary(): Library {
  return { books: [], notes: [] };
}
