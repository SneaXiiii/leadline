import { FakeCallProvider, type CallProvider } from "./call";
import { FakeClock, ShiftedClock, SystemClock, type Clock } from "./clock";
import { FakeEmailProvider, type EmailProvider } from "./email";
import { FakeSheetProvider, type SheetProvider } from "./sheet";

export * from "./call";
export * from "./clock";
export * from "./email";
export * from "./sheet";

export interface Providers {
  sheet: SheetProvider;
  email: EmailProvider;
  call: CallProvider;
  clock: Clock;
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
    };
  }
  // Real providers land with their tasks: Google 1.7/4.7, Microsoft 4.8, email 5.1, calls 5.5.
  return {
    sheet: notYet<SheetProvider>("SheetProvider", "1.7"),
    email: notYet<EmailProvider>("EmailProvider", "5.1"),
    call: notYet<CallProvider>("CallProvider", "5.5"),
    clock: new SystemClock(),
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
    }
    globalForProviders.leadlineProviders = providers;
  }
  return globalForProviders.leadlineProviders;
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
