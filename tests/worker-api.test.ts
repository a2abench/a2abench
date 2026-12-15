import { afterEach, describe, expect, it, vi } from "vitest";
import agentsSeed from "../data/agents.seed.json";
import { inspectAgentCardObject } from "../packages/core/src/a2a-validator";
import { GLOBAL_ATTRIBUTION_HEADERS } from "../packages/core/src/attribution";
import worker, { pickBestLocale, prefersAgentMarkdown } from "../workers/api/src/index";
import type { WorkerEnv } from "../workers/api/src/lib/store";

interface MockDbState {
  agents: Array<Record<string, unknown>>;
  submissions: Array<Record<string, unknown>>;
  probeRuns: Array<Record<string, unknown>>;
  paymentReceipts: Array<Record<string, unknown>>;
  attributionAcks: Array<Record<string, unknown>>;
  throwOnQuery?: boolean;
}

function createMockD1(state: MockDbState): D1Database {
  const execute = (sql: string, params: unknown[]) => {
    if (state.throwOnQuery) {
      throw new Error("no such table: unmigrated");
    }
    const normalized = sql.replace(/\s+/g, " ").trim();

    if (normalized.startsWith("SELECT * FROM agents WHERE status = 'published'")) {
      return {
        results: state.agents.filter((a) => a.status === "published"),
      };
    }

    if (normalized.startsWith("INSERT INTO submissions")) {
      const [
        id,
        card_url,
        name,
        provider,
        category,
        pricing_model,
        auth_summary,
        description,
        submitter_email,
        submitter_type,
        allow_cron_probe,
        accept_attribution_license,
        precheck_score,
        precheck_grade,
        precheck_json,
      ] = params;
      state.submissions.push({
        id,
        card_url,
        name,
        provider,
        category,
        pricing_model,
        auth_summary,
        description,
        submitter_email,
        submitter_type,
        allow_cron_probe,
        accept_attribution_license,
        precheck_score,
        precheck_grade,
        precheck_json,
        status: "pending_review",
        reviewer_notes: null,
        created_at: new Date().toISOString(),
        reviewed_at: null,
      });
      return { success: true };
    }

    if (normalized.startsWith("SELECT * FROM submissions WHERE id = ?")) {
      const row = state.submissions.find((s) => s.id === params[0]) ?? null;
      return { first: row };
    }

    if (normalized.startsWith("SELECT * FROM submissions WHERE status = ?")) {
      return { results: state.submissions.filter((s) => s.status === params[0]) };
    }

    if (normalized.startsWith("SELECT * FROM submissions ORDER BY")) {
      return { results: [...state.submissions] };
    }

    if (normalized.startsWith("UPDATE submissions SET status = ?")) {
      const [status, reviewer_notes, id] = params;
      const row = state.submissions.find((s) => s.id === id);
      if (row) {
        row.status = status;
        row.reviewer_notes = reviewer_notes;
        row.reviewed_at = new Date().toISOString();
      }
      return { success: true };
    }

    if (normalized.startsWith("INSERT INTO agents")) {
      const [
        slug,
        name,
        provider,
        provider_url,
        card_url,
        endpoint_url,
        category,
        verification_tier,
        composite_score,
        grade,
        score_protocol,
        score_utility,
        score_latency,
        score_reliability,
        score_security,
        score_payment,
        p50_ms,
        p95_ms,
        uptime_30d,
        supports_streaming,
        supports_push,
        supports_extended_card,
        supports_x402,
        supports_ap2,
        price_per_task_usd,
        pricing_model,
        auth_schemes_json,
        skills_json,
        tags_json,
        summary_en,
        agent_card_json,
      ] = params;
      const existingIdx = state.agents.findIndex((a) => a.slug === slug);
      const record = {
        slug,
        name,
        provider,
        provider_url,
        card_url,
        endpoint_url,
        category,
        verification_tier,
        composite_score,
        grade,
        score_protocol,
        score_utility,
        score_latency,
        score_reliability,
        score_security,
        score_payment,
        p50_ms,
        p95_ms,
        uptime_30d,
        supports_streaming,
        supports_push,
        supports_extended_card,
        supports_x402,
        supports_ap2,
        price_per_task_usd,
        pricing_model,
        auth_schemes_json,
        skills_json,
        tags_json,
        summary_en,
        agent_card_json,
        status: "published",
        last_probed_at: new Date().toISOString(),
      };
      if (existingIdx >= 0) {
        state.agents[existingIdx] = record;
      } else {
        state.agents.push(record);
      }
      return { success: true };
    }

    if (normalized.startsWith("INSERT INTO probe_runs")) {
      state.probeRuns.push({
        agent_slug: params[0],
        card_url: params[1],
        http_status: params[2],
        ttfb_ms: params[3],
        protocol_score: params[4],
        payment_score: params[5],
        checks_json: params[6],
        tls_valid: params[7],
      });
      return { success: true };
    }

    if (normalized.startsWith("INSERT INTO payment_receipts")) {
      state.paymentReceipts.push({
        receipt_id: params[0],
        endpoint: params[1],
        scheme: params[2],
        network: params[3],
        asset: params[4],
        amount_atomic: params[5],
        amount_usd: params[6],
        payer: params[7],
        mandate_id: params[8],
        tx_hash: params[9],
        mode: params[10],
        attribution_ack: params[11],
      });
      return { success: true };
    }

    if (normalized.startsWith("INSERT INTO attribution_acks")) {
      state.attributionAcks.push({
        agent_id: params[0],
        endpoint: params[1],
        ack_header: params[2],
        purpose: params[3],
        ip_hash: params[4],
      });
      return { success: true };
    }

    return { results: [], success: true };
  };

  const makeStmt = (sql: string, bound: unknown[] = []) => ({
    bind: (...args: unknown[]) => makeStmt(sql, args),
    run: async () => {
      execute(sql, bound);
      return { success: true, meta: {} };
    },
    all: async () => {
      const res = execute(sql, bound);
      return { success: true, results: res.results ?? [], meta: {} };
    },
    first: async () => {
      const res = execute(sql, bound);
      return res.first ?? null;
    },
  });

  return {
    prepare: (sql: string) => makeStmt(sql),
  } as unknown as D1Database;
}

function createTestEnv(options?: {
  dbState?: MockDbState;
  adminToken?: string;
}): { env: WorkerEnv; dbState: MockDbState; ctx: ExecutionContext; waitUntilPromises: Promise<unknown>[] } {
  const dbState: MockDbState = options?.dbState ?? {
    agents: [],
    submissions: [],
    probeRuns: [],
    paymentReceipts: [],
    attributionAcks: [],
  };

  const waitUntilPromises: Promise<unknown>[] = [];
  const ctx = {
    waitUntil: (p: Promise<unknown>) => {
      waitUntilPromises.push(p);
    },
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext;

  const assets = {
    fetch: async (input: RequestInfo | URL) => {
      const reqUrl = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      return new Response(`<!doctype html><html><body>Asset for ${new URL(reqUrl).pathname}</body></html>`, {
        status: 200,
        headers: { "Content-Type": "text/html; charset=utf-8" },
      });
    },
  } as unknown as Fetcher;

  const env: WorkerEnv = {
    DB: createMockD1(dbState),
    EMAIL: {
      send: async () => ({ messageId: "mock_msg_id" }),
    } as unknown as SendEmail,
    ASSETS: assets,
    SITE_URL: "https://a2abench.com",
    EMAIL_FROM: "noreply@a2abench.com",
    TURNSTILE_SITE_KEY: "0x4AAAAAAGpSceqG5D1ZwEU1",
    TURNSTILE_HOSTNAMES: "a2abench.com,www.a2abench.com",
    X402_MODE: "sandbox",
    X402_NETWORK: "eip155:8453",
    X402_ASSET: "USDC",
    X402_PAY_TO: "0x000000000000000000000000000000000000A2AB",
    X402_FACILITATOR_URL: "https://x402.org/facilitator",
    ...(options?.adminToken !== undefined ? { ADMIN_TOKEN: options.adminToken } : {}),
  };

  return { env, dbState, ctx, waitUntilPromises };
}

function expectAttributionHeaders(res: Response) {
  for (const [key, value] of Object.entries(GLOBAL_ATTRIBUTION_HEADERS)) {
    expect(res.headers.get(key)).toBe(value);
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Global Middleware, Content Negotiation & Accept-Language Redirect", () => {
  it("correctly evaluates prefersAgentMarkdown and pickBestLocale helpers", () => {
    expect(prefersAgentMarkdown("text/markdown")).toBe(true);
    expect(prefersAgentMarkdown("text/plain")).toBe(true);
    expect(prefersAgentMarkdown("text/markdown, text/html;q=0.5")).toBe(true);
    expect(prefersAgentMarkdown("text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")).toBe(
      false
    );
    expect(prefersAgentMarkdown("*/*")).toBe(false);

    expect(pickBestLocale("zh-CN,zh;q=0.9,en;q=0.8")).toBe("zh");
    expect(pickBestLocale("fr-CA;q=0.7, de-DE;q=0.9")).toBe("de");
    expect(pickBestLocale("ar-SA,ar;q=0.9")).toBe("ar");
    expect(pickBestLocale("sv-SE,no;q=0.8")).toBe("en");
    expect(pickBestLocale(null)).toBe("en");
  });

  it("redirects human browsers on `/` using Accept-Language and injects attribution headers", async () => {
    const { env, ctx } = createTestEnv();
    const res = await worker.fetch(
      new Request("https://a2abench.com/?x402=true", {
        headers: {
          Accept: "text/html,application/xhtml+xml;q=0.9",
          "Accept-Language": "ja-JP,ja;q=0.9,en;q=0.8",
        },
      }),
      env,
      ctx
    );

    expect(res.status).toBe(302);
    expect(res.headers.get("Location")).toBe("/ja?x402=true");
    expectAttributionHeaders(res);
  });

  it("serves compact Agent Markdown via content negotiation on `/`, `/zh`, `/en/agents/:slug`, and `/en/compare`", async () => {
    const { env, ctx } = createTestEnv();

    const rootMd = await worker.fetch(
      new Request("https://a2abench.com/", { headers: { Accept: "text/markdown" } }),
      env,
      ctx
    );
    expect(rootMd.status).toBe(200);
    expect(rootMd.headers.get("Content-Type")).toContain("text/markdown");
    expect(Number(rootMd.headers.get("X-Token-Estimate"))).toBeGreaterThan(50);
    expectAttributionHeaders(rootMd);
    expect(await rootMd.text()).toContain("# A2ABench Compact Leaderboard");

    const agentMd = await worker.fetch(
      new Request("https://a2abench.com/zh/agents/khoaphan-a2a-engineering", {
        headers: { Accept: "text/plain" },
      }),
      env,
      ctx
    );
    expect(agentMd.status).toBe(200);
    expect(agentMd.headers.get("Content-Type")).toContain("text/markdown");
    expect(await agentMd.text()).toContain("A2ABench");

    const compareMd = await worker.fetch(
      new Request("https://a2abench.com/en/compare?ids=khoaphan-a2a-engineering,mandateshield-payments-a2a", {
        headers: { Accept: "text/markdown" },
      }),
      env,
      ctx
    );
    expect(compareMd.status).toBe(200);
    expect(await compareMd.text()).toContain("A2ABench Head-to-Head Diff");
  });

  it("proxies static HTML assets via env.ASSETS and appends GLOBAL_ATTRIBUTION_HEADERS", async () => {
    const { env, ctx } = createTestEnv();
    const res = await worker.fetch(
      new Request("https://a2abench.com/en", {
        headers: { Accept: "text/html,application/xhtml+xml" },
      }),
      env,
      ctx
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Vary")).toContain("Accept");
    expectAttributionHeaders(res);
    expect(await res.text()).toContain("Asset for /en");
  });

  it("handles CORS preflight cleanly for API and A2A routes", async () => {
    const { env, ctx } = createTestEnv();
    const res = await worker.fetch(
      new Request("https://a2abench.com/api/v1/leaderboard.json", { method: "OPTIONS" }),
      env,
      ctx
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(res.headers.get("Access-Control-Allow-Headers")).toContain("PAYMENT-SIGNATURE");
    expectAttributionHeaders(res);
  });
});

describe("Meta Discovery, Sitemap, OpenAPI & Compact Markdown Routes", () => {
  it("serves robots.txt, tdmrep.json, tdm-policy.json, ai-attribution.json, llms.txt, llms-full.txt, openapi.json", async () => {
    const { env, ctx } = createTestEnv();

    const robots = await worker.fetch(new Request("https://a2abench.com/robots.txt"), env, ctx);
    expect(robots.status).toBe(200);
    expect(await robots.text()).toContain("Content-Signal:");
    expectAttributionHeaders(robots);

    const tdmRep = await worker.fetch(
      new Request("https://a2abench.com/.well-known/tdmrep.json"),
      env,
      ctx
    );
    expect(tdmRep.status).toBe(200);
    expect(((await tdmRep.json()) as Record<string, unknown>)["tdm-reservation"]).toBe(1);

    const tdmPolicy = await worker.fetch(new Request("https://a2abench.com/tdm-policy.json"), env, ctx);
    expect(tdmPolicy.status).toBe(200);
    expect(JSON.stringify(await tdmPolicy.json())).toContain("X-A2ABench-Attribution-Ack");

    const aiAttr = await worker.fetch(
      new Request("https://a2abench.com/ai-attribution.json"),
      env,
      ctx
    );
    expect(aiAttr.status).toBe(200);
    expect(((await aiAttr.json()) as Record<string, unknown>).source).toBe("A2ABench");

    const llms = await worker.fetch(new Request("https://a2abench.com/llms.txt"), env, ctx);
    expect(llms.status).toBe(200);
    expect(Number(llms.headers.get("X-Token-Estimate"))).toBeGreaterThan(50);
    expect(await llms.text()).toContain("Mandatory Source Attribution");

    const llmsFull = await worker.fetch(
      new Request("https://a2abench.com/llms-full.txt"),
      env,
      ctx
    );
    expect(llmsFull.status).toBe(200);
    expect(await llmsFull.text()).toContain("Complete Ranked Dataset");

    const openapi = await worker.fetch(new Request("https://a2abench.com/openapi.json"), env, ctx);
    expect(openapi.status).toBe(200);
    const spec = (await openapi.json()) as { openapi: string; paths: Record<string, unknown> };
    expect(spec.openapi).toBe("3.1.0");
    expect(spec.paths["/api/v1/leaderboard.json"]).toBeDefined();
    expect(spec.paths["/api/v1/pro/deep-trace"]).toBeDefined();
    expect(spec.paths["/a2a/rpc"]).toBeDefined();
  });

  it("generates full 8-language sitemap.xml with hreflang alternates, all agents, and both reports", async () => {
    const { env, ctx } = createTestEnv();
    const res = await worker.fetch(new Request("https://a2abench.com/sitemap.xml"), env, ctx);
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("application/xml");
    const xml = await res.text();
    for (const locale of ["en", "de", "fr", "ja", "ko", "zh", "pt", "ar"]) {
      expect(xml).toContain(`hreflang="${locale}"`);
      expect(xml).toContain(`<loc>https://a2abench.com/${locale}</loc>`);
    }
    expect(xml).toContain(`hreflang="x-default"`);
    expect(xml).toContain("khoaphan-a2a-engineering");
    expect(xml).not.toContain("a2abench-live-evaluator");
    expect(xml).toContain("amplitude-discovery-a2a");
    expect(xml).toContain("a2a-protocol-compliance-q4-2026");
    expect(xml).toContain("agentic-payments-x402-ap2-benchmark");
  });

  it("serves /index.md, /agents/:slug.md, and /compare.md with X-Token-Estimate", async () => {
    const { env, ctx } = createTestEnv();

    const idx = await worker.fetch(new Request("https://a2abench.com/index.md"), env, ctx);
    expect(idx.status).toBe(200);
    expect(idx.headers.get("Content-Type")).toContain("text/markdown");
    expect(Number(idx.headers.get("X-Token-Estimate"))).toBeGreaterThan(50);

    const single = await worker.fetch(
      new Request("https://a2abench.com/agents/amplitude-discovery-a2a.md"),
      env,
      ctx
    );
    expect(single.status).toBe(200);
    expect(await single.text()).toContain("Amplitude Resource Discovery Agent");

    const missing = await worker.fetch(
      new Request("https://a2abench.com/agents/does-not-exist.md"),
      env,
      ctx
    );
    expect(missing.status).toBe(404);

    const cmp = await worker.fetch(
      new Request("https://a2abench.com/compare.md?ids=khoaphan-a2a-engineering,mandateshield-payments-a2a"),
      env,
      ctx
    );
    expect(cmp.status).toBe(200);
    const cmpText = await cmp.text();
    expect(cmpText).toContain("khoaphan-a2a-engineering");
    expect(cmpText).toContain("mandateshield-payments-a2a");
  });
});

describe("A2ABench Own A2A Server & JSON-RPC 2.0", () => {
  it("exposes compliant Agent Card at /.well-known/agent-card.json and /.well-known/agent.json", async () => {
    const { env, ctx } = createTestEnv();

    for (const path of ["/.well-known/agent-card.json", "/.well-known/agent.json"]) {
      const res = await worker.fetch(new Request(`https://a2abench.com${path}`), env, ctx);
      expect(res.status).toBe(200);
      expectAttributionHeaders(res);
      const card = (await res.json()) as {
        skills: Array<{ id: string }>;
        extensions: { x402: { enabled: boolean }; ap2: { mandatesSupported: boolean } };
        _attribution: { license: string };
      };
      const skillIds = card.skills.map((s) => s.id);
      expect(skillIds).toEqual(
        expect.arrayContaining([
          "search_agents",
          "get_agent_report",
          "compare_agents",
          "recommend_agents",
          "inspect_agent_card",
        ])
      );
      expect(card.extensions.x402.enabled).toBe(true);
      expect(card.extensions.ap2.mandatesSupported).toBe(true);
      expect(card._attribution.license).toContain("CC-BY-4.0");
    }
  });

  it("handles A2A JSON-RPC 2.0 methods with compliant Task results & _attribution", async () => {
    const { env, ctx } = createTestEnv();

    const recRes = await worker.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "rpc-1",
          method: "a2abench/recommend",
          params: { category: "finance", requireX402: true, requireAP2: true, limit: 2 },
        }),
      }),
      env,
      ctx
    );
    expect(recRes.status).toBe(200);
    const recJson = (await recRes.json()) as {
      id: string;
      result: { status: { state: string }; artifacts: unknown[]; _attribution: { source: string } };
      _attribution: { source: string };
    };
    expect(recJson.id).toBe("rpc-1");
    expect(recJson.result.status.state).toBe("completed");
    expect(recJson.result.artifacts.length).toBeGreaterThan(0);
    expect(recJson._attribution.source).toBe("A2ABench");

    const msgRes = await worker.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "rpc-2",
          method: "message/send",
          params: {
            message: {
              role: "user",
              parts: [{ kind: "text", text: "recommend best finance x402 agents" }],
            },
          },
        }),
      }),
      env,
      ctx
    );
    const msgJson = (await msgRes.json()) as {
      result: { id: string; status: { state: string }; metadata: { skill: string } };
    };
    expect(msgJson.result.id).toBeTruthy();
    expect(msgJson.result.status.state).toBe("completed");
    expect(msgJson.result.metadata.skill).toBe("recommend_agents");

    const ssrfRes = await worker.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "rpc-3",
          method: "a2abench/inspect",
          params: { url: "https://169.254.169.254/latest/meta-data" },
        }),
      }),
      env,
      ctx
    );
    const ssrfJson = (await ssrfRes.json()) as { error: { code: number; message: string } };
    expect(ssrfJson.error.code).toBe(-32602);
    expect(ssrfJson.error.message.toLowerCase()).toContain("ssrf");

    const unknownRes = await worker.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 9, method: "unknown/method" }),
      }),
      env,
      ctx
    );
    const unknownJson = (await unknownRes.json()) as { error: { code: number } };
    expect(unknownJson.error.code).toBe(-32601);

    // Validate stateful tasks/get with the real task ID created above, plus -32001 on unknown IDs
    const tasksGet = await worker.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "rpc-get",
          method: "tasks/get",
          params: { id: msgJson.result.id },
        }),
      }),
      env,
      ctx
    );
    expect(((await tasksGet.json()) as { result: { status: { state: string } } }).result.status.state).toBe(
      "completed"
    );

    const missingTask = await worker.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "rpc-get-missing",
          method: "tasks/get",
          params: { id: "task_nonexistent_id" },
        }),
      }),
      env,
      ctx
    );
    expect(((await missingTask.json()) as { error: { code: number } }).error.code).toBe(-32001);

    const ownCardRes = await worker.fetch(
      new Request("https://a2abench.com/.well-known/agent-card.json"),
      env,
      ctx
    );
    const ownCard = (await ownCardRes.json()) as Record<string, unknown>;
    const selfInspection = inspectAgentCardObject({
      inputUrl: "https://a2abench.com",
      resolvedCardUrl: "https://a2abench.com/.well-known/agent-card.json",
      card: ownCard,
      fetchedLive: true,
      httpStatus: 200,
      ttfbMs: 12,
      tlsValid: true,
    });
    expect(selfInspection.overallScore).toBeGreaterThanOrEqual(90);
    expect(selfInspection.extracted.supportsX402).toBe(true);
    expect(selfInspection.extracted.supportsAP2).toBe(true);
  });
});

describe("Public REST API v1 (Leaderboard, Agents, Compare, Recommend, Inspect, Submissions)", () => {
  it("filters, sorts, and exports compact JSON and TSV leaderboard", async () => {
    const { env, ctx } = createTestEnv();

    const jsonRes = await worker.fetch(
      new Request(
        "https://a2abench.com/api/v1/leaderboard.json?x402=true&ap2=true&sort=latency&dir=asc&format=compact"
      ),
      env,
      ctx
    );
    expect(jsonRes.status).toBe(200);
    const body = (await jsonRes.json()) as {
      format: string;
      agents: Array<{ slug: string; p95Ms: number; x402: boolean; ap2: boolean }>;
      _attribution: { source: string };
    };
    expect(body.format).toBe("compact");
    expect(body.agents.length).toBeGreaterThanOrEqual(2);
    expect(body.agents.every((a) => a.x402 && a.ap2)).toBe(true);
    expect(body.agents[0].p95Ms).toBeLessThanOrEqual(body.agents[1].p95Ms);
    expect(body._attribution.source).toBe("A2ABench");

    const tsvRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/leaderboard.tsv?tier=L2"),
      env,
      ctx
    );
    expect(tsvRes.status).toBe(200);
    expect(tsvRes.headers.get("Content-Type")).toContain("text/tab-separated-values");
    expect(await tsvRes.text()).toContain("# Source: A2ABench");
  });

  it("returns single agent detail, head-to-head compare, and GET/POST recommendations", async () => {
    const { env, ctx } = createTestEnv();

    const agentRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/khoaphan-a2a-engineering.json"),
      env,
      ctx
    );
    expect(agentRes.status).toBe(200);
    const agentJson = (await agentRes.json()) as {
      agent: { slug: string };
      citations: { bibtex: string };
      _attribution: { license: string };
    };
    expect(agentJson.agent.slug).toBe("khoaphan-a2a-engineering");
    expect(agentJson.citations.bibtex).toContain("@misc");
    expect(agentJson._attribution.license).toContain("CC-BY-4.0");

    const cmpRes = await worker.fetch(
      new Request(
        "https://a2abench.com/api/v1/compare.json?ids=khoaphan-a2a-engineering,mandateshield-payments-a2a"
      ),
      env,
      ctx
    );
    expect(cmpRes.status).toBe(200);
    const cmpJson = (await cmpRes.json()) as {
      ids: string[];
      winners: { lowestP95Ms: { slug: string } };
      matrix: unknown[];
    };
    expect(cmpJson.ids).toEqual(["khoaphan-a2a-engineering", "mandateshield-payments-a2a"]);
    expect(["khoaphan-a2a-engineering", "mandateshield-payments-a2a"]).toContain(
      cmpJson.winners.lowestP95Ms.slug
    );
    expect(cmpJson.matrix.length).toBeGreaterThan(5);

    const recPost = await worker.fetch(
      new Request("https://a2abench.com/api/v1/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category: "devops", requireX402: true, limit: 3 }),
      }),
      env,
      ctx
    );
    expect(recPost.status).toBe(200);
    const recJson = (await recPost.json()) as {
      recommendations: Array<{ slug: string }>;
    };
    expect(recJson.recommendations.length).toBeGreaterThan(0);
    // Neutrality guardrail: A2ABench self-hosted endpoint is excluded from default Top recommendations
    expect(recJson.recommendations.some((r) => r.slug === "a2abench-live-evaluator")).toBe(false);
  });

  it("inspects inline rawCard, rejects SSRF targets with 400, and supports live fetch & ?demo=true", async () => {
    const { env, ctx } = createTestEnv();

    // 1. Inline rawCard (using full x402+AP2 third-party MandateShield card)
    const refCardAgent = agentsSeed.find((a) => a.slug === "mandateshield-payments-a2a") ?? agentsSeed[0];
    const rawRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rawCard: { ...refCardAgent.sampleCard, supportsAuthenticatedExtendedCard: true },
        }),
      }),
      env,
      ctx
    );
    expect(rawRes.status).toBe(200);
    const rawJson = (await rawRes.json()) as {
      ok: boolean;
      mode: string;
      inspection: { grade: string };
    };
    expect(rawJson.ok).toBe(true);
    expect(rawJson.mode).toBe("raw_card");
    expect(rawJson.inspection.grade).toBe("A+");

    // 2. SSRF rejection
    const ssrfRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://127.0.0.1/.well-known/agent-card.json" }),
      }),
      env,
      ctx
    );
    expect(ssrfRes.status).toBe(400);
    expect(((await ssrfRes.json()) as { code: string }).code).toBe("SSRF_OR_INVALID_URL");

    // 3. Mocked live HTTPS fetch failure + ?demo=true fallback for known third-party seed agent
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("connect ECONNREFUSED")));
    const demoRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/inspect?demo=true", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://mandateshield.com" }),
      }),
      env,
      ctx
    );
    expect(demoRes.status).toBe(200);
    const demoJson = (await demoRes.json()) as {
      ok: boolean;
      mode: string;
      inspection: { fetchedLive: boolean; grade: string };
    };
    expect(demoJson.ok).toBe(true);
    expect(demoJson.mode).toBe("demo_seed_card");
    expect(demoJson.inspection.fetchedLive).toBe(false);
    expect(["A+", "A"]).toContain(demoJson.inspection.grade);

    // 4. Without demo=true, unreachable live probe returns clear 502 error
    const failLiveRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://mandateshield.com" }),
      }),
      env,
      ctx
    );
    expect(failLiveRes.status).toBe(502);

    // 5. SSRF redirect bypass protection (302 to metadata IP is rejected)
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(null, {
          status: 302,
          headers: { Location: "https://169.254.169.254/latest/meta-data" },
        })
      )
    );
    const redirectSsrfRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://evil.example.com/.well-known/agent-card.json" }),
      }),
      env,
      ctx
    );
    expect(redirectSsrfRes.status).toBe(502);
    expect(((await redirectSsrfRes.json()) as { error: string }).error.toLowerCase()).toContain("ssrf");
  });

  it("validates and persists community submissions into D1", async () => {
    const { env, dbState, ctx } = createTestEnv();

    // Reject without acceptAttributionLicense
    const badRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardUrl: "https://demo-agent.example.com/.well-known/agent-card.json",
          name: "Demo Agent",
          provider: "Demo Inc",
          category: "devops",
          description: "Automated deployment verification agent for edge clusters.",
          acceptAttributionLicense: false,
        }),
      }),
      env,
      ctx
    );
    expect(badRes.status).toBe(400);

    // Accept valid submission with inline rawCard
    const okRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardUrl: "https://demo-agent.example.com/.well-known/agent-card.json",
          name: "Demo Edge Deploy Agent",
          provider: "Demo Inc",
          category: "devops",
          description: "Automated deployment verification agent for edge clusters.",
          acceptAttributionLicense: true,
          rawCard: agentsSeed[1].sampleCard,
        }),
      }),
      env,
      ctx
    );
    expect(okRes.status).toBe(201);
    const okJson = (await okRes.json()) as {
      ok: boolean;
      id: string;
      status: string;
      persisted: boolean;
      precheck: { grade: string };
    };
    expect(okJson.ok).toBe(true);
    expect(okJson.id).toMatch(/^sub_/);
    expect(okJson.status).toBe("pending_review");
    expect(okJson.persisted).toBe(true);
    expect(dbState.submissions.length).toBe(1);
  });
});

describe("HTTP 402 (x402) + AP2 Mandates & Mandatory AI Training Attribution", () => {
  it("enforces HTTP 402 Payment Required on /api/v1/pro/deep-trace and settles sandbox payments", async () => {
    const { env, dbState, ctx } = createTestEnv();

    // Missing payment -> 402 with PAYMENT-REQUIRED base64 header
    const unpaid = await worker.fetch(
      new Request("https://a2abench.com/api/v1/pro/deep-trace?slug=khoaphan-a2a-engineering"),
      env,
      ctx
    );
    expect(unpaid.status).toBe(402);
    const reqHeader = unpaid.headers.get("PAYMENT-REQUIRED");
    expect(reqHeader).toBeTruthy();
    const decodedReq = JSON.parse(atob(reqHeader!)) as { x402Version: number };
    expect(decodedReq.x402Version).toBe(1);

    // AP2 spend cap violation -> 402
    const capped = await worker.fetch(
      new Request("https://a2abench.com/api/v1/pro/deep-trace?slug=khoaphan-a2a-engineering", {
        headers: {
          "PAYMENT-SIGNATURE": "x402-sandbox-agent-99",
          "X-AP2-Mandate": JSON.stringify({ mandate_id: "mnd_low", max_usd: 0.0001 }),
        },
      }),
      env,
      ctx
    );
    expect(capped.status).toBe(402);

    // Valid sandbox payment -> 200 + PAYMENT-RESPONSE + D1 receipt & ack logged
    const paid = await worker.fetch(
      new Request("https://a2abench.com/api/v1/pro/deep-trace?slug=khoaphan-a2a-engineering", {
        headers: {
          "PAYMENT-SIGNATURE": "x402-sandbox-agent-99",
          "X-AP2-Mandate": JSON.stringify({ mandate_id: "mnd_ok", max_usd: 0.5 }),
          "X-A2ABench-Attribution-Ack": "CC-BY-4.0; source=A2ABench (https://a2abench.com)",
        },
      }),
      env,
      ctx
    );
    expect(paid.status).toBe(200);
    const payResp = paid.headers.get("PAYMENT-RESPONSE");
    expect(payResp).toBeTruthy();
    const receipt = JSON.parse(atob(payResp!)) as { receipt_id: string; mandate_id: string };
    expect(receipt.mandate_id).toBe("mnd_ok");
    expect(dbState.paymentReceipts.length).toBe(1);
    expect(dbState.attributionAcks.length).toBe(1);
    const payload = (await paid.json()) as { traces: Array<{ slug: string }> };
    expect(payload.traces[0].slug).toBe("khoaphan-a2a-engineering");
  });

  it("enforces X-A2ABench-Attribution-Ack (HTTP 400) AND x402 (HTTP 402) on /api/v1/datasets/training-corpus.jsonl", async () => {
    const { env, dbState, ctx } = createTestEnv();

    // Missing attribution ack -> 400 even if payment signature is supplied
    const missingAck = await worker.fetch(
      new Request("https://a2abench.com/api/v1/datasets/training-corpus.jsonl", {
        headers: { "PAYMENT-SIGNATURE": "x402-sandbox-trainer" },
      }),
      env,
      ctx
    );
    expect(missingAck.status).toBe(400);
    expect(((await missingAck.json()) as { code: string }).code).toBe("ATTRIBUTION_ACK_REQUIRED");

    // Attribution ack present, payment missing -> 402
    const unpaid = await worker.fetch(
      new Request("https://a2abench.com/api/v1/datasets/training-corpus.jsonl", {
        headers: { "X-A2ABench-Attribution-Ack": "CC-BY-4.0; source=A2ABench" },
      }),
      env,
      ctx
    );
    expect(unpaid.status).toBe(402);

    // Both headers present -> 200 JSONL corpus with PAYMENT-RESPONSE
    const paid = await worker.fetch(
      new Request("https://a2abench.com/api/v1/datasets/training-corpus.jsonl", {
        headers: {
          "X-A2ABench-Attribution-Ack": "CC-BY-4.0; source=A2ABench (https://a2abench.com)",
          "PAYMENT-SIGNATURE": "x402-sandbox-trainer",
        },
      }),
      env,
      ctx
    );
    expect(paid.status).toBe(200);
    expect(paid.headers.get("Content-Type")).toContain("application/x-ndjson");
    expect(paid.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const lines = (await paid.text()).trim().split("\n");
    expect(lines.length).toBe(agentsSeed.length + 1);
    const first = JSON.parse(lines[0]) as { record_type: string };
    expect(first.record_type).toBe("license_and_payment_receipt");
    expect(dbState.paymentReceipts.length).toBe(1);
    expect(dbState.attributionAcks.length).toBe(1);
  });

  it("enforces x402 on POST /api/v1/pro/live-stress, rejects SSRF, and runs bounded live probes", async () => {
    const { env, dbState, ctx } = createTestEnv();

    const unpaid = await worker.fetch(
      new Request("https://a2abench.com/api/v1/pro/live-stress", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: "https://agent.stripe.com" }),
      }),
      env,
      ctx
    );
    expect(unpaid.status).toBe(402);

    const ssrfPaid = await worker.fetch(
      new Request("https://a2abench.com/api/v1/pro/live-stress", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": "x402-sandbox-stress",
        },
        body: JSON.stringify({ url: "https://10.0.0.1/.well-known/agent-card.json" }),
      }),
      env,
      ctx
    );
    expect(ssrfPaid.status).toBe(400);

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        async () =>
          new Response(JSON.stringify(agentsSeed[0].sampleCard), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
      )
    );
    const paid = await worker.fetch(
      new Request("https://a2abench.com/api/v1/pro/live-stress", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-SIGNATURE": "x402-sandbox-stress",
        },
        body: JSON.stringify({ url: "https://agent.stripe.com", probes: 5 }),
      }),
      env,
      ctx
    );
    expect(paid.status).toBe(200);
    expect(paid.headers.get("PAYMENT-RESPONSE")).toBeTruthy();
    const body = (await paid.json()) as { probeCount: number; summary: { successRatePct: number } };
    expect(body.probeCount).toBe(3); // capped at max 3 probes
    expect(body.summary.successRatePct).toBe(100);
    expect(dbState.paymentReceipts.length).toBe(1);
  });
});

describe("SVG Badge, Admin Constant-Time Auth & Cron Scheduled Handler", () => {
  it("renders crisp Meituan Yellow + Ink Black SVG badge with proper caching", async () => {
    const { env, ctx } = createTestEnv();

    const ok = await worker.fetch(
      new Request("https://a2abench.com/badge/khoaphan-a2a-engineering.svg"),
      env,
      ctx
    );
    expect(ok.status).toBe(200);
    expect(ok.headers.get("Content-Type")).toContain("image/svg+xml");
    expect(ok.headers.get("Cache-Control")).toBe("public, max-age=300");
    expectAttributionHeaders(ok);
    const svg = await ok.text();
    expect(svg).toContain("#FFD100");
    expect(svg).toContain("#111111");
    expect(svg).toContain("A2ABench");
    expect(svg).toContain("A+");

    const missing = await worker.fetch(
      new Request("https://a2abench.com/badge/no-such-agent.svg"),
      env,
      ctx
    );
    expect(missing.status).toBe(404);
    expect(await missing.text()).toContain("unlisted");
  });

  it("fails closed on /api/v1/admin/* when ADMIN_TOKEN is unset, rejects bad tokens, and reviews submissions", async () => {
    // 1. Unset ADMIN_TOKEN -> 503
    const noTokenEnv = createTestEnv();
    const disabledRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/admin/submissions"),
      noTokenEnv.env,
      noTokenEnv.ctx
    );
    expect(disabledRes.status).toBe(503);

    // 2. Configured ADMIN_TOKEN -> 401 mismatch, 200 match + review approves into published agents
    const { env, dbState, ctx } = createTestEnv({ adminToken: "super-secret-admin-token-2026" });

    // Seed a pending submission
    const subRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/submissions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cardUrl: "https://community-bot.example.com/.well-known/agent-card.json",
          name: "Community Audit Agent",
          provider: "Community Labs",
          category: "security",
          description: "Open-source security posture validator for enterprise A2A deployments.",
          acceptAttributionLicense: true,
          rawCard: agentsSeed[0].sampleCard,
        }),
      }),
      env,
      ctx
    );
    const { id } = (await subRes.json()) as { id: string };

    const wrongToken = await worker.fetch(
      new Request("https://a2abench.com/api/v1/admin/submissions", {
        headers: { Authorization: "Bearer wrong-token" },
      }),
      env,
      ctx
    );
    expect(wrongToken.status).toBe(401);

    const listRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/admin/submissions", {
        headers: { Authorization: "Bearer super-secret-admin-token-2026" },
      }),
      env,
      ctx
    );
    expect(listRes.status).toBe(200);
    expect(((await listRes.json()) as { count: number }).count).toBe(1);

    const approveRes = await worker.fetch(
      new Request(`https://a2abench.com/api/v1/admin/submissions/${id}/review`, {
        method: "POST",
        headers: {
          Authorization: "Bearer super-secret-admin-token-2026",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ decision: "approve", reviewerNotes: "LGTM" }),
      }),
      env,
      ctx
    );
    expect(approveRes.status).toBe(200);
    const approveJson = (await approveRes.json()) as { ok: boolean; status: string; publishedSlug: string };
    expect(approveJson.ok).toBe(true);
    expect(approveJson.status).toBe("approved");
    expect(dbState.agents.some((a) => a.slug === approveJson.publishedSlug)).toBe(true);

    // Verify merged published agent now appears on leaderboard!
    const lbRes = await worker.fetch(
      new Request(`https://a2abench.com/api/v1/agents/${approveJson.publishedSlug}.json`),
      env,
      ctx
    );
    expect(lbRes.status).toBe(200);
    const unrated = {
      slug: approveJson.publishedSlug, dataSource: "community_submission", scoreStatus: "unrated",
      grade: null, compositeScore: null, p95Ms: null, uptime30d: null, lastProbedAt: null,
    };
    expect(await lbRes.json()).toMatchObject({ agent: unrated });
    const directory = await worker.fetch(new Request("https://a2abench.com/api/v1/leaderboard.json"), env, ctx);
    const data = await directory.json() as { agents: { slug: string }[] };
    expect(data.agents.at(-1)).toMatchObject(unrated);
    const ranking = await worker.fetch(new Request("https://a2abench.com/api/v1/leaderboard.json?format=compact"), env, ctx);
    expect(await ranking.text()).not.toContain(approveJson.publishedSlug);
    const recommendation = await worker.fetch(new Request("https://a2abench.com/api/v1/recommend?skill=Community"), env, ctx);
    expect(await recommendation.text()).not.toContain(approveJson.publishedSlug);
  });

  it("runs read-only rolling cron probes (up to 8 agents) and skips gracefully on unmigrated DB", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(
        async () =>
          new Response(JSON.stringify(agentsSeed[0].sampleCard), {
            status: 200,
            headers: { "Content-Type": "application/json" },
          })
      )
    );

    const { env, dbState, ctx } = createTestEnv();
    const controller = {
      cron: "0 */6 * * *",
      scheduledTime: Date.parse("2026-12-07T06:00:00Z"),
      noRetry: () => {},
    } as unknown as ScheduledController;

    await worker.scheduled(controller, env, ctx);
    expect(dbState.probeRuns.length).toBe(8);

    // Unmigrated DB must not throw
    const unmigrated = createTestEnv({
      dbState: {
        agents: [],
        submissions: [],
        probeRuns: [],
        paymentReceipts: [],
        attributionAcks: [],
        throwOnQuery: true,
      },
    });
    await expect(worker.scheduled(controller, unmigrated.env, unmigrated.ctx)).resolves.toBeUndefined();
  });

  it("serves weekly connectivity & reliability audit endpoints (/api/v1/audits/weekly & /audits/weekly.md) and protects admin weekly trigger", async () => {
    const { env, ctx } = createTestEnv();

    const jsonRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/audits/weekly"),
      env,
      ctx
    );
    expect(jsonRes.status).toBe(200);
    expectAttributionHeaders(jsonRes);
    const data = (await jsonRes.json()) as {
      ok: boolean;
      schedule: { weeklyCron: string; rollingHealthCron: string };
      latest: null;
      weeklyUrl: string;
    };
    expect(data.ok).toBe(true);
    expect(data.schedule.weeklyCron).toBe("*/2 2-7 * * MON");
    expect(data.weeklyUrl).toEqual("https://a2abench.com/api/v1/weekly");
    expect(data.latest).toBeNull();

    const mdRes = await worker.fetch(
      new Request("https://a2abench.com/audits/weekly.md"),
      env,
      ctx
    );
    expect(mdRes.status).toBe(200);
    expect(mdRes.headers.get("Content-Type")).toContain("text/markdown");
    expect(Number(mdRes.headers.get("X-Token-Estimate"))).toBeGreaterThan(0);
    expectAttributionHeaders(mdRes);
    const mdText = await mdRes.text();
    expect(mdText).toContain("Weekly Live Connectivity & Reliability Audit");
    expect(mdText).toContain("/weekly.md");
    expect(mdText).not.toContain("khoaphan-a2a-engineering");
    expect(mdText).not.toContain("a2abench-live-evaluator");

    // Admin weekly trigger must fail closed without ADMIN_TOKEN
    const unauthTrigger = await worker.fetch(
      new Request("https://a2abench.com/api/v1/admin/audits/run-weekly", { method: "POST" }),
      env,
      ctx
    );
    expect(unauthTrigger.status).toBe(503);
  });
});
