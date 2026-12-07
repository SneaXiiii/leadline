import { randomUUID } from "node:crypto";
import { connect, createWorkspaceDefaults, schema, type MembershipRole } from "@leadline/db";
import { createClient } from "@supabase/supabase-js";
import { eq } from "drizzle-orm";

function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set (root .env.local)`);
  return value;
}

export function supabaseAdmin() {
  return createClient(required("NEXT_PUBLIC_SUPABASE_URL"), required("SUPABASE_SECRET_KEY"), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export interface Account {
  userId: string;
  email: string;
  password: string;
  fullName: string;
  workspaceId: string;
  workspaceName: string;
  role: MembershipRole;
}

/** A fresh sign-in account in its own workspace. Call `deleteAccount` when done. */
export async function createAccount(role: MembershipRole = "admin"): Promise<Account> {
  const tag = randomUUID().slice(0, 8);
  const account = {
    email: `e2e-${tag}@example.test`,
    password: `e2e-password-${tag}`,
    fullName: `E2E ${role} ${tag}`,
    workspaceName: `E2E Workspace ${tag}`,
    role,
  };
  const { data, error } = await supabaseAdmin().auth.admin.createUser({
    email: account.email,
    password: account.password,
    email_confirm: true,
    user_metadata: { full_name: account.fullName },
  });
  if (error) throw error;
  const userId = data.user.id;

  const { db, close } = connect(required("DATABASE_URL"), { max: 1 });
  try {
    const [workspace] = await db
      .insert(schema.workspaces)
      .values({ name: account.workspaceName })
      .returning({ id: schema.workspaces.id });
    if (!workspace) throw new Error("workspace insert returned nothing");
    await db.insert(schema.memberships).values({ workspaceId: workspace.id, userId, role });
    // Pipeline, case statuses and priorities, as first-run setup creates them.
    await createWorkspaceDefaults(db, workspace.id, userId);
    return { ...account, userId, workspaceId: workspace.id };
  } finally {
    await close();
  }
}

/** Another person in `account`'s workspace, with their own sign-in (task 5.1 and later). */
export async function addTeammate(
  account: Account,
  role: MembershipRole = "member",
): Promise<Omit<Account, "workspaceName">> {
  const tag = randomUUID().slice(0, 8);
  const person = {
    email: `e2e-${tag}@example.test`,
    password: `e2e-password-${tag}`,
    fullName: `E2E teammate ${tag}`,
  };
  const { data, error } = await supabaseAdmin().auth.admin.createUser({
    email: person.email,
    password: person.password,
    email_confirm: true,
    user_metadata: { full_name: person.fullName },
  });
  if (error) throw error;
  const { db, close } = connect(required("DATABASE_URL"), { max: 1 });
  try {
    await db
      .insert(schema.memberships)
      .values({ workspaceId: account.workspaceId, userId: data.user.id, role });
    return { ...person, role, userId: data.user.id, workspaceId: account.workspaceId };
  } finally {
    await close();
  }
}

export async function deleteAccount(account: Account): Promise<void> {
  const { db, close } = connect(required("DATABASE_URL"), { max: 1 });
  try {
    await db.delete(schema.workspaces).where(eq(schema.workspaces.id, account.workspaceId));
  } finally {
    await close();
  }
  await supabaseAdmin().auth.admin.deleteUser(account.userId);
}

/** Deletes every workspace (and with it all memberships, invitations and audit entries). */
export async function deleteAllWorkspaces(): Promise<void> {
  const { db, close } = connect(required("DATABASE_URL"), { max: 1 });
  try {
    await db.delete(schema.workspaces);
  } finally {
    await close();
  }
}

/** Deletes the account with this email, if there is one, and any workspace it created. */
export async function deleteUserByEmail(email: string): Promise<void> {
  const { db, close } = connect(required("DATABASE_URL"), { max: 1 });
  let userId: string | undefined;
  try {
    const [user] = await db
      .select({ id: schema.users.id })
      .from(schema.users)
      .where(eq(schema.users.email, email.toLowerCase()));
    userId = user?.id;
    if (userId) await db.delete(schema.workspaces).where(eq(schema.workspaces.createdBy, userId));
  } finally {
    await close();
  }
  if (userId) await supabaseAdmin().auth.admin.deleteUser(userId);
}
