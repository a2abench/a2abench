import { Hono, type MiddlewareHandler } from "hono";
import { buildAttributionEnvelope } from "../../../../packages/core/src/attribution";
import { getSiteUrl, listSubmissions, reviewSubmission, type WorkerEnv } from "../lib/store";

export const adminRoutes = new Hono<{ Bindings: WorkerEnv }>();

/**
 * Constant-time token verification: hashes both inputs to fixed 32-byte SHA-256
 * digests (preventing length leaks) and compares via `crypto.subtle.timingSafeEqual`
 * on Cloudflare Workers, with a constant-time byte XOR fallback for Node test runtimes.
 */
async function constantTimeTokenEqual(provided: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);

  const subtleWithTimingSafe = crypto.subtle as SubtleCrypto & {
    timingSafeEqual?: (a: ArrayBuffer | ArrayBufferView, b: ArrayBuffer | ArrayBufferView) => boolean;
  };
  if (typeof subtleWithTimingSafe.timingSafeEqual === "function") {
    return subtleWithTimingSafe.timingSafeEqual(providedHash, expectedHash);
  }

  const a = new Uint8Array(providedHash);
  const b = new Uint8Array(expectedHash);
  let diff = a.length ^ b.length;
  for (let i = 0; i < a.length; i++) {
    diff |= a[i] ^ b[i];
  }
  return diff === 0;
}

export const adminAuthMiddleware: MiddlewareHandler<{ Bindings: WorkerEnv }> = async (c, next) => {
  const siteUrl = getSiteUrl(c.env);
  const attribution = buildAttributionEnvelope(`${siteUrl}/api/v1/admin`);
  const configuredToken = c.env?.ADMIN_TOKEN?.trim();

  // Fail closed when ADMIN_TOKEN secret is not provisioned
  if (!configuredToken) {
    return c.json(
      {
        ok: false,
        error: "Admin API unavailable: ADMIN_TOKEN Wrangler secret is not configured.",
        _attribution: attribution,
      },
      503
    );
  }

  const authHeader = c.req.header("Authorization")?.trim() || "";
  if (!authHeader.startsWith("Bearer ")) {
    console.log(
      JSON.stringify({
        level: "warn",
        event: "admin_auth_missing_bearer",
        path: new URL(c.req.url).pathname,
      })
    );
    return c.json(
      {
        ok: false,
        error: "Unauthorized: missing Bearer token.",
        _attribution: attribution,
      },
      401
    );
  }

  const providedToken = authHeader.slice("Bearer ".length).trim();
  const valid = await constantTimeTokenEqual(providedToken, configuredToken);
  if (!valid) {
    console.log(
      JSON.stringify({
        level: "warn",
        event: "admin_auth_rejected",
        path: new URL(c.req.url).pathname,
      })
    );
    return c.json(
      {
        ok: false,
        error: "Unauthorized: invalid admin token.",
        _attribution: attribution,
      },
      401
    );
  }

  return next();
};

adminRoutes.use("/api/v1/admin/*", adminAuthMiddleware);

adminRoutes.get("/api/v1/admin/submissions", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const status = c.req.query("status")?.trim();
  const result = await listSubmissions(c.env, status || undefined);

  return c.json(
    {
      ok: true,
      count: result.submissions.length,
      persisted: result.persisted,
      submissions: result.submissions,
      ...(result.error ? { warning: result.error } : {}),
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/admin/submissions`),
    },
    200
  );
});

adminRoutes.post("/api/v1/admin/submissions/:id/review", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const id = c.req.param("id").trim();
  const attribution = buildAttributionEnvelope(`${siteUrl}/api/v1/admin/submissions/${id}/review`);

  let body: Record<string, unknown>;
  try {
    const parsed = (await c.req.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return c.json({ ok: false, error: "Request body must be a JSON object.", _attribution: attribution }, 400);
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return c.json({ ok: false, error: "Invalid JSON body.", _attribution: attribution }, 400);
  }

  const decision = body.decision;
  if (decision !== "approve" && decision !== "reject") {
    return c.json(
      {
        ok: false,
        error: "`decision` must be `'approve'` or `'reject'`.",
        _attribution: attribution,
      },
      400
    );
  }

  const reviewerNotes =
    typeof body.reviewerNotes === "string" ? body.reviewerNotes.trim().slice(0, 1000) : undefined;

  const outcome = await reviewSubmission(c.env, { id, decision, reviewerNotes });
  if (!outcome.found && outcome.error === "Submission not found.") {
    return c.json({ ok: false, error: "Submission not found.", id, _attribution: attribution }, 404);
  }

  console.log(
    JSON.stringify({
      level: "info",
      event: "admin_submission_reviewed",
      id,
      decision,
      ok: outcome.ok,
      publishedSlug: outcome.publishedSlug,
    })
  );

  return c.json(
    {
      ok: outcome.ok,
      id,
      status: outcome.status,
      ...(outcome.publishedSlug ? { publishedSlug: outcome.publishedSlug } : {}),
      ...(outcome.error ? { error: outcome.error } : {}),
      _attribution: attribution,
    },
    outcome.ok ? 200 : 500
  );
});

// List Organization Real-Name Verification applications (pending_review / verified / rejected)
adminRoutes.get("/api/v1/admin/verifications", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const attribution = buildAttributionEnvelope(`${siteUrl}/api/v1/admin/verifications`);
  const statusFilter = c.req.query("status")?.trim();

  if (!c.env.DB) {
    return c.json({ ok: false, error: "DB unavailable.", _attribution: attribution }, 503);
  }

  try {
    const query = statusFilter
      ? c.env.DB.prepare(
          `SELECT id, agent_slug, claim_id, user_id, legal_entity_name, jurisdiction,
                  registration_id, official_website, legal_notice_url, kyc_provider,
                  status, evidence_json, reviewer_note, verified_at, created_at, updated_at
           FROM org_verifications
           WHERE status = ?
           ORDER BY created_at DESC
           LIMIT 100`
        ).bind(statusFilter)
      : c.env.DB.prepare(
          `SELECT id, agent_slug, claim_id, user_id, legal_entity_name, jurisdiction,
                  registration_id, official_website, legal_notice_url, kyc_provider,
                  status, evidence_json, reviewer_note, verified_at, created_at, updated_at
           FROM org_verifications
           ORDER BY created_at DESC
           LIMIT 100`
        );

    const res = await query.all<Record<string, unknown>>();
    return c.json({
      ok: true,
      count: (res.results ?? []).length,
      verifications: res.results ?? [],
      _attribution: attribution,
    });
  } catch (err) {
    return c.json(
      {
        ok: false,
        error: err instanceof Error ? err.message : String(err),
        _attribution: attribution,
      },
      500
    );
  }
});

// Approve or reject an Organization Real-Name Verification application
adminRoutes.post("/api/v1/admin/verifications/:id/review", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const id = c.req.param("id").trim();
  const attribution = buildAttributionEnvelope(`${siteUrl}/api/v1/admin/verifications/${id}/review`);

  if (!c.env.DB) {
    return c.json({ ok: false, error: "DB unavailable.", _attribution: attribution }, 503);
  }

  let body: { decision?: unknown; note?: unknown };
  try {
    body = (await c.req.json()) as { decision?: unknown; note?: unknown };
  } catch {
    return c.json({ ok: false, error: "Invalid JSON body.", _attribution: attribution }, 400);
  }

  const decision = body.decision;
  if (decision !== "verified" && decision !== "rejected") {
    return c.json(
      { ok: false, error: "`decision` must be `'verified'` or `'rejected'`.", _attribution: attribution },
      400
    );
  }

  const note = typeof body.note === "string" ? body.note.trim().slice(0, 500) : "";

  const existing = await c.env.DB.prepare(
    "SELECT id, agent_slug, user_id, legal_entity_name FROM org_verifications WHERE id = ? LIMIT 1"
  )
    .bind(id)
    .first<{ id: string; agent_slug: string; user_id: string; legal_entity_name: string }>();

  if (!existing) {
    return c.json({ ok: false, error: "Verification application not found.", _attribution: attribution }, 404);
  }

  const nowIso = new Date().toISOString();
  const verifiedAt = decision === "verified" ? nowIso : null;

  await c.env.DB.prepare(
    `UPDATE org_verifications
     SET status = ?, reviewer_note = ?, verified_at = ?, updated_at = ?
     WHERE id = ?`
  )
    .bind(decision, note, verifiedAt, nowIso, id)
    .run();

  if (decision === "verified") {
    await c.env.DB.prepare("UPDATE users SET trust_level = 'org_verified' WHERE id = ?")
      .bind(existing.user_id)
      .run();
  }

  console.log(
    JSON.stringify({
      level: "info",
      event: "admin_org_verification_reviewed",
      id,
      slug: existing.agent_slug,
      decision,
    })
  );

  return c.json({
    ok: true,
    id,
    slug: existing.agent_slug,
    legalEntityName: existing.legal_entity_name,
    status: decision,
    verifiedAt,
    _attribution: attribution,
  });
});
