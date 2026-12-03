import { expect } from "@playwright/test";

/** The local Supabase stack's mail viewer (Mailpit); see [inbucket] in supabase/config.toml. */
const MAILPIT = process.env.MAILPIT_URL ?? "http://127.0.0.1:54324";

interface MessageSummary {
  ID: string;
  Subject: string;
}

/** Waits for the newest email sent to `to` and returns its subject and HTML body. */
export async function latestEmailTo(to: string): Promise<{ subject: string; html: string }> {
  let found: MessageSummary | undefined;
  await expect
    .poll(
      async () => {
        const res = await fetch(
          `${MAILPIT}/api/v1/search?query=${encodeURIComponent(`to:"${to}"`)}`,
        );
        const body = (await res.json()) as { messages: MessageSummary[] };
        found = body.messages[0];
        return Boolean(found);
      },
      { message: `an email to ${to}`, timeout: 15_000 },
    )
    .toBe(true);
  if (!found) throw new Error("unreachable");
  const res = await fetch(`${MAILPIT}/api/v1/message/${found.ID}`);
  const message = (await res.json()) as { Subject: string; HTML: string };
  return { subject: message.Subject, html: message.HTML };
}

/** The first link in an email whose URL contains `fragment`, with HTML entities decoded. */
export function linkIn(html: string, fragment: string): string {
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) =>
    (m[1] ?? "").replaceAll("&amp;", "&"),
  );
  const link = hrefs.find((href) => href.includes(fragment));
  if (!link) throw new Error(`no link containing ${fragment} in the email`);
  return link;
}
