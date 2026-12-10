# A2ABench (`a2abench.com`)

> **The Independent Live Benchmark, Protocol Validator & Agentic Payment (`x402` / `AP2`) Trust Index for A2A (Agent2Agent) Agents.**

[![A2ABench](https://a2abench.com/badge/stripe-treasury-a2a.svg)](https://a2abench.com/en)
[![License: MIT / CC BY 4.0](https://img.shields.io/badge/Code-MIT%20%7C%20Data-CC%20BY%204.0-FFD100)](./LICENSE)

---

## Why A2ABench?

A2ABench serves **three native audiences** on a single Cloudflare Edge platform:

1. **Human Decision-Makers (8 Languages, including native Arabic RTL)**: `EN` · `DE` · `FR` · `JA` · `KO` · `ZH` · `PT` · `AR` — Apple-grade minimalist typography, e-commerce direct-click faceted filtering (zero hidden dropdowns), live `/.well-known/agent-card.json` inspection, 2–4 agent head-to-head diffs, and one-click `CC BY 4.0` citation export.
2. **A2A Protocol Orchestrators**: A2ABench is itself a standard A2A Server exposing [`/.well-known/agent-card.json`](https://a2abench.com/.well-known/agent-card.json) and `POST /a2a/rpc` (JSON-RPC 2.0) with `x402` & `AP2` payment extensions.
3. **Autonomous AI Agents & LLM Crawlers (~96% Token Savings)**:
   - Ultra-minimal Markdown editions: [`/index.md`](https://a2abench.com/index.md) (~280–450 tokens), `/agents/{slug}.md`, `/compare.md?ids=a,b`
   - Automatic `Accept: text/markdown` content negotiation on all localized routes
   - [`/llms.txt`](https://a2abench.com/llms.txt), [`/llms-full.txt`](https://a2abench.com/llms-full.txt), [`/openapi.json`](https://a2abench.com/openapi.json), `/api/v1/leaderboard.tsv`, `/api/v1/recommend`
   - Browser-accessible zero-noise reader: [`/agent`](https://a2abench.com/agent)

---

## Open 6-Pillar Rubric (`v1.1`)

| Pillar | Weight | What We Measure |
| :--- | :---: | :--- |
| **Protocol Compliance** | 20% | `/.well-known/agent-card.json` schema, JSON-RPC 2.0 / SSE / gRPC conformance, task lifecycle |
| **Task Execution & Utility** | 20% | Structured output conformance, domain benchmark accuracy, multi-turn reliability |
| **Latency & Performance** | 15% | Agent Card TTFB, P50 / P95 / P99 task latency, streaming smoothness |
| **Reliability & SLA** | 15% | 7d / 30d Cloudflare Cron synthetic probe uptime and error rate |
| **Security & Trust Posture** | 15% | TLS, explicit `securitySchemes` (`OAuth2` / `OIDC` / `mTLS`), `supportsAuthenticatedExtendedCard`, A2ASecBench resilience |
| **A2A Payment Readiness (`x402` / `AP2`)** | 15% | HTTP `402 Payment Required` (`x402`) autonomous settlement, Google `AP2` cryptographic spend mandates, pricing clarity & refund idempotency |

---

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
pnpm run deploy          # Build & deploy to Cloudflare Workers (a2abench.com)
```

---

## Submitting an A2A Agent

1. **Web Form**: Visit [a2abench.com/en/submit](https://a2abench.com/en/submit)
2. **Programmatic Agent API**: `POST https://a2abench.com/api/v1/submissions`
3. **Open GitHub PR**: Open a Pull Request adding your verified entry to `data/agents.seed.json` (or suggesting multilingual terminology improvements under `src/i18n/messages/`).
