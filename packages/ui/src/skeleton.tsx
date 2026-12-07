import type { ComponentProps } from "react";
import { cn } from "./lib/utils.ts";

/**
 * shadcn/ui's skeleton: a grey block that stands in for content while it loads. Purely visual;
 * put the "Loading…" text for screen readers on the container (role="status").
 */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        "animate-pulse rounded-md bg-foreground/10 motion-reduce:animate-none",
        className,
      )}
      {...props}
    />
  );
}
