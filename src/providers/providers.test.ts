import { describe, expect, it } from "vitest";
import {
  createProviders,
  FakeCallProvider,
  FakeClock,
  FakeEmailProvider,
  FakeSheetProvider,
  getProviders,
  GoogleSheetProvider,
  MemoryFileStore,
  providerMode,
  RateLimitError,
  ShiftedClock,
  SheetNotFoundError,
} from ".";

function sheetWithLeads() {
  const sheet = new FakeSheetProvider();
  sheet.createSheet("s1", {
    Leads: [
      ["Name", "Phone", "Status"],
      ["Bilal", "0300 1111111", "New"],
      ["Ayesha", "0300 2222222", "New"],
    ],
  });
  return sheet;
}

describe("FakeSheetProvider", () => {
  it("lists tabs and reads rows as copies", async () => {
    const sheet = sheetWithLeads();
    expect(await sheet.listTabs("s1")).toEqual(["Leads"]);
    const rows = await sheet.readRows("s1", "Leads");
    rows[1][0] = "changed";
    expect((await sheet.readRows("s1", "Leads"))[1][0]).toBe("Bilal");
  });

  it("writes a batch of cells, padding new columns and rows", async () => {
    const sheet = sheetWithLeads();
    await sheet.writeCells("s1", "Leads", [
      { row: 0, col: 4, value: "crm_id" },
      { row: 1, col: 2, value: "Contacted" },
      { row: 3, col: 0, value: "Hamza" },
    ]);
    const rows = await sheet.readRows("s1", "Leads");
    expect(rows[0]).toEqual(["Name", "Phone", "Status", "", "crm_id"]);
    expect(rows[1][2]).toBe("Contacted");
    expect(rows[3]).toEqual(["Hamza"]);
    expect(sheet.writes).toHaveLength(1);
  });

  it("fails the requested number of writes with RateLimitError, then succeeds", async () => {
    const sheet = sheetWithLeads();
    sheet.failNextWrites(2, 500);
    const update = [{ row: 1, col: 2, value: "Won" }];
    await expect(sheet.writeCells("s1", "Leads", update)).rejects.toBeInstanceOf(RateLimitError);
    await expect(sheet.writeCells("s1", "Leads", update)).rejects.toMatchObject({
      retryAfterMs: 500,
    });
    await sheet.writeCells("s1", "Leads", update);
    expect(sheet.writes).toHaveLength(1);
    expect((await sheet.readRows("s1", "Leads"))[1][2]).toBe("Won");
  });

  it("sorts, inserts and deletes rows like a person editing the sheet", async () => {
    const sheet = sheetWithLeads();
    sheet.sortRows("s1", "Leads", 0);
    sheet.insertRow("s1", "Leads", 1, ["Zara", "0300 3333333", "New"]);
    sheet.deleteRow("s1", "Leads", 3);
    expect((await sheet.readRows("s1", "Leads")).map((r) => r[0])).toEqual([
      "Name",
      "Zara",
      "Ayesha",
    ]);
  });

  it("throws SheetNotFoundError for unknown sheets and tabs", async () => {
    const sheet = sheetWithLeads();
    await expect(sheet.readRows("nope", "Leads")).rejects.toBeInstanceOf(SheetNotFoundError);
    await expect(sheet.readRows("s1", "Nope")).rejects.toBeInstanceOf(SheetNotFoundError);
  });
});

describe("FakeEmailProvider", () => {
  it("keeps sent mail and threads replies", async () => {
    const clock = new FakeClock("2026-03-01T10:00:00Z");
    const email = new FakeEmailProvider(() => clock.now());
    const first = await email.send({ from: "rep@x.com", to: "a@y.com", subject: "Hi", body: "…" });
    const reply = await email.send({
      from: "rep@x.com",
      to: "a@y.com",
      subject: "Re: Hi",
      body: "…",
      threadId: first.threadId,
    });
    expect(reply.threadId).toBe(first.threadId);
    expect(reply.messageId).not.toBe(first.messageId);
    expect(email.sent).toHaveLength(2);
    expect(email.sent[0].sentAt.toISOString()).toBe("2026-03-01T10:00:00.000Z");
  });
});

describe("FakeCallProvider", () => {
  it("records calls and moves them through statuses", async () => {
    const calls = new FakeCallProvider();
    const { callId } = await calls.placeCall({ to: "+923001111111", repId: "r1", leadId: "l1" });
    expect(calls.calls[0].status).toBe("ringing");
    calls.setStatus(callId, "completed", 95);
    expect(calls.calls[0]).toMatchObject({ status: "completed", durationSec: 95 });
  });

  it("refuses numbers that are not E.164", async () => {
    const calls = new FakeCallProvider();
    await expect(
      calls.placeCall({ to: "0300 1111111", repId: "r1", leadId: "l1" }),
    ).rejects.toThrow(/E\.164/);
  });
});

describe("FakeClock", () => {
  it("moves only when told to, and only forward", () => {
    const clock = new FakeClock("2026-01-05T09:00:00Z");
    expect(clock.now().toISOString()).toBe("2026-01-05T09:00:00.000Z");
    clock.advanceMinutes(90);
    expect(clock.now().toISOString()).toBe("2026-01-05T10:30:00.000Z");
    expect(() => clock.advance(-1)).toThrow();
  });
});

describe("createProviders", () => {
  it("uses fakes unless PROVIDERS=real", () => {
    expect(providerMode({})).toBe("fake");
    expect(providerMode({ PROVIDERS: "fake" })).toBe("fake");
    expect(providerMode({ PROVIDERS: "real" })).toBe("real");
    const p = createProviders("fake");
    expect(p.sheet).toBeInstanceOf(FakeSheetProvider);
    expect(p.clock).toBeInstanceOf(FakeClock);
  });

  it("points at the task that builds a real provider that is not ready yet", () => {
    const p = createProviders("real");
    expect(() => p.email.send({ from: "a@b.c", to: "d@e.f", subject: "", body: "" })).toThrow(
      /task 5\.1/,
    );
    expect(p.clock.now()).toBeInstanceOf(Date);
  });

  it("says which settings are missing when Google Sheets isn't set up", () => {
    const saved = { ...process.env };
    delete process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL;
    delete process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY;
    try {
      expect(() => createProviders("real").sheet.listTabs("s1")).toThrow(
        "GOOGLE_SERVICE_ACCOUNT_EMAIL and GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY are missing",
      );
      process.env.GOOGLE_SERVICE_ACCOUNT_EMAIL = "leadline@project.iam.gserviceaccount.com";
      process.env.GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY = "key";
      expect(createProviders("real").sheet).toBeInstanceOf(GoogleSheetProvider);
    } finally {
      process.env = saved;
    }
  });

  it("keeps files in memory when faked", async () => {
    const { files } = createProviders("fake");
    expect(files).toBeInstanceOf(MemoryFileStore);
    await files.put("a/b.csv", Buffer.from("Name\nSara\n"));
    expect(await files.size("a/b.csv")).toBe(10);
    expect(await files.createUploadUrl("a/b.csv")).toBe("memory://a/b.csv");
    const chunks: Buffer[] = [];
    for await (const chunk of await files.read("a/b.csv")) chunks.push(Buffer.from(chunk));
    expect(Buffer.concat(chunks).toString()).toBe("Name\nSara\n");
    await files.remove("a/b.csv");
    expect(await files.size("a/b.csv")).toBeNull();
    await expect(files.read("a/b.csv")).rejects.toThrow("No file is stored at a/b.csv");
  });
});

describe("ShiftedClock", () => {
  it("follows the clock underneath it until it is moved forward", () => {
    const base = new FakeClock("2026-03-01T10:00:00Z");
    const clock = new ShiftedClock(base);
    expect(clock.now().toISOString()).toBe("2026-03-01T10:00:00.000Z");

    clock.advance(30 * 60_000);
    base.advanceMinutes(5);
    expect(clock.now().toISOString()).toBe("2026-03-01T10:35:00.000Z");
    expect(clock.offset).toBe(30 * 60_000);

    clock.reset();
    expect(clock.now().toISOString()).toBe("2026-03-01T10:05:00.000Z");
    expect(() => clock.advance(-1)).toThrow(/only move forward/);
  });
});

describe("getProviders", () => {
  it("returns the same providers every time, with a clock near real time", () => {
    const providers = getProviders();
    expect(getProviders()).toBe(providers);
    expect(Math.abs(providers.clock.now().getTime() - Date.now())).toBeLessThan(5000);
  });
});
