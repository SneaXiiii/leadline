import { sql } from "drizzle-orm";
import { describe, expect } from "vitest";
import { rejectedBy, test } from "./db-test.ts";

describe("integration test database", () => {
  test("is built from the migrations", async ({ db }) => {
    const rows = await db.execute<{ count: string }>(
      sql`select count(*)::text as count from drizzle.__drizzle_migrations`,
    );
    expect(Number(rows[0]?.count)).toBeGreaterThanOrEqual(1);
  });

  test("a test can create and write tables", async ({ db }) => {
    await db.execute(sql`create table rollback_probe (id int primary key)`);
    await db.execute(sql`insert into rollback_probe values (1)`);
    const rows = await db.execute(sql`select id from rollback_probe`);
    expect(rows).toHaveLength(1);
  });

  test("the next test starts clean, because the last one was rolled back", async ({ db }) => {
    const rows = await db.execute<{ table: string | null }>(
      sql`select to_regclass('rollback_probe')::text as table`,
    );
    expect(rows[0]?.table).toBeNull();
  });

  test("rejectedBy names the constraint that refused a write", async ({ db }) => {
    await db.execute(sql`create table probe (id int constraint probe_pk primary key)`);
    await db.execute(sql`insert into probe values (1)`);
    const constraint = await rejectedBy(db, (tx) => tx.execute(sql`insert into probe values (1)`));
    expect(constraint).toBe("probe_pk");
    // The savepoint kept the outer transaction usable.
    expect(await db.execute(sql`select id from probe`)).toHaveLength(1);
  });
});
