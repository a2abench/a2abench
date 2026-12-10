import type { ExecutionContext as HonoExecutionContext } from "hono";
import { runLiveA2ABenchmark } from "../../../../packages/core/src/a2a-bench-runner";
import type {
  A2AAgentRecord,
  WeeklyAuditAgentEntry,
  WeeklyAuditSnapshot,
} from "../../../../packages/core/src/types";
import { createEdgeFetcher, type SelfDispatchFn } from "../routes/benchmark";
import {
  computeIsoWeekLabel,
  computeNextWeeklyAuditIso,
  getPreviousCardHashes,
  getSiteUrl,
  insertBenchmarkRun,
  insertProbeRun,
  insertWeeklyAudit,
  loadAgents,
  type WorkerEnv,
} from "./store";

export interface RunWeeklySweepOptions {
  triggerSource: WeeklyAuditSnapshot["triggerSource"];
  rounds?: number;
  concurrency?: number;
  timeoutMs?: number;
  maxAgents?: number;
  selfDispatch?: SelfDispatchFn;
  ctx?: HonoExecutionContext;
}

/**
 * Executes a real, bounded-concurrency live 6-stage connectivity, reliability,
 * and schema-drift audit across all indexed A2A agents and persists the results
 * into Cloudflare D1 (`benchmark_runs`, `probe_runs`, `weekly_audits`, `weekly_audit_items`).
 */
export async function executeWeeklyAuditSweep(
  env: WorkerEnv,
  options: RunWeeklySweepOptions
): Promise<{ audit: WeeklyAuditSnapshot; persisted: boolean }> {
  const startedDate = new Date();
  const startedAt = startedDate.toISOString();
  const weekLabel = computeIsoWeekLabel(startedDate);
  const auditId = `audit_${weekLabel.replace(/[^0-9A-Za-z]/g, "_")}_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`;

  const allAgents = await loadAgents(env);
  const targets: A2AAgentRecord[] =
    options.maxAgents && options.maxAgents > 0
      ? allAgents.slice(0, options.maxAgents)
      : allAgents;

  const prevHashes = await getPreviousCardHashes(env);
  const edgeFetcher = createEdgeFetcher(getSiteUrl(env), env, options.ctx, options.selfDispatch);
  const rounds = Math.max(1, Math.min(3, options.rounds ?? 2));
  const timeoutMs = Math.max(2500, Math.min(8000, options.timeoutMs ?? 5500));
  const concurrency = Math.max(1, Math.min(6, options.concurrency ?? 4));

  const items: WeeklyAuditAgentEntry[] = [];

  for (let i = 0; i < targets.length; i += concurrency) {
    const batch = targets.slice(i, i + concurrency);
    const batchEntries = await Promise.all(
      batch.map(async (agent): Promise<WeeklyAuditAgentEntry> => {
        const bench = await runLiveA2ABenchmark({
          targetUrl: agent.cardUrl,
          rounds,
          timeoutMs,
          allowLocalhost: false,
          mode: "edge_live",
          agentSlug: agent.slug,
          fetcher: edgeFetcher,
        });

        const prevHash = prevHashes.get(agent.slug) || agent.cardSha256 || "";
        const schemaDrift = Boolean(prevHash && bench.cardSha256 && prevHash !== bench.cardSha256);

        await insertProbeRun(env, {
          agentSlug: agent.slug,
          cardUrl: bench.resolvedCardUrl || agent.cardUrl,
          httpStatus: bench.connectivity.cardHttpStatus,
          ttfbMs: bench.performance.discoveryTtfbMs,
          protocolScore: bench.cardInspection?.protocolScore ?? 0,
          paymentScore: bench.cardInspection?.paymentScore ?? 0,
          checksJson: JSON.stringify(
            bench.cardInspection?.checks ?? [{ error: "Discovery failed" }]
          ),
          tlsValid: bench.connectivity.tlsValid,
        });

        await insertBenchmarkRun(env, bench);

        return {
          agentSlug: agent.slug,
          agentName: bench.agentName || agent.name,
          provider: bench.provider !== "Unknown" && bench.provider !== "Unknown Provider"
            ? bench.provider
            : agent.provider,
          category: agent.category,
          cardUrl: bench.resolvedCardUrl || agent.cardUrl,
          rpcEndpointUrl: bench.rpcEndpointUrl || agent.endpointUrl,
          connectivityStatus: bench.connectivity.status,
          cardHttpStatus: bench.connectivity.cardHttpStatus,
          rpcHttpStatus: bench.connectivity.rpcHttpStatus,
          tlsValid: bench.connectivity.tlsValid,
          protocolVersion: bench.connectivity.negotiatedProtocolVersion,
          protocolBinding: bench.connectivity.protocolBinding,
          overallScore: bench.overallScore,
          grade: bench.grade,
          p50Ms: bench.performance.p50Ms || bench.performance.discoveryTtfbMs,
          p95Ms: bench.performance.p95Ms || bench.performance.discoveryTtfbMs,
          jitterMs: bench.performance.jitterMs,
          sseTtftMs: bench.performance.sseTtftMs,
          successRatePct: bench.performance.successRatePct,
          cardSha256: bench.cardSha256,
          schemaDrift,
          runId: bench.runId,
          checkedAt: bench.executedAt,
        };
      })
    );
    items.push(...batchEntries);
  }

  items.sort((a, b) => b.overallScore - a.overallScore);

  const completedDate = new Date();
  const avgP50Ms = items.length
    ? Math.round(items.reduce((s, item) => s + item.p50Ms, 0) / items.length)
    : 0;
  const avgP95Ms = items.length
    ? Math.round(items.reduce((s, item) => s + item.p95Ms, 0) / items.length)
    : 0;
  const avgReliabilityPct = items.length
    ? Math.round((items.reduce((s, item) => s + item.successRatePct, 0) / items.length) * 10) / 10
    : 0;

  const audit: WeeklyAuditSnapshot = {
    auditId,
    weekLabel,
    triggerSource: options.triggerSource,
    totalAgents: items.length,
    onlineExecutableCount: items.filter((i) => i.connectivityStatus === "online_executable").length,
    authGatedCount: items.filter((i) => i.connectivityStatus === "online_auth_gated").length,
    x402GatedCount: items.filter((i) => i.connectivityStatus === "online_x402_gated").length,
    cardOnlyCount: items.filter((i) => i.connectivityStatus === "card_only_discovery").length,
    unreachableCount: items.filter(
      (i) => i.connectivityStatus === "unreachable" || i.connectivityStatus === "degraded"
    ).length,
    schemaDriftCount: items.filter((i) => i.schemaDrift).length,
    avgP50Ms,
    avgP95Ms,
    avgReliabilityPct,
    startedAt,
    completedAt: completedDate.toISOString(),
    nextScheduledAt: computeNextWeeklyAuditIso(completedDate),
    items,
  };

  const dbRes = await insertWeeklyAudit(env, audit);

  console.log(
    JSON.stringify({
      level: "info",
      event: "weekly_audit_sweep_completed",
      auditId: audit.auditId,
      weekLabel: audit.weekLabel,
      triggerSource: audit.triggerSource,
      totalAgents: audit.totalAgents,
      onlineExecutableCount: audit.onlineExecutableCount,
      authGatedCount: audit.authGatedCount,
      x402GatedCount: audit.x402GatedCount,
      cardOnlyCount: audit.cardOnlyCount,
      unreachableCount: audit.unreachableCount,
      schemaDriftCount: audit.schemaDriftCount,
      avgP50Ms: audit.avgP50Ms,
      avgP95Ms: audit.avgP95Ms,
      avgReliabilityPct: audit.avgReliabilityPct,
      persisted: dbRes.persisted,
    })
  );

  return { audit, persisted: dbRes.persisted };
}
