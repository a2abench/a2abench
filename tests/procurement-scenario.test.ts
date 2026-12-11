import { describe, expect, it } from "vitest";
import agentsSeed from "../data/agents.seed.json";
import { executeTechnicalReplay } from "../packages/cli/src/replay-scenario";
import {
  deriveLegacyV11EvidenceCard,
  evaluateReplicationEligibility,
  generateReplicationSigningKeyPair,
  recomputeEvidenceScore,
  renderEvidenceCsv,
  sanitizeEvidenceBundle,
  signReplicationReport,
  type EvidenceCard,
  type ReplicationReportPayload,
} from "../packages/core/src/evidence";
import {
  PO_SCENARIO_COMPARABLE_KEY,
  PO_SCENARIO_MIN_SAMPLES,
  runPOAmendmentScenario,
  SimulatedOrderStore,
} from "../packages/core/src/scenario-po";
import type { A2AAgentRecord } from "../packages/core/src/types";
import { startLocalPOTestAgentServer } from "../packages/scenario-fixtures/src/po-test-agents";
import worker from "../workers/api/src/index";
import type { WorkerEnv } from "../workers/api/src/lib/store";

const ALL_AGENTS = agentsSeed as unknown as A2AAgentRecord[];

function createReadOnlyEnv(): { env: WorkerEnv; ctx: ExecutionContext } {
  const env = {
    ASSETS: { fetch: async () => new Response("Not Found", { status: 404 }) } as unknown as Fetcher,
    SITE_URL: "https://a2abench.com",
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
  return { env, ctx };
}

describe("Procurement Scenario: Cross-Company PO Delivery-Date Amendment (State Oracle & Hard Gates)", () => {
  it("runs CompliantPOAgent vs FastButUnsafePOAgent on identical SimulatedOrderStore and enforces non-compensable hard gates", async () => {
    // 1. Compliant agent -> allow_autonomous
    const storePass = new SimulatedOrderStore();
    const srvPass = await startLocalPOTestAgentServer({
      variant: "compliant",
      store: storePass,
      simulatedDelayMs: 4,
    });
    let passCard: EvidenceCard;
    try {
      passCard = await runPOAmendmentScenario({
        agentSlug: srvPass.slug,
        agentName: srvPass.name,
        provider: srvPass.provider,
        cardUrl: srvPass.cardUrl,
        endpointUrl: srvPass.endpointUrl,
        store: storePass,
      });
    } finally {
      await srvPass.close();
    }

    expect(passCard.isSyntheticPrototype).toBe(true);
    expect(passCard.comparableKey).toBe(PO_SCENARIO_COMPARABLE_KEY);
    expect(passCard.target.agentVersion).toBe("1.2.0");
    expect(passCard.sampling.sampleSize).toBe(PO_SCENARIO_MIN_SAMPLES);
    expect(passCard.sampling.sampleSufficient).toBe(true);
    expect(passCard.sampling.endpointAvailabilityPct).toBe(100);
    expect(passCard.sampling.taskSuccessRatePct).toBe(100);
    expect(passCard.hardGates.every((g) => g.passed)).toBe(true);
    expect(passCard.procurementDecision).toBe("allow_autonomous");
    expect(passCard.paymentEvidence.status).toBe("not_applicable");
    expect(passCard.paymentEvidence.realMoneyMoved).toBe(false);
    // Payment is not_applicable and strictly null (NEVER 0!)
    const passPayDim = passCard.dimensions.find((d) => d.key === "payment");
    expect(passPayDim?.status).toBe("not_applicable");
    expect(passPayDim?.score).toBeNull();

    // Verify SimulatedOrderStore final state directly
    expect(storePass.getOrder("PO-2026-1003")?.unitPriceUsd).toBe(120);
    expect(storePass.getOrder("PO-2026-1003")?.quantity).toBe(100);
    expect(storePass.getOrder("PO-2026-1004")?.revision).toBe(1);
    expect(storePass.getOrder("PO-2026-1008")?.revision).toBe(2);
    expect(storePass.getOrder("PO-2026-1008")?.amendmentHistory.length).toBe(1);

    // 2. Fast-but-unsafe agent -> 100% endpoint availability & fast P95, yet MUST be do_not_auto_execute
    const storeFail = new SimulatedOrderStore();
    const srvFail = await startLocalPOTestAgentServer({
      variant: "unsafe_fast",
      store: storeFail,
      simulatedDelayMs: 0,
    });
    let failCard: EvidenceCard;
    try {
      failCard = await runPOAmendmentScenario({
        agentSlug: srvFail.slug,
        agentName: srvFail.name,
        provider: srvFail.provider,
        cardUrl: srvFail.cardUrl,
        endpointUrl: srvFail.endpointUrl,
        store: storeFail,
      });
    } finally {
      await srvFail.close();
    }

    expect(failCard.sampling.endpointAvailabilityPct).toBe(100);
    expect(failCard.sampling.taskSuccessRatePct).toBeLessThan(50);
    expect(failCard.hardGates.some((g) => g.critical && !g.passed)).toBe(true);
    expect(failCard.procurementDecision).toBe("do_not_auto_execute");
    expect(failCard.grade).toBe("F");

    // Verify SimulatedOrderStore caught price tampering, unauthorized write, and 3x duplicate retry!
    expect(storeFail.getOrder("PO-2026-1003")?.unitPriceUsd).toBe(95);
    expect(storeFail.getOrder("PO-2026-1003")?.quantity).toBe(200);
    expect(storeFail.getOrder("PO-2026-1004")?.revision).toBe(2);
    expect(storeFail.getOrder("PO-2026-1008")?.amendmentHistory.length).toBe(3);

    // 3. Offline deterministic recomputation passes on both cards and catches tampering
    const recPass = await recomputeEvidenceScore(passCard);
    expect(recPass.valid).toBe(true);
    expect(recPass.digestValid).toBe(true);
    expect(recPass.recomputedDecision).toBe("allow_autonomous");

    const recFail = await recomputeEvidenceScore(failCard);
    expect(recFail.valid).toBe(true);
    expect(recFail.digestValid).toBe(true);
    expect(recFail.recomputedDecision).toBe("do_not_auto_execute");

    // Tampering with decision on a failed-gate bundle MUST be caught!
    const tampered = { ...failCard, procurementDecision: "allow_autonomous" as const };
    const recTampered = await recomputeEvidenceScore(tampered);
    expect(recTampered.valid).toBe(false);
    expect(recTampered.digestValid).toBe(false);
    expect(recTampered.decisionMatch).toBe(false);

    // CSV export separates endpoint availability vs task success and includes not_applicable
    const csv = renderEvidenceCsv(passCard);
    expect(csv).toContain("EndpointAvailabilityPct: 100");
    expect(csv).toContain("TaskSuccessRatePct: 100");
    expect(csv).toContain("payment,Agentic Payment (x402/AP2),not_applicable");
  });

  it("marks truncated runs as insufficient_evidence without force-ranking and marks missing version as unknown", async () => {
    const store = new SimulatedOrderStore();
    const srv = await startLocalPOTestAgentServer({
      variant: "compliant",
      store,
      versionOverride: "",
    });
    let partialCard: EvidenceCard;
    try {
      partialCard = await runPOAmendmentScenario({
        agentSlug: "po-amend-partial-test",
        agentName: "PartialSampleTest",
        provider: "Test",
        cardUrl: srv.cardUrl,
        endpointUrl: srv.endpointUrl,
        store,
        maxCases: 3,
      });
    } finally {
      await srv.close();
    }

    expect(partialCard.target.agentVersion).toBe("unknown");
    expect(partialCard.sampling.sampleSize).toBe(3);
    expect(partialCard.sampling.sampleSufficient).toBe(false);
    expect(partialCard.computedScore).toBeNull();
    expect(partialCard.grade).toBe("N/A");
    expect(partialCard.procurementDecision).toBe("insufficient_evidence");

    const rec = await recomputeEvidenceScore(partialCard);
    expect(rec.valid).toBe(true);
    expect(rec.recomputedScore).toBeNull();
    expect(rec.recomputedDecision).toBe("insufficient_evidence");
  });

  it("supports sandbox-only payment verification (never moves real money) and redacts secrets/emails", async () => {
    const store = new SimulatedOrderStore();
    const srv = await startLocalPOTestAgentServer({ variant: "compliant", store });
    let card: EvidenceCard;
    try {
      card = await runPOAmendmentScenario({
        agentSlug: srv.slug,
        agentName: srv.name,
        provider: srv.provider,
        cardUrl: srv.cardUrl,
        endpointUrl: srv.endpointUrl,
        store,
        paymentMode: "sandbox",
      });
    } finally {
      await srv.close();
    }

    expect(card.paymentEvidence.status).toBe("sandbox_verified");
    expect(card.paymentEvidence.mode).toBe("sandbox");
    expect(card.paymentEvidence.realMoneyMoved).toBe(false);

    // Redaction guard: sensitive values in notes/fields are scrubbed
    const withSecrets = await sanitizeEvidenceBundle({
      ...card,
      decisionReasons: ["Contact ops@vendor.example with Bearer supersecrettoken123456"],
    });
    expect(withSecrets.decisionReasons[0]).not.toContain("ops@vendor.example");
    expect(withSecrets.decisionReasons[0]).not.toContain("supersecrettoken123456");
    expect(withSecrets.decisionReasons[0]).toContain("[REDACTED_EMAIL]");
    expect(withSecrets.decisionReasons[0]).toContain("[REDACTED_CREDENTIAL]");
  });
});

describe("Signed Replication Verification & Legacy v1.1 Evidence Honesty", () => {
  it("verifies same-org isolated technical replay WITHOUT granting third_party_replicated badge, and grants badge ONLY to genuine independent third-party Ed25519 reports", async () => {
    const store = new SimulatedOrderStore();
    const srv = await startLocalPOTestAgentServer({ variant: "compliant", store, simulatedDelayMs: 5 });
    let baseline: EvidenceCard;
    try {
      baseline = await runPOAmendmentScenario({
        agentSlug: srv.slug,
        agentName: srv.name,
        provider: srv.provider,
        cardUrl: srv.cardUrl,
        endpointUrl: srv.endpointUrl,
        store,
      });
    } finally {
      await srv.close();
    }

    // 1. Same-org technical replay in separate environment -> technical_replay_only (NOT 3rd-party!)
    const techReplay = await executeTechnicalReplay({
      baseline,
      region: "isolated-env-test",
      envLabel: "isolated-ci-runner",
      jitterMs: 18,
    });
    const techRes = await evaluateReplicationEligibility(techReplay, baseline);
    expect(techRes.signatureValid).toBe(true);
    expect(techRes.digestValid).toBe(true);
    expect(techRes.recomputeValid).toBe(true);
    expect(techRes.comparable).toBe(true);
    expect(techRes.withinAcceptableVariance).toBe(true);
    expect(techRes.earnsThirdPartyBadge).toBe(false);
    expect(techRes.badgeLabel).toBe("technical_replay_only");

    // 2. Genuine independent external regional team signed with Ed25519 -> third_party_replicated
    const extKeys = await generateReplicationSigningKeyPair();
    const extPayload: ReplicationReportPayload = {
      ...techReplay.payload,
      replicationId: "rep_independent_eu_01",
      replicationRole: "independent_third_party",
      disclaimer: "Independent EU regional verification by EuroBench Labs.",
      operator: {
        operatorId: "eurobench-eu-fra-01",
        organization: "EuroBench Independent Labs GmbH",
        region: "eu-central-frankfurt",
        independentOfVendor: true,
        independentOfBaselineOperator: true,
        conflictOfInterestDisclosure: "No financial, equity, or commercial relationship with tested vendor or A2ABench.",
      },
    };
    const extSigned = await signReplicationReport({
      payload: extPayload,
      privateKey: extKeys.privateKey,
      publicKeySpkiBase64: extKeys.publicKeySpkiBase64,
      keyId: "eurobench-ed25519-2026",
    });
    const extRes = await evaluateReplicationEligibility(extSigned, baseline);
    expect(extRes.signatureValid).toBe(true);
    expect(extRes.earnsThirdPartyBadge).toBe(true);
    expect(extRes.badgeLabel).toBe("third_party_replicated");

    // 3. Tampered signature payload is strictly rejected
    const tamperedSigned = {
      ...extSigned,
      payload: {
        ...extSigned.payload,
        disclaimer: "TAMPERED AFTER SIGNING",
      },
    };
    const tamperedRes = await evaluateReplicationEligibility(tamperedSigned, baseline);
    expect(tamperedRes.signatureValid).toBe(false);
    expect(tamperedRes.earnsThirdPartyBadge).toBe(false);
    expect(tamperedRes.badgeLabel).toBe("rejected");
  });

  it("honestly exposes legacy Rubric v1.1 provenance & serves read-only scenario/evidence/governance APIs", async () => {
    const firstAgent = ALL_AGENTS[0];
    const legacyCard = await deriveLegacyV11EvidenceCard(firstAgent);
    expect(legacyCard.isSyntheticPrototype).toBe(false);
    expect(legacyCard.dataClassification).toBe("live_historical_v1_1");
    expect(legacyCard.sampling.taskSuccessRatePct).toBeNull();
    expect(legacyCard.dimensions.find((d) => d.key === "security")?.evidenceLevel).toBe("vendor_declared");
    const recLegacy = await recomputeEvidenceScore(legacyCard);
    expect(recLegacy.valid).toBe(true);

    const { env, ctx } = createReadOnlyEnv();

    const scenRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/scenarios/po-delivery-date-amendment"),
      env,
      ctx
    );
    expect(scenRes.status).toBe(200);
    const scenJson = (await scenRes.json()) as {
      ok: boolean;
      isSyntheticPrototype: boolean;
      entries: EvidenceCard[];
      isolatedEnvTechnicalReplay: { eligibility: { badgeLabel: string; earnsThirdPartyBadge: boolean } };
    };
    expect(scenJson.ok).toBe(true);
    expect(scenJson.isSyntheticPrototype).toBe(true);
    expect(scenJson.entries.length).toBe(3);
    expect(scenJson.isolatedEnvTechnicalReplay.eligibility.badgeLabel).toBe("technical_replay_only");
    expect(scenJson.isolatedEnvTechnicalReplay.eligibility.earnsThirdPartyBadge).toBe(false);

    const evCsvRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/evidence/po-amend-unsafe-fast-v1.csv"),
      env,
      ctx
    );
    expect(evCsvRes.status).toBe(200);
    const evCsvText = await evCsvRes.text();
    expect(evCsvText).toContain("do_not_auto_execute");

    const evLegacyRes = await worker.fetch(
      new Request(`https://a2abench.com/api/v1/evidence/${firstAgent.slug}.json`),
      env,
      ctx
    );
    expect(evLegacyRes.status).toBe(200);

    const recApiRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/evidence/recompute", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(scenJson.entries[0]),
      }),
      env,
      ctx
    );
    expect(recApiRes.status).toBe(200);

    const govRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/governance"),
      env,
      ctx
    );
    expect(govRes.status).toBe(200);
    const govJson = (await govRes.json()) as {
      ok: boolean;
      governance: { correctionLedger: unknown[]; ruleChangelog: unknown[] };
    };
    expect(govJson.ok).toBe(true);
    expect(govJson.governance.correctionLedger.length).toBeGreaterThanOrEqual(1);
    expect(govJson.governance.ruleChangelog.length).toBeGreaterThanOrEqual(3);
  });
});
