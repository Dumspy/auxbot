import * as Sentry from "@sentry/node";
import { env } from "./env.js";

interface InitOptions {
  serverName?: string;
  release?: string;
  tags?: Record<string, string>;
}

export interface CaptureContext {
  tags?: Record<string, string | number | boolean | null | undefined>;
  [key: string]: unknown;
}

export function initSentry(options: InitOptions = {}) {
  if (!env.SENTRY_DSN) {
    console.warn("Sentry DSN not provided, error reporting will be disabled");
    return;
  }

  try {
    Sentry.init({
      dsn: env.SENTRY_DSN,
      environment: env.NODE_ENV,
      debug: env.NODE_ENV === "development",
      release: options.release ?? env.SENTRY_RELEASE,
      serverName: options.serverName,
      initialScope: {
        tags: options.tags,
      },
    });
    console.log("Sentry initialized successfully");
  } catch (error) {
    console.error("Failed to initialize Sentry:", error);
  }
}

function toSentryTags(tags: CaptureContext["tags"]): Record<string, string | number | boolean> {
  const result: Record<string, string | number | boolean> = {};

  if (!tags) {
    return result;
  }

  for (const [key, value] of Object.entries(tags)) {
    if (value != null) {
      result[key] = value;
    }
  }

  return result;
}

export function captureException(error: Error | unknown, context?: CaptureContext) {
  console.error("Error captured:", error, context ? { context } : "");

  if (!env.SENTRY_DSN) {
    return;
  }

  const { tags, ...extra } = context ?? {};

  Sentry.captureException(error, {
    tags: toSentryTags(tags),
    extra,
  });
}

export function flush(timeout?: number): Promise<boolean> {
  return Sentry.flush(timeout);
}
