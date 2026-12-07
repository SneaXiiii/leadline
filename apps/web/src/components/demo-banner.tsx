import { devLoginEnabled } from "@/lib/dev-login.ts";

/**
 * Shown on every screen while one-click sign-in is on (task 6.3): in development and in the
 * `pnpm demo` build, where anyone who can open the app can sign in as anyone.
 */
export function DemoBanner() {
  if (!devLoginEnabled()) return null;
  return (
    <aside
      aria-label="Demo data"
      className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-center text-sm text-amber-950"
    >
      <strong>Demo data.</strong> Everything here is made up, and anyone who can open this page can
      sign in as anyone. Don&apos;t enter real customer details.
    </aside>
  );
}
