"use client";

import {
  activityInput,
  CALL_OUTCOMES,
  INTERACTION_LABELS,
  INTERACTION_TYPES,
  type InteractionTypeName,
  type ListType,
} from "@leadline/core/schemas";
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
import { NativeSelect } from "@leadline/ui/native-select";
import { Textarea } from "@leadline/ui/textarea";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { labelOf } from "@/lib/format.ts";
import { useTRPC } from "@/trpc/client.tsx";

/** Now, as a datetime-local value in the browser's timezone, to the minute. */
function localNow(): string {
  const now = new Date();
  now.setSeconds(0, 0);
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const BODY_LABEL: Record<InteractionTypeName, string> = {
  call: "What was said",
  email: "Message",
  whatsapp: "Message",
  meeting: "Notes",
  note: "Note",
};
const HAS_DIRECTION = new Set<InteractionTypeName>(["call", "email", "whatsapp"]);
const HAS_DURATION = new Set<InteractionTypeName>(["call", "meeting"]);
const HAS_SUBJECT = new Set<InteractionTypeName>(["email", "meeting"]);

/** "Log activity" on a record's page: a call, email, WhatsApp message, meeting or note. */
export function LogActivity({ record }: { record: { type: ListType; id: string } }) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<InteractionTypeName>("call");
  const [when, setWhen] = useState(localNow);
  const [direction, setDirection] = useState<"outbound" | "inbound">("outbound");
  const [outcome, setOutcome] = useState("connected");
  const [minutes, setMinutes] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string>();

  const reset = () => {
    setWhen(localNow());
    setMinutes("");
    setSubject("");
    setBody("");
    setErrors({});
    setError(undefined);
  };
  const log = useMutation(
    trpc.timeline.log.mutationOptions({
      onSuccess: async () => {
        setOpen(false);
        reset();
        await queryClient.invalidateQueries({ queryKey: trpc.timeline.list.pathKey() });
        // Last-contacted on the page moves too.
        router.refresh();
      },
      onError: (e) => {
        setError(e.message);
      },
    }),
  );

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) reset();
      }}
    >
      <DialogTrigger asChild>
        <Button size="sm">Log activity</Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Log {INTERACTION_LABELS[type].toLowerCase()}</DialogTitle>
          <DialogDescription>It goes on the timeline, newest first.</DialogDescription>
        </DialogHeader>
        <form
          noValidate
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            setError(undefined);
            const durationMinutes = minutes.trim() === "" ? undefined : Number(minutes);
            if (durationMinutes !== undefined && !Number.isFinite(durationMinutes)) {
              setErrors({ minutes: "Enter minutes, like 5." });
              return;
            }
            const occurred = new Date(when);
            const parsed = activityInput.safeParse({
              type,
              record,
              occurredAt: Number.isNaN(occurred.getTime()) ? "bad" : occurred.toISOString(),
              body,
              ...(HAS_DIRECTION.has(type) ? { direction } : {}),
              ...(type === "call" ? { callOutcome: outcome } : {}),
              ...(HAS_DURATION.has(type) && durationMinutes !== undefined
                ? { durationSeconds: Math.round(durationMinutes * 60) }
                : {}),
              ...(HAS_SUBJECT.has(type) ? { subject } : {}),
            });
            if (!parsed.success) {
              setErrors(
                Object.fromEntries(
                  parsed.error.issues.map((i) => [
                    i.path[0] === "durationSeconds" ? "minutes" : String(i.path[0] ?? "body"),
                    i.message,
                  ]),
                ),
              );
              return;
            }
            setErrors({});
            log.mutate(parsed.data);
          }}
        >
          {error ? <Alert tone="error">{error}</Alert> : null}
          <fieldset className="flex flex-wrap gap-1">
            <legend className="sr-only">Kind of activity</legend>
            {INTERACTION_TYPES.map((option) => (
              <label
                key={option}
                className="cursor-pointer rounded-md border px-3 py-1.5 text-sm has-checked:border-primary has-checked:bg-primary has-checked:text-primary-foreground has-focus-visible:ring-[3px] has-focus-visible:ring-ring/50"
              >
                <input
                  type="radio"
                  name={`${id}-type`}
                  value={option}
                  checked={type === option}
                  className="sr-only"
                  onChange={() => {
                    setType(option);
                    setErrors({});
                  }}
                />
                {option === "whatsapp" ? "WhatsApp" : INTERACTION_LABELS[option]}
              </label>
            ))}
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id={`${id}-when`} label="When" error={errors.occurredAt}>
              <Input
                type="datetime-local"
                value={when}
                onChange={(e) => {
                  setWhen(e.target.value);
                }}
              />
            </Field>
            {HAS_DIRECTION.has(type) ? (
              <Field id={`${id}-direction`} label="Direction">
                <NativeSelect
                  value={direction}
                  onChange={(e) => {
                    setDirection(e.target.value as "outbound" | "inbound");
                  }}
                >
                  <option value="outbound">We reached out</option>
                  <option value="inbound">They reached us</option>
                </NativeSelect>
              </Field>
            ) : null}
            {type === "call" ? (
              <Field id={`${id}-outcome`} label="Outcome">
                <NativeSelect
                  value={outcome}
                  onChange={(e) => {
                    setOutcome(e.target.value);
                  }}
                >
                  {CALL_OUTCOMES.map((o) => (
                    <option key={o} value={o}>
                      {labelOf(o)}
                    </option>
                  ))}
                </NativeSelect>
              </Field>
            ) : null}
            {HAS_DURATION.has(type) ? (
              <Field id={`${id}-minutes`} label="Duration (minutes)" error={errors.minutes}>
                <Input
                  inputMode="decimal"
                  value={minutes}
                  onChange={(e) => {
                    setMinutes(e.target.value);
                  }}
                />
              </Field>
            ) : null}
            {HAS_SUBJECT.has(type) ? (
              <div className="sm:col-span-2">
                <Field id={`${id}-subject`} label="Subject" error={errors.subject}>
                  <Input
                    value={subject}
                    onChange={(e) => {
                      setSubject(e.target.value);
                    }}
                  />
                </Field>
              </div>
            ) : null}
            <div className="sm:col-span-2">
              <Field id={`${id}-body`} label={BODY_LABEL[type]} error={errors.body}>
                <Textarea
                  rows={5}
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value);
                  }}
                />
              </Field>
            </div>
          </div>
          <div className="flex justify-end">
            <Button type="submit" disabled={log.isPending}>
              {log.isPending ? "Saving…" : `Log ${type === "whatsapp" ? "message" : type}`}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
