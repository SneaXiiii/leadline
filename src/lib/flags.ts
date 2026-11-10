import { and, eq } from "drizzle-orm";
import { schema, type Db } from "@/db";

const { featureFlags } = schema;

/**
 * Feature flags: ship unfinished work hidden, then switch it on for one workspace to test it.
 * Every flag is off unless a workspace turns it on. Add a flag here when a task starts building
 * something that shouldn't be visible yet, and delete it when the feature is released.
 */
export const FLAGS = {
  callQueue: { label: '"Next lead" call queue', task: "3.6" },
  sheetWriteBack: { label: "Write changes back to the sheet", task: "4.2" },
  browserCalling: { label: "Call from the browser", task: "5.5" },
} as const satisfies Record<string, { label: string; task: string }>;

export type FlagName = keyof typeof FLAGS;

export function isFlagName(value: unknown): value is FlagName {
  return typeof value === "string" && Object.hasOwn(FLAGS, value);
}

export async function isEnabled(db: Db, workspaceId: string, flag: FlagName): Promise<boolean> {
  const [row] = await db
    .select({ enabled: featureFlags.enabled })
    .from(featureFlags)
    .where(and(eq(featureFlags.workspaceId, workspaceId), eq(featureFlags.flag, flag)));
  return row?.enabled ?? false;
}

export async function setFlag(
  db: Db,
  workspaceId: string,
  flag: FlagName,
  enabled: boolean,
): Promise<void> {
  await db
    .insert(featureFlags)
    .values({ workspaceId, flag, enabled })
    .onConflictDoUpdate({
      target: [featureFlags.workspaceId, featureFlags.flag],
      set: { enabled, updatedAt: new Date() },
    });
}

/** Every known flag with its state for one workspace. */
export async function listFlags(db: Db, workspaceId: string) {
  const rows = await db
    .select({ flag: featureFlags.flag, enabled: featureFlags.enabled })
    .from(featureFlags)
    .where(eq(featureFlags.workspaceId, workspaceId));
  const on = new Set(rows.filter((row) => row.enabled).map((row) => row.flag));
  return (Object.keys(FLAGS) as FlagName[]).map((name) => ({
    name,
    ...FLAGS[name],
    enabled: on.has(name),
  }));
}
