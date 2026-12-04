import type { Db } from "./client.ts";
import { casePriorities, caseStatuses, pipelineStages, pipelines } from "./schema.ts";

/** What every new workspace starts with. Admins rename, reorder and extend these (task 2.10). */
export const DEFAULT_PIPELINE = {
  name: "Sales",
  stages: [
    { name: "New", kind: "open", probability: 10 },
    { name: "Qualified", kind: "open", probability: 25 },
    { name: "Proposal", kind: "open", probability: 50 },
    { name: "Negotiation", kind: "open", probability: 75 },
    { name: "Won", kind: "won", probability: 100 },
    { name: "Lost", kind: "lost", probability: 0 },
  ],
} as const;

export const DEFAULT_CASE_STATUSES = [
  { name: "Open", kind: "open" },
  { name: "Waiting on customer", kind: "open" },
  { name: "Resolved", kind: "closed" },
] as const;

export const DEFAULT_CASE_PRIORITIES = ["Low", "Normal", "High", "Urgent"] as const;

/** Creates the default pipeline, case statuses and priorities for a new workspace. */
export async function createWorkspaceDefaults(
  db: Db,
  workspaceId: string,
  actorId: string | null,
): Promise<void> {
  const by = { createdBy: actorId, updatedBy: actorId };
  const [pipeline] = await db
    .insert(pipelines)
    .values({ workspaceId, name: DEFAULT_PIPELINE.name, position: 0, ...by })
    .returning({ id: pipelines.id });
  if (!pipeline) throw new Error("pipeline insert returned nothing");
  await db.insert(pipelineStages).values(
    DEFAULT_PIPELINE.stages.map((stage, position) => ({
      workspaceId,
      pipelineId: pipeline.id,
      position,
      ...stage,
      ...by,
    })),
  );
  await db
    .insert(caseStatuses)
    .values(DEFAULT_CASE_STATUSES.map((s, position) => ({ workspaceId, position, ...s, ...by })));
  await db
    .insert(casePriorities)
    .values(
      DEFAULT_CASE_PRIORITIES.map((name, position) => ({ workspaceId, name, position, ...by })),
    );
}
