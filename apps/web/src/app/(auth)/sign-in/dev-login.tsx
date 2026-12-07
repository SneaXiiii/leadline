import { listAllMembers } from "@leadline/core";
import { Button } from "@leadline/ui/button";
import { getDb } from "@/lib/db.ts";
import { devSignIn } from "../dev-login-actions.ts";

/** Development only: one button per person in the local database. */
export async function DevLogin() {
  const people = await listAllMembers(getDb());
  return (
    <section
      aria-labelledby="dev-login-heading"
      className="grid gap-3 rounded-xl border border-dashed p-4"
    >
      <h2 id="dev-login-heading" className="text-sm font-semibold">
        Dev login
      </h2>
      <p className="text-sm text-muted-foreground">
        For development and demos on this computer (DEMO_LOGIN=true). Sign in as anyone, no
        password.
      </p>
      {people.length === 0 ? (
        <p className="text-sm">No users yet. Run `pnpm db:reset` to load the seed.</p>
      ) : (
        <ul className="grid gap-2">
          {people.map((person) => (
            <li key={person.userId}>
              <form action={devSignIn.bind(null, person.userId)}>
                <Button
                  type="submit"
                  variant="outline"
                  size="sm"
                  className="w-full justify-between"
                >
                  <span>Sign in as {person.fullName || person.email}</span>
                  <span className="text-muted-foreground">{person.role}</span>
                </Button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
