import { Writable } from "node:stream";
import { describe, expect, test } from "vitest";
import { createLogger } from "./logger.ts";

/** A logger that writes JSON lines into an array instead of stdout. */
function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, done) {
      lines.push(chunk.toString());
      done();
    },
  });
  return { log: createLogger({ level: "debug" }, stream), output: () => lines.join("") };
}

const phone = "+92 300 1234567";

describe("logger redaction", () => {
  test("a phone number in a log line is redacted", () => {
    const { log, output } = capture();
    log.info(`Calling ${phone} back tomorrow`);
    expect(output()).not.toContain("1234567");
    expect(output()).toContain("Calling [phone] back tomorrow");
  });

  test("phone numbers in other formats are redacted too", () => {
    const { log, output } = capture();
    log.info("Numbers: (555) 010-9999, 0300-1234567, 020 7946 0958, +14155550123");
    expect(output()).toContain("Numbers: [phone], [phone], [phone], [phone]");
  });

  test("personal-data fields are redacted at any depth", () => {
    const { log, output } = capture();
    log.info({ phone, contact: { email: "sara@example.com", name: "Sara Khan" } }, "saved");
    const line = output();
    for (const value of ["1234567", "sara@example.com", "Sara Khan"]) {
      expect(line).not.toContain(value);
    }
    expect(JSON.parse(line)).toMatchObject({
      phone: "[redacted]",
      contact: { email: "[redacted]", name: "[redacted]" },
    });
  });

  test("an email address or phone inside any string value or error is scrubbed", () => {
    const { log, output } = capture();
    log.error(
      { err: new Error(`No match for ${phone}`), detail: "reply to sara@example.com" },
      "import row failed",
    );
    const line = output();
    expect(line).not.toContain("1234567");
    expect(line).not.toContain("sara@example.com");
    expect(line).toContain("No match for [phone]");
  });

  test("printf-style arguments are scrubbed", () => {
    const { log, output } = capture();
    log.info("dialing %s", phone);
    expect(output()).toContain("dialing [phone]");
  });

  test("dates, counts and ids are left alone", () => {
    const { log, output } = capture();
    const id = "01936b2a-7c4e-7d6f-8123-456789012345";
    log.info({ id, rows: 50000 }, "import on 2026-12-04 finished with 1234 rows");
    const parsed = JSON.parse(output()) as Record<string, unknown>;
    expect(parsed).toMatchObject({ id, rows: 50000 });
    expect(parsed.msg).toBe("import on 2026-12-04 finished with 1234 rows");
  });
});
