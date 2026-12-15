import { Hono, type ExecutionContext as HonoExecutionContext } from "hono";
import {
  buildAttributionEnvelope,
  renderWeeklyAuditMarkdown,
} from "../../../../packages/core/src/attribution";
import {
  computeNextWeeklyAuditIso,
  getLatestWeeklyAudit,
  getSiteUrl,
  getWeeklyAuditById,
  listWeeklyAudits,
  type WorkerEnv,
} from "../lib/store";
import { WEEKLY_CRON, ROLLING_CRON } from "../lib/weekly-discovery";
import { executeWeeklyAuditSweep } from "../lib/weekly-audit";
import { adminAuthMiddleware } from "./admin";
import { createMarkdownResponse } from "./agent-md";
import type { SelfDispatchFn } from "./benchmark";

function getExecutionCtxSafe(c: {
  executionCtx: HonoExecutionContext;
}): HonoExecutionContext | undefined {
  try {
    return c.executionCtx;
  } catch {
    return undefined;
  }
}

export function createAuditRoutes(getSelfDispatch?: () => SelfDispatchFn | undefined) {
  const routes = new Hono<{ Bindings: WorkerEnv }>();

  routes.get("/api/v1/audits/weekly", async (c) => {
    const siteUrl = getSiteUrl(c.env);
    const limitParam = Number(c.req.query("limit") || "12");
    const limit = Number.isFinite(limitParam) ? Math.max(1, Math.min(52, Math.floor(limitParam))) : 12;

    const [{ audit: latest, persisted }, history] = await Promise.all([
      getLatestWeeklyAudit(c.env, true),
      listWeeklyAudits(c.env, limit),
    ]);

    return c.json(
      {
        ok: true,
        persisted,
        schedule: {
          weeklyCron: WEEKLY_CRON,
          rollingHealthCron: ROLLING_CRON,
          timezone: "UTC",
          description:
            "Legacy A2A audit archive. Scheduled A2A and MCP discovery reports moved to /api/v1/weekly.",
          nextScheduledAt: computeNextWeeklyAuditIso(),
        },
        weeklyUrl: siteUrl + "/api/v1/weekly",
        latest,
        history: history.audits,
        markdownUrl: `${siteUrl}/audits/weekly.md`,
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/audits/weekly`),
      },
      200,
      { "Cache-Control": "public, max-age=120" }
    );
  });

  routes.get("/api/v1/audits/weekly/:auditId", async (c) => {
    const siteUrl = getSiteUrl(c.env);
    const auditId = c.req.param("auditId").trim();
    const res = await getWeeklyAuditById(c.env, auditId);
    if (!res.audit) {
      return c.json(
        {
          ok: false,
          error: `Weekly audit snapshot not found: ${auditId}`,
          _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/audits/weekly/${auditId}`),
        },
        404
      );
    }

    return c.json(
      {
        ok: true,
        persisted: res.persisted,
        audit: res.audit,
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/audits/weekly/${auditId}`),
      },
      200,
      { "Cache-Control": "public, max-age=300" }
    );
  });

  routes.get("/audits/weekly.md", async (c) => {
    const { audit } = await getLatestWeeklyAudit(c.env, true);
    const md = audit ? renderWeeklyAuditMarkdown(audit) :
      "# A2ABench · Weekly Live Connectivity & Reliability Audit\n\nNo archived A2A runs. See [weekly A2A and MCP discovery](/weekly.md).\n";
    return createMarkdownResponse(md, 200);
  });

  // Protected by constant-time Bearer ADMIN_TOKEN middleware
  routes.post("/api/v1/admin/audits/run-weekly", adminAuthMiddleware, async (c) => {
    const siteUrl = getSiteUrl(c.env);
    let rounds = 2;
    try {
      const body = (await c.req.json()) as Record<string, unknown>;
      if (typeof body.rounds === "number" && Number.isFinite(body.rounds)) {
        rounds = Math.max(1, Math.min(3, Math.floor(body.rounds)));
      }
    } catch {
      // Optional JSON body
    }

    const { audit, persisted } = await executeWeeklyAuditSweep(c.env, {
      triggerSource: "manual_api",
      rounds,
      concurrency: 4,
      timeoutMs: 5500,
      selfDispatch: getSelfDispatch?.(),
      ctx: getExecutionCtxSafe(c),
    });

    return c.json(
      {
        ok: true,
        persisted,
        audit,
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/admin/audits/run-weekly`),
      },
      200
    );
  });

  return routes;
}
