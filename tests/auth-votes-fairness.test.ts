import { afterEach, describe, expect, it, vi } from "vitest";
import agentsSeed from "../data/agents.seed.json";
import {
  computeCompositeScore,
  isSelfHostedAgent,
  latencyToScore,
  recommendAgents,
  scoreToGrade,
} from "../packages/core/src/scoring";
import type { A2AAgentRecord } from "../packages/core/src/types";
import { isDisposableEmailDomain, validateVotingEmail } from "../workers/api/src/lib/anti-abuse";
import worker from "../workers/api/src/index";
import type { WorkerEnv } from "../workers/api/src/lib/store";

const ALL_AGENTS = agentsSeed as unknown as A2AAgentRecord[];

interface MockAuthDbState {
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
  votes: Array<{
    id: string;
    agent_slug: string;
    user_id: string;
    vote_value: number;
    weight: number;
    status: string;
    ip_hash: string;
    asn: string;
    created_at: string;
    updated_at: string;
  }>;
  rateEvents: Array<{ bucket_key: string; created_at: string }>;
  benchmarkRuns: Array<{
    agent_slug: string;
    rpc_p50_ms: number;
    rpc_p95_ms: number;
    rpc_p99_ms: number;
    discovery_ttfb_ms: number;
    success_rate_pct: number;
    mode: string;
    created_at: string;
  }>;
}

function createAuthVoteEnv(overrides?: {
  turnstileSecret?: string;
  benchmarkRuns?: MockAuthDbState["benchmarkRuns"];
}) {
  const state: MockAuthDbState = {
    users: [],
    otps: [],
    sessions: [],
    votes: [],
    rateEvents: [],
    benchmarkRuns: overrides?.benchmarkRuns ?? [],
  };

  const sentEmails: Array<{ to: unknown; from: unknown; subject: string; text?: string; html?: string }> = [];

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
            state.rateEvents.push({
              bucket_key: String(this.args[0]),
              created_at: String(this.args[1]),
            });
          } else if (norm.startsWith("DELETE FROM ABUSE_RATE_EVENTS")) {
            const cutoff = String(this.args[0]);
            state.rateEvents = state.rateEvents.filter((e) => e.created_at >= cutoff);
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
          } else if (norm.startsWith("UPDATE EMAIL_OTP_CODES SET ATTEMPTS = ATTEMPTS + 1")) {
            const row = state.otps.find((o) => o.id === String(this.args[0]));
            if (row) row.attempts += 1;
          } else if (norm.startsWith("UPDATE EMAIL_OTP_CODES SET CONSUMED_AT")) {
            const row = state.otps.find((o) => o.id === String(this.args[1]));
            if (row) row.consumed_at = String(this.args[0]);
          } else if (norm.startsWith("INSERT INTO USERS")) {
            state.users.push({
              id: String(this.args[0]),
              email: String(this.args[1]),
              email_domain: String(this.args[2]),
              trust_level: String(this.args[3]),
              created_at: String(this.args[4]),
              last_login_at: String(this.args[5]),
            });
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
          } else if (norm.startsWith("DELETE FROM USER_SESSIONS")) {
            state.sessions = state.sessions.filter((s) => s.session_hash !== String(this.args[0]));
          } else if (norm.startsWith("INSERT INTO AGENT_VOTES")) {
            state.votes.push({
              id: String(this.args[0]),
              agent_slug: String(this.args[1]),
              user_id: String(this.args[2]),
              vote_value: 1,
              weight: Number(this.args[3]),
              status: String(this.args[4]),
              ip_hash: String(this.args[5]),
              asn: String(this.args[6]),
              created_at: String(this.args[7]),
              updated_at: String(this.args[8]),
            });
          } else if (norm.startsWith("DELETE FROM AGENT_VOTES")) {
            state.votes = state.votes.filter((v) => v.id !== String(this.args[0]));
          }
          return { success: true };
        },
        async first<T>() {
          if (norm.includes("FROM ABUSE_RATE_EVENTS")) {
            const [key, cutoff] = [String(this.args[0]), String(this.args[1])];
            const cnt = state.rateEvents.filter((e) => e.bucket_key === key && e.created_at >= cutoff).length;
            return { cnt } as T;
          }
          if (norm.includes("FROM EMAIL_OTP_CODES")) {
            const [email, now] = [String(this.args[0]), String(this.args[1])];
            const matching = state.otps
              .filter((o) => o.email === email && !o.consumed_at && o.expires_at > now)
              .sort((a, b) => b.created_at.localeCompare(a.created_at));
            return (matching[0] ?? null) as T;
          }
          if (norm.includes("FROM USERS WHERE EMAIL = ?")) {
            return (state.users.find((u) => u.email === String(this.args[0])) ?? null) as T;
          }
          if (norm.includes("FROM USER_SESSIONS S JOIN USERS U")) {
            const [hash, now] = [String(this.args[0]), String(this.args[1])];
            const sess = state.sessions.find((s) => s.session_hash === hash && s.expires_at > now);
            if (!sess) return null as T;
            const user = state.users.find((u) => u.id === sess.user_id);
            return (user ?? null) as T;
          }
          if (norm.includes("SELECT ID, STATUS FROM AGENT_VOTES WHERE AGENT_SLUG = ? AND USER_ID = ?")) {
            const [slug, uid] = [String(this.args[0]), String(this.args[1])];
            return (state.votes.find((v) => v.agent_slug === slug && v.user_id === uid) ?? null) as T;
          }
          if (norm.includes("COUNT(DISTINCT V.USER_ID)")) {
            const [slug, matchVal, hourAgo, dayAgo] = this.args.map(String);
            const byAsn = norm.includes("V.ASN = ?");
            const ids = new Set<string>();
            for (const v of state.votes) {
              if (v.agent_slug !== slug || v.created_at < hourAgo) continue;
              if (byAsn ? v.asn !== matchVal : v.ip_hash !== matchVal) continue;
              const u = state.users.find((x) => x.id === v.user_id);
              if (u && u.created_at >= dayAgo) ids.add(v.user_id);
            }
            return { cnt: ids.size } as T;
          }
          if (norm.includes("COUNT(*) AS CNT FROM AGENT_VOTES WHERE AGENT_SLUG = ?")) {
            const slug = String(this.args[0]);
            const cnt = state.votes.filter(
              (v) => v.agent_slug === slug && v.status === "active" && v.vote_value > 0
            ).length;
            return { cnt } as T;
          }
          return null as T;
        },
        async all<T>() {
          if (norm.includes("FROM BENCHMARK_RUNS")) {
            return { results: state.benchmarkRuns as T[] };
          }
          if (norm.includes("FROM AGENT_VOTES WHERE STATUS = 'ACTIVE'")) {
            const map = new Map<string, number>();
            for (const v of state.votes) {
              if (v.status === "active" && v.vote_value > 0) {
                map.set(v.agent_slug, (map.get(v.agent_slug) ?? 0) + 1);
              }
            }
            const results = Array.from(map.entries()).map(([agent_slug, cnt]) => ({
              agent_slug,
              cnt,
              vote_count: cnt,
            }));
            return { results: results as T[] };
          }
          if (norm.includes("SELECT AGENT_SLUG FROM AGENT_VOTES WHERE USER_ID = ?")) {
            const uid = String(this.args[0]);
            const results = state.votes
              .filter((v) => v.user_id === uid && v.vote_value > 0)
              .map((v) => ({ agent_slug: v.agent_slug }));
            return { results: results as T[] };
          }
          return { results: [] as T[] };
        },
      };
    },
  } as unknown as D1Database;

  const env = {
    DB: mockDb,
    EMAIL: {
      async send(msg: { to: unknown; from: unknown; subject: string; text?: string; html?: string }) {
        sentEmails.push(msg);
        return { messageId: `msg_${sentEmails.length}` };
      },
    },
    ASSETS: { fetch: async () => new Response("Not Found", { status: 404 }) } as unknown as Fetcher,
    SITE_URL: "https://a2abench.com",
    EMAIL_FROM: "noreply@a2abench.com",
    TURNSTILE_SITE_KEY: "0x4AAAAAAGpSceqG5D1ZwEU1",
    TURNSTILE_HOSTNAMES: "a2abench.com,www.a2abench.com",
    TURNSTILE_SECRET_KEY: overrides?.turnstileSecret,
    AUTH_HMAC_SECRET: "test-auth-hmac-secret-32-bytes-minimum-key",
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

  return { env, ctx, state, sentEmails };
}

describe("Scoring Fairness, Latency Grade Caps & Self-Hosted Exclusion", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("caps grades honestly on high tail latency (>1000ms never A+, >1500ms max B+)", () => {
    expect(latencyToScore(1311)).toBe(50);
    const highCompositeWithSlowP95 = computeCompositeScore({
      protocol: 100,
      utility: 100,
      latency: latencyToScore(1311),
      reliability: 100,
      security: 100,
      payment: 100,
    });
    expect(highCompositeWithSlowP95).toBeLessThan(94);
    expect(scoreToGrade(96, { p95Ms: 1311, uptime30d: 100 })).toBe("A");
    expect(scoreToGrade(96, { p95Ms: 1600, uptime30d: 100 })).toBe("B+");
    expect(scoreToGrade(96, { p95Ms: 180, uptime30d: 100 })).toBe("A+");
  });

  it("excludes A2ABench self-hosted endpoint completely from the neutral third-party benchmark catalog & recommendations", () => {
    // Hard neutrality invariant: the benchmark operator never enters or ranks in its own leaderboard
    expect(ALL_AGENTS.some((a) => isSelfHostedAgent(a))).toBe(false);
    expect(ALL_AGENTS[0].slug).toBe("khoaphan-a2a-engineering");

    const recs = recommendAgents(ALL_AGENTS, { limit: 10 });
    expect(recs.length).toBe(10);
    expect(recs.some((r) => isSelfHostedAgent(r.agent))).toBe(false);
  });

  it("recalculates latency score, compositeScore, and capped grade when D1 overlays slow telemetry", async () => {
    const { env, ctx } = createAuthVoteEnv({
      benchmarkRuns: [
        {
          agent_slug: "khoaphan-a2a-engineering",
          rpc_p50_ms: 1200,
          rpc_p95_ms: 1311,
          rpc_p99_ms: 1350,
          discovery_ttfb_ms: 40,
          success_rate_pct: 100,
          mode: "edge_live",
          created_at: new Date().toISOString(),
        },
      ],
    });

    const res = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/khoaphan-a2a-engineering.json"),
      env,
      ctx
    );
    expect(res.status).toBe(200);
    const data = (await res.json()) as { agent: A2AAgentRecord };
    expect(data.agent.p95Ms).toBe(1311);
    expect(data.agent.scores.latency).toBe(50);
    expect(data.agent.compositeScore).toBeLessThan(94);
    expect(data.agent.grade).toBe("A");
  });
});

describe("Email OTP Auth, Cloudflare Turnstile & Anti-Abuse Community Voting", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("blocks disposable email domains", () => {
    expect(isDisposableEmailDomain("mailinator.com")).toBe(true);
    expect(isDisposableEmailDomain("10minutemail.com")).toBe(true);
    expect(validateVotingEmail("bot@yopmail.com").reason).toBe("disposable_email_blocked");
    expect(validateVotingEmail("engineer@rustfs.com").ok).toBe(true);
  });

  it("completes Cloudflare Turnstile + Email OTP login, casts verified vote, and keeps Bench Score untouched", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("challenges.cloudflare.com/turnstile/v0/siteverify")) {
          return new Response(
            JSON.stringify({
              success: true,
              action: "auth_otp",
              hostname: "a2abench.com",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        return new Response("Not Found", { status: 404 });
      })
    );

    const { env, ctx, sentEmails } = createAuthVoteEnv({ turnstileSecret: "test-secret" });

    // 1. Disposable email rejected 400
    const badEmailRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
        body: JSON.stringify({ email: "spam@mailinator.com", turnstileToken: "tok" }),
      }),
      env,
      ctx
    );
    expect(badEmailRes.status).toBe(400);

    // 2. Missing Turnstile token rejected 403
    const noTokenRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
        body: JSON.stringify({ email: "alice@company.dev" }),
      }),
      env,
      ctx
    );
    expect(noTokenRes.status).toBe(403);

    // 3. Valid email + Turnstile token sends OTP via Cloudflare Email Service
    const reqOtpRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/auth/otp/request", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
        body: JSON.stringify({ email: "alice@company.dev", turnstileToken: "valid-token", locale: "zh" }),
      }),
      env,
      ctx
    );
    expect(reqOtpRes.status).toBe(200);
    expect(sentEmails.length).toBe(1);
    const codeMatch = String(sentEmails[0].text || "").match(/\b(\d{6})\b/);
    expect(codeMatch).toBeTruthy();
    const otpCode = codeMatch![1];

    // 4. Wrong OTP fails 400
    const wrongOtpRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
        body: JSON.stringify({ email: "alice@company.dev", code: otpCode === "000000" ? "111111" : "000000" }),
      }),
      env,
      ctx
    );
    expect(wrongOtpRes.status).toBe(400);

    // 5. Correct OTP issues HttpOnly Secure session cookie
    const verifyRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/auth/otp/verify", {
        method: "POST",
        headers: { "Content-Type": "application/json", "CF-Connecting-IP": "203.0.113.10" },
        body: JSON.stringify({ email: "alice@company.dev", code: otpCode }),
      }),
      env,
      ctx
    );
    expect(verifyRes.status).toBe(200);
    const setCookie = verifyRes.headers.get("Set-Cookie") || "";
    expect(setCookie).toContain("a2ab_session=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    const cookiePair = setCookie.split(";")[0];

    // 6. Unauthenticated vote fails 401
    const unauthVote = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail/vote", {
        method: "POST",
        headers: { Origin: "https://a2abench.com", "Content-Type": "application/json" },
        body: "{}",
      }),
      env,
      ctx
    );
    expect(unauthVote.status).toBe(401);

    // 7. Cross-site CSRF vote fails 403
    const csrfVote = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail/vote", {
        method: "POST",
        headers: {
          Origin: "https://evil.example",
          Cookie: cookiePair,
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
      env,
      ctx
    );
    expect(csrfVote.status).toBe(403);

    // 8. Capture baseline technical Bench Score before voting
    const beforeAgent = (await (
      await worker.fetch(new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail.json"), env, ctx)
    ).json()) as { agent: A2AAgentRecord };

    // 9. Cast verified vote (0 -> 1)
    const voteOn = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail/vote", {
        method: "POST",
        headers: {
          Origin: "https://a2abench.com",
          Cookie: cookiePair,
          "CF-Connecting-IP": "203.0.113.10",
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
      env,
      ctx
    );
    expect(voteOn.status).toBe(200);
    const voteOnJson = (await voteOn.json()) as { voted: boolean; verifiedVotes: number; flagged: boolean };
    expect(voteOnJson).toMatchObject({ voted: true, verifiedVotes: 1, flagged: false });

    // Verify technical Bench Score is 100% untouched (strict dual-track isolation)
    const afterAgent = (await (
      await worker.fetch(new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail.json"), env, ctx)
    ).json()) as { agent: A2AAgentRecord };
    expect(afterAgent.agent.compositeScore).toBe(beforeAgent.agent.compositeScore);
    expect(afterAgent.agent.verifiedVotes).toBe(1);

    // 10. Toggle vote off (1 -> 0)
    const voteOff = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/algovoi-payable-rail/vote", {
        method: "POST",
        headers: {
          Origin: "https://a2abench.com",
          Cookie: cookiePair,
          "CF-Connecting-IP": "203.0.113.10",
          "Content-Type": "application/json",
        },
        body: "{}",
      }),
      env,
      ctx
    );
    const voteOffJson = (await voteOff.json()) as { voted: boolean; verifiedVotes: number };
    expect(voteOffJson).toMatchObject({ voted: false, verifiedVotes: 0 });
  });

  it("flags coordinated same-IP new-account brigading votes and excludes them from verifiedVotes", async () => {
    const { env, ctx, sentEmails } = createAuthVoteEnv();

    const castAs = async (email: string) => {
      await worker.fetch(
        new Request("https://a2abench.com/api/v1/auth/otp/request", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.77" },
          body: JSON.stringify({ email }),
        }),
        env,
        ctx
      );
      const last = sentEmails[sentEmails.length - 1];
      const code = String(last.text || "").match(/\b(\d{6})\b/)![1];
      const v = await worker.fetch(
        new Request("https://a2abench.com/api/v1/auth/otp/verify", {
          method: "POST",
          headers: { "Content-Type": "application/json", "CF-Connecting-IP": "198.51.100.77" },
          body: JSON.stringify({ email, code }),
        }),
        env,
        ctx
      );
      const cookie = (v.headers.get("Set-Cookie") || "").split(";")[0];
      const res = await worker.fetch(
        new Request("https://a2abench.com/api/v1/agents/khoaphan-a2a-engineering/vote", {
          method: "POST",
          headers: {
            Origin: "https://a2abench.com",
            Cookie: cookie,
            "CF-Connecting-IP": "198.51.100.77",
            "Content-Type": "application/json",
          },
          body: "{}",
        }),
        env,
        ctx
      );
      return (await res.json()) as { voted: boolean; flagged: boolean; verifiedVotes: number };
    };

    const r1 = await castAs("u1@acme.org");
    const r2 = await castAs("u2@acme.org");
    const r3 = await castAs("u3@acme.org");
    const r4 = await castAs("u4@acme.org");

    expect(r1).toMatchObject({ voted: true, flagged: false, verifiedVotes: 1 });
    expect(r2).toMatchObject({ voted: true, flagged: false, verifiedVotes: 2 });
    expect(r3).toMatchObject({ voted: true, flagged: false, verifiedVotes: 3 });
    // 4th new account from the same IP hash within 1h is flagged and excluded from verified count
    expect(r4).toMatchObject({ voted: true, flagged: true, verifiedVotes: 3 });
  });
});

describe("Service Region & Supported Language Filtering (Global Expanded Catalog)", () => {
  it("tags all third-party agents with valid regions and languages across CN/JP/KR/AR/EU/NA/LATAM", () => {
    expect(ALL_AGENTS.length).toBeGreaterThanOrEqual(169);
    expect(ALL_AGENTS.some((a) => isSelfHostedAgent(a))).toBe(false);

    const regions = new Set<string>();
    const langs = new Set<string>();
    for (const a of ALL_AGENTS) {
      expect(typeof a.region).toBe("string");
      expect(Array.isArray(a.languages) && a.languages.length > 0).toBe(true);
      regions.add(a.region!);
      for (const l of a.languages!) langs.add(l);
    }

    for (const expectedRegion of ["global", "cn", "na", "eu", "apac", "mena", "latam"]) {
      expect(regions.has(expectedRegion)).toBe(true);
    }
    for (const expectedLang of ["en", "zh", "ja", "ko", "ar", "de", "fr", "pt", "es"]) {
      expect(langs.has(expectedLang)).toBe(true);
    }
  });

  it("filters REST /api/v1/leaderboard.json, /index.md, /api/v1/recommend, and /a2a/rpc by region and language", async () => {
    const { env, ctx } = createAuthVoteEnv();

    // 1. REST leaderboard by region=cn
    const cnRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/leaderboard.json?region=cn"),
      env,
      ctx
    );
    expect(cnRes.status).toBe(200);
    const cnData = (await cnRes.json()) as { count: number; agents: A2AAgentRecord[] };
    expect(cnData.count).toBe(9);
    expect(cnData.agents.every((a) => a.region === "cn")).toBe(true);
    expect(cnData.agents.some((a) => a.slug === "zdai")).toBe(true);

    // 2. REST leaderboard by lang=ja, lang=ko, lang=ar
    for (const [langCode, minCount] of [
      ["zh", 10],
      ["ja", 5],
      ["ko", 4],
      ["ar", 5],
    ] as const) {
      const res = await worker.fetch(
        new Request(`https://a2abench.com/api/v1/leaderboard.json?lang=${langCode}`),
        env,
        ctx
      );
      expect(res.status).toBe(200);
      const data = (await res.json()) as { count: number; agents: A2AAgentRecord[] };
      expect(data.count).toBeGreaterThanOrEqual(minCount);
      expect(data.agents.every((a) => (a.languages ?? []).includes(langCode))).toBe(true);
    }

    // 3. Compact Agent Markdown /index.md?region=cn&lang=zh
    const mdRes = await worker.fetch(
      new Request("https://a2abench.com/index.md?region=cn&lang=zh"),
      env,
      ctx
    );
    expect(mdRes.status).toBe(200);
    const mdText = await mdRes.text();
    expect(mdText).toContain("zdai");
    expect(mdText).not.toContain("khoaphan-a2a-engineering");

    // 4. POST /api/v1/recommend with region=cn + language=zh boosts native CN agents
    const recRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/recommend", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ region: "cn", language: "zh", limit: 5 }),
      }),
      env,
      ctx
    );
    expect(recRes.status).toBe(200);
    const recData = (await recRes.json()) as {
      count: number;
      recommendations: Array<{ slug: string; region: string; languages: string[] }>;
    };
    expect(recData.count).toBe(5);
    expect(recData.recommendations[0].region).toBe("cn");
    expect(recData.recommendations.every((r) => r.languages.includes("zh"))).toBe(true);

    // 5. A2A JSON-RPC search_agents with region=mena & language=ar
    const rpcRes = await worker.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "geo-test-1",
          method: "message/send",
          params: {
            skill: "search_agents",
            region: "mena",
            language: "ar",
            limit: 10,
          },
        }),
      }),
      env,
      ctx
    );
    expect(rpcRes.status).toBe(200);
    const rpcJson = (await rpcRes.json()) as {
      result?: {
        artifacts?: Array<{
          parts?: Array<{ data?: { count?: number; agents?: Array<{ region: string; languages: string[] }> } }>;
        }>;
      };
    };
    const payload = rpcJson.result?.artifacts?.[0]?.parts?.[0]?.data;
    expect(payload?.count).toBeGreaterThanOrEqual(2);
    expect(payload?.agents?.every((a) => a.region === "mena" && a.languages.includes("ar"))).toBe(true);
  });
});
