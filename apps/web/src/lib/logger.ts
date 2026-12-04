import "server-only";
import { createLogger } from "@leadline/core";
import { env } from "./env.ts";

export const logger = createLogger({ level: env().LOG_LEVEL, name: "web" });
