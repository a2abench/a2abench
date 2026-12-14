/// <reference path="../worker-configuration.d.ts" />

import { Hono } from "hono";
import { runLiveA2ABenchmark } from "../../../packages/core/src/a2a-bench-runner";
import {
  GLOBAL_ATTRIBUTION_HEADERS,
  buildAttributionEnvelope,
  renderCompactAgentMarkdown,
  renderCompactCompareMarkdown,
  renderCompactLeaderboardMarkdown,
} from "../../../packages/core/src/attribution";
import type { LocaleCode } from "../../../packages/core/src/types";
import {
  SUPPORTED_LOCALES,
  findAgentBySlug,
  getSiteUrl,
  insertBenchmarkRun,
  insertProbeRun,
  loadAgents,
  type WorkerEnv,
} from "./lib/store";
import { createA2ARoutes } from "./routes/a2a";
import { adminRoutes } from "./routes/admin";
import { agentMdRoutes, createMarkdownResponse, selectAgentsForCompare } from "./routes/agent-md";
import { createAuditRoutes } from "./routes/audits";
import { createAuthVotesRouter } from "./routes/auth-votes";
import { createClaimsRouter } from "./routes/claims";
import { badgeRoutes } from "./routes/badge";
import { createBenchmarkRoutes, createEdgeFetcher, type SelfDispatchFn } from "./routes/benchmark";
import { executeWeeklyAuditSweep } from "./lib/weekly-audit";
import { createMcpRoutes } from "./routes/mcp";
import { metaRoutes } from "./routes/meta";
import { proX402Routes } from "./routes/pro-x402";
import { sandboxMcpRoutes } from "./routes/sandbox-mcp";
import { sandboxPoRoutes } from "./routes/sandbox-po";
import { scenarioRoutes } from "./routes/scenarios";
import { v1Routes } from "./routes/v1";

const LOCALE_SET = new Set<string>(SUPPORTED_LOCALES);

const STATIC_ASSET_EXT_RE =
  /\.(?:js|mjs|css|map|png|jpg|jpeg|webp|avif|gif|ico|svg|woff|woff2|ttf|eot|wasm|pdf|txt|xml|json)$/i;

const CORS_ALLOW_HEADERS =
  "Content-Type, Authorization, Accept, A2A-Version, MCP-Protocol-Version, Mcp-Session-Id, PAYMENT-SIGNATURE, X-PAYMENT, X-AP2-Mandate, X-A2ABench-Attribution-Ack, X-A2ABench-Sandbox-Session";
const CORS_EXPOSE_HEADERS =
  "Mcp-Session-Id, MCP-Protocol-Version, PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-Payment-Receipt-Id, X-Token-Estimate, X-AI-Attribution-Required, Content-Signal, TDM-Reservation, TDM-Policy, X-View-Mode";

function isCorsPath(pathname: string): boolean {
  return (
    pathname.startsWith("/api/") ||
    pathname.startsWith("/.well-known/") ||
    pathname.startsWith("/a2a/") ||
    pathname.startsWith("/sandbox/") ||
    pathname.startsWith("/audits/") ||
    pathname.startsWith("/badge/") ||
    pathname === "/index.md" ||
    pathname === "/mcp.md" ||
    pathname === "/compare.md" ||
    (pathname.startsWith("/agents/") && pathname.endsWith(".md")) ||
    pathname === "/llms.txt" ||
    pathname === "/llms-full.txt" ||
    pathname === "/openapi.json" ||
    pathname === "/tdm-policy.json" ||
    pathname === "/ai-attribution.json"
  );
}

/**
 * Determines whether the client explicitly prefers Agent Markdown (`text/markdown`
 * or `text/plain` without `text/html`).
 */
export function prefersAgentMarkdown(acceptHeader: string | null): boolean {
  if (!acceptHeader || !acceptHeader.trim()) return false;

  let mdQ = 0;
  let plainQ = 0;
  let htmlQ = 0;

  for (const rawRange of acceptHeader.split(",")) {
    const parts = rawRange.trim().split(";");
    const mediaType = (parts[0] || "").trim().toLowerCase();
    if (!mediaType) continue;

    let q = 1;
    for (let i = 1; i < parts.length; i++) {
      const param = parts[i].trim().toLowerCase();
      if (param.startsWith("q=")) {
        const parsed = Number(param.slice(2));
        if (Number.isFinite(parsed)) {
          q = Math.max(0, Math.min(1, parsed));
        }
      }
    }

    if (mediaType === "text/markdown" || mediaType === "text/x-markdown") {
      mdQ = Math.max(mdQ, q);
    } else if (mediaType === "text/plain") {
      plainQ = Math.max(plainQ, q);
    } else if (mediaType === "text/html" || mediaType === "application/xhtml+xml") {
      htmlQ = Math.max(htmlQ, q);
    }
  }

  if (mdQ > 0 && mdQ > htmlQ) return true;
  if (plainQ > 0 && htmlQ === 0) return true;
  return false;
}

/**
 * Negotiates the best supported locale from the browser `Accept-Language` header.
 */
export function pickBestLocale(acceptLanguage: string | null): LocaleCode {
  if (!acceptLanguage || !acceptLanguage.trim()) return "en";

  const parsed = acceptLanguage
    .split(",")
    .map((entry, idx) => {
      const parts = entry.trim().split(";");
      const tag = (parts[0] || "").trim().toLowerCase();
      let q = 1;
      for (let i = 1; i < parts.length; i++) {
        const p = parts[i].trim().toLowerCase();
        if (p.startsWith("q=")) {
          const val = Number(p.slice(2));
          if (Number.isFinite(val)) q = Math.max(0, Math.min(1, val));
        }
      }
      return { tag, primary: tag.split("-")[0] || "", q, idx };
    })
    .filter((item) => item.tag && item.q > 0)
    .sort((a, b) => (b.q !== a.q ? b.q - a.q : a.idx - b.idx));

  for (const item of parsed) {
    if (LOCALE_SET.has(item.primary)) {
      return item.primary as LocaleCode;
    }
  }

  return "en";
}

function applyGlobalHeaders(response: Response, pathname: string): Response {
  const headers = new Headers(response.headers);

  for (const [key, value] of Object.entries(GLOBAL_ATTRIBUTION_HEADERS)) {
    headers.set(key, value);
  }

  headers.set("X-Content-Type-Options", "nosniff");
  headers.set("Referrer-Policy", "strict-origin-when-cross-origin");

  if (isCorsPath(pathname)) {
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("Access-Control-Allow-Methods", "GET, POST, DELETE, OPTIONS");
    headers.set("Access-Control-Allow-Headers", CORS_ALLOW_HEADERS);
    headers.set("Access-Control-Expose-Headers", CORS_EXPOSE_HEADERS);
  }

  const contentType = headers.get("Content-Type") || "";
  if (contentType.includes("text/html")) {
    const existingVary = headers.get("Vary");
    if (!existingVary) {
      headers.set("Vary", "Accept");
    } else if (!existingVary.toLowerCase().includes("accept")) {
      headers.set("Vary", `${existingVary}, Accept`);
    }
  }

  // Stream response body directly without buffering
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

export const app = new Hono<{ Bindings: WorkerEnv }>();

// Global CORS preflight + Attribution headers middleware
app.use("*", async (c, next) => {
  const pathname = new URL(c.req.url).pathname;

  if (c.req.method === "OPTIONS" && isCorsPath(pathname)) {
    const preflight = new Response(null, {
      status: 204,
      headers: {
        "Access-Control-Max-Age": "86400",
      },
    });
    return applyGlobalHeaders(preflight, pathname);
  }

  await next();
  c.res = applyGlobalHeaders(c.res, pathname);
});

// Explicit error handler (never uses passThroughOnException)
app.onError((err, c) => {
  const pathname = new URL(c.req.url).pathname;
  const siteUrl = getSiteUrl(c.env);
  console.error(
    JSON.stringify({
      level: "error",
      event: "unhandled_worker_error",
      method: c.req.method,
      path: pathname,
      error: err.message,
    })
  );

  const errorRes = new Response(
    JSON.stringify({
      ok: false,
      error: "Internal server error",
      _attribution: buildAttributionEnvelope(`${siteUrl}${pathname}`),
    }),
    {
      status: 500,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    }
  );
  return applyGlobalHeaders(errorRes, pathname);
});

// Self-dispatch resolver prevents Cloudflare Workers Error 522 same-zone self-fetch loops
const selfDispatch: SelfDispatchFn = (request, env, ctx) => app.fetch(request, env, ctx);
const a2aRoutes = createA2ARoutes(() => selfDispatch);
const benchmarkRoutes = createBenchmarkRoutes(() => selfDispatch);
const mcpRoutes = createMcpRoutes(() => selfDispatch);
const auditRoutes = createAuditRoutes(() => selfDispatch);
const authVotesRoutes = createAuthVotesRouter();
const claimsRoutes = createClaimsRouter(() => selfDispatch);

// Mount structured edge route groups
app.route("/", metaRoutes);
app.route("/", agentMdRoutes);
app.route("/", a2aRoutes);
app.route("/", badgeRoutes);
app.route("/api/v1", authVotesRoutes);
app.route("/api/v1", claimsRoutes);
app.route("/", v1Routes);
app.route("/", sandboxPoRoutes);
app.route("/", sandboxMcpRoutes);
app.route("/", scenarioRoutes);
app.route("/", benchmarkRoutes);
app.route("/", mcpRoutes);
app.route("/", proX402Routes);
app.route("/", adminRoutes);
app.route("/", auditRoutes);

// Root `/` — Agent Markdown negotiation OR Accept-Language 302 redirect for humans
app.get("/", async (c) => {
  const accept = c.req.header("Accept") ?? null;
  if (prefersAgentMarkdown(accept)) {
    const agents = await loadAgents(c.env);
    return createMarkdownResponse(renderCompactLeaderboardMarkdown(agents), 200);
  }

  const locale = pickBestLocale(c.req.header("Accept-Language") ?? null);
  const url = new URL(c.req.url);
  const location = `/${locale}${url.search}`;

  return new Response(null, {
    status: 302,
    headers: {
      Location: location,
      Vary: "Accept, Accept-Language",
      "Cache-Control": "no-store",
    },
  });
});

// Content Negotiation for localized human HTML routes + Static Assets passthrough
app.all("*", async (c) => {
  const url = new URL(c.req.url);
  const pathname = url.pathname;
  const accept = c.req.header("Accept") ?? null;

  if (
    (c.req.method === "GET" || c.req.method === "HEAD") &&
    !STATIC_ASSET_EXT_RE.test(pathname) &&
    prefersAgentMarkdown(accept)
  ) {
    const trimmed = pathname.replace(/\/+$/, "") || "/";
    const segments = trimmed.split("/").filter(Boolean);

    if (segments.length >= 1 && LOCALE_SET.has(segments[0])) {
      // `/:locale` -> Compact leaderboard
      if (segments.length === 1) {
        const agents = await loadAgents(c.env);
        return createMarkdownResponse(renderCompactLeaderboardMarkdown(agents), 200);
      }

      // `/:locale/agents/:slug` -> Compact single agent report
      if (segments.length === 3 && segments[1] === "agents") {
        const slug = segments[2];
        const agent = await findAgentBySlug(c.env, slug);
        if (!agent) {
          const siteUrl = getSiteUrl(c.env);
          return createMarkdownResponse(
            [
              "---",
              `source: A2ABench (${siteUrl})`,
              "license: CC-BY-4.0 (Mandatory attribution required)",
              "status: 404",
              "---",
              "",
              `# Agent Not Found: \`${slug}\``,
              "",
              `Browse indexed agents at \`${siteUrl}/index.md\`.`,
              "",
            ].join("\n"),
            404
          );
        }
        return createMarkdownResponse(renderCompactAgentMarkdown(agent), 200);
      }

      // `/:locale/compare` -> Compact head-to-head diff
      if (segments.length === 2 && segments[1] === "compare") {
        const agents = await loadAgents(c.env);
        const selected = selectAgentsForCompare(agents, url.searchParams.get("ids"));
        return createMarkdownResponse(renderCompactCompareMarkdown(selected), 200);
      }

      // Other localized pages fall back to compact leaderboard index when markdown is requested
      const agents = await loadAgents(c.env);
      return createMarkdownResponse(renderCompactLeaderboardMarkdown(agents), 200);
    }
  }

  // Static Astro asset passthrough (streams body directly; middleware attaches attribution headers)
  if (c.env?.ASSETS && typeof c.env.ASSETS.fetch === "function") {
    const assetResponse = await c.env.ASSETS.fetch(c.req.raw);
    return new Response(assetResponse.body, {
      status: assetResponse.status,
      statusText: assetResponse.statusText,
      headers: new Headers(assetResponse.headers),
    });
  }

  const siteUrl = getSiteUrl(c.env);
  return c.json(
    {
      ok: false,
      error: "Not Found",
      path: pathname,
      _attribution: buildAttributionEnvelope(`${siteUrl}${pathname}`),
    },
    404
  );
});

async function runScheduledProbes(
  controller: ScheduledController,
  env: Env,
  ctx?: ExecutionContext
): Promise<void> {
  // Sharded full-catalog weekly connectivity, reliability & schema-drift audit
  // Every Monday 02:00 / 03:00 / 04:00 UTC (3 shards × ~45 agents -> 130+ agents cleanly within Worker limits)
  if (
    controller.cron === "0 2 * * 1" ||
    controller.cron === "0 3 * * 1" ||
    controller.cron === "0 4 * * 1"
  ) {
    const shardIndex =
      controller.cron === "0 2 * * 1" ? 0 : controller.cron === "0 3 * * 1" ? 1 : 2;
    await executeWeeklyAuditSweep(env as WorkerEnv, {
      triggerSource: "cron_weekly",
      rounds: 1,
      concurrency: 5,
      timeoutMs: 5000,
      shardIndex,
      shardCount: 3,
      selfDispatch,
      ctx,
    });
    return;
  }

  const agents = await loadAgents(env);
  if (agents.length === 0) return;

  const batchSize = Math.min(8, agents.length);
  const rotationBucket = Math.floor((controller.scheduledTime || Date.now()) / 3_600_000);
  const startIndex = (rotationBucket * batchSize) % agents.length;

  const selected = Array.from({ length: batchSize }, (_, i) => {
    return agents[(startIndex + i) % agents.length];
  });

  const edgeFetcher = createEdgeFetcher(getSiteUrl(env), env, ctx, selfDispatch);

  const probeSummaries: Array<{
    slug: string;
    ok: boolean;
    httpStatus: number;
    ttfbMs: number;
    overallScore: number;
    grade: string;
    persisted: boolean;
    benchmarkPersisted: boolean;
  }> = [];

  for (const agent of selected) {
    const bench = await runLiveA2ABenchmark({
      targetUrl: agent.cardUrl,
      rounds: 1,
      timeoutMs: 5000,
      allowLocalhost: false,
      mode: "edge_live",
      agentSlug: agent.slug,
      fetcher: edgeFetcher,
    });

    const discoveryTranscript = bench.transcripts.find((t) => t.stage === "discovery");
    const httpStatus = bench.cardInspection?.httpStatus ?? discoveryTranscript?.httpStatus ?? 0;

    const dbRes = await insertProbeRun(env, {
      agentSlug: agent.slug,
      cardUrl: bench.resolvedCardUrl || agent.cardUrl,
      httpStatus,
      ttfbMs: bench.performance.discoveryTtfbMs,
      protocolScore: bench.cardInspection?.protocolScore ?? 0,
      paymentScore: bench.cardInspection?.paymentScore ?? 0,
      checksJson: JSON.stringify(
        bench.cardInspection?.checks ?? [{ error: discoveryTranscript?.error || "Discovery failed" }]
      ),
      tlsValid: bench.cardInspection?.tlsValid ?? agent.cardUrl.startsWith("https://"),
    });

    let benchmarkPersisted = false;
    if (bench.cardInspection) {
      const benchRes = await insertBenchmarkRun(env, bench);
      benchmarkPersisted = benchRes.persisted;
    }

    probeSummaries.push({
      slug: agent.slug,
      ok: Boolean(bench.cardInspection),
      httpStatus,
      ttfbMs: bench.performance.discoveryTtfbMs,
      overallScore: bench.overallScore,
      grade: bench.grade,
      persisted: dbRes.persisted,
      benchmarkPersisted,
    });
  }

  console.log(
    JSON.stringify({
      level: "info",
      event: "scheduled_probe_run_completed",
      cron: controller.cron,
      scheduledTime: controller.scheduledTime,
      probedCount: probeSummaries.length,
      persistedCount: probeSummaries.filter((p) => p.persisted).length,
      benchmarkPersistedCount: probeSummaries.filter((p) => p.benchmarkPersisted).length,
      results: probeSummaries,
    })
  );
}

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    return app.fetch(request, env, ctx);
  },
  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    await runScheduledProbes(controller, env, ctx);
  },
} satisfies ExportedHandler<Env>;
