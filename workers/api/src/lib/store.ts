/// <reference path="../../worker-configuration.d.ts" />

import agentsSeedJson from "../../../../data/agents.seed.json";
import reportsSeedJson from "../../../../data/reports.seed.json";
import { computePercentile } from "../../../../packages/core/src/a2a-bench-runner";
import { inspectAgentCardObject } from "../../../../packages/core/src/a2a-validator";
import { SITE_URL } from "../../../../packages/core/src/attribution";
import {
  computeCompositeScore,
  isSelfHostedAgent,
  latencyToScore,
  scoreToGrade,
  sortAgents,
} from "../../../../packages/core/src/scoring";
import { readBodyWithByteLimit, resolveSafeCardTargets } from "../../../../packages/core/src/ssrf-guard";
import type {
  A2AAgentRecord,
  A2ACardInspectionResult,
  AgentCategory,
  AgentPaymentProfile,
  AgentSkillSummary,
  BenchmarkReportRecord,
  ConnectivityStatus,
  Grade,
  LiveBenchmarkResult,
  LocaleCode,
  ProtocolBindingType,
  VerificationTier,
  WeeklyAuditAgentEntry,
  WeeklyAuditSnapshot,
} from "../../../../packages/core/src/types";
import type { VerifiedPaymentReceipt, X402RuntimeConfig } from "../../../../packages/core/src/x402";

/**
 * Narrow runtime secret augmentation on top of Wrangler-generated `Env`.
 * Never duplicates bindings declared in `wrangler.jsonc`.
 */
export type WorkerEnv = Env & {
  ADMIN_TOKEN?: string;
  AUTH_HMAC_SECRET?: string;
  TURNSTILE_SECRET_KEY?: string;
  X402_FACILITATOR_API_KEY?: string;
};

export const SUPPORTED_LOCALES: readonly LocaleCode[] = [
  "en",
  "de",
  "fr",
  "ja",
  "ko",
  "zh",
  "pt",
  "ar",
] as const;

export const VALID_CATEGORIES: readonly AgentCategory[] = [
  "finance",
  "devops",
  "commerce",
  "research",
  "enterprise",
  "security",
  "travel",
  "data",
] as const;

const SEED_AGENTS: readonly A2AAgentRecord[] = agentsSeedJson as unknown as A2AAgentRecord[];
const SEED_REPORTS: readonly BenchmarkReportRecord[] =
  reportsSeedJson as unknown as BenchmarkReportRecord[];

export function getSiteUrl(env?: Partial<WorkerEnv>): string {
  const raw = env?.SITE_URL || SITE_URL;
  return raw.replace(/\/+$/, "");
}

export function getX402Config(env?: Partial<WorkerEnv>): X402RuntimeConfig {
  const modeRaw = (env?.X402_MODE as string | undefined) || "sandbox";
  return {
    mode: modeRaw === "production" ? "production" : "sandbox",
    network: env?.X402_NETWORK || "eip155:8453",
    asset: env?.X402_ASSET || "USDC",
    payTo: env?.X402_PAY_TO || "0x000000000000000000000000000000000000A2AB",
    facilitatorUrl: env?.X402_FACILITATOR_URL || "https://x402.org/facilitator",
  };
}

export function loadReports(): BenchmarkReportRecord[] {
  return [...SEED_REPORTS];
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== "string" || !raw.trim()) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

interface D1AgentRow {
  slug: string;
  name: string;
  provider: string;
  provider_url: string;
  card_url: string;
  endpoint_url: string;
  category: string;
  verification_tier: string;
  composite_score: number;
  grade: string;
  score_protocol: number;
  score_utility: number;
  score_latency: number;
  score_reliability: number;
  score_security: number;
  score_payment: number;
  p50_ms: number;
  p95_ms: number;
  uptime_30d: number;
  supports_streaming: number;
  supports_push: number;
  supports_extended_card: number;
  supports_x402: number;
  supports_ap2: number;
  price_per_task_usd: number | null;
  pricing_model: string;
  auth_schemes_json: string;
  skills_json: string;
  tags_json: string;
  summary_en: string;
  agent_card_json: string | null;
  last_probed_at: string;
}

function normalizeCategory(raw: string): AgentCategory {
  const lower = raw.trim().toLowerCase() as AgentCategory;
  return VALID_CATEGORIES.includes(lower) ? lower : "enterprise";
}

function normalizeTier(raw: string): VerificationTier {
  if (raw === "L2" || raw === "L1" || raw === "L0") return raw;
  return "L0";
}

function normalizePricingModel(raw: string): AgentPaymentProfile["pricingModel"] {
  if (
    raw === "free" ||
    raw === "x402_per_task" ||
    raw === "subscription" ||
    raw === "hybrid" ||
    raw === "enterprise"
  ) {
    return raw;
  }
  return "free";
}

function mapD1RowToAgent(row: D1AgentRow, existingSeed?: A2AAgentRecord): A2AAgentRecord {
  const scores = {
    protocol: Number(row.score_protocol) || 0,
    utility: Number(row.score_utility) || 0,
    latency: Number(row.score_latency) || 0,
    reliability: Number(row.score_reliability) || 0,
    security: Number(row.score_security) || 0,
    payment: Number(row.score_payment) || 0,
  };
  const compositeScore =
    Number.isFinite(Number(row.composite_score)) && Number(row.composite_score) > 0
      ? Number(row.composite_score)
      : computeCompositeScore(scores);
  const grade = (["A+", "A", "B+", "B", "C", "D", "F"].includes(row.grade)
    ? row.grade
    : scoreToGrade(compositeScore)) as Grade;

  const supportsX402 = Boolean(row.supports_x402);
  const supportsAP2 = Boolean(row.supports_ap2);
  const supportsStreaming = Boolean(row.supports_streaming);

  return {
    slug: row.slug,
    name: row.name,
    provider: row.provider,
    providerUrl: row.provider_url,
    cardUrl: row.card_url,
    endpointUrl: row.endpoint_url,
    category: normalizeCategory(row.category),
    verificationTier: normalizeTier(row.verification_tier),
    protocolVersion: existingSeed?.protocolVersion ?? "0.3.0",
    transports:
      existingSeed?.transports ??
      (supportsStreaming ? ["JSON-RPC 2.0", "SSE"] : ["JSON-RPC 2.0"]),
    scores,
    compositeScore,
    grade,
    p50Ms: Number(row.p50_ms) || 0,
    p95Ms: Number(row.p95_ms) || 0,
    p99Ms: existingSeed?.p99Ms ?? Math.round((Number(row.p95_ms) || 0) * 1.4),
    uptime30d: Number(row.uptime_30d) || 0,
    supportsStreaming,
    supportsPush: Boolean(row.supports_push),
    supportsExtendedCard: Boolean(row.supports_extended_card),
    authSchemes: safeJsonParse<string[]>(row.auth_schemes_json, existingSeed?.authSchemes ?? []),
    payment: {
      supportsX402,
      supportsAP2,
      pricingModel: normalizePricingModel(row.pricing_model),
      pricePerTaskUsd: row.price_per_task_usd ?? null,
      settlementRails:
        existingSeed?.payment.settlementRails ??
        [supportsX402 ? "x402-USDC-Base" : "", supportsAP2 ? "AP2-Mandate" : ""].filter(Boolean),
      mandateCapsSupported: supportsAP2,
      refundIdempotent: existingSeed?.payment.refundIdempotent ?? supportsX402,
    },
    skills: safeJsonParse<AgentSkillSummary[]>(row.skills_json, existingSeed?.skills ?? []),
    tags: safeJsonParse<string[]>(row.tags_json, existingSeed?.tags ?? []),
    summary: row.summary_en || existingSeed?.summary || "",
    benchmarkNotes:
      existingSeed?.benchmarkNotes ?? "Community-submitted A2A endpoint published via A2ABench.",
    dataSource: existingSeed?.dataSource ?? "community_submission",
    lastProbedAt: row.last_probed_at || new Date().toISOString(),
    history30d: existingSeed?.history30d ?? [],
    sampleCard: safeJsonParse<Record<string, unknown>>(
      row.agent_card_json,
      existingSeed?.sampleCard ?? {}
    ),
  };
}

interface D1BenchmarkTelemetryRow {
  agent_slug: string | null;
  rpc_p50_ms: number;
  rpc_p95_ms: number;
  rpc_p99_ms: number;
  discovery_ttfb_ms: number;
  success_rate_pct: number;
  created_at: string;
}

function normalizeTimestampIso(raw: string | null | undefined): string {
  if (!raw || !raw.trim()) return new Date().toISOString();
  const trimmed = raw.trim();
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed.replace(" ", "T")}Z`;
  }
  return trimmed;
}

/**
 * Loads seed agents, merges any `status = 'published'` rows from D1, and overlays
 * recent live benchmark telemetry (`benchmark_runs`) so real measurements feed back
 * into the live index. Gracefully degrades if D1 is unavailable or unmigrated.
 */
export async function loadAgents(env?: Partial<WorkerEnv>): Promise<A2AAgentRecord[]> {
  const bySlug = new Map<string, A2AAgentRecord>();
  for (const agent of SEED_AGENTS) {
    // Neutrality guardrail: A2ABench never benchmarks or ranks its own endpoint in the public leaderboard
    if (isSelfHostedAgent(agent)) continue;
    bySlug.set(agent.slug, agent);
  }

  if (env?.DB) {
    try {
      const result = await env.DB.prepare(
        "SELECT * FROM agents WHERE status = 'published' ORDER BY composite_score DESC"
      ).all<D1AgentRow>();
      if (Array.isArray(result.results)) {
        for (const row of result.results) {
          if (!row || typeof row.slug !== "string") continue;
          const merged = mapD1RowToAgent(row, bySlug.get(row.slug));
          if (isSelfHostedAgent(merged)) continue;
          bySlug.set(row.slug, merged);
        }
      }
    } catch (err) {
      console.log(
        JSON.stringify({
          level: "warn",
          event: "d1_load_agents_fallback",
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }

    // Close the live telemetry loop: overlay latest Edge live benchmark runs (up to 10/slug)
    try {
      const telemetryRes = await env.DB.prepare(
        `SELECT agent_slug, rpc_p50_ms, rpc_p95_ms, rpc_p99_ms, discovery_ttfb_ms, success_rate_pct, created_at
         FROM benchmark_runs
         WHERE agent_slug IS NOT NULL AND success_rate_pct > 0 AND mode = 'edge_live'
         ORDER BY created_at DESC
         LIMIT 600`
      ).all<D1BenchmarkTelemetryRow>();

      if (Array.isArray(telemetryRes.results) && telemetryRes.results.length > 0) {
        const grouped = new Map<string, D1BenchmarkTelemetryRow[]>();
        for (const row of telemetryRes.results) {
          if (!row || typeof row.agent_slug !== "string" || !row.agent_slug.trim()) continue;
          const slug = row.agent_slug.trim();
          const bucket = grouped.get(slug) ?? [];
          if (bucket.length < 10) {
            bucket.push(row);
            grouped.set(slug, bucket);
          }
        }

        for (const [slug, runs] of grouped.entries()) {
          const existing = bySlug.get(slug);
          if (!existing || runs.length === 0) continue;

          const p50Samples = runs
            .map((r) => (Number(r.rpc_p50_ms) > 0 ? Number(r.rpc_p50_ms) : Number(r.discovery_ttfb_ms)))
            .filter((n) => Number.isFinite(n) && n > 0)
            .sort((a, b) => a - b);
          const p95Samples = runs
            .map((r) => (Number(r.rpc_p95_ms) > 0 ? Number(r.rpc_p95_ms) : Number(r.discovery_ttfb_ms)))
            .filter((n) => Number.isFinite(n) && n > 0)
            .sort((a, b) => a - b);
          const p99Samples = runs
            .map((r) => {
              if (Number(r.rpc_p99_ms) > 0) return Number(r.rpc_p99_ms);
              if (Number(r.rpc_p95_ms) > 0) return Number(r.rpc_p95_ms);
              return Number(r.discovery_ttfb_ms);
            })
            .filter((n) => Number.isFinite(n) && n > 0)
            .sort((a, b) => a - b);

          if (p50Samples.length === 0 && p95Samples.length === 0) continue;

          const measuredP50 = Math.round(computePercentile(p50Samples, 50) || existing.p50Ms);
          // Across multiple historical runs (each already recording its own intra-run P95),
          // use P75 for >=4 runs to prevent a single transient cold-start spike from pinning
          // steady-state latency indefinitely, while still faithfully surfacing sustained tail latency.
          const measuredP95 = Math.max(
            measuredP50,
            Math.round(computePercentile(p95Samples, runs.length >= 4 ? 75 : 95) || measuredP50)
          );
          const measuredP99 = Math.max(
            measuredP95,
            Math.round(computePercentile(p99Samples, 99) || measuredP95)
          );

          const avgSuccess =
            runs.reduce((acc, r) => acc + (Number(r.success_rate_pct) || 0), 0) / runs.length;
          const blendedUptime =
            runs.length >= 3
              ? Math.round(avgSuccess * 100) / 100
              : Math.round((existing.uptime30d * 0.5 + avgSuccess * 0.5) * 100) / 100;
          const clampedUptime = Math.min(100, Math.max(0, blendedUptime));

          // Always recompute latency score, composite score, and grade with fair tail-latency caps
          // so reported latency and composite grade can never contradict each other.
          const updatedScores = {
            ...existing.scores,
            latency: latencyToScore(measuredP95),
            reliability: Math.round(clampedUptime * 10) / 10,
          };
          const updatedComposite = computeCompositeScore(updatedScores);
          const updatedGrade = scoreToGrade(updatedComposite, {
            p95Ms: measuredP95,
            uptime30d: clampedUptime,
          });

          bySlug.set(slug, {
            ...existing,
            scores: updatedScores,
            compositeScore: updatedComposite,
            grade: updatedGrade,
            p50Ms: measuredP50,
            p95Ms: measuredP95,
            p99Ms: measuredP99,
            uptime30d: clampedUptime,
            lastProbedAt: normalizeTimestampIso(runs[0].created_at),
            dataSource: "automated_probe",
            reliability: {
              ...(existing.reliability ?? {
                successRatePct: avgSuccess,
                roundsPassed: runs.length,
                roundsTotal: runs.length,
                jitterMs: Math.max(0, measuredP95 - measuredP50),
                coldStartPenaltyMs: 0,
                lastCheckedAt: normalizeTimestampIso(runs[0].created_at),
              }),
              uptime30dPct: clampedUptime,
              weeklyChecksCount: runs.length,
              lastCheckedAt: normalizeTimestampIso(runs[0].created_at),
            },
          });
        }
      }
    } catch (err) {
      console.log(
        JSON.stringify({
          level: "warn",
          event: "d1_load_benchmark_telemetry_fallback",
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }

    // Overlay latest weekly audit connectivity & schema drift telemetry if available
    try {
      const latestAuditRow = await env.DB.prepare(
        "SELECT audit_id FROM weekly_audits ORDER BY completed_at DESC LIMIT 1"
      ).first<{ audit_id: string }>();

      if (latestAuditRow?.audit_id) {
        const auditItems = await env.DB.prepare(
          `SELECT agent_slug, connectivity_status, card_http_status, rpc_http_status, tls_valid,
                  protocol_version, protocol_binding, overall_score, grade, p50_ms, p95_ms,
                  jitter_ms, success_rate_pct, card_sha256, schema_drift, checked_at
           FROM weekly_audit_items
           WHERE audit_id = ?`
        )
          .bind(latestAuditRow.audit_id)
          .all<{
            agent_slug: string;
            connectivity_status: string;
            card_http_status: number;
            rpc_http_status: number;
            tls_valid: number;
            protocol_version: string;
            protocol_binding: string;
            overall_score: number;
            grade: string;
            p50_ms: number;
            p95_ms: number;
            jitter_ms: number;
            success_rate_pct: number;
            card_sha256: string;
            schema_drift: number;
            checked_at: string;
          }>();

        for (const item of auditItems.results ?? []) {
          const existing = bySlug.get(item.agent_slug);
          if (!existing) continue;
          const status = item.connectivity_status as ConnectivityStatus;
          const binding = item.protocol_binding as ProtocolBindingType;
          const checkedAt = normalizeTimestampIso(item.checked_at);
          bySlug.set(item.agent_slug, {
            ...existing,
            protocolVersion: item.protocol_version && item.protocol_version !== "unknown"
              ? item.protocol_version
              : existing.protocolVersion,
            cardSha256: item.card_sha256 || existing.cardSha256,
            connectivity: {
              ...(existing.connectivity ?? {
                status,
                cardReachable: item.card_http_status >= 200 && item.card_http_status < 400,
                cardHttpStatus: item.card_http_status,
                tlsValid: Boolean(item.tls_valid),
                redirectHops: 0,
                rpcReachable: status === "online_executable" || status === "online_auth_gated" || status === "online_x402_gated",
                rpcHttpStatus: item.rpc_http_status,
                protocolBinding: binding,
                negotiatedProtocolVersion: item.protocol_version,
                negotiatedMethod: null,
                corsAllowed: false,
                authRequired: status === "online_auth_gated",
                paymentRequired: status === "online_x402_gated",
                cardSha256: item.card_sha256,
              }),
              status,
              cardHttpStatus: item.card_http_status || existing.connectivity?.cardHttpStatus || 200,
              rpcHttpStatus: item.rpc_http_status ?? existing.connectivity?.rpcHttpStatus ?? 0,
              tlsValid: Boolean(item.tls_valid),
              protocolBinding: binding,
              negotiatedProtocolVersion: item.protocol_version || existing.protocolVersion,
              cardSha256: item.card_sha256 || existing.cardSha256 || "",
            },
            reliability: {
              ...(existing.reliability ?? {
                successRatePct: Number(item.success_rate_pct) || existing.uptime30d,
                roundsPassed: 1,
                roundsTotal: 1,
                jitterMs: Number(item.jitter_ms) || 0,
                coldStartPenaltyMs: 0,
                lastCheckedAt: checkedAt,
              }),
              schemaDriftDetected: Boolean(item.schema_drift),
              lastCheckedAt: checkedAt,
            },
          });
        }
      }
    } catch {
      // Non-fatal before Migration 0003 is applied
    }

    // Overlay informational verified community vote counts (STRICTLY separate from compositeScore!)
    try {
      const votesRes = await env.DB.prepare(
        `SELECT agent_slug, COUNT(*) AS vote_count
         FROM agent_votes
         WHERE status = 'active' AND vote_value > 0
         GROUP BY agent_slug`
      ).all<{ agent_slug: string; vote_count: number }>();

      for (const row of votesRes.results ?? []) {
        const existing = bySlug.get(row.agent_slug);
        if (!existing) continue;
        bySlug.set(row.agent_slug, {
          ...existing,
          verifiedVotes: Number(row.vote_count) || 0,
        });
      }
    } catch {
      // Non-fatal before Migration 0004 is applied
    }

    // Overlay verified ownership claims & Verified Publisher org badges (strictly informational, never alters Bench Score)
    try {
      const [claimsRes, orgsRes] = await Promise.all([
        env.DB.prepare(
          `SELECT agent_slug, method, verified_at
           FROM agent_claims
           WHERE status = 'verified'
           ORDER BY verified_at DESC`
        ).all<{ agent_slug: string; method: string; verified_at: string | null }>(),
        env.DB.prepare(
          `SELECT agent_slug, legal_entity_name, jurisdiction
           FROM org_verifications
           WHERE status = 'verified'
           ORDER BY verified_at DESC`
        ).all<{ agent_slug: string; legal_entity_name: string; jurisdiction: string }>(),
      ]);

      const claimMap = new Map<string, { method: string; verifiedAt?: string }>();
      for (const row of claimsRes.results ?? []) {
        if (row.agent_slug && !claimMap.has(row.agent_slug)) {
          claimMap.set(row.agent_slug, {
            method: row.method,
            verifiedAt: row.verified_at || undefined,
          });
        }
      }

      const orgMap = new Map<string, { legalEntityName: string; jurisdiction: string }>();
      for (const row of orgsRes.results ?? []) {
        if (row.agent_slug && !orgMap.has(row.agent_slug)) {
          orgMap.set(row.agent_slug, {
            legalEntityName: row.legal_entity_name,
            jurisdiction: row.jurisdiction,
          });
        }
      }

      for (const [slug, claim] of claimMap.entries()) {
        const existing = bySlug.get(slug);
        if (!existing) continue;
        const org = orgMap.get(slug);
        bySlug.set(slug, {
          ...existing,
          ownership: {
            claimed: true,
            claimMethod: claim.method,
            verifiedAt: claim.verifiedAt,
            orgVerified: Boolean(org),
            legalEntityName: org?.legalEntityName,
            jurisdiction: org?.jurisdiction,
          },
        });
      }
    } catch {
      // Non-fatal before Migration 0005 is applied
    }
  }

  return sortAgents(Array.from(bySlug.values()), "score", "desc");
}

export async function findAgentBySlug(
  env: Partial<WorkerEnv> | undefined,
  slug: string
): Promise<A2AAgentRecord | undefined> {
  const normalized = slug.trim().toLowerCase();
  if (!normalized) return undefined;
  const agents = await loadAgents(env);
  return agents.find((a) => a.slug.toLowerCase() === normalized);
}

export function findMatchingSeedAgentByUrl(
  rawUrl: string,
  agents: readonly A2AAgentRecord[] = SEED_AGENTS
): A2AAgentRecord | undefined {
  const trimmed = rawUrl.trim().toLowerCase();
  if (!trimmed) return undefined;
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let host = "";
  try {
    host = new URL(withProto).hostname.toLowerCase();
  } catch {
    return agents.find((a) => a.slug.toLowerCase() === trimmed);
  }

  return agents.find((agent) => {
    if (agent.cardUrl.toLowerCase() === withProto) return true;
    try {
      const cardHost = new URL(agent.cardUrl).hostname.toLowerCase();
      return cardHost === host;
    } catch {
      return false;
    }
  });
}

export interface LiveProbeOutcome {
  ok: boolean;
  ssrfBlocked: boolean;
  fetchedLive: boolean;
  usedDemoSeed?: boolean;
  error?: string;
  attemptedUrls: string[];
  httpStatus: number;
  ttfbMs: number;
  inspection?: A2ACardInspectionResult;
  matchedSeedSlug?: string;
}

async function fetchWithTimeoutAndRedirectGuard(
  targetUrl: string,
  timeoutMs: number
): Promise<{ response: Response; finalUrl: string; ttfbMs: number }> {
  let currentUrl = targetUrl;
  const maxRedirects = 2;
  const startedAt = Date.now();

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(currentUrl, {
        method: "GET",
        redirect: "manual",
        signal: controller.signal,
        headers: {
          Accept: "application/json, */*;q=0.1",
          "User-Agent": "A2ABench-Prober/1.0 (+https://a2abench.com/en/methodology)",
        },
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        response.headers.get("location") &&
        hop < maxRedirects
      ) {
        const location = response.headers.get("location")!;
        const nextUrl = new URL(location, currentUrl).toString();
        const safeNext = resolveSafeCardTargets(nextUrl);
        if (!safeNext.ok) {
          throw new Error(`Redirect blocked by SSRF policy: ${safeNext.error}`);
        }
        currentUrl = nextUrl;
        continue;
      }

      const ttfbMs = Math.max(1, Date.now() - startedAt);
      return { response, finalUrl: currentUrl, ttfbMs };
    } finally {
      clearTimeout(timer);
    }
  }

  throw new Error("Too many redirects while probing Agent Card.");
}

/**
 * SSRF-safe live HTTPS Agent Card fetcher with 5s AbortController timeout
 * and strict 256 KB streaming byte limit via `readBodyWithByteLimit`.
 */
export async function fetchAndInspectLiveCard(
  rawInputUrl: string,
  options?: {
    timeoutMs?: number;
    allowDemoSeedFallback?: boolean;
    agents?: readonly A2AAgentRecord[];
  }
): Promise<LiveProbeOutcome> {
  const timeoutMs = options?.timeoutMs ?? 5000;
  const safeTargets = resolveSafeCardTargets(rawInputUrl);
  if (!safeTargets.ok) {
    return {
      ok: false,
      ssrfBlocked: true,
      fetchedLive: false,
      error: safeTargets.error || "Blocked by SSRF policy.",
      attemptedUrls: [],
      httpStatus: 0,
      ttfbMs: 0,
    };
  }

  const matchedSeed = findMatchingSeedAgentByUrl(rawInputUrl, options?.agents ?? SEED_AGENTS);
  let lastError = "Unable to retrieve a valid A2A Agent Card JSON document.";
  let lastStatus = 0;
  let lastTtfbMs = 0;

  for (const candidateUrl of safeTargets.candidateUrls) {
    try {
      const { response, finalUrl, ttfbMs } = await fetchWithTimeoutAndRedirectGuard(
        candidateUrl,
        timeoutMs
      );
      lastStatus = response.status;
      lastTtfbMs = ttfbMs;

      if (!response.ok) {
        lastError = `HTTP ${response.status} from ${finalUrl}`;
        // Cancel unused body stream cleanly to prevent resource leaks
        await response.body?.cancel().catch(() => {});
        continue;
      }

      const rawText = await readBodyWithByteLimit(response);
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText);
      } catch {
        lastError = `Non-JSON payload returned from ${finalUrl}`;
        continue;
      }

      const inspection = inspectAgentCardObject({
        inputUrl: rawInputUrl,
        resolvedCardUrl: finalUrl,
        card: parsed,
        fetchedLive: true,
        httpStatus: response.status,
        ttfbMs,
        tlsValid: finalUrl.startsWith("https://"),
      });

      return {
        ok: true,
        ssrfBlocked: false,
        fetchedLive: true,
        attemptedUrls: safeTargets.candidateUrls,
        httpStatus: response.status,
        ttfbMs,
        inspection,
        matchedSeedSlug: matchedSeed?.slug,
      };
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.name === "AbortError"
            ? `Request timed out after ${timeoutMs}ms for ${candidateUrl}`
            : err.message
          : String(err);
      lastError = msg;
    }
  }

  if (options?.allowDemoSeedFallback && matchedSeed && matchedSeed.sampleCard) {
    const inspection = inspectAgentCardObject({
      inputUrl: rawInputUrl,
      resolvedCardUrl: matchedSeed.cardUrl,
      card: matchedSeed.sampleCard,
      fetchedLive: false,
      httpStatus: 200,
      ttfbMs: matchedSeed.p50Ms,
      tlsValid: matchedSeed.cardUrl.startsWith("https://"),
    });
    return {
      ok: true,
      ssrfBlocked: false,
      fetchedLive: false,
      usedDemoSeed: true,
      error: lastError,
      attemptedUrls: safeTargets.candidateUrls,
      httpStatus: lastStatus,
      ttfbMs: lastTtfbMs,
      inspection,
      matchedSeedSlug: matchedSeed.slug,
    };
  }

  return {
    ok: false,
    ssrfBlocked: false,
    fetchedLive: false,
    error: lastError,
    attemptedUrls: safeTargets.candidateUrls,
    httpStatus: lastStatus,
    ttfbMs: lastTtfbMs,
    matchedSeedSlug: matchedSeed?.slug,
  };
}

export interface SubmissionRecordInput {
  id: string;
  cardUrl: string;
  name: string;
  provider: string;
  category: AgentCategory;
  pricingModel: string;
  authSummary: string;
  description: string;
  submitterEmail: string | null;
  submitterType: "human" | "agent";
  allowCronProbe: boolean;
  acceptAttributionLicense: boolean;
  precheck: A2ACardInspectionResult;
}

export interface D1SubmissionRow {
  id: string;
  card_url: string;
  name: string;
  provider: string;
  category: string;
  pricing_model: string;
  auth_summary: string;
  description: string;
  submitter_email: string | null;
  submitter_type: string;
  allow_cron_probe: number;
  accept_attribution_license: number;
  precheck_score: number;
  precheck_grade: string;
  precheck_json: string;
  status: string;
  reviewer_notes: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export async function insertSubmission(
  env: Partial<WorkerEnv>,
  input: SubmissionRecordInput
): Promise<{ persisted: boolean; error?: string }> {
  if (!env.DB) return { persisted: false, error: "DB binding not configured." };
  try {
    await env.DB.prepare(
      `INSERT INTO submissions (
        id, card_url, name, provider, category, pricing_model, auth_summary,
        description, submitter_email, submitter_type, allow_cron_probe,
        accept_attribution_license, precheck_score, precheck_grade, precheck_json, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending_review')`
    )
      .bind(
        input.id,
        input.cardUrl,
        input.name,
        input.provider,
        input.category,
        input.pricingModel,
        input.authSummary,
        input.description,
        input.submitterEmail,
        input.submitterType,
        input.allowCronProbe ? 1 : 0,
        input.acceptAttributionLicense ? 1 : 0,
        input.precheck.overallScore,
        input.precheck.grade,
        JSON.stringify(input.precheck)
      )
      .run();
    return { persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ level: "error", event: "d1_insert_submission_failed", error: message }));
    return { persisted: false, error: message };
  }
}

export async function listSubmissions(
  env: Partial<WorkerEnv>,
  status?: string
): Promise<{ submissions: D1SubmissionRow[]; persisted: boolean; error?: string }> {
  if (!env.DB) return { submissions: [], persisted: false, error: "DB binding not configured." };
  try {
    const stmt = status
      ? env.DB.prepare("SELECT * FROM submissions WHERE status = ? ORDER BY created_at DESC LIMIT 100").bind(status)
      : env.DB.prepare("SELECT * FROM submissions ORDER BY created_at DESC LIMIT 100");
    const res = await stmt.all<D1SubmissionRow>();
    return { submissions: res.results ?? [], persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ level: "error", event: "d1_list_submissions_failed", error: message }));
    return { submissions: [], persisted: false, error: message };
  }
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

export async function reviewSubmission(
  env: Partial<WorkerEnv>,
  params: { id: string; decision: "approve" | "reject"; reviewerNotes?: string }
): Promise<{ ok: boolean; found: boolean; status: string; publishedSlug?: string; error?: string }> {
  const nextStatus = params.decision === "approve" ? "approved" : "rejected";
  if (!env.DB) {
    return { ok: false, found: false, status: nextStatus, error: "DB binding not configured." };
  }

  try {
    const existing = await env.DB.prepare("SELECT * FROM submissions WHERE id = ?")
      .bind(params.id)
      .first<D1SubmissionRow>();
    if (!existing) {
      return { ok: false, found: false, status: nextStatus, error: "Submission not found." };
    }

    await env.DB.prepare(
      "UPDATE submissions SET status = ?, reviewer_notes = ?, reviewed_at = datetime('now') WHERE id = ?"
    )
      .bind(nextStatus, params.reviewerNotes ?? null, params.id)
      .run();

    let publishedSlug: string | undefined;
    if (params.decision === "approve") {
      const precheck = safeJsonParse<Partial<A2ACardInspectionResult>>(existing.precheck_json, {});
      publishedSlug = slugify(existing.name) || slugify(existing.id);
      const endpointUrl = precheck.extracted?.endpointUrl || existing.card_url;
      const providerUrl =
        precheck.extracted?.providerUrl ||
        (() => {
          try {
            return new URL(existing.card_url).origin;
          } catch {
            return SITE_URL;
          }
        })();

      const scores = {
        protocol: precheck.protocolScore ?? existing.precheck_score ?? 65,
        utility: 70,
        latency: 75,
        reliability: 80,
        security: precheck.securityScore ?? 65,
        payment: precheck.paymentScore ?? 60,
      };
      const composite = computeCompositeScore(scores);
      const grade = scoreToGrade(composite);

      await env.DB.prepare(
        `INSERT INTO agents (
          slug, name, provider, provider_url, card_url, endpoint_url, category,
          verification_tier, composite_score, grade,
          score_protocol, score_utility, score_latency, score_reliability, score_security, score_payment,
          p50_ms, p95_ms, uptime_30d,
          supports_streaming, supports_push, supports_extended_card, supports_x402, supports_ap2,
          price_per_task_usd, pricing_model, auth_schemes_json, skills_json, tags_json,
          summary_en, agent_card_json, status, last_probed_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'published', datetime('now'))
        ON CONFLICT(slug) DO UPDATE SET
          status = 'published',
          composite_score = excluded.composite_score,
          grade = excluded.grade,
          updated_at = datetime('now')`
      )
        .bind(
          publishedSlug,
          existing.name,
          existing.provider,
          providerUrl,
          existing.card_url,
          endpointUrl,
          normalizeCategory(existing.category),
          precheck.recommendedTier ?? "L0",
          composite,
          grade,
          scores.protocol,
          scores.utility,
          scores.latency,
          scores.reliability,
          scores.security,
          scores.payment,
          precheck.ttfbMs ?? 250,
          Math.max(300, (precheck.ttfbMs ?? 250) * 2),
          99.0,
          precheck.extracted?.supportsStreaming ? 1 : 0,
          precheck.extracted?.supportsPush ? 1 : 0,
          precheck.extracted?.supportsExtendedCard ? 1 : 0,
          precheck.extracted?.supportsX402 ? 1 : 0,
          precheck.extracted?.supportsAP2 ? 1 : 0,
          null,
          normalizePricingModel(existing.pricing_model),
          JSON.stringify(precheck.extracted?.authSchemes ?? []),
          JSON.stringify(precheck.extracted?.skills ?? []),
          JSON.stringify([normalizeCategory(existing.category), "community"]),
          existing.description,
          precheck.rawCard ? JSON.stringify(precheck.rawCard) : null
        )
        .run();
    }

    return { ok: true, found: true, status: nextStatus, publishedSlug };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(JSON.stringify({ level: "error", event: "d1_review_submission_failed", error: message }));
    return { ok: false, found: false, status: nextStatus, error: message };
  }
}

export async function insertProbeRun(
  env: Partial<WorkerEnv>,
  params: {
    agentSlug: string;
    cardUrl: string;
    httpStatus: number;
    ttfbMs: number;
    protocolScore: number;
    paymentScore: number;
    checksJson: string;
    tlsValid: boolean;
  }
): Promise<{ persisted: boolean; error?: string }> {
  if (!env.DB) return { persisted: false, error: "DB binding not configured." };
  try {
    await env.DB.prepare(
      `INSERT INTO probe_runs (
        agent_slug, card_url, http_status, ttfb_ms, protocol_score, payment_score, checks_json, tls_valid
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        params.agentSlug,
        params.cardUrl,
        params.httpStatus,
        params.ttfbMs,
        params.protocolScore,
        params.paymentScore,
        params.checksJson,
        params.tlsValid ? 1 : 0
      )
      .run();
    return { persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(JSON.stringify({ level: "warn", event: "d1_insert_probe_run_skipped", error: message }));
    return { persisted: false, error: message };
  }
}

export async function insertPaymentReceipt(
  env: Partial<WorkerEnv>,
  receipt: NonNullable<VerifiedPaymentReceipt["receipt"]>
): Promise<{ persisted: boolean; error?: string }> {
  if (!env.DB) return { persisted: false, error: "DB binding not configured." };
  try {
    await env.DB.prepare(
      `INSERT INTO payment_receipts (
        receipt_id, endpoint, scheme, network, asset, amount_atomic, amount_usd,
        payer, mandate_id, tx_hash, mode, attribution_ack
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        receipt.receipt_id,
        receipt.endpoint,
        receipt.scheme,
        receipt.network,
        receipt.asset,
        receipt.amount_atomic,
        receipt.amount_usd,
        receipt.payer,
        receipt.mandate_id,
        receipt.tx_hash,
        receipt.mode,
        receipt.attribution_ack
      )
      .run();
    return { persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(JSON.stringify({ level: "warn", event: "d1_insert_payment_receipt_skipped", error: message }));
    return { persisted: false, error: message };
  }
}

export async function hashIpForAudit(ip: string | null): Promise<string | null> {
  if (!ip) return null;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ip));
  const bytes = new Uint8Array(digest);
  return Array.from(bytes.slice(0, 8))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export async function insertAttributionAck(
  env: Partial<WorkerEnv>,
  params: {
    agentId: string;
    endpoint: string;
    ackHeader: string;
    purpose: string;
    ip: string | null;
  }
): Promise<{ persisted: boolean; error?: string }> {
  if (!env.DB) return { persisted: false, error: "DB binding not configured." };
  try {
    const ipHash = await hashIpForAudit(params.ip);
    await env.DB.prepare(
      `INSERT INTO attribution_acks (agent_id, endpoint, ack_header, purpose, ip_hash)
       VALUES (?, ?, ?, ?, ?)`
    )
      .bind(params.agentId, params.endpoint, params.ackHeader, params.purpose, ipHash)
      .run();
    return { persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(JSON.stringify({ level: "warn", event: "d1_insert_attribution_ack_skipped", error: message }));
    return { persisted: false, error: message };
  }
}

// =============================================================================
// Migration 0002: Live 6-Stage Benchmark Runs (`benchmark_runs`)
// =============================================================================

export interface D1BenchmarkRunRow {
  run_id: string;
  agent_slug: string | null;
  target_url: string;
  resolved_card_url: string;
  rpc_endpoint_url: string;
  mode: string;
  prompt_used: string;
  overall_score: number;
  grade: string;
  score_protocol: number;
  score_functionality: number;
  score_performance: number;
  score_usage: number;
  score_security: number;
  score_payment: number;
  discovery_ttfb_ms: number;
  rpc_p50_ms: number;
  rpc_p95_ms: number;
  rpc_p99_ms: number;
  jitter_ms: number;
  sse_ttft_ms: number | null;
  success_rate_pct: number;
  functional_passed: number;
  streaming_passed: number;
  cors_supported: number;
  x402_detected: number;
  auth_challenge_valid: number;
  report_json?: string;
  created_at: string;
}

export interface BenchmarkRunSummary {
  runId: string;
  agentSlug: string | null;
  targetUrl: string;
  resolvedCardUrl: string;
  rpcEndpointUrl: string;
  mode: "edge_live" | "cli_local";
  promptUsed: string;
  overallScore: number;
  grade: Grade;
  scores: {
    protocol: number;
    functionality: number;
    performance: number;
    usage: number;
    security: number;
    payment: number;
  };
  discoveryTtfbMs: number;
  rpcP50Ms: number;
  rpcP95Ms: number;
  rpcP99Ms: number;
  jitterMs: number;
  sseTtftMs: number | null;
  successRatePct: number;
  functionalPassed: boolean;
  streamingPassed: boolean;
  corsSupported: boolean;
  x402Detected: boolean;
  authChallengeValid: boolean;
  createdAt: string;
}

function redactSecretStrings(text: string): string {
  return text
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, "Bearer [REDACTED]")
    .replace(/(authorization|payment-signature|x-ap2-mandate)\s*[:=]\s*[^\s,;"}]+/gi, "$1: [REDACTED]");
}

function sanitizeBenchmarkResultForStorage(result: LiveBenchmarkResult): LiveBenchmarkResult {
  return {
    ...result,
    promptUsed: redactSecretStrings(result.promptUsed).slice(0, 1000),
    functionality: {
      ...result.functionality,
      outputPreview: redactSecretStrings(result.functionality.outputPreview),
    },
    transcripts: result.transcripts.map((t) => ({
      ...t,
      requestPreview: t.requestPreview ? redactSecretStrings(t.requestPreview) : undefined,
      responsePreview: redactSecretStrings(t.responsePreview),
      error: t.error ? redactSecretStrings(t.error) : undefined,
    })),
  };
}

function mapD1RowToBenchmarkSummary(row: D1BenchmarkRunRow): BenchmarkRunSummary {
  const validGrade = (["A+", "A", "B+", "B", "C", "D", "F"].includes(row.grade)
    ? row.grade
    : scoreToGrade(Number(row.overall_score) || 0)) as Grade;

  return {
    runId: row.run_id,
    agentSlug: row.agent_slug ?? null,
    targetUrl: row.target_url,
    resolvedCardUrl: row.resolved_card_url,
    rpcEndpointUrl: row.rpc_endpoint_url,
    mode: row.mode === "cli_local" ? "cli_local" : "edge_live",
    promptUsed: row.prompt_used,
    overallScore: Number(row.overall_score) || 0,
    grade: validGrade,
    scores: {
      protocol: Number(row.score_protocol) || 0,
      functionality: Number(row.score_functionality) || 0,
      performance: Number(row.score_performance) || 0,
      usage: Number(row.score_usage) || 0,
      security: Number(row.score_security) || 0,
      payment: Number(row.score_payment) || 0,
    },
    discoveryTtfbMs: Number(row.discovery_ttfb_ms) || 0,
    rpcP50Ms: Number(row.rpc_p50_ms) || 0,
    rpcP95Ms: Number(row.rpc_p95_ms) || 0,
    rpcP99Ms: Number(row.rpc_p99_ms) || 0,
    jitterMs: Number(row.jitter_ms) || 0,
    sseTtftMs: row.sse_ttft_ms === null || row.sse_ttft_ms === undefined ? null : Number(row.sse_ttft_ms),
    successRatePct: Number(row.success_rate_pct) || 0,
    functionalPassed: Boolean(row.functional_passed),
    streamingPassed: Boolean(row.streaming_passed),
    corsSupported: Boolean(row.cors_supported),
    x402Detected: Boolean(row.x402_detected),
    authChallengeValid: Boolean(row.auth_challenge_valid),
    createdAt: normalizeTimestampIso(row.created_at),
  };
}

export async function insertBenchmarkRun(
  env: Partial<WorkerEnv>,
  result: LiveBenchmarkResult
): Promise<{ persisted: boolean; error?: string }> {
  if (!env.DB) return { persisted: false, error: "DB binding not configured." };

  const sanitized = sanitizeBenchmarkResultForStorage(result);
  try {
    await env.DB.prepare(
      `INSERT INTO benchmark_runs (
        run_id, agent_slug, target_url, resolved_card_url, rpc_endpoint_url, mode, prompt_used,
        overall_score, grade,
        score_protocol, score_functionality, score_performance, score_usage, score_security, score_payment,
        discovery_ttfb_ms, rpc_p50_ms, rpc_p95_ms, rpc_p99_ms, jitter_ms, sse_ttft_ms,
        success_rate_pct, functional_passed, streaming_passed, cors_supported, x402_detected, auth_challenge_valid,
        report_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(
        sanitized.runId,
        sanitized.agentSlug,
        sanitized.targetUrl,
        sanitized.resolvedCardUrl,
        sanitized.rpcEndpointUrl,
        sanitized.mode,
        sanitized.promptUsed,
        sanitized.overallScore,
        sanitized.grade,
        sanitized.rubricScores.protocol,
        sanitized.verdicts.functionality,
        sanitized.verdicts.performance,
        sanitized.verdicts.usage,
        sanitized.rubricScores.security,
        sanitized.rubricScores.payment,
        Math.round(sanitized.performance.discoveryTtfbMs),
        Math.round(sanitized.performance.p50Ms),
        Math.round(sanitized.performance.p95Ms),
        Math.round(sanitized.performance.p99Ms),
        Math.round(sanitized.performance.jitterMs),
        sanitized.performance.sseTtftMs !== null ? Math.round(sanitized.performance.sseTtftMs) : null,
        sanitized.performance.successRatePct,
        sanitized.functionality.taskExecuted && sanitized.functionality.nonEmptyOutput ? 1 : 0,
        sanitized.functionality.streamingVerified ? 1 : 0,
        sanitized.usage.corsPreflightSupported ? 1 : 0,
        sanitized.usage.x402ChallengeDetected ? 1 : 0,
        sanitized.usage.authChallengeClean ? 1 : 0,
        JSON.stringify(sanitized),
        sanitized.executedAt
      )
      .run();

    // Optionally refresh rolling latency / last_probed_at on matching D1 `agents` row
    if (
      sanitized.agentSlug &&
      (sanitized.recommendedTier === "L2" ||
        (sanitized.performance.p95Ms > 0 && sanitized.performance.successRatePct > 0))
    ) {
      try {
        const p50 = Math.round(sanitized.performance.p50Ms || sanitized.performance.discoveryTtfbMs);
        const p95 = Math.max(p50, Math.round(sanitized.performance.p95Ms || p50));
        await env.DB.prepare(
          `UPDATE agents
           SET p50_ms = ?, p95_ms = ?,
               verification_tier = CASE WHEN ? = 'L2' THEN 'L2' ELSE verification_tier END,
               last_probed_at = ?, updated_at = datetime('now')
           WHERE slug = ?`
        )
          .bind(p50, p95, sanitized.recommendedTier, sanitized.executedAt, sanitized.agentSlug)
          .run();
      } catch {
        // Non-fatal if `agents` row does not exist yet or schema differs
      }
    }

    return { persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(
      JSON.stringify({ level: "warn", event: "d1_insert_benchmark_run_skipped", error: message })
    );
    return { persisted: false, error: message };
  }
}

export async function listBenchmarkRuns(
  env: Partial<WorkerEnv>,
  options?: { slug?: string; limit?: number }
): Promise<{ runs: BenchmarkRunSummary[]; persisted: boolean; error?: string }> {
  if (!env.DB) return { runs: [], persisted: false, error: "DB binding not configured." };

  const limit = Math.max(1, Math.min(50, Math.floor(options?.limit ?? 20)));
  const slug = options?.slug?.trim();

  try {
    const selectCols = `
      run_id, agent_slug, target_url, resolved_card_url, rpc_endpoint_url, mode, prompt_used,
      overall_score, grade,
      score_protocol, score_functionality, score_performance, score_usage, score_security, score_payment,
      discovery_ttfb_ms, rpc_p50_ms, rpc_p95_ms, rpc_p99_ms, jitter_ms, sse_ttft_ms,
      success_rate_pct, functional_passed, streaming_passed, cors_supported, x402_detected, auth_challenge_valid,
      created_at
    `;

    const stmt = slug
      ? env.DB.prepare(
          `SELECT ${selectCols} FROM benchmark_runs WHERE agent_slug = ? ORDER BY created_at DESC LIMIT ?`
        ).bind(slug, limit)
      : env.DB.prepare(
          `SELECT ${selectCols} FROM benchmark_runs ORDER BY created_at DESC LIMIT ?`
        ).bind(limit);

    const res = await stmt.all<D1BenchmarkRunRow>();
    const runs = (res.results ?? [])
      .filter((r): r is D1BenchmarkRunRow => Boolean(r && typeof r.run_id === "string"))
      .map(mapD1RowToBenchmarkSummary);
    return { runs, persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(
      JSON.stringify({ level: "warn", event: "d1_list_benchmark_runs_fallback", error: message })
    );
    return { runs: [], persisted: false, error: message };
  }
}

export async function getBenchmarkRunById(
  env: Partial<WorkerEnv>,
  runId: string
): Promise<{
  run: LiveBenchmarkResult | null;
  summary: BenchmarkRunSummary | null;
  persisted: boolean;
  error?: string;
}> {
  const cleanId = runId.trim();
  if (!cleanId) return { run: null, summary: null, persisted: false };
  if (!env.DB) return { run: null, summary: null, persisted: false, error: "DB binding not configured." };

  try {
    const row = await env.DB.prepare("SELECT * FROM benchmark_runs WHERE run_id = ?")
      .bind(cleanId)
      .first<D1BenchmarkRunRow>();

    if (!row || typeof row.run_id !== "string") {
      return { run: null, summary: null, persisted: true };
    }

    const parsed = safeJsonParse<LiveBenchmarkResult | null>(row.report_json, null);
    const summary = mapD1RowToBenchmarkSummary(row);
    return { run: parsed, summary, persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(
      JSON.stringify({ level: "warn", event: "d1_get_benchmark_run_fallback", error: message })
    );
    return { run: null, summary: null, persisted: false, error: message };
  }
}

// =============================================================================
// Migration 0002: Stateful A2A v1.0 Tasks (`a2a_tasks` + Bounded In-Memory LRU)
// =============================================================================

export interface StoredA2ATask {
  id: string;
  contextId: string;
  kind: "task";
  status: {
    state: string;
    timestamp: string;
    message?: {
      role: string;
      parts: Array<Record<string, unknown>>;
    };
  };
  artifacts?: Array<Record<string, unknown>>;
  metadata?: Record<string, unknown>;
  _attribution?: unknown;
}

const MAX_MEMORY_TASKS = 200;
const memoryTaskLru = new Map<string, StoredA2ATask>();

function lruSetTask(task: StoredA2ATask): void {
  if (memoryTaskLru.has(task.id)) {
    memoryTaskLru.delete(task.id);
  }
  memoryTaskLru.set(task.id, task);
  if (memoryTaskLru.size > MAX_MEMORY_TASKS) {
    const oldestKey = memoryTaskLru.keys().next().value;
    if (oldestKey !== undefined) {
      memoryTaskLru.delete(oldestKey);
    }
  }
}

function lruGetTask(taskId: string): StoredA2ATask | null {
  const existing = memoryTaskLru.get(taskId);
  if (!existing) return null;
  memoryTaskLru.delete(taskId);
  memoryTaskLru.set(taskId, existing);
  return existing;
}

export async function saveA2ATask(
  env: Partial<WorkerEnv>,
  task: StoredA2ATask,
  method: string = "message/send"
): Promise<{ persisted: boolean; error?: string }> {
  lruSetTask(task);

  if (!env.DB) return { persisted: false, error: "DB binding not configured." };
  try {
    await env.DB.prepare(
      `INSERT INTO a2a_tasks (task_id, context_id, method, state, task_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, datetime('now'), datetime('now'))
       ON CONFLICT(task_id) DO UPDATE SET
         state = excluded.state,
         task_json = excluded.task_json,
         updated_at = datetime('now')`
    )
      .bind(task.id, task.contextId, method, task.status.state, JSON.stringify(task))
      .run();
    return { persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(JSON.stringify({ level: "warn", event: "d1_save_a2a_task_fallback", error: message }));
    return { persisted: false, error: message };
  }
}

export async function getA2ATask(
  env: Partial<WorkerEnv>,
  taskId: string
): Promise<StoredA2ATask | null> {
  const cleanId = taskId.trim();
  if (!cleanId) return null;

  if (env.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT task_id, state, task_json FROM a2a_tasks WHERE task_id = ?"
      )
        .bind(cleanId)
        .first<{ task_id: string; state: string; task_json: string }>();

      if (row && typeof row.task_json === "string") {
        const parsed = safeJsonParse<StoredA2ATask | null>(row.task_json, null);
        if (parsed && typeof parsed.id === "string") {
          lruSetTask(parsed);
          return parsed;
        }
      }
    } catch (err) {
      console.log(
        JSON.stringify({
          level: "warn",
          event: "d1_get_a2a_task_fallback",
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  return lruGetTask(cleanId);
}

export async function cancelA2ATask(
  env: Partial<WorkerEnv>,
  taskId: string
): Promise<StoredA2ATask | null> {
  const existing = await getA2ATask(env, taskId);
  if (!existing) return null;

  const canceled: StoredA2ATask = {
    ...existing,
    status: {
      ...existing.status,
      state: "canceled",
      timestamp: new Date().toISOString(),
      message: {
        role: "agent",
        parts: [{ kind: "text", text: `Task ${existing.id} was canceled.` }],
      },
    },
  };

  lruSetTask(canceled);

  if (env.DB) {
    try {
      await env.DB.prepare(
        `UPDATE a2a_tasks
         SET state = 'canceled', task_json = ?, updated_at = datetime('now')
         WHERE task_id = ?`
      )
        .bind(JSON.stringify(canceled), canceled.id)
        .run();
    } catch (err) {
      console.log(
        JSON.stringify({
          level: "warn",
          event: "d1_cancel_a2a_task_fallback",
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  return canceled;
}


// =============================================================================
// Migration 0003: Weekly Connectivity, Reliability & Schema-Drift Audits
// =============================================================================

export function computeIsoWeekLabel(date: Date = new Date()): string {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dayNum = d.getUTCDay() || 7;
  d.setUTCDate(d.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

export function computeNextWeeklyAuditIso(from: Date = new Date()): string {
  const next = new Date(from.getTime());
  next.setUTCHours(2, 0, 0, 0);
  const day = next.getUTCDay(); // 0=Sun, 1=Mon
  let daysUntilMon = (1 - day + 7) % 7;
  if (daysUntilMon === 0 && next.getTime() <= from.getTime()) {
    daysUntilMon = 7;
  }
  next.setUTCDate(next.getUTCDate() + daysUntilMon);
  return next.toISOString();
}

export async function getPreviousCardHashes(
  env: Partial<WorkerEnv>
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!env.DB) return map;
  try {
    const res = await env.DB.prepare(
      `SELECT agent_slug, card_sha256
       FROM weekly_audit_items
       WHERE card_sha256 != ''
       ORDER BY checked_at DESC
       LIMIT 300`
    ).all<{ agent_slug: string; card_sha256: string }>();

    for (const row of res.results ?? []) {
      if (row.agent_slug && row.card_sha256 && !map.has(row.agent_slug)) {
        map.set(row.agent_slug, row.card_sha256);
      }
    }
  } catch {
    // Gracefully return empty map if migration 0003 is not yet applied
  }
  return map;
}

export async function insertWeeklyAudit(
  env: Partial<WorkerEnv>,
  audit: WeeklyAuditSnapshot
): Promise<{ persisted: boolean; error?: string }> {
  if (!env.DB) return { persisted: false, error: "DB binding not configured." };

  try {
    await env.DB.prepare(
      `INSERT INTO weekly_audits (
        audit_id, week_label, trigger_source, total_agents,
        online_executable_count, auth_gated_count, x402_gated_count,
        card_only_count, unreachable_count, schema_drift_count,
        avg_p50_ms, avg_p95_ms, avg_reliability_pct,
        summary_json, started_at, completed_at, next_scheduled_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(audit_id) DO UPDATE SET
        total_agents = excluded.total_agents,
        online_executable_count = excluded.online_executable_count,
        auth_gated_count = excluded.auth_gated_count,
        x402_gated_count = excluded.x402_gated_count,
        card_only_count = excluded.card_only_count,
        unreachable_count = excluded.unreachable_count,
        schema_drift_count = excluded.schema_drift_count,
        avg_p50_ms = excluded.avg_p50_ms,
        avg_p95_ms = excluded.avg_p95_ms,
        avg_reliability_pct = excluded.avg_reliability_pct,
        summary_json = excluded.summary_json,
        completed_at = excluded.completed_at,
        next_scheduled_at = excluded.next_scheduled_at`
    )
      .bind(
        audit.auditId,
        audit.weekLabel,
        audit.triggerSource,
        audit.totalAgents,
        audit.onlineExecutableCount,
        audit.authGatedCount,
        audit.x402GatedCount,
        audit.cardOnlyCount,
        audit.unreachableCount,
        audit.schemaDriftCount,
        Math.round(audit.avgP50Ms),
        Math.round(audit.avgP95Ms),
        audit.avgReliabilityPct,
        JSON.stringify({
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
        }),
        audit.startedAt,
        audit.completedAt,
        audit.nextScheduledAt
      )
      .run();

    for (const item of audit.items ?? []) {
      await env.DB.prepare(
        "DELETE FROM weekly_audit_items WHERE audit_id = ? AND agent_slug = ?"
      )
        .bind(audit.auditId, item.agentSlug)
        .run();

      await env.DB.prepare(
        `INSERT INTO weekly_audit_items (
          audit_id, agent_slug, agent_name, provider, category,
          card_url, rpc_endpoint_url, connectivity_status,
          card_http_status, rpc_http_status, tls_valid,
          protocol_version, protocol_binding, overall_score, grade,
          p50_ms, p95_ms, jitter_ms, sse_ttft_ms, success_rate_pct,
          card_sha256, schema_drift, run_id, checked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
        .bind(
          audit.auditId,
          item.agentSlug,
          item.agentName,
          item.provider,
          item.category,
          item.cardUrl,
          item.rpcEndpointUrl,
          item.connectivityStatus,
          item.cardHttpStatus,
          item.rpcHttpStatus,
          item.tlsValid ? 1 : 0,
          item.protocolVersion,
          item.protocolBinding,
          item.overallScore,
          item.grade,
          Math.round(item.p50Ms),
          Math.round(item.p95Ms),
          Math.round(item.jitterMs),
          item.sseTtftMs !== null ? Math.round(item.sseTtftMs) : null,
          item.successRatePct,
          item.cardSha256,
          item.schemaDrift ? 1 : 0,
          item.runId,
          item.checkedAt
        )
        .run();
    }

    // Recompute aggregate audit counters across all shards stored under this audit_id
    const allItemsRes = await env.DB.prepare(
      `SELECT connectivity_status, p50_ms, p95_ms, success_rate_pct, schema_drift
       FROM weekly_audit_items
       WHERE audit_id = ?`
    )
      .bind(audit.auditId)
      .all<{
        connectivity_status: string;
        p50_ms: number;
        p95_ms: number;
        success_rate_pct: number;
        schema_drift: number;
      }>();

    const storedItems = allItemsRes.results ?? [];
    if (storedItems.length > 0) {
      const total = storedItems.length;
      const onlineExec = storedItems.filter((r) => r.connectivity_status === "online_executable").length;
      const authGated = storedItems.filter((r) => r.connectivity_status === "online_auth_gated").length;
      const x402Gated = storedItems.filter((r) => r.connectivity_status === "online_x402_gated").length;
      const cardOnly = storedItems.filter((r) => r.connectivity_status === "card_only_discovery").length;
      const unreachable = storedItems.filter(
        (r) => r.connectivity_status === "unreachable" || r.connectivity_status === "degraded"
      ).length;
      const driftCount = storedItems.filter((r) => Number(r.schema_drift) === 1).length;
      const avgP50 = Math.round(storedItems.reduce((s, r) => s + (Number(r.p50_ms) || 0), 0) / total);
      const avgP95 = Math.round(storedItems.reduce((s, r) => s + (Number(r.p95_ms) || 0), 0) / total);
      const avgRel =
        Math.round(
          (storedItems.reduce((s, r) => s + (Number(r.success_rate_pct) || 0), 0) / total) * 10
        ) / 10;

      await env.DB.prepare(
        `UPDATE weekly_audits SET
          total_agents = ?,
          online_executable_count = ?,
          auth_gated_count = ?,
          x402_gated_count = ?,
          card_only_count = ?,
          unreachable_count = ?,
          schema_drift_count = ?,
          avg_p50_ms = ?,
          avg_p95_ms = ?,
          avg_reliability_pct = ?,
          summary_json = ?,
          completed_at = ?
        WHERE audit_id = ?`
      )
        .bind(
          total,
          onlineExec,
          authGated,
          x402Gated,
          cardOnly,
          unreachable,
          driftCount,
          avgP50,
          avgP95,
          avgRel,
          JSON.stringify({
            auditId: audit.auditId,
            weekLabel: audit.weekLabel,
            triggerSource: audit.triggerSource,
            totalAgents: total,
            onlineExecutableCount: onlineExec,
            authGatedCount: authGated,
            x402GatedCount: x402Gated,
            cardOnlyCount: cardOnly,
            unreachableCount: unreachable,
            schemaDriftCount: driftCount,
          }),
          audit.completedAt,
          audit.auditId
        )
        .run();
    }

    return { persisted: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.log(
      JSON.stringify({ level: "warn", event: "d1_insert_weekly_audit_skipped", error: message })
    );
    return { persisted: false, error: message };
  }
}

interface D1WeeklyAuditRow {
  audit_id: string;
  week_label: string;
  trigger_source: string;
  total_agents: number;
  online_executable_count: number;
  auth_gated_count: number;
  x402_gated_count: number;
  card_only_count: number;
  unreachable_count: number;
  schema_drift_count: number;
  avg_p50_ms: number;
  avg_p95_ms: number;
  avg_reliability_pct: number;
  started_at: string;
  completed_at: string;
  next_scheduled_at: string;
}

interface D1WeeklyAuditItemRow {
  agent_slug: string;
  agent_name: string;
  provider: string;
  category: string;
  card_url: string;
  rpc_endpoint_url: string;
  connectivity_status: string;
  card_http_status: number;
  rpc_http_status: number;
  tls_valid: number;
  protocol_version: string;
  protocol_binding: string;
  overall_score: number;
  grade: string;
  p50_ms: number;
  p95_ms: number;
  jitter_ms: number;
  sse_ttft_ms: number | null;
  success_rate_pct: number;
  card_sha256: string;
  schema_drift: number;
  run_id: string | null;
  checked_at: string;
}

function mapAuditRow(row: D1WeeklyAuditRow, items?: WeeklyAuditAgentEntry[]): WeeklyAuditSnapshot {
  return {
    auditId: row.audit_id,
    weekLabel: row.week_label,
    triggerSource: row.trigger_source as WeeklyAuditSnapshot["triggerSource"],
    totalAgents: Number(row.total_agents) || 0,
    onlineExecutableCount: Number(row.online_executable_count) || 0,
    authGatedCount: Number(row.auth_gated_count) || 0,
    x402GatedCount: Number(row.x402_gated_count) || 0,
    cardOnlyCount: Number(row.card_only_count) || 0,
    unreachableCount: Number(row.unreachable_count) || 0,
    schemaDriftCount: Number(row.schema_drift_count) || 0,
    avgP50Ms: Number(row.avg_p50_ms) || 0,
    avgP95Ms: Number(row.avg_p95_ms) || 0,
    avgReliabilityPct: Number(row.avg_reliability_pct) || 0,
    startedAt: normalizeTimestampIso(row.started_at),
    completedAt: normalizeTimestampIso(row.completed_at),
    nextScheduledAt: normalizeTimestampIso(row.next_scheduled_at),
    ...(items ? { items } : {}),
  };
}

function mapAuditItemRow(row: D1WeeklyAuditItemRow): WeeklyAuditAgentEntry {
  return {
    agentSlug: row.agent_slug,
    agentName: row.agent_name,
    provider: row.provider,
    category: normalizeCategory(row.category),
    cardUrl: row.card_url,
    rpcEndpointUrl: row.rpc_endpoint_url,
    connectivityStatus: row.connectivity_status as ConnectivityStatus,
    cardHttpStatus: Number(row.card_http_status) || 0,
    rpcHttpStatus: Number(row.rpc_http_status) || 0,
    tlsValid: Boolean(row.tls_valid),
    protocolVersion: row.protocol_version || "unknown",
    protocolBinding: (row.protocol_binding || "UNKNOWN") as ProtocolBindingType,
    overallScore: Number(row.overall_score) || 0,
    grade: row.grade as Grade,
    p50Ms: Number(row.p50_ms) || 0,
    p95Ms: Number(row.p95_ms) || 0,
    jitterMs: Number(row.jitter_ms) || 0,
    sseTtftMs: row.sse_ttft_ms !== null && row.sse_ttft_ms !== undefined ? Number(row.sse_ttft_ms) : null,
    successRatePct: Number(row.success_rate_pct) || 0,
    cardSha256: row.card_sha256 || "",
    schemaDrift: Boolean(row.schema_drift),
    runId: row.run_id ?? null,
    checkedAt: normalizeTimestampIso(row.checked_at),
  };
}

export function synthesizeWeeklyAuditFromAgents(agents: A2AAgentRecord[]): WeeklyAuditSnapshot {
  const now = new Date();
  const items: WeeklyAuditAgentEntry[] = agents.map((a) => {
    const status: ConnectivityStatus =
      a.connectivity?.status ??
      (a.verificationTier === "L2" ? "online_executable" : "card_only_discovery");
    return {
      agentSlug: a.slug,
      agentName: a.name,
      provider: a.provider,
      category: a.category,
      cardUrl: a.cardUrl,
      rpcEndpointUrl: a.endpointUrl,
      connectivityStatus: status,
      cardHttpStatus: a.connectivity?.cardHttpStatus ?? 200,
      rpcHttpStatus: a.connectivity?.rpcHttpStatus ?? (status === "online_executable" ? 200 : 0),
      tlsValid: a.connectivity?.tlsValid ?? a.cardUrl.startsWith("https://"),
      protocolVersion: a.protocolVersion,
      protocolBinding: a.connectivity?.protocolBinding ?? "JSONRPC",
      overallScore: a.compositeScore,
      grade: a.grade,
      p50Ms: a.p50Ms,
      p95Ms: a.p95Ms,
      jitterMs: a.reliability?.jitterMs ?? Math.max(0, a.p95Ms - a.p50Ms),
      sseTtftMs: null,
      successRatePct: a.reliability?.successRatePct ?? a.uptime30d,
      cardSha256: a.cardSha256 ?? a.connectivity?.cardSha256 ?? "",
      schemaDrift: Boolean(a.reliability?.schemaDriftDetected),
      runId: null,
      checkedAt: a.lastProbedAt,
    };
  });

  const avgP50 = items.length
    ? Math.round(items.reduce((s, i) => s + i.p50Ms, 0) / items.length)
    : 0;
  const avgP95 = items.length
    ? Math.round(items.reduce((s, i) => s + i.p95Ms, 0) / items.length)
    : 0;
  const avgRel = items.length
    ? Math.round((items.reduce((s, i) => s + i.successRatePct, 0) / items.length) * 10) / 10
    : 0;

  return {
    auditId: `audit_${computeIsoWeekLabel(now).replace(/[^0-9A-Za-z]/g, "_")}_baseline`,
    weekLabel: computeIsoWeekLabel(now),
    triggerSource: "seed_initial",
    totalAgents: items.length,
    onlineExecutableCount: items.filter((i) => i.connectivityStatus === "online_executable").length,
    authGatedCount: items.filter((i) => i.connectivityStatus === "online_auth_gated").length,
    x402GatedCount: items.filter((i) => i.connectivityStatus === "online_x402_gated").length,
    cardOnlyCount: items.filter((i) => i.connectivityStatus === "card_only_discovery").length,
    unreachableCount: items.filter(
      (i) => i.connectivityStatus === "unreachable" || i.connectivityStatus === "degraded"
    ).length,
    schemaDriftCount: items.filter((i) => i.schemaDrift).length,
    avgP50Ms: avgP50,
    avgP95Ms: avgP95,
    avgReliabilityPct: avgRel,
    startedAt: agents[0]?.lastProbedAt ?? now.toISOString(),
    completedAt: agents[0]?.lastProbedAt ?? now.toISOString(),
    nextScheduledAt: computeNextWeeklyAuditIso(now),
    items,
  };
}

export async function listWeeklyAudits(
  env: Partial<WorkerEnv>,
  limit: number = 12
): Promise<{ audits: WeeklyAuditSnapshot[]; persisted: boolean }> {
  const safeLimit = Math.max(1, Math.min(52, Math.floor(limit)));
  if (!env.DB) return { audits: [], persisted: false };
  try {
    const res = await env.DB.prepare(
      "SELECT * FROM weekly_audits ORDER BY completed_at DESC LIMIT ?"
    )
      .bind(safeLimit)
      .all<D1WeeklyAuditRow>();
    return {
      audits: (res.results ?? []).map((r) => mapAuditRow(r)),
      persisted: true,
    };
  } catch {
    return { audits: [], persisted: false };
  }
}

export async function getWeeklyAuditById(
  env: Partial<WorkerEnv>,
  auditId: string
): Promise<{ audit: WeeklyAuditSnapshot | null; persisted: boolean }> {
  if (!env.DB) return { audit: null, persisted: false };
  try {
    const row = await env.DB.prepare("SELECT * FROM weekly_audits WHERE audit_id = ?")
      .bind(auditId.trim())
      .first<D1WeeklyAuditRow>();
    if (!row) return { audit: null, persisted: true };
    const itemsRes = await env.DB.prepare(
      "SELECT * FROM weekly_audit_items WHERE audit_id = ? ORDER BY overall_score DESC"
    )
      .bind(row.audit_id)
      .all<D1WeeklyAuditItemRow>();
    return {
      audit: mapAuditRow(row, (itemsRes.results ?? []).map(mapAuditItemRow)),
      persisted: true,
    };
  } catch {
    return { audit: null, persisted: false };
  }
}

export async function getLatestWeeklyAudit(
  env: Partial<WorkerEnv>,
  includeItems: boolean = true
): Promise<{ audit: WeeklyAuditSnapshot; persisted: boolean }> {
  if (env.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT * FROM weekly_audits ORDER BY completed_at DESC LIMIT 1"
      ).first<D1WeeklyAuditRow>();
      if (row) {
        let items: WeeklyAuditAgentEntry[] | undefined;
        if (includeItems) {
          const itemsRes = await env.DB.prepare(
            "SELECT * FROM weekly_audit_items WHERE audit_id = ? ORDER BY overall_score DESC"
          )
            .bind(row.audit_id)
            .all<D1WeeklyAuditItemRow>();
          items = (itemsRes.results ?? []).map(mapAuditItemRow);
        }
        return { audit: mapAuditRow(row, items), persisted: true };
      }
    } catch {
      // Fallback to live agents synthesis
    }
  }
  const agents = await loadAgents(env);
  return { audit: synthesizeWeeklyAuditFromAgents(agents), persisted: false };
}
