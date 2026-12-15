import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LOCALE_CODES, getMessages } from "../src/i18n/locales";
import { agentPurposes } from "../src/i18n/agentPurposes";
import { deriveMcpEvidenceCard, type McpServerRecord } from "../packages/core/src/mcp-index";
import { deriveLegacyV11EvidenceCard, recomputeEvidenceScore } from "../packages/core/src/evidence";
import type { A2AAgentRecord } from "../packages/core/src/types";
import { summarizeWeekly } from "../packages/core/src/weekly";
import agents from "../data/agents.seed.json";
import servers from "../data/mcp-servers.seed.json";
import Catalog from "../src/components/Catalog";
import { WeeklyEvidence } from "../src/components/Weekly";

it("keeps the full A2A snapshot reproducible, with translated purposes and original names", async () => {
  expect(Object.keys(agentPurposes).sort()).toEqual(agents.map(a => a.slug).sort());
  for (const agent of agents) {
    const labels = agentPurposes[agent.slug];
    for (const lang of LOCALE_CODES) expect(labels[lang]?.trim().length, agent.slug).toBeGreaterThan(0);
    const card = await deriveLegacyV11EvidenceCard(agent as unknown as A2AAgentRecord);
    const result = await recomputeEvidenceScore(card);
    expect(result.valid && result.digestValid, agent.slug).toBe(true);
  }
});

it("does not publish fictional network samples for source-only MCP reviews", async () => {
  for (const server of servers.filter(p => !p.liveProbe)) {
    const card = await deriveMcpEvidenceCard(server as unknown as McpServerRecord);
    expect(card.sampling).toMatchObject({sampleSize: 0, successCount: 0, endpointAvailabilityPct: null, taskSuccessRatePct: null});
    expect(card.latencySpec.samplesMs).toEqual([]);
    expect(card.dataClassification).toBe("catalog_snapshot");
    expect((await recomputeEvidenceScore(card)).valid).toBe(true);
  }
});

it.each(LOCALE_CODES)("separates the %s directory, historical scores and weekly evidence", (locale) => {
  const b = getMessages(locale).bench;
  const html = renderToStaticMarkup(createElement(Catalog, {
    projects: agents.slice(0, 1) as unknown as A2AAgentRecord[], protocol: "a2a", locale,
  }));
  expect(html).toContain(b.snapshot);
  expect(html).toContain(b.loading);
  expect(html).toContain(b.oldScore);
  expect(html).toContain(agentPurposes[agents[0].slug][locale]);
  expect(html).not.toContain(agents[0].summary);
  const time = "2026-12-14T02:00:00.000Z";
  const result = summarizeWeekly({protocol:"mcp",slug:"demo",target:"https://example.com/mcp"},"2026-W51",time,[
    {round:1, checkedAt:time, elapsedMs:91, status:"auth_required",httpStatus:401,sha256:null}
  ]);
  const card = renderToStaticMarkup(createElement(WeeklyEvidence, {result,locale}));
  expect(card).toContain(b.auth_required);
  expect(card).toContain("HTTP 401");
  expect(card).toContain(b.rule);
  expect(card).not.toContain(b.formula);
});
