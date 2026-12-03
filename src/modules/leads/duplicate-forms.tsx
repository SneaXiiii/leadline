"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { errorText, muted, primaryButton, quietButton } from "@/lib/ui";
import { dismissDuplicateAction, mergeLeadsAction } from "./actions";

export interface DuplicateLeadView {
  id: string;
  name: string | null;
  company: string | null;
  phone: string | null;
  email: string | null;
  status: string;
  ownerName: string | null;
  added: string;
  activityCount: number;
}

/**
 * One group of possible duplicates: pick the lead to keep, untick any that are really someone
 * else, and merge the rest into it. Or say the whole group isn't a duplicate.
 */
export function DuplicateGroupCard({
  field,
  value,
  leads,
}: {
  field: "phone" | "email";
  value: string;
  leads: DuplicateLeadView[];
}) {
  const [mergeState, mergeAction, merging] = useActionState(mergeLeadsAction, {});
  const [dismissState, dismissAction, dismissing] = useActionState(dismissDuplicateAction, {});
  // The lead with the most history is the natural one to keep.
  const [keepId, setKeepId] = useState(
    () => [...leads].sort((a, b) => b.activityCount - a.activityCount)[0].id,
  );
  const [included, setIncluded] = useState(() => leads.map((lead) => lead.id));
  const others = included.filter((id) => id !== keepId);
  const label = `${field === "phone" ? "Phone" : "Email"} ${value}`;

  return (
    <section
      aria-label={label}
      className="rounded-md border border-zinc-200 p-4 dark:border-zinc-800"
    >
      <h2 className="text-sm font-semibold">
        Same {field}: <span className="font-normal">{value}</span>
      </h2>
      <form action={mergeAction} className="mt-3">
        <input type="hidden" name="keepId" value={keepId} />
        {others.map((id) => (
          <input key={id} type="hidden" name="leadId" value={id} />
        ))}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className={`text-xs ${muted}`}>
              <tr>
                <th className="py-1 pr-3 font-medium">Keep</th>
                <th className="py-1 pr-3 font-medium">Merge</th>
                <th className="py-1 pr-3 font-medium">Name</th>
                <th className="py-1 pr-3 font-medium">Company</th>
                <th className="py-1 pr-3 font-medium">Phone</th>
                <th className="py-1 pr-3 font-medium">Email</th>
                <th className="py-1 pr-3 font-medium">Status</th>
                <th className="py-1 pr-3 font-medium">Owner</th>
                <th className="py-1 pr-3 font-medium">Added</th>
                <th className="py-1 font-medium">History</th>
              </tr>
            </thead>
            <tbody>
              {leads.map((lead) => {
                const name = lead.name ?? "(no name)";
                return (
                  <tr key={lead.id} className="border-t border-zinc-100 dark:border-zinc-900">
                    <td className="py-1.5 pr-3">
                      <input
                        type="radio"
                        checked={keepId === lead.id}
                        onChange={() => {
                          setKeepId(lead.id);
                          setIncluded((ids) => (ids.includes(lead.id) ? ids : [...ids, lead.id]));
                        }}
                        aria-label={`Keep ${name}`}
                      />
                    </td>
                    <td className="py-1.5 pr-3">
                      <input
                        type="checkbox"
                        checked={included.includes(lead.id)}
                        disabled={keepId === lead.id}
                        onChange={(event) =>
                          setIncluded((ids) =>
                            event.target.checked
                              ? [...ids, lead.id]
                              : ids.filter((id) => id !== lead.id),
                          )
                        }
                        aria-label={`Include ${name} in the merge`}
                      />
                    </td>
                    <td className="py-1.5 pr-3" dir="auto">
                      <Link href={`/leads/${lead.id}`} className="hover:underline">
                        {name}
                      </Link>
                    </td>
                    <td className="py-1.5 pr-3" dir="auto">
                      {lead.company}
                    </td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{lead.phone}</td>
                    <td className="py-1.5 pr-3">{lead.email}</td>
                    <td className="py-1.5 pr-3">{lead.status}</td>
                    <td className="py-1.5 pr-3">{lead.ownerName}</td>
                    <td className="py-1.5 pr-3 whitespace-nowrap">{lead.added}</td>
                    <td className="py-1.5 whitespace-nowrap">
                      {lead.activityCount} {lead.activityCount === 1 ? "entry" : "entries"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className={`mt-3 text-xs ${muted}`}>
          The kept lead keeps its own details and takes any it is missing from the others. All
          calls, notes and callbacks move to it.
        </p>
        {mergeState.error && (
          <p role="alert" className={`mt-2 ${errorText}`}>
            {mergeState.error}
          </p>
        )}
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={merging || others.length === 0}
            className={primaryButton}
            aria-label={`Merge leads with ${field} ${value}`}
          >
            {merging ? "Merging…" : `Merge ${others.length + 1} leads into one`}
          </button>
          <button
            type="submit"
            formAction={dismissAction}
            disabled={dismissing}
            className={quietButton}
            aria-label={`Not duplicates: ${field} ${value}`}
          >
            Not duplicates
          </button>
        </div>
        <input type="hidden" name="field" value={field} />
        <input type="hidden" name="value" value={value} />
        {dismissState.error && (
          <p role="alert" className={`mt-2 ${errorText}`}>
            {dismissState.error}
          </p>
        )}
      </form>
    </section>
  );
}
