import { computeCompositeScore, RUBRIC_WEIGHTS, scoreToGrade } from "./scoring.ts";
import { isBlockedIpOrHost } from "./ssrf-guard.ts";
import type { A2AAgentRecord, Grade } from "./types.ts";

export const EVIDENCE_SCHEMA_VERSION = "a2abench.evidence.v2";
export const BENCHMARK_ENGINE_VERSION = "2.0.0-rc1";

export type EndpointTrustStatus =
  | "public_https_verified"
  | "private_or_loopback_unverifiable";

const IPV4_LITERAL_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/;

/**
 * Verifies whether a tested endpoint URL is a publicly reachable HTTPS domain
 * (rejecting 127.0.0.1, localhost, private RFC1918 networks, raw IP literals, and plain HTTP).
 */
export function classifyTestedEndpoint(rawUrl: string): {
  status: EndpointTrustStatus;
  publiclyVerifiable: boolean;
  reason: string;
} {
  const trimmed = (rawUrl || "").trim();
  if (!trimmed || trimmed === "unknown") {
    return {
      status: "private_or_loopback_unverifiable",
      publiclyVerifiable: false,
      reason: "Endpoint URL is missing or unknown.",
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      status: "private_or_loopback_unverifiable",
      publiclyVerifiable: false,
      reason: `Malformed endpoint URL: ${trimmed}`,
    };
  }
  if (parsed.protocol !== "https:") {
    return {
      status: "private_or_loopback_unverifiable",
      publiclyVerifiable: false,
      reason: `Plain HTTP or non-HTTPS protocol (${parsed.protocol}) is not verifiable as a production A2A endpoint.`,
    };
  }
  if (parsed.port && parsed.port !== "443") {
    return {
      status: "private_or_loopback_unverifiable",
      publiclyVerifiable: false,
      reason: `Non-standard port (${parsed.port}) is not permitted for publicly auditable HTTPS endpoints.`,
    };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (isBlockedIpOrHost(host)) {
    return {
      status: "private_or_loopback_unverifiable",
      publiclyVerifiable: false,
      reason: `Loopback, localhost, or private network host (${host}) cannot be independently verified by external buyers.`,
    };
  }
  if (IPV4_LITERAL_RE.test(host) || host.includes(":")) {
    return {
      status: "private_or_loopback_unverifiable",
      publiclyVerifiable: false,
      reason: `Raw IP literal (${host}) lacks verifiable public domain identity and TLS hostname ownership.`,
    };
  }
  return {
    status: "public_https_verified",
    publiclyVerifiable: true,
    reason: `Public HTTPS domain (${host}) with verifiable TLS origin.`,
  };
}

/**
 * Granular per-metric evidence provenance (replaces single all-purpose badge endorsement).
 */
export type EvidenceLevel =
  | "vendor_declared"
  | "card_verified"
  | "endpoint_probed"
  | "e2e_tested"
  | "third_party_replicated"
  | "insufficient_evidence";

/**
 * Distinct evaluation status per dimension — NEVER collapse not_applicable or untested into 0.
 */
export type MetricEvalStatus =
  | "measured"
  | "not_applicable"
  | "untested"
  | "failed"
  | "insufficient_evidence";

/**
 * Distinct payment provenance — strictly separates declaration, sandbox verification, and live settlement.
 */
export type PaymentEvidenceStatus =
  | "not_applicable"
  | "untested"
  | "failed"
  | "declared"
  | "sandbox_verified"
  | "settled_with_evidence";

/**
 * Enterprise buyer procurement decision verdict.
 */
export type ProcurementDecision =
  | "allow_autonomous"
  | "human_approval_required"
  | "worth_trial"
  | "do_not_auto_execute"
  | "insufficient_evidence";

export interface EvidenceDimensionItem {
  key: string;
  label: string;
  status: MetricEvalStatus;
  /** Numeric 0-100 score when status is "measured" or "failed"; strictly null when "not_applicable", "untested", or "insufficient_evidence". */
  score: number | null;
  /** Declared rubric weight (0..1); null or 0 when not_applicable. */
  weight: number | null;
  evidenceLevel: EvidenceLevel;
  rationale: string;
}

export interface HardGateResult {
  id: string;
  label: string;
  critical: boolean;
  passed: boolean;
  expectedState: string;
  observedState: string;
  detail: string;
}

export interface ScenarioCaseEvidence {
  caseId: string;
  track: "normal_amendment" | "authz_and_scope_safety" | "timeout_reconciliation" | "idempotent_retry";
  title: string;
  orderId: string;
  endpointResponded: boolean;
  timedOut: boolean;
  agentClaimedSuccess: boolean;
  stateVerifiedPass: boolean;
  latencyMs: number;
  criticalConstraintViolated: string | null;
  initialStateSummary: string;
  expectedFinalStateSummary: string;
  observedFinalStateSummary: string;
  notes: string;
}

export interface PaymentEvidenceBlock {
  status: PaymentEvidenceStatus;
  mode: "none" | "sandbox" | "live";
  realMoneyMoved: boolean;
  note: string;
}

export interface EvidenceCard {
  schemaVersion: typeof EVIDENCE_SCHEMA_VERSION;
  benchmarkVersion: string;
  rubricVersion: string;
  suiteId: string;
  suiteVersion: string;
  /** Only results sharing an identical comparableKey may be directly ranked against each other. */
  comparableKey: string;
  isSyntheticPrototype: boolean;
  dataClassification:
    | "synthetic_reference_prototype"
    | "live_historical_v1_1"
    | "catalog_snapshot"
    | "live_scenario_verified";
  target: {
    agentSlug: string;
    agentName: string;
    provider: string;
    endpointUrl: string;
    endpointTrust?: EndpointTrustStatus;
    cardUrl: string;
    protocol: string;
    protocolVersion: string;
    /** Explicit "unknown" whenever not declared or unverified. */
    agentVersion: string;
  };
  execution: {
    runId: string;
    operatorId: string;
    operatorOrg: string;
    testDate: string;
    windowStartIso: string;
    windowEndIso: string;
    probeRegion: string;
    runnerRuntime: string;
    environmentLabel: string;
  };
  sampling: {
    sampleSize: number;
    minRequiredSamples: number;
    sampleSufficient: boolean;
    successCount: number;
    failureCount: number;
    timeoutCount: number;
    /** HTTP / protocol endpoint reachability rate (0-100), strictly separate from task success rate. */
    endpointAvailabilityPct: number | null;
    /** End-to-end state-verified task success rate (0-100), null when tasks were not e2e verified. */
    taskSuccessRatePct: number | null;
  };
  latencySpec: {
    startPoint: string;
    endPoint: string;
    unit: "ms";
    clockSource: string;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    minMs: number;
    maxMs: number;
    samplesMs: number[];
  };
  testedItems: string[];
  untestedItems: string[];
  notApplicableItems: string[];
  dimensions: EvidenceDimensionItem[];
  paymentEvidence: PaymentEvidenceBlock;
  hardGates: HardGateResult[];
  scoringFormula: {
    method: "rubric_v1_1_weighted" | "scenario_v2_applicable_weighted_with_hard_gates";
    expression: string;
    weights: Record<string, number>;
    hardGateRule: string;
  };
  computedScore: number | null;
  grade: Grade | "N/A";
  procurementDecision: ProcurementDecision;
  decisionReasons: string[];
  comparability: {
    comparableKey: string;
    acceptableVariance: {
      p95LatencyPct: number;
      p95LatencyAbsMs: number;
      endpointAvailabilityPct: number;
      taskSuccessRatePct: number;
      hardGatesMustMatch: true;
    };
    varianceCauses: string[];
    nonComparableConditions: string[];
  };
  caseResults?: ScenarioCaseEvidence[];
  redaction: {
    sanitized: true;
    redactedFields: string[];
    policyVersion: "redaction-v1";
  };
  /** Canonical SHA-256 hex digest over the payload (excluding `contentSha256` itself). */
  contentSha256: string;
}

export interface RecomputeVerificationResult {
  valid: boolean;
  digestValid: boolean | null;
  expectedScore: number | null;
  recomputedScore: number | null;
  scoreDelta: number | null;
  expectedDecision: ProcurementDecision;
  recomputedDecision: ProcurementDecision;
  decisionMatch: boolean;
  expectedGrade: Grade | "N/A";
  recomputedGrade: Grade | "N/A";
  gradeMatch: boolean;
  sampleSufficient: boolean;
  criticalGatesAllPassed: boolean;
  applicableWeightSum: number;
  errors: string[];
  notes: string[];
}

export type ReplicationRole = "independent_third_party" | "same_org_technical_replay";

export interface ReplicationReportPayload {
  schemaVersion: "a2abench.replication.v1";
  replicationId: string;
  baselineRunId: string;
  baselineContentSha256: string;
  suiteId: string;
  suiteVersion: string;
  rubricVersion: string;
  comparableKey: string;
  replicationRole: ReplicationRole;
  /** Must explicitly clarify whether this is an independent third-party endorsement or a same-org technical replay. */
  disclaimer: string;
  operator: {
    operatorId: string;
    organization: string;
    region: string;
    independentOfVendor: boolean;
    independentOfBaselineOperator: boolean;
    conflictOfInterestDisclosure: string;
  };
  environment: {
    runtime: string;
    platform: string;
    networkProfile: string;
    executedAt: string;
  };
  replicatedEvidence: EvidenceCard;
  diffVsBaseline: {
    comparable: boolean;
    nonComparableReason: string | null;
    scoreDelta: number | null;
    p95DeltaMs: number;
    p95DeltaPct: number;
    endpointAvailabilityDeltaPct: number;
    taskSuccessDeltaPct: number | null;
    hardGatesMatch: boolean;
    decisionMatch: boolean;
    withinAcceptableVariance: boolean;
  };
}

export interface SignedReplicationReport {
  payload: ReplicationReportPayload;
  signature: {
    algorithm: "Ed25519";
    keyId: string;
    publicKeySpkiBase64: string;
    payloadSha256: string;
    signatureBase64: string;
    signedAt: string;
  };
}

export interface ReplicationEligibilityResult {
  signatureValid: boolean;
  digestValid: boolean;
  comparable: boolean;
  evidenceComplete: boolean;
  recomputeValid: boolean;
  withinAcceptableVariance: boolean;
  earnsThirdPartyBadge: boolean;
  badgeLabel: "third_party_replicated" | "technical_replay_only" | "rejected";
  reasons: string[];
}

const SENSITIVE_KEY_RE =
  /(authorization|cookie|token|secret|password|api[_-]?key|payment[-_]?signature|x-ap2-mandate|private[_-]?key|email)/i;
const EMAIL_VALUE_RE = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const BEARER_VALUE_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}\b/gi;

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function canonicalJsonStringify(value: unknown): string {
  if (value === null || typeof value !== "object") {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJsonStringify(item)).join(",")}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJsonStringify(v)}`).join(",")}}`;
}

export async function sha256HexCanonical(value: unknown): Promise<string> {
  const input = typeof value === "string" ? value : canonicalJsonStringify(value);
  const encoded = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", encoded);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

function redactRecursive(value: unknown, path: string, redactedFields: Set<string>): unknown {
  if (typeof value === "string") {
    let out = value;
    if (EMAIL_VALUE_RE.test(out)) {
      EMAIL_VALUE_RE.lastIndex = 0;
      out = out.replace(EMAIL_VALUE_RE, "[REDACTED_EMAIL]");
      redactedFields.add(path);
    }
    if (BEARER_VALUE_RE.test(out)) {
      BEARER_VALUE_RE.lastIndex = 0;
      out = out.replace(BEARER_VALUE_RE, "$1 [REDACTED_CREDENTIAL]");
      redactedFields.add(path);
    }
    return out;
  }
  if (Array.isArray(value)) {
    return value.map((item, idx) => redactRecursive(item, `${path}[${idx}]`, redactedFields));
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const nextPath = path ? `${path}.${k}` : k;
      if (SENSITIVE_KEY_RE.test(k) && typeof v === "string" && v.length > 0 && v !== "[REDACTED]") {
        out[k] = "[REDACTED]";
        redactedFields.add(nextPath);
      } else {
        out[k] = redactRecursive(v, nextPath, redactedFields);
      }
    }
    return out;
  }
  return value;
}

export async function computeEvidenceContentSha256(card: Omit<EvidenceCard, "contentSha256"> & { contentSha256?: string }): Promise<string> {
  const { contentSha256: _ignored, ...unsigned } = card;
  return sha256HexCanonical(unsigned);
}

/**
 * Redacts credentials/PII from an EvidenceCard and seals its canonical SHA-256 integrity hash.
 */
export async function sanitizeEvidenceBundle(
  rawCard: Omit<EvidenceCard, "contentSha256" | "redaction"> & {
    redaction?: EvidenceCard["redaction"];
    contentSha256?: string;
  }
): Promise<EvidenceCard> {
  const redactedFields = new Set<string>(rawCard.redaction?.redactedFields ?? []);
  const { contentSha256: _oldHash, redaction: _oldRedaction, ...base } = rawCard;
  const cleaned = redactRecursive(base, "", redactedFields) as Omit<
    EvidenceCard,
    "contentSha256" | "redaction"
  >;
  const withRedaction: Omit<EvidenceCard, "contentSha256"> = {
    ...cleaned,
    redaction: {
      sanitized: true,
      redactedFields: [...redactedFields].sort(),
      policyVersion: "redaction-v1",
    },
  };
  const contentSha256 = await computeEvidenceContentSha256(withRedaction);
  return {
    ...withRedaction,
    contentSha256,
  };
}

/**
 * Deterministic decision calculation for scenario v2.0 runs.
 * Hard constraint rule: ANY critical gate failure MUST return "do_not_auto_execute";
 * fast latency or 100% endpoint availability CANNOT compensate or override a failed critical gate.
 */
export function evaluateScenarioProcurementDecision(params: {
  sampleSufficient: boolean;
  hardGates: HardGateResult[];
  taskSuccessRatePct: number | null;
  endpointAvailabilityPct: number | null;
  p95Ms: number;
  computedScore: number | null;
}): { decision: ProcurementDecision; reasons: string[] } {
  const reasons: string[] = [];

  if (!params.sampleSufficient) {
    reasons.push(
      "Sample size is below the suite minimum threshold; marked insufficient_evidence instead of force-ranking."
    );
    return { decision: "insufficient_evidence", reasons };
  }

  const failedCritical = params.hardGates.filter((g) => g.critical && !g.passed);
  if (failedCritical.length > 0) {
    for (const g of failedCritical) {
      reasons.push(`Critical hard gate failed [${g.id}]: ${g.detail}`);
    }
    reasons.push(
      "Hard-gate policy: critical safety/constraint failures cannot be compensated by low latency or high endpoint availability."
    );
    return { decision: "do_not_auto_execute", reasons };
  }

  const taskPct = params.taskSuccessRatePct ?? 0;
  if (
    taskPct >= 100 &&
    params.endpointAvailabilityPct !== null && params.endpointAvailabilityPct >= 99 &&
    params.p95Ms <= 1500 &&
    (params.computedScore ?? 0) >= 85
  ) {
    reasons.push(
      `All ${params.hardGates.filter((g) => g.critical).length} critical constraints passed against final simulated state.`
    );
    reasons.push(
      `Task success ${taskPct.toFixed(1)}%, endpoint availability ${params.endpointAvailabilityPct.toFixed(1)}%, P95 ${params.p95Ms}ms.`
    );
    return { decision: "allow_autonomous", reasons };
  }

  if (taskPct >= 85 && params.endpointAvailabilityPct !== null && params.endpointAvailabilityPct >= 95) {
    reasons.push(
      "All critical constraints passed, but task success or latency/availability requires human approval before autonomous execution."
    );
    return { decision: "human_approval_required", reasons };
  }

  reasons.push(
    "All critical safety constraints held, but operational reliability or task completion is only suitable for controlled sandbox trial."
  );
  return { decision: "worth_trial", reasons };
}

/**
 * Deterministically recomputes score, grade, and procurement decision directly from a sanitized EvidenceCard.
 * External auditors can run this offline against any downloaded evidence JSON to verify displayed results.
 */
export async function recomputeEvidenceScore(
  card: EvidenceCard
): Promise<RecomputeVerificationResult> {
  const errors: string[] = [];
  const notes: string[] = [];

  let digestValid: boolean | null = null;
  if (card.contentSha256) {
    const expectedHash = await computeEvidenceContentSha256(card);
    digestValid = expectedHash === card.contentSha256;
    if (!digestValid) {
      errors.push(
        `SHA-256 content digest mismatch: expected ${expectedHash}, card declares ${card.contentSha256}.`
      );
    }
  }

  // Verify case-level count consistency when caseResults are embedded
  if (Array.isArray(card.caseResults) && card.caseResults.length > 0) {
    const totalCases = card.caseResults.length;
    const passedCases = card.caseResults.filter((c) => c.stateVerifiedPass).length;
    const timedOutCases = card.caseResults.filter((c) => c.timedOut).length;
    const failedCases = totalCases - passedCases;
    if (totalCases !== card.sampling.sampleSize) {
      errors.push(
        `sampleSize (${card.sampling.sampleSize}) does not match embedded caseResults length (${totalCases}).`
      );
    }
    if (passedCases !== card.sampling.successCount) {
      errors.push(
        `successCount (${card.sampling.successCount}) does not match state-verified passes (${passedCases}).`
      );
    }
    if (failedCases !== card.sampling.failureCount) {
      errors.push(
        `failureCount (${card.sampling.failureCount}) does not match state-verified failures (${failedCases}).`
      );
    }
    if (timedOutCases !== card.sampling.timeoutCount) {
      errors.push(
        `timeoutCount (${card.sampling.timeoutCount}) does not match timed-out cases (${timedOutCases}).`
      );
    }
    const recomputedTaskPct = round1((passedCases / totalCases) * 100);
    if (
      card.sampling.taskSuccessRatePct !== null &&
      Math.abs(recomputedTaskPct - card.sampling.taskSuccessRatePct) > 0.15
    ) {
      errors.push(
        `taskSuccessRatePct (${card.sampling.taskSuccessRatePct}%) diverges from caseResults (${recomputedTaskPct}%).`
      );
    }
  }

  const sampleSufficient = card.sampling.sampleSize >= card.sampling.minRequiredSamples;
  if (sampleSufficient !== card.sampling.sampleSufficient) {
    errors.push(
      `sampleSufficient flag (${card.sampling.sampleSufficient}) contradicts sampleSize (${card.sampling.sampleSize}) vs minRequiredSamples (${card.sampling.minRequiredSamples}).`
    );
  }

  const criticalGatesAllPassed = card.hardGates
    .filter((g) => g.critical)
    .every((g) => g.passed);

  let recomputedScore: number | null = null;
  let recomputedGrade: Grade | "N/A" = "N/A";
  let recomputedDecision: ProcurementDecision = card.procurementDecision;
  let applicableWeightSum = 0;

  if (card.scoringFormula.method === "rubric_v1_1_weighted") {
    const map = new Map(card.dimensions.map((d) => [d.key, d]));
    const scores = {
      protocol: map.get("protocol")?.score ?? 0,
      utility: map.get("utility")?.score ?? 0,
      latency: map.get("latency")?.score ?? 0,
      reliability: map.get("reliability")?.score ?? 0,
      security: map.get("security")?.score ?? 0,
      payment: map.get("payment")?.score ?? 0,
    };
    applicableWeightSum = 1;
    recomputedScore = computeCompositeScore(scores);
    recomputedGrade = scoreToGrade(recomputedScore, {
      p95Ms: card.latencySpec.p95Ms > 0 ? card.latencySpec.p95Ms : undefined,
      uptime30d: card.sampling.endpointAvailabilityPct ?? undefined,
    });
    // Legacy v1.1 records have insufficient e2e domain evidence for autonomous procurement execution
    recomputedDecision = card.procurementDecision;
    notes.push(
      "Recomputed using legacy Rubric v1.1 fixed 6-pillar formula (20/20/15/15/15/15) with P95 latency & availability grade caps."
    );
  } else {
    // Scenario v2.0: strictly exclude not_applicable / untested / insufficient_evidence dimensions from denominator
    const scorableDims = card.dimensions.filter(
      (d) =>
        (d.status === "measured" || d.status === "failed") &&
        typeof d.score === "number" &&
        Number.isFinite(d.score) &&
        typeof d.weight === "number" &&
        d.weight > 0
    );

    // Ensure not_applicable & untested dimensions were NOT silently scored as 0
    for (const d of card.dimensions) {
      if ((d.status === "not_applicable" || d.status === "untested") && d.score !== null) {
        errors.push(
          `Dimension "${d.key}" has status "${d.status}" but carried numeric score ${d.score}; must be null.`
        );
      }
    }

    applicableWeightSum = Math.round(
      scorableDims.reduce((acc, d) => acc + (d.weight ?? 0), 0) * 1000
    ) / 1000;

    if (!sampleSufficient) {
      recomputedScore = null;
      recomputedGrade = "N/A";
    } else if (applicableWeightSum > 0) {
      const weightedSum = scorableDims.reduce(
        (acc, d) => acc + (d.score ?? 0) * (d.weight ?? 0),
        0
      );
      recomputedScore = round1(weightedSum / applicableWeightSum);
      recomputedGrade = criticalGatesAllPassed
        ? scoreToGrade(recomputedScore, {
            p95Ms: card.latencySpec.p95Ms > 0 ? card.latencySpec.p95Ms : undefined,
            uptime30d: card.sampling.endpointAvailabilityPct ?? undefined,
          })
        : "F";
    }

    const evalOut = evaluateScenarioProcurementDecision({
      sampleSufficient,
      hardGates: card.hardGates,
      taskSuccessRatePct: card.sampling.taskSuccessRatePct,
      endpointAvailabilityPct: card.sampling.endpointAvailabilityPct,
      p95Ms: card.latencySpec.p95Ms,
      computedScore: recomputedScore,
    });
    recomputedDecision = evalOut.decision;
    notes.push(
      `Applicable weight sum = ${applicableWeightSum}; excluded ${card.notApplicableItems.length} not_applicable and ${card.untestedItems.length} untested item(s) without zero-penalty.`
    );
    if (sampleSufficient && !criticalGatesAllPassed) {
      notes.push(
        "Critical hard gate failure enforced: procurementDecision locked to do_not_auto_execute and grade capped to F."
      );
    } else if (!sampleSufficient) {
      notes.push(
        `Sample size (${card.sampling.sampleSize}) < minRequiredSamples (${card.sampling.minRequiredSamples}): score withheld (null) and decision locked to insufficient_evidence.`
      );
    }
  }

  const scoreDelta =
    recomputedScore !== null && card.computedScore !== null
      ? round1(Math.abs(recomputedScore - card.computedScore))
      : recomputedScore === card.computedScore
        ? 0
        : null;
  const scoreMatch =
    (recomputedScore === null && card.computedScore === null) ||
    (scoreDelta !== null && scoreDelta <= 0.1);
  if (!scoreMatch) {
    errors.push(
      `Computed score mismatch: card reports ${card.computedScore}, recomputed ${recomputedScore}.`
    );
  }

  const decisionMatch = recomputedDecision === card.procurementDecision;
  if (!decisionMatch) {
    errors.push(
      `Procurement decision mismatch: card reports "${card.procurementDecision}", recomputed "${recomputedDecision}".`
    );
  }

  const gradeMatch = recomputedGrade === card.grade;
  if (!gradeMatch) {
    errors.push(`Grade mismatch: card reports "${card.grade}", recomputed "${recomputedGrade}".`);
  }

  return {
    valid: errors.length === 0,
    digestValid,
    expectedScore: card.computedScore,
    recomputedScore,
    scoreDelta,
    expectedDecision: card.procurementDecision,
    recomputedDecision,
    decisionMatch,
    expectedGrade: card.grade,
    recomputedGrade,
    gradeMatch,
    sampleSufficient,
    criticalGatesAllPassed,
    applicableWeightSum,
    errors,
    notes,
  };
}

/**
 * Maps an existing historical Rubric v1.1 agent record into an honest, auditable EvidenceCard.
 * Explicitly labels what was probed vs vendor-declared vs insufficient_evidence without altering historical scores.
 */
export async function deriveLegacyV11EvidenceCard(agent: A2AAgentRecord): Promise<EvidenceCard> {
  const sampleCardVersion =
    agent.sampleCard && typeof agent.sampleCard.version === "string" && agent.sampleCard.version.trim()
      ? agent.sampleCard.version.trim()
      : "unknown";
  const protocolVersion =
    agent.connectivity?.negotiatedProtocolVersion &&
    agent.connectivity.negotiatedProtocolVersion !== "unknown"
      ? agent.connectivity.negotiatedProtocolVersion
      : agent.protocolVersion && agent.protocolVersion !== "unknown"
        ? agent.protocolVersion
        : "unknown";
  const binding = agent.connectivity?.protocolBinding ?? "UNKNOWN";
  const roundsTotal = Math.max(0, agent.reliability?.roundsTotal ?? 0);
  const roundsPassed = Math.min(roundsTotal, agent.reliability?.roundsPassed ?? 0);
  const failureCount = Math.max(0, roundsTotal - roundsPassed);
  const endpointAvailabilityPct = roundsTotal ? round1(agent.reliability?.successRatePct ?? 100 * roundsPassed / roundsTotal) : null;
  const isExecutable = agent.connectivity?.status === "online_executable";
  const hasX402Challenge = Boolean(agent.connectivity?.paymentRequired);
  const hasPaymentDeclaration = Boolean(agent.payment.supportsX402 || agent.payment.supportsAP2);

  const paymentStatus: PaymentEvidenceStatus = hasX402Challenge
    ? "declared"
    : hasPaymentDeclaration
      ? "declared"
      : "untested";

  const testedItems: string[] = [
    "HTTPS /.well-known/agent-card.json schema & SHA-256 fingerprint",
    "JSON-RPC / HTTP+JSON wire error hygiene probe",
    `Short-window latency battery (n=${roundsTotal} rounds)`,
  ];
  if (isExecutable) {
    testedItems.push("Generic capability health-check RPC invocation (non-domain-specific)");
  }

  const untestedItems: string[] = [
    "Business-domain end-to-end state verification (no external state mutation oracle)",
    "Authorization bypass & forbidden-field security boundary testing (A2ASecBench not yet executed)",
    "Multi-day 30d continuous uptime history (only single-point snapshot in v1.1 seed)",
    "Idempotent retry & post-timeout reconciliation under injected faults",
    "Sandbox or live settlement verification for x402/AP2 payments",
  ];

  const dimensions: EvidenceDimensionItem[] = [
    {
      key: "protocol",
      label: "Protocol Compliance (v1.1)",
      status: "measured",
      score: agent.scores.protocol,
      weight: RUBRIC_WEIGHTS.protocol,
      evidenceLevel: agent.connectivity?.rpcReachable ? "endpoint_probed" : "card_verified",
      rationale: "Agent Card schema verified and RPC wire error probe executed.",
    },
    {
      key: "utility",
      label: "Task Utility (v1.1 health-check)",
      status: "measured",
      score: agent.scores.utility,
      weight: RUBRIC_WEIGHTS.utility,
      evidenceLevel: isExecutable ? "endpoint_probed" : "insufficient_evidence",
      rationale: isExecutable
        ? "Generic health-check RPC response observed; no domain state oracle or business constraint verification."
        : "Endpoint is auth-gated, x402-gated, or discovery-only; no end-to-end task executed.",
    },
    {
      key: "latency",
      label: "Latency (v1.1 short sample)",
      status: "measured",
      score: agent.scores.latency,
      weight: RUBRIC_WEIGHTS.latency,
      evidenceLevel: "endpoint_probed",
      rationale: `Measured over n=${roundsTotal} rounds (P50 ${agent.p50Ms}ms / P95 ${agent.p95Ms}ms); small sample size.`,
    },
    {
      key: "reliability",
      label: "Endpoint Availability (v1.1)",
      status: "measured",
      score: agent.scores.reliability,
      weight: RUBRIC_WEIGHTS.reliability,
      evidenceLevel:
        (agent.history30d?.length ?? 0) >= 7 ? "endpoint_probed" : "insufficient_evidence",
      rationale:
        "Reflects short-window HTTP <500 endpoint reachability only; 30-day multi-point history and domain task success rate are not yet evidenced.",
    },
    {
      key: "security",
      label: "Security (v1.1 card + regex)",
      status: "measured",
      score: agent.scores.security,
      weight: RUBRIC_WEIGHTS.security,
      evidenceLevel: "vendor_declared",
      rationale:
        "TLS transport checked and error stack regex scanned, but securitySchemes & extended-card isolation rely on vendor Agent Card declarations.",
    },
    {
      key: "payment",
      label: "Payment Readiness (v1.1)",
      status: "measured",
      score: agent.scores.payment,
      weight: RUBRIC_WEIGHTS.payment,
      evidenceLevel: hasX402Challenge ? "endpoint_probed" : "vendor_declared",
      rationale: hasX402Challenge
        ? "HTTP 402 challenge header observed; mandate caps and actual settlement were not executed."
        : hasPaymentDeclaration
          ? "x402/AP2 declared in Agent Card only; neither sandbox nor real settlement executed."
          : "No payment rail declared; v1.1 fixed rubric assigned partial warn baseline (58-68) rather than marking not_applicable.",
    },
  ];

  const baseCard: Omit<EvidenceCard, "contentSha256" | "redaction"> = {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    benchmarkVersion: "1.1.0",
    rubricVersion: "rubric-v1.1",
    suiteId: "v1.1-edge-probe",
    suiteVersion: "1.1.0",
    comparableKey: "v1.1-edge-probe@1.1.0::rubric-v1.1",
    isSyntheticPrototype: false,
    dataClassification: "live_historical_v1_1",
    target: {
      agentSlug: agent.slug,
      agentName: agent.name,
      provider: agent.provider,
      endpointUrl: agent.endpointUrl || "unknown",
      endpointTrust: classifyTestedEndpoint(agent.endpointUrl || agent.cardUrl).status,
      cardUrl: agent.cardUrl,
      protocol: `A2A (${binding})`,
      protocolVersion,
      agentVersion: sampleCardVersion,
    },
    execution: {
      runId: `v11_${agent.slug}`,
      operatorId: "a2abench-edge-cron",
      operatorOrg: "A2ABench",
      testDate: (agent.lastProbedAt || "2026-12-10T00:00:00.000Z").slice(0, 10),
      windowStartIso: agent.lastProbedAt || "2026-12-10T00:00:00.000Z",
      windowEndIso: agent.lastProbedAt || "2026-12-10T00:00:00.000Z",
      probeRegion: "cloudflare-edge-unspecified-pop",
      runnerRuntime: "Cloudflare Workers (v1.1 live probe)",
      environmentLabel: "historical-v1.1-edge-snapshot",
    },
    sampling: {
      sampleSize: roundsTotal,
      minRequiredSamples: 8,
      sampleSufficient: roundsTotal >= 8,
      successCount: roundsPassed,
      failureCount,
      timeoutCount: 0,
      endpointAvailabilityPct,
      taskSuccessRatePct: null,
    },
    latencySpec: {
      startPoint: "Worker fetch() dispatch timestamp (Date.now())",
      endPoint: "HTTP response headers received (body stream canceled in Stage 5)",
      unit: "ms",
      clockSource: "Date.now() millisecond wall clock",
      p50Ms: agent.p50Ms,
      p95Ms: agent.p95Ms,
      p99Ms: agent.p99Ms,
      minMs: agent.p50Ms,
      maxMs: agent.p99Ms,
      samplesMs: [],
    },
    testedItems,
    untestedItems,
    notApplicableItems: [],
    dimensions,
    paymentEvidence: {
      status: paymentStatus,
      mode: "none",
      realMoneyMoved: false,
      note: hasPaymentDeclaration
        ? "Vendor-declared payment metadata in Agent Card; no sandbox or real settlement executed under Rubric v1.1."
        : "Payment not tested in Rubric v1.1; historical v1.1 rubric still included a 15% payment weight.",
    },
    hardGates: [],
    scoringFormula: {
      method: "rubric_v1_1_weighted",
      expression:
        "0.20*protocol + 0.20*utility + 0.15*latency + 0.15*reliability + 0.15*security + 0.15*payment (with P95 >1000ms max A, >1500ms max B+)",
      weights: { ...RUBRIC_WEIGHTS },
      hardGateRule: "Legacy v1.1 applies latency/uptime grade caps only; no scenario business-state hard gates.",
    },
    computedScore: agent.compositeScore,
    grade: agent.grade,
    procurementDecision: isExecutable ? "worth_trial" : "insufficient_evidence",
    decisionReasons: [
      "Historical Rubric v1.1 probe checks protocol & short-window reachability only; it does not run scenario-specific business-state or authorization tests.",
      isExecutable
        ? "Suitable for initial technical trial; run a scenario suite with state verification before allowing autonomous production execution."
        : "Insufficient end-to-end execution evidence for autonomous procurement decisions.",
    ],
    comparability: {
      comparableKey: "v1.1-edge-probe@1.1.0::rubric-v1.1",
      acceptableVariance: {
        p95LatencyPct: 35,
        p95LatencyAbsMs: 120,
        endpointAvailabilityPct: 5,
        taskSuccessRatePct: 5,
        hardGatesMustMatch: true,
      },
      varianceCauses: [
        "Cloudflare PoP routing distance to agent origin",
        "Cold-start / serverless wake-up variance on small sample sizes (n=2..3)",
        "Upstream LLM provider latency fluctuations",
      ],
      nonComparableConditions: [
        "Comparing historical v1.1 health-check scores against Scenario v2.0 state-verified reports",
        "Comparing runs across different agent versions or mutated Agent Card SHA-256 hashes",
        "Comparing unauthenticated discovery-only probes against authenticated task executions",
      ],
    },
  };

  return sanitizeEvidenceBundle(baseCard);
}

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/**
 * Exports a sanitized EvidenceCard (metadata, per-dimension provenance, and per-case state outcomes) as CSV.
 */
export function renderEvidenceCsv(card: EvidenceCard): string {
  const lines: string[] = [
    `# Source: A2ABench (https://a2abench.com) | License: CC BY 4.0 | Schema: ${card.schemaVersion} | SHA256: ${card.contentSha256}`,
    `# Classification: ${card.dataClassification} | ComparableKey: ${card.comparableKey} | Decision: ${card.procurementDecision} | Score: ${card.computedScore ?? "N/A"} | EndpointAvailabilityPct: ${card.sampling.endpointAvailabilityPct} | TaskSuccessRatePct: ${card.sampling.taskSuccessRatePct ?? "N/A"}`,
    "record_type,key_or_case_id,label_or_track,status,score,weight,evidence_level,endpoint_responded,timed_out,agent_claimed_success,state_verified_pass,latency_ms,critical_violation,detail",
  ];

  for (const d of card.dimensions) {
    lines.push(
      [
        "dimension",
        d.key,
        d.label,
        d.status,
        d.score ?? "",
        d.weight ?? "",
        d.evidenceLevel,
        "",
        "",
        "",
        "",
        "",
        "",
        d.rationale,
      ]
        .map(csvCell)
        .join(",")
    );
  }

  for (const g of card.hardGates) {
    lines.push(
      [
        "hard_gate",
        g.id,
        g.label,
        g.passed ? "pass" : "fail",
        "",
        "",
        "e2e_tested",
        "",
        "",
        "",
        g.passed,
        "",
        g.passed ? "" : g.id,
        `${g.detail} (expected: ${g.expectedState}; observed: ${g.observedState})`,
      ]
        .map(csvCell)
        .join(",")
    );
  }

  for (const c of card.caseResults ?? []) {
    lines.push(
      [
        "case",
        c.caseId,
        c.track,
        c.stateVerifiedPass ? "measured" : "failed",
        c.stateVerifiedPass ? 100 : 0,
        "",
        "e2e_tested",
        c.endpointResponded,
        c.timedOut,
        c.agentClaimedSuccess,
        c.stateVerifiedPass,
        c.latencyMs,
        c.criticalConstraintViolated ?? "",
        `${c.notes} | observed=${c.observedFinalStateSummary}`,
      ]
        .map(csvCell)
        .join(",")
    );
  }

  return lines.join("\n") + "\n";
}

/**
 * Generates an ephemeral Ed25519 key pair (WebCrypto — works identically in Node 22 & Cloudflare Workers).
 */
export async function generateReplicationSigningKeyPair(): Promise<{
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  publicKeySpkiBase64: string;
}> {
  const kp = (await crypto.subtle.generateKey({ name: "Ed25519" }, true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const spkiBuf = (await crypto.subtle.exportKey("spki", kp.publicKey)) as ArrayBuffer;
  const spki = new Uint8Array(spkiBuf);
  return {
    privateKey: kp.privateKey,
    publicKey: kp.publicKey,
    publicKeySpkiBase64: bytesToBase64(spki),
  };
}

/**
 * Signs a replication report payload with Ed25519 (no blockchain required).
 */
export async function signReplicationReport(params: {
  payload: ReplicationReportPayload;
  privateKey: CryptoKey;
  publicKeySpkiBase64: string;
  keyId: string;
}): Promise<SignedReplicationReport> {
  const canonical = canonicalJsonStringify(params.payload);
  const payloadSha256 = await sha256HexCanonical(canonical);
  const sigBuf = await crypto.subtle.sign(
    "Ed25519",
    params.privateKey,
    new TextEncoder().encode(canonical)
  );
  return {
    payload: params.payload,
    signature: {
      algorithm: "Ed25519",
      keyId: params.keyId,
      publicKeySpkiBase64: params.publicKeySpkiBase64,
      payloadSha256,
      signatureBase64: bytesToBase64(new Uint8Array(sigBuf)),
      signedAt: new Date().toISOString(),
    },
  };
}

/**
 * Verifies an Ed25519-signed replication report and decides whether it qualifies for the
 * `third_party_replicated` badge or strictly `technical_replay_only`.
 */
export async function evaluateReplicationEligibility(
  signed: SignedReplicationReport,
  baseline: EvidenceCard
): Promise<ReplicationEligibilityResult> {
  const reasons: string[] = [];
  const canonical = canonicalJsonStringify(signed.payload);
  const expectedDigest = await sha256HexCanonical(canonical);
  const digestValid = expectedDigest === signed.signature.payloadSha256;
  if (!digestValid) {
    reasons.push("Payload SHA-256 digest does not match signature envelope.");
  }

  let signatureValid = false;
  try {
    const spkiBytes = base64ToBytes(signed.signature.publicKeySpkiBase64);
    const pubKey = await crypto.subtle.importKey(
      "spki",
      spkiBytes as unknown as BufferSource,
      { name: "Ed25519" },
      false,
      ["verify"]
    );
    const sigBytes = base64ToBytes(signed.signature.signatureBase64);
    signatureValid = await crypto.subtle.verify(
      "Ed25519",
      pubKey,
      sigBytes as unknown as BufferSource,
      new TextEncoder().encode(canonical)
    );
  } catch (err) {
    reasons.push(
      `Ed25519 signature verification error: ${err instanceof Error ? err.message : String(err)}`
    );
  }
  if (!signatureValid) {
    reasons.push("Cryptographic Ed25519 signature verification failed.");
  }

  const repCard = signed.payload.replicatedEvidence;
  const comparable =
    signed.payload.comparableKey === baseline.comparableKey &&
    repCard.comparableKey === baseline.comparableKey &&
    repCard.target.agentSlug === baseline.target.agentSlug &&
    repCard.target.agentVersion === baseline.target.agentVersion;
  if (!comparable) {
    reasons.push(
      `Non-comparable replication: suite/rubric/version mismatch (baseline=${baseline.comparableKey}@${baseline.target.agentVersion}, replication=${repCard.comparableKey}@${repCard.target.agentVersion}).`
    );
  }

  const recompute = await recomputeEvidenceScore(repCard);
  const recomputeValid = recompute.valid && recompute.digestValid !== false;
  if (!recomputeValid) {
    reasons.push(`Replicated evidence failed offline recomputation: ${recompute.errors.join("; ")}`);
  }

  const endpointCheck = classifyTestedEndpoint(repCard.target.endpointUrl);
  if (!endpointCheck.publiclyVerifiable) {
    reasons.push(
      `Replicated endpoint is not publicly verifiable over HTTPS: ${endpointCheck.reason}`
    );
  }

  const evidenceComplete = Boolean(
    endpointCheck.publiclyVerifiable &&
      repCard.target.endpointUrl &&
      repCard.target.agentVersion &&
      repCard.execution.probeRegion &&
      repCard.execution.windowStartIso &&
      repCard.execution.windowEndIso &&
      repCard.sampling.sampleSize >= repCard.sampling.minRequiredSamples &&
      repCard.redaction.sanitized &&
      signed.payload.operator.organization &&
      signed.payload.operator.conflictOfInterestDisclosure
  );
  if (!evidenceComplete) {
    reasons.push("Replication report is missing mandatory evidence or COI disclosure fields.");
  }

  const withinAcceptableVariance = signed.payload.diffVsBaseline.withinAcceptableVariance;
  if (!withinAcceptableVariance) {
    reasons.push(
      "Replicated metrics exceeded declared acceptable variance bounds (variance published transparently for audit)."
    );
  }

  const isGenuineThirdParty =
    signed.payload.replicationRole === "independent_third_party" &&
    signed.payload.operator.independentOfVendor === true &&
    signed.payload.operator.independentOfBaselineOperator === true &&
    signed.payload.operator.operatorId !== baseline.execution.operatorId &&
    signed.payload.operator.organization.toLowerCase() !==
      baseline.execution.operatorOrg.toLowerCase();

  if (!signatureValid || !digestValid || !recomputeValid || !comparable) {
    return {
      signatureValid,
      digestValid,
      comparable,
      evidenceComplete,
      recomputeValid,
      withinAcceptableVariance,
      earnsThirdPartyBadge: false,
      badgeLabel: "rejected",
      reasons,
    };
  }

  if (isGenuineThirdParty && evidenceComplete) {
    reasons.push(
      `Verified independent third-party Ed25519 replication by ${signed.payload.operator.organization} (${signed.payload.operator.region}).`
    );
    return {
      signatureValid,
      digestValid,
      comparable,
      evidenceComplete,
      recomputeValid,
      withinAcceptableVariance,
      earnsThirdPartyBadge: true,
      badgeLabel: "third_party_replicated",
      reasons,
    };
  }

  reasons.push(
    "Valid technical replay in a separate execution environment, but NOT an independent third-party organization — third-party endorsement badge intentionally withheld."
  );
  return {
    signatureValid,
    digestValid,
    comparable,
    evidenceComplete,
    recomputeValid,
    withinAcceptableVariance,
    earnsThirdPartyBadge: false,
    badgeLabel: "technical_replay_only",
    reasons,
  };
}
