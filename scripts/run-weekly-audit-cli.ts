#!/usr/bin/env node
/**
 * A2ABench Open-Source Weekly Live Audit CLI (`scripts/run-weekly-audit-cli.ts`)
 * Benchmarks every indexed A2A application in `data/agents.seed.json` for
 * connectivity, reliability, protocol compliance, latency, and schema drift.
 */
import fs from "node:fs";
import path from "node:path";
import { runLiveA2ABenchmark } from "../packages/core/src/a2a-bench-runner.ts";
import { renderWeeklyAuditMarkdown } from "../packages/core/src/attribution.ts";
import type {
  A2AAgentRecord,
  WeeklyAuditAgentEntry,
  WeeklyAuditSnapshot,
} from "../packages/core/src/types.ts";

function isoWeekLabel(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function nextMondayUtcIso(from: Date = new Date()): string {
  const next = new Date(from.getTime());
  next.setUTCHours(2, 0, 0, 0);
  const day = next.getUTCDay();
  let daysUntilMon = (1 - day + 7) % 7;
  if (daysUntilMon === 0 && next.getTime() <= from.getTime()) daysUntilMon = 7;
  next.setUTCDate(next.getUTCDate() + daysUntilMon);
  return next.toISOString();
}

async function main() {
  const args = process.argv.slice(2);
  let rounds = 2;
  let outJson = "";
  let outMd = "";

  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--rounds" && args[i + 1]) rounds = Math.max(1, Math.min(5, Number(args[++i]) || 2));
    else if (args[i] === "--out" && args[i + 1]) outJson = args[++i];
    else if (args[i] === "--md" && args[i + 1]) outMd = args[++i];
  }

  const seedPath = path.resolve(process.cwd(), "data/agents.seed.json");
  const agents = JSON.parse(fs.readFileSync(seedPath, "utf8")) as A2AAgentRecord[];
  const startedAt = new Date().toISOString();
  const weekLabel = isoWeekLabel();
  const auditId = `audit_${weekLabel.replace(/[^0-9A-Za-z]/g, "_")}_cli`;

  const items: WeeklyAuditAgentEntry[] = [];
  console.log(`Running A2ABench Weekly Live Audit (${weekLabel}) across ${agents.length} agents (rounds=${rounds})...`);

  for (const agent of agents) {
    const res = await runLiveA2ABenchmark({
      targetUrl: agent.cardUrl,
      rounds,
      timeoutMs: 12_000,
      allowLocalhost: false,
      mode: "cli_local",
      agentSlug: agent.slug,
    });
    const schemaDrift = Boolean(agent.cardSha256 && res.cardSha256 && agent.cardSha256 !== res.cardSha256);
    items.push({
      agentSlug: agent.slug,
      agentName: res.agentName || agent.name,
      provider: res.provider !== "Unknown" && res.provider !== "Unknown Provider" ? res.provider : agent.provider,
      category: agent.category,
      cardUrl: res.resolvedCardUrl || agent.cardUrl,
      rpcEndpointUrl: res.rpcEndpointUrl || agent.endpointUrl,
      connectivityStatus: res.connectivity.status,
      cardHttpStatus: res.connectivity.cardHttpStatus,
      rpcHttpStatus: res.connectivity.rpcHttpStatus,
      tlsValid: res.connectivity.tlsValid,
      protocolVersion: res.connectivity.negotiatedProtocolVersion,
      protocolBinding: res.connectivity.protocolBinding,
      overallScore: res.overallScore,
      grade: res.grade,
      p50Ms: res.performance.p50Ms || res.performance.discoveryTtfbMs,
      p95Ms: res.performance.p95Ms || res.performance.discoveryTtfbMs,
      jitterMs: res.performance.jitterMs,
      sseTtftMs: res.performance.sseTtftMs,
      successRatePct: res.performance.successRatePct,
      cardSha256: res.cardSha256,
      schemaDrift,
      runId: res.runId,
      checkedAt: res.executedAt,
    });
    console.log(
      `  ${agent.slug.padEnd(28)} | ${res.connectivity.status.padEnd(19)} | ${res.grade.padEnd(2)} ${String(res.overallScore).padStart(5)} | P50 ${String(res.performance.p50Ms).padStart(4)}ms | P95 ${String(res.performance.p95Ms).padStart(4)}ms`
    );
  }

  items.sort((a, b) => b.overallScore - a.overallScore);
  const completedDate = new Date();
  const audit: WeeklyAuditSnapshot = {
    auditId,
    weekLabel,
    triggerSource: "github_actions",
    totalAgents: items.length,
    onlineExecutableCount: items.filter((i) => i.connectivityStatus === "online_executable").length,
    authGatedCount: items.filter((i) => i.connectivityStatus === "online_auth_gated").length,
    x402GatedCount: items.filter((i) => i.connectivityStatus === "online_x402_gated").length,
    cardOnlyCount: items.filter((i) => i.connectivityStatus === "card_only_discovery").length,
    unreachableCount: items.filter(
      (i) => i.connectivityStatus === "unreachable" || i.connectivityStatus === "degraded"
    ).length,
    schemaDriftCount: items.filter((i) => i.schemaDrift).length,
    avgP50Ms: items.length ? Math.round(items.reduce((s, i) => s + i.p50Ms, 0) / items.length) : 0,
    avgP95Ms: items.length ? Math.round(items.reduce((s, i) => s + i.p95Ms, 0) / items.length) : 0,
    avgReliabilityPct: items.length
      ? Math.round((items.reduce((s, i) => s + i.successRatePct, 0) / items.length) * 10) / 10
      : 0,
    startedAt,
    completedAt: completedDate.toISOString(),
    nextScheduledAt: nextMondayUtcIso(completedDate),
    items,
  };

  if (outJson) fs.writeFileSync(outJson, JSON.stringify(audit, null, 2));
  const md = renderWeeklyAuditMarkdown(audit);
  if (outMd) fs.writeFileSync(outMd, md);
  console.log(`\nCompleted weekly audit ${audit.auditId}: ${audit.onlineExecutableCount} executable, ${audit.authGatedCount} auth-gated, ${audit.x402GatedCount} x402-gated, ${audit.cardOnlyCount} card-only, ${audit.unreachableCount} unreachable.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
