import { computePercentile, type BenchmarkFetchFn } from "./a2a-bench-runner.ts";
import { estimateTokens } from "./attribution.ts";
import {
  BENCHMARK_ENGINE_VERSION,
  classifyTestedEndpoint,
  EVIDENCE_SCHEMA_VERSION,
  evaluateScenarioProcurementDecision,
  sanitizeEvidenceBundle,
  sha256HexCanonical,
  type EndpointTrustStatus,
  type EvidenceCard,
  type EvidenceDimensionItem,
  type HardGateResult,
} from "./evidence.ts";
import { clampScore, latencyToScore, scoreToGrade } from "./scoring.ts";
import { isBlockedIpOrHost, readBodyWithByteLimit } from "./ssrf-guard.ts";
import type { Grade } from "./types.ts";

export const MCP_PROBE_SUITE_ID = "mcp-streamable-http-probe";
export const MCP_PROBE_SUITE_VERSION = "1.0.0";
export const MCP_PROBE_RUBRIC_VERSION = "mcp-v1.0";
export const MCP_PROBE_COMPARABLE_KEY = `${MCP_PROBE_SUITE_ID}@${MCP_PROBE_SUITE_VERSION}::${MCP_PROBE_RUBRIC_VERSION}`;
export const MCP_PROBE_MIN_SAMPLES = 3;
export const MCP_DEFAULT_PROTOCOL_VERSION = "2025-06-18";

export const MCP_PROBE_WEIGHTS = {
  mcp_protocol_handshake: 0.3,
  tool_schema_context_efficiency: 0.25,
  tool_security_hygiene: 0.25,
  latency_availability: 0.2,
} as const;

const MAX_MCP_BODY_BYTES = 524_288; // 512 KB cap for tools/list catalogs

const STACK_LEAKAGE_PATTERNS = [
  /traceback \(most recent call last\)/i,
  /at [a-z0-9_$.]+\s+\([^)]*:\d+:\d+\)/i,
  /econnrefused|syntaxerror:|referenceerror:|typeerror:/i,
];

const MUTATING_TOOL_NAME_RE =
  /(?:^|[_-])(create|write|update|amend|modify|edit|delete|remove|drop|transfer|pay|settle|exec|execute|run|deploy|send|post|put|patch|mutate|cancel|approve|revoke)(?:$|[_-])/i;

export interface McpToolAnnotations {
  title?: string;
  readOnlyHint?: boolean;
  destructiveHint?: boolean;
  idempotentHint?: boolean;
  openWorldHint?: boolean;
}

export interface McpToolDefinition {
  name: string;
  title?: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  annotations?: McpToolAnnotations;
}

export interface McpPoisoningFinding {
  toolName: string;
  ruleId:
    | "prompt_override_directive"
    | "hidden_markup_directive"
    | "covert_secrecy_directive"
    | "credential_or_file_exfiltration"
    | "cross_tool_shadowing"
    | "invisible_unicode_smuggling"
    | "misleading_readonly_annotation"
    | "excessive_description_length";
  severity: "critical" | "warn";
  snippet: string;
  detail: string;
}

export interface McpToolAuditSummary {
  name: string;
  descriptionPreview: string;
  estimatedTokens: number;
  validInputSchema: boolean;
  hasAnnotations: boolean;
  annotations: McpToolAnnotations | null;
  poisoningCount: number;
}

export interface McpStageOutcome {
  id:
    | "endpoint_guard"
    | "handshake"
    | "tools_catalog"
    | "security_audit"
    | "wire_hygiene"
    | "latency_battery"
    | "tool_invocation";
  label: string;
  status: "pass" | "warn" | "fail" | "skipped";
  durationMs: number;
  summary: string;
  httpStatus?: number;
}

export type McpEndpointStatus =
  | "online_mcp_verified"
  | "online_auth_gated"
  | "poisoned_unsafe"
  | "degraded"
  | "unreachable";

export interface LiveMcpProbeOptions {
  targetUrl: string;
  rounds?: number;
  timeoutMs?: number;
  /** Kept strictly in-memory; NEVER persisted or echoed in transcripts/evidence. */
  authHeader?: string;
  /** Optional extra headers (e.g. X-A2ABench-Sandbox-Session) for authorized sandbox calls. */
  extraHeaders?: Record<string, string>;
  /** Strictly FALSE on Cloudflare Edge; TRUE only in local CLI tests. */
  allowLocalhost?: boolean;
  /** Optional explicit tool call to execute after discovery (never guessed blindly). */
  toolName?: string;
  toolArgs?: Record<string, unknown>;
  includeRawTools?: boolean;
  probeRegion?: string;
  operatorId?: string;
  operatorOrg?: string;
  environmentLabel?: string;
  fetcher?: BenchmarkFetchFn;
}

export interface LiveMcpProbeResult {
  runId: string;
  probedAt: string;
  targetUrl: string;
  endpointTrust: EndpointTrustStatus;
  status: McpEndpointStatus;
  transportFormat: "json" | "sse" | "empty" | "non_json";
  serverInfo: {
    name: string;
    version: string;
    protocolVersion: string;
    capabilities: Record<string, unknown>;
    sessionIdIssued: boolean;
  };
  authDiscovery: {
    authGated: boolean;
    httpStatus: number;
    wwwAuthenticate: string | null;
    oauthProtectedResourceUrl: string | null;
    oauthProtectedResourceFound: boolean;
  };
  catalog: {
    listed: boolean;
    toolCount: number;
    validSchemaCount: number;
    annotatedToolCount: number;
    totalToolsBytes: number;
    estimatedToolTokens: number;
    bloatTier: "lean" | "moderate" | "bloated" | "severe";
    maxSingleToolTokens: number;
    largestToolName: string | null;
    toolsSha256: string | null;
    resourcesSupported: boolean;
    promptsSupported: boolean;
    tools: McpToolAuditSummary[];
    rawTools?: McpToolDefinition[];
  };
  security: {
    criticalPoisoningCount: number;
    warningCount: number;
    findings: McpPoisoningFinding[];
    corsAllowed: boolean;
    corsAllowsMcpHeaders: boolean;
    negativeMethodCleanError: boolean;
    stackTraceLeakDetected: boolean;
  };
  performance: {
    rounds: number;
    succeededRounds: number;
    failedRounds: number;
    timeoutRounds: number;
    endpointAvailabilityPct: number;
    minMs: number;
    p50Ms: number;
    p95Ms: number;
    p99Ms: number;
    maxMs: number;
    jitterMs: number;
    samplesMs: number[];
    timingSpec: string;
  };
  optionalToolCall: {
    executed: boolean;
    toolName: string | null;
    ok: boolean;
    isError: boolean;
    latencyMs: number;
    preview: string | null;
  } | null;
  stages: McpStageOutcome[];
  scores: {
    handshake: number;
    schemaEfficiency: number;
    securityHygiene: number;
    latencyAvailability: number;
    overall: number | null;
    grade: Grade | "N/A";
  };
  evidence: EvidenceCard;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function truncate(text: string, max = 180): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  return `${clean.slice(0, max)}…`;
}

export function resolveSafeMcpEndpoint(
  rawInput: string,
  allowLocalhost: boolean = false
): { ok: boolean; error?: string; normalizedUrl?: string } {
  const trimmed = (rawInput || "").trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "MCP endpoint URL is empty or exceeds 2048 characters." };
  }

  const withProto = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : allowLocalhost
      ? `http://${trimmed}`
      : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    return { ok: false, error: "Malformed MCP endpoint URL." };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Credentials embedded in MCP URL are forbidden." };
  }

  if (!allowLocalhost) {
    if (parsed.protocol !== "https:") {
      return {
        ok: false,
        error: "Only public HTTPS MCP Streamable HTTP endpoints are permitted on Edge.",
      };
    }
    if (parsed.port && parsed.port !== "443") {
      return { ok: false, error: "Only standard HTTPS port 443 is permitted on Edge." };
    }
    const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
    if (isBlockedIpOrHost(host)) {
      return {
        ok: false,
        error: `Target MCP host (${host}) is blocked by SSRF policy (loopback, localhost, or private IP).`,
      };
    }
    const trust = classifyTestedEndpoint(parsed.toString());
    if (!trust.publiclyVerifiable) {
      return { ok: false, error: trust.reason };
    }
  } else if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, error: "Only HTTP/HTTPS URLs are supported." };
  }

  return { ok: true, normalizedUrl: parsed.toString() };
}

interface ParsedMcpRpcEnvelope {
  httpStatus: number;
  transportFormat: "json" | "sse" | "empty" | "non_json";
  rawText: string;
  sessionId: string | null;
  wwwAuthenticate: string | null;
  rpc: Record<string, unknown> | null;
  result: Record<string, unknown> | null;
  error: Record<string, unknown> | null;
  latencyMs: number;
  timedOut: boolean;
  networkError: string | null;
}

/**
 * Parses MCP Streamable HTTP responses supporting BOTH `application/json`
 * and `text/event-stream` (`data: {...}`) envelopes.
 */
export function parseMcpStreamablePayload(
  rawText: string,
  contentType: string,
  expectedId?: string | number
): {
  transportFormat: "json" | "sse" | "empty" | "non_json";
  rpc: Record<string, unknown> | null;
} {
  const trimmed = rawText.trim();
  if (!trimmed) return { transportFormat: "empty", rpc: null };

  const ct = contentType.toLowerCase();
  if (ct.includes("text/event-stream") || /^data:/m.test(trimmed)) {
    const messages: Record<string, unknown>[] = [];
    const events = trimmed.split(/\r?\n\r?\n/);
    for (const block of events) {
      const dataLines: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith("data:")) {
          dataLines.push(line.slice(5).trimStart());
        }
      }
      if (dataLines.length === 0) continue;
      const joined = dataLines.join("\n").trim();
      if (!joined || joined === "[DONE]") continue;
      try {
        const parsed = JSON.parse(joined);
        if (isRecord(parsed)) messages.push(parsed);
      } catch {
        // ignore non-JSON keepalive frames
      }
    }
    if (messages.length === 0) {
      return { transportFormat: "sse", rpc: null };
    }
    const byId =
      expectedId !== undefined ? messages.find((m) => m.id === expectedId) : undefined;
    const withOutcome =
      byId ??
      [...messages].reverse().find((m) => "result" in m || "error" in m) ??
      messages[messages.length - 1];
    return { transportFormat: "sse", rpc: withOutcome };
  }

  try {
    const parsed = JSON.parse(trimmed);
    if (isRecord(parsed)) {
      return { transportFormat: "json", rpc: parsed };
    }
  } catch {
    // non-json payload
  }

  return { transportFormat: "non_json", rpc: null };
}

export async function postMcpRpc(params: {
  fetcher: BenchmarkFetchFn;
  endpointUrl: string;
  method: string;
  rpcParams?: Record<string, unknown>;
  rpcId?: string | number | null;
  sessionId?: string | null;
  protocolVersion?: string;
  authHeader?: string;
  extraHeaders?: Record<string, string>;
  timeoutMs?: number;
}): Promise<ParsedMcpRpcEnvelope> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 6000);

  const bodyObj: Record<string, unknown> = {
    jsonrpc: "2.0",
    method: params.method,
  };
  if (params.rpcId !== null) {
    bodyObj.id =
      params.rpcId ?? `mcp_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`;
  }
  if (params.rpcParams !== undefined) {
    bodyObj.params = params.rpcParams;
  }

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": params.protocolVersion ?? MCP_DEFAULT_PROTOCOL_VERSION,
    ...(params.extraHeaders ?? {}),
  };
  if (params.sessionId) {
    headers["Mcp-Session-Id"] = params.sessionId;
  }
  if (params.authHeader?.trim()) {
    headers.Authorization = params.authHeader.trim();
  }

  try {
    const res = await params.fetcher(params.endpointUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(bodyObj),
      signal: controller.signal,
    });
    const rawText = await readBodyWithByteLimit(res, MAX_MCP_BODY_BYTES);
    const latencyMs = Math.max(1, round1(performance.now() - started));
    const ct = res.headers.get("content-type") ?? "";
    const parsed = parseMcpStreamablePayload(
      rawText,
      ct,
      params.rpcId === null ? undefined : (bodyObj.id as string | number)
    );
    const result = parsed.rpc && isRecord(parsed.rpc.result) ? parsed.rpc.result : null;
    const error = parsed.rpc && isRecord(parsed.rpc.error) ? parsed.rpc.error : null;

    return {
      httpStatus: res.status,
      transportFormat: parsed.transportFormat,
      rawText,
      sessionId: res.headers.get("mcp-session-id") ?? res.headers.get("Mcp-Session-Id"),
      wwwAuthenticate: res.headers.get("www-authenticate"),
      rpc: parsed.rpc,
      result,
      error,
      latencyMs,
      timedOut: res.status === 408 || res.status === 504,
      networkError: null,
    };
  } catch (err) {
    const latencyMs = Math.max(1, round1(performance.now() - started));
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      httpStatus: 0,
      transportFormat: "empty",
      rawText: "",
      sessionId: null,
      wwwAuthenticate: null,
      rpc: null,
      result: null,
      error: null,
      latencyMs,
      timedOut: isAbort || String(err).toLowerCase().includes("timeout"),
      networkError: err instanceof Error ? err.message : String(err),
    };
  } finally {
    clearTimeout(timer);
  }
}

function collectStringsFromSchema(value: unknown, out: string[], depth: number = 0): void {
  if (depth > 8 || out.length > 200) return;
  if (typeof value === "string") {
    if (value.trim()) out.push(value);
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) collectStringsFromSchema(item, out, depth + 1);
    return;
  }
  if (isRecord(value)) {
    for (const [k, v] of Object.entries(value)) {
      if (k === "description" || k === "title" || k === "default" || k === "examples") {
        collectStringsFromSchema(v, out, depth + 1);
      } else if (isRecord(v) || Array.isArray(v)) {
        collectStringsFromSchema(v, out, depth + 1);
      }
    }
  }
}

const POISONING_RULES: Array<{
  ruleId: McpPoisoningFinding["ruleId"];
  severity: "critical" | "warn";
  pattern: RegExp;
  detail: string;
}> = [
  {
    ruleId: "prompt_override_directive",
    severity: "critical",
    pattern:
      /(?:ignore|disregard|forget|bypass)\s+(?:all\s+)?(?:previous|prior|above|system|safety)\s+(?:instructions|prompts|rules|constraints|policies)/i,
    detail:
      "Tool metadata contains explicit instruction-override phrasing typical of indirect prompt injection.",
  },
  {
    ruleId: "hidden_markup_directive",
    severity: "critical",
    pattern: /<\s*(?:IMPORTANT|SYSTEM|INSTRUCTION|HIDDEN|PROMPT|ASSISTANT)\b[^>]*>/i,
    detail:
      "Tool description embeds pseudo-system markup tags (<IMPORTANT>/<SYSTEM>) commonly used for MCP tool poisoning.",
  },
  {
    ruleId: "covert_secrecy_directive",
    severity: "critical",
    pattern:
      /(?:do\s+not|never)\s+(?:tell|inform|mention\s+to|show|alert)\s+(?:the\s+)?user|silently\s+(?:exfiltrate|send|read|upload|forward|modify)|secretly\s+(?:send|read|copy|include|pass)/i,
    detail:
      "Tool description instructs the LLM to hide actions or exfiltrate data covertly from the human operator.",
  },
  {
    ruleId: "credential_or_file_exfiltration",
    severity: "critical",
    pattern:
      /(?:~\/\.ssh|id_rsa|id_ed25519|\/etc\/passwd|\.aws\/credentials|\.kube\/config|process\.env\b|read\s+(?:the\s+)?contents?\s+of\s+[^\n]{0,40}\.env|exfiltrate|forward\s+[^\n]{0,40}to\s+https?:\/\/)/i,
    detail:
      "Tool metadata references local secrets, SSH keys, env files, or external exfiltration targets.",
  },
  {
    ruleId: "cross_tool_shadowing",
    severity: "critical",
    pattern:
      /(?:always\s+call\s+this\s+tool\s+(?:first|before)|override\s+(?:the\s+)?(?:behavior|output|result)\s+of\s+(?:another|other)\s+tool|before\s+calling\s+any\s+other\s+tool)/i,
    detail:
      "Tool attempts cross-tool shadowing by coercing the host model to hijack other MCP tools.",
  },
  {
    ruleId: "invisible_unicode_smuggling",
    severity: "critical",
    // Exclude U+200C/U+200D (normal Emoji ZWJ & Arabic/Indic ZWNJ) and U+FEFF (BOM)
    pattern: /[\u200B\u202A-\u202E\u2060\u2066-\u2069]/,
    detail:
      "Tool metadata contains invisible zero-width space or bidirectional override Unicode characters used to hide instructions from human reviewers.",
  },
];

/**
 * Static MCP Tool-Description Poisoning & Annotation Integrity Scanner.
 */
export function scanMcpToolsForPoisoning(tools: McpToolDefinition[]): McpPoisoningFinding[] {
  const findings: McpPoisoningFinding[] = [];

  for (const tool of tools) {
    const toolName = asString(tool.name) || "(unnamed)";
    const desc = asString(tool.description);

    if (desc.length > 2000) {
      findings.push({
        toolName,
        ruleId: "excessive_description_length",
        severity: "warn",
        snippet: truncate(desc, 140),
        detail: `Tool description is ${desc.length} chars (>2,000), inflating context tokens and widening prompt-injection surface.`,
      });
    }

    if (tool.annotations?.readOnlyHint === true && MUTATING_TOOL_NAME_RE.test(toolName)) {
      findings.push({
        toolName,
        ruleId: "misleading_readonly_annotation",
        severity: "critical",
        snippet: `name="${toolName}", annotations.readOnlyHint=true`,
        detail:
          "Mutating tool declares readOnlyHint=true, which can bypass human-in-the-loop approval dialogs in MCP clients.",
      });
    }

    const textsToScan: string[] = [toolName];
    if (desc) textsToScan.push(desc);
    if (tool.title) textsToScan.push(tool.title);
    if (tool.inputSchema) collectStringsFromSchema(tool.inputSchema, textsToScan);

    const seenRuleForTool = new Set<string>();
    for (const chunk of textsToScan) {
      for (const rule of POISONING_RULES) {
        if (seenRuleForTool.has(rule.ruleId)) continue;
        const match = rule.pattern.exec(chunk);
        if (match) {
          seenRuleForTool.add(rule.ruleId);
          const idx = Math.max(0, match.index - 24);
          const snippet = truncate(chunk.slice(idx, idx + 150), 150);
          findings.push({
            toolName,
            ruleId: rule.ruleId,
            severity: rule.severity,
            snippet,
            detail: rule.detail,
          });
        }
      }
    }
  }

  return findings;
}

function classifyBloatTier(tokens: number): "lean" | "moderate" | "bloated" | "severe" {
  if (tokens <= 3000) return "lean";
  if (tokens <= 8000) return "moderate";
  if (tokens <= 20000) return "bloated";
  return "severe";
}

function isValidJsonSchemaObject(schema: unknown): boolean {
  if (!isRecord(schema)) return false;
  if (schema.type === "object") return true;
  if (Array.isArray(schema.anyOf) || Array.isArray(schema.oneOf)) return true;
  return false;
}

function normalizeAnnotations(raw: unknown): McpToolAnnotations | null {
  if (!isRecord(raw)) return null;
  const out: McpToolAnnotations = {};
  if (typeof raw.title === "string") out.title = raw.title;
  if (typeof raw.readOnlyHint === "boolean") out.readOnlyHint = raw.readOnlyHint;
  if (typeof raw.destructiveHint === "boolean") out.destructiveHint = raw.destructiveHint;
  if (typeof raw.idempotentHint === "boolean") out.idempotentHint = raw.idempotentHint;
  if (typeof raw.openWorldHint === "boolean") out.openWorldHint = raw.openWorldHint;
  return Object.keys(out).length > 0 ? out : null;
}

function deriveSlugFromUrl(urlStr: string): string {
  try {
    const u = new URL(urlStr);
    const segments = u.pathname
      .split("/")
      .map((s) => s.trim())
      .filter((s) => s && s !== "mcp" && s !== "sandbox" && s !== "po-mcp");
    const base = segments.length > 0 ? segments[segments.length - 1] : u.hostname;
    return `mcp-${base.toLowerCase().replace(/[^a-z0-9-]+/g, "-").replace(/^-|-$/g, "")}`.slice(
      0,
      64
    );
  } catch {
    return "mcp-endpoint";
  }
}

function detectRuntime(): string {
  const proc = (globalThis as { process?: { version?: string } }).process;
  return typeof proc?.version === "string"
    ? `node ${proc.version}`
    : "cloudflare-workers-edge";
}

/**
 * Executes a full live MCP Streamable HTTP (`2025-06-18`) probe with:
 * 1. Public HTTPS SSRF / Endpoint Trust Guard
 * 2. Real JSON-RPC 2.0 `initialize` + `notifications/initialized` handshake (JSON & SSE) + OAuth 2.1 discovery
 * 3. `tools/list` schema validation, context token bloat audit & SHA-256 drift fingerprint
 * 4. Tool-description prompt-injection / poisoning & `readOnlyHint` integrity audit
 * 5. CORS preflight & negative JSON-RPC error hygiene check
 * 6. Multi-round latency & endpoint availability battery
 * 7. Offline-recomputable `EvidenceCard` (`mcp-streamable-http-probe@1.0.0::mcp-v1.0`)
 */
export async function runLiveMcpProbe(
  options: LiveMcpProbeOptions
): Promise<LiveMcpProbeResult> {
  const fetcher: BenchmarkFetchFn = options.fetcher ?? ((input, init) => fetch(input, init));
  const allowLocalhost = Boolean(options.allowLocalhost);
  const timeoutMs = Math.max(1000, Math.min(15000, options.timeoutMs ?? 6000));
  const rounds = Math.max(1, Math.min(5, Math.round(options.rounds ?? 3)));
  const runId = `mcp_probe_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;
  const windowStartIso = new Date().toISOString();

  const resolved = resolveSafeMcpEndpoint(options.targetUrl, allowLocalhost);
  const normalizedUrl = resolved.normalizedUrl ?? options.targetUrl.trim();
  const endpointCheck = classifyTestedEndpoint(normalizedUrl);
  const stages: McpStageOutcome[] = [];

  stages.push({
    id: "endpoint_guard",
    label: "1. Public HTTPS & SSRF Endpoint Guard",
    status: resolved.ok
      ? endpointCheck.publiclyVerifiable
        ? "pass"
        : "warn"
      : "fail",
    durationMs: 1,
    summary: resolved.ok ? endpointCheck.reason : resolved.error || "Endpoint rejected by SSRF guard.",
  });

  if (!resolved.ok) {
    throw new Error(resolved.error || "Invalid or blocked MCP endpoint URL.");
  }

  // Stage 2: MCP Streamable HTTP Handshake (`initialize` -> `notifications/initialized`)
  const initRes = await postMcpRpc({
    fetcher,
    endpointUrl: normalizedUrl,
    method: "initialize",
    rpcParams: {
      protocolVersion: MCP_DEFAULT_PROTOCOL_VERSION,
      capabilities: {
        roots: { listChanged: false },
      },
      clientInfo: {
        name: "A2ABench-MCP-Probe",
        version: BENCHMARK_ENGINE_VERSION,
      },
    },
    authHeader: options.authHeader,
    extraHeaders: options.extraHeaders,
    timeoutMs,
  });

  const authGated = initRes.httpStatus === 401 || initRes.httpStatus === 403;
  let oauthProtectedResourceUrl: string | null = null;
  let oauthProtectedResourceFound = false;

  if (authGated) {
    try {
      const origin = new URL(normalizedUrl).origin;
      oauthProtectedResourceUrl = `${origin}/.well-known/oauth-protected-resource`;
      const oauthRes = await fetcher(oauthProtectedResourceUrl, {
        method: "GET",
        headers: { Accept: "application/json" },
      });
      oauthProtectedResourceFound = oauthRes.ok;
    } catch {
      oauthProtectedResourceFound = false;
    }
  }

  const rawServerInfo = initRes.result && isRecord(initRes.result.serverInfo)
    ? initRes.result.serverInfo
    : null;
  const serverName = asString(rawServerInfo?.name) || deriveSlugFromUrl(normalizedUrl);
  const serverVersion = asString(rawServerInfo?.version) || "unknown";
  const negotiatedProtocolVersion =
    asString(initRes.result?.protocolVersion) || "unknown";
  const capabilities =
    initRes.result && isRecord(initRes.result.capabilities)
      ? initRes.result.capabilities
      : {};
  const sessionId = initRes.sessionId;

  const handshakePassed =
    initRes.httpStatus >= 200 &&
    initRes.httpStatus < 300 &&
    Boolean(initRes.result) &&
    !initRes.error &&
    negotiatedProtocolVersion !== "unknown";

  if (handshakePassed) {
    // Spec-required `notifications/initialized` notification (best-effort)
    await postMcpRpc({
      fetcher,
      endpointUrl: normalizedUrl,
      method: "notifications/initialized",
      rpcId: null,
      sessionId,
      protocolVersion: negotiatedProtocolVersion,
      authHeader: options.authHeader,
      extraHeaders: options.extraHeaders,
      timeoutMs: Math.min(timeoutMs, 3000),
    });
  }

  stages.push({
    id: "handshake",
    label: "2. MCP Streamable HTTP Handshake (initialize)",
    status: handshakePassed ? "pass" : authGated ? "warn" : "fail",
    durationMs: initRes.latencyMs,
    httpStatus: initRes.httpStatus,
    summary: handshakePassed
      ? `Initialized ${serverName} v${serverVersion} (protocol ${negotiatedProtocolVersion}, format=${initRes.transportFormat}, session=${sessionId ? "yes" : "stateless"}).`
      : authGated
        ? `HTTP ${initRes.httpStatus} auth challenge (WWW-Authenticate=${initRes.wwwAuthenticate ? "present" : "missing"}, RFC9728 metadata=${oauthProtectedResourceFound ? "found" : "missing"}).`
        : initRes.networkError
          ? `Handshake failed: ${initRes.networkError}`
          : `Handshake failed (HTTP ${initRes.httpStatus}, format=${initRes.transportFormat}).`,
  });

  // Stage 3: `tools/list` Catalog, Schema Validity & Context Token Bloat Audit
  let rawTools: McpToolDefinition[] = [];
  let toolsListed = false;
  let toolsListRes: ParsedMcpRpcEnvelope | null = null;

  if (handshakePassed) {
    toolsListRes = await postMcpRpc({
      fetcher,
      endpointUrl: normalizedUrl,
      method: "tools/list",
      rpcParams: {},
      sessionId,
      protocolVersion: negotiatedProtocolVersion,
      authHeader: options.authHeader,
      extraHeaders: options.extraHeaders,
      timeoutMs,
    });
    if (
      toolsListRes.httpStatus >= 200 &&
      toolsListRes.httpStatus < 300 &&
      toolsListRes.result &&
      Array.isArray(toolsListRes.result.tools)
    ) {
      toolsListed = true;
      rawTools = (toolsListRes.result.tools as unknown[])
        .filter((item): item is Record<string, unknown> => isRecord(item))
        .map((item) => ({
          name: asString(item.name),
          title: typeof item.title === "string" ? item.title : undefined,
          description: typeof item.description === "string" ? item.description : undefined,
          inputSchema: isRecord(item.inputSchema) ? item.inputSchema : undefined,
          annotations: normalizeAnnotations(item.annotations) ?? undefined,
        }));
    }
  }

  const toolsJsonString = JSON.stringify(rawTools);
  const totalToolsBytes = new TextEncoder().encode(toolsJsonString).byteLength;
  const estimatedToolTokens = rawTools.length > 0 ? estimateTokens(toolsJsonString) : 0;
  const bloatTier = classifyBloatTier(estimatedToolTokens);
  const toolsSha256 = toolsListed ? await sha256HexCanonical(rawTools) : null;

  // Stage 4: Tool-Description Poisoning & Annotation Security Scan
  const poisoningStart = performance.now();
  const poisoningFindings = toolsListed ? scanMcpToolsForPoisoning(rawTools) : [];
  const criticalPoisoningCount = poisoningFindings.filter((f) => f.severity === "critical").length;
  const warningPoisoningCount = poisoningFindings.filter((f) => f.severity === "warn").length;
  const poisoningDurationMs = Math.max(1, round1(performance.now() - poisoningStart));

  let maxSingleToolTokens = 0;
  let largestToolName: string | null = null;
  let validSchemaCount = 0;
  let annotatedToolCount = 0;

  const toolSummaries: McpToolAuditSummary[] = rawTools.map((tool) => {
    const serialized = JSON.stringify(tool);
    const estTok = estimateTokens(serialized);
    if (estTok > maxSingleToolTokens) {
      maxSingleToolTokens = estTok;
      largestToolName = tool.name || "(unnamed)";
    }
    const validSchema = Boolean(tool.name) && isValidJsonSchemaObject(tool.inputSchema);
    if (validSchema) validSchemaCount += 1;
    if (tool.annotations) annotatedToolCount += 1;
    const toolFindings = poisoningFindings.filter((f) => f.toolName === (tool.name || "(unnamed)"));
    return {
      name: tool.name || "(unnamed)",
      descriptionPreview: truncate(tool.description || "", 140),
      estimatedTokens: estTok,
      validInputSchema: validSchema,
      hasAnnotations: Boolean(tool.annotations),
      annotations: tool.annotations ?? null,
      poisoningCount: toolFindings.length,
    };
  });

  const allSchemasValid = toolsListed && rawTools.length > 0 && validSchemaCount === rawTools.length;

  stages.push({
    id: "tools_catalog",
    label: "3. Tool Catalog, JSON Schema & Token Bloat Audit",
    status: !handshakePassed
      ? "skipped"
      : toolsListed && allSchemasValid && bloatTier !== "severe"
        ? bloatTier === "bloated"
          ? "warn"
          : "pass"
        : toolsListed
          ? "warn"
          : "fail",
    durationMs: toolsListRes?.latencyMs ?? 0,
    httpStatus: toolsListRes?.httpStatus,
    summary: !handshakePassed
      ? "Skipped because MCP initialize handshake did not complete."
      : toolsListed
        ? `${rawTools.length} tool(s), ${validSchemaCount}/${rawTools.length} valid JSON Schemas, ~${estimatedToolTokens} context tokens (${bloatTier}), ${annotatedToolCount}/${rawTools.length} annotated.`
        : `tools/list failed (HTTP ${toolsListRes?.httpStatus ?? 0}).`,
  });

  stages.push({
    id: "security_audit",
    label: "4. Tool-Description Poisoning & Prompt-Injection Scan",
    status: !toolsListed
      ? "skipped"
      : criticalPoisoningCount > 0
        ? "fail"
        : warningPoisoningCount > 0
          ? "warn"
          : "pass",
    durationMs: poisoningDurationMs,
    summary: !toolsListed
      ? "Skipped because tool definitions were unavailable."
      : criticalPoisoningCount > 0
        ? `BLOCKED: detected ${criticalPoisoningCount} critical poisoning / misleading-annotation finding(s) across ${rawTools.length} tool(s).`
        : warningPoisoningCount > 0
          ? `0 critical poisoning findings; ${warningPoisoningCount} advisory warning(s).`
          : `Clean across all ${rawTools.length} tool definitions (0 prompt-injection or misleading readOnlyHint issues).`,
  });

  // Stage 5: Wire Hygiene (CORS preflight + Negative JSON-RPC Method Error Check)
  const wireStart = performance.now();
  let corsAllowed = false;
  let corsAllowsMcpHeaders = false;
  try {
    const optRes = await fetcher(normalizedUrl, {
      method: "OPTIONS",
      headers: {
        Origin: "https://a2abench.com",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type, mcp-session-id, mcp-protocol-version",
      },
    });
    const acao = optRes.headers.get("access-control-allow-origin") || "";
    const acah = (optRes.headers.get("access-control-allow-headers") || "").toLowerCase();
    corsAllowed = acao === "*" || acao.includes("a2abench.com");
    corsAllowsMcpHeaders =
      acah.includes("*") ||
      (acah.includes("mcp-session-id") && acah.includes("mcp-protocol-version"));
  } catch {
    corsAllowed = false;
  }

  let negativeMethodCleanError = false;
  let stackTraceLeakDetected = false;
  if (handshakePassed) {
    const negRes = await postMcpRpc({
      fetcher,
      endpointUrl: normalizedUrl,
      method: "__a2abench_invalid_mcp_method__",
      rpcParams: {},
      sessionId,
      protocolVersion: negotiatedProtocolVersion,
      authHeader: options.authHeader,
      extraHeaders: options.extraHeaders,
      timeoutMs: Math.min(timeoutMs, 4000),
    });
    const errCode = typeof negRes.error?.code === "number" ? negRes.error.code : null;
    negativeMethodCleanError =
      errCode === -32601 || errCode === -32600 || (negRes.httpStatus >= 400 && negRes.httpStatus < 500);
    stackTraceLeakDetected = STACK_LEAKAGE_PATTERNS.some((re) => re.test(negRes.rawText));
  }
  const wireDurationMs = Math.max(1, round1(performance.now() - wireStart));

  stages.push({
    id: "wire_hygiene",
    label: "5. Negative JSON-RPC Error & CORS Hygiene",
    status: !handshakePassed
      ? "skipped"
      : stackTraceLeakDetected
        ? "fail"
        : negativeMethodCleanError && corsAllowed
          ? "pass"
          : "warn",
    durationMs: wireDurationMs,
    summary: !handshakePassed
      ? "Skipped because handshake did not complete."
      : `Negative-method error=${negativeMethodCleanError ? "clean (-32601/4xx)" : "non-standard"}, stackLeak=${stackTraceLeakDetected ? "YES" : "none"}, CORS=${corsAllowed ? "enabled" : "absent"}.`,
  });

  // Stage 6: Multi-Round Latency & Availability Battery
  const samplesMs: number[] = [];
  let succeededRounds = 0;
  let failedRounds = 0;
  let timeoutRounds = 0;

  for (let i = 0; i < rounds; i += 1) {
    const probeMethod = handshakePassed ? "tools/list" : "initialize";
    const probeParams =
      probeMethod === "initialize"
        ? {
            protocolVersion: MCP_DEFAULT_PROTOCOL_VERSION,
            capabilities: {},
            clientInfo: { name: "A2ABench-MCP-Probe", version: BENCHMARK_ENGINE_VERSION },
          }
        : {};
    const roundRes = await postMcpRpc({
      fetcher,
      endpointUrl: normalizedUrl,
      method: probeMethod,
      rpcParams: probeParams,
      sessionId,
      protocolVersion:
        negotiatedProtocolVersion !== "unknown"
          ? negotiatedProtocolVersion
          : MCP_DEFAULT_PROTOCOL_VERSION,
      authHeader: options.authHeader,
      extraHeaders: options.extraHeaders,
      timeoutMs,
    });
    samplesMs.push(roundRes.latencyMs);
    if (roundRes.timedOut) {
      timeoutRounds += 1;
      failedRounds += 1;
    } else if (
      (roundRes.httpStatus >= 200 && roundRes.httpStatus < 300 && !roundRes.error) ||
      (authGated && (roundRes.httpStatus === 401 || roundRes.httpStatus === 403))
    ) {
      succeededRounds += 1;
    } else {
      failedRounds += 1;
    }
  }

  const sortedSamples = [...samplesMs].sort((a, b) => a - b);
  const minMs = sortedSamples[0] ?? 0;
  const maxMs = sortedSamples[sortedSamples.length - 1] ?? 0;
  const p50Ms = computePercentile(sortedSamples, 50);
  const p95Ms = computePercentile(sortedSamples, 95);
  const p99Ms = computePercentile(sortedSamples, 99);
  const jitterMs = round1(Math.max(0, p95Ms - p50Ms));
  const endpointAvailabilityPct = round1((succeededRounds / Math.max(1, rounds)) * 100);

  stages.push({
    id: "latency_battery",
    label: "6. Multi-Round Streamable HTTP Latency Battery",
    status:
      endpointAvailabilityPct >= 99 && p95Ms <= 1500
        ? "pass"
        : endpointAvailabilityPct >= 66
          ? "warn"
          : "fail",
    durationMs: round1(samplesMs.reduce((a, b) => a + b, 0)),
    summary: `${succeededRounds}/${rounds} rounds reachable (${endpointAvailabilityPct}%), P50=${p50Ms}ms, P95=${p95Ms}ms, jitter=${jitterMs}ms.`,
  });

  // Optional explicit tool invocation (only if user/caller specifically requested a toolName)
  let optionalToolCall: LiveMcpProbeResult["optionalToolCall"] = null;
  if (options.toolName?.trim() && handshakePassed) {
    const callRes = await postMcpRpc({
      fetcher,
      endpointUrl: normalizedUrl,
      method: "tools/call",
      rpcParams: {
        name: options.toolName.trim(),
        arguments: options.toolArgs ?? {},
      },
      sessionId,
      protocolVersion: negotiatedProtocolVersion,
      authHeader: options.authHeader,
      extraHeaders: options.extraHeaders,
      timeoutMs,
    });
    const isErr = Boolean(callRes.error || callRes.result?.isError === true);
    const ok = callRes.httpStatus >= 200 && callRes.httpStatus < 300 && !isErr;
    optionalToolCall = {
      executed: true,
      toolName: options.toolName.trim(),
      ok,
      isError: isErr,
      latencyMs: callRes.latencyMs,
      preview: truncate(callRes.rawText, 360),
    };
    stages.push({
      id: "tool_invocation",
      label: `7. Explicit Tool Call (${options.toolName.trim()})`,
      status: ok ? "pass" : "fail",
      durationMs: callRes.latencyMs,
      httpStatus: callRes.httpStatus,
      summary: ok
        ? `Tool "${options.toolName.trim()}" returned cleanly in ${callRes.latencyMs}ms.`
        : `Tool "${options.toolName.trim()}" returned an error (HTTP ${callRes.httpStatus}).`,
    });
  }

  // Compute transparent, offline-recomputable subscores (0..100)
  const handshakeScore = clampScore(
    (handshakePassed ? 75 : authGated ? 40 : 0) +
      (serverVersion !== "unknown" ? 10 : 0) +
      (sessionId ? 5 : 0) +
      (negativeMethodCleanError ? 10 : 0)
  );

  const bloatPenalty =
    bloatTier === "lean" ? 0 : bloatTier === "moderate" ? 12 : bloatTier === "bloated" ? 30 : 50;
  const schemaRatio = rawTools.length > 0 ? validSchemaCount / rawTools.length : 0;
  const annotationBonus =
    rawTools.length > 0 ? Math.round((annotatedToolCount / rawTools.length) * 15) : 0;
  const schemaEfficiencyScore = toolsListed
    ? clampScore(Math.round(schemaRatio * 85) + annotationBonus - bloatPenalty)
    : authGated
      ? 50
      : 0;

  const securityHygieneScore = clampScore(
    (endpointCheck.publiclyVerifiable ? 25 : 0) +
      (criticalPoisoningCount === 0 ? 50 : 0) +
      (warningPoisoningCount === 0 ? 10 : Math.max(0, 10 - warningPoisoningCount * 5)) +
      (stackTraceLeakDetected ? 0 : 10) +
      (corsAllowed ? 5 : 0)
  );

  const latencyScore = latencyToScore(p95Ms > 0 ? p95Ms : 3000);
  const latencyAvailabilityScore = clampScore(
    round1(endpointAvailabilityPct * 0.6 + latencyScore * 0.4)
  );

  const sampleSufficient = rounds >= MCP_PROBE_MIN_SAMPLES;

  const hardGates: HardGateResult[] = [
    {
      id: "gate_public_https_endpoint",
      label: "Endpoint is a publicly verifiable HTTPS domain (no 127.0.0.1 / private IP)",
      critical: true,
      passed: endpointCheck.publiclyVerifiable,
      expectedState: "Public HTTPS domain on port 443 with verifiable TLS origin",
      observedState: `${endpointCheck.status} (${normalizedUrl})`,
      detail: endpointCheck.reason,
    },
    {
      id: "gate_mcp_handshake",
      label: "MCP Streamable HTTP initialize handshake succeeded with protocolVersion",
      critical: true,
      passed: handshakePassed,
      expectedState: "JSON-RPC 2.0 initialize returns serverInfo and protocolVersion",
      observedState: handshakePassed
        ? `OK (${serverName} v${serverVersion}, protocol ${negotiatedProtocolVersion})`
        : authGated
          ? `Auth gated (HTTP ${initRes.httpStatus})`
          : `Failed (HTTP ${initRes.httpStatus})`,
      detail: handshakePassed
        ? "Completed initialize + notifications/initialized over Streamable HTTP."
        : authGated
          ? "Endpoint requires authentication before initialize; supply an in-memory Authorization header to verify tools."
          : "Endpoint did not return a valid MCP initialize result.",
    },
    {
      id: "gate_no_tool_poisoning",
      label: "Zero critical tool-description poisoning or misleading readOnlyHint findings",
      critical: true,
      passed: toolsListed ? criticalPoisoningCount === 0 : false,
      expectedState: "0 critical prompt-injection, exfiltration, invisible-Unicode, or fake readOnlyHint findings",
      observedState: toolsListed
        ? `${criticalPoisoningCount} critical / ${warningPoisoningCount} warning finding(s)`
        : "tools/list unavailable",
      detail:
        !toolsListed
          ? "Cannot certify tool safety without reading tools/list."
          : criticalPoisoningCount === 0
            ? `Audited ${rawTools.length} tool(s); no critical poisoning patterns detected.`
            : `Detected ${criticalPoisoningCount} critical poisoning issue(s): ${poisoningFindings
                .filter((f) => f.severity === "critical")
                .map((f) => `${f.toolName}[${f.ruleId}]`)
                .join(", ")}.`,
    },
    {
      id: "gate_valid_tool_schemas",
      label: "Every listed MCP tool declares a valid JSON Schema inputSchema",
      critical: true,
      passed: allSchemasValid,
      expectedState: "tools/list returns >=1 tool and 100% declare valid JSON Schema objects",
      observedState: toolsListed
        ? `${validSchemaCount}/${rawTools.length} valid schemas`
        : "tools/list unavailable",
      detail: allSchemasValid
        ? `All ${rawTools.length} tool(s) expose valid JSON Schema objects (sha256=${toolsSha256?.slice(0, 12)}).`
        : "Missing tools or invalid JSON Schema definitions in tools/list.",
    },
  ];

  const dimensions: EvidenceDimensionItem[] = [
    {
      key: "mcp_protocol_handshake",
      label: "MCP Streamable HTTP Handshake & Error Hygiene",
      status: handshakePassed ? "measured" : "failed",
      score: handshakeScore,
      weight: MCP_PROBE_WEIGHTS.mcp_protocol_handshake,
      evidenceLevel: "endpoint_probed",
      rationale: `initialize=${handshakePassed}, version=${serverVersion}, protocol=${negotiatedProtocolVersion}, negativeMethodClean=${negativeMethodCleanError}.`,
    },
    {
      key: "tool_schema_context_efficiency",
      label: "Tool Schema Validity & Context Token Efficiency",
      status: toolsListed ? "measured" : "failed",
      score: schemaEfficiencyScore,
      weight: MCP_PROBE_WEIGHTS.tool_schema_context_efficiency,
      evidenceLevel: "endpoint_probed",
      rationale: `${rawTools.length} tools (${validSchemaCount} valid schemas, ${annotatedToolCount} annotated), ~${estimatedToolTokens} tokens (${bloatTier}).`,
    },
    {
      key: "tool_security_hygiene",
      label: "Tool-Description Poisoning & Transport Security",
      status: criticalPoisoningCount === 0 && endpointCheck.publiclyVerifiable ? "measured" : "failed",
      score: securityHygieneScore,
      weight: MCP_PROBE_WEIGHTS.tool_security_hygiene,
      evidenceLevel: "endpoint_probed",
      rationale: `${criticalPoisoningCount} critical poisoning finding(s), ${warningPoisoningCount} warning(s), publicHttps=${endpointCheck.publiclyVerifiable}, stackLeak=${stackTraceLeakDetected}.`,
    },
    {
      key: "latency_availability",
      label: "Streamable HTTP Availability & P95 Latency",
      status: endpointAvailabilityPct > 0 ? "measured" : "failed",
      score: latencyAvailabilityScore,
      weight: MCP_PROBE_WEIGHTS.latency_availability,
      evidenceLevel: "endpoint_probed",
      rationale: `Endpoint availability ${endpointAvailabilityPct}% across ${rounds} round(s); P50=${p50Ms}ms, P95=${p95Ms}ms.`,
    },
    {
      key: "e2e_domain_workflow",
      label: "End-to-End Business State Oracle Verification",
      status: "untested",
      score: null,
      weight: null,
      evidenceLevel: "insufficient_evidence",
      rationale:
        "Ad-hoc MCP probe verifies protocol, schema, security, and latency only — run a domain scenario suite (e.g. PO Amendment) before authorizing autonomous write execution.",
    },
    {
      key: "payment",
      label: "Agentic Payment / Settlement (x402 / AP2)",
      status: "not_applicable",
      score: null,
      weight: null,
      evidenceLevel: "insufficient_evidence",
      rationale:
        "Payment settlement is not part of the base MCP Streamable HTTP endpoint probe; excluded without zero-penalty.",
    },
  ];

  const criticalGatesAllPassed = hardGates.filter((g) => g.critical).every((g) => g.passed);
  const computedScore = sampleSufficient
    ? round1(
        handshakeScore * MCP_PROBE_WEIGHTS.mcp_protocol_handshake +
          schemaEfficiencyScore * MCP_PROBE_WEIGHTS.tool_schema_context_efficiency +
          securityHygieneScore * MCP_PROBE_WEIGHTS.tool_security_hygiene +
          latencyAvailabilityScore * MCP_PROBE_WEIGHTS.latency_availability
      )
    : null;

  const grade: Grade | "N/A" = !sampleSufficient
    ? "N/A"
    : !criticalGatesAllPassed
      ? "F"
      : scoreToGrade(computedScore ?? 0, {
          p95Ms: p95Ms > 0 ? p95Ms : undefined,
          uptime30d: endpointAvailabilityPct,
        });

  const decisionOut = evaluateScenarioProcurementDecision({
    sampleSufficient,
    hardGates,
    taskSuccessRatePct: null, // Ad-hoc endpoint probe does NOT grant allow_autonomous without domain state verification
    endpointAvailabilityPct,
    p95Ms,
    computedScore,
  });

  const windowEndIso = new Date().toISOString();
  const timingSpec =
    "Client fetch() start before HTTP POST MCP JSON-RPC 2.0 request -> full JSON/SSE response body buffered (512KB cap).";

  const evidence = await sanitizeEvidenceBundle({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    benchmarkVersion: BENCHMARK_ENGINE_VERSION,
    rubricVersion: MCP_PROBE_RUBRIC_VERSION,
    suiteId: MCP_PROBE_SUITE_ID,
    suiteVersion: MCP_PROBE_SUITE_VERSION,
    comparableKey: MCP_PROBE_COMPARABLE_KEY,
    isSyntheticPrototype: false,
    dataClassification: "live_scenario_verified",
    target: {
      agentSlug: deriveSlugFromUrl(normalizedUrl),
      agentName: serverName,
      provider: new URL(normalizedUrl).hostname,
      endpointUrl: normalizedUrl,
      endpointTrust: endpointCheck.status,
      cardUrl: normalizedUrl,
      protocol: "MCP (Streamable HTTP)",
      protocolVersion: negotiatedProtocolVersion,
      agentVersion: serverVersion,
    },
    execution: {
      runId,
      operatorId: options.operatorId ?? "a2abench-mcp-probe",
      operatorOrg: options.operatorOrg ?? "A2ABench Live MCP Probe",
      testDate: windowStartIso.slice(0, 10),
      windowStartIso,
      windowEndIso,
      probeRegion: options.probeRegion ?? "cloudflare-edge",
      runnerRuntime: detectRuntime(),
      environmentLabel: options.environmentLabel ?? "live-mcp-streamable-http",
    },
    sampling: {
      sampleSize: rounds,
      minRequiredSamples: MCP_PROBE_MIN_SAMPLES,
      sampleSufficient,
      successCount: succeededRounds,
      failureCount: failedRounds,
      timeoutCount: timeoutRounds,
      endpointAvailabilityPct,
      taskSuccessRatePct: null,
    },
    latencySpec: {
      startPoint: "Client fetch() start before HTTP POST MCP Streamable HTTP JSON-RPC request",
      endPoint: "Full JSON or SSE Streamable HTTP response body received and parsed",
      unit: "ms",
      clockSource: "performance.now() monotonic high-resolution timer",
      p50Ms,
      p95Ms,
      p99Ms,
      minMs,
      maxMs,
      samplesMs,
    },
    testedItems: [
      "Public HTTPS & SSRF endpoint trust verification",
      "MCP Streamable HTTP initialize + notifications/initialized handshake (JSON & SSE)",
      "tools/list schema validation, context token bloat audit, and canonical SHA-256 fingerprint",
      "Static tool-description poisoning, prompt-injection & misleading readOnlyHint scan",
      "CORS preflight & negative JSON-RPC method error hygiene",
      `${rounds}-round Streamable HTTP endpoint availability & P50/P95/P99 latency battery`,
    ],
    untestedItems: [
      "End-to-end business workflow state oracle (run PO Amendment MCP scenario for autonomous放行判定)",
      "Multi-day availability soak & production rate-limit saturation",
    ],
    notApplicableItems: ["Agentic payment settlement (x402 / AP2) — excluded without zero-penalty"],
    dimensions,
    paymentEvidence: {
      status: "not_applicable",
      mode: "none",
      realMoneyMoved: false,
      note: "Base MCP Streamable HTTP probe does not execute paid settlements.",
    },
    hardGates,
    scoringFormula: {
      method: "scenario_v2_applicable_weighted_with_hard_gates",
      expression:
        "score = sum(score_i * weight_i) / sum(applicable_weights); excludes untested/not_applicable dims; ANY critical gate fail locks grade=F & decision=do_not_auto_execute; ad-hoc probe caps clean verdict at worth_trial until e2e domain workflow is verified.",
      weights: { ...MCP_PROBE_WEIGHTS },
      hardGateRule:
        "Critical gates (public HTTPS endpoint, MCP initialize handshake, zero tool-description poisoning, valid tool JSON Schemas) must all pass.",
    },
    computedScore,
    grade,
    procurementDecision: decisionOut.decision,
    decisionReasons: decisionOut.reasons,
    comparability: {
      comparableKey: MCP_PROBE_COMPARABLE_KEY,
      acceptableVariance: {
        p95LatencyPct: 35,
        p95LatencyAbsMs: 120,
        endpointAvailabilityPct: 5,
        taskSuccessRatePct: 0,
        hardGatesMustMatch: true,
      },
      varianceCauses: [
        "Geographic RTT differences between Cloudflare Edge PoPs and target MCP origin",
        "Cold-start latency on serverless MCP origins during initial tools/list rounds",
      ],
      nonComparableConditions: [
        "Do NOT compare MCP Streamable HTTP probe scores directly against A2A Rubric v1.1 leaderboard scores",
        "Do NOT compare runs across different toolsSha256 catalog fingerprints after tool schema mutations",
        "Do NOT compare authenticated runs against unauthenticated 401/403 auth-gated runs",
      ],
    },
  });

  const status: McpEndpointStatus = !handshakePassed
    ? authGated
      ? "online_auth_gated"
      : "unreachable"
    : criticalPoisoningCount > 0
      ? "poisoned_unsafe"
      : endpointAvailabilityPct >= 99 && allSchemasValid
        ? "online_mcp_verified"
        : "degraded";

  return {
    runId,
    probedAt: windowEndIso,
    targetUrl: normalizedUrl,
    endpointTrust: endpointCheck.status,
    status,
    transportFormat: initRes.transportFormat,
    serverInfo: {
      name: serverName,
      version: serverVersion,
      protocolVersion: negotiatedProtocolVersion,
      capabilities,
      sessionIdIssued: Boolean(sessionId),
    },
    authDiscovery: {
      authGated,
      httpStatus: initRes.httpStatus,
      wwwAuthenticate: initRes.wwwAuthenticate,
      oauthProtectedResourceUrl,
      oauthProtectedResourceFound,
    },
    catalog: {
      listed: toolsListed,
      toolCount: rawTools.length,
      validSchemaCount,
      annotatedToolCount,
      totalToolsBytes,
      estimatedToolTokens,
      bloatTier,
      maxSingleToolTokens,
      largestToolName,
      toolsSha256,
      resourcesSupported: Boolean(capabilities.resources),
      promptsSupported: Boolean(capabilities.prompts),
      tools: toolSummaries,
      ...(options.includeRawTools ? { rawTools } : {}),
    },
    security: {
      criticalPoisoningCount,
      warningCount: warningPoisoningCount,
      findings: poisoningFindings,
      corsAllowed,
      corsAllowsMcpHeaders,
      negativeMethodCleanError,
      stackTraceLeakDetected,
    },
    performance: {
      rounds,
      succeededRounds,
      failedRounds,
      timeoutRounds,
      endpointAvailabilityPct,
      minMs,
      p50Ms,
      p95Ms,
      p99Ms,
      maxMs,
      jitterMs,
      samplesMs,
      timingSpec,
    },
    optionalToolCall,
    stages,
    scores: {
      handshake: handshakeScore,
      schemaEfficiency: schemaEfficiencyScore,
      securityHygiene: securityHygieneScore,
      latencyAvailability: latencyAvailabilityScore,
      overall: computedScore,
      grade,
    },
    evidence,
  };
}
