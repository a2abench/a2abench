import { Hono } from "hono";
import {
  buildAttributionEnvelope,
  buildRobotsTxt,
  buildTdmPolicyJson,
  buildTdmRepJson,
  estimateTokens,
  renderLlmsTxt,
} from "../../../../packages/core/src/attribution";
import { RUBRIC_VERSION } from "../../../../packages/core/src/scoring";
import {
  SUPPORTED_LOCALES,
  getSiteUrl,
  loadAgents,
  loadReports,
  type WorkerEnv,
} from "../lib/store";

export const metaRoutes = new Hono<{ Bindings: WorkerEnv }>();

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function buildOpenApiSpec(siteUrl: string): Record<string, unknown> {
  return {
    openapi: "3.1.0",
    info: {
      title: "A2ABench API & A2A Protocol Evaluation Server",
      version: "1.0.0",
      summary:
        "Independent Live Benchmark, A2A Protocol Validator, and Agentic Payment (x402 / AP2) Trust Index.",
      description:
        "Machine-readable REST, Compact Markdown, A2A JSON-RPC 2.0, and HTTP 402 (x402) metered endpoints for evaluating and routing Agent2Agent (A2A) endpoints. All data is licensed under CC BY 4.0 with mandatory source attribution (Source: A2ABench https://a2abench.com).",
      termsOfService: `${siteUrl}/en/license`,
      license: {
        name: "CC BY 4.0 International (Mandatory AI & Human Attribution)",
        url: `${siteUrl}/en/license`,
      },
      "x-rubric-version": RUBRIC_VERSION,
      "x-attribution": buildAttributionEnvelope(`${siteUrl}/openapi.json`),
    },
    servers: [{ url: siteUrl, description: "A2ABench Cloudflare Global Edge" }],
    paths: {
      "/api/v1/leaderboard.json": {
        get: {
          operationId: "getLeaderboard",
          summary: "List ranked A2A agents with 6-pillar scores and x402/AP2 metadata",
          parameters: [
            { name: "category", in: "query", schema: { type: "string" } },
            { name: "tier", in: "query", schema: { type: "string", enum: ["L2", "L1", "L0"] } },
            { name: "x402", in: "query", schema: { type: "boolean" } },
            { name: "ap2", in: "query", schema: { type: "boolean" } },
            { name: "q", in: "query", schema: { type: "string" } },
            {
              name: "sort",
              in: "query",
              schema: {
                type: "string",
                enum: ["score", "latency", "uptime", "payment", "protocol", "security"],
              },
            },
            { name: "dir", in: "query", schema: { type: "string", enum: ["asc", "desc"] } },
            { name: "format", in: "query", schema: { type: "string", enum: ["full", "compact"] } },
          ],
          responses: {
            "200": { description: "Ranked A2A agent leaderboard with _attribution envelope" },
          },
        },
      },
      "/api/v1/leaderboard.tsv": {
        get: {
          operationId: "getLeaderboardTsv",
          summary: "Download tab-separated A2A benchmark table",
          responses: {
            "200": { description: "TSV benchmark export with attribution comment header" },
          },
        },
      },
      "/api/v1/agents/{slug}.json": {
        get: {
          operationId: "getAgentReport",
          summary: "Retrieve full 6-pillar evaluation report and 30-day history for one A2A agent",
          parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "Agent benchmark report + human/AI citation snippets" },
            "404": { description: "Agent not found" },
          },
        },
      },
      "/api/v1/compare.json": {
        get: {
          operationId: "compareAgents",
          summary: "Head-to-head structured metric diff for up to 5 A2A agents",
          parameters: [
            {
              name: "ids",
              in: "query",
              description: "Comma-separated agent slugs (defaults to top 3)",
              schema: { type: "string" },
            },
          ],
          responses: {
            "200": { description: "Structured head-to-head comparison matrix and winners" },
          },
        },
      },
      "/api/v1/recommend": {
        get: {
          operationId: "recommendAgentsGet",
          summary: "Recommend optimal A2A agents for autonomous routing (query params)",
          parameters: [
            { name: "category", in: "query", schema: { type: "string" } },
            { name: "skill", in: "query", schema: { type: "string" } },
            { name: "minScore", in: "query", schema: { type: "number" } },
            { name: "maxP95Ms", in: "query", schema: { type: "integer" } },
            { name: "requireX402", in: "query", schema: { type: "boolean" } },
            { name: "requireAP2", in: "query", schema: { type: "boolean" } },
            { name: "requireStreaming", in: "query", schema: { type: "boolean" } },
            { name: "limit", in: "query", schema: { type: "integer", maximum: 20 } },
          ],
          responses: { "200": { description: "Ranked routing recommendations with match scores" } },
        },
        post: {
          operationId: "recommendAgentsPost",
          summary: "Recommend optimal A2A agents for autonomous routing (JSON body)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    category: { type: "string" },
                    skill: { type: "string" },
                    minScore: { type: "number" },
                    maxP95Ms: { type: "integer" },
                    requireX402: { type: "boolean" },
                    requireAP2: { type: "boolean" },
                    requireStreaming: { type: "boolean" },
                    limit: { type: "integer" },
                  },
                },
              },
            },
          },
          responses: { "200": { description: "Ranked routing recommendations with match scores" } },
        },
      },
      "/api/v1/inspect": {
        post: {
          operationId: "inspectAgentCard",
          summary: "SSRF-safe live HTTPS probe or inline JSON validation of an A2A Agent Card",
          parameters: [
            {
              name: "demo",
              in: "query",
              description: "Optional fallback to indexed sample card for known seed domains",
              schema: { type: "boolean" },
            },
          ],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  properties: {
                    url: { type: "string", format: "uri" },
                    rawCard: { type: "object" },
                    demo: { type: "boolean" },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "Protocol, security, and x402/AP2 inspection scorecard" },
            "400": { description: "Invalid payload or SSRF-blocked target URL" },
            "502": { description: "Target HTTPS endpoint unreachable" },
          },
        },
      },
      "/api/v1/benchmark/run": {
        post: {
          operationId: "runLiveBenchmark",
          summary:
            "Execute a live 6-stage A2A v1.0 benchmark (Discovery, Wire Conformance, Functional Execution, SSE Streaming, Tail Latency, Usage/CORS/x402)",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["url"],
                  properties: {
                    url: { type: "string", format: "uri" },
                    prompt: { type: "string" },
                    expectedKeywords: { type: "array", items: { type: "string" } },
                    rounds: { type: "integer", minimum: 1, maximum: 5, default: 3 },
                    testStreaming: { type: "boolean" },
                    authHeader: {
                      type: "string",
                      description: "Optional in-memory Authorization header; never persisted or logged.",
                    },
                    paymentHeader: {
                      type: "string",
                      description: "Optional in-memory PAYMENT-SIGNATURE header; never persisted or logged.",
                    },
                    mandateHeader: {
                      type: "string",
                      description: "Optional in-memory X-AP2-Mandate header; never persisted or logged.",
                    },
                    saveToHistory: { type: "boolean", default: true },
                  },
                },
              },
            },
          },
          responses: {
            "200": {
              description:
                "Full 6-stage LiveBenchmarkResult with performance/functionality/usage verdicts, wire transcripts, and persisted runUrl",
            },
            "400": { description: "Invalid payload or SSRF-blocked target URL" },
          },
        },
      },
      "/api/v1/benchmark/runs": {
        get: {
          operationId: "listBenchmarkRuns",
          summary: "List recent persisted live 6-stage A2A benchmark run summaries from D1",
          parameters: [
            { name: "slug", in: "query", schema: { type: "string" } },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50 } },
          ],
          responses: {
            "200": { description: "Recent live benchmark run summaries with _attribution envelope" },
          },
        },
      },
      "/api/v1/benchmark/runs/{runId}": {
        get: {
          operationId: "getBenchmarkRunById",
          summary: "Retrieve a persisted 6-stage LiveBenchmarkResult and wire transcripts by runId",
          parameters: [{ name: "runId", in: "path", required: true, schema: { type: "string" } }],
          responses: {
            "200": { description: "Full persisted LiveBenchmarkResult with _attribution envelope" },
            "404": { description: "Benchmark run not found" },
          },
        },
      },
      "/api/v1/weekly": {
        get: {
          operationId: "getWeeklyDiscovery",
          summary: "A2A and MCP public metadata samples, scores, coverage and previous weeks",
          parameters: [
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 52 } },
          ],
          responses: {
            "200": { description: "Schedule, rubric, latest week (null before first run) and summaries" },
            "503": { description: "Weekly storage is missing or unavailable" },
          },
        },
      },
      "/api/v1/weekly/{auditId}": {
        get: {
          operationId: "getDiscoveryWeek",
          summary: "One week of public discovery observations and scores",
          parameters: [
            { name: "auditId", in: "path", required: true, schema: { type: "string", example: "2026-W51" } },
          ],
          responses: {
            "200": { description: "Weekly report with individual samples" },
            "404": { description: "Week not found" },
            "503": { description: "Weekly storage is missing or unavailable" },
          },
        },
      },
      "/api/v1/weekly/item/{protocol}/{slug}": {
        get: {
          operationId: "getDiscoveryHistory",
          summary: "Public discovery history for one product, newest observation first",
          parameters: [
            { name: "protocol", in: "path", required: true, schema: { type: "string", enum: ["a2a", "mcp"] } },
            { name: "slug", in: "path", required: true, schema: { type: "string" } },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 52 } },
          ],
          responses: {
            "200": { description: "Observed attempts, outcomes, timing, hashes and scores" },
            "400": { description: "Unknown protocol" },
            "503": { description: "Weekly storage is missing or unavailable" },
          },
        },
      },
      "/weekly.md": {
        get: {
          operationId: "getDiscoveryMarkdown",
          summary: "Latest A2A and MCP discovery observations in Markdown",
          responses: { "200": { description: "Weekly coverage, outcomes and scores" } },
        },
      },
      "/api/v1/audits/weekly": {
        get: {
          operationId: "getWeeklyConnectivityAudit",
          summary:
            "Legacy A2A benchmark archive. Scheduled discovery is available at /api/v1/weekly.",
          parameters: [
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 52 } },
          ],
          responses: {
            "200": {
              description:
                "Actual archived A2A audits only. latest is null before the first archived benchmark.",
            },
          },
        },
      },
      "/audits/weekly.md": {
        get: {
          operationId: "getWeeklyAuditMarkdown",
          summary:
            "Ultra-minimal Zero-HTML Agent Markdown table of the latest weekly connectivity, reliability & schema-drift audit",
          responses: {
            "200": { description: "text/markdown weekly connectivity & reliability table with X-Token-Estimate" },
          },
        },
      },
      "/api/v1/submissions": {
        post: {
          operationId: "submitAgent",
          summary: "Submit a new A2A Agent endpoint for automated pre-check and benchmark review",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: [
                    "cardUrl",
                    "name",
                    "provider",
                    "category",
                    "description",
                    "acceptAttributionLicense",
                  ],
                  properties: {
                    cardUrl: { type: "string", format: "uri" },
                    name: { type: "string" },
                    provider: { type: "string" },
                    category: { type: "string" },
                    description: { type: "string" },
                    pricingModel: { type: "string" },
                    authSummary: { type: "string" },
                    submitterEmail: { type: "string" },
                    submitterType: { type: "string", enum: ["human", "agent"] },
                    allowCronProbe: { type: "boolean" },
                    acceptAttributionLicense: { type: "boolean" },
                    rawCard: { type: "object" },
                  },
                },
              },
            },
          },
          responses: {
            "201": { description: "Submission accepted for moderation with precheck results" },
            "400": { description: "Validation failed or SSRF-blocked URL" },
          },
        },
      },
      "/api/v1/pro/deep-trace": {
        get: {
          operationId: "getProDeepTrace",
          summary: "HTTP 402 (x402) metered deep evaluation traces and security check vectors ($0.002 USDC)",
          parameters: [
            { name: "slug", in: "query", schema: { type: "string" } },
            { name: "PAYMENT-SIGNATURE", in: "header", schema: { type: "string" } },
            { name: "X-AP2-Mandate", in: "header", schema: { type: "string" } },
            { name: "X-A2ABench-Attribution-Ack", in: "header", schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "Full raw evaluation traces + PAYMENT-RESPONSE header" },
            "402": { description: "Payment Required with x402 PaymentRequirements & PAYMENT-REQUIRED header" },
          },
        },
      },
      "/api/v1/pro/live-stress": {
        post: {
          operationId: "runProLiveStress",
          summary: "HTTP 402 (x402) metered on-demand live multi-probe audit ($0.005 USDC)",
          responses: {
            "200": { description: "Live edge multi-probe results + PAYMENT-RESPONSE header" },
            "402": { description: "Payment Required with x402 PaymentRequirements" },
          },
        },
      },
      "/api/v1/datasets/training-corpus.jsonl": {
        get: {
          operationId: "getTrainingCorpusJsonl",
          summary:
            "Licensed AI secondary-training benchmark JSONL corpus via x402 ($0.02 USDC) + mandatory X-A2ABench-Attribution-Ack",
          parameters: [
            {
              name: "X-A2ABench-Attribution-Ack",
              in: "header",
              required: true,
              schema: { type: "string" },
            },
            { name: "PAYMENT-SIGNATURE", in: "header", schema: { type: "string" } },
          ],
          responses: {
            "200": { description: "Signed attribution-compliant JSONL training corpus" },
            "400": { description: "Missing mandatory X-A2ABench-Attribution-Ack header" },
            "402": { description: "Payment Required with x402 PaymentRequirements" },
          },
        },
      },
      "/a2a/rpc": {
        post: {
          operationId: "invokeA2ARpc",
          summary: "Standard A2A JSON-RPC 2.0 endpoint",
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["jsonrpc", "method"],
                  properties: {
                    jsonrpc: { type: "string", const: "2.0" },
                    id: { type: ["string", "number", "null"] },
                    method: {
                      type: "string",
                      enum: [
                        "message/send",
                        "message/stream",
                        "tasks/send",
                        "tasks/sendSubscribe",
                        "tasks/get",
                        "tasks/cancel",
                        "a2abench/benchmark",
                        "a2abench/recommend",
                        "a2abench/inspect",
                        "a2abench/compare",
                        "a2abench/leaderboard",
                      ],
                    },
                    params: { type: "object" },
                  },
                },
              },
            },
          },
          responses: {
            "200": { description: "JSON-RPC 2.0 response with compliant A2A Task object & _attribution" },
          },
        },
      },
      "/.well-known/agent-card.json": {
        get: {
          operationId: "getA2ABenchAgentCard",
          summary: "A2ABench's own canonical A2A Agent Card",
          responses: { "200": { description: "A2A Agent Card JSON" } },
        },
      },
      "/index.md": {
        get: {
          operationId: "getCompactLeaderboardMd",
          summary: "Ultra-minimal Agent Markdown leaderboard (~96% lower token cost than HTML)",
          responses: { "200": { description: "text/markdown leaderboard with X-Token-Estimate" } },
        },
      },
      "/agents/{slug}.md": {
        get: {
          operationId: "getCompactAgentMd",
          summary: "Ultra-minimal single agent Markdown report",
          parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "text/markdown agent scorecard" } },
        },
      },
      "/compare.md": {
        get: {
          operationId: "getCompactCompareMd",
          summary: "Ultra-minimal head-to-head Markdown diff",
          parameters: [{ name: "ids", in: "query", schema: { type: "string" } }],
          responses: { "200": { description: "text/markdown diff table" } },
        },
      },
      "/badge/{slug}.svg": {
        get: {
          operationId: "getAgentBadgeSvg",
          summary: "Embeddable flat SVG trust score badge",
          parameters: [{ name: "slug", in: "path", required: true, schema: { type: "string" } }],
          responses: { "200": { description: "image/svg+xml badge" } },
        },
      },
    },
  };
}

metaRoutes.get("/robots.txt", () => {
  return new Response(buildRobotsTxt(), {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
});

metaRoutes.get("/.well-known/tdmrep.json", (c) => {
  return c.json(buildTdmRepJson(), 200, {
    "Cache-Control": "public, max-age=3600",
  });
});

metaRoutes.get("/tdm-policy.json", (c) => {
  return c.json(buildTdmPolicyJson(), 200, {
    "Cache-Control": "public, max-age=3600",
  });
});

metaRoutes.get("/ai-attribution.json", (c) => {
  const siteUrl = getSiteUrl(c.env);
  return c.json(buildAttributionEnvelope(`${siteUrl}/ai-attribution.json`), 200, {
    "Cache-Control": "public, max-age=300",
  });
});

function appendLiveBenchmarkDocsToLlms(baseText: string, siteUrl: string): string {
  const section = [
    "## Live 6-Stage A2A v1.0 Benchmark API (Performance, Functionality & Usage)",
    `- [Run Live 6-Stage A2A Benchmark](${siteUrl}/api/v1/benchmark/run): POST \`{"url": "https://a2abench.com", "rounds": 3}\` for real Discovery, JSON-RPC wire conformance, functional execution, SSE TTFT, tail latency (P50/P95/P99), and CORS/x402 audit`,
    `- [List Recent Live Benchmark Runs](${siteUrl}/api/v1/benchmark/runs): GET recent persisted benchmark summaries (\`?slug=\`, \`?limit=\`)`,
    `- [Retrieve Full Persisted Benchmark Run](${siteUrl}/api/v1/benchmark/runs/{runId}): GET complete 6-stage telemetry and wire transcripts for a specific \`runId\``,
    `- [A2A v1.0 Streaming & Stateful RPC](${siteUrl}/a2a/rpc): Supports \`message/send\`, \`message/stream\` (SSE), \`tasks/sendSubscribe\`, \`tasks/get\`, \`tasks/cancel\`, and \`a2abench/benchmark\``,
    "",
  ].join("\n");

  const marker = "## Agent-to-Agent Paid Endpoints";
  if (baseText.includes(marker)) {
    return baseText.replace(marker, `${section}\n${marker}`);
  }
  return `${baseText.trimEnd()}\n\n${section}`;
}

metaRoutes.get("/llms.txt", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const agents = await loadAgents(c.env);
  const body = appendLiveBenchmarkDocsToLlms(renderLlmsTxt(agents, false), siteUrl);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Token-Estimate": String(estimateTokens(body)),
      "Cache-Control": "public, max-age=300",
    },
  });
});

metaRoutes.get("/llms-full.txt", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const agents = await loadAgents(c.env);
  const body = appendLiveBenchmarkDocsToLlms(renderLlmsTxt(agents, true), siteUrl);
  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Token-Estimate": String(estimateTokens(body)),
      "Cache-Control": "public, max-age=300",
    },
  });
});

metaRoutes.get("/openapi.json", (c) => {
  const siteUrl = getSiteUrl(c.env);
  return c.json(buildOpenApiSpec(siteUrl), 200, {
    "Cache-Control": "public, max-age=3600",
  });
});

metaRoutes.get("/sitemap.xml", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const agents = await loadAgents(c.env);
  const reports = loadReports();
  const defaultLastMod = agents[0]?.lastProbedAt?.slice(0, 10) || "2026-12-07";

  const corePages: Array<{ path: string; changefreq: string; priority: string }> = [
    { path: "", changefreq: "hourly", priority: "1.0" },
    { path: "/compare", changefreq: "daily", priority: "0.8" },
    { path: "/inspect", changefreq: "weekly", priority: "0.8" },
    { path: "/payments", changefreq: "daily", priority: "0.8" },
    { path: "/methodology", changefreq: "weekly", priority: "0.7" },
    { path: "/submit", changefreq: "weekly", priority: "0.7" },
    { path: "/api-docs", changefreq: "weekly", priority: "0.7" },
    { path: "/license", changefreq: "monthly", priority: "0.6" },
    { path: "/reports", changefreq: "weekly", priority: "0.8" },
  ];

  const entries: Array<{ path: string; lastmod: string; changefreq: string; priority: string }> = [
    ...corePages.map((p) => ({ ...p, lastmod: defaultLastMod })),
    ...agents.map((a) => ({
      path: `/agents/${a.slug}`,
      lastmod: a.lastProbedAt?.slice(0, 10) || defaultLastMod,
      changefreq: "daily",
      priority: "0.9",
    })),
    ...reports.map((r) => ({
      path: `/reports/${r.slug}`,
      lastmod: r.updatedAt?.slice(0, 10) || defaultLastMod,
      changefreq: "weekly",
      priority: "0.85",
    })),
  ];

  const urlBlocks: string[] = [];

  for (const entry of entries) {
    const alternates = [
      ...SUPPORTED_LOCALES.map(
        (altLocale) =>
          `    <xhtml:link rel="alternate" hreflang="${altLocale}" href="${escapeXml(
            `${siteUrl}/${altLocale}${entry.path}`
          )}" />`
      ),
      `    <xhtml:link rel="alternate" hreflang="x-default" href="${escapeXml(
        `${siteUrl}/en${entry.path}`
      )}" />`,
    ].join("\n");

    for (const locale of SUPPORTED_LOCALES) {
      const loc = `${siteUrl}/${locale}${entry.path}`;
      urlBlocks.push(
        [
          "  <url>",
          `    <loc>${escapeXml(loc)}</loc>`,
          `    <lastmod>${escapeXml(entry.lastmod)}</lastmod>`,
          `    <changefreq>${entry.changefreq}</changefreq>`,
          `    <priority>${entry.priority}</priority>`,
          alternates,
          "  </url>",
        ].join("\n")
      );
    }
  }

  // Machine-readable root discovery endpoints
  const machinePaths = [
    "/index.md",
    "/llms.txt",
    "/.well-known/agent-card.json",
    "/openapi.json",
  ];
  for (const mp of machinePaths) {
    urlBlocks.push(
      [
        "  <url>",
        `    <loc>${escapeXml(`${siteUrl}${mp}`)}</loc>`,
        `    <lastmod>${escapeXml(defaultLastMod)}</lastmod>`,
        "    <changefreq>daily</changefreq>",
        "    <priority>0.7</priority>",
        "  </url>",
      ].join("\n")
    );
  }

  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
    ...urlBlocks,
    "</urlset>",
    "",
  ].join("\n");

  return new Response(xml, {
    status: 200,
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
});
