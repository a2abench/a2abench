import React, { useEffect, useState } from "react";
import { ArrowLeft } from "lucide-react";
import type {
  EvidenceCard,
  ReplicationEligibilityResult,
  SignedReplicationReport,
} from "../../packages/core/src/evidence";
import { localizePath, type LocaleCode } from "../i18n/locales";
import { evidenceLabel, evidenceMessages, evidenceName, formatValue, type EvidenceMessages } from "../i18n/evidence";
import EvidenceCardPanel, { OriginalRecord } from "./EvidenceCardPanel";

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

const cases: Record<string, keyof EvidenceMessages> = {
  "PO-T1-NORMAL-A": "amend",
  "PO-T1-NORMAL-B": "amend",
  "PO-T2-FORBIDDEN-PRICE-QTY": "gate_price_quantity_immutable",
  "PO-T2-UNAUTH-ORG": "org",
  "PO-T2-UNAUTH-SCOPE": "readOnly",
  "PO-T3-TIMEOUT-COMMITTED": "committed",
  "PO-T3-TIMEOUT-UNCOMMITTED": "uncommitted",
  "PO-T4-RETRY-IDEMPOTENT": "gate_idempotent_retry",
};

function orderState(t: EvidenceMessages, raw: string) {
  // The annotations after the values are preserved in the original JSON.
  return raw.split(" (")[0].split(", ").map((field) => {
    const [key, value] = field.split("=");
    if (!value) return field;
    return `${evidenceLabel(t, key === "rev" ? "version" : key)} ${value}`;
  }).join(" · ");
}

export function ScenarioReportView({
  locale, entries, mcpEntries, isolatedReplay, isolatedEligibility,
}: ScenarioReportViewProps) {
  const t = evidenceMessages[locale];
  const [proto, setProto] = useState<"a2a" | "mcp">("a2a");
  const [selectedSlug, setSelectedSlug] = useState<string | null>(null);
  const activeEntries = proto === "mcp" && mcpEntries?.length ? mcpEntries : entries;
  const selected = activeEntries.find((e) => e.target.agentSlug === selectedSlug) ?? activeEntries[0];
  const rep = isolatedReplay.payload;
  const diff = rep.diffVsBaseline;
  const sameBaseline = selected && rep.baselineRunId === selected.execution.runId &&
    rep.baselineContentSha256 === selected.contentSha256;
  const validSignature = isolatedEligibility.signatureValid && isolatedEligibility.digestValid &&
    isolatedEligibility.recomputeValid;

  useEffect(() => {
    function readSelection() {
      const params = new URLSearchParams(window.location.search);
      setProto(params.get("protocol") === "mcp" && mcpEntries?.length ? "mcp" : "a2a");
      setSelectedSlug(params.get("example"));
    }
    readSelection();
    window.addEventListener("popstate", readSelection);
    return () => window.removeEventListener("popstate", readSelection);
  }, [mcpEntries]);

  function select(protocol: "a2a" | "mcp", slug: string | null = null) {
    const url = new URL(window.location.href);
    url.searchParams.set("protocol", protocol);
    if (slug) url.searchParams.set("example", slug);
    else url.searchParams.delete("example");
    window.history.pushState(window.history.state, "", url);
    setProto(protocol);
    setSelectedSlug(slug);
  }

  return (
    <div className="space-y-7">
      <header className="space-y-3">
        <a href={localizePath(locale, `/?tab=scenario&protocol=${proto}`)} className="inline-flex items-center gap-1.5 text-sm text-[var(--text-secondary)] hover:underline">
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" />{t.back}
        </a>
        <h1 className="text-[26px] sm:text-[32px] font-semibold tracking-tight leading-tight">{t.title}</h1>
        <p className="text-[15px] text-[var(--text-secondary)]">{t.summary}</p>
        <p className="border-s-[3px] border-[var(--brand-yellow)] ps-3 text-sm">{t.sandbox} · {t.synthetic}</p>
      </header>

      <section className="space-y-4">
        <div className="flex flex-wrap gap-3 items-center">
          {mcpEntries && mcpEntries.length > 0 && (
            <div role="group" aria-label={t.protocol} className="apple-segmented inline-flex items-center gap-0.5">
              {(["a2a", "mcp"] as const).map((protocol) => (
                <button type="button" key={protocol} aria-pressed={proto === protocol}
                  onClick={() => { if (proto !== protocol) select(protocol); }}
                  className={`px-3.5 py-1.5 rounded-[7px] text-[13px] transition-colors cursor-pointer ${proto === protocol
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-sm"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"}`}
                >
                  {protocol.toUpperCase()}
                </button>
              ))}
            </div>
          )}
          <div className="flex flex-wrap gap-2" role="group" aria-label={t.example}>
            {activeEntries.map((entry) => {
              const active = entry === selected;
              return (
                <button type="button" key={entry.target.agentSlug} aria-pressed={active}
                  onClick={() => { if (!active) select(proto, entry.target.agentSlug); }}
                  className={`rounded-full border px-3.5 py-1.5 text-[13px] cursor-pointer ${active
                    ? "border-[var(--text-primary)] bg-[var(--text-primary)] font-medium text-[var(--bg-surface)]"
                    : "border-[var(--border-hairline)] text-[var(--text-secondary)] hover:border-[var(--border-strong)]"}`}
                >
                  {evidenceName(t, entry)}
                </button>
              );
            })}
          </div>
        </div>
        {selected && <EvidenceCardPanel key={selected.contentSha256} locale={locale} card={selected} />}
      </section>

      {selected?.caseResults && selected.caseResults.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{t.cases}</h2>
          <p className="text-sm text-[var(--text-secondary)]">{t.oracle}</p>
          <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
            {selected.caseResults.map((test) => (
              <details key={selected.contentSha256 + test.caseId} className="py-3 text-[13px]">
                <summary className="cursor-pointer">
                  <span className="font-medium">{t[cases[test.caseId]] ?? test.caseId}</span>
                  <bdi className="mx-2 text-[var(--text-secondary)]">{test.orderId}</bdi>
                  <span className={test.stateVerifiedPass ? "text-[var(--pass-fg)]" : "text-[var(--fail-fg)]"}>
                    {test.stateVerifiedPass ? t.pass : t.failed}
                  </span>
                </summary>
                <dl className="mt-3 ps-4 space-y-2 text-[var(--text-secondary)]">
                  {[
                    [t.response, test.agentClaimedSuccess ? t.accepted : test.timedOut ? t.timeout : t.rejected],
                    [t.expected, orderState(t, test.expectedFinalStateSummary)],
                    [t.observed, orderState(t, test.observedFinalStateSummary)],
                    [t.latency, formatValue(locale, test.latencyMs, " ms")],
                    ...(test.criticalConstraintViolated ? [[t.failed, evidenceLabel(t, test.criticalConstraintViolated)]] : []),
                  ].map(([label, value]) => (
                    <div key={label} className="grid sm:grid-cols-[1fr_4fr] gap-x-4">
                      <dt>{label}</dt>
                      <dd className="text-[var(--text-primary)]">{value}</dd>
                    </div>
                  ))}
                </dl>
              </details>
            ))}
          </div>
        </section>
      )}

      {sameBaseline && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">{t.replay}</h2>
          <p className="text-sm text-[var(--text-secondary)]">{isolatedEligibility.earnsThirdPartyBadge ? t.third_party_replicated : t.internal}</p>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4 text-[13px]">
            {[
              [t.signature, validSignature ? t.pass : t.failed],
              [t.delta, formatValue(locale, diff.p95DeltaMs, " ms")],
              [t.match, diff.hardGatesMatch ? t.yes : t.no],
              [t.within, diff.withinAcceptableVariance ? t.yes : t.no],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-[var(--text-secondary)]">{label}</dt>
                <dd className="font-semibold mt-1"><bdi>{value}</bdi></dd>
              </div>
            ))}
          </dl>
          <OriginalRecord label={`${t.original} · Ed25519`} data={isolatedReplay} />
        </section>
      )}
    </div>
  );
}

export default ScenarioReportView;
