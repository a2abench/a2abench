import agents from "../../../../data/agents.seed.json";
import servers from "../../../../data/mcp-servers.seed.json";
import { catalogAdditions } from "../../../../packages/core/src/catalog-additions";
import { isSelfHostedAgent } from "../../../../packages/core/src/scoring";
import {
  summarizeWeekly, type WeeklyProtocol, type WeeklyReport, type WeeklyResult,
  type WeeklySummary, type WeeklyTarget,
} from "../../../../packages/core/src/weekly";
import { discover, publicTarget } from "./discovery";
import { computeIsoWeekLabel, isReservedAgentSlug } from "./store";

// Cloudflare counts Sunday as 1. Use the explicit weekday label.
export const WEEKLY_CRON = "*/2 2-7 * * MON";
export const ROLLING_CRON = "0 */6 * * *";
const SHARDS = 60;
const MAX_SHARD_SIZE = 36; // headroom under 50 subrequests, including D1
const CONCURRENCY = 4;

export function discoverySlot(scheduledTime: number) {
  const date = new Date(scheduledTime);
  const hour = date.getUTCHours();
  const minute = date.getUTCMinutes();
  if (date.getUTCDay() !== 1 || hour < 2 || hour > 7 || minute % 2 !== 0) {
    throw new Error("Outside weekly discovery window");
  }
  return {
    weekLabel: computeIsoWeekLabel(date),
    round: 1 + Math.floor((hour - 2) / 2),
    shard: (hour % 2) * 30 + minute / 2,
  };
}

/** Freeze a deterministic roster independent of live scores and leaderboard order. */
export async function discoveryCatalog(db: D1Database): Promise<WeeklyTarget[]> {
  const published = await db.prepare(
    "SELECT slug, card_url FROM agents WHERE status = 'published'"
  ).all<{ slug: string; card_url: string }>();
  const excluded = await db.prepare(
    "SELECT card_url FROM submissions WHERE status = 'approved' AND allow_cron_probe = 0"
  ).all<{ card_url: string }>();
  const optOut = new Set(excluded.results.map(row => row.card_url));
  const targets = new Map<string, WeeklyTarget>();
  function add(protocol: WeeklyProtocol, slug: string, url: string | null) {
    const key = protocol + "/" + slug;
    if (url && isSelfHostedAgent({ slug, cardUrl: url })) return;
    targets.set(key, { protocol, slug, target: publicTarget(url) });
  }
  for (const a of agents) if (!isSelfHostedAgent(a)) add("a2a", a.slug, a.cardUrl);
  for (const s of servers) add("mcp", s.slug, s.endpointUrl);
  for (const p of catalogAdditions) {
    add(p.protocol, p.slug, p.protocol === "a2a" ? p.cardUrl : p.transport === "http" ? p.endpointUrl : null);
  }
  for (const a of published.results) {
    if (!a.slug || isReservedAgentSlug(a.slug) || optOut.has(a.card_url)) continue;
    add("a2a", a.slug, a.card_url);
  }
  return Array.from(targets.values()).sort((a, b) =>
    a.protocol.localeCompare(b.protocol) || a.slug.localeCompare(b.slug)
  );
}

async function freezeRoster(db: D1Database, week: string) {
  const exists = await db.prepare("SELECT 1 FROM weekly_discovery WHERE week_label = ? LIMIT 1")
    .bind(week).first();
  if (exists) return;
  const entries = await discoveryCatalog(db);
  if (!entries.length || entries.length > SHARDS * MAX_SHARD_SIZE) {
    throw new Error("Weekly discovery catalog empty or exceeds scheduled capacity");
  }
  const started = new Date().toISOString();
  const rows = entries.map((entry, index) => ({
    ...entry, shard: index % SHARDS,
    skipped: entry.target ? null : summarizeWeekly(entry, week, started, []),
  }));
  // One atomic statement also covers concurrent first invocations and mid-week deployments.
  await db.prepare(`
    INSERT INTO weekly_discovery
      (week_label, protocol, slug, target, shard, started_at, completed_at, result_json)
    SELECT ?, json_extract(value,'$.protocol'), json_extract(value,'$.slug'),
           json_extract(value,'$.target'), json_extract(value,'$.shard'), ?,
           CASE WHEN json_extract(value,'$.target') IS NULL THEN ? END,
           json_extract(value,'$.skipped')
    FROM json_each(?) WHERE NOT EXISTS (SELECT 1 FROM weekly_discovery WHERE week_label = ?)
  `).bind(week, started, started, JSON.stringify(rows), week).run();
}

interface RosterRow extends WeeklyTarget {
  target: string;
  started_at: string;
  result_json: string | null;
}

export async function runWeeklyDiscovery(db: D1Database, scheduledTime: number) {
  const { weekLabel, round, shard } = discoverySlot(scheduledTime);
  await freezeRoster(db, weekLabel);
  const { results } = await db.prepare(`
    SELECT protocol, slug, target, started_at, result_json FROM weekly_discovery
    WHERE week_label = ? AND shard = ? AND completed_at IS NULL
  `).bind(weekLabel, shard).all<RosterRow>();
  const pending = results.map(row => {
    const previous: WeeklyResult | null = row.result_json ? JSON.parse(row.result_json) : null;
    return { row, samples: previous?.samples ?? [] };
  }).filter(({ samples }) => !samples.some(s => s.round === round));

  for (let i = 0; i < pending.length; i += CONCURRENCY) {
    const updates = await Promise.all(pending.slice(i, i + CONCURRENCY).map(async ({ row, samples }) => {
      const sample = await discover(row.protocol, row.target, round);
      const observed = [...samples, sample].sort((a, b) => a.round - b.round);
      const item = summarizeWeekly(row, weekLabel, row.started_at, observed);
      const completed = item.status === "incomplete" ? null : new Date().toISOString();
      // Never replace the outcome of an already recorded sample on Cron redelivery.
      return db.prepare(`
        UPDATE weekly_discovery SET result_json = ?, completed_at = ?, score = ?
        WHERE week_label = ? AND protocol = ? AND slug = ? AND result_json IS ? AND completed_at IS NULL
      `).bind(JSON.stringify(item), completed, item.score, weekLabel, row.protocol, row.slug, row.result_json);
    }));
    await db.batch(updates);
  }
  return { weekLabel, round, shard, sampled: pending.length };
}

interface SummaryRow extends Omit<WeeklySummary, "auditId" | "complete"> {}

export async function weeklyHistory(db: D1Database, limit: number, week?: string): Promise<WeeklySummary[]> {
  const query = db.prepare(`
    SELECT week_label AS weekLabel, COUNT(*) AS expected, COUNT(completed_at) AS recorded,
           COUNT(score) AS scored, MIN(started_at) AS startedAt, MAX(completed_at) AS completedAt
    FROM weekly_discovery ${week ? "WHERE week_label = ?" : ""}
    GROUP BY week_label ORDER BY week_label DESC LIMIT ?
  `);
  const { results } = await (week ? query.bind(week, limit) : query.bind(limit)).all<SummaryRow>();
  return results.map(row => ({
    ...row, auditId: row.weekLabel, complete: row.expected === row.recorded,
    completedAt: row.expected === row.recorded ? row.completedAt : null,
  }));
}

export async function weeklyReport(db: D1Database, summary: WeeklySummary): Promise<WeeklyReport> {
  const { results } = await db.prepare(`
    SELECT result_json FROM weekly_discovery
    WHERE week_label = ? AND result_json IS NOT NULL ORDER BY protocol, slug
  `).bind(summary.weekLabel).all<{ result_json: string }>();
  return { ...summary, items: results.map(r => JSON.parse(r.result_json) as WeeklyResult) };
}

export async function weeklyItemHistory(
  db: D1Database, protocol: WeeklyProtocol, slug: string, limit: number,
): Promise<WeeklyResult[]> {
  const { results } = await db.prepare(`
    SELECT result_json FROM weekly_discovery
    WHERE protocol = ? AND slug = ? AND result_json IS NOT NULL ORDER BY week_label DESC LIMIT ?
  `).bind(protocol, slug, limit).all<{ result_json: string }>();
  return results.map(r => JSON.parse(r.result_json) as WeeklyResult);
}
