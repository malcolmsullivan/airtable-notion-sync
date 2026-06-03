import { loadConfig } from "../config";
import { createWebhookServer } from "./server";
import { logger } from "../lib/logger";

const cfg = loadConfig();
if (!cfg.webhookMacSecret) {
  throw new Error("AIRTABLE_WEBHOOK_MAC_SECRET is required to run the webhook server");
}

const server = createWebhookServer({
  macSecret: cfg.webhookMacSecret,
  onPing: async (ping) => {
    // A real handler would fetch the webhook payloads and enqueue an incremental re-sync.
    logger.info("airtable.webhook.ping", { webhookId: ping.webhook?.id, timestamp: ping.timestamp });
  },
});

const port = Number(process.env.PORT ?? "3000");
server.listen(port, () => logger.info("webhook.listening", { port }));
