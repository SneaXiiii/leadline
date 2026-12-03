import { getDb } from "@/db";
import { SharedFakeSheetProvider } from "@/lib/dev/fake-sheet";
import { UserError } from "@/lib/errors";
import { FakeCallProvider, type CallProvider } from "./call";
import { FakeClock, ShiftedClock, SystemClock, type Clock } from "./clock";
import { FakeEmailProvider, type EmailProvider } from "./email";
import { MemoryFileStore, supabaseFileStoreFromEnv, type FileStore } from "./files";
import { GoogleSheetProvider, googleCredentialsFromEnv } from "./google-sheet";
import { FakeSheetProvider, type SheetProvider } from "./sheet";

export * from "./call";
export * from "./clock";
export * from "./email";
export * from "./files";
export * from "./google-sheet";
export * from "./sheet";

export interface Providers {
  sheet: SheetProvider;
  email: EmailProvider;
  call: CallProvider;
  clock: Clock;
  files: FileStore;
}

export type ProviderMode = "fake" | "real";

/** Reads PROVIDERS from the environment; anything other than "real" means fakes. */
export function providerMode(env: Record<string, string | undefined> = process.env): ProviderMode {
  return env.PROVIDERS === "real" ? "real" : "fake";
}

export function createProviders(mode: ProviderMode = providerMode()): Providers {
  if (mode === "fake") {
    const clock = new FakeClock();
    return {
      sheet: new FakeSheetProvider(),
      email: new FakeEmailProvider(() => clock.now()),
      call: new FakeCallProvider(),
      clock,
      files: new MemoryFileStore(),
    };
  }
  // Real providers land with their tasks: Microsoft 4.8, email 5.1, calls 5.5. The Google
  // provider reads sheets (1.7); writing arrives with 4.7.
  const google = googleCredentialsFromEnv();
  return {
    sheet: google
      ? new GoogleSheetProvider(google)
      : notConfigured<SheetProvider>(
          "Google Sheets isn't set up on this server: GOOGLE_SERVICE_ACCOUNT_EMAIL and " +
            "GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY are missing.",
        ),
    email: notYet<EmailProvider>("EmailProvider", "5.1"),
    call: notYet<CallProvider>("CallProvider", "5.5"),
    clock: new SystemClock(),
    files: lazy(() => supabaseFileStoreFromEnv()),
  };
}

// Kept on globalThis so Next.js dev reloads don't wipe the fake inbox, sheet and clock.
const globalForProviders = globalThis as { leadlineProviders?: Providers };

/**
 * The running app's providers, created once per process. Tests call `createProviders()`
 * instead, to get fresh fakes with a clock that stands still.
 */
export function getProviders(): Providers {
  if (!globalForProviders.leadlineProviders) {
    const providers = createProviders();
    // In the app, fake time follows real time until the dev tools move it.
    if (providers.clock instanceof FakeClock) {
      const clock = new ShiftedClock();
      providers.clock = clock;
      providers.email = new FakeEmailProvider(() => clock.now());
      // The web app and the worker are separate processes, so the things they share can't live
      // in one process's memory: the fake sheet is kept in the database, and files go to the
      // local Supabase storage.
      providers.sheet = new SharedFakeSheetProvider(getDb);
      providers.files = lazy(() => supabaseFileStoreFromEnv());
    }
    globalForProviders.leadlineProviders = providers;
  }
  return globalForProviders.leadlineProviders;
}

/** Stands in for a provider whose settings are missing; every call explains what to set. */
function notConfigured<T extends object>(message: string): T {
  return new Proxy({} as T, {
    get() {
      return () => {
        throw new UserError(message);
      };
    },
  });
}

/** Builds the real thing on first use, so a missing setting only matters when it is needed. */
function lazy<T extends object>(create: () => T): T {
  let instance: T | undefined;
  return new Proxy({} as T, {
    get(_, property) {
      instance ??= create();
      const value = Reflect.get(instance, property, instance);
      return typeof value === "function" ? value.bind(instance) : value;
    },
  });
}

function notYet<T extends object>(name: string, task: string): T {
  return new Proxy({} as T, {
    get(_, method) {
      return () => {
        throw new Error(`Real ${name}.${String(method)} is not built yet (task ${task})`);
      };
    },
  });
}
