import type { Metadata } from "next";
import { LibraryProvider } from "@/store";
import "./globals.css";

export const metadata: Metadata = {
  title: "Reading list",
  description: "Books I want to read, am reading, and have finished.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body>
        <LibraryProvider>{children}</LibraryProvider>
      </body>
    </html>
  );
}
