"use client";

import { useState } from "react";

export type AuthMode = "login" | "register";

export function AuthForm({
  onAuthenticate,
}: {
  onAuthenticate: (mode: AuthMode, email: string, password: string) => Promise<void>;
}) {
  const [mode, setMode] = useState<AuthMode>("login");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const email = String(data.get("email") ?? "").trim();
    const password = String(data.get("password") ?? "");

    setPending(true);
    setError(null);
    try {
      await onAuthenticate(mode, email, password);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Authentication failed.");
      setPending(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <h1 className="text-2xl font-semibold">Reading list</h1>
      <p className="mt-2 text-sm text-gray-500">Sign in to your shelf.</p>

      <h2 className="mt-10 text-lg font-medium">
        {mode === "login" ? "Sign in" : "Create an account"}
      </h2>
      <form onSubmit={onSubmit} className="mt-6 space-y-3">
        <label className="block text-sm">
          Email
          <input
            type="email"
            name="email"
            autoComplete="email"
            required
            className="mt-1 block w-full rounded border border-gray-300 px-2 py-1 text-sm"
          />
        </label>
        <label className="block text-sm">
          Password
          <input
            type="password"
            name="password"
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            minLength={12}
            required
            className="mt-1 block w-full rounded border border-gray-300 px-2 py-1 text-sm"
          />
        </label>
        {mode === "register" ? (
          <p className="text-xs text-gray-500">Use at least 12 characters.</p>
        ) : null}
        {error ? (
          <p role="alert" className="text-sm text-red-700">
            {error}
          </p>
        ) : null}
        <div>
          <button type="submit" disabled={pending} className="text-sm underline disabled:no-underline">
            {pending ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </div>
      </form>

      <button
        type="button"
        className="mt-6 text-sm underline"
        onClick={() => {
          setMode(mode === "login" ? "register" : "login");
          setError(null);
        }}
      >
        {mode === "login" ? "Create an account" : "Use an existing account"}
      </button>
    </main>
  );
}
