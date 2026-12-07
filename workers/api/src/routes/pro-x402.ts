import { Hono } from "hono";
import { inspectAgentCardObject } from "../../../../packages/core/src/a2a-validator";
import { buildAttributionEnvelope } from "../../../../packages/core/src/attribution";
import { resolveSafeCardTargets } from "../../../../packages/core/src/ssrf-guard";
import {
  buildPaymentRequirements,
  encodeHeaderBase64,
  verifyX402PaymentHeader,
  type VerifiedPaymentReceipt,
} from "../../../../packages/core/src/x402";
import {
  fetchAndInspectLiveCard,
  findAgentBySlug,
  getSiteUrl,
  getX402Config,
  insertAttributionAck,
  insertPaymentReceipt,
  loadAgents,
  type WorkerEnv,
} from "../lib/store";

export const proX402Routes = new Hono<{ Bindings: WorkerEnv }>();

function extractPaymentHeader(headers: Headers): string | null {
  return headers.get("PAYMENT-SIGNATURE") || headers.get("X-PAYMENT") || null;
}

function build402Response(endpointPath: string, env: Partial<WorkerEnv>, overrideReason?: string) {
  const config = getX402Config(env);
  const requirements = buildPaymentRequirements(endpointPath, config);
  if (overrideReason) {
    requirements.error = overrideReason;
  }
  const encodedReq = encodeHeaderBase64(requirements);

  return new Response(JSON.stringify(requirements, null, 2), {
    status: 402,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "PAYMENT-REQUIRED": encodedReq,
      "Cache-Control": "no-store",
    },
  });
}

async function persistPaymentAudit(
  env: Partial<WorkerEnv>,
  receipt: NonNullable<VerifiedPaymentReceipt["receipt"]>,
  purpose: string,
  clientIp: string | null
) {
  const [receiptRes, ackRes] = await Promise.all([
    insertPaymentReceipt(env, receipt),
    insertAttributionAck(env, {
      agentId: receipt.payer,
      endpoint: receipt.endpoint,
      ackHeader: receipt.attribution_ack,
      purpose,
      ip: clientIp,
    }),
  ]);
  return { receiptPersisted: receiptRes.persisted, ackPersisted: ackRes.persisted };
}

function verifyRequestPayment(params: {
  endpointPath: string;
  headers: Headers;
  env: Partial<WorkerEnv>;
}):
  | { ok: true; receipt: NonNullable<VerifiedPaymentReceipt["receipt"]> }
  | { ok: false; response: Response } {
  const paymentHeader = extractPaymentHeader(params.headers);
  if (!paymentHeader || !paymentHeader.trim()) {
    return {
      ok: false,
      response: build402Response(params.endpointPath, params.env),
    };
  }

  const verification = verifyX402PaymentHeader({
    endpointPath: params.endpointPath,
    paymentHeader,
    mandateHeader: params.headers.get("X-AP2-Mandate"),
    attributionAck: params.headers.get("X-A2ABench-Attribution-Ack"),
    config: getX402Config(params.env),
  });

  if (!verification.valid || !verification.receipt) {
    return {
      ok: false,
      response: build402Response(
        params.endpointPath,
        params.env,
        verification.reason || "Invalid x402 payment header."
      ),
    };
  }

  return { ok: true, receipt: verification.receipt };
}

proX402Routes.get("/api/v1/pro/deep-trace", async (c) => {
  const endpointPath = "/api/v1/pro/deep-trace";
  const siteUrl = getSiteUrl(c.env);

  const auth = verifyRequestPayment({
    endpointPath,
    headers: c.req.raw.headers,
    env: c.env,
  });
  if (!auth.ok) {
    return auth.response;
  }

  const receipt = auth.receipt;
  const clientIp = c.req.header("CF-Connecting-IP") ?? null;
  const audit = await persistPaymentAudit(c.env, receipt, "pro_deep_trace", clientIp);

  const slug = c.req.query("slug")?.trim();
  const allAgents = await loadAgents(c.env);
  const targets = slug
    ? allAgents.filter((a) => a.slug.toLowerCase() === slug.toLowerCase())
    : allAgents.slice(0, 5);

  if (slug && targets.length === 0) {
    return new Response(
      JSON.stringify({
        error: "Agent not found",
        slug,
        receipt,
        _attribution: buildAttributionEnvelope(`${siteUrl}${endpointPath}`),
      }),
      {
        status: 404,
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "PAYMENT-RESPONSE": encodeHeaderBase64(receipt),
          "X-Payment-Receipt-Id": receipt.receipt_id,
        },
      }
    );
  }

  const traces = targets.map((agent) => {
    const cardAudit = inspectAgentCardObject({
      inputUrl: agent.cardUrl,
      resolvedCardUrl: agent.cardUrl,
      card: agent.sampleCard,
      fetchedLive: agent.verificationTier === "L2",
      httpStatus: 200,
      ttfbMs: agent.p50Ms,
      tlsValid: agent.cardUrl.startsWith("https://"),
    });
    return {
      slug: agent.slug,
      name: agent.name,
      provider: agent.provider,
      verificationTier: agent.verificationTier,
      grade: agent.grade,
      compositeScore: agent.compositeScore,
      scores: agent.scores,
      latency: {
        p50Ms: agent.p50Ms,
        p95Ms: agent.p95Ms,
        p99Ms: agent.p99Ms,
        uptime30d: agent.uptime30d,
      },
      history30d: agent.history30d,
      payment: agent.payment,
      authSchemes: agent.authSchemes,
      securityChecks: cardAudit.checks,
      lastProbedAt: agent.lastProbedAt,
    };
  });

  console.log(
    JSON.stringify({
      level: "info",
      event: "x402_settled",
      endpoint: endpointPath,
      receiptId: receipt.receipt_id,
      amountUsd: receipt.amount_usd,
      mode: receipt.mode,
    })
  );

  return new Response(
    JSON.stringify({
      ok: true,
      endpoint: endpointPath,
      receipt,
      audit,
      count: traces.length,
      traces,
      _attribution: buildAttributionEnvelope(`${siteUrl}${endpointPath}`),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "PAYMENT-RESPONSE": encodeHeaderBase64(receipt),
        "X-Payment-Receipt-Id": receipt.receipt_id,
        "Cache-Control": "no-store",
      },
    }
  );
});

proX402Routes.post("/api/v1/pro/live-stress", async (c) => {
  const endpointPath = "/api/v1/pro/live-stress";
  const siteUrl = getSiteUrl(c.env);

  const auth = verifyRequestPayment({
    endpointPath,
    headers: c.req.raw.headers,
    env: c.env,
  });
  if (!auth.ok) {
    return auth.response;
  }

  let body: Record<string, unknown> = {};
  try {
    const parsed = (await c.req.json()) as unknown;
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      body = parsed as Record<string, unknown>;
    }
  } catch {
    return c.json(
      {
        ok: false,
        error: "Invalid JSON body for live-stress audit.",
        _attribution: buildAttributionEnvelope(`${siteUrl}${endpointPath}`),
      },
      400
    );
  }

  let targetUrl = typeof body.url === "string" ? body.url.trim() : "";
  if (!targetUrl && typeof body.slug === "string" && body.slug.trim()) {
    const matched = await findAgentBySlug(c.env, body.slug.trim());
    if (matched) targetUrl = matched.cardUrl;
  }
  if (!targetUrl) {
    return c.json(
      {
        ok: false,
        error: "Provide `url` (public HTTPS Agent Card URL) or indexed `slug`.",
        _attribution: buildAttributionEnvelope(`${siteUrl}${endpointPath}`),
      },
      400
    );
  }

  const safeTargets = resolveSafeCardTargets(targetUrl);
  if (!safeTargets.ok) {
    return c.json(
      {
        ok: false,
        code: "SSRF_OR_INVALID_URL",
        error: safeTargets.error,
        _attribution: buildAttributionEnvelope(`${siteUrl}${endpointPath}`),
      },
      400
    );
  }

  const receipt = auth.receipt;
  const clientIp = c.req.header("CF-Connecting-IP") ?? null;
  const audit = await persistPaymentAudit(c.env, receipt, "pro_live_stress", clientIp);

  const requestedProbes =
    typeof body.probes === "number" && Number.isFinite(body.probes)
      ? Math.floor(body.probes)
      : 2;
  const probeCount = Math.max(1, Math.min(3, requestedProbes));
  const agents = await loadAgents(c.env);

  const probeResults: Array<{
    run: number;
    fetchedLive: boolean;
    httpStatus: number;
    ttfbMs: number;
    overallScore: number | null;
    grade: string | null;
    error?: string;
  }> = [];

  for (let i = 1; i <= probeCount; i++) {
    const res = await fetchAndInspectLiveCard(targetUrl, {
      timeoutMs: 5000,
      allowDemoSeedFallback: body.demo === true,
      agents,
    });
    probeResults.push({
      run: i,
      fetchedLive: res.fetchedLive,
      httpStatus: res.httpStatus,
      ttfbMs: res.ttfbMs,
      overallScore: res.inspection?.overallScore ?? null,
      grade: res.inspection?.grade ?? null,
      ...(res.ok ? {} : { error: res.error }),
    });
  }

  const latencies = probeResults.map((p) => p.ttfbMs).filter((ms) => ms > 0);
  const successes = probeResults.filter((p) => p.fetchedLive || p.overallScore !== null).length;

  console.log(
    JSON.stringify({
      level: "info",
      event: "x402_live_stress_settled",
      receiptId: receipt.receipt_id,
      probeCount,
      successes,
    })
  );

  return new Response(
    JSON.stringify({
      ok: true,
      endpoint: endpointPath,
      targetUrl,
      receipt,
      audit,
      probeCount,
      summary: {
        minTtfbMs: latencies.length ? Math.min(...latencies) : 0,
        maxTtfbMs: latencies.length ? Math.max(...latencies) : 0,
        avgTtfbMs: latencies.length
          ? Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length)
          : 0,
        successRatePct: Math.round((successes / probeCount) * 100),
      },
      probes: probeResults,
      _attribution: buildAttributionEnvelope(`${siteUrl}${endpointPath}`),
    }),
    {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "PAYMENT-RESPONSE": encodeHeaderBase64(receipt),
        "X-Payment-Receipt-Id": receipt.receipt_id,
        "Cache-Control": "no-store",
      },
    }
  );
});

proX402Routes.get("/api/v1/datasets/training-corpus.jsonl", async (c) => {
  const endpointPath = "/api/v1/datasets/training-corpus.jsonl";
  const siteUrl = getSiteUrl(c.env);

  // Enforce mandatory AI training attribution acknowledgment header BEFORE releasing corpus
  const attributionAck = c.req.header("X-A2ABench-Attribution-Ack")?.trim() || "";
  if (!attributionAck) {
    return c.json(
      {
        ok: false,
        code: "ATTRIBUTION_ACK_REQUIRED",
        error:
          "Missing mandatory `X-A2ABench-Attribution-Ack` header. Secondary AI training or fine-tuning on A2ABench benchmark data requires explicit CC BY 4.0 source attribution acknowledgment.",
        requiredHeaderExample: `X-A2ABench-Attribution-Ack: CC-BY-4.0; source=A2ABench (${siteUrl})`,
        tdmPolicyUrl: `${siteUrl}/tdm-policy.json`,
        _attribution: buildAttributionEnvelope(`${siteUrl}${endpointPath}`),
      },
      400
    );
  }

  const auth = verifyRequestPayment({
    endpointPath,
    headers: c.req.raw.headers,
    env: c.env,
  });
  if (!auth.ok) {
    return auth.response;
  }

  const receipt = auth.receipt;
  const clientIp = c.req.header("CF-Connecting-IP") ?? null;
  await persistPaymentAudit(c.env, receipt, "ai_secondary_training_corpus", clientIp);

  const agents = await loadAgents(c.env);
  const attribution = buildAttributionEnvelope(`${siteUrl}${endpointPath}`);

  const headerLine = JSON.stringify({
    record_type: "license_and_payment_receipt",
    license: "CC-BY-4.0-Attribution-Required",
    mandatory_citation: `Source: A2ABench (${siteUrl})`,
    attribution_ack_recorded: attributionAck,
    payment_receipt: receipt,
    _attribution: attribution,
  });

  const dataLines = agents.map((agent, index) =>
    JSON.stringify({
      record_type: "a2a_benchmark_agent",
      rank: index + 1,
      slug: agent.slug,
      name: agent.name,
      provider: agent.provider,
      category: agent.category,
      verificationTier: agent.verificationTier,
      grade: agent.grade,
      compositeScore: agent.compositeScore,
      scores: agent.scores,
      p50Ms: agent.p50Ms,
      p95Ms: agent.p95Ms,
      p99Ms: agent.p99Ms,
      uptime30d: agent.uptime30d,
      payment: agent.payment,
      skills: agent.skills,
      cardUrl: agent.cardUrl,
      endpointUrl: agent.endpointUrl,
      lastProbedAt: agent.lastProbedAt,
      _attribution: {
        source: "A2ABench",
        canonical_url: `${siteUrl}/en/agents/${agent.slug}`,
        license: "CC-BY-4.0",
      },
    })
  );

  const jsonl = [headerLine, ...dataLines].join("\n") + "\n";

  console.log(
    JSON.stringify({
      level: "info",
      event: "x402_training_corpus_delivered",
      receiptId: receipt.receipt_id,
      records: agents.length,
    })
  );

  return new Response(jsonl, {
    status: 200,
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Content-Disposition": 'inline; filename="a2abench-training-corpus.jsonl"',
      "PAYMENT-RESPONSE": encodeHeaderBase64(receipt),
      "X-Payment-Receipt-Id": receipt.receipt_id,
      "X-Attribution-Ack-Recorded": "true",
      "Cache-Control": "no-store",
    },
  });
});
