import { afterEach, describe, expect, it, vi } from "vitest";
import type { A2AAgentRecord } from "../packages/core/src/types";
import worker from "../workers/api/src/index";
import {
  doesEmailDomainMatchAgent,
  doesWebsiteMatchClaimedDomain,
  extractAgentDomainInfo,
} from "../workers/api/src/lib/ownership";
import type { WorkerEnv } from "../workers/api/src/lib/store";

interface ClaimTestDbState {
  users: Array<{
    id: string;
    email: string;
    email_domain: string;
    trust_level: string;
    created_at: string;
    last_login_at: string;
  }>;
  otps: Array<{
    id: string;
    email: string;
    code_hash: string;
    ip_hash: string;
    attempts: number;
    expires_at: string;
    consumed_at: string | null;
    created_at: string;
  }>;
  sessions: Array<{
    session_hash: string;
    user_id: string;
    ip_hash: string;
    asn: string;
    expires_at: string;
    created_at: string;
  }>;
  claims: Array<{
    id: string;
    agent_slug: string;
    user_id: string;
    target_domain: string;
    method: string;
    challenge_token: string;
    status: string;
    evidence_json: string;
    verified_at: string | null;
    created_at: string;
    updated_at: string;
  }>;
  orgVerifications: Array<{
    id: string;
    agent_slug: string;
    claim_id: string;
    user_id: string;
    legal_entity_name: string;
    jurisdiction: string;
    registration_id: string;
    official_website: string;
    legal_notice_url: string;
    kyc_provider: string;
    status: string;
    evidence_json: string;
    reviewer_note: string;
    verified_at: string | null;
    created_at: string;
    updated_at: string;
  }>;
  rateEvents: Array<{ bucket_key: string; created_at: string }>;
}

function createClaimTestEnv(adminToken = "test-admin-secret-token") {
  const state: ClaimTestDbState = {
    users: [],
    otps: [],
    sessions: [],
    claims: [],
    orgVerifications: [],
    rateEvents: [],
  };
  const sentEmails: Array<{ to: unknown; text?: string }> = [];

  const mockDb = {
    prepare(sql: string) {
      const norm = sql.replace(/\s+/g, " ").trim().toUpperCase();
      return {
        args: [] as unknown[],
        bind(...args: unknown[]) {
          this.args = args;
          return this;
        },
        async run() {
          if (norm.startsWith("INSERT INTO ABUSE_RATE_EVENTS")) {
            state.rateEvents.push({ bucket_key: String(this.args[0]), created_at: String(this.args[1]) });
          } else if (norm.startsWith("INSERT INTO EMAIL_OTP_CODES")) {
            state.otps.push({
              id: String(this.args[0]),
              email: String(this.args[1]),
              code_hash: String(this.args[2]),
              ip_hash: String(this.args[3]),
              attempts: 0,
              expires_at: String(this.args[4]),
              consumed_at: null,
              created_at: String(this.args[5]),
            });
          } else if (norm.startsWith("UPDATE EMAIL_OTP_CODES SET CONSUMED_AT")) {
            const o = state.otps.find((x) => x.id === String(this.args[1]));
            if (o) o.consumed_at = String(this.args[0]);
          } else if (norm.startsWith("INSERT INTO USERS")) {
            state.users.push({
              id: String(this.args[0]),
              email: String(this.args[1]),
              email_domain: String(this.args[2]),
              trust_level: String(this.args[3]),
              created_at: String(this.args[4]),
              last_login_at: String(this.args[5]),
            });
          } else if (norm.startsWith("UPDATE USERS SET TRUST_LEVEL = 'DOMAIN_TRUSTED'")) {
            const u = state.users.find((x) => x.id === String(this.args[0]));
            if (u) u.trust_level = "domain_trusted";
          } else if (norm.startsWith("UPDATE USERS SET TRUST_LEVEL = 'ORG_VERIFIED'")) {
            const u = state.users.find((x) => x.id === String(this.args[0]));
            if (u) u.trust_level = "org_verified";
          } else if (norm.startsWith("UPDATE USERS SET LAST_LOGIN_AT")) {
            const u = state.users.find((x) => x.id === String(this.args[1]));
            if (u) u.last_login_at = String(this.args[0]);
          } else if (norm.startsWith("INSERT INTO USER_SESSIONS")) {
            state.sessions.push({
              session_hash: String(this.args[0]),
              user_id: String(this.args[1]),
              ip_hash: String(this.args[2]),
              asn: String(this.args[3]),
              expires_at: String(this.args[4]),
              created_at: String(this.args[5]),
            });
          } else if (norm.startsWith("INSERT INTO AGENT_CLAIMS")) {
            state.claims.push({
              id: String(this.args[0]),
              agent_slug: String(this.args[1]),
              user_id: String(this.args[2]),
              target_domain: String(this.args[3]),
              method: norm.includes("'DOMAIN_EMAIL'") ? "domain_email" : String(this.args[4]),
              challenge_token: norm.includes("'DOMAIN_EMAIL'") ? String(this.args[4]) : String(this.args[5]),
              status: "pending",
              evidence_json: "{}",
              verified_at: null,
              created_at: norm.includes("'DOMAIN_EMAIL'") ? String(this.args[5]) : String(this.args[6]),
              updated_at: norm.includes("'DOMAIN_EMAIL'") ? String(this.args[6]) : String(this.args[7]),
            });
          } else if (norm.startsWith("UPDATE AGENT_CLAIMS SET METHOD = ?, STATUS = 'VERIFIED'")) {
            const c = state.claims.find((x) => x.id === String(this.args[4]));
            if (c) {
              c.method = String(this.args[0]);
              c.status = "verified";
              c.evidence_json = String(this.args[1]);
              c.verified_at = String(this.args[2]);
              c.updated_at = String(this.args[3]);
            }
          } else if (norm.startsWith("INSERT INTO ORG_VERIFICATIONS")) {
            state.orgVerifications.push({
              id: String(this.args[0]),
              agent_slug: String(this.args[1]),
              claim_id: String(this.args[2]),
              user_id: String(this.args[3]),
              legal_entity_name: String(this.args[4]),
              jurisdiction: String(this.args[5]),
              registration_id: String(this.args[6]),
              official_website: String(this.args[7]),
              legal_notice_url: String(this.args[8]),
              kyc_provider: "domain_legal_check",
              status: "pending_review",
              evidence_json: String(this.args[9]),
              reviewer_note: "",
              verified_at: null,
              created_at: String(this.args[10]),
              updated_at: String(this.args[11]),
            });
          } else if (norm.startsWith("UPDATE ORG_VERIFICATIONS SET STATUS = ?")) {
            const v = state.orgVerifications.find((x) => x.id === String(this.args[4]));
            if (v) {
              v.status = String(this.args[0]);
              v.reviewer_note = String(this.args[1]);
              v.verified_at = this.args[2] ? String(this.args[2]) : null;
              v.updated_at = String(this.args[3]);
            }
          }
          return { success: true };
        },
        async first<T>() {
          if (norm.includes("FROM ABUSE_RATE_EVENTS")) {
            const [key, cutoff] = [String(this.args[0]), String(this.args[1])];
            return {
              cnt: state.rateEvents.filter((e) => e.bucket_key === key && e.created_at >= cutoff).length,
            } as T;
          }
          if (norm.includes("FROM EMAIL_OTP_CODES")) {
            const [email, now] = [String(this.args[0]), String(this.args[1])];
            return (state.otps.find((o) => o.email === email && !o.consumed_at && o.expires_at > now) ?? null) as T;
          }
          if (norm.includes("FROM USERS WHERE EMAIL = ?")) {
            return (state.users.find((u) => u.email === String(this.args[0])) ?? null) as T;
          }
          if (norm.includes("FROM USER_SESSIONS S JOIN USERS U")) {
            const [hash, now] = [String(this.args[0]), String(this.args[1])];
            const s = state.sessions.find((x) => x.session_hash === hash && x.expires_at > now);
            if (!s) return null as T;
            return (state.users.find((u) => u.id === s.user_id) ?? null) as T;
          }
          if (norm.includes("FROM AGENT_CLAIMS WHERE AGENT_SLUG = ? AND USER_ID = ? AND STATUS = 'VERIFIED'")) {
            return (state.claims.find(
              (c) => c.agent_slug === String(this.args[0]) && c.user_id === String(this.args[1]) && c.status === "verified"
            ) ?? null) as T;
          }
          if (norm.includes("FROM AGENT_CLAIMS WHERE AGENT_SLUG = ? AND USER_ID = ?")) {
            return (state.claims.find(
              (c) => c.agent_slug === String(this.args[0]) && c.user_id === String(this.args[1])
            ) ?? null) as T;
          }
          if (norm.includes("FROM AGENT_CLAIMS WHERE AGENT_SLUG = ? AND STATUS = 'VERIFIED'")) {
            return (state.claims.find(
              (c) => c.agent_slug === String(this.args[0]) && c.status === "verified"
            ) ?? null) as T;
          }
          if (norm.includes("FROM ORG_VERIFICATIONS WHERE ID = ?")) {
            return (state.orgVerifications.find((v) => v.id === String(this.args[0])) ?? null) as T;
          }
          if (norm.includes("FROM ORG_VERIFICATIONS WHERE AGENT_SLUG = ? AND STATUS = 'VERIFIED'")) {
            return (state.orgVerifications.find(
              (v) => v.agent_slug === String(this.args[0]) && v.status === "verified"
            ) ?? null) as T;
          }
          if (norm.includes("FROM ORG_VERIFICATIONS WHERE AGENT_SLUG = ? AND USER_ID = ?")) {
            return (state.orgVerifications.find(
              (v) => v.agent_slug === String(this.args[0]) && v.user_id === String(this.args[1])
            ) ?? null) as T;
          }
          return null as T;
        },
        async all<T>() {
          if (norm.includes("FROM AGENT_CLAIMS WHERE STATUS = 'VERIFIED'")) {
            return { results: state.claims.filter((c) => c.status === "verified") as T[] };
          }
          if (norm.includes("FROM ORG_VERIFICATIONS WHERE STATUS = 'VERIFIED'")) {
            return { results: state.orgVerifications.filter((v) => v.status === "verified") as T[] };
          }
          if (norm.includes("FROM ORG_VERIFICATIONS")) {
            const st = this.args[0] ? String(this.args[0]) : null;
            const list = st ? state.orgVerifications.filter((v) => v.status === st) : state.orgVerifications;
            return { results: list as T[] };
          }
          return { results: [] as T[] };
        },
      };
    },
  } as unknown as D1Database;

  const env = {
    DB: mockDb,
    EMAIL: {
      send: async (msg: { to: unknown; text?: string }) => {
        sentEmails.push(msg);
        return { messageId: `msg_${sentEmails.length}` };
      },
    } as unknown as SendEmail,
    ASSETS: { fetch: async () => new Response("Not Found", { status: 404 }) } as unknown as Fetcher,
    SITE_URL: "https://a2abench.com",
    EMAIL_FROM: "noreply@a2abench.com",
    TURNSTILE_SITE_KEY: "0x4AAAAAAGpSceqG5D1ZwEU1",
    TURNSTILE_HOSTNAMES: "a2abench.com,www.a2abench.com",
    AUTH_HMAC_SECRET: "test-claim-hmac-secret-32-bytes-key",
    ADMIN_TOKEN: adminToken,
    X402_MODE: "sandbox",
    X402_NETWORK: "eip155:8453",
    X402_ASSET: "USDC",
    X402_PAY_TO: "0x000000000000000000000000000000000000A2AB",
    X402_FACILITATOR_URL: "https://x402.org/facilitator",
  } as unknown as WorkerEnv;

  const ctx = {
    waitUntil: () => {},
    passThroughOnException: () => {},
  } as unknown as ExecutionContext;

  async function signIn(email: string): Promise<string> {
    await worker.fetch(
      new Request("https://a2abench.com/api/v1/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.55" },
        body: JSON.stringify({ email }),
      }),
      env,
      ctx
    );
    const code = String(sentEmails[sentEmails.length - 1].text || "").match(/\b(\d{6})\b/)![1];
    const verifyRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.55" },
        body: JSON.stringify({ email, code }),
      }),
      env,
      ctx
    );
    return (verifyRes.headers.get("Set-Cookie") || "").split(";")[0];
  }

  return { env, ctx, state, signIn };
}

describe("Ownership Domain Rules & PaaS Guardrails", () => {
  it("handles multi-part TLDs and blocks shared PaaS roots from domain-email claims", () => {
    const uk = extractAgentDomainInfo("https://pay.algovoi.co.uk/.well-known/agent-card.json");
    expect(uk.registrableDomain).toBe("algovoi.co.uk");
    expect(uk.isSharedPaaS).toBe(false);
    expect(doesEmailDomainMatchAgent("founder@algovoi.co.uk".split("@")[1], uk)).toBe(true);
    expect(doesEmailDomainMatchAgent("attacker.co.uk", uk)).toBe(false);

    const paas = extractAgentDomainInfo("https://lucio-kits.1j25pn.workers.dev/.well-known/agent-card.json");
    expect(paas.isSharedPaaS).toBe(true);
    expect(doesEmailDomainMatchAgent("workers.dev", paas)).toBe(false);

    expect(doesWebsiteMatchClaimedDomain("https://algovoi.co.uk/legal", uk).ok).toBe(true);
    expect(doesWebsiteMatchClaimedDomain("https://other-site.com", uk).ok).toBe(false);
  });
});

describe("Agent Claim (Domain Email, DNS TXT, .well-known) & Org Real-Name Verification", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("verifies 1-click Domain Email Claim, blocks Org Verify until claimed, and completes Admin Org Verification without altering Bench Score", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.startsWith("https://algovoi.co.uk")) {
          return new Response("<html><body>AlgoVoi Ltd. Registered in GB.</body></html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          });
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const { env, ctx, state, signIn } = createClaimTestEnv("super-secret-admin");
    const cookie = await signIn("founder@algovoi.co.uk");

    // Baseline Bench Score before claim/org verify
    const before = (await (
      await worker.fetch(new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail.json"), env, ctx)
    ).json()) as { agent: A2AAgentRecord };

    // Org Verify blocked before claim is verified (403)
    const earlyOrg = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail/org-verify", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          legalEntityName: "AlgoVoi Ltd.",
          jurisdiction: "GB",
          officialWebsite: "https://algovoi.co.uk",
        }),
      }),
      env,
      ctx
    );
    expect(earlyOrg.status).toBe(403);

    // Start claim -> emailDomainMatches is true
    const startRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail/claim/start", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: "{}",
      }),
      env,
      ctx
    );
    expect(startRes.status).toBe(200);
    const startJson = (await startRes.json()) as { emailDomainMatches: boolean; claim: { challengeToken: string } };
    expect(startJson.emailDomainMatches).toBe(true);

    // Verify via domain_email -> instant verified claim + domain_trusted
    const verifyRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail/claim/verify", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ method: "domain_email" }),
      }),
      env,
      ctx
    );
    expect(verifyRes.status).toBe(200);
    const verifyJson = (await verifyRes.json()) as { verified: boolean };
    expect(verifyJson.verified).toBe(true);
    expect(state.users[0].trust_level).toBe("domain_trusted");

    // Submit Org Verification with mismatched website -> 400
    const badSiteOrg = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail/org-verify", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          legalEntityName: "AlgoVoi Ltd.",
          jurisdiction: "GB",
          officialWebsite: "https://unrelated-domain.com",
        }),
      }),
      env,
      ctx
    );
    expect(badSiteOrg.status).toBe(400);

    // Submit valid Org Verification -> 201 pending_review
    const orgRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail/org-verify", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({
          legalEntityName: "AlgoVoi Ltd.",
          jurisdiction: "GB",
          registrationId: "UK-14882910",
          officialWebsite: "https://algovoi.co.uk",
          legalNoticeUrl: "https://algovoi.co.uk/legal",
        }),
      }),
      env,
      ctx
    );
    expect(orgRes.status).toBe(201);
    const orgJson = (await orgRes.json()) as {
      verification: { id: string; status: string; automatedPrecheck: { reachable: boolean; entityMentioned: boolean } };
    };
    expect(orgJson.verification.status).toBe("pending_review");
    expect(orgJson.verification.automatedPrecheck.reachable).toBe(true);
    expect(orgJson.verification.automatedPrecheck.entityMentioned).toBe(true);

    // Admin reviews & approves Org Verification
    const reviewRes = await worker.fetch(
      new Request(`https://a2abench.com/api/v1/admin/verifications/${orgJson.verification.id}/review`, {
        method: "POST",
        headers: {
          Authorization: "Bearer super-secret-admin",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ decision: "verified", note: "UK Companies House matched." }),
      }),
      env,
      ctx
    );
    expect(reviewRes.status).toBe(200);
    expect(state.users[0].trust_level).toBe("org_verified");

    // Verify public agent API overlays ownership badge WITHOUT changing Bench Score
    const after = (await (
      await worker.fetch(new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail.json"), env, ctx)
    ).json()) as { agent: A2AAgentRecord };
    expect(after.agent.compositeScore).toBe(before.agent.compositeScore);
    expect(after.agent.ownership).toMatchObject({
      claimed: true,
      claimMethod: "domain_email",
      orgVerified: true,
      legalEntityName: "AlgoVoi Ltd.",
      jurisdiction: "GB",
    });
  });

  it("verifies ownership via Cloudflare DoH DNS TXT and HTTPS .well-known/a2abench-verify.txt", async () => {
    const { env, ctx, signIn } = createClaimTestEnv();
    const cookie = await signIn("dev@gmail.com");

    // 1. Start claim for mandateshield-payments-a2a (gmail user must use DNS TXT or .well-known)
    const startRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/mandateshield-payments-a2a/claim/start", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: "{}",
      }),
      env,
      ctx
    );
    const startJson = (await startRes.json()) as {
      emailDomainMatches: boolean;
      claim: { challengeToken: string; recordValue: string; wellKnownUrl: string };
    };
    expect(startJson.emailDomainMatches).toBe(false);

    // Attempting domain_email with gmail fails 403
    const failEmail = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/mandateshield-payments-a2a/claim/verify", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ method: "domain_email" }),
      }),
      env,
      ctx
    );
    expect(failEmail.status).toBe(403);

    // Mock Cloudflare DoH DNS TXT response with matching challenge token
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("cloudflare-dns.com/dns-query")) {
          return new Response(
            JSON.stringify({
              Status: 0,
              Answer: [{ type: 16, data: `"${startJson.claim.recordValue}"` }],
            }),
            { status: 200, headers: { "Content-Type": "application/dns-json" } }
          );
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const dnsRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/mandateshield-payments-a2a/claim/verify", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ method: "dns_txt" }),
      }),
      env,
      ctx
    );
    expect(dnsRes.status).toBe(200);
    expect(((await dnsRes.json()) as { verified: boolean }).verified).toBe(true);

    // 2. Verify a shared PaaS (workers.dev) agent via .well-known/a2abench-verify.txt
    const paasStart = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/lucio-kits/claim/start", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: "{}",
      }),
      env,
      ctx
    );
    const paasJson = (await paasStart.json()) as {
      claim: { recordValue: string; wellKnownUrl: string };
    };

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url === paasJson.claim.wellKnownUrl) {
          return new Response(`${paasJson.claim.recordValue}\n`, { status: 200 });
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const wkRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/lucio-kits/claim/verify", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", Cookie: cookie, "Content-Type": "application/json" },
        body: JSON.stringify({ method: "well_known_txt" }),
      }),
      env,
      ctx
    );
    expect(wkRes.status).toBe(200);
    expect(((await wkRes.json()) as { verified: boolean }).verified).toBe(true);
  });
});
