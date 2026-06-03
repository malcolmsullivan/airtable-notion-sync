import { AirtableClient } from "../clients/airtable";
import { NotionClient } from "../clients/notion";
import { logger } from "../lib/logger";

export interface SyncResult {
  processed: number;
  created: number;
  updated: number;
  failed: number;
}

/**
 * One-way sync: every Airtable record is upserted into Notion, keyed on its Airtable id.
 * Safe to re-run — the Notion upsert is idempotent on `airtable_id`. A single record failing
 * is logged and counted, not fatal, so one bad row doesn't abort the whole run.
 */
export async function syncRecordsToNotion(
  airtable: AirtableClient,
  notion: NotionClient,
  opts: { pageSize?: number; titleField?: string } = {},
): Promise<SyncResult> {
  const titleField = opts.titleField ?? "Name";
  const result: SyncResult = { processed: 0, created: 0, updated: 0, failed: 0 };

  for await (const record of airtable.listRecords(opts.pageSize)) {
    result.processed++;
    const titleValue = record.fields[titleField];
    const title = titleValue == null ? record.id : String(titleValue);
    try {
      const { created } = await notion.upsertRecord({
        airtableId: record.id,
        title,
        data: JSON.stringify(record.fields),
      });
      if (created) result.created++;
      else result.updated++;
    } catch (err) {
      result.failed++;
      logger.error("sync.record.failed", { airtableId: record.id, error: String(err) });
    }
  }

  logger.info("sync.complete", { ...result });
  return result;
}
