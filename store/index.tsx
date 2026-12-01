"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from "react";
import { ApiError, libraryApi } from "./api";
import { AuthForm, type AuthMode } from "./auth-form";
import * as library from "./library";
import {
  emptyLibrary,
  type Book,
  type Library,
  type Note,
  type Status,
  type User,
} from "./schema";

export type { Book, Library, Note, User } from "./schema";
export { STATUSES, STATUS_LABELS, isStatus } from "./schema";

export type LibraryApi = {
  user: User;
  books: Book[];
  getBook: (id: number) => Book | null;
  notesFor: (bookId: number) => Note[];
  addBook: (input: { title: string; author: string; status: Status }) => Promise<void>;
  addNote: (input: { bookId: number; body: string; page: number | null }) => Promise<void>;
  setStatus: (id: number, status: Status) => Promise<void>;
  logout: () => Promise<void>;
};

type Authenticate = (
  mode: AuthMode,
  email: string,
  password: string,
) => Promise<void>;

const LibraryContext = createContext<LibraryApi | null>(null);

type Phase = "loading" | "unauthenticated" | "authenticated" | "error";

export function useLibrary(): LibraryApi {
  const api = useContext(LibraryContext);
  if (!api) throw new Error("useLibrary must be used inside <LibraryProvider>");
  return api;
}

export function LibraryProvider({ children }: { children: React.ReactNode }) {
  const [phase, setPhase] = useState<Phase>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [state, setState] = useState<Library>(emptyLibrary);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadAttempt, setLoadAttempt] = useState(0);

  const showSignedOut = useCallback(() => {
    setUser(null);
    setState(emptyLibrary());
    setPhase("unauthenticated");
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      try {
        const currentUser = await libraryApi.me();
        const currentLibrary = await libraryApi.getLibrary();
        if (cancelled) return;
        setUser(currentUser);
        setState(currentLibrary);
        setPhase("authenticated");
      } catch (error) {
        if (cancelled) return;
        if (error instanceof ApiError && error.status === 401) {
          showSignedOut();
        } else {
          setLoadError(error instanceof Error ? error.message : "The shelf could not be loaded.");
          setPhase("error");
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [loadAttempt, showSignedOut]);

  function retry() {
    setPhase("loading");
    setLoadError(null);
    setLoadAttempt((attempt) => attempt + 1);
  }

  const authenticate = useCallback<Authenticate>(
    async (mode, email, password) => {
      const currentUser =
        mode === "login"
          ? await libraryApi.login(email, password)
          : await libraryApi.register(email, password);
      const currentLibrary = await libraryApi.getLibrary();
      setUser(currentUser);
      setState(currentLibrary);
      setPhase("authenticated");
    },
    [],
  );

  const mutate = useCallback(
    async (change: () => Promise<unknown>) => {
      try {
        await change();
        setState(await libraryApi.getLibrary());
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) showSignedOut();
        throw error;
      }
    },
    [showSignedOut],
  );

  const logout = useCallback(async () => {
    await libraryApi.logout();
    showSignedOut();
  }, [showSignedOut]);

  if (phase === "loading") {
    return (
      <main className="mx-auto max-w-2xl px-6 py-12">
        <p className="text-sm text-gray-500">Loading your shelf…</p>
      </main>
    );
  }

  if (phase === "error") {
    return (
      <main className="mx-auto max-w-2xl px-6 py-12">
        <p role="alert" className="text-sm text-red-700">{loadError}</p>
        <button type="button" onClick={retry} className="mt-4 text-sm underline">
          Try again
        </button>
      </main>
    );
  }

  if (phase === "unauthenticated" || !user) {
    return <AuthForm onAuthenticate={authenticate} />;
  }

  const api: LibraryApi = {
    user,
    books: library.listBooks(state),
    getBook: (id) => library.getBook(state, id),
    notesFor: (bookId) => library.listNotes(state, bookId),
    addBook: (input) => mutate(() => libraryApi.createBook(input)),
    addNote: (input) => mutate(() => libraryApi.createNote(input)),
    setStatus: (id, status) => mutate(() => libraryApi.updateBookStatus(id, status)),
    logout,
  };

  return <LibraryContext.Provider value={api}>{children}</LibraryContext.Provider>;
}
