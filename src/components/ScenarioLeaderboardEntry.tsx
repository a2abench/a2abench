import React, { useEffect, useState } from "react";
import { ArrowRight, ChevronDown } from "lucide-react";
import { catalogAdditions } from "../../packages/core/src/catalog-additions";
import { evidenceMessages, evidenceName, formatValue } from "../i18n/evidence";
import type { EvidenceCard, SignedReplicationReport } from "../../packages/core/src/evidence";
import type { McpServerRecord } from "../../packages/core/src/mcp-index";
import type { A2AAgentRecord } from "../../packages/core/src/types";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import EvidenceCardPanel, { formatDecisionLabel } from "./EvidenceCardPanel";
import LeaderboardWorkbench from "./LeaderboardWorkbench";
import McpLeaderboardWorkbench from "./McpLeaderboardWorkbench";

export interface ScenarioBundleSummary {
  isSyntheticPrototype: boolean;
  notice: string;
  scenario: {
    suiteId: string;
    suiteVersion: string;
    rubricVersion: string;
    comparableKey: string;
    minRequiredSamples: number;
    titleEn: string;
    titleZh: string;
    contractSummaryEn: string;
    contractSummaryZh: string;
  };
  entries: EvidenceCard[];
  technicalReplay: {
    signedReport: SignedReplicationReport;
  };
}

export interface McpScenarioBundleSummary {
  isSyntheticPrototype: boolean;
  notice: string;
  scenario: {
    suiteId: string;
    suiteVersion: string;
    rubricVersion: string;
    comparableKey: string;
    minRequiredSamples: number;
    protocol: string;
    titleEn: string;
    titleZh: string;
    contractSummaryEn: string;
    contractSummaryZh: string;
  };
  entries: EvidenceCard[];
}

export interface ScenarioLeaderboardEntryProps {
  locale: LocaleCode;
  messages: Messages;
  agents: A2AAgentRecord[];
  mcpServers?: McpServerRecord[];
  poScenario: ScenarioBundleSummary;
  mcpScenario?: McpScenarioBundleSummary;
}

type ViewMode = "a2a" | "mcp" | "scenario";

export function ScenarioLeaderboardEntry({
  locale, messages, agents, mcpServers = [], poScenario, mcpScenario,
}: ScenarioLeaderboardEntryProps) {
  const t = evidenceMessages[locale];
  const [view, setView] = useState<ViewMode>("a2a");
  const [proto, setProto] = useState<"a2a" | "mcp">("a2a");
  const [expanded, setExpanded] = useState<string | null>(null);
  const a2aCount = agents.length + catalogAdditions.filter((item) => item.protocol === "a2a").length;
  const mcpCount = mcpServers.length + catalogAdditions.filter((item) => item.protocol === "mcp").length;
  const tabs = [
    { id: "a2a", label: "A2A", count: a2aCount },
    { id: "mcp", label: "MCP", count: mcpCount },
    { id: "scenario", label: t.sandbox, count: null },
  ] as const;

  useEffect(() => {
    function readSelection() {
      const params = new URLSearchParams(window.location.search);
      const tab = params.get("tab")?.toLowerCase();
      setView(tab === "scenario" ? "scenario" : tab === "mcp" && mcpCount ? "mcp" : "a2a");
      setProto(params.get("protocol") === "mcp" && mcpScenario ? "mcp" : "a2a");
      setExpanded(null);
    }
    readSelection();
    window.addEventListener("popstate", readSelection);
    return () => window.removeEventListener("popstate", readSelection);
  }, [mcpCount, mcpScenario]);

  function select(tab: ViewMode, protocol = proto) {
    if (view === tab && proto === protocol) return;
    const url = new URL(window.location.href);
    url.searchParams.set("tab", tab);
    if (tab === "scenario") url.searchParams.set("protocol", protocol);
    window.history.pushState(window.history.state, "", url);
    setView(tab);
    setProto(protocol);
    setExpanded(null);
  }

  const active = proto === "mcp" && mcpScenario ? mcpScenario : poScenario;
  const exampleParam = expanded ? `&example=${encodeURIComponent(expanded)}` : "";
  const reportHref = localizePath(locale, `/scenarios/${active.scenario.suiteId}?protocol=${proto}${exampleParam}`);
  const tabStyle = (active: boolean) =>
    `px-3 sm:px-4 py-2 rounded-[7px] text-[13px] transition-colors cursor-pointer ${active
      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-sm"
      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`;

  return (
    <div className="space-y-4">
      <div role="group" aria-label={t.views} className="apple-segmented inline-flex flex-wrap max-w-full items-center gap-0.5">
        {tabs.map(({ id, label, count }) => count !== 0 && (
          <button type="button" key={id} aria-pressed={view === id} onClick={() => select(id)} className={tabStyle(view === id)}>
            {label}
            {count !== null && <span className="ms-1.5 text-xs text-[var(--text-secondary)] num-tabular">{formatValue(locale, count)}</span>}
          </button>
        ))}
      </div>

      {view === "a2a" ? (
        <LeaderboardWorkbench locale={locale} messages={messages} agents={agents} />
      ) : view === "mcp" ? (
        <McpLeaderboardWorkbench locale={locale} servers={mcpServers} />
      ) : (
        <section aria-label={t.title} className="space-y-5">
          <header className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-xl font-semibold text-[var(--text-primary)]">{t.title}</h2>
              <a href={reportHref} className="inline-flex items-center gap-1 text-sm hover:underline underline-offset-4">
                {t.report}<ArrowRight className="h-4 w-4 rtl:rotate-180" />
              </a>
            </div>
            <p className="text-sm text-[var(--text-secondary)]">{t.summary}</p>
            <p className="text-[13px] border-s-[3px] border-[var(--brand-yellow)] ps-2">{t.synthetic}</p>
          </header>
          <div className="flex flex-wrap items-center justify-between gap-3">
            {mcpScenario && (
              <div role="group" aria-label={t.protocol} className="apple-segmented inline-flex items-center gap-0.5">
                {(["a2a", "mcp"] as const).map((protocol) => (
                  <button type="button" key={protocol} aria-pressed={protocol === proto} onClick={() => select("scenario", protocol)} className={tabStyle(protocol === proto)}>
                    {protocol.toUpperCase()}
                  </button>
                ))}
              </div>
            )}
            <span className="text-[13px] text-[var(--text-secondary)]">{t.samples} · {t.minimum} {active.scenario.minRequiredSamples}</span>
          </div>

          <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
            {active.entries.map((entry) => {
              const slug = entry.target.agentSlug;
              const isExpanded = expanded === slug;
              const comparable = entry.comparableKey === active.scenario.comparableKey && entry.sampling.sampleSufficient;
              const verdict = formatDecisionLabel(comparable ? entry.procurementDecision : "insufficient_evidence", locale);
              return (
                <div key={slug}>
                  <button
                    type="button" aria-expanded={isExpanded} aria-controls={isExpanded ? "scenario-evidence" : undefined}
                    onClick={() => setExpanded(isExpanded ? null : slug)}
                    className="w-full grid grid-cols-2 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] items-center gap-3 py-4 text-start text-[13px] cursor-pointer hover:bg-[var(--bg-subtle)]"
                  >
                    <span className="flex flex-col items-start gap-1">
                      <span className="font-semibold text-[15px]">{evidenceName(t, entry)}</span>
                      <span className={`rounded-lg px-2 py-1 text-xs ${verdict.toneClass}`}>{verdict.text}</span>
                    </span>
                    <span className="flex flex-col gap-1">
                      <span className="text-[var(--text-secondary)]">{t.score}</span>
                      <bdi className="num-tabular font-semibold text-[15px]">{comparable ? formatValue(locale, entry.computedScore) : "—"}</bdi>
                    </span>
                    <span className="flex flex-col gap-1">
                      <span className="text-[var(--text-secondary)]">{t.taskSuccess}</span>
                      <bdi className="num-tabular">{formatValue(locale, entry.sampling.taskSuccessRatePct, "%")} ({entry.sampling.successCount}/{entry.sampling.sampleSize})</bdi>
                    </span>
                    <span className="flex flex-col gap-1">
                      <span className="text-[var(--text-secondary)]">{t.availability}</span>
                      <bdi className="num-tabular">{formatValue(locale, entry.sampling.endpointAvailabilityPct, "%")}</bdi>
                    </span>
                    <span className="flex items-center gap-1 font-medium">
                      {t.evidence}<ChevronDown className={`h-4 w-4 ${isExpanded ? "rotate-180" : ""}`} />
                    </span>
                  </button>
                  {isExpanded && (
                    <div id="scenario-evidence" className="mb-4">
                      <EvidenceCardPanel locale={locale} card={entry} compact />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export default ScenarioLeaderboardEntry;
