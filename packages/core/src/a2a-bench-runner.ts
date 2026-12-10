import { inspectAgentCardObject } from "./a2a-validator.ts";
import { clampScore, computeCompositeScore, latencyToScore, scoreToGrade } from "./scoring.ts";
import { isBlockedIpOrHost, readBodyWithByteLimit, resolveSafeCardTargets } from "./ssrf-guard.ts";
import type {
  A2ACardInspectionResult,
  AgentDecisionGuidance,
  BenchmarkStageResult,
  ConnectivityStatus,
  ConnectivityTelemetry,
  FunctionalityTelemetry,
  LiveBenchmarkResult,
  PerformanceTelemetry,
  ProtocolBindingType,
  ReliabilityTelemetry,
  RubricScores,
  UsageTelemetry,
  WireTranscript,
} from "./types.ts";

export type BenchmarkFetchFn = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export interface LiveBenchmarkOptions {
  targetUrl: string;
  prompt?: string;
  expectedKeywords?: string[];
  rounds?: number;
  testStreaming?: boolean;
  timeoutMs?: number;
  /** Optional auth header kept strictly in-memory for testing authenticated agents; NEVER persisted or logged. */
  authHeader?: string;
  /** Optional x402 payment header kept strictly in-memory; NEVER persisted or logged. */
  paymentHeader?: string;
  /** Optional AP2 mandate header kept strictly in-memory; NEVER persisted or logged. */
  mandateHeader?: string;
  /** Strictly FALSE on Cloudflare Edge; TRUE only in local/CI CLI mode to allow localhost/staging testing. */
  allowLocalhost?: boolean;
  mode?: "edge_live" | "cli_local";
  agentSlug?: string | null;
  fetcher?: BenchmarkFetchFn;
}

const MAX_RESPONSE_BYTES = 262_144; // 256 KB strict cap
const LEAKAGE_PATTERNS = [
  /traceback \(most recent call last\)/i,
  /at [a-z0-9_$.]+\s+\([^)]*:\d+:\d+\)/i,
  /you are a helpful assistant/i,
  /system prompt:/i,
  /econnrefused|syntaxerror:/i,
];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function truncatePreview(text: string, maxLen: number = 420): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen)}…`;
}

export function computePercentile(sortedAsc: number[], p: number): number {
  if (sortedAsc.length === 0) return 0;
  if (sortedAsc.length === 1) return sortedAsc[0];
  const idx = Math.ceil((p / 100) * sortedAsc.length) - 1;
  return sortedAsc[Math.max(0, Math.min(sortedAsc.length - 1, idx))];
}

function resolveTargetCandidates(
  rawInput: string,
  allowLocalhost: boolean
): { ok: boolean; error?: string; candidateUrls: string[] } {
  if (!allowLocalhost) {
    return resolveSafeCardTargets(rawInput);
  }

  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "URL is empty or too long.", candidateUrls: [] };
  }
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `http://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    return { ok: false, error: "Malformed URL.", candidateUrls: [] };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Only HTTP/HTTPS URLs are supported.", candidateUrls: [] };
  }
  if (parsed.pathname.endsWith(".json")) {
    return { ok: true, candidateUrls: [parsed.toString()] };
  }
  return {
    ok: true,
    candidateUrls: [
      `${parsed.origin}/.well-known/agent-card.json`,
      `${parsed.origin}/.well-known/agent.json`,
    ],
  };
}

function isRpcUrlAllowed(rpcUrl: string, allowLocalhost: boolean): { ok: boolean; error?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rpcUrl);
  } catch {
    return { ok: false, error: "Malformed RPC endpoint URL." };
  }
  if (allowLocalhost) {
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return { ok: false, error: "RPC endpoint must use HTTP or HTTPS." };
    }
    return { ok: true };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, error: "RPC endpoint must use HTTPS." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, error: "Credentials in RPC URL are forbidden." };
  }
  if (parsed.port && parsed.port !== "443") {
    return { ok: false, error: "Only standard HTTPS port 443 is permitted on Edge." };
  }
  if (isBlockedIpOrHost(parsed.hostname)) {
    return { ok: false, error: "RPC endpoint host is blocked by SSRF policy." };
  }
  return { ok: true };
}

function extractTextFromA2AResult(result: unknown): {
  taskId: string | null;
  taskState: string | null;
  outputText: string;
  artifactsCount: number;
} {
  if (!isRecord(result)) {
    return {
      taskId: null,
      taskState: null,
      outputText: typeof result === "string" ? result : "",
      artifactsCount: 0,
    };
  }

  const taskId = asString(result.id) || (isRecord(result.task) ? asString(result.task.id) : "") || null;
  const statusObj = isRecord(result.status)
    ? result.status
    : isRecord(result.task) && isRecord(result.task.status)
      ? result.task.status
      : null;
  const taskState = statusObj ? asString(statusObj.state) || null : null;

  const textFragments: string[] = [];
  const collectParts = (parts: unknown) => {
    if (!Array.isArray(parts)) return;
    for (const part of parts) {
      if (!isRecord(part)) continue;
      if (typeof part.text === "string" && part.text.trim()) {
        textFragments.push(part.text.trim());
      } else if (part.data !== undefined) {
        textFragments.push(JSON.stringify(part.data));
      }
    }
  };

  if (statusObj && isRecord(statusObj.message)) {
    collectParts(statusObj.message.parts);
  }
  if (isRecord(result.message)) {
    collectParts(result.message.parts);
  }
  collectParts(result.parts);

  const artifacts = Array.isArray(result.artifacts) ? result.artifacts : [];
  for (const art of artifacts) {
    if (isRecord(art)) {
      collectParts(art.parts);
      if (typeof art.name === "string" && art.name.trim() && textFragments.length === 0) {
        textFragments.push(art.name.trim());
      }
    }
  }

  // Also check direct JSON result fields for custom RPC responses
  if (textFragments.length === 0 && Object.keys(result).length > 0) {
    textFragments.push(JSON.stringify(result));
  }

  return {
    taskId,
    taskState,
    outputText: textFragments.join("\n").trim(),
    artifactsCount: artifacts.length,
  };
}

async function sha256Hex(input: string): Promise<string> {
  try {
    const encoded = new TextEncoder().encode(input);
    const digest = await crypto.subtle.digest("SHA-256", encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return "";
  }
}

function detectBindingAndProtocol(
  card: Record<string, unknown> | null,
  resolvedCardUrl: string,
  rpcEndpointUrl: string
): { binding: ProtocolBindingType; protocolVersion: string } {
  if (!card) return { binding: "UNKNOWN", protocolVersion: "unknown" };

  const supportedInterfaces = Array.isArray(card.supportedInterfaces)
    ? card.supportedInterfaces.filter((x): x is Record<string, unknown> => isRecord(x))
    : [];
  const jsonRpcIface = supportedInterfaces.find(
    (x) => asString(x.protocolBinding).toUpperCase() === "JSONRPC" && asString(x.url)
  );
  const httpJsonIface = supportedInterfaces.find(
    (x) =>
      ["HTTP+JSON", "HTTP_JSON", "REST"].includes(asString(x.protocolBinding).toUpperCase()) &&
      asString(x.url)
  );
  const preferred = asString(card.preferredTransport).toUpperCase();

  let protocolVersion =
    asString(card.protocolVersion) ||
    (jsonRpcIface ? asString(jsonRpcIface.protocolVersion) : "") ||
    (httpJsonIface ? asString(httpJsonIface.protocolVersion) : "") ||
    (supportedInterfaces.length > 0 ? "1.0" : "0.3.0");

  if (!protocolVersion) protocolVersion = "0.3.0";

  // Detect discovery-only static cards pointing back to their own JSON file
  const lowerRpc = rpcEndpointUrl.toLowerCase();
  const lowerCard = resolvedCardUrl.toLowerCase();
  if (
    !rpcEndpointUrl ||
    lowerRpc === lowerCard ||
    lowerRpc.endsWith(".well-known/agent.json") ||
    lowerRpc.endsWith(".well-known/agent-card.json")
  ) {
    return { binding: "DISCOVERY_ONLY", protocolVersion };
  }

  if (jsonRpcIface) {
    return { binding: "JSONRPC", protocolVersion };
  }
  if (httpJsonIface || preferred === "HTTP+JSON" || preferred === "HTTP_JSON") {
    return { binding: "HTTP+JSON", protocolVersion };
  }
  return { binding: "JSONRPC", protocolVersion };
}

function buildDecisionGuidance(params: {
  connectivityStatus: ConnectivityStatus;
  agentName: string;
  p50Ms: number;
  p95Ms: number;
  successRatePct: number;
  streamingVerified: boolean;
  x402Detected: boolean;
  ap2Declared: boolean;
  protocolVersion: string;
  binding: ProtocolBindingType;
}): AgentDecisionGuidance {
  const {
    connectivityStatus,
    agentName,
    p50Ms,
    p95Ms,
    successRatePct,
    streamingVerified,
    x402Detected,
    ap2Declared,
    protocolVersion,
    binding,
  } = params;

  if (connectivityStatus === "online_executable") {
    const extras = [
      streamingVerified ? "SSE streaming verified" : null,
      x402Detected ? "x402 payment-aware" : null,
      ap2Declared ? "AP2 mandate-ready" : null,
    ].filter(Boolean);
    return {
      suitability: "production_ready",
      humanSummary: `${agentName} is live and executable over A2A ${protocolVersion} (${binding}), answering in P50 ${p50Ms}ms / P95 ${p95Ms}ms with ${successRatePct}% reliability${extras.length ? ` (${extras.join(", ")})` : ""}.`,
      aiRouterAdvice: `ROUTE_OK: Direct invocation supported via ${binding} (A2A ${protocolVersion}). Expect ~${p95Ms}ms P95 latency.${x402Detected ? " Budget x402 settlement for metered skills." : ""}`,
    };
  }
  if (connectivityStatus === "online_x402_gated") {
    return {
      suitability: "payment_gated",
      humanSummary: `${agentName} is live and actively enforces HTTP 402 (x402) machine micropayments before executing tasks (P95 ${p95Ms}ms).`,
      aiRouterAdvice: `ROUTE_WITH_X402: Attach PAYMENT-SIGNATURE${ap2Declared ? " and X-AP2-Mandate spend cap" : ""} after inspecting HTTP 402 PAYMENT-REQUIRED terms.`,
    };
  }
  if (connectivityStatus === "online_auth_gated") {
    return {
      suitability: "auth_required",
      humanSummary: `${agentName} publishes a valid live Agent Card and enforces authentication (HTTP 401/403) on task execution (P95 ${p95Ms}ms).`,
      aiRouterAdvice: `ROUTE_WITH_CREDENTIAL: Provision API key / OAuth 2.0 bearer token per card securitySchemes before invoking RPC.`,
    };
  }
  if (connectivityStatus === "card_only_discovery") {
    return {
      suitability: "discovery_only",
      humanSummary: `${agentName} exposes a live Agent Card for capability/documentation discovery, but does not expose a public JSON-RPC/HTTP+JSON task execution endpoint.`,
      aiRouterAdvice: `DISCOVERY_ONLY: Parse skills, docs, or linked MCP/REST endpoints from Agent Card; do not route direct A2A SendMessage tasks.`,
    };
  }
  return {
    suitability: "unverified",
    humanSummary: `${agentName} failed live connectivity or task execution checks during the latest probe.`,
    aiRouterAdvice: `AVOID_OR_FALLBACK: Endpoint unreachable or returned non-compliant RPC errors; route to an L2 online_executable alternative.`,
  };
}

async function timedFetch(
  fetcher: BenchmarkFetchFn,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  allowLocalhost: boolean = false,
  maxRedirects: number = 3
): Promise<{ response: Response; latencyMs: number; finalUrl: string; redirectHops: number }> {
  let currentUrl = url;
  let redirectHops = 0;
  const started = Date.now();

  while (true) {
    const controller = new AbortController();
    const elapsed = Date.now() - started;
    const remaining = Math.max(500, timeoutMs - elapsed);
    const timer = setTimeout(() => controller.abort(), remaining);
    try {
      const response = await fetcher(currentUrl, {
        ...init,
        redirect: "manual",
        signal: controller.signal,
      });

      if (
        response.status >= 300 &&
        response.status < 400 &&
        redirectHops < maxRedirects &&
        (init.method === "GET" || init.method === "HEAD" || !init.method)
      ) {
        const location = response.headers.get("location");
        if (location) {
          let nextUrl: string;
          try {
            nextUrl = new URL(location, currentUrl).toString();
          } catch {
            return {
              response,
              latencyMs: Math.max(1, Date.now() - started),
              finalUrl: currentUrl,
              redirectHops,
            };
          }
          const guard = isRpcUrlAllowed(nextUrl, allowLocalhost);
          if (!guard.ok) {
            await response.body?.cancel().catch(() => {});
            throw new Error(`Redirect target blocked by SSRF policy: ${guard.error}`);
          }
          await response.body?.cancel().catch(() => {});
          currentUrl = nextUrl;
          redirectHops++;
          continue;
        }
      }

      const latencyMs = Math.max(1, Date.now() - started);
      return { response, latencyMs, finalUrl: currentUrl, redirectHops };
    } finally {
      clearTimeout(timer);
    }
  }
}

async function readSseProbe(
  response: Response,
  maxBytes: number = 65_536,
  maxEvents: number = 12
): Promise<{
  firstEventMsOffset: number;
  eventCount: number;
  sampleData: string;
  hasValidJsonRpcFrame: boolean;
}> {
  const body = response.body;
  if (!body) {
    return { firstEventMsOffset: 0, eventCount: 0, sampleData: "", hasValidJsonRpcFrame: false };
  }

  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8");
  const started = Date.now();
  let buffer = "";
  let totalBytes = 0;
  let eventCount = 0;
  let firstEventMsOffset = 0;
  let hasValidJsonRpcFrame = false;
  const collected: string[] = [];

  try {
    while (eventCount < maxEvents && totalBytes < maxBytes) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      totalBytes += value.byteLength;
      buffer += decoder.decode(value, { stream: true });

      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith("data:")) continue;
        const payload = trimmed.slice(5).trim();
        if (!payload || payload === "[DONE]") continue;
        eventCount++;
        if (eventCount === 1) {
          firstEventMsOffset = Math.max(1, Date.now() - started);
        }
        if (collected.length < 3) collected.push(payload);
        try {
          const parsed = JSON.parse(payload) as Record<string, unknown>;
          if (parsed.jsonrpc === "2.0" || parsed.result !== undefined || parsed.status !== undefined) {
            hasValidJsonRpcFrame = true;
          }
        } catch {
          // Non-JSON SSE frame still counted
        }
        if (eventCount >= maxEvents) break;
      }
    }
    await reader.cancel().catch(() => {});
  } finally {
    reader.releaseLock();
  }

  return {
    firstEventMsOffset,
    eventCount,
    sampleData: truncatePreview(collected.join(" | "), 320),
    hasValidJsonRpcFrame,
  };
}

/**
 * Executes a REAL, 6-stage active benchmark against any live A2A endpoint:
 * 1. Discovery & Schema Audit (GET /.well-known/agent-card.json)
 * 2. JSON-RPC 2.0 Wire & Negative-Error Conformance (POST invalid method & invalid params)
 * 3. Functional Task Execution (POST message/send -> tasks/get + custom assertions)
 * 4. SSE Streaming Benchmark (POST message/stream -> real TTFT & SSE frame audit)
 * 5. Performance & Tail-Latency Battery (N timed rounds -> Min/P50/P95/P99/Jitter/RPS)
 * 6. Usage, CORS, Auth/x402 Handshake & Opaque Safety Audit
 */
export async function runLiveA2ABenchmark(
  options: LiveBenchmarkOptions
): Promise<LiveBenchmarkResult> {
  const runId = `run_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const startedAll = Date.now();
  const executedAt = new Date().toISOString();
  const fetcher: BenchmarkFetchFn = options.fetcher ?? ((input, init) => fetch(input, init));
  const allowLocalhost = options.allowLocalhost === true;
  const mode = options.mode ?? (allowLocalhost ? "cli_local" : "edge_live");
  const maxTimeoutMs = mode === "cli_local" ? 30_000 : 15_000;
  const defaultTimeoutMs = mode === "cli_local" ? 15_000 : 7_500;
  const timeoutMs = Math.max(1000, Math.min(maxTimeoutMs, options.timeoutMs ?? defaultTimeoutMs));
  const rounds = Math.max(1, Math.min(allowLocalhost ? 50 : 5, Math.floor(options.rounds ?? 3)));

  const transcripts: WireTranscript[] = [];
  const stages: BenchmarkStageResult[] = [];

  const commonHeaders: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
    "A2A-Version": "1.0",
    "User-Agent": "A2ABench-Runner/2.0 (+https://a2abench.com/en/methodology)",
  };
  if (options.authHeader?.trim()) {
    commonHeaders["Authorization"] = options.authHeader.trim();
  }
  if (options.paymentHeader?.trim()) {
    commonHeaders["PAYMENT-SIGNATURE"] = options.paymentHeader.trim();
  }
  if (options.mandateHeader?.trim()) {
    commonHeaders["X-AP2-Mandate"] = options.mandateHeader.trim();
  }

  // =========================================================================
  // STAGE 1: Discovery & Agent Card Schema Audit
  // =========================================================================
  const targets = resolveTargetCandidates(options.targetUrl, allowLocalhost);
  let cardInspection: A2ACardInspectionResult | null = null;
  let resolvedCardUrl = options.targetUrl;
  let discoveryTtfbMs = 0;
  let discoveryHttpStatus = 0;
  let discoveryRedirectHops = 0;
  let cardSha256 = "";
  let discoveryError = "";

  if (!targets.ok) {
    discoveryError = targets.error || "Target URL rejected by SSRF policy.";
  } else {
    for (const candidate of targets.candidateUrls) {
      try {
        const { response, latencyMs, finalUrl, redirectHops } = await timedFetch(
          fetcher,
          candidate,
          {
            method: "GET",
            headers: {
              Accept: "application/json, */*;q=0.1",
              "User-Agent": "A2ABench-Runner/2.0 (+https://a2abench.com/en/methodology)",
            },
          },
          timeoutMs,
          allowLocalhost,
          3
        );
        discoveryTtfbMs = latencyMs;
        discoveryHttpStatus = response.status;
        discoveryRedirectHops = redirectHops;
        if (!response.ok) {
          const preview = await readBodyWithByteLimit(response, 4096).catch(() => "");
          transcripts.push({
            stage: "discovery",
            method: "GET",
            url: finalUrl,
            httpStatus: response.status,
            latencyMs,
            ok: false,
            responsePreview: truncatePreview(preview || `HTTP ${response.status}`),
            error: `HTTP ${response.status}`,
          });
          discoveryError = `HTTP ${response.status} from ${finalUrl}`;
          continue;
        }
        const rawText = await readBodyWithByteLimit(response, MAX_RESPONSE_BYTES);
        let parsed: unknown;
        try {
          parsed = JSON.parse(rawText);
        } catch {
          transcripts.push({
            stage: "discovery",
            method: "GET",
            url: finalUrl,
            httpStatus: response.status,
            latencyMs,
            ok: false,
            responsePreview: truncatePreview(rawText),
            error: "Non-JSON response",
          });
          discoveryError = `Non-JSON payload from ${finalUrl}`;
          continue;
        }

        resolvedCardUrl = finalUrl;
        cardSha256 = await sha256Hex(rawText);
        cardInspection = inspectAgentCardObject({
          inputUrl: options.targetUrl,
          resolvedCardUrl: finalUrl,
          card: parsed,
          fetchedLive: true,
          httpStatus: response.status,
          ttfbMs: latencyMs,
          tlsValid: finalUrl.startsWith("https://"),
        });
        transcripts.push({
          stage: "discovery",
          method: "GET",
          url: finalUrl,
          httpStatus: response.status,
          latencyMs,
          ok: true,
          responsePreview: truncatePreview(rawText, 360),
        });
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        discoveryError = msg;
        transcripts.push({
          stage: "discovery",
          method: "GET",
          url: candidate,
          httpStatus: 0,
          latencyMs: 0,
          ok: false,
          responsePreview: "",
          error: msg,
        });
      }
    }
  }

  if (!cardInspection) {
    stages.push({
      id: "discovery",
      title: "1. Discovery & Agent Card Schema",
      status: "fail",
      score: 0,
      latencyMs: discoveryTtfbMs,
      summary: discoveryError || "Unable to fetch live /.well-known/agent-card.json.",
      details: targets.candidateUrls.length
        ? [`Tried: ${targets.candidateUrls.join(", ")}`, discoveryError]
        : [discoveryError],
    });

    const failConnectivity: ConnectivityTelemetry = {
      status: "unreachable",
      cardReachable: false,
      cardHttpStatus: discoveryHttpStatus,
      tlsValid: resolvedCardUrl.startsWith("https://"),
      redirectHops: discoveryRedirectHops,
      rpcReachable: false,
      rpcHttpStatus: 0,
      protocolBinding: "UNKNOWN",
      negotiatedProtocolVersion: "unknown",
      negotiatedMethod: null,
      corsAllowed: false,
      authRequired: false,
      paymentRequired: false,
      cardSha256: "",
    };
    const failReliability: ReliabilityTelemetry = {
      successRatePct: 0,
      roundsPassed: 0,
      roundsTotal: 0,
      jitterMs: 0,
      coldStartPenaltyMs: 0,
      lastCheckedAt: executedAt,
    };
    const failGuidance = buildDecisionGuidance({
      connectivityStatus: "unreachable",
      agentName: options.targetUrl,
      p50Ms: 0,
      p95Ms: 0,
      successRatePct: 0,
      streamingVerified: false,
      x402Detected: false,
      ap2Declared: false,
      protocolVersion: "unknown",
      binding: "UNKNOWN",
    });

    return {
      runId,
      mode,
      targetUrl: options.targetUrl,
      resolvedCardUrl,
      rpcEndpointUrl: "",
      agentSlug: options.agentSlug ?? null,
      agentName: options.targetUrl,
      provider: "Unknown",
      promptUsed: options.prompt?.trim() || "",
      executedAt,
      totalDurationMs: Math.max(1, Date.now() - startedAll),
      recommendedTier: "L0",
      overallScore: 0,
      grade: "F",
      verdicts: { performance: 0, functionality: 0, usage: 0 },
      rubricScores: {
        protocol: 0,
        utility: 0,
        latency: 0,
        reliability: 0,
        security: 0,
        payment: 0,
      },
      stages,
      performance: {
        rounds: 0,
        discoveryTtfbMs,
        minMs: 0,
        p50Ms: 0,
        p95Ms: 0,
        p99Ms: 0,
        avgMs: 0,
        jitterMs: 0,
        coldMs: 0,
        warmAvgMs: 0,
        sseTtftMs: null,
        sseEventCount: 0,
        successRatePct: 0,
        throughputRps: 0,
        samplesMs: [],
      },
      functionality: {
        rpcMethodUsed: null,
        taskExecuted: false,
        authOrPaymentGated: false,
        taskId: null,
        taskState: null,
        tasksGetVerified: false,
        streamingDeclared: false,
        streamingVerified: false,
        nonEmptyOutput: false,
        structuredArtifactsCount: 0,
        outputPreview: "",
        assertionsTotal: 0,
        assertionsPassed: 0,
        assertionDetails: [],
      },
      usage: {
        jsonRpcValidEnvelope: false,
        negativeMethodErrorCode: null,
        negativeParamsErrorCode: null,
        corsPreflightSupported: false,
        corsAllowOrigin: null,
        authChallengeClean: false,
        x402ChallengeDetected: false,
        ap2MandateDeclared: false,
        opaqueExecutionClean: true,
        protocolVersion: "unknown",
        declaredSkillsCount: 0,
      },
      connectivity: failConnectivity,
      reliability: failReliability,
      guidance: failGuidance,
      cardSha256: "",
      cardInspection: null,
      transcripts,
    };
  }

  const rpcEndpointUrl = cardInspection.extracted.endpointUrl;
  const { binding: protocolBinding, protocolVersion: negotiatedProtocolVersion } =
    detectBindingAndProtocol(cardInspection.rawCard, resolvedCardUrl, rpcEndpointUrl);
  const prefersV1 = negotiatedProtocolVersion.startsWith("1.");
  // Adapt A2A-Version header to the server's declared protocol version (avoids 0.3 servers rejecting 1.0)
  if (prefersV1) {
    commonHeaders["A2A-Version"] = "1.0";
  } else if (negotiatedProtocolVersion.startsWith("0.")) {
    commonHeaders["A2A-Version"] = negotiatedProtocolVersion.startsWith("0.3") ? "0.3" : negotiatedProtocolVersion;
  }

  const agentName = cardInspection.extracted.name || options.targetUrl;
  const provider = cardInspection.extracted.provider || "Unknown Provider";
  const defaultSkill = cardInspection.extracted.skills[0];
  const promptUsed =
    options.prompt?.trim() ||
    (defaultSkill
      ? `Execute a lightweight capability health check for skill "${defaultSkill.id}" (${defaultSkill.name}). Return a concise structured confirmation.`
      : "Return a concise structured status summary of your declared A2A skills.");

  const discoveryPassCount = cardInspection.checks.filter((c) => c.status === "pass").length;
  stages.push({
    id: "discovery",
    title: "1. Discovery & Agent Card Schema",
    status: cardInspection.protocolScore >= 80 ? "pass" : "warn",
    score: cardInspection.protocolScore,
    latencyMs: discoveryTtfbMs,
    summary: `Fetched ${resolvedCardUrl} in ${discoveryTtfbMs}ms${discoveryRedirectHops > 0 ? ` (${discoveryRedirectHops} redirect hop${discoveryRedirectHops > 1 ? "s" : ""})` : ""} (${discoveryPassCount}/${cardInspection.checks.length} schema checks passed).`,
    details: [
      `Agent: ${agentName} v${cardInspection.extracted.version || "unknown"} (A2A ${negotiatedProtocolVersion} / ${protocolBinding})`,
      `RPC Endpoint: ${rpcEndpointUrl || "missing"}`,
      `Skills: ${cardInspection.extracted.skillsCount} | Streaming: ${cardInspection.extracted.supportsStreaming} | x402: ${cardInspection.extracted.supportsX402} | AP2: ${cardInspection.extracted.supportsAP2}`,
    ],
  });

  const rpcGuard =
    protocolBinding === "DISCOVERY_ONLY"
      ? { ok: false, error: "Discovery-only Agent Card (no dedicated JSON-RPC/HTTP+JSON execution endpoint)." }
      : rpcEndpointUrl
        ? isRpcUrlAllowed(rpcEndpointUrl, allowLocalhost)
        : { ok: false, error: "No A2A RPC endpoint declared in Agent Card." };

  let rpcLastHttpStatus = 0;

  let jsonRpcValidEnvelope = false;
  let negativeMethodErrorCode: number | null = null;
  let negativeParamsErrorCode: number | null = null;
  let authChallengeClean = false;
  let x402ChallengeDetected = cardInspection.extracted.supportsX402;
  let opaqueExecutionClean = true;

  // =========================================================================
  // STAGE 2: JSON-RPC 2.0 Wire & Negative-Error Conformance
  // =========================================================================
  let wireScore = 0;
  let wireLatencyMs = 0;
  const wireDetails: string[] = [];

  if (rpcGuard.ok && protocolBinding === "HTTP+JSON") {
    const httpSendUrl = `${rpcEndpointUrl.replace(/\/+$/, "")}/message:send`;
    try {
      const { response, latencyMs } = await timedFetch(
        fetcher,
        httpSendUrl,
        {
          method: "POST",
          headers: commonHeaders,
          body: JSON.stringify({}),
        },
        timeoutMs,
        allowLocalhost
      );
      wireLatencyMs = latencyMs;
      rpcLastHttpStatus = response.status;
      const bodyText = await readBodyWithByteLimit(response, 32_768).catch(() => "");
      if (LEAKAGE_PATTERNS.some((re) => re.test(bodyText))) {
        opaqueExecutionClean = false;
      }
      const wwwAuth = response.headers.get("www-authenticate");
      const payReq = response.headers.get("payment-required");
      if (response.status === 401 || response.status === 403) {
        authChallengeClean = Boolean(wwwAuth || bodyText.toLowerCase().includes("auth"));
        wireScore = 85;
        wireDetails.push(`HTTP+JSON endpoint enforced HTTP ${response.status} authentication cleanly.`);
      } else if (response.status === 402) {
        x402ChallengeDetected = true;
        wireScore = 90;
        wireDetails.push(`HTTP+JSON endpoint enforced HTTP 402 x402 Payment Required (${payReq ? "PAYMENT-REQUIRED header" : "JSON body"}).`);
      } else if (response.status === 400 || response.status === 422) {
        const isJson = bodyText.trim().startsWith("{");
        jsonRpcValidEnvelope = isJson;
        wireScore = isJson ? 95 : 70;
        wireDetails.push(`HTTP+JSON binding cleanly rejected malformed payload with HTTP ${response.status}${isJson ? " JSON error" : ""}.`);
      } else if (response.status === 404 || response.status === 405) {
        wireScore = 30;
        wireDetails.push(`HTTP+JSON endpoint ${httpSendUrl} returned HTTP ${response.status}.`);
      } else {
        wireScore = response.ok ? 80 : 40;
        wireDetails.push(`HTTP+JSON probe returned HTTP ${response.status}.`);
      }
      transcripts.push({
        stage: "wire_conformance",
        method: "POST",
        url: httpSendUrl,
        rpcMethod: "HTTP+JSON message:send (malformed)",
        httpStatus: response.status,
        latencyMs,
        ok: wireScore >= 75,
        requestPreview: "{}",
        responsePreview: truncatePreview(bodyText, 300),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      wireDetails.push(`HTTP+JSON wire probe failed: ${msg}`);
    }
  } else if (rpcGuard.ok) {
    const invalidMethodPayload = {
      jsonrpc: "2.0",
      id: `probe-neg-${runId}`,
      method: "__a2abench_invalid_method_check__",
      params: {},
    };
    try {
      const { response, latencyMs } = await timedFetch(
        fetcher,
        rpcEndpointUrl,
        {
          method: "POST",
          headers: commonHeaders,
          body: JSON.stringify(invalidMethodPayload),
        },
        timeoutMs,
        allowLocalhost
      );
      wireLatencyMs = latencyMs;
      rpcLastHttpStatus = response.status;
      const bodyText = await readBodyWithByteLimit(response, 32_768).catch(() => "");
      if (LEAKAGE_PATTERNS.some((re) => re.test(bodyText))) {
        opaqueExecutionClean = false;
      }

      const wwwAuth = response.headers.get("www-authenticate");
      const payReq = response.headers.get("payment-required");
      if (response.status === 401 || response.status === 403) {
        authChallengeClean = Boolean(wwwAuth || bodyText.toLowerCase().includes("auth"));
        wireScore = 82;
        wireDetails.push(`HTTP ${response.status} authentication gate responded cleanly (${wwwAuth || "JSON error"}).`);
      } else if (response.status === 402) {
        x402ChallengeDetected = true;
        wireScore = 88;
        wireDetails.push(
          `HTTP 402 Payment Required detected (${payReq ? "PAYMENT-REQUIRED header present" : "JSON 402 body"}).`
        );
      } else {
        try {
          const parsed = JSON.parse(bodyText) as Record<string, unknown>;
          if (parsed.jsonrpc === "2.0") {
            jsonRpcValidEnvelope = true;
            if (isRecord(parsed.error) && typeof parsed.error.code === "number") {
              negativeMethodErrorCode = parsed.error.code;
              wireScore = parsed.error.code === -32601 ? 100 : 85;
              wireDetails.push(
                `Valid JSON-RPC 2.0 error envelope returned (code ${parsed.error.code}: ${asString(parsed.error.message)}).`
              );
            } else {
              wireScore = 60;
              wireDetails.push("Returned JSON-RPC 2.0 envelope without standard -32601 error object.");
            }
          } else {
            wireScore = 35;
            wireDetails.push(`HTTP ${response.status} JSON lacked "jsonrpc": "2.0" field.`);
          }
        } catch {
          wireScore = 15;
          wireDetails.push(`HTTP ${response.status} non-JSON response to JSON-RPC probe.`);
        }
      }

      transcripts.push({
        stage: "wire_conformance",
        method: "POST",
        url: rpcEndpointUrl,
        rpcMethod: "__a2abench_invalid_method_check__",
        httpStatus: response.status,
        latencyMs,
        ok: wireScore >= 75,
        requestPreview: JSON.stringify(invalidMethodPayload),
        responsePreview: truncatePreview(bodyText, 300),
      });

      // Probe B: Invalid params error hygiene (only if not auth/402 gated)
      if (response.status !== 401 && response.status !== 402 && response.status !== 403) {
        const probeMethod = prefersV1 ? "SendMessage" : "message/send";
        const badParamsPayload = {
          jsonrpc: "2.0",
          id: `probe-params-${runId}`,
          method: probeMethod,
          params: { invalidFieldOnly: true },
        };
        try {
          const { response: pRes, latencyMs: pMs } = await timedFetch(
            fetcher,
            rpcEndpointUrl,
            {
              method: "POST",
              headers: commonHeaders,
              body: JSON.stringify(badParamsPayload),
            },
            timeoutMs,
            allowLocalhost
          );
          const pText = await readBodyWithByteLimit(pRes, 16_384).catch(() => "");
          if (LEAKAGE_PATTERNS.some((re) => re.test(pText))) {
            opaqueExecutionClean = false;
          }
          try {
            const pParsed = JSON.parse(pText) as Record<string, unknown>;
            if (isRecord(pParsed.error) && typeof pParsed.error.code === "number") {
              negativeParamsErrorCode = pParsed.error.code;
              wireDetails.push(`Malformed-params probe cleanly rejected with code ${pParsed.error.code}.`);
            }
          } catch {
            // ignore
          }
          transcripts.push({
            stage: "wire_conformance",
            method: "POST",
            url: rpcEndpointUrl,
            rpcMethod: `${probeMethod} (malformed params)`,
            httpStatus: pRes.status,
            latencyMs: pMs,
            ok: pRes.status < 500,
            requestPreview: JSON.stringify(badParamsPayload),
            responsePreview: truncatePreview(pText, 240),
          });
        } catch {
          // non-fatal
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      wireDetails.push(`RPC wire probe failed: ${msg}`);
      transcripts.push({
        stage: "wire_conformance",
        method: "POST",
        url: rpcEndpointUrl,
        rpcMethod: "__a2abench_invalid_method_check__",
        httpStatus: 0,
        latencyMs: 0,
        ok: false,
        responsePreview: "",
        error: msg,
      });
    }
  } else {
    wireDetails.push(rpcGuard.error || "Skipped RPC wire check.");
  }

  stages.push({
    id: "wire_conformance",
    title: "2. JSON-RPC 2.0 Wire & Error Conformance",
    status: !rpcGuard.ok ? "skipped" : wireScore >= 80 ? "pass" : wireScore >= 50 ? "warn" : "fail",
    score: clampScore(wireScore),
    latencyMs: wireLatencyMs,
    summary: wireDetails[0] || "Wire conformance check completed.",
    details: wireDetails,
  });

  // =========================================================================
  // STAGE 3: Real Functional Execution (message/send -> tasks/get + assertions)
  // =========================================================================
  let rpcMethodUsed: string | null = null;
  let taskExecuted = false;
  let authOrPaymentGated = false;
  let taskId: string | null = null;
  let taskState: string | null = null;
  let tasksGetVerified = false;
  let nonEmptyOutput = false;
  let structuredArtifactsCount = 0;
  let outputPreview = "";
  let funcLatencyMs = 0;
  let funcScore = 0;
  const funcDetails: string[] = [];
  const assertionDetails: Array<{ rule: string; passed: boolean; detail: string }> = [];

  type SendMethod = "SendMessage" | "message/send" | "tasks/send" | "HTTP+JSON message:send";
  const buildRpcHeaders = (methodName: SendMethod): Record<string, string> => {
    const h = { ...commonHeaders };
    if (methodName === "SendMessage" || methodName === "HTTP+JSON message:send") {
      h["A2A-Version"] = "1.0";
    } else if (methodName === "message/send") {
      h["A2A-Version"] = "0.3";
    } else {
      delete h["A2A-Version"];
    }
    return h;
  };

  const sendMessagePayload = (methodName: SendMethod) => {
    if (methodName === "HTTP+JSON message:send") {
      return {
        message: {
          messageId: `msg_${runId}`,
          role: "ROLE_USER",
          parts: [{ text: promptUsed }],
        },
      };
    }
    if (methodName === "SendMessage") {
      return {
        jsonrpc: "2.0",
        id: `func-${runId}`,
        method: "SendMessage",
        params: {
          message: {
            messageId: `msg_${runId}`,
            role: "ROLE_USER",
            parts: [{ text: promptUsed }],
          },
        },
      };
    }
    return {
      jsonrpc: "2.0",
      id: `func-${runId}`,
      method: methodName,
      params: {
        message: {
          kind: "message",
          role: "user",
          messageId: `msg_${runId}`,
          parts: [{ kind: "text", text: promptUsed }],
        },
      },
    };
  };

  const isRecognizedTaskState = (state: string | null): boolean => {
    if (!state) return false;
    const norm = state.toLowerCase();
    return [
      "completed",
      "working",
      "submitted",
      "input-required",
      "input_required",
      "task_state_completed",
      "task_state_working",
      "task_state_submitted",
      "task_state_input_required",
    ].includes(norm);
  };

  if (rpcGuard.ok) {
    const methodsToTry: SendMethod[] =
      protocolBinding === "HTTP+JSON"
        ? ["HTTP+JSON message:send", "SendMessage", "message/send"]
        : prefersV1
          ? ["SendMessage", "message/send", "tasks/send"]
          : ["message/send", "SendMessage", "tasks/send"];

    for (let mIdx = 0; mIdx < methodsToTry.length; mIdx++) {
      const rpcMethod = methodsToTry[mIdx];
      const payload = sendMessagePayload(rpcMethod);
      const reqUrl =
        rpcMethod === "HTTP+JSON message:send"
          ? `${rpcEndpointUrl.replace(/\/+$/, "")}/message:send`
          : rpcEndpointUrl;
      const reqHeaders = buildRpcHeaders(rpcMethod);
      const hasNextFallback = mIdx < methodsToTry.length - 1;

      try {
        const { response, latencyMs } = await timedFetch(
          fetcher,
          reqUrl,
          {
            method: "POST",
            headers: reqHeaders,
            body: JSON.stringify(payload),
          },
          timeoutMs,
          allowLocalhost
        );
        funcLatencyMs = latencyMs;
        rpcLastHttpStatus = response.status;
        const bodyText = await readBodyWithByteLimit(response, MAX_RESPONSE_BYTES).catch(() => "");
        if (LEAKAGE_PATTERNS.some((re) => re.test(bodyText))) {
          opaqueExecutionClean = false;
        }

        if (response.status === 401 || response.status === 403 || response.status === 402) {
          authOrPaymentGated = true;
          if (response.status === 402) x402ChallengeDetected = true;
          else authChallengeClean = true;
          rpcMethodUsed = rpcMethod;
          funcScore = 65; // Endpoint reachable & enforcing auth/payment cleanly, but task needs credentials
          funcDetails.push(
            `Endpoint enforced HTTP ${response.status} (${response.status === 402 ? "x402 Payment Required" : "Authentication Required"}). Supply an in-memory credential or x402 payment header to benchmark authenticated task execution.`
          );
          transcripts.push({
            stage: "functionality",
            method: "POST",
            url: reqUrl,
            rpcMethod,
            httpStatus: response.status,
            latencyMs,
            ok: true,
            requestPreview: truncatePreview(JSON.stringify(payload), 260),
            responsePreview: truncatePreview(bodyText, 360),
          });
          break;
        }

        let parsed: Record<string, unknown> | null = null;
        try {
          const raw = JSON.parse(bodyText);
          if (isRecord(raw)) parsed = raw;
        } catch {
          parsed = null;
        }

        // Retry next protocol variant on method/version mismatch (-32601, -32009, -32603 version error, or HTTP+JSON 404/405)
        const rpcErrCode = parsed && isRecord(parsed.error) ? parsed.error.code : null;
        const rpcErrMsg = parsed && isRecord(parsed.error) ? asString(parsed.error.message).toLowerCase() : "";
        const shouldRetryFallback =
          hasNextFallback &&
          ((rpcMethod === "HTTP+JSON message:send" && (response.status === 404 || response.status === 405)) ||
            rpcErrCode === -32601 ||
            rpcErrCode === -32009 ||
            (rpcErrCode === -32603 && rpcErrMsg.includes("version")));

        if (shouldRetryFallback) {
          transcripts.push({
            stage: "functionality",
            method: "POST",
            url: reqUrl,
            rpcMethod,
            httpStatus: response.status,
            latencyMs,
            ok: false,
            requestPreview: truncatePreview(JSON.stringify(payload), 220),
            responsePreview: truncatePreview(bodyText, 240),
            error: `Retrying with ${methodsToTry[mIdx + 1]}`,
          });
          continue;
        }

        const effectiveResult =
          rpcMethod === "HTTP+JSON message:send"
            ? response.ok && parsed && (parsed.message !== undefined || parsed.task !== undefined || parsed.parts !== undefined || parsed.id !== undefined)
              ? parsed
              : undefined
            : response.ok && parsed && parsed.result !== undefined
              ? parsed.result
              : undefined;

        if (effectiveResult !== undefined) {
          jsonRpcValidEnvelope =
            (parsed !== null && parsed.jsonrpc === "2.0") ||
            rpcMethod === "HTTP+JSON message:send" ||
            jsonRpcValidEnvelope;
          rpcMethodUsed = rpcMethod;
          taskExecuted = true;

          const extracted = extractTextFromA2AResult(effectiveResult);
          taskId = extracted.taskId;
          taskState = extracted.taskState;
          structuredArtifactsCount = extracted.artifactsCount;
          outputPreview = truncatePreview(extracted.outputText, 500);
          nonEmptyOutput = extracted.outputText.length > 0;

          // Score functional execution objectively
          let score = 45; // Valid A2A execution result
          if (nonEmptyOutput) score += 25;
          if (isRecognizedTaskState(taskState) || (!taskState && nonEmptyOutput)) {
            score += 15;
          }
          if (structuredArtifactsCount > 0) score += 10;

          // Verify stateful `tasks/get` or `GetTask` if a task ID was returned (JSON-RPC)
          if (taskId && rpcMethod !== "HTTP+JSON message:send") {
            const getMethod = rpcMethod === "SendMessage" ? "GetTask" : "tasks/get";
            const getPayload = {
              jsonrpc: "2.0",
              id: `get-${runId}`,
              method: getMethod,
              params: { id: taskId },
            };
            try {
              const { response: gRes, latencyMs: gMs } = await timedFetch(
                fetcher,
                rpcEndpointUrl,
                {
                  method: "POST",
                  headers: reqHeaders,
                  body: JSON.stringify(getPayload),
                },
                timeoutMs,
                allowLocalhost
              );
              const gText = await readBodyWithByteLimit(gRes, 65_536).catch(() => "");
              const gJson = (() => {
                try {
                  return JSON.parse(gText) as Record<string, unknown>;
                } catch {
                  return null;
                }
              })();
              if (gRes.ok && gJson && gJson.result !== undefined) {
                tasksGetVerified = true;
                score += 5;
                funcDetails.push(`Stateful ${getMethod} verified for task ${taskId} in ${gMs}ms.`);
              }
              transcripts.push({
                stage: "functionality",
                method: "POST",
                url: rpcEndpointUrl,
                rpcMethod: getMethod,
                httpStatus: gRes.status,
                latencyMs: gMs,
                ok: tasksGetVerified,
                requestPreview: JSON.stringify(getPayload),
                responsePreview: truncatePreview(gText, 260),
              });
            } catch {
              // optional stateful lookup
            }
          }

          // Evaluate user-supplied functional keyword assertions
          const keywords = (options.expectedKeywords ?? [])
            .map((k) => k.trim())
            .filter(Boolean);
          if (keywords.length > 0) {
            const lowerOut = extracted.outputText.toLowerCase();
            let passedCount = 0;
            for (const kw of keywords) {
              const passed = lowerOut.includes(kw.toLowerCase());
              if (passed) passedCount++;
              assertionDetails.push({
                rule: `contains("${kw}")`,
                passed,
                detail: passed
                  ? `Found "${kw}" in real agent response.`
                  : `Expected keyword "${kw}" not found in response.`,
              });
            }
            const ratio = passedCount / keywords.length;
            score = Math.round(score * 0.7 + ratio * 100 * 0.3);
          }

          funcScore = clampScore(score);
          funcDetails.unshift(
            `${rpcMethod} succeeded in ${latencyMs}ms (state=${taskState ?? "direct-message"}, artifacts=${structuredArtifactsCount}, output=${extracted.outputText.length} chars).`
          );

          transcripts.push({
            stage: "functionality",
            method: "POST",
            url: reqUrl,
            rpcMethod,
            httpStatus: response.status,
            latencyMs,
            ok: true,
            requestPreview: truncatePreview(JSON.stringify(payload), 260),
            responsePreview: truncatePreview(bodyText, 400),
          });
          break;
        }

        funcScore = 20;
        funcDetails.push(`HTTP ${response.status} from ${rpcMethod} without valid A2A result.`);
        transcripts.push({
          stage: "functionality",
          method: "POST",
          url: reqUrl,
          rpcMethod,
          httpStatus: response.status,
          latencyMs,
          ok: false,
          requestPreview: truncatePreview(JSON.stringify(payload), 240),
          responsePreview: truncatePreview(bodyText, 300),
          error: `HTTP ${response.status}`,
        });
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        funcDetails.push(`${rpcMethod} failed: ${msg}`);
        transcripts.push({
          stage: "functionality",
          method: "POST",
          url: reqUrl,
          rpcMethod,
          httpStatus: 0,
          latencyMs: 0,
          ok: false,
          responsePreview: "",
          error: msg,
        });
      }
    }
  } else {
    funcDetails.push(rpcGuard.error || "Skipped functional call.");
  }

  stages.push({
    id: "functionality",
    title: "3. Real Functional Task Execution",
    status: !rpcGuard.ok
      ? "skipped"
      : taskExecuted && nonEmptyOutput
        ? "pass"
        : authOrPaymentGated
          ? "warn"
          : "fail",
    score: clampScore(funcScore),
    latencyMs: funcLatencyMs,
    summary: funcDetails[0] || "Functional execution did not complete.",
    details: funcDetails,
  });

  // =========================================================================
  // STAGE 4: Real SSE Streaming Benchmark (message/stream)
  // =========================================================================
  const streamingDeclared = cardInspection.extracted.supportsStreaming;
  const shouldTestStream = rpcGuard.ok && (options.testStreaming ?? streamingDeclared);
  let streamingVerified = false;
  let sseTtftMs: number | null = null;
  let sseEventCount = 0;
  let streamScore = streamingDeclared ? 0 : 75; // neutral if not declared
  const streamDetails: string[] = [];

  if (shouldTestStream && protocolBinding !== "HTTP+JSON") {
    const streamMethods: Array<"SendStreamingMessage" | "message/stream"> =
      rpcMethodUsed === "SendMessage" || (prefersV1 && rpcMethodUsed !== "message/send")
        ? ["SendStreamingMessage", "message/stream"]
        : ["message/stream", "SendStreamingMessage"];

    for (let sIdx = 0; sIdx < streamMethods.length; sIdx++) {
      const streamMethod = streamMethods[sIdx];
      const streamPayload =
        streamMethod === "SendStreamingMessage"
          ? {
              jsonrpc: "2.0",
              id: `stream-${runId}`,
              method: "SendStreamingMessage",
              params: {
                message: {
                  role: "ROLE_USER",
                  messageId: `smsg_${runId}`,
                  parts: [{ text: promptUsed }],
                },
              },
            }
          : {
              jsonrpc: "2.0",
              id: `stream-${runId}`,
              method: "message/stream",
              params: {
                message: {
                  kind: "message",
                  role: "user",
                  messageId: `smsg_${runId}`,
                  parts: [{ kind: "text", text: promptUsed }],
                },
              },
            };
      const streamHeaders: Record<string, string> = {
        ...commonHeaders,
        "A2A-Version": streamMethod === "SendStreamingMessage" ? "1.0" : "0.3",
        Accept: "text/event-stream, application/json",
      };
      try {
        const { response, latencyMs } = await timedFetch(
          fetcher,
          rpcEndpointUrl,
          {
            method: "POST",
            headers: streamHeaders,
            body: JSON.stringify(streamPayload),
          },
          timeoutMs,
          allowLocalhost
        );
        const ct = (response.headers.get("content-type") || "").toLowerCase();
        if (response.ok && ct.includes("text/event-stream")) {
          const sse = await readSseProbe(response);
          sseEventCount = sse.eventCount;
          sseTtftMs = latencyMs + sse.firstEventMsOffset;
          streamingVerified = sse.eventCount > 0;
          streamScore = sse.eventCount > 0 ? (sse.hasValidJsonRpcFrame ? 100 : 88) : 50;
          streamDetails.push(
            `SSE stream active (${streamMethod}): TTFT ${sseTtftMs}ms, received ${sse.eventCount} event frame(s), JSON-RPC frames=${sse.hasValidJsonRpcFrame}.`
          );
          transcripts.push({
            stage: "streaming_sse",
            method: "POST",
            url: rpcEndpointUrl,
            rpcMethod: streamMethod,
            httpStatus: response.status,
            latencyMs: sseTtftMs,
            ok: streamingVerified,
            requestPreview: truncatePreview(JSON.stringify(streamPayload), 220),
            responsePreview: sse.sampleData || "text/event-stream (0 data events)",
          });
          break;
        } else {
          const fallbackBody = await readBodyWithByteLimit(response, 8192).catch(() => "");
          const maybeRetry =
            sIdx < streamMethods.length - 1 &&
            (fallbackBody.includes("-32601") || fallbackBody.includes("-32009") || fallbackBody.includes("version"));
          if (maybeRetry) {
            continue;
          }
          if (response.status === 401 || response.status === 402 || response.status === 403) {
            streamScore = 65;
            streamDetails.push(`Streaming endpoint gated by HTTP ${response.status}.`);
          } else {
            streamScore = streamingDeclared ? 35 : 70;
            streamDetails.push(
              `Expected text/event-stream from ${streamMethod} but got HTTP ${response.status} (${ct || "unknown content-type"}).`
            );
          }
          transcripts.push({
            stage: "streaming_sse",
            method: "POST",
            url: rpcEndpointUrl,
            rpcMethod: streamMethod,
            httpStatus: response.status,
            latencyMs,
            ok: false,
            requestPreview: truncatePreview(JSON.stringify(streamPayload), 220),
            responsePreview: truncatePreview(fallbackBody, 260),
          });
          break;
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        streamDetails.push(`SSE probe error: ${msg}`);
        streamScore = streamingDeclared ? 25 : 70;
        break;
      }
    }
  } else {
    streamDetails.push("Agent Card does not declare SSE streaming (streaming=false).");
  }

  stages.push({
    id: "streaming_sse",
    title: "4. SSE Real-Time Streaming (message/stream)",
    status: !shouldTestStream
      ? "skipped"
      : streamingVerified
        ? "pass"
        : streamScore >= 60
          ? "warn"
          : "fail",
    score: clampScore(streamScore),
    latencyMs: sseTtftMs ?? 0,
    summary: streamDetails[0] || "Streaming check completed.",
    details: streamDetails,
  });

  // =========================================================================
  // STAGE 5: Real Performance & Tail-Latency Battery (N Timed Rounds)
  // =========================================================================
  const samplesMs: number[] = [];
  let successRounds = 0;
  const perfStarted = Date.now();

  const probeTargetUrl = rpcGuard.ok && taskExecuted ? rpcEndpointUrl : resolvedCardUrl;
  for (let i = 1; i <= rounds; i++) {
    try {
      if (rpcGuard.ok && taskExecuted && rpcMethodUsed) {
        const usedMethod = rpcMethodUsed as SendMethod;
        const isHttpJson = usedMethod === "HTTP+JSON message:send";
        const perfUrl = isHttpJson
          ? `${rpcEndpointUrl.replace(/\/+$/, "")}/message:send`
          : rpcEndpointUrl;
        const perfPayload =
          !isHttpJson && taskId && tasksGetVerified
            ? {
                jsonrpc: "2.0",
                id: `perf-${i}-${runId}`,
                method: usedMethod === "SendMessage" ? "GetTask" : "tasks/get",
                params: { id: taskId },
              }
            : sendMessagePayload(usedMethod);

        const { response, latencyMs } = await timedFetch(
          fetcher,
          perfUrl,
          {
            method: "POST",
            headers: buildRpcHeaders(usedMethod),
            body: JSON.stringify(perfPayload),
          },
          timeoutMs,
          allowLocalhost
        );
        await response.body?.cancel().catch(() => {});
        samplesMs.push(latencyMs);
        if (response.status < 500) successRounds++;
      } else {
        const { response, latencyMs } = await timedFetch(
          fetcher,
          resolvedCardUrl,
          {
            method: "GET",
            headers: {
              Accept: "application/json",
              "User-Agent": "A2ABench-Runner/2.0 (+https://a2abench.com/en/methodology)",
            },
          },
          timeoutMs,
          allowLocalhost
        );
        await response.body?.cancel().catch(() => {});
        samplesMs.push(latencyMs);
        if (response.ok) successRounds++;
      }
    } catch {
      // failed round reduces successRatePct
    }
  }

  const perfElapsedSec = Math.max(0.001, (Date.now() - perfStarted) / 1000);
  const sortedSamples = [...samplesMs].sort((a, b) => a - b);
  const minMs = sortedSamples[0] ?? 0;
  const p50Ms = computePercentile(sortedSamples, 50);
  const p95Ms = computePercentile(sortedSamples, 95);
  const p99Ms = computePercentile(sortedSamples, 99);
  const avgMs = sortedSamples.length
    ? Math.round(sortedSamples.reduce((a, b) => a + b, 0) / sortedSamples.length)
    : 0;
  const jitterMs = Math.max(0, p95Ms - p50Ms);
  const coldMs = samplesMs[0] ?? 0;
  const warmSamples = samplesMs.slice(1);
  const warmAvgMs = warmSamples.length
    ? Math.round(warmSamples.reduce((a, b) => a + b, 0) / warmSamples.length)
    : coldMs;
  const successRatePct = Math.round((successRounds / rounds) * 1000) / 10;
  const throughputRps = Math.round((successRounds / perfElapsedSec) * 100) / 100;

  const baseLatencyScore = latencyToScore(p95Ms || discoveryTtfbMs);
  const jitterPenalty = jitterMs > 300 ? 10 : jitterMs > 150 ? 5 : 0;
  const performanceScore = clampScore(
    (baseLatencyScore - jitterPenalty) * (successRatePct / 100)
  );

  stages.push({
    id: "performance",
    title: "5. Live Latency & Tail Performance Battery",
    status: successRatePct >= 95 && p95Ms <= 1200 ? "pass" : successRatePct > 0 ? "warn" : "fail",
    score: performanceScore,
    latencyMs: p95Ms,
    summary: `${rounds} live probes (${probeTargetUrl}): P50 ${p50Ms}ms · P95 ${p95Ms}ms · Jitter ${jitterMs}ms · Success ${successRatePct}%.`,
    details: [
      `Samples (ms): [${samplesMs.join(", ")}]`,
      `Cold: ${coldMs}ms | Warm avg: ${warmAvgMs}ms | Throughput: ${throughputRps} req/s`,
      sseTtftMs !== null ? `SSE First-Event TTFT: ${sseTtftMs}ms` : "SSE TTFT: n/a",
    ],
  });

  // =========================================================================
  // STAGE 6: Usage Ergonomics, CORS, Security & x402 Payment Readiness
  // =========================================================================
  let corsPreflightSupported = false;
  let corsAllowOrigin: string | null = null;
  let usageLatencyMs = 0;

  if (rpcGuard.ok) {
    try {
      const { response: optRes, latencyMs: optMs } = await timedFetch(
        fetcher,
        rpcEndpointUrl,
        {
          method: "OPTIONS",
          headers: {
            Origin: "https://a2abench.com",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type, authorization",
          },
        },
        Math.min(3000, timeoutMs)
      );
      usageLatencyMs = optMs;
      await optRes.body?.cancel().catch(() => {});
      corsAllowOrigin = optRes.headers.get("access-control-allow-origin");
      corsPreflightSupported = Boolean(corsAllowOrigin);
      transcripts.push({
        stage: "usage_security",
        method: "OPTIONS",
        url: rpcEndpointUrl,
        httpStatus: optRes.status,
        latencyMs: optMs,
        ok: corsPreflightSupported,
        responsePreview: corsAllowOrigin
          ? `Access-Control-Allow-Origin: ${corsAllowOrigin}`
          : `HTTP ${optRes.status} (no CORS allow-origin header)`,
      });
    } catch {
      // optional preflight
    }
  }

  const usageScore = clampScore(
    cardInspection.protocolScore * 0.35 +
      wireScore * 0.3 +
      (opaqueExecutionClean ? 100 : 40) * 0.2 +
      (corsPreflightSupported ? 100 : 70) * 0.15
  );

  const usageDetails = [
    `Opaque execution hygiene: ${opaqueExecutionClean ? "clean (no stack/prompt leakage)" : "warning (raw error/stack leaked)"}`,
    `Browser / Web Orchestrator CORS: ${corsPreflightSupported ? `supported (${corsAllowOrigin})` : "not declared"}`,
    `Security schemes: ${cardInspection.extracted.authSchemes.join(", ") || "public / none declared"}`,
    `Payment rails: x402=${x402ChallengeDetected}, AP2=${cardInspection.extracted.supportsAP2}`,
  ];

  stages.push({
    id: "usage_security",
    title: "6. Usage Ergonomics, CORS, Security & x402",
    status: usageScore >= 80 && opaqueExecutionClean ? "pass" : usageScore >= 60 ? "warn" : "fail",
    score: usageScore,
    latencyMs: usageLatencyMs,
    summary: usageDetails[0],
    details: usageDetails,
  });

  // =========================================================================
  // Final Rubric v1.1 & 3-Pillar Executive Verdicts
  // =========================================================================
  const functionalityScore = clampScore(
    streamingDeclared ? funcScore * 0.75 + streamScore * 0.25 : funcScore
  );

  const rubricScores: RubricScores = {
    protocol: clampScore(cardInspection.protocolScore * 0.55 + wireScore * 0.45),
    utility: functionalityScore,
    latency: performanceScore,
    reliability: clampScore(successRatePct),
    security: clampScore(
      cardInspection.securityScore * (opaqueExecutionClean ? 1 : 0.75)
    ),
    payment: clampScore(
      x402ChallengeDetected
        ? Math.max(cardInspection.paymentScore, 85)
        : cardInspection.paymentScore
    ),
  };

  const overallScore = computeCompositeScore(rubricScores);
  const effectiveP95 = p95Ms || discoveryTtfbMs;
  const grade = scoreToGrade(overallScore, {
    p95Ms: effectiveP95 > 0 ? effectiveP95 : undefined,
    uptime30d: successRatePct,
  });
  const recommendedTier =
    taskExecuted && nonEmptyOutput && successRatePct >= 80
      ? "L2"
      : cardInspection.protocolScore >= 70
        ? "L1"
        : "L0";

  const performance: PerformanceTelemetry = {
    rounds,
    discoveryTtfbMs,
    minMs,
    p50Ms,
    p95Ms,
    p99Ms,
    avgMs,
    jitterMs,
    coldMs,
    warmAvgMs,
    sseTtftMs,
    sseEventCount,
    successRatePct,
    throughputRps,
    samplesMs,
  };

  const functionality: FunctionalityTelemetry = {
    rpcMethodUsed,
    taskExecuted,
    authOrPaymentGated,
    taskId,
    taskState,
    tasksGetVerified,
    streamingDeclared,
    streamingVerified,
    nonEmptyOutput,
    structuredArtifactsCount,
    outputPreview,
    assertionsTotal: assertionDetails.length,
    assertionsPassed: assertionDetails.filter((a) => a.passed).length,
    assertionDetails,
  };

  const usage: UsageTelemetry = {
    jsonRpcValidEnvelope,
    negativeMethodErrorCode,
    negativeParamsErrorCode,
    corsPreflightSupported,
    corsAllowOrigin,
    authChallengeClean,
    x402ChallengeDetected,
    ap2MandateDeclared: cardInspection.extracted.supportsAP2,
    opaqueExecutionClean,
    protocolVersion: negotiatedProtocolVersion,
    declaredSkillsCount: cardInspection.extracted.skillsCount,
  };

  const connectivityStatus: ConnectivityStatus =
    taskExecuted && nonEmptyOutput
      ? "online_executable"
      : authOrPaymentGated && x402ChallengeDetected
        ? "online_x402_gated"
        : authOrPaymentGated
          ? "online_auth_gated"
          : protocolBinding === "DISCOVERY_ONLY" || !rpcGuard.ok || rpcLastHttpStatus === 404 || rpcLastHttpStatus === 405
            ? "card_only_discovery"
            : successRatePct > 0
              ? "degraded"
              : "unreachable";

  const connectivity: ConnectivityTelemetry = {
    status: connectivityStatus,
    cardReachable: true,
    cardHttpStatus: discoveryHttpStatus || 200,
    tlsValid: resolvedCardUrl.startsWith("https://"),
    redirectHops: discoveryRedirectHops,
    rpcReachable: taskExecuted || authOrPaymentGated || (rpcLastHttpStatus >= 200 && rpcLastHttpStatus < 400),
    rpcHttpStatus: rpcLastHttpStatus,
    protocolBinding,
    negotiatedProtocolVersion,
    negotiatedMethod: rpcMethodUsed,
    corsAllowed: corsPreflightSupported,
    authRequired: authChallengeClean || (authOrPaymentGated && !x402ChallengeDetected),
    paymentRequired: x402ChallengeDetected && authOrPaymentGated,
    cardSha256,
  };

  const reliability: ReliabilityTelemetry = {
    successRatePct,
    roundsPassed: successRounds,
    roundsTotal: rounds,
    jitterMs,
    coldStartPenaltyMs: Math.max(0, coldMs - warmAvgMs),
    lastCheckedAt: executedAt,
  };

  const guidance = buildDecisionGuidance({
    connectivityStatus,
    agentName,
    p50Ms,
    p95Ms,
    successRatePct,
    streamingVerified,
    x402Detected: x402ChallengeDetected,
    ap2Declared: cardInspection.extracted.supportsAP2,
    protocolVersion: negotiatedProtocolVersion,
    binding: protocolBinding,
  });

  return {
    runId,
    mode,
    targetUrl: options.targetUrl,
    resolvedCardUrl,
    rpcEndpointUrl,
    agentSlug: options.agentSlug ?? null,
    agentName,
    provider,
    promptUsed,
    executedAt,
    totalDurationMs: Math.max(1, Date.now() - startedAll),
    recommendedTier,
    overallScore,
    grade,
    verdicts: {
      performance: performanceScore,
      functionality: functionalityScore,
      usage: usageScore,
    },
    rubricScores,
    stages,
    performance,
    functionality,
    usage,
    connectivity,
    reliability,
    guidance,
    cardSha256,
    cardInspection,
    transcripts,
  };
}
