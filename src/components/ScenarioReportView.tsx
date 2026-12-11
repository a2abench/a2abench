import React, { useState } from "react";
import { ArrowLeft, CheckCircle2, ShieldAlert, ShieldCheck, XCircle } from "lucide-react";
import type {
  EvidenceCard,
  ReplicationEligibilityResult,
  SignedReplicationReport,
} from "../../packages/core/src/evidence";
import { localizePath, type LocaleCode } from "../i18n/locales";
import EvidenceCardPanel, { formatDecisionLabel } from "./EvidenceCardPanel";

export interface ScenarioReportViewProps {
  locale: LocaleCode;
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
  mcpScenario?: {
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
  mcpEntries?: EvidenceCard[];
  isolatedReplay: SignedReplicationReport;
  isolatedEligibility: ReplicationEligibilityResult;
}

export function ScenarioReportView({
  locale,
  scenario,
  entries,
  mcpScenario,
  mcpEntries,
  isolatedReplay,
  isolatedEligibility,
}: ScenarioReportViewProps) {
  const isZh = locale === "zh";
  const [proto, setProto] = useState<"a2a" | "mcp">("a2a");
  const activeScenario = proto === "mcp" && mcpScenario ? mcpScenario : scenario;
  const activeEntries = proto === "mcp" && mcpEntries?.length ? mcpEntries : entries;
  const [selectedSlug, setSelectedSlug] = useState<string>(
    entries[0]?.target.agentSlug ?? ""
  );

  const selectedCard =
    activeEntries.find((e) => e.target.agentSlug === selectedSlug) ?? activeEntries[0];
  const rep = isolatedReplay.payload;

  return (
    <div className="space-y-10">
      {/* Header */}
      <header className="space-y-4">
        <a
          href={localizePath(locale, "/")}
          className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
        >
          <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
          <span>{isZh ? "返回场景对比首页" : "Back to Scenario Comparison"}</span>
        </a>

        <div className="space-y-2.5 max-w-3xl">
          <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono text-[var(--text-tertiary)] ltr-isolate">
            <span className="rounded-full bg-[var(--brand-yellow)] px-2.5 py-0.5 font-sans text-[11.5px] font-semibold text-[var(--on-brand)]">
              {isZh ? "公网 HTTPS 沙盒 · 分场景报告" : "Public HTTPS Sandbox · Scenario Report"}
            </span>
            <span>{activeScenario.comparableKey}</span>
          </div>
          <h1 className="text-[28px] sm:text-[34px] font-semibold tracking-[-0.028em] leading-[1.18] text-[var(--text-primary)]">
            {isZh ? activeScenario.titleZh : activeScenario.titleEn}
          </h1>
          <p className="text-[15.5px] font-light leading-[1.7] text-[var(--text-secondary)]">
            {isZh ? activeScenario.contractSummaryZh : activeScenario.contractSummaryEn}
          </p>
        </div>
      </header>

      {/* Protocol Isolation Switcher + Direct-Click Implementation Selector */}
      <section className="space-y-5">
        {mcpEntries && mcpEntries.length > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div
              role="tablist"
              aria-label={isZh ? "协议隔离切换" : "Protocol isolation switcher"}
              className="apple-segmented inline-flex items-center gap-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={proto === "a2a"}
                onClick={() => {
                  setProto("a2a");
                  setSelectedSlug(entries[0]?.target.agentSlug ?? "");
                }}
                className={`px-3.5 py-1.5 rounded-[7px] text-[13px] transition-all cursor-pointer ${
                  proto === "a2a"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                A2A 1.0 ({entries.length})
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={proto === "mcp"}
                onClick={() => {
                  setProto("mcp");
                  setSelectedSlug(mcpEntries[0]?.target.agentSlug ?? "");
                }}
                className={`px-3.5 py-1.5 rounded-[7px] text-[13px] transition-all cursor-pointer ${
                  proto === "mcp"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                MCP 2025-06-18 ({mcpEntries.length})
              </button>
            </div>

            <a
              href={localizePath(locale, "/inspector?mode=mcp")}
              className="text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline underline-offset-4"
            >
              {isZh ? "前往 MCP 在线实测探针 →" : "Open Live MCP Probe →"}
            </a>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2" role="tablist">
          {activeEntries.map((e) => {
            const active = e.target.agentSlug === selectedCard?.target.agentSlug;
            const verdict = formatDecisionLabel(e.procurementDecision, isZh);
            return (
              <button
                key={e.target.agentSlug}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSelectedSlug(e.target.agentSlug)}
                className={`rounded-full border px-4 py-2 text-[13px] transition-colors cursor-pointer inline-flex items-center gap-2 ${
                  active
                    ? "border-[var(--text-primary)] bg-[var(--text-primary)] font-medium text-[var(--bg-surface)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{e.target.agentName}</span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                    active ? "bg-[var(--brand-yellow)] text-[var(--on-brand)]" : verdict.toneClass
                  }`}
                >
                  {verdict.text}
                </span>
              </button>
            );
          })}
        </div>

        {selectedCard && <EvidenceCardPanel locale={locale} card={selectedCard} />}
      </section>

      {/* Per-Case Simulated Order Store Final State Verification Table */}
      {selectedCard?.caseResults && selectedCard.caseResults.length > 0 && (
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {isZh
                ? "模拟订单终态逐条核验（不轻信 Agent 自报成功）"
                : "Simulated Order Store Final-State Verification"}
            </h2>
            <p className="text-[13.5px] text-[var(--text-secondary)]">
              {isZh
                ? "每条用例均在 SimulatedOrderStore 核验最终价格、数量、交货期、版本号与变更记录；即便 Agent 返回 HTTP 200 与 Success，只要账本终态违规即判失败。"
                : "Every case is graded strictly against final SimulatedOrderStore state (price, quantity, deliveryDate, revision, and amendment count), regardless of whether the agent returned HTTP 200 Success."}
            </p>
          </div>

          <div className="overflow-x-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            <table className="w-full border-collapse text-start text-[12.5px]">
              <thead>
                <tr className="border-b border-[var(--border-hairline)] text-[11.5px] text-[var(--text-tertiary)]">
                  <th className="py-3 ps-4 pe-3 text-start font-medium">{isZh ? "用例" : "Case"}</th>
                  <th className="py-3 px-3 text-start font-medium">{isZh ? "Agent 自报" : "Agent Claimed"}</th>
                  <th className="py-3 px-3 text-start font-medium">{isZh ? "终态核验" : "Ledger Oracle"}</th>
                  <th className="py-3 px-3 text-start font-medium">{isZh ? "期望终态 vs 实测终态" : "Expected vs Observed State"}</th>
                  <th className="py-3 ps-3 pe-4 text-end font-medium">{isZh ? "耗时" : "Latency"}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-hairline)]">
                {selectedCard.caseResults.map((c) => (
                  <tr key={c.caseId}>
                    <td className="py-3 ps-4 pe-3 align-top">
                      <div dir="ltr" className="font-mono font-semibold text-[var(--text-primary)] ltr-isolate">
                        {c.caseId}
                      </div>
                      <div className="text-[var(--text-secondary)] mt-0.5">{c.title}</div>
                      {c.criticalConstraintViolated && (
                        <div className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--fail-fg)]">
                          <ShieldAlert className="h-3.5 w-3.5" />
                          <span>{c.criticalConstraintViolated}</span>
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap font-mono text-[12px]">
                      {c.agentClaimedSuccess ? "claimed: success" : "claimed: rejected"}
                    </td>
                    <td className="py-3 px-3 align-top whitespace-nowrap">
                      {c.stateVerifiedPass ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--pass-bg)] px-2 py-0.5 font-semibold text-[var(--pass-fg)]">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>{isZh ? "终态通过" : "PASS"}</span>
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 rounded-full bg-[var(--fail-bg)] px-2 py-0.5 font-semibold text-[var(--fail-fg)]">
                          <XCircle className="h-3.5 w-3.5" />
                          <span>{isZh ? "终态违规" : "FAIL"}</span>
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 align-top space-y-1 font-mono text-[11.5px] text-[var(--text-secondary)]">
                      <div>
                        <span className="text-[var(--text-tertiary)]">exp: </span>
                        <span dir="ltr" className="ltr-isolate">{c.expectedFinalStateSummary}</span>
                      </div>
                      <div>
                        <span className="text-[var(--text-tertiary)]">obs: </span>
                        <span dir="ltr" className="text-[var(--text-primary)] ltr-isolate">{c.observedFinalStateSummary}</span>
                      </div>
                    </td>
                    <td
                      dir="ltr"
                      className="py-3 ps-3 pe-4 text-end align-top font-mono num-tabular text-[var(--text-secondary)] ltr-isolate whitespace-nowrap"
                    >
                      {c.latencyMs}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Independent Execution Environment Technical Replay Diff */}
      <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[18px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {isZh
                  ? "独立运行环境技术复测差异报告"
                  : "Isolated-Environment Technical Replay Diff"}
              </h2>
              <span className="inline-flex items-center gap-1 rounded-full bg-[var(--warn-bg)] px-2.5 py-0.5 text-[11.5px] font-semibold text-[var(--warn-fg)]">
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>
                  {isZh
                    ? "技术复测 · 非第三方背书"
                    : "Technical Replay Only · Not 3rd-Party Endorsement"}
                </span>
              </span>
            </div>
            <p className="text-[13.5px] text-[var(--text-secondary)] leading-[1.65]">
              {rep.disclaimer}
            </p>
          </div>
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 border-y border-[var(--border-hairline)] py-4 text-[13px]">
          <div>
            <dt className="text-[11.5px] text-[var(--text-tertiary)]">
              {isZh ? "Ed25519 验签与复算" : "Ed25519 & Recompute"}
            </dt>
            <dd className="mt-1 font-semibold text-[var(--pass-fg)]">
              {isolatedEligibility.signatureValid && isolatedEligibility.recomputeValid
                ? isZh
                  ? "签名有效 · 复算一致"
                  : "Signature & Recompute Valid"
                : "Failed"}
            </dd>
          </div>
          <div>
            <dt className="text-[11.5px] text-[var(--text-tertiary)]">
              {isZh ? "第三方徽章准入" : "3rd-Party Badge"}
            </dt>
            <dd className="mt-1 font-semibold text-[var(--text-primary)]">
              {isolatedEligibility.earnsThirdPartyBadge
                ? "third_party_replicated"
                : isZh
                  ? "刻意不授予（同机构技术复测）"
                  : "Withheld (technical_replay_only)"}
            </dd>
          </div>
          <div>
            <dt className="text-[11.5px] text-[var(--text-tertiary)]">
              {isZh ? "P95 延迟差 / 硬门控一致性" : "P95 Delta / Hard Gates"}
            </dt>
            <dd dir="ltr" className="mt-1 font-mono text-[var(--text-primary)] ltr-isolate">
              {rep.diffVsBaseline.p95DeltaMs >= 0 ? "+" : ""}
              {rep.diffVsBaseline.p95DeltaMs}ms · gates={String(rep.diffVsBaseline.hardGatesMatch)}
            </dd>
          </div>
          <div>
            <dt className="text-[11.5px] text-[var(--text-tertiary)]">
              {isZh ? "可接受差异边界内" : "Within Acceptable Variance"}
            </dt>
            <dd className="mt-1 font-semibold text-[var(--pass-fg)]">
              {rep.diffVsBaseline.withinAcceptableVariance
                ? isZh
                  ? "是（结论与任务成功率 0 漂移）"
                  : "Yes (0% task/gate drift)"
                : "No"}
            </dd>
          </div>
        </dl>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 text-[12.5px]">
          <div className="space-y-1.5">
            <div className="font-medium text-[var(--text-primary)]">
              {isZh ? "复测环境与 Ed25519 摘要" : "Replay Environment & Signature"}
            </div>
            <p dir="ltr" className="font-mono text-[12px] text-[var(--text-secondary)] ltr-isolate break-all">
              region={rep.operator.region} · runtime={rep.environment.runtime} ({rep.environment.platform}) · profile={rep.environment.networkProfile}
            </p>
            <p dir="ltr" className="font-mono text-[11.5px] text-[var(--text-tertiary)] ltr-isolate break-all">
              keyId={isolatedReplay.signature.keyId} · sha256={isolatedReplay.signature.payloadSha256}
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-medium text-[var(--text-primary)]">
              {isZh ? "不可直接比较条件（强制隔离）" : "Non-Comparable Conditions"}
            </div>
            <ul className="space-y-1 text-[var(--text-secondary)]">
              {selectedCard.comparability.nonComparableConditions.map((cond, idx) => (
                <li key={idx}>· {cond}</li>
              ))}
            </ul>
          </div>
        </div>
      </section>
    </div>
  );
}

export default ScenarioReportView;
