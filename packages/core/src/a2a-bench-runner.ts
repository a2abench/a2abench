import { inspectAgentCardObject } from "./a2a-validator.ts";
import { clampScore, computeCompositeScore, latencyToScore, scoreToGrade } from "./scoring.ts";
import { isBlockedIpOrHost, readBodyWithByteLimit, resolveSafeCardTargets } from "./ssrf-guard.ts";
import type {
  A2ACardInspectionResult,
  BenchmarkStageResult,
  FunctionalityTelemetry,
  LiveBenchmarkResult,
  PerformanceTelemetry,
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

async function timedFetch(
  fetcher: BenchmarkFetchFn,
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<{ response: Response; latencyMs: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const started = Date.now();
  try {
    const response = await fetcher(url, {
      ...init,
      redirect: "manual",
      signal: controller.signal,
    });
    const latencyMs = Math.max(1, Date.now() - started);
    return { response, latencyMs };
  } finally {
    clearTimeout(timer);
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
  let discoveryError = "";

  if (!targets.ok) {
    discoveryError = targets.error || "Target URL rejected by SSRF policy.";
  } else {
    for (const candidate of targets.candidateUrls) {
      try {
        const { response, latencyMs } = await timedFetch(
          fetcher,
          candidate,
          {
            method: "GET",
            headers: {
              Accept: "application/json, */*;q=0.1",
              "User-Agent": "A2ABench-Runner/2.0 (+https://a2abench.com/en/methodology)",
            },
          },
          timeoutMs
        );
        discoveryTtfbMs = latencyMs;
        if (!response.ok) {
          const preview = await readBodyWithByteLimit(response, 4096).catch(() => "");
          transcripts.push({
            stage: "discovery",
            method: "GET",
            url: candidate,
            httpStatus: response.status,
            latencyMs,
            ok: false,
            responsePreview: truncatePreview(preview || `HTTP ${response.status}`),
            error: `HTTP ${response.status}`,
          });
          discoveryError = `HTTP ${response.status} from ${candidate}`;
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
            url: candidate,
            httpStatus: response.status,
            latencyMs,
            ok: false,
            responsePreview: truncatePreview(rawText),
            error: "Non-JSON response",
          });
          discoveryError = `Non-JSON payload from ${candidate}`;
          continue;
        }

        resolvedCardUrl = candidate;
        cardInspection = inspectAgentCardObject({
          inputUrl: options.targetUrl,
          resolvedCardUrl: candidate,
          card: parsed,
          fetchedLive: true,
          httpStatus: response.status,
          ttfbMs: latencyMs,
          tlsValid: candidate.startsWith("https://"),
        });
        transcripts.push({
          stage: "discovery",
          method: "GET",
          url: candidate,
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
      cardInspection: null,
      transcripts,
    };
  }

  const rpcEndpointUrl = cardInspection.extracted.endpointUrl;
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
    summary: `Fetched ${resolvedCardUrl} in ${discoveryTtfbMs}ms (${discoveryPassCount}/${cardInspection.checks.length} schema checks passed).`,
    details: [
      `Agent: ${agentName} v${cardInspection.extracted.version || "unknown"}`,
      `RPC Endpoint: ${rpcEndpointUrl || "missing"}`,
      `Skills: ${cardInspection.extracted.skillsCount} | Streaming: ${cardInspection.extracted.supportsStreaming} | x402: ${cardInspection.extracted.supportsX402} | AP2: ${cardInspection.extracted.supportsAP2}`,
    ],
  });

  const rpcGuard = rpcEndpointUrl
    ? isRpcUrlAllowed(rpcEndpointUrl, allowLocalhost)
    : { ok: false, error: "No A2A RPC endpoint declared in Agent Card." };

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

  if (rpcGuard.ok) {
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
        timeoutMs
      );
      wireLatencyMs = latencyMs;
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
        const badParamsPayload = {
          jsonrpc: "2.0",
          id: `probe-params-${runId}`,
          method: "message/send",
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
            timeoutMs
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
            rpcMethod: "message/send (malformed params)",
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

  const sendMessagePayload = (methodName: "message/send" | "tasks/send") => ({
    jsonrpc: "2.0",
    id: `func-${runId}`,
    method: methodName,
    params: {
      message: {
        role: "user",
        messageId: `msg_${runId}`,
        parts: [{ kind: "text", text: promptUsed }],
      },
    },
  });

  if (rpcGuard.ok) {
    const methodsToTry: Array<"message/send" | "tasks/send"> = ["message/send", "tasks/send"];
    for (const rpcMethod of methodsToTry) {
      const payload = sendMessagePayload(rpcMethod);
      try {
        const { response, latencyMs } = await timedFetch(
          fetcher,
          rpcEndpointUrl,
          {
            method: "POST",
            headers: commonHeaders,
            body: JSON.stringify(payload),
          },
          timeoutMs
        );
        funcLatencyMs = latencyMs;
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
            url: rpcEndpointUrl,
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

        // If message/send returns -32601, retry with v0.2 alias tasks/send
        if (
          rpcMethod === "message/send" &&
          parsed &&
          isRecord(parsed.error) &&
          parsed.error.code === -32601
        ) {
          transcripts.push({
            stage: "functionality",
            method: "POST",
            url: rpcEndpointUrl,
            rpcMethod,
            httpStatus: response.status,
            latencyMs,
            ok: false,
            requestPreview: truncatePreview(JSON.stringify(payload), 220),
            responsePreview: truncatePreview(bodyText, 240),
            error: "Method -32601, retrying with tasks/send",
          });
          continue;
        }

        if (response.ok && parsed && parsed.result !== undefined) {
          jsonRpcValidEnvelope = parsed.jsonrpc === "2.0" || jsonRpcValidEnvelope;
          rpcMethodUsed = rpcMethod;
          taskExecuted = true;

          const extracted = extractTextFromA2AResult(parsed.result);
          taskId = extracted.taskId;
          taskState = extracted.taskState;
          structuredArtifactsCount = extracted.artifactsCount;
          outputPreview = truncatePreview(extracted.outputText, 500);
          nonEmptyOutput = extracted.outputText.length > 0;

          // Score functional execution objectively
          let score = 45; // Valid JSON-RPC 2.0 result
          if (nonEmptyOutput) score += 25;
          if (
            taskState &&
            ["completed", "working", "submitted", "input-required"].includes(taskState.toLowerCase())
          ) {
            score += 15;
          }
          if (structuredArtifactsCount > 0) score += 10;

          // Verify stateful `tasks/get` if a task ID was returned
          if (taskId) {
            const getPayload = {
              jsonrpc: "2.0",
              id: `get-${runId}`,
              method: "tasks/get",
              params: { id: taskId },
            };
            try {
              const { response: gRes, latencyMs: gMs } = await timedFetch(
                fetcher,
                rpcEndpointUrl,
                {
                  method: "POST",
                  headers: commonHeaders,
                  body: JSON.stringify(getPayload),
                },
                timeoutMs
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
                funcDetails.push(`Stateful tasks/get verified for task ${taskId} in ${gMs}ms.`);
              }
              transcripts.push({
                stage: "functionality",
                method: "POST",
                url: rpcEndpointUrl,
                rpcMethod: "tasks/get",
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
            url: rpcEndpointUrl,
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
        funcDetails.push(`HTTP ${response.status} from ${rpcMethod} without valid JSON-RPC result.`);
        transcripts.push({
          stage: "functionality",
          method: "POST",
          url: rpcEndpointUrl,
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
          url: rpcEndpointUrl,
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

  if (shouldTestStream) {
    const streamPayload = {
      jsonrpc: "2.0",
      id: `stream-${runId}`,
      method: "message/stream",
      params: {
        message: {
          role: "user",
          messageId: `smsg_${runId}`,
          parts: [{ kind: "text", text: promptUsed }],
        },
      },
    };
    try {
      const { response, latencyMs } = await timedFetch(
        fetcher,
        rpcEndpointUrl,
        {
          method: "POST",
          headers: {
            ...commonHeaders,
            Accept: "text/event-stream, application/json",
          },
          body: JSON.stringify(streamPayload),
        },
        timeoutMs
      );
      const ct = (response.headers.get("content-type") || "").toLowerCase();
      if (response.ok && ct.includes("text/event-stream")) {
        const sse = await readSseProbe(response);
        sseEventCount = sse.eventCount;
        sseTtftMs = latencyMs + sse.firstEventMsOffset;
        streamingVerified = sse.eventCount > 0;
        streamScore = sse.eventCount > 0 ? (sse.hasValidJsonRpcFrame ? 100 : 88) : 50;
        streamDetails.push(
          `SSE stream active: TTFT ${sseTtftMs}ms, received ${sse.eventCount} event frame(s), JSON-RPC frames=${sse.hasValidJsonRpcFrame}.`
        );
        transcripts.push({
          stage: "streaming_sse",
          method: "POST",
          url: rpcEndpointUrl,
          rpcMethod: "message/stream",
          httpStatus: response.status,
          latencyMs: sseTtftMs,
          ok: streamingVerified,
          requestPreview: truncatePreview(JSON.stringify(streamPayload), 220),
          responsePreview: sse.sampleData || "text/event-stream (0 data events)",
        });
      } else {
        const fallbackBody = await readBodyWithByteLimit(response, 8192).catch(() => "");
        if (response.status === 401 || response.status === 402 || response.status === 403) {
          streamScore = 65;
          streamDetails.push(`Streaming endpoint gated by HTTP ${response.status}.`);
        } else {
          streamScore = streamingDeclared ? 35 : 70;
          streamDetails.push(
            `Expected text/event-stream but got HTTP ${response.status} (${ct || "unknown content-type"}).`
          );
        }
        transcripts.push({
          stage: "streaming_sse",
          method: "POST",
          url: rpcEndpointUrl,
          rpcMethod: "message/stream",
          httpStatus: response.status,
          latencyMs,
          ok: false,
          requestPreview: truncatePreview(JSON.stringify(streamPayload), 220),
          responsePreview: truncatePreview(fallbackBody, 260),
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      streamDetails.push(`SSE probe error: ${msg}`);
      streamScore = streamingDeclared ? 25 : 70;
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

  const probeTargetUrl = rpcGuard.ok ? rpcEndpointUrl : resolvedCardUrl;
  for (let i = 1; i <= rounds; i++) {
    try {
      if (rpcGuard.ok && taskExecuted && rpcMethodUsed) {
        const perfPayload = taskId && tasksGetVerified
          ? {
              jsonrpc: "2.0",
              id: `perf-${i}-${runId}`,
              method: "tasks/get",
              params: { id: taskId },
            }
          : sendMessagePayload(rpcMethodUsed as "message/send" | "tasks/send");

        const { response, latencyMs } = await timedFetch(
          fetcher,
          rpcEndpointUrl,
          {
            method: "POST",
            headers: commonHeaders,
            body: JSON.stringify(perfPayload),
          },
          timeoutMs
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
          timeoutMs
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
  const grade = scoreToGrade(overallScore);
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
    protocolVersion:
      asString(cardInspection.rawCard?.protocolVersion) ||
      (Array.isArray(cardInspection.rawCard?.supportedInterfaces) ? "1.0" : "0.3.0"),
    declaredSkillsCount: cardInspection.extracted.skillsCount,
  };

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
    cardInspection,
    transcripts,
  };
}
