import { Hono, type ExecutionContext as HonoExecutionContext } from "hono";
import { buildAttributionEnvelope } from "../../../../packages/core/src/attribution";
import {
  resolveSafeMcpEndpoint,
  runLiveMcpProbe,
} from "../../../../packages/core/src/mcp-probe";
import { getSiteUrl, type WorkerEnv } from "../lib/store";
import { createEdgeFetcher, type SelfDispatchFn } from "./benchmark";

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
