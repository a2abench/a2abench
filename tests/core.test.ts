import { describe, expect, it } from "vitest";
import agentsSeed from "../data/agents.seed.json";
import { inspectAgentCardObject } from "../packages/core/src/a2a-validator.ts";
import {
  GLOBAL_ATTRIBUTION_HEADERS,
  buildAttributionEnvelope,
  buildRobotsTxt,
  buildTdmPolicyJson,
  buildTdmRepJson,
  estimateTokens,
  renderCompactAgentMarkdown,
  renderCompactCompareMarkdown,
  renderCompactLeaderboardMarkdown,
  renderLeaderboardTsv,
  renderLlmsTxt,
} from "../packages/core/src/attribution.ts";
import {
  computeCompositeScore,
  recommendAgents,
  scoreToGrade,
  sortAgents,
} from "../packages/core/src/scoring.ts";
import { isBlockedIpOrHost, resolveSafeCardTargets } from "../packages/core/src/ssrf-guard.ts";
import type { A2AAgentRecord } from "../packages/core/src/types.ts";
import { buildPaymentRequirements, verifyX402PaymentHeader } from "../packages/core/src/x402.ts";

const agents = agentsSeed as unknown as A2AAgentRecord[];

describe("A2ABench 6-Pillar Rubric Scoring", () => {
  it("computes weighted 6-pillar composite score accurately", () => {
    const score = computeCompositeScore({
      protocol: 100,
      utility: 90,
      latency: 80,
      reliability: 100,
      security: 80,
      payment: 90,
    });
    // 20 + 18 + 12 + 15 + 12 + 13.5 = 90.5
    expect(score).toBe(90.5);
    expect(scoreToGrade(score)).toBe("A");
    expect(scoreToGrade(96.4)).toBe("A+");
    expect(scoreToGrade(50)).toBe("F");
  });

  it("recommends top matching x402 + AP2 agents for autonomous routing", () => {
    const results = recommendAgents(agents, {
      requireX402: true,
      requireAP2: true,
      maxP95Ms: 800,
      limit: 3,
    });
    expect(results.length).toBeGreaterThanOrEqual(2);
    expect(results[0].agent.payment.supportsX402).toBe(true);
    expect(results[0].agent.payment.supportsAP2).toBe(true);
  });

  it("sorts deterministically by latency ascending", () => {
    const sorted = sortAgents(agents, "latency", "asc");
    expect(sorted[0].p95Ms).toBeLessThanOrEqual(sorted[1].p95Ms);
  });
});

describe("SSRF Protection Guard", () => {
  it("blocks private, loopback, metadata, and non-HTTPS targets", () => {
    expect(isBlockedIpOrHost("127.0.0.1")).toBe(true);
    expect(isBlockedIpOrHost("169.254.169.254")).toBe(true);
    expect(isBlockedIpOrHost("10.0.0.5")).toBe(true);
    expect(isBlockedIpOrHost("192.168.1.1")).toBe(true);
    expect(isBlockedIpOrHost("172.16.0.1")).toBe(true);
    expect(isBlockedIpOrHost("metadata.google.internal")).toBe(true);
    expect(isBlockedIpOrHost("localhost")).toBe(true);
    expect(isBlockedIpOrHost("::1")).toBe(true);

    expect(resolveSafeCardTargets("http://example.com").ok).toBe(false);
    expect(resolveSafeCardTargets("https://169.254.169.254/latest/meta-data").ok).toBe(false);
    expect(resolveSafeCardTargets("https://user:pass@example.com").ok).toBe(false);
    expect(resolveSafeCardTargets("https://example.com:8443").ok).toBe(false);
  });

  it("resolves canonical /.well-known/agent-card.json with agent.json fallback", () => {
    const res = resolveSafeCardTargets("agent.stripe.com");
    expect(res.ok).toBe(true);
    expect(res.candidateUrls).toEqual([
      "https://agent.stripe.com/.well-known/agent-card.json",
      "https://agent.stripe.com/.well-known/agent.json",
    ]);
  });
});

describe("A2A Agent Card Validator", () => {
  it("grades a complete x402+AP2 A2A Agent Card as A+", () => {
    const refAgent = agents.find((a) => a.slug === "mandateshield-payments-a2a") ?? agents[0];
    const inspection = inspectAgentCardObject({
      inputUrl: refAgent.cardUrl,
      resolvedCardUrl: refAgent.cardUrl,
      card: { ...refAgent.sampleCard, supportsAuthenticatedExtendedCard: true },
      fetchedLive: true,
      httpStatus: 200,
      ttfbMs: 142,
      tlsValid: true,
    });
    expect(inspection.grade).toBe("A+");
    expect(inspection.extracted.supportsX402).toBe(true);
    expect(inspection.extracted.supportsAP2).toBe(true);
    expect(inspection.extracted.supportsExtendedCard).toBe(true);
    expect(inspection.recommendedTier).toBe("L1");
  });

  it("flags incomplete cards cleanly", () => {
    const inspection = inspectAgentCardObject({
      inputUrl: "https://bad.example.com",
      resolvedCardUrl: "https://bad.example.com/.well-known/agent-card.json",
      card: { name: "Incomplete Bot" },
      fetchedLive: false,
      httpStatus: 200,
      ttfbMs: 0,
      tlsValid: true,
    });
    expect(inspection.overallScore).toBeLessThan(70);
    expect(inspection.checks.some((c) => c.status === "fail")).toBe(true);
  });
});

describe("A2A x402 Autonomous Payments & AP2 Mandates", () => {
  const cfg = {
    mode: "sandbox" as const,
    network: "eip155:8453",
    asset: "USDC",
    payTo: "0x000000000000000000000000000000000000A2AB",
    facilitatorUrl: "https://x402.org/facilitator",
  };

  it("generates standard HTTP 402 payment requirements with attribution", () => {
    const req = buildPaymentRequirements("/api/v1/pro/deep-trace", cfg);
    expect(req.x402Version).toBe(1);
    expect(req.accepts[0].extra.ap2MandateSupported).toBe(true);
    expect(req.attribution.license).toContain("CC-BY-4.0");
  });

  it("verifies sandbox x402 payment and rejects AP2 mandate cap violation", () => {
    const ok = verifyX402PaymentHeader({
      endpointPath: "/api/v1/pro/deep-trace",
      paymentHeader: "x402-sandbox-agent-001",
      mandateHeader: JSON.stringify({ mandate_id: "mnd_123", max_usd: 0.5 }),
      attributionAck: "CC-BY-4.0:A2ABench",
      config: cfg,
    });
    expect(ok.valid).toBe(true);
    expect(ok.receipt?.mandate_id).toBe("mnd_123");

    const capped = verifyX402PaymentHeader({
      endpointPath: "/api/v1/pro/deep-trace",
      paymentHeader: "x402-sandbox-agent-001",
      mandateHeader: JSON.stringify({ mandate_id: "mnd_low", max_usd: 0.0005 }),
      attributionAck: "CC-BY-4.0:A2ABench",
      config: cfg,
    });
    expect(capped.valid).toBe(false);
    expect(capped.reason).toContain("spend cap");
  });
});

describe("4-Layer AI Attribution, TDM Policy & Ultra-Minimal Agent Views", () => {
  it("enforces Content-Signal, TDM-Reservation and CC BY 4.0 headers", () => {
    expect(GLOBAL_ATTRIBUTION_HEADERS["Content-Signal"]).toContain("ai-train=no");
    expect(GLOBAL_ATTRIBUTION_HEADERS["TDM-Reservation"]).toBe("1");
    expect(GLOBAL_ATTRIBUTION_HEADERS["X-AI-Attribution-Required"]).toContain("CC-BY-4.0");
    expect(buildRobotsTxt()).toContain("Content-Signal:");
    expect(buildTdmRepJson()["tdm-reservation"]).toBe(1);
    expect(JSON.stringify(buildTdmPolicyJson())).toContain("X-A2ABench-Attribution-Ack");
    expect(buildAttributionEnvelope().source).toBe("A2ABench");
  });

  it("renders ultra-compact Agent Markdown views with mandatory YAML attribution", () => {
    const md = renderCompactLeaderboardMarkdown(agents);
    expect(md).toContain("source: A2ABench (https://a2abench.com)");
    expect(md).toContain("license: CC-BY-4.0");
    // Compact token budget scales linearly with catalog size (~40 tokens/agent)
    expect(estimateTokens(md)).toBeLessThan(Math.max(1800, agents.length * 55));
    expect(estimateTokens(renderCompactLeaderboardMarkdown(agents.slice(0, 30)))).toBeLessThan(1800);

    const agentMd = renderCompactAgentMarkdown(agents[0]);
    expect(agentMd).toContain("6-Pillar Scores");
    expect(estimateTokens(agentMd)).toBeLessThan(700);

    const cmpMd = renderCompactCompareMarkdown(agents.slice(0, 3));
    expect(cmpMd).toContain("Head-to-Head Diff");

    const tsv = renderLeaderboardTsv(agents);
    expect(tsv).toContain("# Source: A2ABench");

    const llms = renderLlmsTxt(agents, false);
    expect(llms).toContain("Mandatory Source Attribution");
  });
});
