import {
  isBlockedIpOrHost,
  readBodyWithByteLimit,
  resolveSafeCardTargets,
} from "../../../../packages/core/src/ssrf-guard";

function validatePublicHttpsUrl(rawInput: string): {
  ok: boolean;
  normalizedUrl?: string;
  reason?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, reason: "URL is empty or exceeds 2048 characters." };
  }
  const withProto = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed: URL;
  try {
    parsed = new URL(withProto);
  } catch {
    return { ok: false, reason: "Malformed URL." };
  }
  if (parsed.protocol !== "https:") {
    return { ok: false, reason: "Only public HTTPS URLs are permitted." };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, reason: "Credentials in URL are forbidden." };
  }
  if (parsed.port && parsed.port !== "443") {
    return { ok: false, reason: "Only standard HTTPS port 443 is permitted." };
  }
  if (isBlockedIpOrHost(parsed.hostname)) {
    return { ok: false, reason: "Target host is blocked by SSRF policy." };
  }
  return { ok: true, normalizedUrl: parsed.toString() };
}

export type ClaimVerificationMethod =
  | "domain_email"
  | "dns_txt"
  | "well_known_txt"
  | "agent_card_ext";

/**
 * Shared PaaS/hosting suffixes where subdomains belong to different tenants.
 * Domain-email matching is blocked on these roots; owners must prove control
 * via `.well-known/a2abench-verify.txt` or `agent-card.json` on their exact host.
 */
const SHARED_PAAS_ROOTS = new Set<string>([
  "workers.dev",
  "pages.dev",
  "onrender.com",
  "vercel.app",
  "netlify.app",
  "github.io",
  "fly.dev",
  "railway.app",
  "herokuapp.com",
  "appspot.com",
  "azurewebsites.net",
  "cloudfront.net",
  "sslip.io",
]);

/** Common two-label public suffixes (eTLD) so `pay.algovoi.co.uk` -> `algovoi.co.uk`. */
const MULTI_PART_TLDS = new Set<string>([
  "co.uk",
  "org.uk",
  "gov.uk",
  "ac.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.jp",
  "ne.jp",
  "or.jp",
  "com.cn",
  "net.cn",
  "org.cn",
  "com.br",
  "com.mx",
  "co.in",
  "co.kr",
  "co.nz",
  "co.za",
  "co.ke",
  "com.sg",
  "com.hk",
  "com.tw",
]);

export interface AgentDomainInfo {
  host: string;
  registrableDomain: string;
  isSharedPaaS: boolean;
}

export function extractAgentDomainInfo(cardUrl: string): AgentDomainInfo {
  let host = "";
  try {
    host = new URL(cardUrl).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    host = "";
  }
  const parts = host.split(".").filter(Boolean);
  let registrableDomain = host;
  if (parts.length >= 3) {
    const lastTwo = parts.slice(-2).join(".");
    if (MULTI_PART_TLDS.has(lastTwo)) {
      registrableDomain = parts.slice(-3).join(".");
    } else {
      registrableDomain = lastTwo;
    }
  }
  const lastTwoRaw = parts.length >= 2 ? parts.slice(-2).join(".") : host;
  const isSharedPaaS = SHARED_PAAS_ROOTS.has(registrableDomain) || SHARED_PAAS_ROOTS.has(lastTwoRaw);
  return { host, registrableDomain, isSharedPaaS };
}

/**
 * Checks whether an authenticated user's verified email domain proves ownership of the agent host.
 * Disallowed on multi-tenant PaaS suffixes (e.g., `*.workers.dev`).
 */
export function doesEmailDomainMatchAgent(
  emailDomain: string,
  info: AgentDomainInfo
): boolean {
  const cleanEmailDomain = emailDomain.trim().toLowerCase().replace(/\.$/, "");
  if (!cleanEmailDomain || !info.host || info.isSharedPaaS) return false;
  if (cleanEmailDomain === info.host) return true;
  if (cleanEmailDomain === info.registrableDomain) return true;
  return false;
}

/**
 * Checks whether an official HTTPS website URL belongs to the claimed agent's host or root domain.
 */
export function doesWebsiteMatchClaimedDomain(
  websiteUrl: string,
  info: AgentDomainInfo
): { ok: boolean; normalizedUrl?: string; reason?: string } {
  const guard = validatePublicHttpsUrl(websiteUrl);
  if (!guard.ok || !guard.normalizedUrl) {
    return { ok: false, reason: guard.reason || "Official website must be a valid public HTTPS URL." };
  }
  let webHost = "";
  try {
    webHost = new URL(guard.normalizedUrl).hostname.toLowerCase().replace(/\.$/, "");
  } catch {
    return { ok: false, reason: "Invalid official website URL." };
  }
  if (info.isSharedPaaS) {
    if (webHost !== info.host) {
      return { ok: false, reason: `Website hostname must match ${info.host}.` };
    }
    return { ok: true, normalizedUrl: guard.normalizedUrl };
  }
  const matches =
    webHost === info.host ||
    webHost === info.registrableDomain ||
    webHost.endsWith(`.${info.registrableDomain}`);
  if (!matches) {
    return {
      ok: false,
      reason: `Official website must belong to ${info.registrableDomain}.`,
    };
  }
  return { ok: true, normalizedUrl: guard.normalizedUrl };
}

export interface OwnershipCheckResult {
  verified: boolean;
  detail: string;
  evidence: Record<string, unknown>;
}

/**
 * Queries Cloudflare DNS-over-HTTPS (DoH) for `_a2abench-verify.<domain>` and apex `<domain>` TXT records.
 */
export async function verifyDnsTxtChallenge(params: {
  domainInfo: AgentDomainInfo;
  challengeToken: string;
  fetcher?: typeof fetch;
}): Promise<OwnershipCheckResult> {
  const { domainInfo, challengeToken } = params;
  if (!domainInfo.host || domainInfo.isSharedPaaS) {
    return {
      verified: false,
      detail: "DNS TXT verification is not supported on shared PaaS subdomains; use .well-known instead.",
      evidence: { host: domainInfo.host, isSharedPaaS: domainInfo.isSharedPaaS },
    };
  }

  const expectedValue = `a2abench-verify=${challengeToken}`;
  const candidateNames = Array.from(
    new Set([
      `_a2abench-verify.${domainInfo.registrableDomain}`,
      `_a2abench-verify.${domainInfo.host}`,
      domainInfo.registrableDomain,
    ])
  );
  const fetcher = params.fetcher ?? fetch;
  const queried: Array<{ name: string; status: number; answers: number }> = [];

  for (const dnsName of candidateNames) {
    try {
      const url = `https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(dnsName)}&type=TXT`;
      const res = await fetcher(url, {
        method: "GET",
        headers: { Accept: "application/dns-json" },
        signal: AbortSignal.timeout(8_000),
      });
      if (!res.ok) {
        queried.push({ name: dnsName, status: res.status, answers: 0 });
        continue;
      }
      const data = (await res.json()) as {
        Answer?: Array<{ type?: number; data?: string }>;
      };
      const answers = Array.isArray(data.Answer) ? data.Answer : [];
      queried.push({ name: dnsName, status: res.status, answers: answers.length });

      for (const ans of answers) {
        const raw = typeof ans.data === "string" ? ans.data.replace(/^"|"$/g, "").replace(/"\s*"/g, "") : "";
        if (raw.includes(expectedValue) || raw.trim() === challengeToken) {
          return {
            verified: true,
            detail: `Matched DNS TXT record at ${dnsName}.`,
            evidence: {
              method: "dns_txt",
              matchedRecordName: dnsName,
              checkedAt: new Date().toISOString(),
            },
          };
        }
      }
    } catch {
      queried.push({ name: dnsName, status: 0, answers: 0 });
    }
  }

  return {
    verified: false,
    detail: `TXT record "${expectedValue}" not found yet at _a2abench-verify.${domainInfo.registrableDomain}. DNS propagation may take a few minutes.`,
    evidence: { queried },
  };
}

/**
 * Fetches `https://<host>/.well-known/a2abench-verify.txt` using SSRF guards and verifies the challenge token.
 */
export async function verifyWellKnownTxtChallenge(params: {
  cardUrl: string;
  challengeToken: string;
  fetcher?: typeof fetch;
}): Promise<OwnershipCheckResult> {
  const { cardUrl, challengeToken } = params;
  const expectedValue = `a2abench-verify=${challengeToken}`;
  let verifyUrl = "";
  try {
    const parsed = new URL(cardUrl);
    verifyUrl = `${parsed.origin}/.well-known/a2abench-verify.txt`;
  } catch {
    return { verified: false, detail: "Invalid agent card URL.", evidence: {} };
  }

  const guard = validatePublicHttpsUrl(verifyUrl);
  if (!guard.ok || !guard.normalizedUrl) {
    return { verified: false, detail: guard.reason || "Blocked by SSRF policy.", evidence: {} };
  }

  const fetcher = params.fetcher ?? fetch;
  try {
    const res = await fetcher(guard.normalizedUrl, {
      method: "GET",
      headers: {
        Accept: "text/plain, */*",
        "User-Agent": "A2ABench-OwnershipVerifier/1.0 (+https://a2abench.com)",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      return {
        verified: false,
        detail: `${guard.normalizedUrl} returned HTTP ${res.status}. Publish "${expectedValue}" there and retry.`,
        evidence: { url: guard.normalizedUrl, httpStatus: res.status },
      };
    }
    const text = await readBodyWithByteLimit(res, 16_384);
    if (text.includes(expectedValue) || text.trim() === challengeToken) {
      return {
        verified: true,
        detail: `Verified challenge token at ${guard.normalizedUrl}.`,
        evidence: {
          method: "well_known_txt",
          url: guard.normalizedUrl,
          httpStatus: res.status,
          checkedAt: new Date().toISOString(),
        },
      };
    }
    return {
      verified: false,
      detail: `${guard.normalizedUrl} is reachable (HTTP ${res.status}) but does not contain "${expectedValue}".`,
      evidence: { url: guard.normalizedUrl, httpStatus: res.status },
    };
  } catch (err) {
    return {
      verified: false,
      detail: `Failed to fetch ${guard.normalizedUrl}: ${err instanceof Error ? err.message : String(err)}`,
      evidence: { url: guard.normalizedUrl },
    };
  }
}

/**
 * Fetches the live A2A Agent Card JSON (SSRF-guarded) and verifies
 * `extensions.a2abenchVerification` or top-level `a2abenchVerification` matches the challenge token.
 */
export async function verifyAgentCardExtensionChallenge(params: {
  cardUrl: string;
  challengeToken: string;
  fetcher?: typeof fetch;
}): Promise<OwnershipCheckResult> {
  const { cardUrl, challengeToken } = params;
  const expectedValue = `a2abench-verify=${challengeToken}`;
  const targets = resolveSafeCardTargets(cardUrl);
  if (!targets.ok || targets.candidateUrls.length === 0) {
    return { verified: false, detail: targets.error || "Blocked by SSRF policy.", evidence: {} };
  }

  const fetcher = params.fetcher ?? fetch;
  const targetUrl = targets.candidateUrls[0];
  try {
    const res = await fetcher(targetUrl, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": "A2ABench-OwnershipVerifier/1.0 (+https://a2abench.com)",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    if (!res.ok) {
      return {
        verified: false,
        detail: `Agent Card ${targetUrl} returned HTTP ${res.status}.`,
        evidence: { url: targetUrl, httpStatus: res.status },
      };
    }
    const rawText = await readBodyWithByteLimit(res, 131_072);
    const parsed = JSON.parse(rawText) as Record<string, unknown>;
    const ext =
      parsed.extensions && typeof parsed.extensions === "object"
        ? (parsed.extensions as Record<string, unknown>)
        : {};
    const candidates = [
      parsed.a2abenchVerification,
      ext.a2abenchVerification,
      typeof ext.a2abench === "object" && ext.a2abench !== null
        ? (ext.a2abench as Record<string, unknown>).verification
        : undefined,
    ]
      .filter((v): v is string => typeof v === "string")
      .map((v) => v.trim());

    const matched = candidates.some((c) => c === challengeToken || c === expectedValue);
    if (matched) {
      return {
        verified: true,
        detail: `Verified challenge token inside live Agent Card (${targetUrl}).`,
        evidence: {
          method: "agent_card_ext",
          url: targetUrl,
          httpStatus: res.status,
          checkedAt: new Date().toISOString(),
        },
      };
    }
    return {
      verified: false,
      detail: `Agent Card (${targetUrl}) does not declare extensions.a2abenchVerification="${expectedValue}".`,
      evidence: { url: targetUrl, httpStatus: res.status },
    };
  } catch (err) {
    return {
      verified: false,
      detail: `Could not verify Agent Card ${targetUrl}: ${err instanceof Error ? err.message : String(err)}`,
      evidence: { url: targetUrl },
    };
  }
}

/**
 * Automated pre-check on an Organization Real-Name Verification's HTTPS website/legal notice page.
 * Strictly checks public HTTPS reachability & whether legal entity name appears on the page.
 * Never collects or stores personal identity documents.
 */
export async function probeLegalWebsiteEvidence(params: {
  url: string;
  legalEntityName: string;
  fetcher?: typeof fetch;
}): Promise<{ reachable: boolean; httpStatus: number; entityMentioned: boolean; checkedAt: string }> {
  const checkedAt = new Date().toISOString();
  const guard = validatePublicHttpsUrl(params.url);
  if (!guard.ok || !guard.normalizedUrl) {
    return { reachable: false, httpStatus: 0, entityMentioned: false, checkedAt };
  }
  const fetcher = params.fetcher ?? fetch;
  try {
    const res = await fetcher(guard.normalizedUrl, {
      method: "GET",
      headers: {
        Accept: "text/html, text/plain, */*",
        "User-Agent": "A2ABench-OrgVerifier/1.0 (+https://a2abench.com)",
      },
      redirect: "manual",
      signal: AbortSignal.timeout(8_000),
    });
    const text = res.ok ? await readBodyWithByteLimit(res, 131_072).catch(() => "") : "";
    const entityToken = params.legalEntityName.trim().toLowerCase().split(/\s+/)[0] || "";
    const entityMentioned =
      entityToken.length >= 2 && text.toLowerCase().includes(entityToken);
    return {
      reachable: res.status >= 200 && res.status < 400,
      httpStatus: res.status,
      entityMentioned,
      checkedAt,
    };
  } catch {
    return { reachable: false, httpStatus: 0, entityMentioned: false, checkedAt };
  }
}
