import { schema, type Transaction } from "@leadline/db";

const { accounts, casePriorities, caseStatuses, contacts, pipelineStages, pipelines } = schema;

function first<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) throw new Error("insert returned nothing");
  return row;
}

export async function createAccountRecord(
  db: Transaction,
  workspaceId: string,
  values: Partial<typeof accounts.$inferInsert> = {},
) {
  return first(
    await db
      .insert(accounts)
      .values({ workspaceId, name: "Acme Traders", ...values })
      .returning(),
  );
}

export async function createContactRecord(
  db: Transaction,
  workspaceId: string,
  values: Partial<typeof contacts.$inferInsert> = {},
) {
  return first(
    await db
      .insert(contacts)
      .values({ workspaceId, firstName: "Sara", lastName: "Khan", ...values })
      .returning(),
  );
}

/** A pipeline with three stages: New (open), Won, Lost. */
export async function createPipelineRecord(db: Transaction, workspaceId: string, name = "Sales") {
  const pipeline = first(await db.insert(pipelines).values({ workspaceId, name }).returning());
  const stages = await db
    .insert(pipelineStages)
    .values([
      { workspaceId, pipelineId: pipeline.id, name: "New", position: 0, kind: "open" as const },
      { workspaceId, pipelineId: pipeline.id, name: "Won", position: 1, kind: "won" as const },
      { workspaceId, pipelineId: pipeline.id, name: "Lost", position: 2, kind: "lost" as const },
    ])
    .returning();
  return { pipeline, stages };
}

/** One open status and one priority, enough to create cases. */
export async function createCaseSettings(db: Transaction, workspaceId: string) {
  const status = first(
    await db.insert(caseStatuses).values({ workspaceId, name: "Open", position: 0 }).returning(),
  );
  const priority = first(
    await db
      .insert(casePriorities)
      .values({ workspaceId, name: "Normal", position: 0 })
      .returning(),
  );
  return { status, priority };
}
