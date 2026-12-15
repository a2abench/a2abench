import { Hono, type ExecutionContext as HonoExecutionContext } from "hono";
import {
  runLiveA2ABenchmark,
  type BenchmarkFetchFn,
} from "../../../../packages/core/src/a2a-bench-runner";
import { buildAttributionEnvelope } from "../../../../packages/core/src/attribution";
import { resolveSafeCardTargets } from "../../../../packages/core/src/ssrf-guard";
import {
  findMatchingSeedAgentByUrl,
  getBenchmarkRunById,
  getSiteUrl,
  insertBenchmarkRun,
  insertProbeRun,
  listBenchmarkRuns,
  loadAgents,
  type WorkerEnv,
} from "../lib/store";

export type SelfDispatchFn = (
  request: Request,
  env: WorkerEnv,
  ctx?: HonoExecutionContext
) => Response | Promise<Response>;

function getExecutionCtxSafe(c: {
  executionCtx: HonoExecutionContext;
}): HonoExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

/**
 * Creates a Cloudflare Workers-safe fetch function for live benchmarks:
 * - Same-zone / self hostnames (current request host, SITE_URL host, a2abench.com, www.a2abench.com)
 *   dispatch directly in-process to `app.fetch(...)` to prevent Cloudflare Workers Error 522
 *   same-zone self-fetch loops while still measuring real execution timing.
 * - Any external public HTTPS host uses native `fetch(...)`.
 */
export function createEdgeFetcher(
  requestUrl: string,
  env: WorkerEnv,
  ctx: HonoExecutionContext | undefined,
  dispatchSelf?: SelfDispatchFn
): BenchmarkFetchFn {
  let currentHost = "";
  try {
    currentHost = new URL(requestUrl).hostname.toLowerCase();
  } catch {
    currentHost = "";
  }

  let siteHost = "a2abench.com";
  try {
    siteHost = new URL(getSiteUrl(env)).hostname.toLowerCase();
  } catch {
    siteHost = "a2abench.com";
  }

  const selfHosts = new Set(
    [currentHost, siteHost, "a2abench.com", "www.a2abench.com"].filter(Boolean)
  );

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const reqUrl =
      typeof input === "string"
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url;

    let targetHost = "";
    try {
      targetHost = new URL(reqUrl).hostname.toLowerCase();
    } catch {
      targetHost = "";
    }

    if (dispatchSelf && targetHost && selfHosts.has(targetHost)) {
      const headers = new Headers(
        init?.headers ?? (input instanceof Request ? input.headers : undefined)
      );
      headers.set("X-A2ABench-Depth", "1");

      const req =
        input instanceof Request
          ? new Request(input, { ...init, headers })
          : new Request(reqUrl, { ...init, headers });

      return dispatchSelf(req, env, ctx);
    }

    return fetch(input, init);
  };
}

export function createBenchmarkRoutes(getSelfDispatch?: () => SelfDispatchFn | undefined) {
  const routes = new Hono<{ Bindings: WorkerEnv }>();

  routes.post("/api/v1/benchmark/run", async (c) => {
    const siteUrl = getSiteUrl(c.env);
    const attribution = buildAttributionEnvelope(`${siteUrl}/api/v1/benchmark/run`);

    let body: Record<string, unknown>;
    try {
      const parsed = (await c.req.json()) as unknown;
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return c.json(
          {
            ok: false,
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
          error: "Field `url` is required (public HTTPS A2A origin or /.well-known/agent-card.json URL).",
          _attribution: attribution,
        },
        400
      );
    }

    const safeTargets = resolveSafeCardTargets(url);
    if (!safeTargets.ok) {
      console.log(
        JSON.stringify({
          level: "warn",
          event: "benchmark_ssrf_blocked",
          url: url.slice(0, 128),
          reason: safeTargets.error,
        })
      );
      return c.json(
        {
          ok: false,
          code: "SSRF_OR_INVALID_URL",
          error: safeTargets.error || "Target URL blocked by SSRF policy.",
          _attribution: attribution,
        },
        400
      );
    }

    const prompt =
      typeof body.prompt === "string" && body.prompt.trim()
        ? body.prompt.trim().slice(0, 1000)
        : undefined;

    const expectedKeywords = Array.isArray(body.expectedKeywords)
      ? body.expectedKeywords
          .filter((kw): kw is string => typeof kw === "string")
          .map((kw) => kw.trim().slice(0, 120))
          .filter(Boolean)
          .slice(0, 20)
      : undefined;

    const rawRounds =
      typeof body.rounds === "number" && Number.isFinite(body.rounds)
        ? Math.floor(body.rounds)
        : 3;
    const rounds = Math.min(5, Math.max(1, rawRounds || 3));

    const testStreaming =
      typeof body.testStreaming === "boolean" ? body.testStreaming : undefined;

    // Optional credentials stay strictly in-memory for the benchmark call; NEVER persisted or logged.
    const authHeader =
      typeof body.authHeader === "string" && body.authHeader.trim()
        ? body.authHeader.trim()
        : undefined;
    const paymentHeader =
      typeof body.paymentHeader === "string" && body.paymentHeader.trim()
        ? body.paymentHeader.trim()
        : undefined;
    const mandateHeader =
      typeof body.mandateHeader === "string" && body.mandateHeader.trim()
        ? body.mandateHeader.trim()
        : undefined;

    const saveToHistory = body.saveToHistory !== false;

    const agents = await loadAgents(c.env, { includeUnrated: true });
    const matchedAgent = findMatchingSeedAgentByUrl(url, agents);
    const ctx = getExecutionCtxSafe(c);
    const edgeFetcher = createEdgeFetcher(c.req.url, c.env, ctx, getSelfDispatch?.());

    const result = await runLiveA2ABenchmark({
      targetUrl: url,
      prompt,
      expectedKeywords,
      rounds,
      testStreaming,
      timeoutMs: 6000,
      authHeader,
      paymentHeader,
      mandateHeader,
      allowLocalhost: false,
      mode: "edge_live",
      agentSlug: matchedAgent?.slug ?? null,
      fetcher: edgeFetcher,
    });

    let persisted = false;
    if (saveToHistory) {
      const dbRes = await insertBenchmarkRun(c.env, result);
      persisted = dbRes.persisted;
    }

    if (matchedAgent?.slug && result.cardInspection) {
      await insertProbeRun(c.env, {
        agentSlug: matchedAgent.slug,
        cardUrl: result.resolvedCardUrl,
        httpStatus: result.cardInspection.httpStatus,
        ttfbMs: result.performance.discoveryTtfbMs,
        protocolScore: result.cardInspection.protocolScore,
        paymentScore: result.cardInspection.paymentScore,
        checksJson: JSON.stringify(result.cardInspection.checks),
        tlsValid: result.cardInspection.tlsValid,
      });
    }

    console.log(
      JSON.stringify({
        level: "info",
        event: "live_benchmark_completed",
        runId: result.runId,
        agentSlug: result.agentSlug,
        grade: result.grade,
        overallScore: result.overallScore,
        recommendedTier: result.recommendedTier,
        p50Ms: result.performance.p50Ms,
        p95Ms: result.performance.p95Ms,
        persisted,
      })
    );

    return c.json(
      {
        ok: true,
        persisted,
        runUrl: `${siteUrl}/api/v1/benchmark/runs/${result.runId}`,
        result,
        _attribution: attribution,
      },
      200,
      {
        "Cache-Control": "no-store",
      }
    );
  });

  routes.get("/api/v1/benchmark/runs", async (c) => {
    const siteUrl = getSiteUrl(c.env);
    const slug = c.req.query("slug")?.trim() || undefined;
    const rawLimit = Number(c.req.query("limit"));
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(50, Math.floor(rawLimit)) : 20;

    const listRes = await listBenchmarkRuns(c.env, { slug, limit });

    return c.json(
      {
        ok: true,
        persisted: listRes.persisted,
        count: listRes.runs.length,
        filters: {
          ...(slug ? { slug } : {}),
          limit,
        },
        runs: listRes.runs,
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/benchmark/runs`),
      },
      200,
      {
        "Cache-Control": "public, max-age=30",
      }
    );
  });

  routes.get("/api/v1/benchmark/runs/:runId", async (c) => {
    const siteUrl = getSiteUrl(c.env);
    const rawRunId = c.req.param("runId").trim();
    const runId = rawRunId.endsWith(".json") ? rawRunId.slice(0, -5) : rawRunId;

    const found = await getBenchmarkRunById(c.env, runId);
    if (!found.run) {
      return c.json(
        {
          ok: false,
          error: "Benchmark run not found.",
          runId,
          _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/benchmark/runs/${runId}`),
        },
        404
      );
    }

    return c.json(
      {
        ok: true,
        runId: found.run.runId,
        runUrl: `${siteUrl}/api/v1/benchmark/runs/${found.run.runId}`,
        result: found.run,
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/benchmark/runs/${found.run.runId}`),
      },
      200,
      {
        "Cache-Control": "public, max-age=300",
      }
    );
  });

  return routes;
}

export const benchmarkRoutes = createBenchmarkRoutes();
