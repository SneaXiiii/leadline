import type { Metadata } from "next";
import { Suspense } from "react";
import { getDb } from "@/db";
import { enabledOAuthProviders, OAUTH_PROVIDERS } from "@/lib/auth/providers";
import { listDevLoginUsers } from "@/lib/auth/users";
import { devToolsEnabled } from "@/lib/env";
import { signInAsDevUser, signInWithProvider } from "./actions";

export const metadata: Metadata = { title: "Sign in · Leadline" };

const ERRORS: Record<string, string> = {
  provider: "That sign-in option isn't available right now. Try another one.",
  callback: "Sign-in didn't complete. Please try again.",
};

const buttonClass =
  "w-full rounded-md border border-zinc-300 bg-white px-4 py-2.5 text-sm font-medium " +
  "text-zinc-900 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 " +
  "dark:hover:bg-zinc-800";

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center p-6">
      <div className="w-full max-w-sm">
        <h1 className="text-center text-3xl font-semibold tracking-tight">Leadline</h1>
        <p className="mt-2 text-center text-zinc-600 dark:text-zinc-400">
          Sign in to work your leads.
        </p>
        <Suspense fallback={<p className="mt-8 text-center text-sm text-zinc-500">Loading…</p>}>
          <SignInOptions searchParams={searchParams} />
        </Suspense>
      </div>
    </main>
  );
}

async function SignInOptions({ searchParams }: Pick<PageProps<"/login">, "searchParams">) {
  const [{ error }, enabled] = await Promise.all([searchParams, enabledOAuthProviders()]);
  const providers = OAUTH_PROVIDERS.filter((provider) => enabled.includes(provider.id));
  const message = typeof error === "string" ? ERRORS[error] : undefined;

  return (
    <>
      {message && (
        <p role="alert" className="mt-6 rounded-md bg-red-50 px-3 py-2 text-sm text-red-800">
          {message}
        </p>
      )}
      <div className="mt-8 flex flex-col gap-3">
        {providers.map((provider) => (
          <form key={provider.id} action={signInWithProvider}>
            <input type="hidden" name="provider" value={provider.id} />
            <button type="submit" className={buttonClass}>
              Continue with {provider.label}
            </button>
          </form>
        ))}
        {providers.length === 0 && (
          <p className="text-center text-sm text-zinc-500">
            Google and Microsoft sign-in aren&apos;t set up on this server yet.
          </p>
        )}
      </div>
      {devToolsEnabled() && <DevLogin />}
    </>
  );
}

/** One-click sign-in as any seeded user. Never rendered in production. */
async function DevLogin() {
  const users = await listDevLoginUsers(getDb());
  return (
    <section
      aria-labelledby="dev-login-heading"
      className="mt-10 border-t border-dashed border-zinc-300 pt-6 dark:border-zinc-700"
    >
      <h2 id="dev-login-heading" className="text-sm font-semibold">
        Dev login
      </h2>
      <p className="mt-1 text-xs text-zinc-500">
        Sign in as a seeded user. Not available in production.
      </p>
      {users.length === 0 ? (
        <p className="mt-4 text-sm text-zinc-500">
          No users yet. Run <code>npm run db:reset</code> to load seed data.
        </p>
      ) : (
        <ul className="mt-4 flex flex-col gap-2">
          {users.map((user) => (
            <li key={user.id}>
              <form action={signInAsDevUser}>
                <input type="hidden" name="userId" value={user.id} />
                <button type="submit" className={`${buttonClass} text-left`}>
                  <span className="block">
                    {user.name ?? user.email}
                    <span className="ml-2 text-xs font-normal text-zinc-500">
                      {user.role ?? "no workspace"}
                    </span>
                  </span>
                  <span className="block text-xs font-normal text-zinc-500">{user.email}</span>
                </button>
              </form>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
