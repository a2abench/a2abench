import type { WorkerEnv } from "./store";

/**
 * Curated list of disposable / temporary email domains blocked from voting & OTP auth
 * to prevent throwaway-inbox brigading.
 */
const DISPOSABLE_EMAIL_DOMAINS = new Set<string>([
  "10minutemail.com",
  "10minutemail.net",
  "20minutemail.com",
  "24mail.chacuo.net",
  "027168.com",
  "bccto.me",
  "burnermail.io",
  "chacuo.net",
  "dispostable.com",
  "dropmail.me",
  "emailondeck.com",
  "fakeinbox.com",
  "fakemail.net",
  "getairmail.com",
  "getnada.com",
  "guerrillamail.biz",
  "guerrillamail.com",
  "guerrillamail.de",
  "guerrillamail.info",
  "guerrillamail.net",
  "guerrillamail.org",
  "guerrillamailblock.com",
  "harakirimail.com",
  "inboxalias.com",
  "inboxbear.com",
  "incognitomail.org",
  "jetable.org",
  "linshiyouxiang.net",
  "mail-temporaire.fr",
  "mailcatch.com",
  "maildrop.cc",
  "mailinator.com",
  "mailinator.net",
  "mailinator2.com",
  "mailnesia.com",
  "mailnull.com",
  "mailsac.com",
  "mintemail.com",
  "moakt.com",
  "mohmal.com",
  "mytemp.email",
  "nada.email",
  "nowmymail.com",
  "sharklasers.com",
  "spam4.me",
  "spambog.com",
  "spambog.de",
  "spambog.ru",
  "spambox.us",
  "spamgourmet.com",
  "temp-mail.io",
  "temp-mail.org",
  "temp-mail.ru",
  "tempail.com",
  "tempinbox.com",
  "tempmail.com",
  "tempmail.de",
  "tempmail.net",
  "tempmail.plus",
  "tempmailaddress.com",
  "tempmailo.com",
  "tempr.email",
  "throwawaymail.com",
  "tmail.ws",
  "tmpmail.net",
  "tmpmail.org",
  "trashmail.com",
  "trashmail.de",
  "trashmail.me",
  "trashmail.net",
  "trashmail.org",
  "wegwerfmail.de",
  "yopmail.com",
  "yopmail.fr",
  "yopmail.net",
]);

const EMAIL_REGEX = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/i;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function extractEmailDomain(email: string): string {
  const idx = email.lastIndexOf("@");
  return idx >= 0 ? email.slice(idx + 1).toLowerCase() : "";
}

export function validateVotingEmail(raw: string): {
  ok: boolean;
  email: string;
  domain: string;
  reason?: string;
} {
  const email = normalizeEmail(raw);
  if (!email || email.length > 254 || !EMAIL_REGEX.test(email)) {
    return { ok: false, email, domain: "", reason: "invalid_email" };
  }
  const domain = extractEmailDomain(email);
  if (!domain || !domain.includes(".")) {
    return { ok: false, email, domain, reason: "invalid_email" };
  }
  if (isDisposableEmailDomain(domain)) {
    return { ok: false, email, domain, reason: "disposable_email_blocked" };
  }
  return { ok: true, email, domain };
}

export function isDisposableEmailDomain(domain: string): boolean {
  const lower = domain.trim().toLowerCase();
  if (DISPOSABLE_EMAIL_DOMAINS.has(lower)) return true;
  // Also block subdomains of known disposable providers
  const parts = lower.split(".");
  if (parts.length > 2) {
    const root = parts.slice(-2).join(".");
    if (DISPOSABLE_EMAIL_DOMAINS.has(root)) return true;
  }
  return false;
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!local || !domain) return "***";
  if (local.length <= 2) return `${local[0]}***@${domain}`;
  return `${local[0]}***${local[local.length - 1]}@${domain}`;
}

function bytesToHex(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i++) {
    out += bytes[i].toString(16).padStart(2, "0");
  }
  return out;
}

export async function sha256Hex(input: string): Promise<string> {
  const data = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export function timingSafeEqualStr(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const len = Math.max(ab.length, bb.length);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < len; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

export function randomHex(byteLength: number = 32): string {
  const buf = new Uint8Array(byteLength);
  crypto.getRandomValues(buf);
  return bytesToHex(buf);
}

/**
 * Generates a cryptographically uniform 6-digit numeric OTP code (000000–999999)
 * using rejection sampling to eliminate modulo bias.
 */
export function generateSixDigitOtp(): string {
  const limit = 4_294_000_000; // multiple of 1_000_000
  const buf = new Uint32Array(1);
  while (true) {
    crypto.getRandomValues(buf);
    if (buf[0] < limit) {
      return String(buf[0] % 1_000_000).padStart(6, "0");
    }
  }
}

export function getAuthSecret(env?: Partial<WorkerEnv>): string {
  if (env?.AUTH_HMAC_SECRET && env.AUTH_HMAC_SECRET.trim().length >= 16) {
    return env.AUTH_HMAC_SECRET.trim();
  }
  // Safe deterministic fallback ONLY for local unit tests / unconfigured dev environments
  return "a2abench-dev-ephemeral-hmac-fallback-key";
}

export interface ClientNetworkMeta {
  ip: string;
  ipHash: string;
  asn: string;
  country: string;
}

export async function extractClientMeta(
  request: Request,
  env?: Partial<WorkerEnv>
): Promise<ClientNetworkMeta> {
  const cfHeaderIp = request.headers.get("CF-Connecting-IP")?.trim();
  const forwarded = request.headers.get("X-Forwarded-For")?.split(",")[0]?.trim();
  const ip = cfHeaderIp || forwarded || "0.0.0.0";
  const cf = (request as Request & { cf?: { asn?: number | string; country?: string } }).cf;
  const asn = cf?.asn !== undefined && cf?.asn !== null ? String(cf.asn) : "";
  const country = typeof cf?.country === "string" ? cf.country : "";
  const ipHash = await hmacSha256Hex(getAuthSecret(env), `ip:${ip}`);
  return { ip, ipHash, asn, country };
}

export function getExpectedTurnstileHostnames(env?: Partial<WorkerEnv>): Set<string> {
  const raw = env?.TURNSTILE_HOSTNAMES || "";
  const set = new Set<string>(
    raw
      .split(",")
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
  );
  if (set.size === 0 && env?.SITE_URL) {
    try {
      const host = new URL(env.SITE_URL).hostname.toLowerCase();
      set.add(host);
      if (!host.startsWith("www.")) set.add(`www.${host}`);
    } catch {
      // ignore
    }
  }
  return set;
}

export interface TurnstileVerificationResult {
  ok: boolean;
  skipped?: boolean;
  errorCodes?: string[];
  reason?: string;
}

/**
 * Canonical Cloudflare Turnstile server-side verification:
 * Requires `success === true`, exact `action === expectedAction`, and approved `hostname`.
 * Fails closed whenever TURNSTILE_SECRET_KEY is configured.
 */
export async function verifyTurnstileToken(params: {
  env?: Partial<WorkerEnv>;
  token: string | undefined | null;
  expectedAction: string;
  remoteIp?: string;
  fetcher?: typeof fetch;
}): Promise<TurnstileVerificationResult> {
  const secret = params.env?.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) {
    // Allow local dev / unit tests when secret is not configured
    return { ok: true, skipped: true };
  }

  const token = typeof params.token === "string" ? params.token.trim() : "";
  const expectedHostnames = getExpectedTurnstileHostnames(params.env);
  if (!token || token.length > 2048 || expectedHostnames.size === 0) {
    return { ok: false, reason: "turnstile_token_missing" };
  }

  const fetcher = params.fetcher ?? fetch;
  try {
    const form = new URLSearchParams({
      secret,
      response: token,
      ...(params.remoteIp && params.remoteIp !== "0.0.0.0" ? { remoteip: params.remoteIp } : {}),
    });
    const res = await fetcher("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      signal: AbortSignal.timeout(10_000),
      body: form,
    });
    if (!res.ok) {
      return { ok: false, reason: `turnstile_http_${res.status}` };
    }
    const payload = (await res.json()) as {
      success?: boolean;
      action?: string;
      hostname?: string;
      "error-codes"?: string[];
    };

    const host = typeof payload.hostname === "string" ? payload.hostname.trim().toLowerCase() : "";
    if (
      payload.success !== true ||
      payload.action !== params.expectedAction ||
      !expectedHostnames.has(host)
    ) {
      return {
        ok: false,
        reason: "turnstile_verification_failed",
        errorCodes: Array.isArray(payload["error-codes"]) ? payload["error-codes"] : [],
      };
    }

    return { ok: true };
  } catch {
    // Fail closed on network/timeout/JSON errors
    return { ok: false, reason: "turnstile_unreachable" };
  }
}

/**
 * Validates Origin/Referer on cookie-authenticated state-changing requests to defend against CSRF.
 */
export function verifyCsrfOrigin(request: Request, env?: Partial<WorkerEnv>): boolean {
  const origin = request.headers.get("Origin")?.trim();
  const referer = request.headers.get("Referer")?.trim();
  const candidate = origin || referer;
  if (!candidate) {
    // Non-browser API tests without cookies or explicit Origin may omit Origin;
    // if a session cookie is sent from a browser cross-site, browsers always attach Origin on POST.
    const hasCookie = Boolean(request.headers.get("Cookie"));
    return !hasCookie;
  }

  let candidateHost = "";
  try {
    candidateHost = new URL(candidate).hostname.toLowerCase();
  } catch {
    return false;
  }

  const reqHost = (() => {
    try {
      return new URL(request.url).hostname.toLowerCase();
    } catch {
      return "";
    }
  })();

  if (candidateHost === reqHost) return true;
  const allowed = getExpectedTurnstileHostnames(env);
  if (allowed.has(candidateHost)) return true;
  if ((reqHost === "localhost" || reqHost === "127.0.0.1") && (candidateHost === "localhost" || candidateHost === "127.0.0.1")) {
    return true;
  }
  return false;
}

/**
 * D1-backed sliding-window rate limiter for OTP sending, verification, and voting bursts.
 */
export async function checkAndRecordRateLimit(
  db: D1Database | undefined,
  bucketKey: string,
  maxRequests: number,
  windowSeconds: number
): Promise<{ allowed: boolean; count: number; retryAfterSec: number }> {
  if (!db) {
    return { allowed: true, count: 0, retryAfterSec: 0 };
  }
  const cutoffIso = new Date(Date.now() - windowSeconds * 1000).toISOString();
  try {
    const row = await db
      .prepare("SELECT COUNT(*) AS cnt FROM abuse_rate_events WHERE bucket_key = ? AND created_at >= ?")
      .bind(bucketKey, cutoffIso)
      .first<{ cnt: number }>();
    const current = Number(row?.cnt) || 0;
    if (current >= maxRequests) {
      return { allowed: false, count: current, retryAfterSec: windowSeconds };
    }
    const nowIso = new Date().toISOString();
    await db
      .prepare("INSERT INTO abuse_rate_events (bucket_key, created_at) VALUES (?, ?)")
      .bind(bucketKey, nowIso)
      .run();

    // Opportunistic old-window cleanup (~5% of requests)
    if (Math.random() < 0.05) {
      const pruneIso = new Date(Date.now() - 86_400_000).toISOString();
      await db.prepare("DELETE FROM abuse_rate_events WHERE created_at < ?").bind(pruneIso).run();
    }
    return { allowed: true, count: current + 1, retryAfterSec: 0 };
  } catch {
    // Non-fatal if migration 0004 not yet applied
    return { allowed: true, count: 0, retryAfterSec: 0 };
  }
}
