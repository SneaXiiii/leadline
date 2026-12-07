"use client";

import "./globals.css";

/**
 * The last resort: the root layout itself failed, so this draws the whole document. Kept plain
 * (no shared components) so it still renders when something they depend on is what broke.
 */
export default function GlobalError({ retry }: { error: unknown; retry: () => void }) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <title>Something went wrong · Leadline</title>
        <main className="mx-auto flex w-full max-w-lg flex-1 flex-col justify-center gap-4 px-4 py-12 text-center">
          <h1 className="text-2xl font-semibold tracking-tight">Something went wrong</h1>
          <p className="text-muted-foreground">
            Leadline couldn&apos;t start this page. Try again in a moment. If it keeps happening,
            the app or its database may have stopped; whoever runs Leadline can restart it.
          </p>
          <div className="flex justify-center gap-2">
            <button
              type="button"
              className="rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
              onClick={() => {
                retry();
              }}
            >
              Try again
            </button>
            {/* A full page load on purpose: the app's client state is what failed. */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a
              href="/"
              className="rounded-md border px-4 py-2 text-sm font-medium focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
            >
              Go to the dashboard
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
