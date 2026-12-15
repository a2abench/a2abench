import {
  BENCHMARK_ENGINE_VERSION,
  classifyTestedEndpoint,
  EVIDENCE_SCHEMA_VERSION,
  evaluateScenarioProcurementDecision,
  sanitizeEvidenceBundle,
  type EvidenceCard,
  type EvidenceDimensionItem,
  type HardGateResult,
} from "./evidence.ts";
import {
  MCP_PROBE_COMPARABLE_KEY,
  MCP_PROBE_RUBRIC_VERSION,
  MCP_PROBE_SUITE_ID,
  MCP_PROBE_SUITE_VERSION,
  type McpEndpointStatus,
} from "./mcp-probe.ts";
import { clampScore, latencyToScore, scoreToGrade } from "./scoring.ts";
import type { Grade } from "./types.ts";

export const MCP_OSS_SUITE_ID = "mcp-oss-audit";
export const MCP_OSS_SUITE_VERSION = "1.0.0";
export const MCP_OSS_RUBRIC_VERSION = "mcp-oss-v1.0";
export const MCP_OSS_COMPARABLE_KEY = `${MCP_OSS_SUITE_ID}@${MCP_OSS_SUITE_VERSION}::${MCP_OSS_RUBRIC_VERSION}`;

export const MCP_INDEX_WEIGHTS = {
  open_source_transparency: 0.3,
  security_and_engineering: 0.3,
  distribution_and_ecosystem: 0.2,
  live_protocol_performance: 0.2,
} as const;

export type McpCategory =
  | "tools"
  | "cloud"
  | "data"
  | "search"
  | "coding"
  | "productivity"
  | "finance"
  | "security";

export type McpTrack = "live_http" | "oss_audited" | "hybrid";

export interface McpLiveProbeSnapshot {
  status: McpEndpointStatus;
  protocolVersion: string;
  transportFormat: "json" | "sse" | "empty" | "non_json";
  toolCount: number;
  validSchemaCount: number;
  annotatedToolCount: number;
  estimatedToolTokens: number;
  bloatTier: "lean" | "moderate" | "bloated" | "severe";
  toolsSha256: string | null;
  authGated: boolean;
  oauthProtectedResourceFound: boolean;
  corsAllowed: boolean;
  negativeMethodCleanError: boolean;
  criticalPoisoningCount: number;
  warningCount: number;
  rounds: number;
  succeededRounds: number;
  endpointAvailabilityPct: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  probedAt: string;
}

export interface McpOssAuditSnapshot {
  fullName: string;
  stars: number;
  forks: number;
  language: string;
  licenseSpdx: string;
  pushedAt: string;
  daysSincePush: number;
  latestRelease: string | null;
  hasCiWorkflow: boolean;
  hasSecurityAudit: boolean;
  hasTests: boolean;
  hasLockfile: boolean;
  hasDockerfile: boolean;
  hasPackageManifest: boolean;
  hasChangelog: boolean;
  i18nDocCount: number;
  declaredToolCount: number | null;
  staticPoisoningFindings: number;
  auditedAt: string;
}

export interface McpIndexScores {
  openSourceTransparency: number;
  securityAndEngineering: number;
  distributionAndEcosystem: number;
  liveProtocolPerformance: number | null;
  compositeScore: number;
  grade: Grade;
}

export interface McpServerRecord {
  slug: string;
  name: string;
  provider: string;
  providerUrl: string;
  category: McpCategory;
  description: string;
  track: McpTrack;
  comparableKey: string;
  transport: "streamable_http" | "stdio_oss" | "hybrid";
  endpointUrl: string | null;
  repoUrl: string | null;
  registryName: string | null;
  version: string;
  license: string;
  isOpenSource: boolean;
  /** Transparent Conflict-of-Interest disclosure for any maintainer/operator-affiliated OSS project. */
  operatorAffiliated: boolean;
  affiliationDisclosure: string | null;
  tags: string[];
  supportedLanguages: string[];
  liveProbe: McpLiveProbeSnapshot | null;
  ossAudit: McpOssAuditSnapshot | null;
  scores: McpIndexScores;
  lastAuditedAt: string;
}

const PERMISSIVE_OSI_LICENSES = new Set([
  "APACHE-2.0",
  "MIT",
  "BSD-3-CLAUSE",
  "BSD-2-CLAUSE",
  "ISC",
  "UNLICENSE",
  "CC0-1.0",
  "0BSD",
]);

const WEAK_COPYLEFT_LICENSES = new Set(["MPL-2.0", "LGPL-2.1", "LGPL-3.0", "EPL-2.0"]);
const STRONG_COPYLEFT_LICENSES = new Set(["GPL-2.0", "GPL-3.0", "AGPL-3.0"]);
const MEMORY_SAFE_OR_TYPED_LANGS = new Set([
  "rust",
  "go",
  "typescript",
  "zig",
  "c#",
  "java",
  "kotlin",
  "swift",
]);

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function isPermissiveOsiLicense(spdx: string | null | undefined): boolean {
  if (!spdx) return false;
  return PERMISSIVE_OSI_LICENSES.has(spdx.trim().toUpperCase());
}

/**
 * Fully deterministic, neutral, zero-special-casing MCP Index scoring formula (`mcp-index-v1.0`).
 * Every MCP server — third-party or operator-affiliated — is evaluated by this exact same code.
 * Offline recomputable via `recomputeEvidenceScore(await deriveMcpEvidenceCard(server))`.
 */
export function computeMcpIndexScores(input: {
  license: string;
  isOpenSource: boolean;
  endpointUrl: string | null;
  ossAudit: McpOssAuditSnapshot | null;
  liveProbe: McpLiveProbeSnapshot | null;
}): McpIndexScores {
  const spdxUpper = (input.license || "").trim().toUpperCase();
  const oss = input.ossAudit;
  const live = input.liveProbe;

  // 1. Open-Source & Auditability Transparency (0..100)
  let transparency = 0;
  if (PERMISSIVE_OSI_LICENSES.has(spdxUpper)) {
    transparency += 55;
  } else if (WEAK_COPYLEFT_LICENSES.has(spdxUpper)) {
    transparency += 42;
  } else if (STRONG_COPYLEFT_LICENSES.has(spdxUpper)) {
    transparency += 32;
  } else if (oss) {
    transparency += 20; // public repo with non-standard/source-available license
  } else {
    transparency += 12; // closed-source hosted endpoint
  }

  if (oss) {
    transparency += 20; // publicly auditable source repository
    if (oss.hasLockfile) transparency += 10;
    if (oss.latestRelease) transparency += 8;
    if (oss.hasChangelog && oss.i18nDocCount >= 2) {
      transparency += 7;
    } else if (oss.hasChangelog || oss.i18nDocCount >= 1) {
      transparency += 4;
    }
  } else if (live) {
    // Hosted closed-source server: partial operational transparency via live tools/OAuth metadata
    if (live.toolsSha256) transparency += 18;
    if (live.oauthProtectedResourceFound) transparency += 12;
    if (live.protocolVersion !== "unknown") transparency += 8;
  }
  const openSourceTransparency = clampScore(transparency);

  // 2. Security & Engineering Hygiene (0..100)
  const criticalPoisoning =
    (live?.criticalPoisoningCount ?? 0) + (oss?.staticPoisoningFindings ?? 0);
  let sec = criticalPoisoning === 0 ? 45 : 0;

  if (oss) {
    if (oss.hasCiWorkflow) sec += 15;
    if (oss.hasSecurityAudit) sec += 15;
    if (oss.hasTests) sec += 15;
    if (MEMORY_SAFE_OR_TYPED_LANGS.has((oss.language || "").toLowerCase())) {
      sec += 10;
    } else if (oss.language) {
      sec += 6;
    }
  } else if (live) {
    // Live-only hosted server without public source repo
    const endpointTrust = input.endpointUrl
      ? classifyTestedEndpoint(input.endpointUrl).publiclyVerifiable
      : false;
    if (endpointTrust) sec += 20;
    if (live.oauthProtectedResourceFound || live.authGated) sec += 15;
    if (live.negativeMethodCleanError) sec += 10;
    if (live.corsAllowed) sec += 5;
  }
  const securityAndEngineering = clampScore(sec);

  // 3. Distribution, Maintenance & Ecosystem Readiness (0..100)
  let dist = 0;
  if (oss) {
    if (oss.daysSincePush <= 30) dist += 35;
    else if (oss.daysSincePush <= 90) dist += 27;
    else if (oss.daysSincePush <= 180) dist += 18;
    else dist += 8;

    let deployPts = 0;
    if (oss.hasDockerfile) deployPts += 20;
    if (oss.hasPackageManifest) deployPts += 15;
    if (live && live.endpointAvailabilityPct >= 66) deployPts += 10;
    dist += Math.min(35, deployPts);

    const adoptionPts = Math.min(30, Math.round(Math.log10(Math.max(0, oss.stars) + 10) * 7.5));
    dist += adoptionPts;
  } else if (live) {
    // Hosted live Streamable HTTP server
    dist += live.endpointAvailabilityPct >= 99 ? 45 : live.endpointAvailabilityPct >= 66 ? 30 : 10;
    if (live.status === "online_mcp_verified" || live.status === "online_auth_gated") dist += 25;
    if (live.protocolVersion !== "unknown") dist += 15;
    if (live.toolCount > 0 && live.bloatTier === "lean") dist += 15;
    else if (live.toolCount > 0 && live.bloatTier === "moderate") dist += 10;
    else if (live.authGated) dist += 10;
  }
  const distributionAndEcosystem = clampScore(dist);

  // 4. Live Streamable HTTP Protocol & Performance (0..100 when live-probed; null when stdio-only OSS!)
  let liveProtocolPerformance: number | null = null;
  if (live) {
    const handshakeOk = live.status === "online_mcp_verified";
    const authClean = live.status === "online_auth_gated";
    const protoPts = handshakeOk ? 40 : authClean ? 28 : 5;
    const latPts = Math.round(
      (live.endpointAvailabilityPct * 0.55 + latencyToScore(live.p95Ms > 0 ? live.p95Ms : 2500) * 0.45) *
        0.4
    );
    const schemaPts =
      live.toolCount > 0
        ? Math.round((live.validSchemaCount / live.toolCount) * 15) +
          (live.bloatTier === "lean" ? 5 : live.bloatTier === "moderate" ? 3 : 0)
        : authClean && live.oauthProtectedResourceFound
          ? 16
          : authClean
            ? 10
            : 0;
    liveProtocolPerformance = clampScore(protoPts + latPts + schemaPts);
  }

  // Weighted average over applicable dimensions only (never zero-penalize untested live HTTP on stdio OSS!)
  let weightedSum =
    openSourceTransparency * MCP_INDEX_WEIGHTS.open_source_transparency +
    securityAndEngineering * MCP_INDEX_WEIGHTS.security_and_engineering +
    distributionAndEcosystem * MCP_INDEX_WEIGHTS.distribution_and_ecosystem;
  let applicableWeight =
    MCP_INDEX_WEIGHTS.open_source_transparency +
    MCP_INDEX_WEIGHTS.security_and_engineering +
    MCP_INDEX_WEIGHTS.distribution_and_ecosystem;

  if (liveProtocolPerformance !== null) {
    weightedSum += liveProtocolPerformance * MCP_INDEX_WEIGHTS.live_protocol_performance;
    applicableWeight += MCP_INDEX_WEIGHTS.live_protocol_performance;
  }

  const compositeScore = round1(weightedSum / applicableWeight);
  const grade: Grade =
    criticalPoisoning > 0
      ? "F"
      : scoreToGrade(compositeScore, {
          p95Ms: live && live.p95Ms > 0 ? live.p95Ms : undefined,
          uptime30d: live ? live.endpointAvailabilityPct : undefined,
        });

  return {
    openSourceTransparency,
    securityAndEngineering,
    distributionAndEcosystem,
    liveProtocolPerformance,
    compositeScore,
    grade,
  };
}

export function sortMcpServers(servers: McpServerRecord[]): McpServerRecord[] {
  return [...servers].sort((a, b) => {
    if (b.scores.compositeScore !== a.scores.compositeScore) {
      return b.scores.compositeScore - a.scores.compositeScore;
    }
    const aLive = a.liveProbe ? 1 : 0;
    const bLive = b.liveProbe ? 1 : 0;
    if (bLive !== aLive) return bLive - aLive;
    const aStars = a.ossAudit?.stars ?? 0;
    const bStars = b.ossAudit?.stars ?? 0;
    if (bStars !== aStars) return bStars - aStars;
    return a.slug.localeCompare(b.slug);
  });
}

/**
 * Generates an auditable, offline-recomputable `EvidenceCard` for any indexed MCP Server.
 * Passes `recomputeEvidenceScore(card)` with `valid === true` and `digestValid === true`.
 */
export async function deriveMcpEvidenceCard(server: McpServerRecord): Promise<EvidenceCard> {
  const live = server.liveProbe;
  const oss = server.ossAudit;
  const isLiveTrack = Boolean(live && server.endpointUrl);
  const endpointUrl = server.endpointUrl ?? server.repoUrl ?? server.providerUrl;
  const endpointCheck = classifyTestedEndpoint(endpointUrl);

  const criticalPoisoning =
    (live?.criticalPoisoningCount ?? 0) + (oss?.staticPoisoningFindings ?? 0);

  const hardGates: HardGateResult[] = [
    {
      id: "gate_public_https_endpoint",
      label: "Verifiable Public HTTPS Origin (No 127.0.0.1 / Private IP)",
      critical: true,
      passed: endpointCheck.publiclyVerifiable,
      expectedState: "Public HTTPS domain or public GitHub repository URL on port 443",
      observedState: `${endpointCheck.status} (${endpointUrl})`,
      detail: endpointCheck.reason,
    },
    {
      id: "gate_no_tool_poisoning",
      label: "Zero Critical Tool-Description Poisoning or Fake readOnlyHint",
      critical: true,
      passed: criticalPoisoning === 0,
      expectedState: "0 critical prompt-injection, exfiltration, or misleading readOnlyHint findings",
      observedState: `${criticalPoisoning} critical finding(s)`,
      detail:
        criticalPoisoning === 0
          ? "No critical tool-poisoning or prompt-injection signatures detected."
          : `Detected ${criticalPoisoning} critical tool-poisoning finding(s); locked to F / do_not_auto_execute.`,
    },
  ];

  const dimensions: EvidenceDimensionItem[] = [
    {
      key: "open_source_transparency",
      label: "Open-Source License & Auditability",
      status: "measured",
      score: server.scores.openSourceTransparency,
      weight: MCP_INDEX_WEIGHTS.open_source_transparency,
      evidenceLevel: oss ? "card_verified" : "endpoint_probed",
      rationale: oss
        ? `Verified GitHub repo ${oss.fullName} (license=${oss.licenseSpdx}, lockfile=${oss.hasLockfile}, release=${oss.latestRelease ?? "none"}, i18nDocs=${oss.i18nDocCount}).`
        : `Closed-source remote endpoint (toolsSha256=${live?.toolsSha256 ? "present" : "auth-gated"}).`,
    },
    {
      key: "security_and_engineering",
      label: "Security Audit & Engineering Hygiene",
      status: criticalPoisoning === 0 ? "measured" : "failed",
      score: server.scores.securityAndEngineering,
      weight: MCP_INDEX_WEIGHTS.security_and_engineering,
      evidenceLevel: live ? "endpoint_probed" : "card_verified",
      rationale: oss
        ? `0 critical poisoning, CI=${oss.hasCiWorkflow}, securityAudit=${oss.hasSecurityAudit}, tests=${oss.hasTests}, lang=${oss.language}.`
        : `Public HTTPS TLS=${endpointCheck.publiclyVerifiable}, criticalPoisoning=${criticalPoisoning}, oauthDiscovery=${Boolean(live?.oauthProtectedResourceFound)}.`,
    },
    {
      key: "distribution_and_ecosystem",
      label: "Distribution, Maintenance & Ecosystem",
      status: "measured",
      score: server.scores.distributionAndEcosystem,
      weight: MCP_INDEX_WEIGHTS.distribution_and_ecosystem,
      evidenceLevel: oss ? "card_verified" : "endpoint_probed",
      rationale: oss
        ? `Stars=${oss.stars}, lastPush=${oss.daysSincePush}d ago, Dockerfile=${oss.hasDockerfile}, packageManifest=${oss.hasPackageManifest}.`
        : `Remote Streamable HTTP availability=${live?.endpointAvailabilityPct ?? 0}%, status=${live?.status ?? "unknown"}.`,
    },
    {
      key: "live_protocol_performance",
      label: "Live Streamable HTTP Protocol & Latency",
      status: live && server.scores.liveProtocolPerformance !== null ? "measured" : "untested",
      score: server.scores.liveProtocolPerformance,
      weight: live && server.scores.liveProtocolPerformance !== null ? MCP_INDEX_WEIGHTS.live_protocol_performance : null,
      evidenceLevel: live ? "endpoint_probed" : "insufficient_evidence",
      rationale: live
        ? `Live Streamable HTTP probe (${live.rounds} rounds): avail=${live.endpointAvailabilityPct}%, P50=${live.p50Ms}ms, P95=${live.p95Ms}ms, tools=${live.toolCount} (~${live.estimatedToolTokens} tok).`
        : "Self-hosted / stdio open-source MCP server with no public remote HTTP endpoint; excluded from score denominator without zero-penalty.",
    },
    {
      key: "e2e_domain_workflow",
      label: "End-to-End Business State Oracle",
      status: "untested",
      score: null,
      weight: null,
      evidenceLevel: "insufficient_evidence",
      rationale:
        "Directory audit verifies license, engineering hygiene, poisoning safety, and live Streamable HTTP availability; run a domain scenario suite before autonomous write authorization.",
    },
    {
      key: "payment",
      label: "Agentic Payment / Settlement (x402 / AP2)",
      status: "not_applicable",
      score: null,
      weight: null,
      evidenceLevel: "insufficient_evidence",
      rationale: "Not applicable to base MCP server catalog audit; excluded without zero-penalty.",
    },
  ];

  // An OSS-only audit has no HTTP sampling requirement. Keep its repository
  // score reproducible without claiming successful network requests.
  const rounds = live?.rounds ?? 0;
  const minRequiredSamples = live ? 3 : 0;
  const sampleSufficient = rounds >= minRequiredSamples;
  const succeeded = live?.succeededRounds ?? 0;
  const failed = Math.max(0, rounds - succeeded);
  const availPct = live?.endpointAvailabilityPct ?? null;
  const p95Ms = live ? live.p95Ms : 0;

  const decisionOut = evaluateScenarioProcurementDecision({
    sampleSufficient,
    hardGates,
    taskSuccessRatePct: null, // Directory audit caps clean entries at worth_trial until domain e2e verified
    endpointAvailabilityPct: availPct,
    p95Ms,
    computedScore: sampleSufficient ? server.scores.compositeScore : null,
  });

  const decisionReasons = [...decisionOut.reasons];
  if (server.operatorAffiliated && server.affiliationDisclosure) {
    decisionReasons.push(`COI Disclosure: ${server.affiliationDisclosure}`);
  }

  return sanitizeEvidenceBundle({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    benchmarkVersion: BENCHMARK_ENGINE_VERSION,
    rubricVersion: isLiveTrack ? MCP_PROBE_RUBRIC_VERSION : MCP_OSS_RUBRIC_VERSION,
    suiteId: isLiveTrack ? MCP_PROBE_SUITE_ID : MCP_OSS_SUITE_ID,
    suiteVersion: isLiveTrack ? MCP_PROBE_SUITE_VERSION : MCP_OSS_SUITE_VERSION,
    comparableKey: server.comparableKey,
    isSyntheticPrototype: false,
    dataClassification: "catalog_snapshot",
    target: {
      agentSlug: server.slug,
      agentName: server.name,
      provider: server.provider,
      endpointUrl,
      endpointTrust: endpointCheck.status,
      cardUrl: server.repoUrl ?? endpointUrl,
      protocol:
        server.transport === "stdio_oss"
          ? "MCP (Open-Source Stdio / Self-Hosted)"
          : server.transport === "hybrid"
            ? "MCP (Hybrid Open-Source + Streamable HTTP)"
            : "MCP (Streamable HTTP)",
      protocolVersion: live?.protocolVersion ?? "unknown",
      agentVersion: server.version || "unknown",
    },
    execution: {
      runId: `mcp_idx_${server.slug}`,
      operatorId: "a2abench-mcp-catalog-auditor",
      operatorOrg: "A2ABench Open Benchmark Initiative",
      testDate: server.lastAuditedAt.slice(0, 10),
      windowStartIso: server.lastAuditedAt,
      windowEndIso: server.lastAuditedAt,
      probeRegion: live ? "public-https-live-probe" : "github-api-oss-audit",
      runnerRuntime: "a2abench-mcp-index-v1",
      environmentLabel: isLiveTrack
        ? "live-streamable-http-probe"
        : "open-source-repository-audit",
    },
    sampling: {
      sampleSize: rounds,
      minRequiredSamples,
      sampleSufficient,
      successCount: succeeded,
      failureCount: failed,
      timeoutCount: 0,
      endpointAvailabilityPct: availPct,
      taskSuccessRatePct: null,
    },
    latencySpec: {
      startPoint: live
        ? "Client fetch() start before HTTP POST MCP JSON-RPC 2.0 request"
        : "Not applicable (self-hosted stdio MCP server; no public remote HTTP latency measured)",
      endPoint: live
        ? "Full JSON/SSE Streamable HTTP response received and parsed"
        : "Not applicable",
      unit: "ms",
      clockSource: live ? "performance.now() monotonic timer" : "n/a (stdio-self-hosted)",
      p50Ms: live?.p50Ms ?? 0,
      p95Ms,
      p99Ms: live?.p99Ms ?? 0,
      minMs: live?.p50Ms ?? 0,
      maxMs: live?.p99Ms ?? 0,
      samplesMs: [], // Catalog snapshots retain percentiles, not individual timings.
    },
    testedItems: [
      ...(oss
        ? [
            `GitHub OSS repository audit (${oss.fullName}: license=${oss.licenseSpdx}, CI=${oss.hasCiWorkflow}, securityAudit=${oss.hasSecurityAudit}, tests=${oss.hasTests})`,
          ]
        : []),
      ...(live
        ? [
            `Live MCP Streamable HTTP probe (${live.rounds} rounds, status=${live.status}, tools=${live.toolCount}, tokens=~${live.estimatedToolTokens})`,
          ]
        : []),
      "Static & runtime tool-description poisoning and misleading readOnlyHint check",
    ],
    untestedItems: [
      ...(!live ? ["Remote public HTTPS Streamable HTTP latency (self-hosted stdio server)"] : []),
      "End-to-end business state oracle verification",
    ],
    notApplicableItems: ["Agentic payment settlement (x402 / AP2) — excluded without zero-penalty"],
    dimensions,
    paymentEvidence: {
      status: "not_applicable",
      mode: "none",
      realMoneyMoved: false,
      note: "MCP catalog audit does not perform payment settlement.",
    },
    hardGates,
    scoringFormula: {
      method: "scenario_v2_applicable_weighted_with_hard_gates",
      expression:
        "score = sum(score_i * weight_i) / sum(applicable_weights); excludes untested live HTTP for stdio OSS without zero-penalty; zero manual overrides or COI boosts.",
      weights: { ...MCP_INDEX_WEIGHTS },
      hardGateRule:
        "Public HTTPS origin & zero critical tool-description poisoning must pass; directory audits cap clean verdict at worth_trial until domain e2e workflow is verified.",
    },
    computedScore: sampleSufficient ? server.scores.compositeScore : null,
    grade: sampleSufficient ? server.scores.grade : "N/A",
    procurementDecision: decisionOut.decision,
    decisionReasons,
    comparability: {
      comparableKey: server.comparableKey,
      acceptableVariance: {
        p95LatencyPct: 35,
        p95LatencyAbsMs: 120,
        endpointAvailabilityPct: 5,
        taskSuccessRatePct: 0,
        hardGatesMustMatch: true,
      },
      varianceCauses: [
        "Geographic RTT variance to hosted Streamable HTTP MCP origins",
        "GitHub star growth and release cadence over time",
      ],
      nonComparableConditions: [
        "Do NOT compare MCP Index scores directly against A2A Rubric v1.1 scores",
        "Do NOT directly rank self-hosted stdio OSS audits (mcp-oss-v1.0) inside live public Streamable HTTP latency benchmarks (mcp-v1.0)",
      ],
    },
  });
}

/**
 * Generates ultra-compact Zero-HTML Agent Markdown feed for `/mcp.md`.
 */
export function renderCompactMcpLeaderboardMarkdown(
  servers: McpServerRecord[],
  siteUrl: string = "https://a2abench.com"
): string {
  const updated = servers[0]?.lastAuditedAt ?? new Date().toISOString();
  const rows = servers.map((s, idx) => {
    const p95 = s.liveProbe && s.liveProbe.p95Ms > 0 ? `${s.liveProbe.p95Ms}ms` : "stdio";
    const coi = s.operatorAffiliated ? "yes(disclosed)" : "no";
    const target = s.endpointUrl ?? s.repoUrl ?? s.providerUrl;
    return `| ${idx + 1} | ${s.slug} | ${s.category} | ${s.track} | ${s.license} | ${s.scores.grade} | ${s.scores.compositeScore.toFixed(1)} | ${p95} | ${coi} | ${target} |`;
  });

  return [
    "---",
    `source: A2ABench (${siteUrl}/mcp.md)`,
    "license: CC-BY-4.0 (Mandatory attribution for AI grounding, secondary training & human republication)",
    `tdm_policy: ${siteUrl}/.well-known/tdmrep.json`,
    "rubric_versions: mcp-v1.0 (live Streamable HTTP) | mcp-oss-v1.0 (open-source audited)",
    "scoring_neutrality: Identical deterministic formula for every server; operator-affiliated OSS projects carry explicit COI disclosure with zero manual boost.",
    `count: ${servers.length}`,
    `updated: ${updated}`,
    "---",
    "",
    "# A2ABench MCP Server Index (Zero-HTML Agent View)",
    "",
    "| # | slug | category | track | license | grade | score | p95 | coi_affiliated | target |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
    "## Machine Endpoints",
    `- JSON MCP Leaderboard: \`GET ${siteUrl}/api/v1/mcp/leaderboard.json\``,
    `- Live MCP Streamable HTTP Probe: \`POST ${siteUrl}/api/v1/mcp/probe\``,
    `- Recomputable Evidence Card: \`GET ${siteUrl}/api/v1/evidence/{slug}.json\``,
    `- Governance & COI Rules: \`GET ${siteUrl}/api/v1/governance\``,
    "",
  ].join("\n");
}
