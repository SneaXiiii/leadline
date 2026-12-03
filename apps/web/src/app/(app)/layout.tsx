import { Button } from "@leadline/ui/button";
import Link from "next/link";
import { requireMember } from "@/lib/session.ts";
import { signOut } from "../(auth)/actions.ts";

/** The signed-in app: header with the workspace, navigation and the signed-in person. */
export default async function AppLayout({ children }: LayoutProps<"/">) {
  const member = await requireMember();
  return (
    <div className="flex min-h-full flex-1 flex-col">
      <header className="border-b">
        <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3">
          <Link href="/" className="font-semibold">
            {member.workspaceName}
          </Link>
          <nav aria-label="Main" className="flex flex-1 gap-4 text-sm">
            <Link href="/">Dashboard</Link>
            <Link href="/team">Team</Link>
          </nav>
          <div className="flex items-center gap-3 text-sm">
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
  );
}
