import { Hono, type ExecutionContext as HonoExecutionContext } from "hono";
import { runLiveA2ABenchmark } from "../../../../packages/core/src/a2a-bench-runner";
import { checkAndRecordRateLimit, randomHex, verifyCsrfOrigin } from "../lib/anti-abuse";
import {
  doesEmailDomainMatchAgent,
  doesWebsiteMatchClaimedDomain,
  extractAgentDomainInfo,
  probeLegalWebsiteEvidence,
  verifyAgentCardExtensionChallenge,
  verifyDnsTxtChallenge,
  verifyWellKnownTxtChallenge,
  type ClaimVerificationMethod,
} from "../lib/ownership";
import {
  findAgentBySlug,
  insertBenchmarkRun,
  insertProbeRun,
  type WorkerEnv,
} from "../lib/store";
import { resolveSessionUser } from "./auth-votes";
import { createEdgeFetcher, type SelfDispatchFn } from "./benchmark";

const VALID_METHODS: readonly ClaimVerificationMethod[] = [
  "domain_email",
  "dns_txt",
  "well_known_txt",
  "agent_card_ext",
] as const;

interface ClaimRow {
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
}

interface OrgVerificationRow {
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
  reviewer_note: string;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export function createClaimsRouter(getSelfDispatch: () => SelfDispatchFn): Hono<{ Bindings: WorkerEnv }> {
  const router = new Hono<{ Bindings: WorkerEnv }>();

  // GET /api/v1/agents/:slug/ownership — public claim & org-verified badge + caller's own claim state
  router.get("/agents/:slug/ownership", async (c) => {
    c.header("Cache-Control", "no-store");
    c.header("Vary", "Cookie");

    const slug = (c.req.param("slug") || "").trim().toLowerCase();
    const agent = await findAgentBySlug(c.env, slug, { includeUnrated: true });
    if (!agent) {
      return c.json({ ok: false, code: "agent_not_found", error: "Agent not found." }, 404);
    }

    const domainInfo = extractAgentDomainInfo(agent.cardUrl);
    const user = await resolveSessionUser(c.req.raw, c.env);

    let publicClaim: { method: string; verifiedAt: string } | null = null;
    let publicOrg: { legalEntityName: string; jurisdiction: string; verifiedAt: string } | null = null;
    let myClaim: {
      id: string;
      method: string;
      status: string;
      challengeToken: string;
      verifiedAt: string | null;
    } | null = null;
    let myOrgVerification: {
      id: string;
      legalEntityName: string;
      jurisdiction: string;
      registrationId: string;
      officialWebsite: string;
      legalNoticeUrl: string;
      status: string;
      reviewerNote: string;
      verifiedAt: string | null;
      updatedAt: string;
    } | null = null;

    if (c.env.DB) {
      try {
        const verifiedClaim = await c.env.DB.prepare(
          `SELECT method, verified_at
           FROM agent_claims
           WHERE agent_slug = ? AND status = 'verified'
           ORDER BY verified_at DESC
           LIMIT 1`
        )
          .bind(agent.slug)
          .first<{ method: string; verified_at: string | null }>();

        if (verifiedClaim) {
          publicClaim = {
            method: verifiedClaim.method,
            verifiedAt: verifiedClaim.verified_at || "",
          };
        }

        const verifiedOrg = await c.env.DB.prepare(
          `SELECT legal_entity_name, jurisdiction, verified_at
           FROM org_verifications
           WHERE agent_slug = ? AND status = 'verified'
           ORDER BY verified_at DESC
           LIMIT 1`
        )
          .bind(agent.slug)
          .first<{ legal_entity_name: string; jurisdiction: string; verified_at: string | null }>();

        if (verifiedOrg) {
          publicOrg = {
            legalEntityName: verifiedOrg.legal_entity_name,
            jurisdiction: verifiedOrg.jurisdiction,
            verifiedAt: verifiedOrg.verified_at || "",
          };
        }

        if (user) {
          const mine = await c.env.DB.prepare(
            "SELECT * FROM agent_claims WHERE agent_slug = ? AND user_id = ? LIMIT 1"
          )
            .bind(agent.slug, user.id)
            .first<ClaimRow>();
          if (mine) {
            myClaim = {
              id: mine.id,
              method: mine.method,
              status: mine.status,
              challengeToken: mine.challenge_token,
              verifiedAt: mine.verified_at,
            };
          }

          const myOrg = await c.env.DB.prepare(
            `SELECT * FROM org_verifications
             WHERE agent_slug = ? AND user_id = ?
             ORDER BY created_at DESC
             LIMIT 1`
          )
            .bind(agent.slug, user.id)
            .first<OrgVerificationRow>();

          if (myOrg) {
            myOrgVerification = {
              id: myOrg.id,
              legalEntityName: myOrg.legal_entity_name,
              jurisdiction: myOrg.jurisdiction,
              registrationId: myOrg.registration_id,
              officialWebsite: myOrg.official_website,
              legalNoticeUrl: myOrg.legal_notice_url,
              status: myOrg.status,
              reviewerNote: myOrg.reviewer_note,
              verifiedAt: myOrg.verified_at,
              updatedAt: myOrg.updated_at,
            };
          }
        }
      } catch {
        // Non-fatal before Migration 0005
      }
    }

    const emailDomainMatches = user ? doesEmailDomainMatchAgent(user.emailDomain, domainInfo) : false;

    return c.json({
      ok: true,
      slug: agent.slug,
      domainInfo,
      ownership: {
        claimed: Boolean(publicClaim),
        claimMethod: publicClaim?.method,
        verifiedAt: publicClaim?.verifiedAt,
        orgVerified: Boolean(publicOrg),
        legalEntityName: publicOrg?.legalEntityName,
        jurisdiction: publicOrg?.jurisdiction,
      },
      viewer: user
        ? {
            authenticated: true,
            emailMasked: user.emailMasked,
            emailDomain: user.emailDomain,
            trustLevel: user.trustLevel,
            emailDomainMatches,
            claim: myClaim,
            orgVerification: myOrgVerification,
          }
        : {
            authenticated: false,
            emailDomainMatches: false,
            claim: null,
            orgVerification: null,
          },
    });
  });

  // POST /api/v1/agents/:slug/claim/start — initialize or fetch deterministic ownership challenge token
  router.post("/agents/:slug/claim/start", async (c) => {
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
        { ok: false, code: "auth_required", error: "Verify your email first to claim an agent." },
        401
      );
    }

    const slug = (c.req.param("slug") || "").trim().toLowerCase();
    const agent = await findAgentBySlug(c.env, slug, { includeUnrated: true });
    if (!agent) {
      return c.json({ ok: false, code: "agent_not_found", error: "Agent not found." }, 404);
    }

    const domainInfo = extractAgentDomainInfo(agent.cardUrl);
    const emailDomainMatches = doesEmailDomainMatchAgent(user.emailDomain, domainInfo);

    const existing = await c.env.DB.prepare(
      "SELECT * FROM agent_claims WHERE agent_slug = ? AND user_id = ? LIMIT 1"
    )
      .bind(agent.slug, user.id)
      .first<ClaimRow>();

    let claimId: string;
    let challengeToken: string;
    let status: string;
    let method: string;

    if (existing) {
      claimId = existing.id;
      challengeToken = existing.challenge_token;
      status = existing.status;
      method = existing.method;
    } else {
      claimId = `clm_${randomHex(8)}`;
      challengeToken = randomHex(16);
      status = "pending";
      method = emailDomainMatches ? "domain_email" : domainInfo.isSharedPaaS ? "well_known_txt" : "dns_txt";
      const nowIso = new Date().toISOString();

      await c.env.DB.prepare(
        `INSERT INTO agent_claims (
          id, agent_slug, user_id, target_domain, method, challenge_token, status, evidence_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, 'pending', '{}', ?, ?)`
      )
        .bind(
          claimId,
          agent.slug,
          user.id,
          domainInfo.registrableDomain || domainInfo.host,
          method,
          challengeToken,
          nowIso,
          nowIso
        )
        .run();
    }

    let origin = "";
    try {
      origin = new URL(agent.cardUrl).origin;
    } catch {
      origin = `https://${domainInfo.host}`;
    }

    return c.json({
      ok: true,
      claim: {
        id: claimId,
        slug: agent.slug,
        status,
        method,
        challengeToken,
        recordValue: `a2abench-verify=${challengeToken}`,
        dnsRecordName: `_a2abench-verify.${domainInfo.registrableDomain || domainInfo.host}`,
        wellKnownUrl: `${origin}/.well-known/a2abench-verify.txt`,
        agentCardUrl: agent.cardUrl,
      },
      domainInfo,
      emailDomainMatches,
      userEmailDomain: user.emailDomain,
    });
  });

  // POST /api/v1/agents/:slug/claim/verify — verify ownership via Domain Email, DNS TXT, .well-known, or Agent Card
  router.post("/agents/:slug/claim/verify", async (c) => {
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
        { ok: false, code: "auth_required", error: "Verify your email first to claim an agent." },
        401
      );
    }

    const slug = (c.req.param("slug") || "").trim().toLowerCase();
    const agent = await findAgentBySlug(c.env, slug, { includeUnrated: true });
    if (!agent) {
      return c.json({ ok: false, code: "agent_not_found", error: "Agent not found." }, 404);
    }

    let body: { method?: unknown };
    try {
      body = (await c.req.json()) as { method?: unknown };
    } catch {
      return c.json({ ok: false, code: "invalid_json", error: "Invalid JSON payload." }, 400);
    }

    const rawMethod = typeof body.method === "string" ? body.method.trim() : "";
    if (!VALID_METHODS.includes(rawMethod as ClaimVerificationMethod)) {
      return c.json(
        {
          ok: false,
          code: "invalid_method",
          error: `method must be one of: ${VALID_METHODS.join(", ")}`,
        },
        400
      );
    }
    const method = rawMethod as ClaimVerificationMethod;

    // Rate-limit live verification probes (max 10 per 15m per user)
    const rate = await checkAndRecordRateLimit(c.env.DB, `claim_verify:${user.id}`, 10, 900);
    if (!rate.allowed) {
      c.header("Retry-After", "900");
      return c.json(
        { ok: false, code: "rate_limited", error: "Too many verification checks. Please wait 15 minutes." },
        429
      );
    }

    const domainInfo = extractAgentDomainInfo(agent.cardUrl);

    // Ensure a claim row exists (auto-initialize for domain_email convenience)
    let claimRow = await c.env.DB.prepare(
      "SELECT * FROM agent_claims WHERE agent_slug = ? AND user_id = ? LIMIT 1"
    )
      .bind(agent.slug, user.id)
      .first<ClaimRow>();

    if (!claimRow) {
      if (method !== "domain_email") {
        return c.json(
          {
            ok: false,
            code: "claim_not_started",
            error: "Start a claim first to obtain your unique challenge token.",
          },
          400
        );
      }
      const newId = `clm_${randomHex(8)}`;
      const newTok = randomHex(16);
      const nowIso = new Date().toISOString();
      await c.env.DB.prepare(
        `INSERT INTO agent_claims (
          id, agent_slug, user_id, target_domain, method, challenge_token, status, evidence_json, created_at, updated_at
        ) VALUES (?, ?, ?, ?, 'domain_email', ?, 'pending', '{}', ?, ?)`
      )
        .bind(newId, agent.slug, user.id, domainInfo.registrableDomain || domainInfo.host, newTok, nowIso, nowIso)
        .run();
      claimRow = {
        id: newId,
        agent_slug: agent.slug,
        user_id: user.id,
        target_domain: domainInfo.registrableDomain || domainInfo.host,
        method: "domain_email",
        challenge_token: newTok,
        status: "pending",
        evidence_json: "{}",
        verified_at: null,
        created_at: nowIso,
        updated_at: nowIso,
      };
    }

    let verified = false;
    let detail = "";
    let evidence: Record<string, unknown> = {};

    if (method === "domain_email") {
      if (domainInfo.isSharedPaaS) {
        return c.json(
          {
            ok: false,
            code: "paas_requires_file_proof",
            error: `Shared hosting subdomain (${domainInfo.host}) cannot be claimed via email. Use .well-known/a2abench-verify.txt or agent-card.json instead.`,
          },
          400
        );
      }
      if (doesEmailDomainMatchAgent(user.emailDomain, domainInfo)) {
        verified = true;
        detail = `Verified email domain @${user.emailDomain} matches ${domainInfo.registrableDomain}.`;
        evidence = {
          method: "domain_email",
          emailDomain: user.emailDomain,
          agentHost: domainInfo.host,
          registrableDomain: domainInfo.registrableDomain,
          checkedAt: new Date().toISOString(),
        };
      } else {
        return c.json(
          {
            ok: false,
            code: "email_domain_mismatch",
            error: `Your verified email (@${user.emailDomain}) does not match @${domainInfo.registrableDomain}. Sign in with an @${domainInfo.registrableDomain} email or verify via DNS TXT / .well-known.`,
          },
          403
        );
      }
    } else if (method === "dns_txt") {
      const check = await verifyDnsTxtChallenge({
        domainInfo,
        challengeToken: claimRow.challenge_token,
      });
      verified = check.verified;
      detail = check.detail;
      evidence = check.evidence;
    } else if (method === "well_known_txt") {
      const check = await verifyWellKnownTxtChallenge({
        cardUrl: agent.cardUrl,
        challengeToken: claimRow.challenge_token,
      });
      verified = check.verified;
      detail = check.detail;
      evidence = check.evidence;
    } else if (method === "agent_card_ext") {
      const check = await verifyAgentCardExtensionChallenge({
        cardUrl: agent.cardUrl,
        challengeToken: claimRow.challenge_token,
      });
      verified = check.verified;
      detail = check.detail;
      evidence = check.evidence;
    }

    if (!verified) {
      return c.json(
        {
          ok: false,
          verified: false,
          code: "verification_not_found",
          error: detail,
          evidence,
        },
        422
      );
    }

    const nowIso = new Date().toISOString();
    await c.env.DB.prepare(
      `UPDATE agent_claims
       SET method = ?, status = 'verified', evidence_json = ?, verified_at = ?, updated_at = ?
       WHERE id = ?`
    )
      .bind(method, JSON.stringify(evidence), nowIso, nowIso, claimRow.id)
      .run();

    // Upgrade user trust level to domain_trusted (do not downgrade org_verified)
    if (user.trustLevel === "email_verified") {
      await c.env.DB.prepare("UPDATE users SET trust_level = 'domain_trusted' WHERE id = ?")
        .bind(user.id)
        .run();
    }

    console.log(
      JSON.stringify({
        level: "info",
        event: "agent_claim_verified",
        slug: agent.slug,
        claimId: claimRow.id,
        method,
        userId: user.id,
      })
    );

    return c.json({
      ok: true,
      verified: true,
      detail,
      claim: {
        id: claimRow.id,
        slug: agent.slug,
        method,
        status: "verified",
        verifiedAt: nowIso,
      },
    });
  });

  // POST /api/v1/agents/:slug/claim/reprobe — verified owner triggers immediate Edge re-benchmark
  router.post("/agents/:slug/claim/reprobe", async (c) => {
    c.header("Cache-Control", "no-store");

    if (!verifyCsrfOrigin(c.req.raw, c.env)) {
      return c.json({ ok: false, code: "csrf_blocked", error: "Invalid request origin." }, 403);
    }
    if (!c.env.DB) {
      return c.json({ ok: false, code: "db_unavailable", error: "Database unavailable." }, 503);
    }

    const user = await resolveSessionUser(c.req.raw, c.env);
    if (!user) {
      return c.json({ ok: false, code: "auth_required", error: "Sign in required." }, 401);
    }

    const slug = (c.req.param("slug") || "").trim().toLowerCase();
    const agent = await findAgentBySlug(c.env, slug, { includeUnrated: true });
    if (!agent) {
      return c.json({ ok: false, code: "agent_not_found", error: "Agent not found." }, 404);
    }

    const verifiedClaim = await c.env.DB.prepare(
      "SELECT id FROM agent_claims WHERE agent_slug = ? AND user_id = ? AND status = 'verified' LIMIT 1"
    )
      .bind(agent.slug, user.id)
      .first<{ id: string }>();

    if (!verifiedClaim) {
      return c.json(
        { ok: false, code: "claim_required", error: "Verify ownership of this agent before triggering an owner re-probe." },
        403
      );
    }

    // Rate-limit owner re-probes to 1 per 15 minutes per agent
    const rate = await checkAndRecordRateLimit(c.env.DB, `owner_reprobe:${agent.slug}`, 1, 900);
    if (!rate.allowed) {
      c.header("Retry-After", "900");
      return c.json(
        { ok: false, code: "rate_limited", error: "This agent was already re-benchmarked recently. Please wait 15 minutes." },
        429
      );
    }

    let execCtx: HonoExecutionContext | undefined;
    try {
      execCtx = c.executionCtx;
    } catch {
      execCtx = undefined;
    }
    const fetcher = createEdgeFetcher(c.req.url, c.env, execCtx, getSelfDispatch());
    const result = await runLiveA2ABenchmark({
      targetUrl: agent.cardUrl,
      agentSlug: agent.slug,
      rounds: 2,
      testStreaming: true,
      mode: "edge_live",
      fetcher,
    });

    await Promise.all([
      insertBenchmarkRun(c.env, result),
      insertProbeRun(c.env, {
        agentSlug: agent.slug,
        cardUrl: result.resolvedCardUrl || agent.cardUrl,
        httpStatus: result.cardInspection?.httpStatus ?? result.connectivity.cardHttpStatus,
        ttfbMs: result.performance.p50Ms || result.performance.discoveryTtfbMs,
        protocolScore: result.rubricScores.protocol,
        paymentScore: result.rubricScores.payment,
        checksJson: JSON.stringify(result.cardInspection?.checks ?? []),
        tlsValid: result.connectivity.tlsValid,
      }),
    ]);

    return c.json({
      ok: true,
      slug: agent.slug,
      runId: result.runId,
      overallScore: result.overallScore,
      grade: result.grade,
      p50Ms: result.performance.p50Ms,
      p95Ms: result.performance.p95Ms,
      connectivityStatus: result.connectivity.status,
      executedAt: result.executedAt,
    });
  });

  // POST /api/v1/agents/:slug/org-verify — submit Organization Real-Name Verification (zero raw IDs stored)
  router.post("/agents/:slug/org-verify", async (c) => {
    c.header("Cache-Control", "no-store");

    if (!verifyCsrfOrigin(c.req.raw, c.env)) {
      return c.json({ ok: false, code: "csrf_blocked", error: "Invalid request origin." }, 403);
    }
    if (!c.env.DB) {
      return c.json({ ok: false, code: "db_unavailable", error: "Database unavailable." }, 503);
    }

    const user = await resolveSessionUser(c.req.raw, c.env);
    if (!user) {
      return c.json({ ok: false, code: "auth_required", error: "Verify your email first." }, 401);
    }

    const slug = (c.req.param("slug") || "").trim().toLowerCase();
    const agent = await findAgentBySlug(c.env, slug, { includeUnrated: true });
    if (!agent) {
      return c.json({ ok: false, code: "agent_not_found", error: "Agent not found." }, 404);
    }

    const verifiedClaim = await c.env.DB.prepare(
      "SELECT id FROM agent_claims WHERE agent_slug = ? AND user_id = ? AND status = 'verified' LIMIT 1"
    )
      .bind(agent.slug, user.id)
      .first<{ id: string }>();

    if (!verifiedClaim) {
      return c.json(
        {
          ok: false,
          code: "claim_required",
          error: "Complete agent ownership claim first before submitting organization verification.",
        },
        403
      );
    }

    let body: {
      legalEntityName?: unknown;
      jurisdiction?: unknown;
      registrationId?: unknown;
      officialWebsite?: unknown;
      legalNoticeUrl?: unknown;
    };
    try {
      body = (await c.req.json()) as typeof body;
    } catch {
      return c.json({ ok: false, code: "invalid_json", error: "Invalid JSON payload." }, 400);
    }

    const legalEntityName =
      typeof body.legalEntityName === "string" ? body.legalEntityName.trim().slice(0, 120) : "";
    const jurisdiction =
      typeof body.jurisdiction === "string"
        ? body.jurisdiction.trim().toUpperCase().replace(/[^A-Z-]/g, "").slice(0, 8)
        : "";
    const registrationId =
      typeof body.registrationId === "string" ? body.registrationId.trim().slice(0, 80) : "";
    const officialWebsiteRaw =
      typeof body.officialWebsite === "string" ? body.officialWebsite.trim() : "";
    const legalNoticeRaw =
      typeof body.legalNoticeUrl === "string" ? body.legalNoticeUrl.trim() : "";

    if (legalEntityName.length < 2) {
      return c.json(
        { ok: false, code: "invalid_entity_name", error: "Enter the full legal organization or publisher name." },
        400
      );
    }
    if (jurisdiction.length < 2) {
      return c.json(
        { ok: false, code: "invalid_jurisdiction", error: "Enter a valid jurisdiction code (e.g. US, GB, CN, DE, SG)." },
        400
      );
    }

    const domainInfo = extractAgentDomainInfo(agent.cardUrl);
    const webCheck = doesWebsiteMatchClaimedDomain(officialWebsiteRaw, domainInfo);
    if (!webCheck.ok || !webCheck.normalizedUrl) {
      return c.json(
        { ok: false, code: "invalid_website", error: webCheck.reason || "Official website does not match the claimed domain." },
        400
      );
    }

    let normalizedLegalUrl = "";
    if (legalNoticeRaw) {
      const legalCheck = doesWebsiteMatchClaimedDomain(legalNoticeRaw, domainInfo);
      if (!legalCheck.ok || !legalCheck.normalizedUrl) {
        return c.json(
          {
            ok: false,
            code: "invalid_legal_url",
            error: legalCheck.reason || "Legal notice URL must belong to the claimed domain.",
          },
          400
        );
      }
      normalizedLegalUrl = legalCheck.normalizedUrl;
    }

    // Rate-limit org verification submissions (max 3 per day per user)
    const rate = await checkAndRecordRateLimit(c.env.DB, `org_verify:${user.id}`, 3, 86_400);
    if (!rate.allowed) {
      c.header("Retry-After", "86400");
      return c.json(
        { ok: false, code: "rate_limited", error: "Daily organization verification limit reached." },
        429
      );
    }

    // Automated live HTTPS website/legal notice pre-check
    const probeTarget = normalizedLegalUrl || webCheck.normalizedUrl;
    const probeEvidence = await probeLegalWebsiteEvidence({
      url: probeTarget,
      legalEntityName,
    });

    const verificationId = `org_${randomHex(8)}`;
    const nowIso = new Date().toISOString();

    await c.env.DB.prepare(
      `INSERT INTO org_verifications (
        id, agent_slug, claim_id, user_id, legal_entity_name, jurisdiction,
        registration_id, official_website, legal_notice_url, kyc_provider,
        status, evidence_json, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'domain_legal_check', 'pending_review', ?, ?, ?)`
    )
      .bind(
        verificationId,
        agent.slug,
        verifiedClaim.id,
        user.id,
        legalEntityName,
        jurisdiction,
        registrationId,
        webCheck.normalizedUrl,
        normalizedLegalUrl,
        JSON.stringify({
          probedUrl: probeTarget,
          ...probeEvidence,
        }),
        nowIso,
        nowIso
      )
      .run();

    console.log(
      JSON.stringify({
        level: "info",
        event: "org_verification_submitted",
        id: verificationId,
        slug: agent.slug,
        jurisdiction,
        websiteReachable: probeEvidence.reachable,
        entityMentioned: probeEvidence.entityMentioned,
      })
    );

    return c.json(
      {
        ok: true,
        verification: {
          id: verificationId,
          slug: agent.slug,
          legalEntityName,
          jurisdiction,
          registrationId,
          officialWebsite: webCheck.normalizedUrl,
          legalNoticeUrl: normalizedLegalUrl,
          status: "pending_review",
          automatedPrecheck: probeEvidence,
          createdAt: nowIso,
        },
      },
      201
    );
  });

  return router;
}
