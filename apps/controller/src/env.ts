import { createEnv } from "@t3-oss/env-core";
import { z } from "zod";

const CHANNEL_REMINDER_ENTRY_PATTERN = /^\d+:\d+$/;

const channelReminderUserIdsSchema = z
  .string()
  .default("")
  .refine(
    (value) =>
      value
        .split(",")
        .map((entry) => entry.trim())
        .filter((entry) => entry.length > 0)
        .every((entry) => CHANNEL_REMINDER_ENTRY_PATTERN.test(entry)),
    {
      message:
        "CHANNEL_REMINDER_USER_IDS must be a comma-separated list of guildId:userId pairs (e.g. 123456789012345678:987654321098765432)",
    },
  );

export const env = createEnv({
  server: {
    PORT: z.string().default("3000"),
    K8S_NAMESPACE: z.string(),
    WORKER_IMAGE: z.string().default("ghcr.io/dumspy/auxbot-worker:latest"),
    DISCORD_TOKEN: z.string(),
    DISCORD_CLIENT_ID: z.string(),
    WORKER_GRPC_PORT: z.string().default("50051"),
    INACTIVITY_TIMEOUT_MINUTES: z.string().default("20"),
    SENTRY_DSN: z.string(),
    REDIS_URL: z.string(),
    CHANNEL_REMINDER_USER_IDS: channelReminderUserIdsSchema,
    DEFAULT_TIMEZONE: z.string().default("Europe/Copenhagen"),
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  },
  runtimeEnv: process.env,
  emptyStringAsUndefined: true,
});
