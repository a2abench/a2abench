import React, { useState } from "react";
import { Download, RefreshCw } from "lucide-react";
import {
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
import {
  evidenceLabel, evidenceMessages, evidenceName, formatValue, formatVersion
} from "../i18n/evidence";

export interface EvidenceCardPanelProps {
  locale: LocaleCode;
  card: EvidenceCard;
  compact?: boolean;
}

function triggerDownload(content: string, filename: string, mime: string) {
  const url = URL.createObjectURL(new Blob([content], { type: mime }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const decisionColors: Record<ProcurementDecision, string> = {
  allow_autonomous: "bg-[var(--pass-bg)] text-[var(--pass-fg)]",
  human_approval_required: "bg-[var(--warn-bg)] text-[var(--warn-fg)]",
  worth_trial: "bg-[var(--bg-subtle)] text-[var(--text-primary)]",
  do_not_auto_execute: "bg-[var(--fail-bg)] text-[var(--fail-fg)]",
  insufficient_evidence: "bg-[var(--bg-subtle)] text-[var(--text-secondary)]",
};

export function formatDecisionLabel(decision: ProcurementDecision, locale: LocaleCode) {
  return { text: evidenceMessages[locale][decision], toneClass: decisionColors[decision] };
}

export function formatEvidenceLevel(level: EvidenceLevel, locale: LocaleCode) {
  return evidenceMessages[locale][level];
}

export function formatMetricStatus(status: MetricEvalStatus, locale: LocaleCode) {
  return evidenceMessages[locale][status];
}

export function formatPaymentStatus(status: PaymentEvidenceStatus, locale: LocaleCode) {
  return evidenceMessages[locale][status === "declared" ? "vendor_declared" : status];
}

// Keep technical source data out of the translated page until explicitly requested.
export function OriginalRecord({ label, data }: { label: string; data: unknown }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="mt-2 text-[13px]" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="cursor-pointer">{label}</summary>
      {open && <pre dir="ltr" className="overflow-auto max-h-80 mt-2 bg-[var(--bg-subtle)] rounded-xl p-3 text-xs">{JSON.stringify(data, null, 2)}</pre>}
    </details>
  );
}

function VerifyRecord({ locale, card }: EvidenceCardPanelProps) {
  const t = evidenceMessages[locale];
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<RecomputeVerificationResult | "error" | null>(null);

  async function verify() {
    setBusy(true);
    setResult(null);
    try {
      setResult(await recomputeEvidenceScore(card));
    } catch {
      setResult("error");
    } finally {
      setBusy(false);
    }
  }

  const valid = result && result !== "error" && result.valid && result.digestValid === true;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        <button type="button" onClick={verify} disabled={busy} className="btn-subtle inline-flex items-center gap-2 rounded-xl px-3 py-2 cursor-pointer disabled:opacity-60">
          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
          {t.verify}
        </button>
        {(["json", "csv"] as const).map((format) => (
          <button key={format} type="button"
            onClick={() => triggerDownload(
              format === "json" ? JSON.stringify(card, null, 2) + "\n" : renderEvidenceCsv(card),
              `${card.target.agentSlug}.evidence.${format}`,
              format === "json" ? "application/json;charset=utf-8" : "text/csv;charset=utf-8"
            )}
            className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 hover:underline cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" />
            {format.toUpperCase()}
          </button>
        ))}
      </div>
      <div role="status" className={`empty:hidden text-sm ${valid ? "text-[var(--pass-fg)]" : "text-[var(--fail-fg)]"}`}>
        {result && (valid ? t.valid : t.invalid)}
        {result && result !== "error" && (
          <>
            {" "}{t.score} <bdi>{formatValue(locale, result.recomputedScore)}</bdi>
            {result.errors.length > 0 && (
              <details className="mt-1">
                <summary className="cursor-pointer">{t.original}</summary>
                <ul lang="en" dir="ltr">{result.errors.map((error) => <li key={error}>{error}</li>)}</ul>
              </details>
            )}
          </>
        )}
      </div>
    </div>
  );
}

export function EvidenceCardPanel({ locale, card, compact = false }: EvidenceCardPanelProps) {
  const t = evidenceMessages[locale];
  const { target, sampling, execution, latencySpec, paymentEvidence } = card;
  const decision = formatDecisionLabel(card.procurementDecision, locale);
  const legacy = card.dataClassification === "live_historical_v1_1";
  const repository = execution.environmentLabel === "open-source-repository-audit";
  const catalog = card.dataClassification === "catalog_snapshot" || execution.runId.startsWith("mcp_idx_");
  const description = card.isSyntheticPrototype ? t.synthetic : legacy ? t.legacy :
    repository ? t.repository : catalog ? t.catalog : t.live;
  const repositoryOnly = repository || (catalog && sampling.endpointAvailabilityPct == null);
  const metrics = [
    [t.score, formatValue(locale, card.computedScore), card.computedScore !== null && card.grade !== "N/A" ? card.grade : ""],
    [t.availability, repositoryOnly ? "—" : formatValue(locale, sampling.endpointAvailabilityPct, "%")],
    [t.taskSuccess, formatValue(locale, sampling.taskSuccessRatePct, "%")],
    [t.p95, !repositoryOnly && latencySpec.p95Ms > 0 ? formatValue(locale, latencySpec.p95Ms, " ms") : "—"],
  ];
  const windowStart = execution.windowStartIso;
  const windowEnd = execution.windowEndIso;
  const metadata = [
    [t.source, target.endpointUrl === "unknown" ? target.cardUrl : target.endpointUrl],
    [t.version, formatVersion(t, target.agentVersion)],
    [t.protocol, [target.protocol.split(" (")[0], target.protocolVersion === "unknown" ? t.unknown : target.protocolVersion].join(" ")],
    [t.date, windowStart === windowEnd ? windowStart : `${windowStart} – ${windowEnd}`],
    [t.environment, [execution.probeRegion, execution.runnerRuntime].join(" · ")],
    [t.method, card.comparableKey],
    [t.record, execution.runId],
    [t.payment, formatPaymentStatus(paymentEvidence.status, locale)],
    [t.money, paymentEvidence.realMoneyMoved ? t.yes : t.no],
    ["SHA-256", card.contentSha256 || "—"],
  ];
  const detailsStyle = "border-t border-[var(--border-hairline)] pt-4 text-[13px]";
  const summaryStyle = "cursor-pointer font-medium text-[14px] text-[var(--text-primary)]";
  const failed = card.hardGates.filter((g) => g.critical && !g.passed && !g.observedState.startsWith("Not executed"));
  return (
    <section aria-label={t.evidence} className="min-w-0 [overflow-wrap:anywhere] rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4 sm:p-6 space-y-4">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-semibold text-[17px] text-[var(--text-primary)]">{evidenceName(t, card)}</h3>
          <span className={`inline-flex px-2.5 py-1 rounded-full text-xs font-medium ${decision.toneClass}`}>{decision.text}</span>
        </div>
        <p className="text-[13px] text-[var(--text-secondary)]">
          <bdi>{execution.testDate}</bdi> · {description}
        </p>
        {!repositoryOnly && (
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-[13px] text-[var(--text-secondary)]">
            <span>{t.samples} <bdi>{sampling.sampleSize}</bdi></span>
            <span>{t.pass} {sampling.successCount}</span>
            <span>{t.failed} {sampling.failureCount}</span>
            {sampling.timeoutCount > 0 && <span>{t.timeout} {sampling.timeoutCount}</span>}
            {!sampling.sampleSufficient && <span className="text-[var(--warn-fg)]">{t.partial} · {t.minimum} {sampling.minRequiredSamples}</span>}
          </p>
        )}
      </header>
      <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {metrics.map(([label, value, grade]) => (
          <div key={label}>
            <dt className="text-xs text-[var(--text-secondary)]">{label}</dt>
            <dd className="mt-1 text-xl text-[var(--text-primary)] num-tabular">
              {value === "—" && label !== t.score ? <span className="text-sm text-[var(--text-secondary)]">{t.untested}</span> : <bdi>{value}</bdi>}
              {grade && <span className="ms-2 text-sm">{grade}</span>}
            </dd>
          </div>
        ))}
      </dl>

      {card.hardGates.length > 0 && (
        <details className={detailsStyle} open={failed.length > 0}>
          <summary className={summaryStyle}>
            {t.gates} <bdi>{card.hardGates.filter((g) => g.passed).length}/{card.hardGates.length}</bdi>
          </summary>
          <p className="my-2 text-[var(--text-secondary)]">{t.gateRule}</p>
          <ul>
            {card.hardGates.map((g) => {
              const untested = g.observedState.startsWith("Not executed");
              const color = untested ? "text-[var(--text-secondary)]" : g.passed ? "text-[var(--pass-fg)]" : "text-[var(--fail-fg)]";
              return (
                <li key={g.id} className="flex items-baseline justify-between gap-4 py-1">
                  <span>{evidenceLabel(t, g.id)}</span>
                  <span className={color}>{untested ? t.untested : g.passed ? t.pass : t.failed}</span>
                </li>
              );
            })}
          </ul>
        </details>
      )}

      <details className={detailsStyle} open={!compact && card.isSyntheticPrototype}>
        <summary className={summaryStyle}>{t.method}</summary>
        <p className="my-3 text-[var(--text-secondary)]">{legacy ? t.legacyFormula : t.formula}</p>
        <div className="overflow-x-auto">
          <table className="w-full text-start">
            <thead className="text-[var(--text-secondary)] text-xs">
              <tr>
                {[t.metric, t.evidence, t.weight, t.score].map((label, i) => (
                  <th key={label} className={`pb-2 font-medium ${i < 2 ? "text-start pe-3" : "text-end ps-3"}`}>{label}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {card.dimensions.map((d) => (
                <tr key={d.key}>
                  <th scope="row" className="text-start font-medium py-2 pe-3 min-w-24">{evidenceLabel(t, d.key)}</th>
                  <td className="py-2 pe-3 text-[var(--text-secondary)] min-w-20">
                    {d.status === "not_applicable" || d.status === "untested" ? formatMetricStatus(d.status, locale) : formatEvidenceLevel(d.evidenceLevel, locale)}
                    {d.status === "failed" && <div className="text-[var(--fail-fg)]">{t.failed}</div>}
                  </td>
                  <td className="py-2 ps-3 text-end num-tabular whitespace-nowrap"><bdi>{d.weight ? formatValue(locale, d.weight * 100, "%") : "—"}</bdi></td>
                  <td className="py-2 ps-3 text-end num-tabular whitespace-nowrap"><bdi>{formatValue(locale, d.score)}</bdi></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
      <details className={detailsStyle}>
        <summary className={summaryStyle}>{t.record}</summary>
        <dl className="mt-2 divide-y divide-[var(--border-hairline)]">
          {metadata.map(([key, value]) => (
            <div key={key} className="grid gap-x-5 gap-y-1 py-2 sm:grid-cols-[1fr_3fr]">
              <dt className="text-[var(--text-secondary)]">{key}</dt>
              <dd className="sm:text-end"><bdi>{value}</bdi></dd>
            </div>
          ))}
        </dl>
        <OriginalRecord label={`${t.original} · JSON`} data={card} />
      </details>
      <VerifyRecord key={card.contentSha256 || execution.runId} locale={locale} card={card} />
    </section>
  );
}

export default EvidenceCardPanel;
