"use client";

import Link from "next/link";
import { useState } from "react";
import { STATUS_LABELS, useLibrary } from "@/store";

export default function Home() {
  const { books, logout } = useLibrary();
  const [signingOut, setSigningOut] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onLogout() {
    setSigningOut(true);
    setError(null);
    try {
      await logout();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Sign out failed.");
      setSigningOut(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <div className="mb-8 flex items-baseline justify-between">
        <h1 className="text-2xl font-semibold">Reading list</h1>
        <div className="flex items-baseline gap-4">
          <Link href="/books/new" className="text-sm underline">
            Add a book
          </Link>
          <button
            type="button"
            onClick={() => void onLogout()}
            disabled={signingOut}
            className="text-sm underline disabled:no-underline"
          >
            {signingOut ? "Signing out…" : "Sign out"}
          </button>
        </div>
      </div>

      {error ? (
        <p role="alert" className="mb-4 text-sm text-red-700">
          {error}
        </p>
      ) : null}

      {books.length === 0 ? (
        <p className="text-sm text-gray-500">
          Nothing here yet. Add the first book.
        </p>
      ) : (
        <ul className="divide-y divide-gray-200">
          {books.map((book) => (
            <li key={book.id} className="py-3">
              <Link href={`/books/${book.id}`} className="hover:underline">
                <span className="font-medium">{book.title}</span>
                <span className="text-gray-500"> — {book.author}</span>
              </Link>
              <div className="mt-1 text-xs text-gray-500">
                {STATUS_LABELS[book.status] ?? book.status}
                {book.rating ? ` · ${book.rating}/5` : ""}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
