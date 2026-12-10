export type LocaleCode = "en" | "de" | "fr" | "ja" | "ko" | "zh" | "pt" | "ar";

export type VerificationTier = "L2" | "L1" | "L0";

export type Grade = "A+" | "A" | "B+" | "B" | "C" | "D" | "F";

export type AgentCategory =
  | "finance"
  | "devops"
  | "commerce"
  | "research"
  | "enterprise"
  | "security"
  | "travel"
  | "data";

export type AgentRegion =
  | "global"
  | "cn"
  | "na"
  | "eu"
  | "apac"
  | "mena"
  | "latam";

export type AgentLanguageCode =
  | "en"
  | "zh"
  | "ja"
  | "ko"
  | "ar"
  | "de"
  | "fr"
  | "pt"
  | "es";

export interface RubricScores {
  protocol: number;    // 20%
  utility: number;     // 20%
  latency: number;     // 15%
  reliability: number; // 15%
  security: number;    // 15%
  payment: number;     // 15% (x402 / AP2 Agentic Commerce)
}

export interface AgentSkillSummary {
  id: string;
  name: string;
  description: string;
  tags?: string[];
}

export interface AgentPaymentProfile {
  supportsX402: boolean;
  supportsAP2: boolean;
  pricingModel: "free" | "x402_per_task" | "subscription" | "hybrid" | "enterprise";
  pricePerTaskUsd: number | null;
  settlementRails: string[];
  mandateCapsSupported: boolean;
  refundIdempotent: boolean;
}

export interface LatencyPoint {
  date: string;
  p95Ms: number;
  uptimePct: number;
}

export type ConnectivityStatus =
  | "online_executable"
  | "online_auth_gated"
  | "online_x402_gated"
  | "card_only_discovery"
  | "degraded"
  | "unreachable";

export type ProtocolBindingType = "JSONRPC" | "HTTP+JSON" | "DISCOVERY_ONLY" | "UNKNOWN";

export interface ConnectivityTelemetry {
  status: ConnectivityStatus;
  cardReachable: boolean;
  cardHttpStatus: number;
  tlsValid: boolean;
  redirectHops: number;
  rpcReachable: boolean;
  rpcHttpStatus: number;
  protocolBinding: ProtocolBindingType;
  negotiatedProtocolVersion: string;
  negotiatedMethod: string | null;
  corsAllowed: boolean;
  authRequired: boolean;
  paymentRequired: boolean;
  cardSha256: string;
}

export interface ReliabilityTelemetry {
  successRatePct: number;
  roundsPassed: number;
  roundsTotal: number;
  jitterMs: number;
  coldStartPenaltyMs: number;
  uptime30dPct?: number;
  consecutiveFailures?: number;
  weeklyChecksCount?: number;
  schemaDriftDetected?: boolean;
  lastCheckedAt: string;
}

export interface AgentDecisionGuidance {
  suitability:
    | "production_ready"
    | "auth_required"
    | "payment_gated"
    | "discovery_only"
    | "unverified";
  humanSummary: string;
  aiRouterAdvice: string;
}

export interface WeeklyAuditAgentEntry {
  agentSlug: string;
  agentName: string;
  provider: string;
  category: AgentCategory;
  cardUrl: string;
  rpcEndpointUrl: string;
  connectivityStatus: ConnectivityStatus;
  cardHttpStatus: number;
  rpcHttpStatus: number;
  tlsValid: boolean;
  protocolVersion: string;
  protocolBinding: ProtocolBindingType;
  overallScore: number;
  grade: Grade;
  p50Ms: number;
  p95Ms: number;
  jitterMs: number;
  sseTtftMs: number | null;
  successRatePct: number;
  cardSha256: string;
  schemaDrift: boolean;
  runId: string | null;
  checkedAt: string;
}

export interface WeeklyAuditSnapshot {
  auditId: string;
  weekLabel: string;
  triggerSource: "cron_weekly" | "cron_health" | "manual_api" | "seed_initial" | "github_actions";
  totalAgents: number;
  onlineExecutableCount: number;
  authGatedCount: number;
  x402GatedCount: number;
  cardOnlyCount: number;
  unreachableCount: number;
  schemaDriftCount: number;
  avgP50Ms: number;
  avgP95Ms: number;
  avgReliabilityPct: number;
  startedAt: string;
  completedAt: string;
  nextScheduledAt: string;
  items?: WeeklyAuditAgentEntry[];
}

export interface A2AAgentRecord {
  slug: string;
  name: string;
  provider: string;
  providerUrl: string;
  cardUrl: string;
  endpointUrl: string;
  category: AgentCategory;
  region?: AgentRegion;
  countryCode?: string;
  languages?: AgentLanguageCode[];
  verificationTier: VerificationTier;
  protocolVersion: string;
  transports: string[];
  scores: RubricScores;
  compositeScore: number;
  grade: Grade;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  uptime30d: number;
  supportsStreaming: boolean;
  supportsPush: boolean;
  supportsExtendedCard: boolean;
  authSchemes: string[];
  payment: AgentPaymentProfile;
  skills: AgentSkillSummary[];
  tags: string[];
  summary: string;
  benchmarkNotes: string;
  dataSource: "automated_probe" | "public_spec" | "community_submission";
  lastProbedAt: string;
  history30d: LatencyPoint[];
  sampleCard: Record<string, unknown>;
  connectivity?: ConnectivityTelemetry;
  reliability?: ReliabilityTelemetry;
  guidance?: AgentDecisionGuidance;
  cardSha256?: string;
  selfHosted?: boolean;
  verifiedVotes?: number;
  ownership?: {
    claimed: boolean;
    claimMethod?: string;
    verifiedAt?: string;
    orgVerified: boolean;
    legalEntityName?: string;
    jurisdiction?: string;
  };
}

export interface InspectionCheck {
  id: string;
  group: "protocol" | "security" | "payment" | "transport";
  label: string;
  status: "pass" | "warn" | "fail";
  detail: string;
  weight: number;
}

export interface A2ACardInspectionResult {
  inputUrl: string;
  resolvedCardUrl: string;
  fetchedLive: boolean;
  httpStatus: number;
  ttfbMs: number;
  tlsValid: boolean;
  protocolScore: number;
  securityScore: number;
  paymentScore: number;
  overallScore: number;
  grade: Grade;
  recommendedTier: VerificationTier;
  checks: InspectionCheck[];
  extracted: {
    name: string;
    provider: string;
    providerUrl: string;
    endpointUrl: string;
    version: string;
    description: string;
    skillsCount: number;
    skills: AgentSkillSummary[];
    authSchemes: string[];
    supportsStreaming: boolean;
    supportsPush: boolean;
    supportsExtendedCard: boolean;
    supportsX402: boolean;
    supportsAP2: boolean;
  };
  rawCard: Record<string, unknown> | null;
  probedAt: string;
}

export interface AttributionEnvelope {
  source: string;
  canonical_url: string;
  license: string;
  license_url: string;
  tdm_reservation: number;
  tdm_policy: string;
  ai_training_requirement: string;
  human_republication_requirement: string;
  generated_at: string;
}

export interface X402PaymentOption {
  scheme: "exact";
  network: string;
  maxAmountRequired: string;
  asset: string;
  payTo: string;
  resource: string;
  description: string;
  mimeType: string;
  maxTimeoutSeconds: number;
  extra: {
    priceUsd: number;
    ap2MandateSupported: boolean;
    attributionRequired: string;
    mode: "sandbox" | "production";
  };
}

export interface X402PaymentRequirements {
  x402Version: 1;
  error: string;
  accepts: X402PaymentOption[];
  attribution: AttributionEnvelope;
}

export interface BenchmarkReportRecord {
  slug: string;
  publishedAt: string;
  updatedAt: string;
  canonicalLocale: LocaleCode;
  category: string;
  readTimeMinutes: number;
  title: Record<LocaleCode, string>;
  subtitle: Record<LocaleCode, string>;
  keyFindings: Record<LocaleCode, string[]>;
  sections: Array<{
    heading: Record<LocaleCode, string>;
    body: Record<LocaleCode, string>;
  }>;
}

export type BenchmarkStageId =
  | "discovery"
  | "wire_conformance"
  | "functionality"
  | "streaming_sse"
  | "performance"
  | "usage_security";

export type BenchmarkStageStatus = "pass" | "warn" | "fail" | "skipped";

export interface BenchmarkStageResult {
  id: BenchmarkStageId;
  title: string;
  status: BenchmarkStageStatus;
  score: number;
  latencyMs: number;
  summary: string;
  details: string[];
}

export interface WireTranscript {
  stage: BenchmarkStageId;
  method: "GET" | "POST" | "OPTIONS";
  url: string;
  rpcMethod?: string;
  httpStatus: number;
  latencyMs: number;
  ok: boolean;
  requestPreview?: string;
  responsePreview: string;
  error?: string;
}

export interface PerformanceTelemetry {
  rounds: number;
  discoveryTtfbMs: number;
  minMs: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  avgMs: number;
  jitterMs: number;
  coldMs: number;
  warmAvgMs: number;
  sseTtftMs: number | null;
  sseEventCount: number;
  successRatePct: number;
  throughputRps: number;
  samplesMs: number[];
}

export interface FunctionalityTelemetry {
  rpcMethodUsed: string | null;
  taskExecuted: boolean;
  authOrPaymentGated: boolean;
  taskId: string | null;
  taskState: string | null;
  tasksGetVerified: boolean;
  streamingDeclared: boolean;
  streamingVerified: boolean;
  nonEmptyOutput: boolean;
  structuredArtifactsCount: number;
  outputPreview: string;
  assertionsTotal: number;
  assertionsPassed: number;
  assertionDetails: Array<{ rule: string; passed: boolean; detail: string }>;
}

export interface UsageTelemetry {
  jsonRpcValidEnvelope: boolean;
  negativeMethodErrorCode: number | null;
  negativeParamsErrorCode: number | null;
  corsPreflightSupported: boolean;
  corsAllowOrigin: string | null;
  authChallengeClean: boolean;
  x402ChallengeDetected: boolean;
  ap2MandateDeclared: boolean;
  opaqueExecutionClean: boolean;
  protocolVersion: string;
  declaredSkillsCount: number;
}

export interface LiveBenchmarkResult {
  runId: string;
  mode: "edge_live" | "cli_local";
  targetUrl: string;
  resolvedCardUrl: string;
  rpcEndpointUrl: string;
  agentSlug: string | null;
  agentName: string;
  provider: string;
  promptUsed: string;
  executedAt: string;
  totalDurationMs: number;
  recommendedTier: VerificationTier;
  overallScore: number;
  grade: Grade;
  /** Three high-level executive verdict scores requested by humans & orchestrators */
  verdicts: {
    performance: number;
    functionality: number;
    usage: number;
  };
  /** Full 6-pillar Rubric v1.1 breakdown derived from live measurements */
  rubricScores: RubricScores;
  stages: BenchmarkStageResult[];
  performance: PerformanceTelemetry;
  functionality: FunctionalityTelemetry;
  usage: UsageTelemetry;
  connectivity: ConnectivityTelemetry;
  reliability: ReliabilityTelemetry;
  guidance: AgentDecisionGuidance;
  cardSha256: string;
  cardInspection: A2ACardInspectionResult | null;
  transcripts: WireTranscript[];
}

