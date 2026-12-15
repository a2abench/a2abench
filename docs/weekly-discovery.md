# Weekly A2A and MCP discovery

Each week measures whether a public product returns usable discovery metadata and how long it takes. Compare products on the same protocol and rubric version. The observations cannot establish task quality, service uptime, security, payment success or an SLA. A single edge location and three samples can miss regional failures and intermittent outages.

## What counts

- A2A gets a single HTTPS GET to the published Agent Card. A success requires HTTP 2xx, JSON, a name and version, at least one skill with an ID and name, and a URL on the card or a supported interface.
- MCP gets a single Streamable HTTP JSON-RPC `initialize` request using the client's configured protocol version. A success requires HTTP 2xx and a matching JSON or SSE response with the protocol version, server name and capabilities. No tool or user task runs.
- A missing public address, tenant-only service, unsupported transport or excluded URL gets `no_endpoint`, zero attempts and no score. The operator's own service and approved submissions that disabled scheduled checks stay out of the roster.
- HTTP 401/403, 402 and 429 stop further attempts for the week. The report distinguishes restricted, payment-required and rate-limited outcomes. None earns a score.
- Failed requests, timeouts, invalid payloads and redirects count as failed observations. Each public address has one attempt per round, a 5,000 ms deadline and a 256 KiB response limit. Redirects are never followed. A missing Cron delivery leaves the item incomplete, so it cannot be mistaken for a product failure.

## Reproduce a score

The [published TypeScript calculation](../packages/core/src/weekly.ts) uses rubric `weekly-discovery-v1`. The only inputs are successful attempts, total attempts and the median duration of valid responses. Product reviews, popularity, licensing, affiliation and community votes have zero weight.

```text
p = valid metadata responses / 3
m = median elapsed time of valid responses in milliseconds
speed = max(0, min(1, (5000 - m) / 4500))
score = round to one decimal place (80 × p + 20 × speed)
```

For two valid responses at 500 ms and 5,000 ms and one timeout, the median is 2,750 ms and the score is 63.3. Fewer than three observed rounds, no valid responses, or any access restriction leaves the score null. A null value must remain unranked. A response digest is SHA-256 over the UTF-8 text of the bounded response or the matched SSE event without its blank-line separator. It identifies observed content but cannot recreate the body. Responses, session headers and credentials are never saved by this job.

## Schedule and records

Cloudflare [Cron Triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/) use UTC and number Sunday as 1. The configured expression `*/2 2-7 * * MON` runs from Monday 02:00 to 07:58 UTC. Three two-hour windows process 60 shards each. The roster is saved atomically at the first invocation for the ISO week, ordered by protocol and slug, so changes to rankings or mid-run deployments cannot move an entry between shards. A round cannot overwrite a saved round. Each batch uses at most four concurrent requests. The current schedule caps the roster at 2,160 entries, leaving headroom for D1 calls under the [Workers subrequest limits](https://developers.cloudflare.com/workers/platform/limits/) and [D1 query limits](https://developers.cloudflare.com/d1/platform/limits/). Check CPU consumption on the actual plan before increasing capacity.

Each reviewed A2A slug is reserved for its catalog entry. A community submission cannot replace a reviewed name, URL, evidence or score. Approved submissions without a published benchmark appear as unrated in the full directory and may receive an independent discovery score when eligible.

The rolling six-hour job only checks A2A cards. Ad hoc six-stage runs remain available at `/api/v1/benchmark/runs`. They never change the published snapshot, tier or weekly results. Archived weekly reports are separate records. Interpret legacy fields such as `uptime30d` as historical samples only. They cannot establish continuous availability.

| Route | Data |
| --- | --- |
| `GET /api/v1/weekly?limit=12` | Current report and the latest 12 summaries, up to 52. No runs returns `latest: null`. |
| `GET /api/v1/weekly/2026-W51` | Full report for an ISO week. An unknown week returns 404. |
| `GET /api/v1/weekly/item/mcp/context7-mcp` | One product's observations, newest first. Use `a2a` for Agent Cards. |
| `GET /weekly.md` | Compact latest report. |
| `GET /api/v1/audits/weekly` | Historical six-stage A2A audits only. No generated baseline. |

The summary counts every roster entry in `expected`. Only final outcomes count toward `recorded`, including excluded addresses and failed checks. Only numeric results count toward `scored`. Unobserved entries have no sample. A partial report has `complete: false` and no completion timestamp. Missing and unreadable storage return HTTP 503 with distinct error codes. The GitHub workflow checks the week and coverage at 09:27 UTC on Monday and retains available reports for 90 days, even on incomplete runs. D1 remains the primary history.

## Release checks

1. Apply migrations through [0007](../db/migrations/0007_weekly_discovery.sql) before deploying the Worker. Existing audit tables are preserved.
2. Run `pnpm exec vitest run tests/weekly-discovery.test.ts`. Tests use SQLite and mocked public responses, including all 180 scheduled slots, without touching production endpoints or records.
3. After deployment verify the configured Cron expression, the HTTP 200 empty state or persisted report, and the first complete Monday window. Inspect failed Cron invocations and the archive workflow if coverage is incomplete. Do not fill gaps with seed data or a different week's observations.
