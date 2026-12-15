import { Hono } from "hono";
import {
  checkAndRecordRateLimit,
  extractClientMeta,
  generateSixDigitOtp,
  getAuthSecret,
  hmacSha256Hex,
  maskEmail,
  randomHex,
  sha256Hex,
  timingSafeEqualStr,
  validateVotingEmail,
  verifyCsrfOrigin,
  verifyTurnstileToken,
} from "../lib/anti-abuse";
import { findAgentBySlug, getSiteUrl, type WorkerEnv } from "../lib/store";

export const SESSION_COOKIE_NAME = "a2ab_session";
const SESSION_TTL_SEC = 30 * 24 * 60 * 60; // 30 days
const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_OTP_ATTEMPTS = 5;

export interface AuthenticatedUser {
  id: string;
  email: string;
  emailMasked: string;
  emailDomain: string;
  trustLevel: string;
  createdAt: string;
}

function parseCookies(cookieHeader: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!cookieHeader) return map;
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) map.set(key, val);
  }
  return map;
}

function buildSessionCookie(token: string, requestUrl: string, maxAgeSec: number): string {
  const isHttps = requestUrl.startsWith("https://");
  const attrs = [
    `${SESSION_COOKIE_NAME}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${maxAgeSec}`,
  ];
  if (isHttps) attrs.push("Secure");
  return attrs.join("; ");
}

export async function resolveSessionUser(
  request: Request,
  env: Partial<WorkerEnv>
): Promise<AuthenticatedUser | null> {
  if (!env.DB) return null;
  const cookies = parseCookies(request.headers.get("Cookie"));
  const rawToken = cookies.get(SESSION_COOKIE_NAME);
  if (!rawToken || rawToken.length < 32 || rawToken.length > 128) return null;

  try {
    const sessionHash = await sha256Hex(rawToken);
    const nowIso = new Date().toISOString();
    const row = await env.DB.prepare(
      `SELECT u.id, u.email, u.email_domain, u.trust_level, u.created_at
       FROM user_sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.session_hash = ? AND s.expires_at > ?
       LIMIT 1`
    )
      .bind(sessionHash, nowIso)
      .first<{
        id: string;
        email: string;
        email_domain: string;
        trust_level: string;
        created_at: string;
      }>();

    if (!row) return null;
    return {
      id: row.id,
      email: row.email,
      emailMasked: maskEmail(row.email),
      emailDomain: row.email_domain,
      trustLevel: row.trust_level,
      createdAt: row.created_at,
    };
  } catch {
    return null;
  }
}

function buildOtpEmailContent(code: string, locale: string, siteUrl: string): {
  subject: string;
  text: string;
  html: string;
} {
  const isZh = locale.toLowerCase().startsWith("zh");
  if (isZh) {
    return {
      subject: `A2ABench 登录验证码：${code}`,
      text: [
        `您的 A2ABench 一次性验证码是：${code}`,
        "",
        "验证码 10 分钟内有效，仅用于完成邮箱验证与社区投票（社区投票与客观技术评分严格隔离）。",
        "如果不是您本人操作，请忽略此邮件。",
        "",
        `A2ABench · ${siteUrl}`,
      ].join("\n"),
      html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:460px;margin:0 auto;padding:28px 20px;color:#111111;">
  <div style="font-size:15px;font-weight:600;letter-spacing:-0.01em;margin-bottom:20px;">
    <span style="display:inline-block;background:#FFD100;color:#111111;padding:3px 7px;border-radius:6px;margin-right:6px;">A</span>A2ABench
  </div>
  <p style="font-size:15px;line-height:1.6;margin:0 0 16px;">您的一次性邮箱验证码如下（10 分钟内有效）：</p>
  <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:0.18em;padding:16px 20px;background:#F5F5F7;border-radius:12px;text-align:center;color:#111111;">${code}</div>
  <p style="font-size:13px;line-height:1.6;color:#6E6E73;margin:18px 0 0;">验证邮箱即可参与社区推荐投票。社区票数独立展示，不参与客观技术综合分计算。如非本人操作请忽略。</p>
</div>`,
    };
  }

  return {
    subject: `A2ABench verification code: ${code}`,
    text: [
      `Your one-time A2ABench verification code is: ${code}`,
      "",
      "This code expires in 10 minutes. Verified emails can submit community upvotes (kept strictly separate from technical Bench Scores).",
      "If you did not request this code, you can safely ignore this email.",
      "",
      `A2ABench · ${siteUrl}`,
    ].join("\n"),
    html: `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:460px;margin:0 auto;padding:28px 20px;color:#111111;">
  <div style="font-size:15px;font-weight:600;letter-spacing:-0.01em;margin-bottom:20px;">
    <span style="display:inline-block;background:#FFD100;color:#111111;padding:3px 7px;border-radius:6px;margin-right:6px;">A</span>A2ABench
  </div>
  <p style="font-size:15px;line-height:1.6;margin:0 0 16px;">Your one-time verification code (valid for 10 minutes):</p>
  <div style="font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:0.18em;padding:16px 20px;background:#F5F5F7;border-radius:12px;text-align:center;color:#111111;">${code}</div>
  <p style="font-size:13px;line-height:1.6;color:#6E6E73;margin:18px 0 0;">Verified emails can cast community upvotes. Community votes are tracked separately and never alter technical Bench Scores. Ignore if you did not request this.</p>
</div>`,
  };
}

export function createAuthVotesRouter(): Hono<{ Bindings: WorkerEnv }> {
  const router = new Hono<{ Bindings: WorkerEnv }>();

  // GET /api/v1/auth/me — current verified user session + public Turnstile sitekey
  router.get("/auth/me", async (c) => {
    const user = await resolveSessionUser(c.req.raw, c.env);
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Cookie");
    return c.json({
      ok: true,
      authenticated: Boolean(user),
      user: user
        ? {
            id: user.id,
            emailMasked: user.emailMasked,
            emailDomain: user.emailDomain,
            trustLevel: user.trustLevel,
          }
        : null,
      turnstileSiteKey: c.env.TURNSTILE_SITE_KEY || "",
    });
  });

  // POST /api/v1/auth/otp/request — send 6-digit OTP via Cloudflare Email Service
  router.post("/auth/otp/request", async (c) => {
    c.header("Cache-Control", "no-store");

    if (!c.env.DB) {
      return c.json({ ok: false, error: "Database unavailable.", code: "db_unavailable" }, 503);
    }

    let body: { email?: unknown; turnstileToken?: unknown; locale?: unknown };
    try {
      body = (await c.req.json()) as { email?: unknown; turnstileToken?: unknown; locale?: unknown };
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload.", code: "invalid_json" }, 400);
    }

    const emailCheck = validateVotingEmail(typeof body.email === "string" ? body.email : "");
    if (!emailCheck.ok) {
      return c.json(
        {
          ok: false,
          code: emailCheck.reason,
          error:
            emailCheck.reason === "disposable_email_blocked"
              ? "Temporary or disposable email domains are not allowed."
              : "Please enter a valid email address.",
        },
        400
      );
    }

    const client = await extractClientMeta(c.req.raw, c.env);

    // 1. Canonical Cloudflare Turnstile verification (fail closed when secret configured)
    const turnstile = await verifyTurnstileToken({
      env: c.env,
      token: typeof body.turnstileToken === "string" ? body.turnstileToken : "",
      expectedAction: "auth_otp",
      remoteIp: client.ip,
    });
    if (!turnstile.ok) {
      return c.json(
        {
          ok: false,
          code: turnstile.reason || "turnstile_failed",
          error: "Human verification failed. Please complete the Cloudflare Turnstile check and try again.",
        },
        403
      );
    }

    // 2. D1 sliding-window rate limits (per email & per IP hash)
    const emailHash = await hmacSha256Hex(getAuthSecret(c.env), `email:${emailCheck.email}`);
    const [emailLimit, ipLimit] = await Promise.all([
      checkAndRecordRateLimit(c.env.DB, `otp_email:${emailHash}`, 3, 900),
      checkAndRecordRateLimit(c.env.DB, `otp_ip:${client.ipHash}`, 8, 900),
    ]);
    if (!emailLimit.allowed || !ipLimit.allowed) {
      c.header("Retry-After", "900");
      return c.json(
        {
          ok: false,
          code: "rate_limited",
          error: "Too many verification codes requested. Please wait 15 minutes and try again.",
        },
        429
      );
    }

    // 3. Generate CSPRNG 6-digit OTP and store HMAC-SHA256 hash only
    const code = generateSixDigitOtp();
    const codeHash = await hmacSha256Hex(getAuthSecret(c.env), `otp:${emailCheck.email}:${code}`);
    const otpId = `otp_${randomHex(8)}`;
    const nowIso = new Date().toISOString();
    const expiresIso = new Date(Date.now() + OTP_TTL_MS).toISOString();

    await c.env.DB.prepare(
      `INSERT INTO email_otp_codes (id, email, code_hash, ip_hash, attempts, expires_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, ?)`
    )
      .bind(otpId, emailCheck.email, codeHash, client.ipHash, expiresIso, nowIso)
      .run();

    // 4. Deliver transactional OTP email via native Cloudflare Email Service binding
    if (!c.env.EMAIL) {
      return c.json(
        {
          ok: false,
          code: "email_binding_unavailable",
          error: "Email delivery service is temporarily unavailable.",
        },
        503
      );
    }

    const locale = typeof body.locale === "string" ? body.locale : "en";
    const fromEmail = (c.env.EMAIL_FROM || "noreply@a2abench.com").trim();
    const msg = buildOtpEmailContent(code, locale, getSiteUrl(c.env));

    try {
      const sent = await c.env.EMAIL.send({
        to: emailCheck.email,
        from: { email: fromEmail, name: "A2ABench" },
        subject: msg.subject,
        html: msg.html,
        text: msg.text,
      });

      console.log(
        JSON.stringify({
          level: "info",
          event: "otp_email_sent",
          otpId,
          emailDomain: emailCheck.domain,
          messageId: sent?.messageId || null,
        })
      );
    } catch (err) {
      console.log(
        JSON.stringify({
          level: "error",
          event: "otp_email_send_failed",
          otpId,
          emailDomain: emailCheck.domain,
          error: err instanceof Error ? err.message : String(err),
        })
      );
      return c.json(
        {
          ok: false,
          code: "email_send_failed",
          error: "Could not deliver verification email right now. Please try again shortly.",
        },
        502
      );
    }

    return c.json({
      ok: true,
      emailMasked: maskEmail(emailCheck.email),
      expiresInSec: Math.floor(OTP_TTL_MS / 1000),
    });
  });

  // POST /api/v1/auth/otp/verify — verify 6-digit code & issue HttpOnly session cookie
  router.post("/auth/otp/verify", async (c) => {
    c.header("Cache-Control", "no-store");

    if (!c.env.DB) {
      return c.json({ ok: false, error: "Database unavailable.", code: "db_unavailable" }, 503);
    }

    let body: { email?: unknown; code?: unknown };
    try {
      body = (await c.req.json()) as { email?: unknown; code?: unknown };
    } catch {
      return c.json({ ok: false, error: "Invalid JSON payload.", code: "invalid_json" }, 400);
    }

    const emailCheck = validateVotingEmail(typeof body.email === "string" ? body.email : "");
    const code = typeof body.code === "string" ? body.code.replace(/\s+/g, "") : "";
    if (!emailCheck.ok || !/^\d{6}$/.test(code)) {
      return c.json(
        { ok: false, code: "invalid_code", error: "Enter a valid email and 6-digit code." },
        400
      );
    }

    const client = await extractClientMeta(c.req.raw, c.env);
    const verifyLimit = await checkAndRecordRateLimit(
      c.env.DB,
      `otp_verify_ip:${client.ipHash}`,
      12,
      900
    );
    if (!verifyLimit.allowed) {
      c.header("Retry-After", "900");
      return c.json(
        { ok: false, code: "rate_limited", error: "Too many verification attempts. Try again later." },
        429
      );
    }

    const nowIso = new Date().toISOString();
    const otpRow = await c.env.DB.prepare(
      `SELECT id, code_hash, attempts, expires_at
       FROM email_otp_codes
       WHERE email = ? AND consumed_at IS NULL AND expires_at > ?
       ORDER BY created_at DESC
       LIMIT 1`
    )
      .bind(emailCheck.email, nowIso)
      .first<{ id: string; code_hash: string; attempts: number; expires_at: string }>();

    if (!otpRow) {
      return c.json(
        { ok: false, code: "otp_expired", error: "Verification code expired or not found. Request a new code." },
        400
      );
    }

    if (Number(otpRow.attempts) >= MAX_OTP_ATTEMPTS) {
      return c.json(
        { ok: false, code: "otp_locked", error: "Too many incorrect guesses. Request a new code." },
        429
      );
    }

    const expectedHash = await hmacSha256Hex(getAuthSecret(c.env), `otp:${emailCheck.email}:${code}`);
    if (!timingSafeEqualStr(expectedHash, otpRow.code_hash)) {
      await c.env.DB.prepare("UPDATE email_otp_codes SET attempts = attempts + 1 WHERE id = ?")
        .bind(otpRow.id)
        .run();
      return c.json(
        { ok: false, code: "otp_mismatch", error: "Incorrect verification code." },
        400
      );
    }

    // Consume OTP code
    await c.env.DB.prepare("UPDATE email_otp_codes SET consumed_at = ? WHERE id = ?")
      .bind(nowIso, otpRow.id)
      .run();

    // Upsert verified user
    const existingUser = await c.env.DB.prepare(
      "SELECT id, email, email_domain, trust_level FROM users WHERE email = ? LIMIT 1"
    )
      .bind(emailCheck.email)
      .first<{ id: string; email: string; email_domain: string; trust_level: string }>();

    let userId: string;
    let trustLevel = "email_verified";
    if (existingUser) {
      userId = existingUser.id;
      trustLevel = existingUser.trust_level;
      await c.env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?")
        .bind(nowIso, userId)
        .run();
    } else {
      userId = `usr_${randomHex(8)}`;
      await c.env.DB.prepare(
        `INSERT INTO users (id, email, email_domain, trust_level, created_at, last_login_at)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
        .bind(userId, emailCheck.email, emailCheck.domain, trustLevel, nowIso, nowIso)
        .run();
    }

    // Issue opaque 256-bit session token (only SHA-256 hash persisted in D1)
    const sessionToken = randomHex(32);
    const sessionHash = await sha256Hex(sessionToken);
    const sessionExpiresIso = new Date(Date.now() + SESSION_TTL_SEC * 1000).toISOString();

    await c.env.DB.prepare(
      `INSERT INTO user_sessions (session_hash, user_id, ip_hash, asn, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
      .bind(sessionHash, userId, client.ipHash, client.asn, sessionExpiresIso, nowIso)
      .run();

    c.header("Set-Cookie", buildSessionCookie(sessionToken, c.req.url, SESSION_TTL_SEC));

    return c.json({
      ok: true,
      authenticated: true,
      user: {
        id: userId,
        emailMasked: maskEmail(emailCheck.email),
        emailDomain: emailCheck.domain,
        trustLevel,
      },
    });
  });

  // POST /api/v1/auth/logout — revoke D1 session & expire cookie
  router.post("/auth/logout", async (c) => {
    c.header("Cache-Control", "no-store");
    if (!verifyCsrfOrigin(c.req.raw, c.env)) {
      return c.json({ ok: false, error: "Forbidden origin." }, 403);
    }

    const cookies = parseCookies(c.req.header("Cookie") ?? null);
    const rawToken = cookies.get(SESSION_COOKIE_NAME);
    if (rawToken && c.env.DB) {
      try {
        const sessionHash = await sha256Hex(rawToken);
        await c.env.DB.prepare("DELETE FROM user_sessions WHERE session_hash = ?")
          .bind(sessionHash)
          .run();
      } catch {
        // non-fatal
      }
    }

    c.header("Set-Cookie", buildSessionCookie("", c.req.url, 0));
    return c.json({ ok: true, authenticated: false });
  });

  // GET /api/v1/votes/summary — public active verified vote counts + current user's voted slugs
  router.get("/votes/summary", async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Cookie");

    const counts: Record<string, number> = {};
    const userVotes: string[] = [];

    if (c.env.DB) {
      try {
        const countRes = await c.env.DB.prepare(
          `SELECT agent_slug, COUNT(*) AS cnt
           FROM agent_votes
           WHERE status = 'active' AND vote_value > 0
           GROUP BY agent_slug`
        ).all<{ agent_slug: string; cnt: number }>();

        for (const row of countRes.results ?? []) {
          if (row.agent_slug) {
            counts[row.agent_slug] = Number(row.cnt) || 0;
          }
        }

        const user = await resolveSessionUser(c.req.raw, c.env);
        if (user) {
          const userRes = await c.env.DB.prepare(
            "SELECT agent_slug FROM agent_votes WHERE user_id = ? AND vote_value > 0"
          )
            .bind(user.id)
            .all<{ agent_slug: string }>();
          for (const row of userRes.results ?? []) {
            if (row.agent_slug) userVotes.push(row.agent_slug);
          }
        }
      } catch {
        // Non-fatal before Migration 0004
      }
    }

    return c.json({
      ok: true,
      counts,
      userVotes,
      policy: {
        separateFromBenchScore: true,
        requiresVerifiedEmail: true,
        turnstileProtected: Boolean(c.env.TURNSTILE_SECRET_KEY),
      },
    });
  });

  // POST /api/v1/agents/:slug/vote — toggle verified community upvote with multi-layer anti-abuse
  router.post("/agents/:slug/vote", async (c) => {
    c.header("Cache-Control", "no-store");

    if (!verifyCsrfOrigin(c.req.raw, c.env)) {
      return c.json({ ok: false, code: "csrf_blocked", error: "Invalid request origin." }, 403);
    }

    if (!c.env.DB) {
      return c.json({ ok: false, code: "db_unavailable", error: "Database unavailable." }, 503);
    }

    const user = await resolveSessionUser(c.req.raw, c.env);
    if (!user) {
      return c.json(
        {
          ok: false,
          code: "auth_required",
          error: "Verify your email to cast a community vote.",
        },
        401
      );
    }

    const slug = (c.req.param("slug") || "").trim().toLowerCase();
    const agent = await findAgentBySlug(c.env, slug, { includeUnrated: true });
    if (!agent) {
      return c.json({ ok: false, code: "agent_not_found", error: "Agent not found." }, 404);
    }

    let body: { turnstileToken?: unknown } = {};
    try {
      const rawText = await c.req.text();
      if (rawText.trim()) {
        body = JSON.parse(rawText) as { turnstileToken?: unknown };
      }
    } catch {
      return c.json({ ok: false, code: "invalid_json", error: "Invalid JSON payload." }, 400);
    }

    const client = await extractClientMeta(c.req.raw, c.env);

    // Rate-limit voting velocity per user & per IP hash
    const [userRate, ipRate] = await Promise.all([
      checkAndRecordRateLimit(c.env.DB, `vote_user:${user.id}`, 30, 3600),
      checkAndRecordRateLimit(c.env.DB, `vote_ip:${client.ipHash}`, 25, 3600),
    ]);
    if (!userRate.allowed || !ipRate.allowed) {
      c.header("Retry-After", "3600");
      return c.json(
        { ok: false, code: "rate_limited", error: "Voting rate limit reached. Please try again later." },
        429
      );
    }

    // Optional / burst Turnstile step-up verification
    const providedToken = typeof body.turnstileToken === "string" ? body.turnstileToken.trim() : "";
    if (providedToken) {
      const check = await verifyTurnstileToken({
        env: c.env,
        token: providedToken,
        expectedAction: "agent_vote",
        remoteIp: client.ip,
      });
      if (!check.ok) {
        return c.json(
          { ok: false, code: "turnstile_failed", error: "Turnstile verification failed." },
          403
        );
      }
    }

    // Check if user already voted for this agent (toggle semantics)
    const existingVote = await c.env.DB.prepare(
      "SELECT id, status FROM agent_votes WHERE agent_slug = ? AND user_id = ? LIMIT 1"
    )
      .bind(agent.slug, user.id)
      .first<{ id: string; status: string }>();

    let voted = false;
    let flagged = false;
    const nowIso = new Date().toISOString();

    if (existingVote) {
      await c.env.DB.prepare("DELETE FROM agent_votes WHERE id = ?")
        .bind(existingVote.id)
        .run();
      voted = false;
    } else {
      // Anti-brigading cluster anomaly detection:
      // Flag vote if >= 5 distinct recently-created accounts (<24h) from the same IP hash
      // or same ASN vote on the same agent within the last 60 minutes.
      const hourAgoIso = new Date(Date.now() - 3_600_000).toISOString();
      const dayAgoIso = new Date(Date.now() - 86_400_000).toISOString();
      const isNewAccount = user.createdAt >= dayAgoIso;

      if (isNewAccount) {
        const ipCluster = await c.env.DB.prepare(
          `SELECT COUNT(DISTINCT v.user_id) AS cnt
           FROM agent_votes v
           JOIN users u ON u.id = v.user_id
           WHERE v.agent_slug = ? AND v.ip_hash = ? AND v.created_at >= ? AND u.created_at >= ?`
        )
          .bind(agent.slug, client.ipHash, hourAgoIso, dayAgoIso)
          .first<{ cnt: number }>();

        let asnClusterCount = 0;
        if (client.asn) {
          const asnCluster = await c.env.DB.prepare(
            `SELECT COUNT(DISTINCT v.user_id) AS cnt
             FROM agent_votes v
             JOIN users u ON u.id = v.user_id
             WHERE v.agent_slug = ? AND v.asn = ? AND v.created_at >= ? AND u.created_at >= ?`
          )
            .bind(agent.slug, client.asn, hourAgoIso, dayAgoIso)
            .first<{ cnt: number }>();
          asnClusterCount = Number(asnCluster?.cnt) || 0;
        }

        if ((Number(ipCluster?.cnt) || 0) >= 3 || asnClusterCount >= 5) {
          flagged = true;
        }
      }

      const voteId = `vot_${randomHex(8)}`;
      const status = flagged ? "flagged" : "active";
      const weight = flagged ? 0.0 : 1.0;

      await c.env.DB.prepare(
        `INSERT INTO agent_votes (
          id, agent_slug, user_id, vote_value, weight, status, ip_hash, asn, created_at, updated_at
        ) VALUES (?, ?, ?, 1, ?, ?, ?, ?, ?, ?)`
      )
        .bind(voteId, agent.slug, user.id, weight, status, client.ipHash, client.asn, nowIso, nowIso)
        .run();

      voted = true;

      if (flagged) {
        console.log(
          JSON.stringify({
            level: "warn",
            event: "vote_flagged_brigade_cluster",
            slug: agent.slug,
            userId: user.id,
            asn: client.asn || null,
          })
        );
      }
    }

    const countRow = await c.env.DB.prepare(
      `SELECT COUNT(*) AS cnt
       FROM agent_votes
       WHERE agent_slug = ? AND status = 'active' AND vote_value > 0`
    )
      .bind(agent.slug)
      .first<{ cnt: number }>();

    return c.json({
      ok: true,
      slug: agent.slug,
      voted,
      flagged,
      verifiedVotes: Number(countRow?.cnt) || 0,
      policy: {
        separateFromBenchScore: true,
      },
    });
  });

  return router;
}
