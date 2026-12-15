import {
  MCP_DEFAULT_PROTOCOL_VERSION, parseMcpStreamablePayload,
} from "../../../../packages/core/src/mcp-probe";
import { readBodyWithByteLimit, resolveSafeCardTargets } from "../../../../packages/core/src/ssrf-guard";
import {
  WEEKLY_RUBRIC, type SampleStatus, type WeeklyProtocol, type WeeklySample,
} from "../../../../packages/core/src/weekly";

const RPC_ID = "a2abench-discovery";
const BODY_LIMIT = 262_144;

/** Only reviewed public catalog URLs, never a URL supplied to the reports API. */
export function publicTarget(raw: string | null): string | null {
  if (!raw || !raw.startsWith("https://") || !resolveSafeCardTargets(raw).ok) return null;
  const url = new URL(raw);
  if (url.search || url.hash || url.hostname.endsWith(".") || /(^|\.)a2abench\.com$/.test(url.hostname)) {
    return null;
  }
  return url.href;
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function nonEmpty(value: unknown): boolean {
  return typeof value === "string" && value.trim().length > 0;
}

function validMetadata(protocol: WeeklyProtocol, text: string, contentType: string): boolean {
  if (protocol === "mcp") {
    const { rpc } = parseMcpStreamablePayload(text, contentType, RPC_ID);
    return !!rpc && rpc.id === RPC_ID && rpc.jsonrpc === "2.0" && !("error" in rpc)
      && record(rpc.result) && nonEmpty(rpc.result.protocolVersion)
      && record(rpc.result.serverInfo) && nonEmpty(rpc.result.serverInfo.name)
      && record(rpc.result.capabilities);
  }
  try {
    const card: unknown = JSON.parse(text);
    return record(card) && nonEmpty(card.name) && nonEmpty(card.version)
      && Array.isArray(card.skills) && card.skills.some(s => record(s) && nonEmpty(s.id) && nonEmpty(s.name))
      && (nonEmpty(card.url) || (Array.isArray(card.supportedInterfaces)
        && card.supportedInterfaces.some(i => record(i) && nonEmpty(i.url))));
  } catch {
    return false;
  }
}

/** SSE connections can remain open after the requested initialize response. */
async function readInitializeEvent(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let buffer = "";
  let bytes = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) return buffer + decoder.decode();
      bytes += value.byteLength;
      if (bytes > BODY_LIMIT) throw new Error("Oversize discovery event");
      buffer += decoder.decode(value, { stream: true });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";
      for (const event of blocks) {
        if (parseMcpStreamablePayload(event, "text/event-stream", RPC_ID).rpc?.id === RPC_ID) {
          return event;
        }
      }
    }
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function httpFailure(status: number): SampleStatus {
  if (status === 401 || status === 403) return "auth_required";
  if (status === 402) return "payment_required";
  if (status === 429) return "rate_limited";
  return "unavailable";
}

/** Exactly one request. No tasks, tools, retries, redirects, credentials or stored response bodies. */
export async function discover(
  protocol: WeeklyProtocol,
  target: string,
  round: number,
): Promise<WeeklySample> {
  const started = Date.now();
  const checkedAt = new Date(started).toISOString();
  let httpStatus: number | null = null;
  const result = (status: SampleStatus, sha256: string | null = null, elapsedMs = Date.now() - started) =>
    ({ round, checkedAt, status, httpStatus, elapsedMs: Math.max(0, elapsedMs), sha256 });

  const url = publicTarget(target);
  if (!url) return result("invalid");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WEEKLY_RUBRIC.timeoutMs);
  const mcp = protocol === "mcp";
  let response: Response | undefined;
  try {
    response = await fetch(url, {
      method: mcp ? "POST" : "GET",
      redirect: "manual",
      cache: "no-store",
      signal: controller.signal,
      headers: {
        Accept: mcp ? "application/json, text/event-stream" : "application/json",
        "User-Agent": "A2ABench-Discovery/1.0 (+https://a2abench.com/en/methodology)",
        ...(mcp ? { "Content-Type": "application/json" } : {}),
      },
      body: mcp ? JSON.stringify({
        jsonrpc: "2.0", id: RPC_ID, method: "initialize",
        params: {
          protocolVersion: MCP_DEFAULT_PROTOCOL_VERSION, capabilities: {},
          clientInfo: { name: "A2ABench-Discovery", version: "1.0" },
        },
      }) : undefined,
    });
    httpStatus = response.status;
    if (!response.ok) return result(httpFailure(httpStatus));
    const type = response.headers.get("Content-Type")?.toLowerCase() ?? "";
    const text = mcp && type.includes("text/event-stream")
      ? await readInitializeEvent(response)
      : await readBodyWithByteLimit(response, BODY_LIMIT);
    const elapsedMs = Date.now() - started;
    if (controller.signal.aborted || elapsedMs > WEEKLY_RUBRIC.timeoutMs) return result("timeout");
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
    const sha256 = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    return result(validMetadata(protocol, text, type) ? "ok" : "invalid", sha256, elapsedMs);
  } catch {
    return result(controller.signal.aborted ? "timeout" : response ? "invalid" : "unavailable");
  } finally {
    clearTimeout(timer);
    if (response?.body && !response.bodyUsed) await response.body.cancel().catch(() => {});
  }
}
