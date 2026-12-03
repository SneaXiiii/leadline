/**
 * Creating and removing sign-in accounts. The web app implements this with the Supabase admin
 * API; tests use a fake. Core code never talks to Supabase directly.
 */
export interface AuthAdmin {
  /** Creates a confirmed account that can sign in with this password. */
  createUser(input: { email: string; password: string; fullName: string }): Promise<{ id: string }>;
  /** Invites someone by email; the email's link lets them set a password. */
  inviteUser(input: { email: string; redirectTo: string }): Promise<{ id: string }>;
  /** The account with this email, if there is one. */
  findUserByEmail(email: string): Promise<{ id: string } | null>;
  deleteUser(id: string): Promise<void>;
}
