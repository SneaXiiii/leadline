import { SEED_PASSWORD, SEED_USERS } from "@leadline/db/seed";
import { readFixture } from "@leadline/testing";
import { expect, signIn, test } from "./support/fixtures.ts";

// Task 4.4: POST /api/imports refuses people who may not import, oversized files and files that
// aren't really sheets. The upload screen comes with the mapping wizard (4.5).

const csv = (name: string, buffer: Buffer | Uint8Array) => ({
  multipart: { file: { name, mimeType: "text/csv", buffer: Buffer.from(buffer) } },
});

test("only admins and managers import; bad files are refused", async ({
  page,
  account,
  browser,
}) => {
  const anonymous = await browser.newContext();
  expect(
    (
      await anonymous.request.post("/api/imports", csv("a.csv", readFixture("clean-leads.csv")))
    ).status(),
  ).toBe(401);
  await anonymous.close();

  const memberContext = await browser.newContext();
  const memberPage = await memberContext.newPage();
  const member = SEED_USERS.find((u) => u.role === "member");
  if (!member) throw new Error("no seeded member");
  await signIn(memberPage, member.email, SEED_PASSWORD);
  expect(
    (
      await memberPage.request.post("/api/imports", csv("a.csv", readFixture("clean-leads.csv")))
    ).status(),
  ).toBe(403);
  await memberContext.close();

  // The fixture account is an admin in a fresh workspace.
  await signIn(page, account.email, account.password);
  const ok = await page.request.post(
    "/api/imports",
    csv("leads.csv", readFixture("clean-leads.csv")),
  );
  expect(ok.status()).toBe(201);
  expect(await ok.json()).toMatchObject({ fileType: "csv", totalRows: 200, status: "uploaded" });

  const disguised = await page.request.post(
    "/api/imports",
    csv("leads.csv", Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00])),
  );
  expect(disguised.status()).toBe(422);
  const { message } = (await disguised.json()) as { message: string };
  expect(message).toContain("isn't a real .csv file");

  const oversized = await page.request.post(
    "/api/imports",
    csv("big.csv", Buffer.alloc(20 * 1024 * 1024 + 1, 0x61)),
  );
  expect(oversized.status()).toBe(413);

  // Requests from another site are refused before anything else.
  const crossSite = await page.request.post("/api/imports", {
    ...csv("leads.csv", readFixture("clean-leads.csv")),
    headers: { origin: "https://evil.example" },
  });
  expect(crossSite.status()).toBe(403);
});
