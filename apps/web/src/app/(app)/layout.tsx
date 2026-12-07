import { Button } from "@leadline/ui/button";
import Link from "next/link";
import { DemoBanner } from "@/components/demo-banner.tsx";
import { QuickAddButton, QuickAddProvider } from "@/components/record-form/quick-add.tsx";
import { SearchForm } from "@/components/search/search-form.tsx";
import { KeyboardShortcuts, SEARCH_SHORTCUT } from "@/components/shortcuts/keyboard-shortcuts.tsx";
import { requireMember } from "@/lib/session.ts";
import { signOut } from "../(auth)/actions.ts";

/** The signed-in app: header with the workspace, navigation and the signed-in person. */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const member = await requireMember();
  return (
    <QuickAddProvider>
      <div className="flex min-h-full flex-1 flex-col">
        <DemoBanner />
        <header className="border-b">
          <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
            <Link href="/" className="font-semibold">
              {member.workspaceName}
            </Link>
            <nav aria-label="Main" className="flex flex-1 flex-wrap gap-x-4 gap-y-1 text-sm">
              <Link href="/">Dashboard</Link>
              <Link href="/tasks">Tasks</Link>
              <Link href="/contacts">Contacts</Link>
              <Link href="/companies">Companies</Link>
              <Link href="/leads">Leads</Link>
              <Link href="/deals">Deals</Link>
              <Link href="/cases">Cases</Link>
              <Link href="/reports">Reports</Link>
              <Link href="/team">Team</Link>
              {member.role === "admin" ? <Link href="/settings">Settings</Link> : null}
            </nav>
            <div className="w-full sm:w-64">
              <SearchForm label="Search everything" shortcut={SEARCH_SHORTCUT} />
            </div>
            <div className="flex items-center gap-3 text-sm">
              <QuickAddButton />
              <KeyboardShortcuts />
              <span data-testid="signed-in-as">
                {member.fullName || member.email}
                <span className="text-muted-foreground"> · {member.role}</span>
              </span>
              <form action={signOut}>
                <Button type="submit" variant="outline" size="sm">
                  Sign out
                </Button>
              </form>
            </div>
          </div>
        </header>
        <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8">{children}</div>
      </div>
    </QuickAddProvider>
  );
}
