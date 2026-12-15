import { Hono } from "hono";
import { inspectAgentCardObject } from "../../../../packages/core/src/a2a-validator";
import {
  buildAttributionEnvelope,
  buildHumanCitations,
  renderLeaderboardTsv,
} from "../../../../packages/core/src/attribution";
import { RUBRIC_VERSION, recommendAgents, sortAgents } from "../../../../packages/core/src/scoring";
import { resolveSafeCardTargets } from "../../../../packages/core/src/ssrf-guard";
import type { A2AAgentRecord, AgentCategory } from "../../../../packages/core/src/types";
import {
  VALID_CATEGORIES,
  fetchAndInspectLiveCard,
  findAgentBySlug,
  getSiteUrl,
  insertProbeRun,
  insertSubmission,
  loadAgents,
  type WorkerEnv,
} from "../lib/store";
import { catalogRecord, findCatalogEntry, weeklyItemUrl } from "../lib/catalog";
import { selectAgentsForCompare } from "./agent-md";

export const v1Routes = new Hono<{ Bindings: WorkerEnv }>();

type SortField = "score" | "latency" | "uptime" | "payment" | "protocol" | "security";

function parseSortField(raw: string | undefined): SortField {
  if (
    raw === "score" ||
    raw === "latency" ||
    raw === "uptime" ||
    raw === "payment" ||
    raw === "protocol" ||
    raw === "security"
  ) {
    return raw;
  }
  return "score";
}

function parseBoolParam(raw: string | undefined): boolean {
  return raw === "true" || raw === "1";
}

function filterAndSortLeaderboard(
  agents: A2AAgentRecord[],
  query: Record<string, string | undefined>
): {
  filtered: A2AAgentRecord[];
  appliedFilters: Record<string, string | boolean | undefined>;
} {
  const category = query.category?.trim().toLowerCase();
  const region = query.region?.trim().toLowerCase();
  const lang = (query.lang || query.language)?.trim().toLowerCase();
  const tier = query.tier?.trim().toUpperCase();
  const x402Only = parseBoolParam(query.x402);
  const ap2Only = parseBoolParam(query.ap2);
  const streamingOnly = parseBoolParam(query.streaming);
  const q = query.q?.trim().toLowerCase();
  const sort = parseSortField(query.sort?.trim().toLowerCase());
  const defaultDir = sort === "latency" ? "asc" : "desc";
  const dir: "asc" | "desc" =
    query.dir === "asc" || query.dir === "desc" ? query.dir : defaultDir;

  const filtered = agents.filter((agent) => {
    if (category && category !== "all" && agent.category !== category) return false;
    if (region && region !== "all" && (agent.region ?? "global").toLowerCase() !== region) {
      return false;
    }
    if (lang && lang !== "all") {
      const langs = (agent.languages && agent.languages.length > 0 ? agent.languages : ["en"]).map(
        (l) => l.toLowerCase()
      );
      if (!langs.includes(lang)) return false;
    }
    if (tier && tier !== "ALL" && agent.verificationTier !== tier) return false;
    if (x402Only && !agent.payment.supportsX402) return false;
    if (ap2Only && !agent.payment.supportsAP2) return false;
    if (streamingOnly && !agent.supportsStreaming) return false;
    if (q) {
      const searchable = [
        agent.slug,
        agent.name,
        agent.provider,
        agent.category,
        agent.region ?? "global",
        agent.countryCode ?? "",
        ...(agent.languages ?? ["en"]),
        agent.summary,
        ...agent.tags,
        ...agent.skills.map((s) => `${s.id} ${s.name} ${s.description}`),
      ]
        .join(" ")
        .toLowerCase();
      if (!searchable.includes(q)) return false;
    }
    return true;
  });

  const sorted = sortAgents(filtered, sort, dir);
  return {
    filtered: sorted,
    appliedFilters: {
      category: category || undefined,
      region: region || undefined,
      lang: lang || undefined,
      tier: tier || undefined,
      x402: x402Only || undefined,
      ap2: ap2Only || undefined,
      streaming: streamingOnly || undefined,
      q: q || undefined,
      sort,
      dir,
    },
  };
}

function toCompactAgent(agent: A2AAgentRecord, rank: number) {
  return {
    rank,
    slug: agent.slug,
    name: agent.name,
    provider: agent.provider,
    category: agent.category,
    region: agent.region ?? "global",
    countryCode: agent.countryCode ?? null,
    languages: agent.languages ?? ["en"],
    tier: agent.verificationTier,
    grade: agent.grade,
    score: agent.compositeScore,
    scores: agent.scores,
    p95Ms: agent.p95Ms,
    uptime30d: agent.uptime30d,
    connectivity: agent.connectivity?.status ?? (agent.verificationTier === "L2" ? "online_executable" : "card_only_discovery"),
    protocolVersion: agent.protocolVersion,
    protocolBinding: agent.connectivity?.protocolBinding ?? "JSONRPC",
    schemaDrift: Boolean(agent.reliability?.schemaDriftDetected),
    lastProbedAt: agent.lastProbedAt,
    x402: agent.payment.supportsX402,
    ap2: agent.payment.supportsAP2,
    pricePerTaskUsd: agent.payment.pricePerTaskUsd,
    cardUrl: agent.cardUrl,
    endpointUrl: agent.endpointUrl,
  };
}

function directoryRecord(agent: A2AAgentRecord) {
  if (agent.dataSource !== "community_submission") return agent;
  return {
    ...agent, scoreStatus: "unrated", grade: null, compositeScore: null,
    scores: { protocol: null, utility: null, latency: null, reliability: null, security: null, payment: null },
    p50Ms: null, p95Ms: null, p99Ms: null, uptime30d: null, lastProbedAt: null,
    connectivity: null, reliability: null,
  };
}

v1Routes.get("/api/v1/leaderboard.json", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const format = c.req.query("format")?.trim().toLowerCase();
  const allAgents = await loadAgents(c.env, { includeUnrated: format !== "compact" });

  const { filtered, appliedFilters } = filterAndSortLeaderboard(allAgents, {
    category: c.req.query("category"),
    region: c.req.query("region"),
    lang: c.req.query("lang") || c.req.query("language"),
    tier: c.req.query("tier"),
    x402: c.req.query("x402"),
    ap2: c.req.query("ap2"),
    streaming: c.req.query("streaming"),
    q: c.req.query("q"),
    sort: c.req.query("sort"),
    dir: c.req.query("dir"),
  });

  return c.json(
    {
      rubricVersion: RUBRIC_VERSION,
      count: filtered.length,
      total: allAgents.length,
      format: format === "compact" ? "compact" : "full",
      filters: appliedFilters,
      agents:
        format === "compact"
          ? filtered.map((a, idx) => toCompactAgent(a, idx + 1))
          : [
              ...filtered.filter(a => a.dataSource !== "community_submission"),
              ...filtered.filter(a => a.dataSource === "community_submission").map(directoryRecord),
            ],
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/leaderboard.json`),
    },
    200,
    {
      "Cache-Control": "public, max-age=120",
    }
  );
});

v1Routes.get("/api/v1/leaderboard.tsv", async (c) => {
  const allAgents = await loadAgents(c.env);
  const { filtered } = filterAndSortLeaderboard(allAgents, {
    category: c.req.query("category"),
    region: c.req.query("region"),
    lang: c.req.query("lang") || c.req.query("language"),
    tier: c.req.query("tier"),
    x402: c.req.query("x402"),
    ap2: c.req.query("ap2"),
    streaming: c.req.query("streaming"),
    q: c.req.query("q"),
    sort: c.req.query("sort"),
    dir: c.req.query("dir"),
  });

  const tsv = renderLeaderboardTsv(filtered);
  return new Response(tsv, {
    status: 200,
    headers: {
      "Content-Type": "text/tab-separated-values; charset=utf-8",
      "Content-Disposition": 'inline; filename="a2abench-leaderboard.tsv"',
      "Cache-Control": "public, max-age=120",
    },
  });
});

v1Routes.get("/api/v1/agents/:slug", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const rawParam = c.req.param("slug");
  const slug = rawParam.endsWith(".json") ? rawParam.slice(0, -5) : rawParam;
  const entry = findCatalogEntry("a2a", slug);
  if (entry) {
    return c.json({
      agent: catalogRecord(entry),
      weeklyUrl: weeklyItemUrl(siteUrl, entry.protocol, entry.slug),
      compactMarkdownUrl: `${siteUrl}/agents/${entry.slug}.md`,
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/agents/${entry.slug}.json`),
    }, 200, { "Cache-Control": "public, max-age=120" });
  }
  const agent = await findAgentBySlug(c.env, slug, { includeUnrated: true });

  if (!agent) {
    return c.json(
      {
        error: "Agent not found",
        slug,
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/agents/${slug}.json`),
      },
      404
    );
  }

  if (agent.dataSource === "community_submission") {
    return c.json({
      agent: directoryRecord(agent),
      weeklyUrl: `${siteUrl}/api/v1/weekly/item/a2a/${agent.slug}`,
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/agents/${agent.slug}.json`),
    }, 200, { "Cache-Control": "public, max-age=120" });
  }

  const canonicalPage = `${siteUrl}/en/agents/${agent.slug}`;
  return c.json(
    {
      agent,
      citations: buildHumanCitations({
        title: `${agent.name} (${agent.grade} ${agent.compositeScore})`,
        url: canonicalPage,
        date: agent.lastProbedAt,
        slug: agent.slug,
      }),
      compactMarkdownUrl: `${siteUrl}/agents/${agent.slug}.md`,
      badgeUrl: `${siteUrl}/badge/${agent.slug}.svg`,
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/agents/${agent.slug}.json`),
    },
    200,
    {
      "Cache-Control": "public, max-age=120",
    }
  );
});

v1Routes.get("/api/v1/compare.json", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const allAgents = await loadAgents(c.env);
  const idsParam = c.req.query("ids");

  if (idsParam && idsParam.trim()) {
    const requested = idsParam
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean);
    const bySlug = new Map(allAgents.map((a) => [a.slug.toLowerCase(), a]));
    const matched = requested.filter((slug) => bySlug.has(slug));
    if (matched.length === 0) {
      return c.json(
        {
          error: "None of the requested agent slugs were found.",
          requestedIds: requested,
          _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/compare.json`),
        },
        404
      );
    }
  }

  const selected = selectAgentsForCompare(allAgents, idsParam);
  const bestBy = (fn: (a: A2AAgentRecord) => number, mode: "max" | "min") => {
    const winner = selected.reduce((best, cur) => {
      if (mode === "max") return fn(cur) > fn(best) ? cur : best;
      return fn(cur) < fn(best) ? cur : best;
    }, selected[0]);
    return { slug: winner.slug, value: fn(winner) };
  };

  const matrix = [
    {
      metric: "compositeScore",
      label: "Composite Score",
      values: Object.fromEntries(selected.map((a) => [a.slug, a.compositeScore])),
    },
    {
      metric: "protocol",
      label: "Protocol Compliance (20%)",
      values: Object.fromEntries(selected.map((a) => [a.slug, a.scores.protocol])),
    },
    {
      metric: "utility",
      label: "Task Utility (20%)",
      values: Object.fromEntries(selected.map((a) => [a.slug, a.scores.utility])),
    },
    {
      metric: "p95Ms",
      label: "P95 Latency (ms)",
      values: Object.fromEntries(selected.map((a) => [a.slug, a.p95Ms])),
    },
    {
      metric: "uptime30d",
      label: "30d Uptime (%)",
      values: Object.fromEntries(selected.map((a) => [a.slug, a.uptime30d])),
    },
    {
      metric: "security",
      label: "Security & Auth (15%)",
      values: Object.fromEntries(selected.map((a) => [a.slug, a.scores.security])),
    },
    {
      metric: "payment",
      label: "A2A Payment Readiness (15%)",
      values: Object.fromEntries(selected.map((a) => [a.slug, a.scores.payment])),
    },
    {
      metric: "supportsX402",
      label: "x402 Settlement",
      values: Object.fromEntries(selected.map((a) => [a.slug, a.payment.supportsX402])),
    },
    {
      metric: "supportsAP2",
      label: "AP2 Mandates",
      values: Object.fromEntries(selected.map((a) => [a.slug, a.payment.supportsAP2])),
    },
    {
      metric: "pricePerTaskUsd",
      label: "Price / Task (USD)",
      values: Object.fromEntries(
        selected.map((a) => [a.slug, a.payment.pricePerTaskUsd ?? a.payment.pricingModel])
      ),
    },
  ];

  const ids = selected.map((a) => a.slug);
  return c.json(
    {
      ids,
      count: selected.length,
      winners: {
        compositeScore: bestBy((a) => a.compositeScore, "max"),
        lowestP95Ms: bestBy((a) => a.p95Ms, "min"),
        highestUptime30d: bestBy((a) => a.uptime30d, "max"),
        protocol: bestBy((a) => a.scores.protocol, "max"),
        security: bestBy((a) => a.scores.security, "max"),
        payment: bestBy((a) => a.scores.payment, "max"),
      },
      matrix,
      agents: selected,
      compactMarkdownUrl: `${siteUrl}/compare.md?ids=${ids.join(",")}`,
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/compare.json?ids=${ids.join(",")}`),
    },
    200,
    {
      "Cache-Control": "public, max-age=120",
    }
  );
});

function parseNumberOrUndefined(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const num = Number(value);
    return Number.isFinite(num) ? num : undefined;
  }
  return undefined;
}

function formatRecommendResponse(
  agents: A2AAgentRecord[],
  criteria: Parameters<typeof recommendAgents>[1],
  siteUrl: string
) {
  const results = recommendAgents(agents, criteria);
  return {
    rubricVersion: RUBRIC_VERSION,
    criteria,
    count: results.length,
    recommendations: results.map((r) => ({
      slug: r.agent.slug,
      name: r.agent.name,
      provider: r.agent.provider,
      category: r.agent.category,
      region: r.agent.region ?? "global",
      countryCode: r.agent.countryCode ?? null,
      languages: r.agent.languages ?? ["en"],
      verificationTier: r.agent.verificationTier,
      grade: r.agent.grade,
      compositeScore: r.agent.compositeScore,
      matchScore: r.matchScore,
      reasons: r.reasons,
      p95Ms: r.agent.p95Ms,
      uptime30d: r.agent.uptime30d,
      cardUrl: r.agent.cardUrl,
      endpointUrl: r.agent.endpointUrl,
      payment: r.agent.payment,
      agent: r.agent,
    })),
    _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/recommend`),
  };
}

v1Routes.get("/api/v1/recommend", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const agents = await loadAgents(c.env);

  const criteria = {
    category: c.req.query("category") || undefined,
    region: c.req.query("region") || undefined,
    language: c.req.query("lang") || c.req.query("language") || undefined,
    skill: c.req.query("skill") || undefined,
    minScore: parseNumberOrUndefined(c.req.query("minScore")),
    maxP95Ms: parseNumberOrUndefined(c.req.query("maxP95Ms")),
    requireX402:
      parseBoolParam(c.req.query("requireX402")) || parseBoolParam(c.req.query("x402")),
    requireAP2: parseBoolParam(c.req.query("requireAP2")) || parseBoolParam(c.req.query("ap2")),
    requireStreaming:
      parseBoolParam(c.req.query("requireStreaming")) || parseBoolParam(c.req.query("streaming")),
    limit: parseNumberOrUndefined(c.req.query("limit")),
  };

  return c.json(formatRecommendResponse(agents, criteria, siteUrl), 200);
});

v1Routes.post("/api/v1/recommend", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  let body: Record<string, unknown>;
  try {
    const parsed = (await c.req.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return c.json(
        {
          error: "Request body must be a JSON object.",
          _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/recommend`),
        },
        400
      );
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return c.json(
      {
        error: "Invalid JSON request body.",
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/recommend`),
      },
      400
    );
  }

  const agents = await loadAgents(c.env);
  const criteria = {
    category: typeof body.category === "string" ? body.category : undefined,
    region: typeof body.region === "string" ? body.region : undefined,
    language:
      typeof body.language === "string"
        ? body.language
        : typeof body.lang === "string"
          ? body.lang
          : undefined,
    skill: typeof body.skill === "string" ? body.skill : undefined,
    minScore: parseNumberOrUndefined(body.minScore),
    maxP95Ms: parseNumberOrUndefined(body.maxP95Ms),
    requireX402: body.requireX402 === true || body.x402 === true,
    requireAP2: body.requireAP2 === true || body.ap2 === true,
    requireStreaming: body.requireStreaming === true || body.streaming === true,
    limit: parseNumberOrUndefined(body.limit),
  };

  return c.json(formatRecommendResponse(agents, criteria, siteUrl), 200);
});

v1Routes.post("/api/v1/inspect", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const attribution = buildAttributionEnvelope(`${siteUrl}/api/v1/inspect`);

  let body: Record<string, unknown>;
  try {
    const parsed = (await c.req.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return c.json({ ok: false, error: "Request body must be a JSON object.", _attribution: attribution }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return c.json({ ok: false, error: "Invalid JSON body.", _attribution: attribution }, 400);
  }

  const demoMode = parseBoolParam(c.req.query("demo")) || body.demo === true;
  const url = typeof body.url === "string" ? body.url.trim() : "";

  if (body.rawCard !== undefined) {
    const resolved = url || "inline://agent-card.json";
    const inspection = inspectAgentCardObject({
      inputUrl: resolved,
      resolvedCardUrl: resolved,
      card: body.rawCard,
      fetchedLive: false,
      httpStatus: 200,
      ttfbMs: 0,
      tlsValid: resolved.startsWith("https://") || resolved.startsWith("inline://"),
    });
    return c.json(
      {
        ok: true,
        mode: "raw_card",
        inspection,
        _attribution: attribution,
      },
      200
    );
  }

  if (!url) {
    return c.json(
      {
        ok: false,
        error: "Provide either `url` (public HTTPS Agent Card URL) or `rawCard` (JSON object).",
        _attribution: attribution,
      },
      400
    );
  }

  const agents = await loadAgents(c.env);
  const probe = await fetchAndInspectLiveCard(url, {
    timeoutMs: 5000,
    allowDemoSeedFallback: demoMode,
    agents,
  });

  if (probe.ssrfBlocked) {
    console.log(
      JSON.stringify({
        level: "warn",
        event: "inspect_ssrf_blocked",
        url: url.slice(0, 128),
        reason: probe.error,
      })
    );
    return c.json(
      {
        ok: false,
        code: "SSRF_OR_INVALID_URL",
        error: probe.error,
        _attribution: attribution,
      },
      400
    );
  }

  if (probe.ok && probe.inspection) {
    if (probe.fetchedLive && probe.matchedSeedSlug) {
      const logPromise = insertProbeRun(c.env, {
        agentSlug: probe.matchedSeedSlug,
        cardUrl: probe.inspection.resolvedCardUrl,
        httpStatus: probe.httpStatus,
        ttfbMs: probe.ttfbMs,
        protocolScore: probe.inspection.protocolScore,
        paymentScore: probe.inspection.paymentScore,
        checksJson: JSON.stringify(probe.inspection.checks),
        tlsValid: probe.inspection.tlsValid,
      });
      if (c.executionCtx && typeof c.executionCtx.waitUntil === "function") {
        c.executionCtx.waitUntil(logPromise);
      } else {
        await logPromise;
      }
    }

    return c.json(
      {
        ok: true,
        mode: probe.usedDemoSeed ? "demo_seed_card" : "live_probe",
        ...(probe.usedDemoSeed
          ? {
              note: "Live HTTPS endpoint was unreachable; inspected A2ABench indexed sample card because demo=true was specified.",
              liveError: probe.error,
            }
          : {}),
        inspection: probe.inspection,
        _attribution: attribution,
      },
      200
    );
  }

  return c.json(
    {
      ok: false,
      mode: "live_probe_failed",
      error: probe.error || "Live HTTPS fetch failed.",
      attemptedUrls: probe.attemptedUrls,
      httpStatus: probe.httpStatus,
      matchedSeedSlug: probe.matchedSeedSlug,
      hint: probe.matchedSeedSlug
        ? "This matches an indexed A2ABench seed agent. Retry with `?demo=true` (or `demo: true`) to inspect its indexed sample card, or supply `rawCard`."
        : "Ensure the endpoint serves valid JSON at `/.well-known/agent-card.json` over HTTPS port 443, or pass `rawCard` directly.",
      _attribution: attribution,
    },
    502
  );
});

v1Routes.post("/api/v1/submissions", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const attribution = buildAttributionEnvelope(`${siteUrl}/api/v1/submissions`);

  let body: Record<string, unknown>;
  try {
    const parsed = (await c.req.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return c.json({ ok: false, error: "Request body must be a JSON object.", _attribution: attribution }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return c.json({ ok: false, error: "Invalid JSON body.", _attribution: attribution }, 400);
  }

  const cardUrl = typeof body.cardUrl === "string" ? body.cardUrl.trim() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const provider = typeof body.provider === "string" ? body.provider.trim() : "";
  const rawCategory = typeof body.category === "string" ? body.category.trim().toLowerCase() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const acceptAttributionLicense = body.acceptAttributionLicense === true;

  const validationErrors: string[] = [];
  if (!cardUrl) validationErrors.push("`cardUrl` is required.");
  if (!name || name.length > 120) validationErrors.push("`name` is required (max 120 chars).");
  if (!provider || provider.length > 120) validationErrors.push("`provider` is required (max 120 chars).");
  if (!rawCategory || !VALID_CATEGORIES.includes(rawCategory as AgentCategory)) {
    validationErrors.push(`\`category\` must be one of: ${VALID_CATEGORIES.join(", ")}.`);
  }
  if (!description || description.length < 10 || description.length > 2000) {
    validationErrors.push("`description` is required (10-2000 chars).");
  }
  if (!acceptAttributionLicense) {
    validationErrors.push(
      "`acceptAttributionLicense` must be true to confirm CC BY 4.0 benchmark publication and attribution terms."
    );
  }

  if (validationErrors.length > 0) {
    return c.json(
      {
        ok: false,
        error: "Submission validation failed.",
        details: validationErrors,
        _attribution: attribution,
      },
      400
    );
  }

  const safeTargets = resolveSafeCardTargets(cardUrl);
  if (!safeTargets.ok) {
    return c.json(
      {
        ok: false,
        code: "SSRF_OR_INVALID_URL",
        error: safeTargets.error,
        _attribution: attribution,
      },
      400
    );
  }

  const resolvedCanonicalCardUrl = safeTargets.candidateUrls[0];
  let precheck;

  if (body.rawCard !== undefined) {
    precheck = inspectAgentCardObject({
      inputUrl: cardUrl,
      resolvedCardUrl: resolvedCanonicalCardUrl,
      card: body.rawCard,
      fetchedLive: false,
      httpStatus: 200,
      ttfbMs: 0,
      tlsValid: resolvedCanonicalCardUrl.startsWith("https://"),
    });
  } else {
    const agents = await loadAgents(c.env);
    const probe = await fetchAndInspectLiveCard(cardUrl, {
      timeoutMs: 3500,
      allowDemoSeedFallback: true,
      agents,
    });
    if (probe.ok && probe.inspection) {
      precheck = probe.inspection;
    } else {
      // Fall back to L0 metadata pre-check when the submitted endpoint is not yet reachable
      precheck = inspectAgentCardObject({
        inputUrl: cardUrl,
        resolvedCardUrl: resolvedCanonicalCardUrl,
        card: {
          name,
          description,
          version: "0.1.0",
          provider: {
            organization: provider,
            url: new URL(resolvedCanonicalCardUrl).origin,
          },
          url: resolvedCanonicalCardUrl,
        },
        fetchedLive: false,
        httpStatus: probe.httpStatus,
        ttfbMs: probe.ttfbMs,
        tlsValid: resolvedCanonicalCardUrl.startsWith("https://"),
      });
    }
  }

  const id = `sub_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const pricingModel =
    typeof body.pricingModel === "string" && body.pricingModel.trim()
      ? body.pricingModel.trim().slice(0, 40)
      : "free";
  const rawRegion = typeof body.region === "string" ? body.region.trim().toLowerCase().slice(0, 16) : "";
  const rawCountry = typeof body.countryCode === "string" ? body.countryCode.trim().toUpperCase().slice(0, 4) : "";
  const rawLanguages = Array.isArray(body.languages)
    ? body.languages.filter((l): l is string => typeof l === "string" && l.trim().length > 0).map((l) => l.trim().toLowerCase()).slice(0, 8)
    : [];
  const regionTagSuffix =
    rawRegion || rawLanguages.length > 0
      ? ` [region=${rawRegion || "global"}${rawCountry ? `/${rawCountry}` : ""} lang=${rawLanguages.join(",") || "en"}]`
      : "";
  const authSummary =
    ((typeof body.authSummary === "string" ? body.authSummary.trim().slice(0, 180) : "") + regionTagSuffix).trim();
  const submitterEmail =
    typeof body.submitterEmail === "string" && body.submitterEmail.trim()
      ? body.submitterEmail.trim().slice(0, 160)
      : null;
  const submitterType = body.submitterType === "agent" ? "agent" : "human";
  const allowCronProbe = body.allowCronProbe !== false;

  const dbResult = await insertSubmission(c.env, {
    id,
    cardUrl: resolvedCanonicalCardUrl,
    name,
    provider,
    category: rawCategory as AgentCategory,
    pricingModel,
    authSummary,
    description,
    submitterEmail,
    submitterType,
    allowCronProbe,
    acceptAttributionLicense,
    precheck,
  });

  console.log(
    JSON.stringify({
      level: "info",
      event: "submission_received",
      id,
      category: rawCategory,
      submitterType,
      precheckGrade: precheck.grade,
      persisted: dbResult.persisted,
    })
  );

  return c.json(
    {
      ok: true,
      id,
      status: "pending_review",
      persisted: dbResult.persisted,
      precheck,
      _attribution: attribution,
    },
    201
  );
});
