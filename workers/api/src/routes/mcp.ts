import { Hono, type ExecutionContext as HonoExecutionContext } from "hono";
import mcpServersSeedJson from "../../../../data/mcp-servers.seed.json";
import { buildAttributionEnvelope } from "../../../../packages/core/src/attribution";
import {
  deriveMcpEvidenceCard,
  renderCompactMcpLeaderboardMarkdown,
  type McpServerRecord,
} from "../../../../packages/core/src/mcp-index";
import {
  resolveSafeMcpEndpoint,
  runLiveMcpProbe,
} from "../../../../packages/core/src/mcp-probe";
import { getSiteUrl, type WorkerEnv } from "../lib/store";
import { catalogMarkdown, catalogRecord, findCatalogEntry, mcpMarkdown, weeklyItemUrl } from "../lib/catalog";
import type { LocaleCode } from "../../../../packages/core/src/types";
import { createMarkdownResponse } from "./agent-md";
import { createEdgeFetcher, type SelfDispatchFn } from "./benchmark";

const MCP_SERVERS = mcpServersSeedJson as unknown as McpServerRecord[];

export function mcpIndexMarkdownResponse(site: string) {
  return createMarkdownResponse(renderCompactMcpLeaderboardMarkdown(MCP_SERVERS, site));
}

export function mcpDetailMarkdownResponse(slug: string, site: string, locale: LocaleCode) {
  const entry = findCatalogEntry("mcp", slug);
  if (entry) return createMarkdownResponse(catalogMarkdown(entry, site, locale));
  const server = MCP_SERVERS.find((item) => item.slug === slug.toLowerCase());
  return server
    ? createMarkdownResponse(mcpMarkdown(server, site, locale))
    : createMarkdownResponse(`# MCP · 404\n\n[A2ABench](${site}/mcp.md)\n`, 404);
}

function filterMcpServers(params: {
  category?: string;
  track?: string;
  license?: string;
  q?: string;
}): McpServerRecord[] {
  const cat = params.category?.trim().toLowerCase();
  const track = params.track?.trim().toLowerCase();
  const lic = params.license?.trim().toLowerCase();
  const q = params.q?.trim().toLowerCase();

  return MCP_SERVERS.filter((s) => {
    if (cat && cat !== "all" && s.category !== cat) return false;
    if (track && track !== "all") {
      if (track === "live_http" && s.track !== "live_http" && s.track !== "hybrid") return false;
      else if (track === "oss_audited" && s.track !== "oss_audited" && s.track !== "hybrid") return false;
      else if (track === "hybrid" && s.track !== "hybrid") return false;
    }
    if (lic && lic !== "all") {
      if (lic === "oss" && !s.isOpenSource) return false;
      else if (lic !== "oss" && s.license.toLowerCase() !== lic) return false;
    }
    if (q) {
      const hay = `${s.name} ${s.slug} ${s.provider} ${s.description} ${s.license} ${s.tags.join(" ")}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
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

export function createMcpRoutes(getSelfDispatch?: () => SelfDispatchFn | undefined) {
  const routes = new Hono<{ Bindings: WorkerEnv }>();

  routes.get("/mcp.md", (c) => {
    const siteUrl = getSiteUrl(c.env);
    const filtered = filterMcpServers({
      category: c.req.query("category"),
      track: c.req.query("track"),
      license: c.req.query("license"),
      q: c.req.query("q"),
    });
    const limitParam = Number(c.req.query("limit") || "0");
    const limited =
      Number.isFinite(limitParam) && limitParam > 0
        ? filtered.slice(0, Math.min(200, Math.floor(limitParam)))
        : filtered;
    return createMarkdownResponse(renderCompactMcpLeaderboardMarkdown(limited, siteUrl), 200);
  });

  routes.get("/api/v1/mcp/leaderboard.json", (c) => {
    const siteUrl = getSiteUrl(c.env);
    const filtered = filterMcpServers({
      category: c.req.query("category"),
      track: c.req.query("track"),
      license: c.req.query("license"),
      q: c.req.query("q"),
    });
    const compact = c.req.query("format") === "compact";
    const servers = compact
      ? filtered.map((s) => ({
          slug: s.slug,
          name: s.name,
          provider: s.provider,
          category: s.category,
          track: s.track,
          comparableKey: s.comparableKey,
          license: s.license,
          isOpenSource: s.isOpenSource,
          operatorAffiliated: s.operatorAffiliated,
          score: s.scores.compositeScore,
          grade: s.scores.grade,
          p95Ms: s.liveProbe?.p95Ms ?? null,
          endpointUrl: s.endpointUrl,
          repoUrl: s.repoUrl,
        }))
      : filtered;

    return c.json(
      {
        ok: true,
        rubricVersions: ["mcp-v1.0", "mcp-oss-v1.0"],
        protocolIsolationNotice:
          "MCP servers are strictly isolated from A2A Rubric v1.1 rankings via comparableKey. All servers are scored identically by the public deterministic formula with explicit COI disclosure for operator-affiliated OSS entries.",
        totalCount: MCP_SERVERS.length,
        matchedCount: filtered.length,
        servers,
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/mcp/leaderboard.json`),
      },
      200,
      { "Cache-Control": "public, max-age=120" }
    );
  });

  routes.get("/api/v1/mcp/servers/:slug", async (c) => {
    const siteUrl = getSiteUrl(c.env);
    const slug = c.req.param("slug").trim().toLowerCase();
    const entry = findCatalogEntry("mcp", slug);
    if (entry) {
      return c.json({
        ok: true, server: catalogRecord(entry), evidence: null,
        weeklyUrl: weeklyItemUrl(siteUrl, entry.protocol, entry.slug),
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/mcp/servers/${entry.slug}`),
      }, 200, { "Cache-Control": "public, max-age=120" });
    }
    const server = MCP_SERVERS.find((s) => s.slug.toLowerCase() === slug);
    if (!server) {
      return c.json(
        {
          ok: false,
          error: `MCP server not found: ${slug}`,
          _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/mcp/servers/${slug}`),
        },
        404
      );
    }
    const evidence = await deriveMcpEvidenceCard(server);
    return c.json(
      {
        ok: true,
        server,
        evidence,
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/mcp/servers/${server.slug}`),
      },
      200,
      { "Cache-Control": "public, max-age=120" }
    );
  });

  routes.post("/api/v1/mcp/probe", async (c) => {
    const siteUrl = getSiteUrl(c.env);
    const attribution = buildAttributionEnvelope(`${siteUrl}/api/v1/mcp/probe`);

    let body: Record<string, unknown>;
    try {
      const parsed = (await c.req.json()) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return c.json(
          {
            ok: false,
            code: "INVALID_BODY",
            error: "Request body must be a JSON object.",
            _attribution: attribution,
          },
          400
        );
      }
      body = parsed as Record<string, unknown>;
    } catch {
      return c.json(
        {
          ok: false,
          code: "INVALID_JSON",
          error: "Invalid JSON request body.",
          _attribution: attribution,
        },
        400
      );
    }

    const url = typeof body.url === "string" ? body.url.trim() : "";
    if (!url) {
      return c.json(
        {
          ok: false,
          code: "MISSING_URL",
          error:
            "Field `url` is required (public HTTPS MCP Streamable HTTP endpoint URL, e.g. https://a2abench.com/sandbox/po-mcp/po-mcp-compliant-v1/mcp).",
          _attribution: attribution,
        },
        400
      );
    }

    // Strict SSRF + public HTTPS enforcement on Cloudflare Edge
    const safeTarget = resolveSafeMcpEndpoint(url, false);
    if (!safeTarget.ok || !safeTarget.normalizedUrl) {
      return c.json(
        {
          ok: false,
          code: "SSRF_OR_INVALID_URL",
          error: safeTarget.error || "Target MCP URL rejected by public HTTPS / SSRF policy.",
          _attribution: attribution,
        },
        400
      );
    }

    const rawRounds = typeof body.rounds === "number" ? Math.round(body.rounds) : 3;
    const rounds = Math.max(1, Math.min(5, Number.isFinite(rawRounds) ? rawRounds : 3));
    const authHeader =
      typeof body.authHeader === "string" && body.authHeader.trim()
        ? body.authHeader.trim().slice(0, 2048)
        : undefined;
    const toolName =
      typeof body.toolName === "string" && body.toolName.trim()
        ? body.toolName.trim().slice(0, 128)
        : undefined;
    const toolArgs =
      body.toolArgs && typeof body.toolArgs === "object" && !Array.isArray(body.toolArgs)
        ? (body.toolArgs as Record<string, unknown>)
        : undefined;
    const includeRawTools = Boolean(body.includeRawTools);

    const cfObj = (c.req.raw as unknown as { cf?: { colo?: string } }).cf;
    const probeRegion =
      typeof cfObj?.colo === "string" && cfObj.colo.trim()
        ? `cloudflare-edge-${cfObj.colo.trim().toUpperCase()}`
        : "cloudflare-edge";

    const edgeFetcher = createEdgeFetcher(
      c.req.url,
      c.env,
      getExecutionCtxSafe(c),
      getSelfDispatch?.()
    );

    try {
      const result = await runLiveMcpProbe({
        targetUrl: safeTarget.normalizedUrl,
        rounds,
        timeoutMs: 6000,
        authHeader,
        allowLocalhost: false,
        toolName,
        toolArgs,
        includeRawTools,
        probeRegion,
        operatorId: "a2abench-edge-mcp-probe",
        operatorOrg: "A2ABench Edge Probe",
        environmentLabel: "cloudflare-workers-edge-mcp-v1",
        fetcher: edgeFetcher,
      });

      return c.json(
        {
          ok: true,
          result,
          evidence: result.evidence,
          _attribution: attribution,
        },
        200,
        { "Cache-Control": "no-store" }
      );
    } catch (err) {
      return c.json(
        {
          ok: false,
          code: "MCP_PROBE_ERROR",
          error: err instanceof Error ? err.message : "Live MCP probe failed.",
          _attribution: attribution,
        },
        502
      );
    }
  });

  return routes;
}
