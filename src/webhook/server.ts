import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createHmac, timingSafeEqual } from "node:crypto";

import { MemoryIdempotencyStore, once, idempotencyKey, type IdempotencyStore } from "../lib/idempotency";
import { logger } from "../lib/logger";

export interface AirtablePing {
  base?: { id: string };
  webhook?: { id: string };
  timestamp?: string;
}

/**
 * Verify an Airtable webhook notification.
 * Airtable signs the raw body with HMAC-SHA256 using the webhook's base64 MAC secret (as raw key
 * bytes) and sends `X-Airtable-Content-MAC: hmac-sha256=<base64>`. Compared in constant time.
 */
export function verifyAirtableSignature(macSecretBase64: string, body: string, header: string): boolean {
  const key = Buffer.from(macSecretBase64, "base64");
  const expected = "hmac-sha256=" + createHmac("sha256", key).update(body, "utf8").digest("base64");
  const a = Buffer.from(expected);
  const b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface WebhookOptions {
  macSecret: string;
  onPing: (ping: AirtablePing) => Promise<void>;
  store?: IdempotencyStore;
}

/**
 * HTTP server for Airtable webhook notifications. Rejects bad MACs, and processes each
 * notification at most once (Airtable may redeliver). The payload is only a ping — a real handler
 * would fetch the webhook payloads and enqueue an incremental re-sync.
 */
export function createWebhookServer(opts: WebhookOptions) {
  const store = opts.store ?? new MemoryIdempotencyStore();
  return createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      void handle(req, res, chunks, opts, store);
    });
  });
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  chunks: Buffer[],
  opts: WebhookOptions,
  store: IdempotencyStore,
): Promise<void> {
  const body = Buffer.concat(chunks).toString("utf8");
  const mac = (req.headers["x-airtable-content-mac"] as string | undefined) ?? "";

  if (!verifyAirtableSignature(opts.macSecret, body, mac)) {
    res.writeHead(401).end("invalid signature");
    return;
  }
  try {
    const ping = JSON.parse(body) as AirtablePing;
    const key = idempotencyKey(["airtable-ping", ping.webhook?.id ?? "", ping.timestamp ?? ""]);
    const outcome = await once(store, key, () => opts.onPing(ping));
    if (outcome.deduped) logger.info("webhook.duplicate.ignored", { webhookId: ping.webhook?.id });
    res.writeHead(200).end("ok");
  } catch (err) {
    logger.error("webhook.error", { error: String(err) });
    res.writeHead(500).end("error");
  }
}
