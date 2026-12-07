import { Redis } from "ioredis";
import { env } from "../env.js";

let client: Redis | null = null;

export function getRedis(): Redis {
  if (!client) {
    client = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: false,
    });

    client.on("error", (error) => {
      console.error("[redis] connection error", error);
    });
  }

  return client;
}

const channelReminderAllowlist = new Set(
  env.CHANNEL_REMINDER_USER_IDS.split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0),
);

export function isChannelReminderAllowed(guildId: string, userId: string): boolean {
  return channelReminderAllowlist.has(`${guildId}:${userId}`);
}
