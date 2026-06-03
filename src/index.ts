import { loadConfig } from "./config";
import { AirtableClient } from "./clients/airtable";
import { NotionClient } from "./clients/notion";
import { syncRecordsToNotion } from "./sync/recordsToNotion";
import { logger } from "./lib/logger";

async function main(): Promise<void> {
  const cfg = loadConfig();
  const airtable = new AirtableClient(cfg.airtable);
  const notion = new NotionClient({ token: cfg.notion.token, databaseId: cfg.notion.databaseId });

  const result = await syncRecordsToNotion(airtable, notion, {
    pageSize: cfg.pageSize,
    titleField: cfg.titleField,
  });
  logger.info("done", { ...result });
}

main().catch((err) => {
  logger.error("fatal", { error: String(err) });
  process.exit(1);
});
