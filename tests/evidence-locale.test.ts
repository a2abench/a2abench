import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LOCALE_CODES, type LocaleCode } from "../src/i18n/locales";
import { evidenceMessages, formatValue, formatVersion } from "../src/i18n/evidence";
import EvidenceCardPanel, { formatDecisionLabel, formatPaymentStatus } from "../src/components/EvidenceCardPanel";
import ScenarioReportView from "../src/components/ScenarioReportView";
import McpLiveProbePanel from "../src/components/McpLiveProbePanel";
import {
  deriveLegacyV11EvidenceCard,
  evaluateReplicationEligibility,
  recomputeEvidenceScore,
  type EvidenceCard, type SignedReplicationReport,
} from "../packages/core/src/evidence";
import { deriveMcpEvidenceCard, type McpServerRecord } from "../packages/core/src/mcp-index";
import type { A2AAgentRecord } from "../packages/core/src/types";
import agents from "../data/agents.seed.json";
import servers from "../data/mcp-servers.seed.json";
import a2a from "../reports/scenarios/po-delivery-date-amendment/scenario-report.json";
import mcp from "../reports/scenarios/po-delivery-date-amendment/mcp-scenario-report.json";
import replay from "../reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.isolated-env-replay.signed.json";

const scenarioCards = [...a2a.entries, ...mcp.entries] as unknown as EvidenceCard[];
const mcpServers = servers as unknown as McpServerRecord[];
const isolatedReplay = replay as unknown as SignedReplicationReport;

function renderCard(locale: LocaleCode, card: EvidenceCard) {
  return renderToStaticMarkup(createElement(EvidenceCardPanel, { locale, card }));
}

describe("Localized evidence", () => {
  it.each(LOCALE_CODES)("has complete %s terminology, including every fixture gate and metric", (locale) => {
    const t = evidenceMessages[locale];
    expect(Object.keys(t).sort()).toEqual(Object.keys(evidenceMessages.en).sort());
    expect(Object.values(t).every((value) => value.trim().length > 0)).toBe(true);
    if (locale !== "en") {
      for (const key of ["synthetic", "legacy", "catalog", "repository", "method", "mcpIntro"] as const) {
        expect(t[key]).not.toBe(evidenceMessages.en[key]);
      }
    }
    for (const card of scenarioCards) {
      const html = renderCard(locale, card);
      expect(html).toContain(t.synthetic);
      expect(html).toContain(t.method);
      expect(html).toContain(formatDecisionLabel(card.procurementDecision, locale).text);
      expect(html).toContain(formatPaymentStatus(card.paymentEvidence.status, locale));
      expect(html).not.toContain(card.target.agentName);
      for (const key of [...card.dimensions.map((d) => d.key), ...card.hardGates.map((g) => g.id)]) {
        expect(t).toHaveProperty(key);
      }
      if (!card.sampling.sampleSufficient) {
        expect(html).toContain(t.untested);
        expect(html).not.toContain("N/A");
      }
    }
    const panel = renderToStaticMarkup(createElement(McpLiveProbePanel, { locale }));
    expect(panel).toContain(t.start);
    expect(panel).toContain(t.settings);
    expect(panel).toContain(t.compliant);
  });

  it("uses the signed replay only for its original baseline", async () => {
    const isolatedEligibility = await evaluateReplicationEligibility(isolatedReplay, scenarioCards[0]);
    const render = (card: EvidenceCard) => renderToStaticMarkup(createElement(ScenarioReportView, {
      locale: "zh", entries: [card], scenario: a2a.scenario, isolatedReplay, isolatedEligibility,
    }));
    const t = evidenceMessages.zh;
    const report = render(scenarioCards[0]);
    expect(report).toContain(t.replay);
    expect(report).toContain(t.internal);
    expect(report).toContain(t.committed);
    expect(report).toContain(t.deliveryDate);
    expect(render(scenarioCards[1])).not.toContain(t.replay);
    expect(render(scenarioCards[3])).not.toContain(t.replay);
  });

  it("separates legacy, repository and remote records without inventing uptime or changing checksums", async () => {
    const repository = await deriveMcpEvidenceCard(mcpServers.find((s) => !s.liveProbe)!);
    const remote = await deriveMcpEvidenceCard(mcpServers.find((s) => s.liveProbe)!);
    const legacy = await deriveLegacyV11EvidenceCard(agents[0] as unknown as A2AAgentRecord);
    for (const locale of LOCALE_CODES) {
      const t = evidenceMessages[locale];
      const html = renderCard(locale, repository);
      expect(html).toContain(t.repository);
      expect(html).not.toContain(formatValue(locale, 100, "%"));
      expect(html).not.toContain(formatValue(locale, 0, " ms"));
      expect(html).not.toContain(t.samples);
      expect(renderCard(locale, remote)).toContain(t.catalog);
      expect(renderCard(locale, legacy)).toContain(t.legacyFormula);
      expect(formatVersion(t, "v2.4")).toBe("v2.4");
      expect(formatVersion(t, "unknown")).toBe(t.unknown);
    }
    for (const card of [legacy, repository, remote, ...scenarioCards]) {
      expect((await recomputeEvidenceScore(card)).digestValid).toBe(true);
    }
  });
});
