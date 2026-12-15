import { afterEach, describe, expect, it, vi } from "vitest";
import {
  renderCompactLeaderboardMarkdown, renderLlmsTxt, renderWeeklyAuditMarkdown, SITE_URL,
} from "../packages/core/src/attribution";
import { fetchWeeklyMarkdown } from "../src/components/AgentLiteView";

afterEach(() => { vi.unstubAllGlobals(); });

describe("Machine-readable weekly reports", () => {
  it("links current discovery reports from machine directories", () => {
    const leaderboard = renderCompactLeaderboardMarkdown([]);
    expect(leaderboard).toContain(`weekly_audit: ${SITE_URL}/weekly.md`);
    expect(leaderboard).not.toContain("/audits/weekly.md");
    for (const full of [false, true]) {
      const directory = renderLlmsTxt([], full);
      expect(directory).toContain(`${SITE_URL}/weekly.md`);
      expect(directory).toContain(`${SITE_URL}/api/v1/weekly`);
    }
  });

  it("keeps the legacy A2A archive distinct from current discovery results", () => {
    const archive = renderWeeklyAuditMarkdown({
      auditId: "archive-id", weekLabel: "2026-W49", triggerSource: "manual_api",
      totalAgents: 0, onlineExecutableCount: 0, authGatedCount: 0, x402GatedCount: 0,
      cardOnlyCount: 0, unreachableCount: 0, schemaDriftCount: 0, avgP50Ms: 0, avgP95Ms: 0,
      avgReliabilityPct: 0, startedAt: "2026-12-01", completedAt: "2026-12-01", nextScheduledAt: "2026-12-07",
    });
    expect(archive).toContain(`${SITE_URL}/audits/weekly.md`);
    expect(archive).toContain(`${SITE_URL}/api/v1/audits/weekly`);
    expect(archive).toContain(`${SITE_URL}/weekly.md`);
    expect(archive).not.toContain("Automated Schedule");
  });

  it("reads the Worker report verbatim, including an empty observation history", async () => {
    const markdown = "# A2ABench weekly public discovery\n\nNo observations yet.\n";
    const reader = vi.fn().mockResolvedValue(new Response(markdown, {
      headers: { "Content-Type": "text/markdown; charset=utf-8" },
    }));
    vi.stubGlobal("fetch", reader);
    const { signal } = new AbortController();
    await expect(fetchWeeklyMarkdown(signal)).resolves.toBe(markdown);
    expect(reader).toHaveBeenCalledWith("/weekly.md", { signal, headers: { Accept: "text/markdown" } });
  });

  it("never substitutes a seed-derived report when weekly data is unavailable", async () => {
    const reader = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: "storage_error" }, { status: 503 }))
      .mockResolvedValueOnce(new Response("<html>Static preview</html>", { headers: { "Content-Type": "text/html" } }))
      .mockResolvedValueOnce(new Response("", { headers: { "Content-Type": "text/markdown" } }))
      .mockRejectedValueOnce(new Error("Offline"));
    vi.stubGlobal("fetch", reader);
    for (let attempt = 0; attempt < 4; attempt++) {
      await expect(fetchWeeklyMarkdown(new AbortController().signal)).rejects.toThrow();
    }
    expect(reader).toHaveBeenCalledTimes(4);
  });
});
