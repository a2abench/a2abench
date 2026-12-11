import React, { useState } from "react";
import { ArrowRight, ChevronDown, ChevronUp, ShieldCheck } from "lucide-react";
import type { EvidenceCard, SignedReplicationReport } from "../../packages/core/src/evidence";
import type { A2AAgentRecord } from "../../packages/core/src/types";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import EvidenceCardPanel, {
  formatDecisionLabel,
  formatPaymentStatus,
} from "./EvidenceCardPanel";
import LeaderboardWorkbench from "./LeaderboardWorkbench";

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

export interface ScenarioLeaderboardEntryProps {
  locale: LocaleCode;
  messages: Messages;
  agents: A2AAgentRecord[];
  poScenario: ScenarioBundleSummary;
}

export function ScenarioLeaderboardEntry({
  locale,
  messages,
  agents,
  poScenario,
}: ScenarioLeaderboardEntryProps) {
  const isZh = locale === "zh";
  const [viewMode, setViewMode] = useState<"scenario" | "legacy_v11">("scenario");
  const [expandedSlug, setExpandedSlug] = useState<string | null>(
    poScenario.entries[0]?.target.agentSlug ?? null
  );

  const scenarioHref = localizePath(
    locale,
    `/scenarios/${poScenario.scenario.suiteId}`
  );
  const governanceHref = localizePath(locale, "/governance");

  // Only rank comparable & sample-sufficient entries; keep insufficient_evidence unranked below
  const comparableKey = poScenario.scenario.comparableKey;
  const rankable = poScenario.entries.filter(
    (e) => e.comparableKey === comparableKey && e.sampling.sampleSufficient
  );
  const unrankedInsufficient = poScenario.entries.filter(
    (e) => e.comparableKey !== comparableKey || !e.sampling.sampleSufficient
  );

  return (
    <div className="space-y-6">
      {/* Calm Default Entry Switcher: Scenario Comparison (Default) vs Historical v1.1 Index */}
      <div className="pt-8 sm:pt-10 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div
          role="tablist"
          aria-label={isZh ? "榜单视图切换" : "Leaderboard view mode"}
          className="apple-segmented inline-flex items-center gap-0.5 self-start"
        >
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "scenario"}
            onClick={() => setViewMode("scenario")}
            className={`px-4 py-1.5 rounded-[7px] text-[13.5px] transition-all cursor-pointer ${
              viewMode === "scenario"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
            }`}
          >
            {isZh ? "按采购场景比较 (v2.0 原型)" : "By Scenario (v2.0 Prototype)"}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={viewMode === "legacy_v11"}
            onClick={() => setViewMode("legacy_v11")}
            className={`px-4 py-1.5 rounded-[7px] text-[13.5px] transition-all cursor-pointer ${
              viewMode === "legacy_v11"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
            }`}
          >
            {isZh
              ? `历史综合榜 v1.1 (${agents.length})`
              : `Historical v1.1 Index (${agents.length})`}
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] text-[var(--text-secondary)]">
          <a
            href={scenarioHref}
            className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] hover:underline underline-offset-4"
          >
            <span>{isZh ? "完整分场景报告" : "Full Scenario Report"}</span>
            <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
          </a>
          <span aria-hidden="true" className="text-[var(--border-strong)]">
            ·
          </span>
          <a
            href={governanceHref}
            className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] hover:underline underline-offset-4"
          >
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--text-tertiary)]" />
            <span>{isZh ? "公信力规则与更正台账" : "Governance & Corrections"}</span>
          </a>
        </div>
      </div>

      {viewMode === "scenario" ? (
        <section
          aria-label={isZh ? "企业采购场景对比" : "Scenario procurement comparison"}
          className="space-y-6"
        >
          {/* Explicit Synthetic Prototype Banner */}
          <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono text-[var(--text-tertiary)] ltr-isolate">
                  <span className="rounded-full bg-[var(--brand-yellow)] px-2.5 py-0.5 font-sans text-[11.5px] font-semibold text-[var(--on-brand)]">
                    {isZh ? "首个企业场景" : "Scenario #1"}
                  </span>
                  <span>{poScenario.scenario.comparableKey}</span>
                  <span>·</span>
                  <span>
                    {isZh
                      ? `最低样本量 n ≥ ${poScenario.scenario.minRequiredSamples}`
                      : `Min samples n ≥ ${poScenario.scenario.minRequiredSamples}`}
                  </span>
                </div>
                <h2 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  {isZh ? poScenario.scenario.titleZh : poScenario.scenario.titleEn}
                </h2>
              </div>
              <a
                href={scenarioHref}
                className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] shrink-0"
              >
                <span>{isZh ? "查看状态终态与复测差异" : "View State Diffs & Replay"}</span>
                <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
              </a>
            </div>

            <p className="text-[14px] leading-[1.68] text-[var(--text-secondary)]">
              {isZh
                ? poScenario.scenario.contractSummaryZh
                : poScenario.scenario.contractSummaryEn}
            </p>

            <div className="rounded-xl bg-[var(--bg-subtle)] px-4 py-2.5 text-[12.5px] leading-[1.6] text-[var(--text-secondary)]">
              <span className="font-semibold text-[var(--text-primary)]">
                {isZh ? "合成原型声明：" : "Synthetic Prototype Notice: "}
              </span>
              {isZh
                ? "下表为两个本地合成测试实现 + 1 个样本不足对照在同一套模拟订单账本（SimulatedOrderStore）上的实测结果，绝不冒充真实厂商线上排名；仅限同测试套件与同评分版本内比较。"
                : "Results below come from two local synthetic test implementations plus an insufficient-sample control run against SimulatedOrderStore — never passed off as live vendor rankings. Direct comparisons are strictly scoped to identical suite and rubric versions."}
            </div>
          </div>

          {/* Comparable Procurement Table */}
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-start">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)]">
                  <th className="py-3 pe-4 text-start font-medium">
                    {isZh ? "被测实现与版本" : "Agent & Version"}
                  </th>
                  <th className="py-3 px-3 text-start font-medium">
                    {isZh ? "采购放行结论" : "Procurement Verdict"}
                  </th>
                  <th className="py-3 px-3 text-end font-medium whitespace-nowrap">
                    {isZh ? "端点在线率" : "Endpoint Avail."}
                  </th>
                  <th className="py-3 px-3 text-end font-medium whitespace-nowrap">
                    {isZh ? "任务成功率" : "Task Success"}
                  </th>
                  <th className="py-3 px-3 text-end font-medium whitespace-nowrap">
                    {isZh ? "P95 延迟" : "P95 Latency"}
                  </th>
                  <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                    {isZh ? "支付状态" : "Payment"}
                  </th>
                  <th className="py-3 ps-3 text-end font-medium whitespace-nowrap">
                    {isZh ? "证据卡" : "Evidence"}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)]">
                {[...rankable, ...unrankedInsufficient].map((entry) => {
                  const slug = entry.target.agentSlug;
                  const isExpanded = expandedSlug === slug;
                  const verdict = formatDecisionLabel(entry.procurementDecision, isZh);
                  const failedGates = entry.hardGates.filter((g) => g.critical && !g.passed);

                  return (
                    <React.Fragment key={slug}>
                      <tr
                        onClick={() => setExpandedSlug(isExpanded ? null : slug)}
                        className={`cursor-pointer transition-colors ${
                          isExpanded
                            ? "bg-[var(--bg-subtle)]/75"
                            : "hover:bg-[var(--bg-subtle)]/65"
                        }`}
                      >
                        <td className="py-4 pe-4 align-middle">
                          <div className="font-semibold text-[15px] text-[var(--text-primary)]">
                            {entry.target.agentName}
                          </div>
                          <div className="text-[12px] text-[var(--text-tertiary)]">
                            <span dir="ltr" className="font-mono ltr-isolate">
                              v{entry.target.agentVersion}
                            </span>
                            {" · "}
                            <span>
                              {isZh
                                ? `样本 ${entry.sampling.sampleSize}/${entry.sampling.minRequiredSamples}`
                                : `n=${entry.sampling.sampleSize}/${entry.sampling.minRequiredSamples}`}
                            </span>
                            {failedGates.length > 0 && entry.sampling.sampleSufficient && (
                              <span className="ms-1.5 text-[var(--fail-fg)] font-medium">
                                ·{" "}
                                {isZh
                                  ? `${failedGates.length} 项关键约束失败`
                                  : `${failedGates.length} critical gate(s) failed`}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="py-4 px-3 align-middle whitespace-nowrap">
                          <span
                            className={`inline-flex items-center rounded-full px-2.5 py-1 text-[12px] font-semibold ${verdict.toneClass}`}
                          >
                            {verdict.text}
                          </span>
                        </td>
                        <td
                          dir="ltr"
                          className="py-4 px-3 text-end align-middle font-mono text-[14px] text-[var(--text-primary)] num-tabular ltr-isolate whitespace-nowrap"
                        >
                          {entry.sampling.endpointAvailabilityPct.toFixed(1)}%
                        </td>
                        <td
                          dir="ltr"
                          className="py-4 px-3 text-end align-middle font-mono text-[14px] num-tabular ltr-isolate whitespace-nowrap"
                        >
                          <span
                            className={
                              entry.sampling.taskSuccessRatePct === 100
                                ? "font-semibold text-[var(--pass-fg)]"
                                : "font-semibold text-[var(--fail-fg)]"
                            }
                          >
                            {entry.sampling.taskSuccessRatePct !== null
                              ? `${entry.sampling.taskSuccessRatePct.toFixed(1)}%`
                              : "N/A"}
                          </span>
                          <span className="ms-1 text-[11.5px] text-[var(--text-tertiary)]">
                            ({entry.sampling.successCount}/{entry.sampling.sampleSize})
                          </span>
                        </td>
                        <td
                          dir="ltr"
                          className="py-4 px-3 text-end align-middle font-mono text-[14px] text-[var(--text-primary)] num-tabular ltr-isolate whitespace-nowrap"
                        >
                          {entry.latencySpec.p95Ms}
                          <span className="ms-0.5 text-[11.5px] text-[var(--text-tertiary)]">
                            ms
                          </span>
                        </td>
                        <td className="py-4 px-3 align-middle text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">
                          {formatPaymentStatus(entry.paymentEvidence.status, isZh)}
                        </td>
                        <td className="py-4 ps-3 text-end align-middle whitespace-nowrap">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setExpandedSlug(isExpanded ? null : slug);
                            }}
                            className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[12px] font-medium cursor-pointer transition-colors ${
                              isExpanded
                                ? "border-[var(--text-primary)] bg-[var(--text-primary)] text-[var(--bg-surface)]"
                                : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <span>{isZh ? "证据卡" : "Evidence"}</span>
                            {isExpanded ? (
                              <ChevronUp className="h-3.5 w-3.5" />
                            ) : (
                              <ChevronDown className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </td>
                      </tr>
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {expandedSlug &&
            (() => {
              const selectedCard = poScenario.entries.find(
                (e) => e.target.agentSlug === expandedSlug
              );
              return selectedCard ? (
                <EvidenceCardPanel locale={locale} card={selectedCard} />
              ) : null;
            })()}
        </section>
      ) : (
        <LeaderboardWorkbench locale={locale} messages={messages} agents={agents} />
      )}
    </div>
  );
}

export default ScenarioLeaderboardEntry;
