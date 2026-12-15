import { Hono } from "hono";
import { buildAttributionEnvelope } from "../../../../packages/core/src/attribution";
import { WEEKLY_RUBRIC, type WeeklyReport } from "../../../../packages/core/src/weekly";
import { computeNextWeeklyAuditIso, getSiteUrl, type WorkerEnv } from "../lib/store";
import { WEEKLY_CRON, weeklyHistory, weeklyItemHistory, weeklyReport } from "../lib/weekly-discovery";
import { createMarkdownResponse } from "./agent-md";

export const weeklyRoutes = new Hono<{ Bindings: WorkerEnv }>();
const headers = { "Cache-Control": "public, max-age=120" };
const schedule = () => ({
  weeklyCron: WEEKLY_CRON, timezone: "UTC",
  nextScheduledAt: computeNextWeeklyAuditIso(),
});

function limit(raw: string | undefined): number {
  const value = Number(raw);
  return Number.isInteger(value) ? Math.max(1, Math.min(52, value)) : 12;
}

weeklyRoutes.onError((_err, c) => {
  const error = c.env?.DB ? "storage_error" : "storage_unconfigured";
  console.error(JSON.stringify({ event: "weekly_report_unavailable", error }));
  return c.json({
    ok: false, error, schedule: schedule(),
    _attribution: buildAttributionEnvelope(getSiteUrl(c.env) + c.req.path),
  }, 503, { "Cache-Control": "no-store" });
});

weeklyRoutes.get("/api/v1/weekly", async c => {
  const history = await weeklyHistory(c.env.DB, limit(c.req.query("limit")));
  const latest = history.length ? await weeklyReport(c.env.DB, history[0]) : null;
  const site = getSiteUrl(c.env);
  return c.json({
    ok: true, persisted: !!latest, schedule: schedule(), rubric: WEEKLY_RUBRIC, latest, history,
    markdownUrl: site + "/weekly.md",
    _attribution: buildAttributionEnvelope(site + c.req.path),
  }, 200, headers);
});

weeklyRoutes.get("/api/v1/weekly/item/:protocol/:slug", async c => {
  const { protocol, slug } = c.req.param();
  const _attribution = buildAttributionEnvelope(getSiteUrl(c.env) + c.req.path);
  if (protocol !== "a2a" && protocol !== "mcp") {
    return c.json({ ok: false, error: "invalid_protocol", _attribution }, 400);
  }
  const history = await weeklyItemHistory(c.env.DB, protocol, slug, limit(c.req.query("limit")));
  return c.json({ ok: true, history, rubric: WEEKLY_RUBRIC, schedule: schedule(), _attribution }, 200, headers);
});

weeklyRoutes.get("/api/v1/weekly/:auditId", async c => {
  const _attribution = buildAttributionEnvelope(getSiteUrl(c.env) + c.req.path);
  const [summary] = await weeklyHistory(c.env.DB, 1, c.req.param("auditId"));
  if (!summary) return c.json({ ok: false, error: "week_not_found", _attribution }, 404);
  const audit = await weeklyReport(c.env.DB, summary);
  return c.json({ ok: true, audit, rubric: WEEKLY_RUBRIC, _attribution }, 200, headers);
});

function weeklyMarkdown(report: WeeklyReport, site: string): string {
  return [
    "# A2ABench weekly public discovery · " + report.weekLabel,
    "",
    `Source: A2ABench (${site}/api/v1/weekly/${report.auditId}) · CC BY 4.0`,
    `Started ${report.startedAt} · Completed ${report.completedAt ?? "pending"}`,
    `Final outcomes: ${report.recorded}/${report.expected} · Scored: ${report.scored}`,
    "",
    "A2A public card or MCP initialize only. Compare within one protocol.",
    "80 points for successful metadata responses, 20 for median speed (500–5000 ms).",
    "No score for missing observations, access limits or zero valid metadata responses.",
    "",
    "|Protocol|Slug|Status|Valid/observed|Median ms|Score / 100|Checked (UTC)|",
    "|---|---|---|---:|---:|---:|---|",
    ...report.items.map(i =>
      `|${i.protocol}|${i.slug}|${i.status}|${i.passed}/${i.attempts}|${i.medianMs ?? "—"}|${i.score ?? "—"}|${i.checkedAt}|`
    ),
    "",
  ].join("\n");
}

weeklyRoutes.get("/weekly.md", async c => {
  const [summary] = await weeklyHistory(c.env.DB, 1);
  if (!summary) return createMarkdownResponse("# A2ABench weekly public discovery\n\nNo observations yet.\n");
  return createMarkdownResponse(weeklyMarkdown(await weeklyReport(c.env.DB, summary), getSiteUrl(c.env)));
});
