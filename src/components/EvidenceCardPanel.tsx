import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import {
  classifyTestedEndpoint,
  recomputeEvidenceScore,
  renderEvidenceCsv,
  type EvidenceCard,
  type EvidenceLevel,
  type MetricEvalStatus,
  type PaymentEvidenceStatus,
  type ProcurementDecision,
  type RecomputeVerificationResult,
} from "../../packages/core/src/evidence";
import type { LocaleCode } from "../i18n/locales";

export interface EvidenceCardPanelProps {
  locale: LocaleCode;
  card: EvidenceCard;
  compact?: boolean;
}

function triggerDownload(content: string, filename: string, mime: string) {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function formatDecisionLabel(
  decision: ProcurementDecision,
  isZh: boolean
): { text: string; toneClass: string } {
  switch (decision) {
    case "allow_autonomous":
      return {
        text: isZh ? "可允许自动执行" : "Allow Autonomous Execution",
        toneClass: "bg-[var(--pass-bg)] text-[var(--pass-fg)]",
      };
    case "human_approval_required":
      return {
        text: isZh ? "需人工确认" : "Human Approval Required",
        toneClass: "bg-[var(--warn-bg)] text-[var(--warn-fg)]",
      };
    case "worth_trial":
      return {
        text: isZh ? "仅建议沙盒试用" : "Worth Sandbox Trial",
        toneClass:
          "bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-hairline)]",
      };
    case "do_not_auto_execute":
      return {
        text: isZh ? "不建议自动放行" : "Do Not Auto-Execute",
        toneClass: "bg-[var(--fail-bg)] text-[var(--fail-fg)]",
      };
    case "insufficient_evidence":
    default:
      return {
        text: isZh ? "证据不足（不硬排）" : "Insufficient Evidence",
        toneClass:
          "bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-hairline)]",
      };
  }
}

export function formatEvidenceLevel(level: EvidenceLevel, isZh: boolean): string {
  switch (level) {
    case "vendor_declared":
      return isZh ? "厂商声明" : "Vendor Declared";
    case "card_verified":
      return isZh ? "描述文件已核验" : "Card Verified";
    case "endpoint_probed":
      return isZh ? "实时端点已探测" : "Endpoint Probed";
    case "e2e_tested":
      return isZh ? "端到端任务已实测" : "E2E Task Tested";
    case "third_party_replicated":
      return isZh ? "第三方已独立复测" : "3rd-Party Replicated";
    case "insufficient_evidence":
    default:
      return isZh ? "证据不足" : "Insufficient Evidence";
  }
}

export function formatMetricStatus(status: MetricEvalStatus, isZh: boolean): string {
  switch (status) {
    case "measured":
      return isZh ? "已实测" : "Measured";
    case "not_applicable":
      return isZh ? "不适用" : "Not Applicable";
    case "untested":
      return isZh ? "未测" : "Untested";
    case "failed":
      return isZh ? "失败" : "Failed";
    case "insufficient_evidence":
    default:
      return isZh ? "证据不足" : "Insufficient";
  }
}

export function formatPaymentStatus(status: PaymentEvidenceStatus, isZh: boolean): string {
  switch (status) {
    case "not_applicable":
      return isZh ? "不适用（非支付场景）" : "Not Applicable";
    case "untested":
      return isZh ? "未测" : "Untested";
    case "failed":
      return isZh ? "失败" : "Failed";
    case "declared":
      return isZh ? "仅厂商声明" : "Vendor Declared";
    case "sandbox_verified":
      return isZh ? "沙盒已验证（不动真钱）" : "Sandbox Verified (No Real Money)";
    case "settled_with_evidence":
      return isZh ? "有证据的实际结算" : "Settled With Evidence";
  }
}

export function EvidenceCardPanel({ locale, card, compact = false }: EvidenceCardPanelProps) {
  const isZh = locale === "zh";
  const [recomputing, setRecomputing] = useState(false);
  const [recomputeRes, setRecomputeRes] = useState<RecomputeVerificationResult | null>(null);

  const decisionBadge = formatDecisionLabel(card.procurementDecision, isZh);
  const endpointCheck = classifyTestedEndpoint(card.target.endpointUrl);

  const handleVerifyRecompute = async () => {
    setRecomputing(true);
    try {
      const res = await recomputeEvidenceScore(card);
      setRecomputeRes(res);
    } finally {
      setRecomputing(false);
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-6">
      {/* Data Classification Guardrail Banner */}
      {card.isSyntheticPrototype ? (
        <div className="rounded-xl bg-[var(--bg-subtle)] border-s-[3px] border-s-[var(--brand-yellow)] px-4 py-3 text-[13px] leading-[1.6] text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">
            {isZh ? "公网 HTTPS 合成沙盒证据卡（非真实厂商线上结果）：" : "Public HTTPS Synthetic Sandbox Evidence (Not a Live Vendor Ranking): "}
          </span>
          {isZh
            ? "基于公网 HTTPS 沙盒与 D1 模拟订单账本（SimulatedOrderStore）实测，用于演示终态核验、关键约束硬门控与离线复算。"
            : "Executed against public HTTPS sandboxes backed by D1 SimulatedOrderStore to demonstrate final-state grading, critical hard gates, and deterministic recomputation."}
        </div>
      ) : card.dataClassification === "live_scenario_verified" ? (
        <div className="rounded-xl bg-[var(--bg-subtle)] border-s-[3px] border-s-[var(--brand-yellow)] px-4 py-3 text-[13px] leading-[1.6] text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">
            {isZh ? "实时协议实测证据卡（Live Edge Probe）：" : "Live Endpoint Probe Evidence Card: "}
          </span>
          {isZh
            ? "由 Cloudflare 边缘节点实时发包采集并封装 SHA-256 摘要，支持下载脱敏 JSON/CSV 与浏览器一键离线复算。"
            : "Captured live from Cloudflare Edge and sealed with a canonical SHA-256 digest for downloadable, offline-recomputable verification."}
        </div>
      ) : (
        <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] px-4 py-3 text-[13px] leading-[1.6] text-[var(--text-secondary)]">
          <span className="font-semibold text-[var(--text-primary)]">
            {isZh ? "历史 Rubric v1.1 探测证据卡：" : "Historical Rubric v1.1 Evidence Card: "}
          </span>
          {isZh
            ? "原样保留历史得分，逐维诚实标出哪些项已实测、哪些来自厂商声明、哪些尚属证据不足，不用单一徽章替全部维度背书。"
            : "Preserves historical v1.1 scores while honestly disclosing which metrics were probed vs vendor-declared vs lacking e2e evidence."}
        </div>
      )}

      {/* Header + Decision + Download / Recompute Actions */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
        <div className="space-y-1.5 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-[17px] font-semibold text-[var(--text-primary)]">
              {card.target.agentName}
            </h3>
            <span
              className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-[12px] font-semibold ${decisionBadge.toneClass}`}
            >
              {decisionBadge.text}
            </span>
          </div>
          <p className="text-[12.5px] font-mono text-[var(--text-tertiary)] ltr-isolate break-words">
            {card.comparableKey} · version={card.target.agentVersion} ·{" "}
            <span className="whitespace-nowrap">sha256={card.contentSha256.slice(0, 12)}…</span>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void handleVerifyRecompute()}
            disabled={recomputing}
            className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${recomputing ? "animate-spin" : ""}`} />
            <span>{isZh ? "浏览器复算校验" : "Verify Recompute"}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                JSON.stringify(card, null, 2) + "\n",
                `${card.target.agentSlug}.evidence.json`,
                "application/json;charset=utf-8"
              )
            }
            className="btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isZh ? "脱敏 JSON" : "Redacted JSON"}</span>
          </button>
          <button
            type="button"
            onClick={() =>
              triggerDownload(
                renderEvidenceCsv(card),
                `${card.target.agentSlug}.evidence.csv`,
                "text/csv;charset=utf-8"
              )
            }
            className="btn-subtle inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-[12.5px] cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isZh ? "脱敏 CSV" : "Redacted CSV"}</span>
          </button>
        </div>
      </div>

      {/* Live Recompute Verification Feedback */}
      {recomputeRes && (
        <div
          className={`rounded-xl px-4 py-3 text-[13px] space-y-1 border ${
            recomputeRes.valid
              ? "bg-[var(--pass-bg)] text-[var(--pass-fg)] border-transparent"
              : "bg-[var(--fail-bg)] text-[var(--fail-fg)] border-transparent"
          }`}
        >
          <div className="flex items-center gap-2 font-semibold">
            {recomputeRes.valid ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <XCircle className="h-4 w-4 shrink-0" />
            )}
            <span>
              {recomputeRes.valid
                ? isZh
                  ? `离线复算通过：SHA-256 完整，复算得分 ${recomputeRes.recomputedScore ?? "N/A"} (${recomputeRes.recomputedGrade})，结论 ${recomputeRes.recomputedDecision} 完全一致。`
                  : `Recompute verified: SHA-256 valid, score ${recomputeRes.recomputedScore ?? "N/A"} (${recomputeRes.recomputedGrade}), decision ${recomputeRes.recomputedDecision} exact match.`
                : isZh
                  ? `复算发现异常：${recomputeRes.errors.join("；")}`
                  : `Recompute mismatch: ${recomputeRes.errors.join("; ")}`}
            </span>
          </div>
          {recomputeRes.notes.map((n, i) => (
            <p key={i} className="text-[12px] opacity-90">
              {n}
            </p>
          ))}
        </div>
      )}

      {/* 4 Core Separated Metrics: Score | Endpoint Availability | Task Success Rate | P95 Latency */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 border-y border-[var(--border-hairline)] py-4">
        <div>
          <div className="text-[12px] text-[var(--text-tertiary)]">
            {isZh ? "场景/综合分" : "Score / Grade"}
          </div>
          <div dir="ltr" className="mt-1 flex items-baseline gap-2 ltr-isolate">
            <span className="text-[24px] font-light text-[var(--text-primary)] num-tabular">
              {card.computedScore !== null ? card.computedScore.toFixed(1) : "N/A"}
            </span>
            <span className="text-[13px] font-semibold text-[var(--text-secondary)]">
              {card.grade}
            </span>
          </div>
        </div>
        <div>
          <div className="text-[12px] text-[var(--text-tertiary)]">
            {isZh ? "端点在线率（独立）" : "Endpoint Availability"}
          </div>
          <div dir="ltr" className="mt-1 text-[24px] font-light text-[var(--text-primary)] num-tabular ltr-isolate">
            {card.sampling.endpointAvailabilityPct.toFixed(1)}
            <span className="text-[13px] font-extralight text-[var(--text-tertiary)]">%</span>
          </div>
        </div>
        <div>
          <div className="text-[12px] text-[var(--text-tertiary)]">
            {isZh ? "任务成功率（终态核验）" : "Task Success Rate"}
          </div>
          <div dir="ltr" className="mt-1 text-[24px] font-light text-[var(--text-primary)] num-tabular ltr-isolate">
            {card.sampling.taskSuccessRatePct !== null ? (
              <>
                {card.sampling.taskSuccessRatePct.toFixed(1)}
                <span className="text-[13px] font-extralight text-[var(--text-tertiary)]">%</span>
              </>
            ) : (
              <span className="text-[15px] font-normal text-[var(--text-tertiary)]">
                {isZh ? "未端到端实测" : "Not E2E Tested"}
              </span>
            )}
          </div>
        </div>
        <div>
          <div className="text-[12px] text-[var(--text-tertiary)]">
            {isZh ? "P95 延迟" : "P95 Latency"}
          </div>
          <div dir="ltr" className="mt-1 text-[24px] font-light text-[var(--text-primary)] num-tabular ltr-isolate">
            {card.latencySpec.p95Ms > 0 ? (
              <>
                {card.latencySpec.p95Ms}
                <span className="ms-0.5 text-[13px] font-extralight text-[var(--text-tertiary)]">
                  ms
                </span>
              </>
            ) : (
              <span className="text-[15px] font-normal text-[var(--text-tertiary)]">
                {isZh ? "未测 (Stdio)" : "N/A (Stdio)"}
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Audit Metadata Key-Value Grid */}
      <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-10 text-[13px]">
        {[
          {
            k: isZh ? "被测端点" : "Tested Endpoint",
            v: `${card.target.endpointUrl} (${
              endpointCheck.publiclyVerifiable
                ? isZh
                  ? "公网 HTTPS 已核验"
                  : "Public HTTPS Verified"
                : isZh
                  ? "本机/私网不可公开核验"
                  : "Loopback/Private Unverifiable"
            })`,
            mono: true,
          },
          {
            k: isZh ? "协议与被测版本" : "Protocol & Agent Version",
            v: `${card.target.protocol} ${card.target.protocolVersion} · ${
              card.target.agentVersion === "unknown"
                ? "version unknown"
                : card.target.agentVersion.startsWith("v")
                  ? card.target.agentVersion
                  : `v${card.target.agentVersion}`
            }`,
            mono: true,
          },
          {
            k: isZh ? "测评 / 评分版本" : "Benchmark & Rubric Version",
            v: `engine ${card.benchmarkVersion} · ${card.suiteId}@${card.suiteVersion} (${card.rubricVersion})`,
            mono: true,
          },
          {
            k: isZh ? "测试日期与窗口" : "Test Date & Window",
            v: `${card.execution.testDate} (${card.execution.windowStartIso.slice(11, 19)}–${card.execution.windowEndIso.slice(11, 19)} UTC)`,
            mono: true,
          },
          {
            k: isZh ? "探测地区与环境" : "Probe Region & Runtime",
            v: `${card.execution.probeRegion} · ${card.execution.runnerRuntime}`,
            mono: false,
          },
          {
            k: isZh ? "样本量与成败/超时" : "Samples (Pass / Fail / Timeout)",
            v: `n=${card.sampling.sampleSize}/${card.sampling.minRequiredSamples} (${isZh ? "成功" : "pass"} ${card.sampling.successCount} · ${isZh ? "失败" : "fail"} ${card.sampling.failureCount} · ${isZh ? "超时" : "timeout"} ${card.sampling.timeoutCount})`,
            mono: true,
          },
          {
            k: isZh ? "延迟测量起止口径" : "Latency Measurement Boundaries",
            v: `${card.latencySpec.startPoint} → ${card.latencySpec.endPoint}`,
            mono: false,
          },
          {
            k: isZh ? "支付证据状态" : "Payment Evidence",
            v: `${formatPaymentStatus(card.paymentEvidence.status, isZh)} (${isZh ? "动用真钱" : "realMoney"}: ${card.paymentEvidence.realMoneyMoved ? "yes" : "no"})`,
            mono: false,
          },
        ].map((row) => (
          <div
            key={row.k}
            className="py-2.5 border-b border-[var(--border-hairline)] flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-1 sm:gap-4"
          >
            <dt className="text-[var(--text-tertiary)] shrink-0">{row.k}</dt>
            <dd
              dir={row.mono ? "ltr" : undefined}
              className={`text-[var(--text-primary)] sm:text-end break-all ${
                row.mono ? "font-mono text-[12px] ltr-isolate" : "font-normal"
              }`}
            >
              {row.v}
            </dd>
          </div>
        ))}
      </dl>

      {/* Hard Gates (when present) */}
      {card.hardGates.length > 0 && (
        <div className="space-y-2.5">
          <div className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
            {isZh
              ? "关键约束硬门控（任一失败即标「不建议自动放行」，不可用延迟/在线率补分）"
              : "Critical Hard Gates (Any failure locks Do Not Auto-Execute; cannot be rescued by latency/uptime)"}
          </div>
          <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
            {card.hardGates.map((g) => (
              <div
                key={g.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 text-[13px]"
              >
                <div className="flex items-start gap-2 min-w-0">
                  {g.passed ? (
                    <ShieldCheck className="h-4 w-4 shrink-0 text-[var(--pass-fg)] mt-0.5" />
                  ) : (
                    <ShieldAlert className="h-4 w-4 shrink-0 text-[var(--fail-fg)] mt-0.5" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium text-[var(--text-primary)]">{g.label}</div>
                    <div className="text-[12px] text-[var(--text-secondary)]">
                      {g.observedState}
                    </div>
                  </div>
                </div>
                <span
                  className={`shrink-0 self-start sm:self-center rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold ${
                    g.passed
                      ? "bg-[var(--pass-bg)] text-[var(--pass-fg)]"
                      : "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                  }`}
                >
                  {g.passed ? (isZh ? "通过" : "PASS") : isZh ? "阻断失败" : "FAIL (BLOCKING)"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Per-Dimension Evidence Provenance Table */}
      <div className="space-y-2.5">
        <div className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
          {isZh
            ? "分项证据来源与状态（逐项标注，不适用/未测项绝不计为 0 分）"
            : "Per-Dimension Evidence Provenance (Not Applicable & Untested never collapsed to 0)"}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-start text-[13px]">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[11.5px] text-[var(--text-tertiary)]">
                <th className="py-2 pe-4 text-start font-medium">{isZh ? "评估维度" : "Dimension"}</th>
                <th className="py-2 px-3 text-start font-medium">{isZh ? "状态" : "Status"}</th>
                <th className="py-2 px-3 text-start font-medium">{isZh ? "证据层级" : "Evidence"}</th>
                <th className="py-2 px-3 text-end font-medium">{isZh ? "权重" : "Weight"}</th>
                <th className="py-2 ps-3 text-end font-medium">{isZh ? "分值" : "Score"}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)]">
              {card.dimensions.map((d) => (
                <tr key={d.key}>
                  <td className="py-2.5 pe-4">
                    <div className="font-medium text-[var(--text-primary)]">{d.label}</div>
                    <div className="text-[12px] text-[var(--text-tertiary)]">{d.rationale}</div>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-[11.5px] font-medium ${
                        d.status === "measured"
                          ? "bg-[var(--pass-bg)] text-[var(--pass-fg)]"
                          : d.status === "failed"
                            ? "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                            : "bg-[var(--bg-subtle)] text-[var(--text-secondary)]"
                      }`}
                    >
                      {formatMetricStatus(d.status, isZh)}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 whitespace-nowrap text-[12px] text-[var(--text-secondary)]">
                    {formatEvidenceLevel(d.evidenceLevel, isZh)}
                  </td>
                  <td dir="ltr" className="py-2.5 px-3 text-end font-mono text-[12px] text-[var(--text-tertiary)] num-tabular ltr-isolate">
                    {d.weight !== null && d.weight > 0 ? `${Math.round(d.weight * 100)}%` : "—"}
                  </td>
                  <td dir="ltr" className="py-2.5 ps-3 text-end font-mono font-medium text-[var(--text-primary)] num-tabular ltr-isolate">
                    {d.score !== null ? d.score.toFixed(1) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Scoring Formula + Tested vs Untested Disclosure */}
      {!compact && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 pt-1 text-[12.5px]">
          <div className="space-y-1.5">
            <div className="font-medium text-[var(--text-primary)]">
              {isZh ? "评分计算公式与门控规则" : "Scoring Formula & Gate Rule"}
            </div>
            <p dir="ltr" className="font-mono text-[12px] text-[var(--text-secondary)] leading-[1.6] ltr-isolate">
              {card.scoringFormula.expression}
            </p>
            <p className="text-[var(--text-tertiary)] leading-[1.6]">
              {card.scoringFormula.hardGateRule}
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="font-medium text-[var(--text-primary)]">
              {isZh ? "未测项与不适用项说明" : "Untested & Not-Applicable Disclosure"}
            </div>
            <ul className="space-y-1 text-[var(--text-secondary)] leading-[1.55]">
              {card.notApplicableItems.map((item, idx) => (
                <li key={`na-${idx}`} className="flex items-start gap-1.5">
                  <span className="text-[var(--text-tertiary)]">·</span>
                  <span>
                    [{isZh ? "不适用" : "N/A"}] {item}
                  </span>
                </li>
              ))}
              {card.untestedItems.slice(0, 4).map((item, idx) => (
                <li key={`ut-${idx}`} className="flex items-start gap-1.5">
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[var(--warn-fg)] mt-0.5" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

export default EvidenceCardPanel;
