import { Hono, type ExecutionContext as HonoExecutionContext } from "hono";
import { runLiveA2ABenchmark } from "../../../../packages/core/src/a2a-bench-runner";
import { inspectAgentCardObject } from "../../../../packages/core/src/a2a-validator";
import {
  buildAttributionEnvelope,
  renderCompactCompareMarkdown,
  renderCompactLeaderboardMarkdown,
} from "../../../../packages/core/src/attribution";
import { recommendAgents, sortAgents } from "../../../../packages/core/src/scoring";
import { resolveSafeCardTargets } from "../../../../packages/core/src/ssrf-guard";
import type { A2AAgentRecord } from "../../../../packages/core/src/types";
import { X402_PRICING_CATALOG } from "../../../../packages/core/src/x402";
import {
  cancelA2ATask,
  fetchAndInspectLiveCard,
  findAgentBySlug,
  findMatchingSeedAgentByUrl,
  getA2ATask,
  getSiteUrl,
  getX402Config,
  insertBenchmarkRun,
  loadAgents,
  saveA2ATask,
  type StoredA2ATask,
  type WorkerEnv,
} from "../lib/store";
import { selectAgentsForCompare } from "./agent-md";
import { createEdgeFetcher, type SelfDispatchFn } from "./benchmark";

const OWN_SKILLS = [
  {
    id: "search_agents",
    name: "Search Ranked A2A Agents",
    description:
      "Filter and rank indexed A2A agents by category, service region, supported language, verification tier (L2/L1/L0), x402/AP2 payment support, latency, or keyword.",
    tags: ["leaderboard", "search", "benchmark", "discovery", "region", "language"],
  },
  {
    id: "get_agent_report",
    name: "Get Agent 6-Pillar Benchmark Report",
    description:
      "Retrieve complete 6-pillar scores, P50/P95/P99 latency, 30-day uptime history, auth schemes, and x402/AP2 readiness for a specific agent slug.",
    tags: ["report", "telemetry", "sla", "trust"],
  },
  {
    id: "compare_agents",
    name: "Head-to-Head Agent Comparison",
    description:
      "Generate a structured metric diff and compact Markdown comparison table across 2 to 5 A2A agents.",
    tags: ["compare", "diff", "routing"],
  },
  {
    id: "recommend_agents",
    name: "Autonomous Routing Recommendation",
    description:
      "Recommend top-N production A2A endpoints matching category, service region, language, skill, latency ceiling (maxP95Ms), minimum score, and x402/AP2 constraints.",
    tags: ["recommend", "routing", "region", "language", "x402", "ap2"],
  },
  {
    id: "inspect_agent_card",
    name: "Live A2A Agent Card Validator",
    description:
      "Audit any public HTTPS Agent Card URL or inline JSON object against A2ABench protocol, security, and x402/AP2 compliance rules.",
    tags: ["inspect", "validator", "security", "protocol"],
  },
  {
    id: "benchmark_agent",
    name: "Live 6-Stage A2A Agent Benchmark",
    description:
      "Live 6-stage A2A agent performance, usage & functionality benchmark across discovery, wire conformance, task execution, SSE streaming, tail latency, and CORS/x402 hygiene.",
    tags: ["benchmark", "performance", "streaming", "a2a-v1", "live"],
  },
] as const;

function buildOwnAgentCard(env?: Partial<WorkerEnv>): Record<string, unknown> {
  const siteUrl = getSiteUrl(env);
  const x402Cfg = getX402Config(env);

  return {
    $schema: "https://a2a-protocol.org/schemas/agent-card.json",
    protocolVersion: "1.0",
    name: "A2ABench Evaluation & Trust Index Agent",
    description:
      "Independent live 6-stage benchmark, A2A v1.0 Agent Card protocol validator, autonomous agent routing recommender, and x402/AP2 payment trust index.",
    version: "1.0.0",
    provider: {
      organization: "A2ABench",
      url: siteUrl,
    },
    url: `${siteUrl}/a2a/rpc`,
    supportedInterfaces: [
      {
        url: `${siteUrl}/a2a/rpc`,
        protocolBinding: "JSONRPC",
        protocolVersion: "1.0",
      },
    ],
    documentationUrl: `${siteUrl}/en/api-docs`,
    endpoints: {
      jsonrpc: `${siteUrl}/a2a/rpc`,
      streaming: `${siteUrl}/a2a/rpc`,
      rest: `${siteUrl}/api/v1`,
      liveBenchmark: `${siteUrl}/api/v1/benchmark/run`,
      compactMarkdown: `${siteUrl}/index.md`,
      openapi: `${siteUrl}/openapi.json`,
    },
    defaultInputModes: ["text/plain", "application/json"],
    defaultOutputModes: ["text/plain", "application/json"],
    capabilities: {
      streaming: true,
      pushNotifications: false,
      stateTransitionHistory: true,
      x402Payments: true,
      extensions: [
        {
          uri: "https://x402.org/spec/v1",
          description: "HTTP 402 autonomous USDC micro-settlement for deep evaluation traces & training corpus.",
          required: false,
        },
        {
          uri: "https://ap2-protocol.org/spec/mandates/v1",
          description: "AP2 cryptographic spend-cap mandate verification via X-AP2-Mandate header.",
          required: false,
        },
        {
          uri: `${siteUrl}/tdm-policy.json`,
          description: "Mandatory CC BY 4.0 source attribution and W3C TDM Reservation (tdm-reservation: 1).",
          required: true,
        },
      ],
    },
    supportsAuthenticatedExtendedCard: true,
    securitySchemes: {
      x402Payment: {
        type: "apiKey",
        in: "header",
        name: "PAYMENT-SIGNATURE",
        description: "HTTP 402 (x402) autonomous payment signature for metered pro endpoints.",
      },
      ap2Mandate: {
        type: "apiKey",
        in: "header",
        name: "X-AP2-Mandate",
        description: "Optional AP2 spend-cap mandate envelope.",
      },
      adminBearer: {
        type: "http",
        scheme: "bearer",
        description: "Bearer token required for moderation & extended administrative endpoints.",
      },
    },
    extensions: {
      x402: {
        enabled: true,
        mode: x402Cfg.mode,
        network: x402Cfg.network,
        asset: x402Cfg.asset,
        payTo: x402Cfg.payTo,
        pricing: X402_PRICING_CATALOG,
      },
      ap2: {
        mandatesSupported: true,
        header: "X-AP2-Mandate",
      },
      attribution: {
        license: "CC-BY-4.0",
        mandatorySource: `Source: A2ABench (${siteUrl})`,
        tdmReservation: 1,
        tdmPolicyUrl: `${siteUrl}/tdm-policy.json`,
        ackHeader: "X-A2ABench-Attribution-Ack",
      },
    },
    skills: OWN_SKILLS.map((s) => ({
      id: s.id,
      name: s.name,
      description: s.description,
      tags: [...s.tags],
    })),
    _attribution: buildAttributionEnvelope(`${siteUrl}/.well-known/agent-card.json`),
  };
}

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function getExecutionCtxSafe(c: {
  executionCtx: HonoExecutionContext;
}): HonoExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

function hasValidMessageOrSkillParams(params: Record<string, unknown>): boolean {
  if (
    isRecord(params.message) &&
    Array.isArray(params.message.parts) &&
    params.message.parts.length > 0
  ) {
    return true;
  }
  if (typeof params.skill === "string" && params.skill.trim().length > 0) {
    return true;
  }
  if (typeof params.query === "string" && params.query.trim().length > 0) {
    return true;
  }
  return false;
}

function buildA2ATask(params: {
  skill: string;
  summaryText: string;
  data: unknown;
  markdown?: string;
  siteUrl: string;
  contextId?: string;
}): StoredA2ATask {
  const taskId = `task_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const contextId = params.contextId || `ctx_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const attribution = buildAttributionEnvelope(`${params.siteUrl}/a2a/rpc`);

  const artifactParts: Array<Record<string, unknown>> = [{ kind: "data", data: params.data }];
  if (params.markdown) {
    artifactParts.push({ kind: "text", text: params.markdown });
  }

  return {
    id: taskId,
    contextId,
    kind: "task",
    status: {
      state: "completed",
      timestamp: new Date().toISOString(),
      message: {
        role: "agent",
        parts: [{ kind: "text", text: params.summaryText }],
      },
    },
    artifacts: [
      {
        artifactId: `art_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
        name: `${params.skill}-result`,
        parts: artifactParts,
      },
    ],
    metadata: {
      skill: params.skill,
      source: "A2ABench",
      license: "CC-BY-4.0",
      canonicalUrl: params.siteUrl,
    },
    _attribution: attribution,
  };
}

function rpcSuccess(id: string | number | null, result: unknown, siteUrl: string) {
  return {
    jsonrpc: "2.0",
    id,
    result,
    _attribution: buildAttributionEnvelope(`${siteUrl}/a2a/rpc`),
  };
}

function rpcError(
  id: string | number | null,
  code: number,
  message: string,
  siteUrl: string,
  data?: unknown
) {
  return {
    jsonrpc: "2.0",
    id,
    error: data !== undefined ? { code, message, data } : { code, message },
    _attribution: buildAttributionEnvelope(`${siteUrl}/a2a/rpc`),
  };
}

function extractMessagePayload(params: Record<string, unknown>): {
  text: string;
  data: Record<string, unknown> | null;
  contextId?: string;
} {
  const msg = isRecord(params.message) ? params.message : params;
  const parts = Array.isArray(msg.parts) ? msg.parts : [];
  const textSegments: string[] = [];
  let dataPart: Record<string, unknown> | null = null;

  for (const part of parts) {
    if (!isRecord(part)) continue;
    if (typeof part.text === "string" && part.text.trim()) {
      textSegments.push(part.text.trim());
    }
    if (isRecord(part.data) && !dataPart) {
      dataPart = part.data;
    }
  }

  if (typeof params.query === "string" && params.query.trim()) {
    textSegments.push(params.query.trim());
  }
  if (typeof params.text === "string" && params.text.trim()) {
    textSegments.push(params.text.trim());
  }

  // Merge top-level structured params (e.g. `{ skill: "benchmark_agent", url: "..." }`)
  const topLevelExtras: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(params)) {
    if (k === "message" || k === "contextId") continue;
    topLevelExtras[k] = v;
  }

  const mergedData =
    dataPart || Object.keys(topLevelExtras).length > 0
      ? { ...topLevelExtras, ...(dataPart ?? {}) }
      : null;

  const contextId =
    typeof msg.contextId === "string"
      ? msg.contextId
      : typeof params.contextId === "string"
        ? params.contextId
        : undefined;

  return {
    text: textSegments.join(" ").trim(),
    data: mergedData,
    contextId,
  };
}

function compactAgentSummary(a: A2AAgentRecord) {
  return {
    slug: a.slug,
    name: a.name,
    provider: a.provider,
    category: a.category,
    region: a.region ?? "global",
    countryCode: a.countryCode ?? null,
    languages: a.languages ?? ["en"],
    verificationTier: a.verificationTier,
    grade: a.grade,
    compositeScore: a.compositeScore,
    p95Ms: a.p95Ms,
    uptime30d: a.uptime30d,
    supportsX402: a.payment.supportsX402,
    supportsAP2: a.payment.supportsAP2,
    pricePerTaskUsd: a.payment.pricePerTaskUsd,
    cardUrl: a.cardUrl,
    endpointUrl: a.endpointUrl,
  };
}

function buildSseStreamResponse(
  reqId: string | number | null,
  task: StoredA2ATask,
  siteUrl: string
): Response {
  const encoder = new TextEncoder();
  const submittedAt = new Date().toISOString();
  const attribution = buildAttributionEnvelope(`${siteUrl}/a2a/rpc`);

  const events: Array<Record<string, unknown>> = [
    {
      jsonrpc: "2.0",
      id: reqId,
      result: {
        kind: "status-update",
        type: "TaskStatusUpdateEvent",
        taskId: task.id,
        contextId: task.contextId,
        status: {
          state: "submitted",
          timestamp: submittedAt,
        },
        final: false,
      },
    },
    {
      jsonrpc: "2.0",
      id: reqId,
      result: {
        kind: "artifact-update",
        type: "TaskArtifactUpdateEvent",
        taskId: task.id,
        contextId: task.contextId,
        artifact: task.artifacts?.[0] ?? {
          artifactId: `art_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
          name: "a2abench-result",
          parts: task.status.message?.parts ?? [],
        },
        append: false,
        lastChunk: true,
      },
    },
    {
      jsonrpc: "2.0",
      id: reqId,
      result: {
        kind: "status-update",
        type: "TaskStatusUpdateEvent",
        taskId: task.id,
        contextId: task.contextId,
        status: task.status,
        final: true,
      },
      _attribution: attribution,
    },
  ];

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const evt of events) {
        controller.enqueue(encoder.encode(`data: ${JSON.stringify(evt)}\n\n`));
      }
      controller.close();
    },
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}

export function createA2ARoutes(getSelfDispatch?: () => SelfDispatchFn | undefined) {
  const routes = new Hono<{ Bindings: WorkerEnv }>();

  routes.get("/.well-known/agent-card.json", (c) => {
    return c.json(buildOwnAgentCard(c.env), 200, {
      "Cache-Control": "public, max-age=300",
    });
  });

  routes.get("/.well-known/agent.json", (c) => {
    return c.json(buildOwnAgentCard(c.env), 200, {
      "Cache-Control": "public, max-age=300",
    });
  });

  routes.post("/a2a/rpc", async (c) => {
    const siteUrl = getSiteUrl(c.env);

    let body: JsonRpcRequest;
    try {
      const raw = (await c.req.json()) as unknown;
      if (!isRecord(raw)) {
        return c.json(rpcError(null, -32600, "Invalid Request: expected JSON object.", siteUrl), 400);
      }
      body = raw as JsonRpcRequest;
    } catch {
      return c.json(rpcError(null, -32700, "Parse error: invalid JSON body.", siteUrl), 400);
    }

    const reqId =
      typeof body.id === "string" || typeof body.id === "number" || body.id === null ? body.id : null;

    if (body.jsonrpc !== "2.0" || typeof body.method !== "string" || !body.method.trim()) {
      return c.json(
        rpcError(reqId, -32600, "Invalid Request: requires `jsonrpc: '2.0'` and `method`.", siteUrl),
        400
      );
    }

    const method = body.method.trim();
    const params = isRecord(body.params) ? body.params : {};
    const agents = await loadAgents(c.env);

    const runLeaderboard = (p: Record<string, unknown>, contextId?: string) => {
      const category = typeof p.category === "string" ? p.category.trim().toLowerCase() : undefined;
      const tier = typeof p.tier === "string" ? p.tier.trim().toUpperCase() : undefined;
      const region = typeof p.region === "string" ? p.region.trim().toLowerCase() : undefined;
      const language =
        typeof p.language === "string"
          ? p.language.trim().toLowerCase()
          : typeof p.lang === "string"
            ? p.lang.trim().toLowerCase()
            : undefined;
      const requireX402 = p.x402 === true || p.requireX402 === true;
      const requireAP2 = p.ap2 === true || p.requireAP2 === true;
      const q = typeof p.q === "string" ? p.q.trim().toLowerCase() : undefined;
      const limit =
        typeof p.limit === "number" && Number.isFinite(p.limit)
          ? Math.max(1, Math.min(50, Math.floor(p.limit)))
          : 10;

      let filtered = sortAgents(
        agents.filter((a) => {
          if (category && category !== "all" && a.category !== category) return false;
          if (tier && tier !== "ALL" && a.verificationTier !== tier) return false;
          if (region && region !== "all" && (a.region ?? "global") !== region) return false;
          if (language && language !== "all" && !(a.languages ?? ["en"]).includes(language as never)) {
            return false;
          }
          if (requireX402 && !a.payment.supportsX402) return false;
          if (requireAP2 && !a.payment.supportsAP2) return false;
          if (q) {
            const hay = `${a.slug} ${a.name} ${a.provider} ${a.category} ${a.region ?? "global"} ${a.countryCode ?? ""} ${(a.languages ?? ["en"]).join(" ")} ${a.summary} ${a.tags.join(" ")}`.toLowerCase();
            if (!hay.includes(q)) return false;
          }
          return true;
        }),
        "score",
        "desc"
      ).slice(0, limit);

      // For natural-language prompts that don't match an exact substring filter, return top indexed agents
      let fallbackToTop = false;
      if (filtered.length === 0 && q && q.split(/\s+/).length >= 3) {
        filtered = sortAgents(agents, "score", "desc").slice(0, Math.min(5, limit));
        fallbackToTop = true;
      }

      return buildA2ATask({
        skill: "search_agents",
        summaryText: fallbackToTop
          ? `Returned top ${filtered.length} ranked A2A agent(s) from A2ABench index.`
          : `Returned ${filtered.length} ranked A2A agent(s) from A2ABench.`,
        data: { count: filtered.length, agents: filtered.map(compactAgentSummary) },
        markdown: renderCompactLeaderboardMarkdown(filtered),
        siteUrl,
        contextId,
      });
    };

    const runHealthCheck = (promptText: string, contextId?: string) => {
      const matchedSkill = OWN_SKILLS.find((s) =>
        promptText.toLowerCase().includes(s.id.toLowerCase())
      );
      const topAgents = agents.slice(0, 3).map(compactAgentSummary);
      const skillIds = OWN_SKILLS.map((s) => s.id);

      return buildA2ATask({
        skill: matchedSkill?.id ?? "search_agents",
        summaryText: `A2ABench v1.0 live server healthy — ${agents.length} indexed A2A agents, ${OWN_SKILLS.length} declared skills (${skillIds.join(", ")}), SSE streaming & x402/AP2 active.`,
        data: {
          ok: true,
          status: "healthy",
          protocolVersion: "1.0",
          indexedAgents: agents.length,
          streaming: true,
          x402: true,
          ap2: true,
          checkedSkill: matchedSkill?.id ?? null,
          skills: skillIds,
          topAgents,
        },
        markdown: renderCompactLeaderboardMarkdown(agents.slice(0, 3)),
        siteUrl,
        contextId,
      });
    };

    const runRecommend = (p: Record<string, unknown>, contextId?: string) => {
      const recs = recommendAgents(agents, {
        category: typeof p.category === "string" ? p.category : undefined,
        region: typeof p.region === "string" ? p.region : undefined,
        language:
          typeof p.language === "string"
            ? p.language
            : typeof p.lang === "string"
              ? p.lang
              : undefined,
        skill: typeof p.skill === "string" && p.skill !== "recommend_agents" && p.skill !== "recommend" ? p.skill : undefined,
        minScore: typeof p.minScore === "number" ? p.minScore : undefined,
        maxP95Ms: typeof p.maxP95Ms === "number" ? p.maxP95Ms : undefined,
        requireX402: p.requireX402 === true || p.x402 === true,
        requireAP2: p.requireAP2 === true || p.ap2 === true,
        requireStreaming: p.requireStreaming === true,
        limit: typeof p.limit === "number" ? p.limit : 5,
      });

      return buildA2ATask({
        skill: "recommend_agents",
        summaryText:
          recs.length > 0
            ? `Top match: ${recs[0].agent.name} (${recs[0].agent.grade} ${recs[0].agent.compositeScore}, matchScore ${recs[0].matchScore}).`
            : "No indexed A2A agents matched all routing constraints.",
        data: {
          count: recs.length,
          recommendations: recs.map((r) => ({
            ...compactAgentSummary(r.agent),
            matchScore: r.matchScore,
            reasons: r.reasons,
          })),
        },
        siteUrl,
        contextId,
      });
    };

    const runCompare = (p: Record<string, unknown>, contextId?: string) => {
      const idsParam = Array.isArray(p.ids)
        ? p.ids.filter((x): x is string => typeof x === "string").join(",")
        : typeof p.ids === "string"
          ? p.ids
          : Array.isArray(p.slugs)
            ? p.slugs.filter((x): x is string => typeof x === "string").join(",")
            : undefined;
      const selected = selectAgentsForCompare(agents, idsParam);

      return buildA2ATask({
        skill: "compare_agents",
        summaryText: `Compared ${selected.length} A2A agents: ${selected.map((a) => a.slug).join(", ")}.`,
        data: {
          ids: selected.map((a) => a.slug),
          agents: selected.map(compactAgentSummary),
        },
        markdown: renderCompactCompareMarkdown(selected),
        siteUrl,
        contextId,
      });
    };

    const runInspect = async (p: Record<string, unknown>, contextId?: string) => {
      if (p.rawCard !== undefined) {
        const url = typeof p.url === "string" && p.url.trim() ? p.url.trim() : "inline://agent-card.json";
        const inspection = inspectAgentCardObject({
          inputUrl: url,
          resolvedCardUrl: url,
          card: p.rawCard,
          fetchedLive: false,
          httpStatus: 200,
          ttfbMs: 0,
          tlsValid: url.startsWith("https://") || url.startsWith("inline://"),
        });
        return {
          ok: true as const,
          task: buildA2ATask({
            skill: "inspect_agent_card",
            summaryText: `Inspected inline Agent Card: Grade ${inspection.grade} (${inspection.overallScore}/100).`,
            data: inspection,
            siteUrl,
            contextId,
          }),
        };
      }

      const targetUrl = typeof p.url === "string" ? p.url.trim() : "";
      if (!targetUrl) {
        return {
          ok: false as const,
          code: -32602,
          message: "Invalid params: `inspect` requires `url` (HTTPS) or `rawCard` (JSON object).",
        };
      }

      const probe = await fetchAndInspectLiveCard(targetUrl, {
        allowDemoSeedFallback: p.demo === true,
        agents,
        timeoutMs: 5000,
      });

      if (probe.ssrfBlocked) {
        return {
          ok: false as const,
          code: -32602,
          message: probe.error || "Target URL blocked by SSRF policy.",
        };
      }

      if (!probe.ok || !probe.inspection) {
        return {
          ok: false as const,
          code: -32000,
          message: probe.error || "Failed to fetch live Agent Card.",
        };
      }

      return {
        ok: true as const,
        task: buildA2ATask({
          skill: "inspect_agent_card",
          summaryText: `Audited ${probe.inspection.resolvedCardUrl}: Grade ${probe.inspection.grade} (${probe.inspection.overallScore}/100).`,
          data: probe.inspection,
          siteUrl,
          contextId,
        }),
      };
    };

    const runBenchmark = async (p: Record<string, unknown>, contextId?: string) => {
      if (Number(c.req.header("X-A2ABench-Depth") || "0") >= 1) {
        return {
          ok: false as const,
          code: -32602,
          message: "Recursive benchmark invocation is not permitted.",
        };
      }

      const targetUrl = typeof p.url === "string" ? p.url.trim() : "";
      if (!targetUrl) {
        return {
          ok: false as const,
          code: -32602,
          message: "Invalid params: `benchmark_agent` requires `url` (public HTTPS A2A endpoint).",
        };
      }

      const safe = resolveSafeCardTargets(targetUrl);
      if (!safe.ok) {
        return {
          ok: false as const,
          code: -32602,
          message: safe.error || "Target URL blocked by SSRF policy.",
        };
      }

      const prompt =
        typeof p.prompt === "string" && p.prompt.trim()
          ? p.prompt.trim().slice(0, 1000)
          : undefined;
      const expectedKeywords = Array.isArray(p.expectedKeywords)
        ? p.expectedKeywords
            .filter((k): k is string => typeof k === "string")
            .map((k) => k.trim())
            .filter(Boolean)
            .slice(0, 20)
        : undefined;
      const rounds =
        typeof p.rounds === "number" && Number.isFinite(p.rounds)
          ? Math.min(5, Math.max(1, Math.floor(p.rounds)))
          : 2;
      const testStreaming = typeof p.testStreaming === "boolean" ? p.testStreaming : undefined;

      const matchedAgent = findMatchingSeedAgentByUrl(targetUrl, agents);
      const edgeFetcher = createEdgeFetcher(
        c.req.url,
        c.env,
        getExecutionCtxSafe(c),
        getSelfDispatch?.()
      );

      const benchResult = await runLiveA2ABenchmark({
        targetUrl,
        prompt,
        expectedKeywords,
        rounds,
        testStreaming,
        timeoutMs: 6000,
        allowLocalhost: false,
        mode: "edge_live",
        agentSlug: matchedAgent?.slug ?? null,
        fetcher: edgeFetcher,
      });

      await insertBenchmarkRun(c.env, benchResult);

      return {
        ok: true as const,
        task: buildA2ATask({
          skill: "benchmark_agent",
          summaryText: `Benchmarked ${benchResult.agentName}: Grade ${benchResult.grade} (${benchResult.overallScore}/100, Tier ${benchResult.recommendedTier}, P50 ${benchResult.performance.p50Ms}ms, P95 ${benchResult.performance.p95Ms}ms).`,
          data: benchResult,
          siteUrl,
          contextId,
        }),
      };
    };

    const resolveMessageTask = async (): Promise<
      | { ok: true; task: StoredA2ATask }
      | { ok: false; code: number; message: string }
    > => {
      if (!hasValidMessageOrSkillParams(params)) {
        return {
          ok: false,
          code: -32602,
          message: "Invalid params: expected params.message.parts or params.skill",
        };
      }

      const { text, data, contextId } = extractMessagePayload(params);
      const skill =
        (typeof data?.skill === "string" ? data.skill.trim() : undefined) ||
        (typeof data?.action === "string" ? data.action.trim() : undefined) ||
        "";

      if (skill === "benchmark_agent" || skill === "benchmark") {
        return runBenchmark(data ?? {}, contextId);
      }
      if (skill === "recommend_agents" || skill === "recommend") {
        return { ok: true, task: runRecommend(data ?? {}, contextId) };
      }
      if (skill === "compare_agents" || skill === "compare") {
        return { ok: true, task: runCompare(data ?? {}, contextId) };
      }
      if (skill === "inspect_agent_card" || skill === "inspect") {
        return runInspect(data ?? {}, contextId);
      }
      if (skill === "search_agents" || skill === "leaderboard") {
        return { ok: true, task: runLeaderboard(data ?? {}, contextId) };
      }
      if (skill === "get_agent_report" || (typeof data?.slug === "string" && data.slug.trim())) {
        const slug = String(data?.slug ?? "").trim();
        const found = await findAgentBySlug(c.env, slug);
        if (!found) {
          return { ok: false, code: -32004, message: `Agent not found: ${slug}` };
        }
        return {
          ok: true,
          task: buildA2ATask({
            skill: "get_agent_report",
            summaryText: `${found.name}: Grade ${found.grade} (${found.compositeScore}/100, P95 ${found.p95Ms}ms).`,
            data: found,
            siteUrl,
            contextId,
          }),
        };
      }

      // Natural-language intent routing for text-only A2A messages
      const lower = text.toLowerCase();
      const urlMatch = text.match(/https:\/\/[^\s]+/i);
      if (lower.includes("benchmark") && urlMatch) {
        return runBenchmark({ url: urlMatch[0] }, contextId);
      }
      if (lower.includes("inspect") && urlMatch) {
        return runInspect({ url: urlMatch[0], demo: true }, contextId);
      }

      if (lower.includes("compare")) {
        const matchedSlugs = agents
          .filter((a) => lower.includes(a.slug.toLowerCase()))
          .map((a) => a.slug);
        return { ok: true, task: runCompare({ ids: matchedSlugs }, contextId) };
      }

      if (lower.includes("recommend") || lower.includes("best") || lower.includes("x402")) {
        const categories = [
          "finance",
          "devops",
          "commerce",
          "research",
          "enterprise",
          "security",
          "travel",
          "data",
        ];
        const category = categories.find((cat) => lower.includes(cat));
        return {
          ok: true,
          task: runRecommend(
            {
              category,
              requireX402: lower.includes("x402"),
              requireAP2: lower.includes("ap2"),
              limit: 5,
            },
            contextId
          ),
        };
      }

      if (
        lower.includes("health check") ||
        lower.includes("capability") ||
        lower.includes("status summary") ||
        lower.includes("declared a2a skills") ||
        lower.includes("ping")
      ) {
        return { ok: true, task: runHealthCheck(text, contextId) };
      }

      return {
        ok: true,
        task: runLeaderboard(data ?? (text ? { q: text } : {}), contextId),
      };
    };

    switch (method) {
      case "a2abench/leaderboard": {
        const task = runLeaderboard(params);
        await saveA2ATask(c.env, task, method);
        return c.json(rpcSuccess(reqId, task, siteUrl), 200);
      }

      case "a2abench/recommend": {
        const task = runRecommend(params);
        await saveA2ATask(c.env, task, method);
        return c.json(rpcSuccess(reqId, task, siteUrl), 200);
      }

      case "a2abench/compare": {
        const task = runCompare(params);
        await saveA2ATask(c.env, task, method);
        return c.json(rpcSuccess(reqId, task, siteUrl), 200);
      }

      case "a2abench/inspect": {
        const outcome = await runInspect(params);
        if (!outcome.ok) {
          return c.json(rpcError(reqId, outcome.code, outcome.message, siteUrl), 200);
        }
        await saveA2ATask(c.env, outcome.task, method);
        return c.json(rpcSuccess(reqId, outcome.task, siteUrl), 200);
      }

      case "a2abench/benchmark": {
        const outcome = await runBenchmark(params);
        if (!outcome.ok) {
          return c.json(rpcError(reqId, outcome.code, outcome.message, siteUrl), 200);
        }
        await saveA2ATask(c.env, outcome.task, method);
        return c.json(rpcSuccess(reqId, outcome.task, siteUrl), 200);
      }

      case "tasks/get":
      case "GetTask": {
        const taskId = typeof params.id === "string" ? params.id.trim() : "";
        if (!taskId) {
          return c.json(
            rpcError(reqId, -32602, "Invalid params: `tasks/get` requires string `id`.", siteUrl),
            200
          );
        }
        const stored = await getA2ATask(c.env, taskId);
        if (!stored) {
          return c.json(rpcError(reqId, -32001, `Task not found: ${taskId}`, siteUrl), 200);
        }
        return c.json(rpcSuccess(reqId, stored, siteUrl), 200);
      }

      case "tasks/cancel":
      case "CancelTask": {
        const taskId = typeof params.id === "string" ? params.id.trim() : "";
        if (!taskId) {
          return c.json(
            rpcError(reqId, -32602, "Invalid params: `tasks/cancel` requires string `id`.", siteUrl),
            200
          );
        }
        const canceled = await cancelA2ATask(c.env, taskId);
        if (!canceled) {
          return c.json(rpcError(reqId, -32001, `Task not found: ${taskId}`, siteUrl), 200);
        }
        return c.json(rpcSuccess(reqId, canceled, siteUrl), 200);
      }

      case "message/send":
      case "SendMessage":
      case "tasks/send": {
        const outcome = await resolveMessageTask();
        if (!outcome.ok) {
          return c.json(rpcError(reqId, outcome.code, outcome.message, siteUrl), 200);
        }
        await saveA2ATask(c.env, outcome.task, method);
        return c.json(rpcSuccess(reqId, outcome.task, siteUrl), 200);
      }

      case "message/stream":
      case "SendStreamingMessage":
      case "tasks/sendSubscribe": {
        const outcome = await resolveMessageTask();
        if (!outcome.ok) {
          return c.json(rpcError(reqId, outcome.code, outcome.message, siteUrl), 200);
        }
        await saveA2ATask(c.env, outcome.task, method);
        return buildSseStreamResponse(reqId, outcome.task, siteUrl);
      }

      default:
        return c.json(
          rpcError(
            reqId,
            -32601,
            `Method not found: ${method}. Supported methods: SendMessage, SendStreamingMessage, GetTask, CancelTask, message/send, message/stream, tasks/send, tasks/sendSubscribe, tasks/get, tasks/cancel, a2abench/benchmark, a2abench/recommend, a2abench/inspect, a2abench/compare, a2abench/leaderboard.`,
            siteUrl
          ),
          200
        );
    }
  });

  return routes;
}

export const a2aRoutes = createA2ARoutes();
