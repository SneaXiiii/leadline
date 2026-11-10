import { describe, expect, it } from "vitest";
import { appEnv, devToolsEnabled } from "./env";

const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv;

describe("appEnv", () => {
  it("uses APP_ENV when it is set", () => {
    expect(appEnv(env({ APP_ENV: "staging", NODE_ENV: "production" }))).toBe("staging");
    expect(appEnv(env({ APP_ENV: "production", NODE_ENV: "development" }))).toBe("production");
  });

  it("falls back to local in development and production in a production build", () => {
    expect(appEnv(env({ NODE_ENV: "development" }))).toBe("local");
    expect(appEnv(env({ NODE_ENV: "test" }))).toBe("local");
    expect(appEnv(env({ NODE_ENV: "production" }))).toBe("production");
  });

  it("refuses a value it doesn't know", () => {
    expect(() => appEnv(env({ APP_ENV: "prod" }))).toThrow(/APP_ENV must be one of/);
  });
});

describe("devToolsEnabled", () => {
  it("is on everywhere except production", () => {
    expect(devToolsEnabled(env({ APP_ENV: "local" }))).toBe(true);
    expect(devToolsEnabled(env({ APP_ENV: "preview" }))).toBe(true);
    expect(devToolsEnabled(env({ APP_ENV: "staging" }))).toBe(true);
    expect(devToolsEnabled(env({ APP_ENV: "production" }))).toBe(false);
    expect(devToolsEnabled(env({ NODE_ENV: "production" }))).toBe(false);
  });
});
