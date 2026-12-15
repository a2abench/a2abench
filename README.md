# A2ABench (`a2abench.com`)

[A2ABench](https://a2abench.com/en) compares A2A and MCP projects in eight languages. Switch protocols to search by capability, inspect a project's evidence or open the [scoring guide](https://a2abench.com/en/methodology).

## What the numbers mean

- **Weekly discovery** measures whether an A2A card or MCP initialization response contains usable public metadata. Each Monday from 02:00 to 07:58 UTC a Cloudflare Worker runs three rounds. Valid response rate contributes 80 points and median response time contributes 20. D1 retains each observation, including failures. Missing, blocked and insufficient samples remain unranked. See [scoring, coverage and limitations](docs/weekly-discovery.md).
- **Historical snapshots** use separate A2A v1.1 and MCP v1.0 rubrics. The directory distinguishes repository reviews from remote measurements. Short checks cannot establish long-term availability. User-initiated tests and votes do not update these scores.
- **Product reviews** include dated G2 ratings, review volume and supplier documentation. See [selection and sources](docs/catalog-additions.md). Ratings describe the product as a whole and have zero weight in the technical score.
- **Sandbox examples** use simulated orders to illustrate task outcomes. They are separate from vendor results.

## Data access

Read the [latest week](https://a2abench.com/api/v1/weekly), [Markdown report](https://a2abench.com/weekly.md) or [OpenAPI specification](https://a2abench.com/openapi.json). The API returns a null latest week until the first scheduled run. The [machine-readable view](https://a2abench.com/agent) also provides snapshot data. A2ABench publishes its [agent card](https://a2abench.com/.well-known/agent-card.json) and supports POST requests to `/a2a/rpc`.

## Historical A2A rubric (v1.1)

Weights are 20% each for protocol and utility, and 15% each for latency, sampled reliability, security and payment readiness. Evidence cards distinguish declared features from tested behavior. [Source code](packages/core/src/scoring.ts) and [evidence calculation](packages/core/src/evidence.ts) are public.

## Mandatory Attribution & AI Training Policy

- **Human Republication (`CC BY 4.0`)**: Must visibly credit `Source: A2ABench (https://a2abench.com)` with canonical URL and probe timestamp.
- **AI Crawlers & Secondary Training (4-Layer Guardrail)**:
  1. `robots.txt` with Cloudflare `Content-Signal: search=yes, ai-input=yes, ai-train=no, use=reference`
  2. W3C TDM Reservation (`/.well-known/tdmrep.json`, `tdm-reservation: 1`) + `/tdm-policy.json`
  3. Edge HTTP Headers (`X-AI-Attribution-Required`, `TDM-Reservation`, `Link: rel="license"`)
  4. Mandatory `_attribution` JSON envelope + `X-A2ABench-Attribution-Ack` header for licensed training corpus (`/api/v1/datasets/training-corpus.jsonl` via `x402`)

---

## Live 6-Stage A2A Evaluation (Performance, Functionality & Usage)

Benchmark any live A2A endpoint (public HTTPS via Cloudflare Edge or localhost/staging via CLI):

```bash
# Run a live 6-stage benchmark via CLI (supports localhost, private VPC & CI quality gates)
pnpm run bench -- https://a2abench.com --rounds 5 --stream --min-score 85

# Or trigger the live Edge benchmark API directly
curl -sS -X POST https://a2abench.com/api/v1/benchmark/run \
  -H "Content-Type: application/json" \
  -d '{"url":"https://a2abench.com","rounds":3,"testStreaming":true}'
```

The 6 active benchmark stages verify:
1. **Discovery & Schema (`GET /.well-known/agent-card.json`)** — A2A v1.0 `supportedInterfaces` / v0.3 schema & Discovery TTFB
2. **JSON-RPC 2.0 Wire & Error Conformance** — real `-32601` / `-32602` negative probes & opaque error safety
3. **Functional Task Execution (`message/send` + `tasks/get`)** — real task execution, custom prompts, keyword assertions & stateful retrieval
4. **SSE Real-Time Streaming (`message/stream`)** — real `text/event-stream` frames & Time-To-First-Event (SSE TTFT)
5. **Performance & Tail Latency Battery** — N timed rounds computing Min / P50 / P95 / P99 / Jitter / Cold vs Warm / RPS
6. **Usage, CORS, Security & x402 Payment Handshake** — `OPTIONS` CORS preflight, auth & HTTP 402 `x402`/`AP2` audit

---

## Local Development & Deployment

```bash
pnpm install
pnpm run verify          # i18n check + Vitest + wrangler types + tsc + Astro build + wrangler dry-run
pnpm run bench -- https://a2abench.com --rounds 3 --stream
pnpm run dev             # Astro frontend dev server
pnpm run dev:worker      # Local Cloudflare Workers + D1 dev server
pnpm run db:migrate:local
# On an authorized release, apply migrations before deploying.
pnpm run db:migrate:remote
pnpm run deploy          # Build & deploy to Cloudflare Workers (a2abench.com)
```

---

## Submitting an A2A Agent

1. **Web Form**: Visit [a2abench.com/en/submit](https://a2abench.com/en/submit)
2. **Programmatic Agent API**: `POST https://a2abench.com/api/v1/submissions`
3. **Open GitHub PR**: Open a Pull Request adding your verified entry to `data/agents.seed.json` (or suggesting multilingual terminology improvements under `src/i18n/messages/`).
