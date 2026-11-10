import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { connect, schema, tableNames, type Database } from "./index";
import { runMigrations } from "./migrate";

const { workspaces, users, memberships } = schema;

// Each run migrates a brand-new, empty database and drops it afterwards.
const adminUrl = process.env.DATABASE_URL;
if (!adminUrl) throw new Error("DATABASE_URL is not set. Run `npm run env:local` first.");
const scratchName = `leadline_migrations_${randomUUID().replaceAll("-", "")}`;
const scratchUrl = new URL(adminUrl);
scratchUrl.pathname = `/${scratchName}`;

let db: Database;
let close: () => Promise<void>;

beforeAll(async () => {
  const admin = postgres(adminUrl, { max: 1 });
  await admin`create database ${admin(scratchName)}`;
  await admin.end();
  await runMigrations(scratchUrl.href);
  ({ db, close } = connect(scratchUrl.href, { max: 1 }));
});

afterAll(async () => {
  await close?.();
  const admin = postgres(adminUrl, { max: 1 });
  await admin`drop database if exists ${admin(scratchName)} with (force)`;
  await admin.end();
});

describe("migrations on an empty database", () => {
  it("creates every table, with row-level security on", async () => {
    const tables = await db.execute<{ relname: string; relrowsecurity: boolean }>(
      `select relname, relrowsecurity from pg_class
       where relnamespace = 'public'::regnamespace and relkind = 'r' order by relname`,
    );
    expect(tables.map((table) => table.relname)).toEqual(tableNames());
    expect(tables.filter((table) => !table.relrowsecurity)).toEqual([]);
  });

  it("does nothing when run a second time", async () => {
    await expect(runMigrations(scratchUrl.href)).resolves.toBeUndefined();
  });

  it("stores a workspace, a user and their role", async () => {
    const [workspace] = await db.insert(workspaces).values({ name: "Acme" }).returning();
    const [user] = await db
      .insert(users)
      .values({ id: randomUUID(), email: "ali@example.com", name: "Ali" })
      .returning();
    await db
      .insert(memberships)
      .values({ workspaceId: workspace.id, userId: user.id, role: "rep" });

    const rows = await db.select().from(memberships).where(eq(memberships.userId, user.id));
    expect(rows).toMatchObject([{ workspaceId: workspace.id, role: "rep" }]);
    expect(rows[0].createdAt).toBeInstanceOf(Date);
  });

  it("rejects a second user with the same email", async () => {
    await expect(
      db.insert(users).values({ id: randomUUID(), email: "ali@example.com" }),
    ).rejects.toThrow();
  });

  it("rejects an unknown role and a duplicate membership", async () => {
    const [workspace] = await db.select().from(workspaces);
    const [user] = await db.select().from(users);
    await expect(
      db.execute(
        `insert into memberships (workspace_id, user_id, role)
         values ('${workspace.id}', '${randomUUID()}', 'owner')`,
      ),
    ).rejects.toThrow();
    await expect(
      db.insert(memberships).values({ workspaceId: workspace.id, userId: user.id, role: "admin" }),
    ).rejects.toThrow();
  });

  it("removes memberships when their workspace is deleted", async () => {
    const [workspace] = await db.select().from(workspaces);
    await db.delete(workspaces).where(eq(workspaces.id, workspace.id));
    expect(await db.select().from(memberships)).toEqual([]);
    expect(await db.select().from(users)).toHaveLength(1);
  });
});
