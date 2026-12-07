/// <reference path="../../worker-configuration.d.ts" />

import agentsSeedJson from "../../../../data/agents.seed.json";
import reportsSeedJson from "../../../../data/reports.seed.json";
import { inspectAgentCardObject } from "../../../../packages/core/src/a2a-validator";
import { SITE_URL } from "../../../../packages/core/src/attribution";
import { computeCompositeScore, scoreToGrade, sortAgents } from "../../../../packages/core/src/scoring";
import { readBodyWithByteLimit, resolveSafeCardTargets } from "../../../../packages/core/src/ssrf-guard";
import type {
  A2AAgentRecord,
  A2ACardInspectionResult,
  AgentCategory,
  AgentPaymentProfile,
  AgentSkillSummary,
  BenchmarkReportRecord,
  Grade,
  LocaleCode,
  VerificationTier,
} from "../../../../packages/core/src/types";
import type { VerifiedPaymentReceipt, X402RuntimeConfig } from "../../../../packages/core/src/x402";

/**
 * Narrow runtime secret augmentation on top of Wrangler-generated `Env`.
 * Never duplicates bindings declared in `wrangler.jsonc`.
 */
export type WorkerEnv = Env & {
  ADMIN_TOKEN?: string;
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

/**
 * Loads seed agents and merges any `status = 'published'` rows from D1.
 * Gracefully degrades to seed data if D1 is unavailable or unmigrated.
 */
export async function loadAgents(env?: Partial<WorkerEnv>): Promise<A2AAgentRecord[]> {
  const bySlug = new Map<string, A2AAgentRecord>();
  for (const agent of SEED_AGENTS) {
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
