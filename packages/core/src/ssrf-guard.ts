const MAX_CARD_BYTES = 262_144; // 256 KB hard streaming cap

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata.goog",
  "metadata",
]);

const BLOCKED_SUFFIXES = [".local", ".localhost", ".internal", ".home.arpa", ".lan"];

function parseIpv4(host: string): number[] | null {
  const parts = host.split(".");
  if (parts.length !== 4) return null;
  const nums = parts.map((p) => {
    if (!/^\d+$/.test(p)) return -1;
    const n = Number(p);
    return n >= 0 && n <= 255 ? n : -1;
  });
  if (nums.some((n) => n < 0)) return null;
  return nums;
}

export function isBlockedIpOrHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (BLOCKED_HOSTNAMES.has(host)) return true;
  if (BLOCKED_SUFFIXES.some((s) => host.endsWith(s))) return true;

  // Reject single-label hosts without a TLD dot
  if (!host.includes(".") && !host.includes(":")) return true;

  // IPv6 private/loopback/link-local/unspecified checks
  if (host.includes(":")) {
    if (
      host === "::" ||
      host === "::1" ||
      host.startsWith("fe80:") ||
      host.startsWith("fc") ||
      host.startsWith("fd") ||
      host.startsWith("::ffff:")
    ) {
      return true;
    }
    return false;
  }

  // IPv4 private, loopback, link-local, CGNAT, multicast, broadcast
  const ipv4 = parseIpv4(host);
  if (ipv4) {
    const [a, b] = ipv4;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
  }

  return false;
}

export interface SafeTargetResult {
  ok: boolean;
  error?: string;
  candidateUrls: string[];
}

export function resolveSafeCardTargets(rawInput: string): SafeTargetResult {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, error: "URL is empty or exceeds 2048 characters.", candidateUrls: [] };
  }

  const withProtocol = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withProtocol);
  } catch {
    return { ok: false, error: "Malformed URL.", candidateUrls: [] };
  }

  if (parsed.protocol !== "https:") {
    return {
      ok: false,
      error: "Only HTTPS endpoints are permitted for A2A Agent Card inspection.",
      candidateUrls: [],
    };
  }

  if (parsed.username || parsed.password) {
    return { ok: false, error: "Credentials in URL are forbidden.", candidateUrls: [] };
  }

  if (parsed.port && parsed.port !== "443") {
    return { ok: false, error: "Only standard HTTPS port 443 is permitted.", candidateUrls: [] };
  }

  if (isBlockedIpOrHost(parsed.hostname)) {
    return {
      ok: false,
      error: "Target host is blocked by SSRF policy (private, loopback, or internal address).",
      candidateUrls: [],
    };
  }

  const pathname = parsed.pathname;
  if (pathname.endsWith(".json")) {
    return { ok: true, candidateUrls: [parsed.toString()] };
  }

  const origin = parsed.origin;
  return {
    ok: true,
    candidateUrls: [
      `${origin}/.well-known/agent-card.json`,
      `${origin}/.well-known/agent.json`,
    ],
  };
}

export async function readBodyWithByteLimit(
  response: Response,
  maxBytes: number = MAX_CARD_BYTES
): Promise<string> {
  const contentLength = response.headers.get("content-length");
  if (contentLength && Number(contentLength) > maxBytes) {
    throw new Error(`Response exceeds maximum allowed size (${maxBytes} bytes).`);
  }

  const body = response.body;
  if (!body) return "";

  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel();
          throw new Error(`Streamed body exceeded maximum allowed size (${maxBytes} bytes).`);
        }
        chunks.push(value);
      }
    }
  } finally {
    reader.releaseLock();
  }

  const combined = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    combined.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8", { fatal: false, ignoreBOM: false }).decode(combined);
}
