import { HttpError, withRetry } from "../lib/retry";

export interface NotionConfig {
  token: string;
  databaseId: string;
  baseUrl?: string;
  /** Injectable fetch for tests. */
  fetchImpl?: typeof fetch;
}

export interface RecordInput {
  /** Airtable record id — the stable key the upsert is idempotent on. */
  airtableId: string;
  title: string;
  /** Optional serialized field payload, stored on the page for reference. */
  data?: string;
}

export class NotionClient {
  constructor(private readonly cfg: NotionConfig) {}

  private get base(): string {
    return this.cfg.baseUrl ?? "https://api.notion.com/v1";
  }
  private get f(): typeof fetch {
    return this.cfg.fetchImpl ?? fetch;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    return withRetry(async () => {
      const res = await this.f(`${this.base}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.cfg.token}`,
          "Notion-Version": "2022-06-28",
          "Content-Type": "application/json",
          ...(init.headers ?? {}),
        },
      });
      if (!res.ok) {
        const retryAfter = res.headers.get("retry-after");
        throw new HttpError(
          res.status,
          `Notion ${res.status} on ${path}`,
          retryAfter ? Number(retryAfter) * 1000 : undefined,
        );
      }
      return (await res.json()) as T;
    });
  }

  /** Look up an existing page by the `airtable_id` rich-text property. */
  async findByAirtableId(airtableId: string): Promise<string | null> {
    const body = JSON.stringify({
      filter: { property: "airtable_id", rich_text: { equals: airtableId } },
      page_size: 1,
    });
    const res = await this.request<{ results: Array<{ id: string }> }>(
      `/databases/${this.cfg.databaseId}/query`,
      { method: "POST", body },
    );
    return res.results[0]?.id ?? null;
  }

  /**
   * Idempotent upsert keyed on `airtable_id`: update the page if it exists, else create it.
   * Keying on the Airtable record id is what makes a re-run safe — no duplicate Notion pages.
   */
  async upsertRecord(input: RecordInput): Promise<{ id: string; created: boolean }> {
    const properties: Record<string, unknown> = {
      Name: { title: [{ text: { content: input.title || input.airtableId } }] },
      airtable_id: { rich_text: [{ text: { content: input.airtableId } }] },
      ...(input.data ? { Data: { rich_text: [{ text: { content: input.data.slice(0, 1900) } }] } } : {}),
    };

    const existing = await this.findByAirtableId(input.airtableId);
    if (existing) {
      await this.request(`/pages/${existing}`, { method: "PATCH", body: JSON.stringify({ properties }) });
      return { id: existing, created: false };
    }
    const created = await this.request<{ id: string }>(`/pages`, {
      method: "POST",
      body: JSON.stringify({ parent: { database_id: this.cfg.databaseId }, properties }),
    });
    return { id: created.id, created: true };
  }
}
