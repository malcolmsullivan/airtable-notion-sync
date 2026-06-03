# airtable-notion-sync

[![CI](https://github.com/malcolmsullivan/airtable-notion-sync/actions/workflows/ci.yml/badge.svg)](https://github.com/malcolmsullivan/airtable-notion-sync/actions/workflows/ci.yml)
&nbsp;TypeScript · Node 20 · License **MIT**

A small, production-shaped connector that mirrors an **Airtable table** into a **Notion database** —
plus a webhook receiver for near-real-time updates. It's built around the parts that actually break
integrations in production: **rate limits, duplicate webhook deliveries, and partial failures.**

> Why it exists: most "sync scripts" work in the demo and fall over in week two — Airtable's 5 req/s
> 429s, a webhook delivered twice, one malformed record aborting the whole run. This handles those.

## Architecture

```
  Airtable  ──(poll: GET /v0/{baseId}/{table}, paged via offset)──┐
                                                                  ├──► upsert into Notion
  Airtable  ──(webhook ping)──► verify X-Airtable-Content-MAC ────┘     idempotent on airtable_id
                  │                          │                          (update if present, else create)
                  │                          └── dedupe by webhook id + timestamp (idempotency store)
                  └── every outbound call wrapped in withRetry (429 Retry-After + exp. backoff + jitter)
```

- **`src/lib/retry.ts`** — `withRetry`: honours a server `Retry-After`, otherwise exponential backoff with
  jitter; retries 429/5xx and raw network errors only. Unit-tested with injected clock/RNG.
- **`src/lib/idempotency.ts`** — stable keys + TTL store + `once()`; makes webhook redelivery and re-runs safe.
- **`src/clients/airtable.ts`** — typed client over `fetch`; pages a table via Airtable's `offset` token.
- **`src/clients/notion.ts`** — upserts a page keyed on an `airtable_id` property (update-or-create).
- **`src/sync/recordsToNotion.ts`** — the pull→upsert loop; one bad record is counted, not fatal.
- **`src/webhook/server.ts`** — Airtable HMAC-SHA256 MAC verification + per-notification idempotency.

## Run

```bash
npm install
cp .env.example .env           # fill in tokens — or use 1Password (below)
npm start                      # one-shot: sync the Airtable table → Notion
npm run webhook                # start the webhook receiver (PORT, default 3000)
```

The target Notion database needs a **title** `Name`, a rich-text `airtable_id`, and (optional) a `Data`
rich-text property, and must be shared with the integration. `TITLE_FIELD` picks which Airtable field
becomes the Notion title.

### Secrets via 1Password (optional, recommended)
Keep no plaintext `.env`: put the tokens in 1Password and inject at runtime —
```bash
op run --env-file=.env.op -- npm start
```
where `.env.op` maps `AIRTABLE_PAT` / `NOTION_TOKEN` to `op://` references.

## Test & CI

```bash
npm test          # vitest — retry/backoff, idempotency, and Airtable MAC-verification units
npm run typecheck # tsc --noEmit (strict)
```
CI (`.github/workflows/ci.yml`) runs typecheck + tests on Node 20. The tests are network-free (the clients
take an injectable `fetch`), so they're fast and deterministic.

## What broke and how I fixed it
*(The real value of reading this repo.)*
- **A 429 storm aborted the run.** Airtable rate-limits at 5 req/s and returns 429 with a ~30s penalty.
  Fix: every call goes through `withRetry`, which honours a `Retry-After` first and otherwise backs off
  exponentially with jitter. Only 429/5xx/network errors retry — a 422 fails fast.
- **Airtable redelivered a webhook → duplicate Notion pages.** Fix: each notification is processed
  `once()` by `webhook id + timestamp`; and the Notion write is an **upsert keyed on `airtable_id`**, so
  even a full re-run can't create duplicates.
- **One malformed record killed the whole sync.** Fix: per-record try/catch — failures are logged and
  counted, the loop continues, and the run reports `{processed, created, updated, failed}`.

## License
MIT.
