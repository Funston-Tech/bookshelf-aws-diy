"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { isStatus, useLibrary } from "@/store";

export default function NewBookPage() {
  const { addBook } = useLibrary();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const form = new FormData(event.currentTarget);
    const title = String(form.get("title") ?? "").trim();
    const author = String(form.get("author") ?? "").trim();
    const statusValue = String(form.get("status") ?? "want-to-read");
    const status = isStatus(statusValue) ? statusValue : "want-to-read";

    if (!title || !author) return;

    setPending(true);
    setError(null);
    try {
      await addBook({ title, author, status });
      router.push("/");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The book could not be saved.");
      setPending(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <Link href="/" className="text-sm underline">
        Back
      </Link>

      <h1 className="mt-6 text-2xl font-semibold">Add a book</h1>

      <form onSubmit={onSubmit} className="mt-6 space-y-3">
        <input
          name="title"
          placeholder="Title"
          required
          className="w-full rounded border border-gray-300 px-2 py-1 text-sm"
        />
        <input
          name="author"
          placeholder="Author"
          required
          className="w-full rounded border border-gray-300 px-2 py-1 text-sm"
        />
        <select
          name="status"
          aria-label="Status"
          defaultValue="want-to-read"
          className="rounded border border-gray-300 px-2 py-1 text-sm"
        >
          <option value="want-to-read">want-to-read</option>
          <option value="reading">reading</option>
          <option value="finished">finished</option>
        </select>
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <div>
          <button type="submit" disabled={pending} className="text-sm underline disabled:no-underline">
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </form>
    </main>
  );
}
