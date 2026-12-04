import type { ComponentProps } from "react";
import { cn } from "./lib/utils.ts";

/** A message box. `tone="error"` uses role="alert" so it's announced when it appears. */
export function Alert({
  tone = "info",
  className,
  ...props
}: ComponentProps<"div"> & { tone?: "info" | "error" | "success" }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md border px-4 py-3 text-sm",
        tone === "error" && "border-destructive/50 text-destructive",
        tone === "success" && "border-primary/30",
        className,
      )}
      {...props}
    />
  );
}
