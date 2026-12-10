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

export interface A2AAgentRecord {
  slug: string;
  name: string;
  provider: string;
  providerUrl: string;
  cardUrl: string;
  endpointUrl: string;
  category: AgentCategory;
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
  cardInspection: A2ACardInspectionResult | null;
  transcripts: WireTranscript[];
}

