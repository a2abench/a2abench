import { Hono } from "hono";
import { inspectAgentCardObject } from "../../../../packages/core/src/a2a-validator";
import {
  buildAttributionEnvelope,
  renderCompactCompareMarkdown,
  renderCompactLeaderboardMarkdown,
} from "../../../../packages/core/src/attribution";
import { recommendAgents, sortAgents } from "../../../../packages/core/src/scoring";
import type { A2AAgentRecord } from "../../../../packages/core/src/types";
import { X402_PRICING_CATALOG } from "../../../../packages/core/src/x402";
import {
  fetchAndInspectLiveCard,
  findAgentBySlug,
  getSiteUrl,
  getX402Config,
  loadAgents,
  type WorkerEnv,
} from "../lib/store";
import { selectAgentsForCompare } from "./agent-md";

export const a2aRoutes = new Hono<{ Bindings: WorkerEnv }>();

function buildOwnAgentCard(env?: Partial<WorkerEnv>): Record<string, unknown> {
  const siteUrl = getSiteUrl(env);
  const x402Cfg = getX402Config(env);

  return {
    $schema: "https://a2a-protocol.org/schemas/agent-card.json",
    protocolVersion: "0.3.0",
    name: "A2ABench Evaluation & Trust Index Agent",
    description:
      "Independent live benchmark, A2A Agent Card protocol validator, autonomous agent routing recommender, and x402/AP2 payment trust index.",
    version: "1.0.0",
    provider: {
      organization: "A2ABench",
      url: siteUrl,
    },
    url: `${siteUrl}/a2a/rpc`,
    documentationUrl: `${siteUrl}/en/api-docs`,
    endpoints: {
      jsonrpc: `${siteUrl}/a2a/rpc`,
      rest: `${siteUrl}/api/v1`,
      compactMarkdown: `${siteUrl}/index.md`,
      openapi: `${siteUrl}/openapi.json`,
    },
    defaultInputModes: ["application/json", "text/plain"],
    defaultOutputModes: ["application/json", "text/markdown"],
    capabilities: {
      streaming: false,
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
    skills: [
      {
        id: "search_agents",
        name: "Search Ranked A2A Agents",
        description:
          "Filter and rank indexed A2A agents by category, verification tier (L2/L1/L0), x402/AP2 payment support, latency, or keyword.",
        tags: ["leaderboard", "search", "benchmark", "discovery"],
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
          "Recommend top-N production A2A endpoints matching category, skill, latency ceiling (maxP95Ms), minimum score, and x402/AP2 constraints.",
        tags: ["recommend", "routing", "x402", "ap2"],
      },
      {
        id: "inspect_agent_card",
        name: "Live A2A Agent Card Validator",
        description:
          "Audit any public HTTPS Agent Card URL or inline JSON object against A2ABench protocol, security, and x402/AP2 compliance rules.",
        tags: ["inspect", "validator", "security", "protocol"],
      },
    ],
    _attribution: buildAttributionEnvelope(`${siteUrl}/.well-known/agent-card.json`),
  };
}

a2aRoutes.get("/.well-known/agent-card.json", (c) => {
  return c.json(buildOwnAgentCard(c.env), 200, {
    "Cache-Control": "public, max-age=300",
  });
});

a2aRoutes.get("/.well-known/agent.json", (c) => {
  return c.json(buildOwnAgentCard(c.env), 200, {
    "Cache-Control": "public, max-age=300",
  });
});

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function buildA2ATask(params: {
  skill: string;
  summaryText: string;
  data: unknown;
  markdown?: string;
  siteUrl: string;
  contextId?: string;
}) {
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

  if (typeof params.text === "string" && params.text.trim()) {
    textSegments.push(params.text.trim());
  }

  return {
    text: textSegments.join(" ").trim(),
    data: dataPart,
    contextId: typeof msg.contextId === "string" ? msg.contextId : undefined,
  };
}

function compactAgentSummary(a: A2AAgentRecord) {
  return {
    slug: a.slug,
    name: a.name,
    provider: a.provider,
    category: a.category,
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

a2aRoutes.post("/a2a/rpc", async (c) => {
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
    const requireX402 = p.x402 === true || p.requireX402 === true;
    const requireAP2 = p.ap2 === true || p.requireAP2 === true;
    const q = typeof p.q === "string" ? p.q.trim().toLowerCase() : undefined;
    const limit =
      typeof p.limit === "number" && Number.isFinite(p.limit)
        ? Math.max(1, Math.min(50, Math.floor(p.limit)))
        : 10;

    const filtered = sortAgents(
      agents.filter((a) => {
        if (category && category !== "all" && a.category !== category) return false;
        if (tier && tier !== "ALL" && a.verificationTier !== tier) return false;
        if (requireX402 && !a.payment.supportsX402) return false;
        if (requireAP2 && !a.payment.supportsAP2) return false;
        if (q) {
          const hay = `${a.slug} ${a.name} ${a.provider} ${a.category} ${a.summary} ${a.tags.join(" ")}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }),
      "score",
      "desc"
    ).slice(0, limit);

    return buildA2ATask({
      skill: "search_agents",
      summaryText: `Returned ${filtered.length} ranked A2A agent(s) from A2ABench.`,
      data: { count: filtered.length, agents: filtered.map(compactAgentSummary) },
      markdown: renderCompactLeaderboardMarkdown(filtered),
      siteUrl,
      contextId,
    });
  };

  const runRecommend = (p: Record<string, unknown>, contextId?: string) => {
    const recs = recommendAgents(agents, {
      category: typeof p.category === "string" ? p.category : undefined,
      skill: typeof p.skill === "string" ? p.skill : undefined,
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

  switch (method) {
    case "a2abench/leaderboard":
      return c.json(rpcSuccess(reqId, runLeaderboard(params), siteUrl), 200);

    case "a2abench/recommend":
      return c.json(rpcSuccess(reqId, runRecommend(params), siteUrl), 200);

    case "a2abench/compare":
      return c.json(rpcSuccess(reqId, runCompare(params), siteUrl), 200);

    case "a2abench/inspect": {
      const outcome = await runInspect(params);
      if (!outcome.ok) {
        return c.json(rpcError(reqId, outcome.code, outcome.message, siteUrl), 200);
      }
      return c.json(rpcSuccess(reqId, outcome.task, siteUrl), 200);
    }

    case "tasks/get": {
      const taskId = typeof params.id === "string" ? params.id.trim() : "";
      if (!taskId) {
        return c.json(
          rpcError(reqId, -32602, "Invalid params: `tasks/get` requires string `id`.", siteUrl),
          200
        );
      }
      return c.json(
        rpcSuccess(
          reqId,
          {
            id: taskId,
            kind: "task",
            status: {
              state: "completed",
              timestamp: new Date().toISOString(),
              message: {
                role: "agent",
                parts: [
                  {
                    kind: "text",
                    text: "A2ABench edge tasks execute synchronously and complete inline on message/send or tasks/send.",
                  },
                ],
              },
            },
            _attribution: buildAttributionEnvelope(`${siteUrl}/a2a/rpc`),
          },
          siteUrl
        ),
        200
      );
    }

    case "message/send":
    case "tasks/send": {
      const { text, data, contextId } = extractMessagePayload(params);
      const skill =
        (typeof data?.skill === "string" ? data.skill : undefined) ||
        (typeof data?.action === "string" ? data.action : undefined) ||
        "";

      if (skill === "recommend_agents" || skill === "recommend") {
        return c.json(rpcSuccess(reqId, runRecommend(data ?? {}, contextId), siteUrl), 200);
      }
      if (skill === "compare_agents" || skill === "compare") {
        return c.json(rpcSuccess(reqId, runCompare(data ?? {}, contextId), siteUrl), 200);
      }
      if (skill === "inspect_agent_card" || skill === "inspect") {
        const outcome = await runInspect(data ?? {}, contextId);
        if (!outcome.ok) {
          return c.json(rpcError(reqId, outcome.code, outcome.message, siteUrl), 200);
        }
        return c.json(rpcSuccess(reqId, outcome.task, siteUrl), 200);
      }
      if (skill === "get_agent_report" || (typeof data?.slug === "string" && data.slug.trim())) {
        const slug = String(data?.slug ?? "").trim();
        const found = await findAgentBySlug(c.env, slug);
        if (!found) {
          return c.json(rpcError(reqId, -32004, `Agent not found: ${slug}`, siteUrl), 200);
        }
        return c.json(
          rpcSuccess(
            reqId,
            buildA2ATask({
              skill: "get_agent_report",
              summaryText: `${found.name}: Grade ${found.grade} (${found.compositeScore}/100, P95 ${found.p95Ms}ms).`,
              data: found,
              siteUrl,
              contextId,
            }),
            siteUrl
          ),
          200
        );
      }

      // Natural-language intent routing for text-only A2A messages
      const lower = text.toLowerCase();
      const urlMatch = text.match(/https:\/\/[^\s]+/i);
      if (lower.includes("inspect") && urlMatch) {
        const outcome = await runInspect({ url: urlMatch[0], demo: true }, contextId);
        if (!outcome.ok) {
          return c.json(rpcError(reqId, outcome.code, outcome.message, siteUrl), 200);
        }
        return c.json(rpcSuccess(reqId, outcome.task, siteUrl), 200);
      }

      if (lower.includes("compare")) {
        const matchedSlugs = agents
          .filter((a) => lower.includes(a.slug.toLowerCase()))
          .map((a) => a.slug);
        return c.json(
          rpcSuccess(reqId, runCompare({ ids: matchedSlugs }, contextId), siteUrl),
          200
        );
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
        return c.json(
          rpcSuccess(
            reqId,
            runRecommend(
              {
                category,
                requireX402: lower.includes("x402"),
                requireAP2: lower.includes("ap2"),
                limit: 5,
              },
              contextId
            ),
            siteUrl
          ),
          200
        );
      }

      return c.json(
        rpcSuccess(
          reqId,
          runLeaderboard(data ?? (text ? { q: text } : {}), contextId),
          siteUrl
        ),
        200
      );
    }

    default:
      return c.json(
        rpcError(
          reqId,
          -32601,
          `Method not found: ${method}. Supported methods: message/send, tasks/send, tasks/get, a2abench/recommend, a2abench/inspect, a2abench/compare, a2abench/leaderboard.`,
          siteUrl
        ),
        200
      );
  }
});
