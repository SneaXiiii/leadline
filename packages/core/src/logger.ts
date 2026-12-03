import { pino, type DestinationStream, type Level, type Logger } from "pino";
import { REDACTED_KEYS, scrubText, scrubValue } from "./redact.ts";

export type { Logger };
export type LogLevel = Level | "silent";

const redactPaths = REDACTED_KEYS.flatMap((key) => [key, `*.${key}`, `*.*.${key}`]);

/**
 * The app's logger. Personal data never reaches the output: values under personal-data keys are
 * replaced with "[redacted]", and phone numbers or email addresses inside messages or any other
 * string are replaced with "[phone]" / "[email]".
 */
export function createLogger(
  options: { level?: LogLevel; name?: string } = {},
  destination?: DestinationStream,
): Logger {
  const config = {
    level: options.level ?? "info",
    ...(options.name ? { name: options.name } : {}),
    redact: { paths: redactPaths, censor: "[redacted]" },
    formatters: {
      log: (object: Record<string, unknown>) => scrubValue(object) as Record<string, unknown>,
    },
    hooks: {
      logMethod(this: Logger, args: unknown[], method: (...a: unknown[]) => void) {
        method.apply(
          this,
          args.map((arg) => (typeof arg === "string" ? scrubText(arg) : arg)),
        );
      },
    },
  };
  return destination ? pino(config, destination) : pino(config);
}
