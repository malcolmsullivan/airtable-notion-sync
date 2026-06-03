import { HttpError, withRetry } from "../lib/retry";

export interface AirtableRecord {
  id: string;
  createdTime: string;
  fields: Record<string, unknown>;
}

export interface AirtableConfig {
  pat: string;
  baseId: string;
  table: string; // table name or id (tbl...)
  baseUrl?: string;
  /** Injectable fetch for tests. */
  fetchImpl?: typeof fetch;
}

export class AirtableClient {
  constructor(private readonly cfg: AirtableConfig) {}

  private get base(): string {
    return this.cfg.baseUrl ?? "https://api.airtable.com/v0";
  }
  private get f(): typeof fetch {
    return this.cfg.fetchImpl ?? fetch;
  }

  private async request<T>(path: string, init: RequestInit = {}): Promise<T> {
    return withRetry(async () => {
      const res = await this.f(`${this.base}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${this.cfg.pat}`,
          "Content-Type": "application/json",
          ...(init.headers ?? {}),
        },
      });
      if (!res.ok) {
        // Airtable rate-limits at 5 req/s and returns 429 (with a ~30s penalty).
        const retryAfter = res.headers.get("retry-after");
        throw new HttpError(
          res.status,
          `Airtable ${res.status} on ${path}: ${await safeText(res)}`,
          retryAfter ? Number(retryAfter) * 1000 : undefined,
        );
      }
      return (await res.json()) as T;
    });
  }

  /** Page through a table. Airtable caps pageSize at 100 and paginates via an `offset` token. */
  async *listRecords(pageSize = 100): AsyncGenerator<AirtableRecord> {
    const table = encodeURIComponent(this.cfg.table);
    let offset: string | undefined;
    do {
      const qs = new URLSearchParams({ pageSize: String(Math.min(pageSize, 100)) });
      if (offset) qs.set("offset", offset);
      const page = await this.request<{ records: AirtableRecord[]; offset?: string }>(
        `/${this.cfg.baseId}/${table}?${qs.toString()}`,
      );
      for (const record of page.records) yield record;
      offset = page.offset;
    } while (offset);
  }
}

async function safeText(res: Response): Promise<string> {
  try {
    return (await res.text()).slice(0, 300);
  } catch {
    return "<no body>";
  }
}
