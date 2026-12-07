import { createWorkspaceDefaults } from "@leadline/db";
import { addMember, createUser, createWorkspaceWithUser } from "@leadline/testing";
import { test } from "@leadline/testing/db";
import { TRPCError } from "@trpc/server";
import { describe, expect } from "vitest";
import { createCaller } from "./router.ts";

const origin = "http://localhost:3000";
const someId = "01938c4e-0000-7000-8000-000000000000";
const otherId = "01938c4e-0000-7000-8000-000000000001";

/** Calls one procedure and returns the tRPC error code it failed with (or "OK"). */
async function codeOf(call: () => Promise<unknown>): Promise<string> {
  try {
    await call();
    return "OK";
  } catch (error) {
    if (error instanceof TRPCError) return error.code;
    throw error;
  }
}

describe("tRPC permission middleware", () => {
  test("a member is refused on admin-only procedures", async ({ db }) => {
    const { user } = await createWorkspaceWithUser(db, "member");
    const caller = createCaller({ db, userId: user.id, origin });

    expect(await codeOf(() => caller.members.invitations())).toBe("FORBIDDEN");
    expect(
      await codeOf(() => caller.members.invite({ email: "x@example.test", role: "admin" })),
    ).toBe("FORBIDDEN");
    expect(
      await codeOf(() => caller.members.changeRole({ membershipId: someId, role: "admin" })),
    ).toBe("FORBIDDEN");
    expect(await codeOf(() => caller.members.revokeInvitation({ invitationId: someId }))).toBe(
      "FORBIDDEN",
    );
  });

  test("a manager is refused on admin-only procedures too", async ({ db }) => {
    const { user } = await createWorkspaceWithUser(db, "manager");
    const caller = createCaller({ db, userId: user.id, origin });
    expect(await codeOf(() => caller.members.invitations())).toBe("FORBIDDEN");
  });

  test("permission is checked before input, so a refusal leaks nothing about it", async ({
    db,
  }) => {
    const { user } = await createWorkspaceWithUser(db, "member");
    const caller = createCaller({ db, userId: user.id, origin });
    // Invalid input, but the answer is still FORBIDDEN, not a validation error.
    expect(
      await codeOf(() => caller.members.invite({ email: "not-an-email", role: "admin" } as never)),
    ).toBe("FORBIDDEN");
  });

  test("members can read their team; admins can do admin things", async ({ db }) => {
    const { workspaceId, user: admin } = await createWorkspaceWithUser(db, "admin");
    const member = await createUser(db);
    await addMember(db, workspaceId, member.id, "member");

    const asMember = createCaller({ db, userId: member.id, origin });
    expect(await asMember.members.list()).toHaveLength(2);

    const asAdmin = createCaller({ db, userId: admin.id, origin });
    expect(await asAdmin.members.invitations()).toEqual([]);
  });

  test("signed-out callers and people in no workspace are refused", async ({ db }) => {
    const loner = await createUser(db);
    expect(await codeOf(() => createCaller({ db, userId: null, origin }).members.list())).toBe(
      "UNAUTHORIZED",
    );
    expect(await codeOf(() => createCaller({ db, userId: loner.id, origin }).members.list())).toBe(
      "FORBIDDEN",
    );
  });

  test("service errors keep their meaning", async ({ db }) => {
    const { user: admin } = await createWorkspaceWithUser(db, "admin");
    const caller = createCaller({ db, userId: admin.id, origin });
    expect(
      await codeOf(() => caller.members.changeRole({ membershipId: someId, role: "member" })),
    ).toBe("NOT_FOUND");
  });

  test("members create and update records; signed-out callers can't", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "member");
    await createWorkspaceDefaults(db, workspaceId, user.id);
    const caller = createCaller({ db, userId: user.id, origin });
    const company = await caller.records.create({ type: "account", data: { name: "Acme" } });
    const renamed = await caller.records.update({
      type: "account",
      data: { id: company.id, name: "Acme Ltd" },
    });
    expect(renamed.name).toBe("Acme Ltd");

    const lead = await caller.records.create({ type: "lead", data: { firstName: "Lena" } });
    expect(await caller.records.convertPreview({ id: lead.id })).toMatchObject({ contact: null });
    expect(await caller.records.convertLead({ id: lead.id })).toMatchObject({
      linkedExistingContact: false,
    });

    const logged = await caller.timeline.log({
      type: "note",
      record: { type: "account", id: company.id },
      body: "Met at the expo",
    });
    const timeline = await caller.timeline.list({ record: { type: "account", id: company.id } });
    expect(timeline.entries.map((e) => e.id)).toEqual([logged.id]);

    const signedOut = createCaller({ db, userId: null, origin });
    expect(await codeOf(() => signedOut.records.convertLead({ id: lead.id }))).toBe("UNAUTHORIZED");
    expect(
      await codeOf(() => signedOut.timeline.list({ record: { type: "account", id: company.id } })),
    ).toBe("UNAUTHORIZED");
    expect(
      await codeOf(() =>
        signedOut.timeline.log({
          type: "note",
          record: { type: "account", id: company.id },
          body: "x",
        }),
      ),
    ).toBe("UNAUTHORIZED");
    expect(
      await codeOf(() => signedOut.records.create({ type: "account", data: { name: "X" } })),
    ).toBe("UNAUTHORIZED");
    expect(
      await codeOf(() => signedOut.records.update({ type: "account", data: { id: company.id } })),
    ).toBe("UNAUTHORIZED");
  });

  test("only admins define custom fields; everyone reads them", async ({ db }) => {
    const { workspaceId, user: admin } = await createWorkspaceWithUser(db, "admin");
    const member = await createUser(db);
    await addMember(db, workspaceId, member.id, "member");
    const asAdmin = createCaller({ db, userId: admin.id, origin });
    const asMember = createCaller({ db, userId: member.id, origin });

    const field = await asAdmin.fields.create({
      recordType: "contact",
      label: "Tier",
      type: "text",
    });
    expect(await asMember.fields.list({ type: "contact" })).toHaveLength(1);
    expect(
      await codeOf(() =>
        asMember.fields.create({ recordType: "contact", label: "X", type: "text" }),
      ),
    ).toBe("FORBIDDEN");
    expect(await codeOf(() => asMember.fields.update({ id: field.id, label: "Y" }))).toBe(
      "FORBIDDEN",
    );
    expect(await codeOf(() => asMember.fields.archive({ id: field.id }))).toBe("FORBIDDEN");
    expect(await codeOf(() => asAdmin.fields.archive({ id: field.id }))).toBe("OK");
  });

  test("only admins edit pipelines and case settings; everyone reads them", async ({ db }) => {
    const { workspaceId, user: admin } = await createWorkspaceWithUser(db, "admin");
    await createWorkspaceDefaults(db, workspaceId, admin.id);
    const member = await createUser(db);
    await addMember(db, workspaceId, member.id, "member");
    const asAdmin = createCaller({ db, userId: admin.id, origin });
    const asMember = createCaller({ db, userId: member.id, origin });

    const settings = await asMember.settings.workflow();
    const stage = settings.pipelines[0]?.stages[0];
    if (!stage) throw new Error("no stage");
    const pipelineId = settings.pipelines[0]?.id ?? "";
    const attempts = [
      () => asMember.settings.update({ list: "stage", id: stage.id, name: "X" }),
      () => asMember.settings.add({ list: "case_priority", name: "X" }),
      () => asMember.settings.move({ list: "stage", id: stage.id, direction: "down" }),
      () => asMember.settings.archive({ list: "stage", id: stage.id }),
      () => asMember.settings.createPipeline({ name: "X" }),
      () => asMember.settings.renamePipeline({ id: pipelineId, name: "X" }),
      () => asMember.settings.archivePipeline({ id: pipelineId }),
    ];
    for (const attempt of attempts) expect(await codeOf(attempt)).toBe("FORBIDDEN");
    expect(
      await codeOf(() => asAdmin.settings.update({ list: "stage", id: stage.id, name: "Inbound" })),
    ).toBe("OK");
  });

  test("every role manages tasks; signed-out callers can't", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "member");
    await createWorkspaceDefaults(db, workspaceId, user.id);
    const caller = createCaller({ db, userId: user.id, origin });
    const task = await caller.tasks.create({ title: "Send quote", due: "2099-01-01T10:00" });
    expect(await caller.tasks.list({ view: "upcoming" })).toEqual([
      expect.objectContaining({ id: task.id }),
    ]);
    expect((await caller.tasks.complete({ id: task.id })).status).toBe("done");
    expect((await caller.tasks.reopen({ id: task.id })).status).toBe("open");
    expect((await caller.tasks.cancel({ id: task.id })).status).toBe("cancelled");

    const signedOut = createCaller({ db, userId: null, origin });
    for (const attempt of [
      () => signedOut.tasks.list({ view: "today" }),
      () => signedOut.tasks.create({ title: "x", due: "2099-01-01T10:00" }),
      () => signedOut.tasks.complete({ id: task.id }),
      () => signedOut.tasks.reschedule({ id: task.id, due: "2099-01-02T10:00" }),
    ]) {
      expect(await codeOf(attempt)).toBe("UNAUTHORIZED");
    }
  });

  test("every role manages its own saved views; signed-out callers can't", async ({ db }) => {
    const { workspaceId } = await createWorkspaceWithUser(db, "admin");
    for (const role of ["admin", "manager", "member"] as const) {
      const person = await createUser(db);
      await addMember(db, workspaceId, person.id, role);
      const caller = createCaller({ db, userId: person.id, origin });
      const view = await caller.views.save({ type: "contact", name: "Mine", query: "q=a" });
      expect(await caller.views.list({ type: "contact" })).toEqual([view]);
      expect(await codeOf(() => caller.views.delete({ id: view.id }))).toBe("OK");
    }
    const signedOut = createCaller({ db, userId: null, origin });
    expect(await codeOf(() => signedOut.views.list({ type: "contact" }))).toBe("UNAUTHORIZED");
    expect(
      await codeOf(() => signedOut.views.save({ type: "contact", name: "x", query: "" })),
    ).toBe("UNAUTHORIZED");
    expect(await codeOf(() => signedOut.views.delete({ id: someId }))).toBe("UNAUTHORIZED");
  });

  test("every role searches its own workspace; signed-out callers can't", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
    await createWorkspaceDefaults(db, workspaceId, user.id);
    const author = await createUser(db);
    await addMember(db, workspaceId, author.id, "member");
    const contact = await createCaller({ db, userId: author.id, origin }).records.create({
      type: "contact",
      data: { firstName: "Farah", lastName: "Siddiqui" },
    });
    for (const role of ["admin", "manager", "member"] as const) {
      const person = await createUser(db);
      await addMember(db, workspaceId, person.id, role);
      const caller = createCaller({ db, userId: person.id, origin });
      const { contacts } = await caller.search.all({ q: "siddiqui" });
      // Only the admin sees another member's contact; this manager isn't the author's (task 5.2).
      expect(contacts.map((c) => c.id)).toEqual(role === "admin" ? [contact.id] : []);
    }
    const stranger = await createWorkspaceWithUser(db, "admin");
    const outsider = createCaller({ db, userId: stranger.user.id, origin });
    expect((await outsider.search.all({ q: "siddiqui" })).contacts).toEqual([]);

    const signedOut = createCaller({ db, userId: null, origin });
    expect(await codeOf(() => signedOut.search.all({ q: "siddiqui" }))).toBe("UNAUTHORIZED");
    const member = createCaller({ db, userId: author.id, origin });
    expect(await codeOf(() => member.search.all({ q: "s" }))).toBe("UNPROCESSABLE_CONTENT");
  });

  test("every role has its own dashboard; signed-out callers can't", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
    await createWorkspaceDefaults(db, workspaceId, user.id);
    const admin = createCaller({ db, userId: user.id, origin });
    // A company: everyone in the workspace sees companies (task 5.2).
    const contact = await admin.records.create({ type: "account", data: { name: "Hina Traders" } });
    for (const role of ["admin", "manager", "member"] as const) {
      const person = await createUser(db);
      await addMember(db, workspaceId, person.id, role);
      const caller = createCaller({ db, userId: person.id, origin });
      expect((await caller.home.dashboard()).recentlyViewed).toEqual([]);
      await caller.home.viewed({ type: "account", id: contact.id });
      expect((await caller.home.dashboard()).recentlyViewed).toEqual([
        expect.objectContaining({ id: contact.id }),
      ]);
    }
    const stranger = await createWorkspaceWithUser(db, "admin");
    const outsider = createCaller({ db, userId: stranger.user.id, origin });
    expect(await codeOf(() => outsider.home.viewed({ type: "account", id: contact.id }))).toBe(
      "NOT_FOUND",
    );

    const signedOut = createCaller({ db, userId: null, origin });
    expect(await codeOf(() => signedOut.home.dashboard())).toBe("UNAUTHORIZED");
    expect(await codeOf(() => signedOut.home.viewed({ type: "contact", id: contact.id }))).toBe(
      "UNAUTHORIZED",
    );
  });

  test("only admins set who reports to whom", async ({ db }) => {
    const { workspaceId } = await createWorkspaceWithUser(db, "admin");
    for (const role of ["manager", "member"] as const) {
      const person = await createUser(db);
      await addMember(db, workspaceId, person.id, role);
      const caller = createCaller({ db, userId: person.id, origin });
      expect(
        await codeOf(() => caller.members.setManager({ membershipId: someId, managerId: null })),
      ).toBe("FORBIDDEN");
    }
    const signedOut = createCaller({ db, userId: null, origin });
    expect(
      await codeOf(() => signedOut.members.setManager({ membershipId: someId, managerId: null })),
    ).toBe("UNAUTHORIZED");
  });

  test("admins and managers find and merge duplicates; members can't", async ({ db }) => {
    const { workspaceId } = await createWorkspaceWithUser(db, "admin");
    for (const role of ["admin", "manager", "member"] as const) {
      const person = await createUser(db);
      await addMember(db, workspaceId, person.id, role);
      const caller = createCaller({ db, userId: person.id, origin });
      const find = () => caller.duplicates.find({ type: "contact" });
      const merge = () =>
        caller.duplicates.merge({ type: "contact", keepId: someId, mergeId: otherId });
      if (role === "member") {
        expect(await codeOf(find)).toBe("FORBIDDEN");
        expect(await codeOf(merge)).toBe("FORBIDDEN");
      } else {
        expect(await find()).toEqual([]);
        expect(await codeOf(merge)).toBe("NOT_FOUND");
      }
    }
  });

  test("admins and managers start imports; members and signed-out callers can't", async ({
    db,
  }) => {
    const { workspaceId } = await createWorkspaceWithUser(db, "admin");
    const notALink = { link: "https://example.com/not-a-sheet" };
    for (const role of ["admin", "manager", "member"] as const) {
      const person = await createUser(db);
      await addMember(db, workspaceId, person.id, role);
      const caller = createCaller({ db, userId: person.id, origin });
      // A bad link is refused before anything is fetched, so allowed roles get a validation error.
      expect(await codeOf(() => caller.imports.fromGoogleSheet(notALink))).toBe(
        role === "member" ? "FORBIDDEN" : "UNPROCESSABLE_CONTENT",
      );
      expect(await codeOf(() => caller.imports.get({ id: someId }))).toBe("NOT_FOUND");
      // The mapping step is for people who import; others are refused before the lookup.
      const mappingStep = [
        () => caller.imports.suggestMapping({ id: someId }),
        () => caller.imports.saveMapping({ id: someId, target: "lead", mapping: {} }),
        () => caller.imports.chooseTab({ id: someId, tab: "Leads" }),
        () => caller.imports.check({ id: someId }),
        () => caller.imports.run({ id: someId }),
        () => caller.imports.undo({ id: someId }),
      ];
      for (const call of mappingStep) {
        expect(await codeOf(call)).toBe(role === "member" ? "FORBIDDEN" : "NOT_FOUND");
      }
      // Listing an unknown import's rows finds none; members can't list them.
      const rows = () => caller.imports.rows({ id: someId });
      if (role === "member") expect(await codeOf(rows)).toBe("FORBIDDEN");
      else expect((await caller.imports.rows({ id: someId })).rows).toEqual([]);
    }
    const signedOut = createCaller({ db, userId: null, origin });
    expect(await codeOf(() => signedOut.imports.fromGoogleSheet(notALink))).toBe("UNAUTHORIZED");
    expect(await codeOf(() => signedOut.imports.get({ id: someId }))).toBe("UNAUTHORIZED");
  });
  test("everyone works the call queue; signed-out callers can't", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
    await createWorkspaceDefaults(db, workspaceId, user.id);
    const admin = createCaller({ db, userId: user.id, origin });
    const lead = await admin.records.create({ type: "lead", data: { firstName: "Amna" } });
    for (const role of ["admin", "manager", "member"] as const) {
      const person = await createUser(db);
      await addMember(db, workspaceId, person.id, role);
      const caller = createCaller({ db, userId: person.id, origin });
      // The lead is the admin's: managers and members don't see it (task 5.2), so the queue has
      // nothing for them.
      const next = await caller.queue.next();
      if (role !== "admin") expect(next).toBeNull();
      else expect(next).toMatchObject({ leadId: lead.id });
      if (next) {
        expect(await caller.queue.claim({ leadId: lead.id })).toMatchObject({ mine: true });
        expect(await codeOf(() => caller.queue.release({ leadId: lead.id }))).toBe("OK");
      }
    }
    expect(await codeOf(() => admin.queue.claim({ leadId: "nope" }))).toBe("UNPROCESSABLE_CONTENT");
    const signedOut = createCaller({ db, userId: null, origin });
    expect(await codeOf(() => signedOut.queue.next())).toBe("UNAUTHORIZED");
    expect(await codeOf(() => signedOut.queue.claim({ leadId: someId }))).toBe("UNAUTHORIZED");
    expect(await codeOf(() => signedOut.queue.release({ leadId: someId }))).toBe("UNAUTHORIZED");
  });
  test("people see and undo the history of records they can see", async ({ db }) => {
    const { workspaceId, user } = await createWorkspaceWithUser(db, "admin");
    await createWorkspaceDefaults(db, workspaceId, user.id);
    const admin = createCaller({ db, userId: user.id, origin });
    const company = await admin.records.create({ type: "account", data: { name: "Hina Traders" } });
    await admin.records.update({ type: "account", data: { id: company.id, city: "Lahore" } });
    for (const role of ["admin", "manager", "member"] as const) {
      const person = await createUser(db);
      await addMember(db, workspaceId, person.id, role);
      const caller = createCaller({ db, userId: person.id, origin });
      // Companies are shared (task 5.2), so everyone sees this one's history.
      const { entries } = await caller.history.list({ type: "account", id: company.id });
      expect(entries.map((e) => e.verb)).toContain("updated");
    }
    const [change] = (await admin.history.list({ type: "account", id: company.id })).entries;
    expect(await codeOf(() => admin.history.undo({ auditId: change?.id ?? "" }))).toBe("OK");

    const stranger = await createWorkspaceWithUser(db, "admin");
    const outsider = createCaller({ db, userId: stranger.user.id, origin });
    expect(await codeOf(() => outsider.history.list({ type: "account", id: company.id }))).toBe(
      "NOT_FOUND",
    );
    expect(await codeOf(() => outsider.history.undo({ auditId: change?.id ?? "" }))).toBe(
      "NOT_FOUND",
    );
    const signedOut = createCaller({ db, userId: null, origin });
    expect(await codeOf(() => signedOut.history.list({ type: "account", id: company.id }))).toBe(
      "UNAUTHORIZED",
    );
    expect(await codeOf(() => signedOut.history.undo({ auditId: someId }))).toBe("UNAUTHORIZED");
  });
});
