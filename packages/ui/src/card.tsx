import type { ComponentProps } from "react";
import { cn } from "./lib/utils.ts";

export function Card({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      className={cn("flex flex-col gap-6 rounded-xl border bg-background p-6 shadow-sm", className)}
      {...props}
    />
  );
}
