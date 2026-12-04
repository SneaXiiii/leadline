"use client";

import { Alert } from "@leadline/ui/alert";
import { Button } from "@leadline/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@leadline/ui/dialog";
import { Field } from "@leadline/ui/field";
import { Input } from "@leadline/ui/input";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { recordPath } from "@/lib/record-paths.ts";
import { useTRPC } from "@/trpc/client.tsx";
import { toMinor } from "./fields.ts";

/**
 * "Convert lead" on a lead's page: shows which contact and company the lead will link to (an
 * existing contact with the same email or phone is used, never duplicated), offers to open a
 * deal, then goes to the contact.
 */
export function ConvertLead({
  lead,
}: {
  lead: { id: string; version: number; name: string; companyName: string | null };
}) {
  const trpc = useTRPC();
  const router = useRouter();
  const queryClient = useQueryClient();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [contactChoice, setContactChoice] = useState<"match" | "new">("match");
  const [withDeal, setWithDeal] = useState(false);
  const [dealName, setDealName] = useState(`${lead.companyName ?? lead.name} deal`);
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string>();
  const preview = useQuery({
    ...trpc.records.convertPreview.queryOptions({ id: lead.id }),
    enabled: open,
  });
  const convert = useMutation(
    trpc.records.convertLead.mutationOptions({
      onSuccess: async (result) => {
        await queryClient.invalidateQueries({ queryKey: trpc.records.list.pathKey() });
        setOpen(false);
        router.push(recordPath("contact", result.contactId));
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );
  const match = preview.data?.contact ?? null;

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm">Convert lead</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Convert {lead.name || "lead"}</DialogTitle>
          <DialogDescription>
            The lead becomes a contact (and a company), and stops being editable.
          </DialogDescription>
        </DialogHeader>
        {preview.isPending ? (
          <p className="text-sm text-muted-foreground">Checking for existing records…</p>
        ) : (
          <form
            noValidate
            className="grid gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError(undefined);
              const amountMinor = toMinor(amount);
              if (withDeal && Number.isNaN(amountMinor)) {
                setError("Enter an amount like 250000 or 1,500.50.");
                return;
              }
              if (withDeal && !dealName.trim()) {
                setError("Enter a name for the deal.");
                return;
              }
              convert.mutate({
                id: lead.id,
                version: lead.version,
                ...(match && contactChoice === "new" ? { newContact: true } : {}),
                ...(withDeal ? { deal: { name: dealName.trim(), amountMinor } } : {}),
              });
            }}
          >
            {error ? <Alert tone="error">{error}</Alert> : null}
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Contact</legend>
              {match ? (
                <>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="radio"
                      name={`${id}-contact`}
                      className="mt-1"
                      checked={contactChoice === "match"}
                      onChange={() => {
                        setContactChoice("match");
                      }}
                    />
                    <span>
                      Link to <strong>{match.name || "(no name)"}</strong>, who has the same{" "}
                      {match.matchedOn}
                      {match.email ? ` (${match.email})` : match.phone ? ` (${match.phone})` : ""}
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-sm">
                    <input
                      type="radio"
                      name={`${id}-contact`}
                      className="mt-1"
                      checked={contactChoice === "new"}
                      onChange={() => {
                        setContactChoice("new");
                      }}
                    />
                    <span>Create a new contact anyway</span>
                  </label>
                </>
              ) : (
                <p className="text-sm">
                  No contact has this email or phone, so a new contact is created.
                </p>
              )}
            </fieldset>
            <div className="grid gap-1">
              <p className="text-sm font-medium">Company</p>
              <p className="text-sm">
                {preview.data?.company ? (
                  <>
                    Links to the existing company <strong>{preview.data.company.name}</strong>.
                  </>
                ) : preview.data?.companyName ? (
                  <>
                    Creates the company <strong>{preview.data.companyName}</strong>.
                  </>
                ) : (
                  "The lead has no company."
                )}
              </p>
            </div>
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                checked={withDeal}
                onChange={(e) => {
                  setWithDeal(e.target.checked);
                }}
              />
              Also open a deal
            </label>
            {withDeal ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field id={`${id}-deal`} label="Deal name">
                  <Input
                    value={dealName}
                    onChange={(e) => {
                      setDealName(e.target.value);
                    }}
                  />
                </Field>
                <Field id={`${id}-amount`} label="Amount">
                  <Input
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => {
                      setAmount(e.target.value);
                    }}
                  />
                </Field>
              </div>
            ) : null}
            <div className="flex justify-end">
              <Button type="submit" disabled={convert.isPending}>
                {convert.isPending ? "Converting…" : "Convert lead"}
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
