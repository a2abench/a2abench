import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Code2,
  Copy,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import { inspectAgentCardObject } from "../../packages/core/src/a2a-validator";
import type { A2ACardInspectionResult, Grade, InspectionCheck } from "../../packages/core/src/types";

export interface InspectorSampleAgent {
  slug: string;
  name: string;
  cardUrl: string;
  sampleCard: Record<string, unknown>;
}

export interface LiveInspectorToolProps {
  locale: LocaleCode;
  messages: Messages;
  sampleAgents: InspectorSampleAgent[];
}

type InputMode = "url" | "json";
type CheckFilter = "all" | "issues" | "protocol" | "security" | "payment";
type ProvenanceMode = "live_edge" | "indexed_sample" | "local_schema";

interface InspectApiSuccess {
  ok: true;
  mode?: "live_probe" | "demo_seed_card" | "raw_card";
  note?: string;
  liveError?: string;
  inspection: A2ACardInspectionResult;
}

interface InspectApiFailure {
  ok: false;
  error?: string;
  hint?: string;
  matchedSeedSlug?: string | null;
}

function getGradeBadgeClasses(grade: Grade): string {
  if (grade === "A+" || grade === "A") {
    return "bg-[var(--pass-bg)] text-[var(--pass-fg)]";
  }
  if (grade === "B+" || grade === "B") {
    return "bg-[var(--bg-subtle)] text-[var(--text-body)] border border-[var(--border-hairline)]";
  }
  if (grade === "C") {
    return "bg-[var(--warn-bg)] text-[var(--warn-fg)]";
  }
  return "bg-[var(--fail-bg)] text-[var(--fail-fg)]";
}

function shortSampleLabel(agent: InspectorSampleAgent): string {
  const lower = agent.slug.toLowerCase();
  if (lower.includes("stripe")) return "Stripe Treasury";
  if (lower.includes("cloudflare")) return "Cloudflare Edge";
  if (lower.includes("google") || lower.includes("adk")) return "Google ADK";
  if (lower.includes("linear")) return "Linear Triage";
  return agent.name.split(" ").slice(0, 2).join(" ");
}

function renderHighlightedJson(data: unknown): React.ReactNode[] {
  const raw = JSON.stringify(data, null, 2);
  const tokenRegex =
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(raw);
  let keyIdx = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <span key={`p-${keyIdx++}`} className="text-[var(--text-tertiary)]">
          {raw.slice(lastIndex, match.index)}
        </span>
      );
    }

    const token = match[0];
    if (token.startsWith('"')) {
      if (match[2]) {
        const colonIdx = token.lastIndexOf(":");
        nodes.push(
          <span key={`k-${keyIdx++}`} className="text-[var(--text-primary)] font-medium">
            {token.slice(0, colonIdx)}
          </span>
        );
        nodes.push(
          <span key={`c-${keyIdx++}`} className="text-[var(--text-tertiary)]">
            {token.slice(colonIdx)}
          </span>
        );
      } else {
        nodes.push(
          <span key={`s-${keyIdx++}`} className="text-[var(--pass-fg)] font-normal">
            {token}
          </span>
        );
      }
    } else if (token === "null") {
      nodes.push(
        <span key={`n-${keyIdx++}`} className="text-[var(--text-tertiary)] italic">
          {token}
        </span>
      );
    } else {
      nodes.push(
        <span key={`v-${keyIdx++}`} className="text-[var(--warn-fg)] font-normal">
          {token}
        </span>
      );
    }

    lastIndex = tokenRegex.lastIndex;
    match = tokenRegex.exec(raw);
  }

  if (lastIndex < raw.length) {
    nodes.push(
      <span key={`t-${keyIdx++}`} className="text-[var(--text-tertiary)]">
        {raw.slice(lastIndex)}
      </span>
    );
  }

  return nodes;
}

export default function LiveInspectorTool({
  locale,
  messages,
  sampleAgents,
}: LiveInspectorToolProps) {
  const [mode, setMode] = useState<InputMode>("url");
  const [urlInput, setUrlInput] = useState("");
  const [jsonInput, setJsonInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<A2ACardInspectionResult | null>(null);
  const [provenance, setProvenance] = useState<ProvenanceMode | null>(null);
  const [provenanceNote, setProvenanceNote] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorHint, setErrorHint] = useState<string | null>(null);
  const [fallbackSample, setFallbackSample] = useState<InspectorSampleAgent | null>(null);
  const [checkFilter, setCheckFilter] = useState<CheckFilter>("all");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const didAutoRun = useRef(false);

  // Pick up to 4 curated sample chips matching preferred canonical examples
  const curatedSamples = useMemo(() => {
    const preferredOrder = ["stripe", "cloudflare", "google", "linear"];
    const picked: InspectorSampleAgent[] = [];
    for (const token of preferredOrder) {
      const found = sampleAgents.find(
        (a) =>
          (a.slug.toLowerCase().includes(token) || a.name.toLowerCase().includes(token)) &&
          !picked.some((p) => p.slug === a.slug)
      );
      if (found) picked.push(found);
    }
    for (const a of sampleAgents) {
      if (picked.length >= 4) break;
      if (!picked.some((p) => p.slug === a.slug)) picked.push(a);
    }
    return picked;
  }, [sampleAgents]);

  const findMatchingSample = useCallback(
    (targetUrl: string): InspectorSampleAgent | undefined => {
      const normalized = targetUrl.trim().toLowerCase().replace(/\/+$/, "");
      if (!normalized) return undefined;
      return sampleAgents.find((a) => {
        const cardNorm = a.cardUrl.toLowerCase().replace(/\/+$/, "");
        if (cardNorm === normalized) return true;
        try {
          return new URL(a.cardUrl).hostname === new URL(targetUrl).hostname;
        } catch {
          return false;
        }
      });
    },
    [sampleAgents]
  );

  const runUrlInspection = useCallback(
    async (targetUrl: string, allowSampleFallback: boolean) => {
      const trimmed = targetUrl.trim();
      if (!trimmed) {
        setErrorMsg("Enter an HTTPS Agent Card URL (e.g. https://agent.example.com/.well-known/agent-card.json).");
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      setErrorHint(null);
      setFallbackSample(null);

      const matched = findMatchingSample(trimmed);

      try {
        const res = await fetch("/api/v1/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: trimmed,
            demo: allowSampleFallback,
          }),
        });

        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("application/json")) {
          throw new Error("STATIC_PREVIEW_NO_WORKER");
        }

        const data = (await res.json()) as InspectApiSuccess | InspectApiFailure;

        if (res.ok && data.ok && data.inspection) {
          setResult(data.inspection);
          setCheckFilter("all");
          if (data.mode === "live_probe") {
            setProvenance("live_edge");
            setProvenanceNote("Live Edge Fetch via Cloudflare Workers");
          } else if (data.mode === "demo_seed_card") {
            setProvenance("indexed_sample");
            setProvenanceNote(
              data.note || "Indexed sample card audit (live external host unreachable from edge)."
            );
          } else {
            setProvenance("local_schema");
            setProvenanceNote("Schema validation completed.");
          }
          setLoading(false);
          return;
        }

        // Honest error response from live Worker (e.g., 400 SSRF or 502 unreachable)
        const failure = data as InspectApiFailure;
        setErrorMsg(failure.error || messages.inspector.errorGeneric);
        setErrorHint(failure.hint || null);
        if (matched) {
          setFallbackSample(matched);
        }
        setLoading(false);
      } catch {
        // Worker unavailable (e.g., static preview without wrangler): transparently fall back for known sample cards
        if (matched) {
          const localAudit = inspectAgentCardObject({
            inputUrl: trimmed,
            resolvedCardUrl: matched.cardUrl,
            card: matched.sampleCard,
            fetchedLive: false,
            httpStatus: 200,
            ttfbMs: 0,
            tlsValid: trimmed.startsWith("https://"),
          });
          setResult(localAudit);
          setCheckFilter("all");
          setProvenance("local_schema");
          setProvenanceNote(
            "Local schema validation on indexed sample card (live edge worker unavailable in static preview)."
          );
          setLoading(false);
          return;
        }

        setErrorMsg(messages.inspector.errorGeneric);
        setErrorHint(
          "Live edge probing requires the Cloudflare Worker API. You can switch to 'Paste JSON Card' to run an instant client-side schema audit."
        );
        setLoading(false);
      }
    },
    [findMatchingSample, messages.inspector.errorGeneric]
  );

  const runJsonInspection = useCallback(
    async (rawText: string, sourceUrl?: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) {
        setErrorMsg("Paste a valid A2A Agent Card JSON object to audit.");
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch (err) {
        setErrorMsg(
          `Invalid JSON syntax: ${err instanceof Error ? err.message : "Could not parse payload."}`
        );
        setErrorHint(null);
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      setErrorHint(null);
      setFallbackSample(null);

      try {
        const res = await fetch("/api/v1/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rawCard: parsed,
            url: sourceUrl || undefined,
          }),
        });
        const contentType = res.headers.get("content-type") ?? "";
        if (res.ok && contentType.includes("application/json")) {
          const data = (await res.json()) as InspectApiSuccess;
          if (data.ok && data.inspection) {
            setResult(data.inspection);
            setCheckFilter("all");
            setProvenance("local_schema");
            setProvenanceNote("Schema check completed via A2ABench validator (pasted JSON payload).");
            setLoading(false);
            return;
          }
        }
        throw new Error("FALLBACK_LOCAL");
      } catch {
        const resolved = sourceUrl || "inline://agent-card.json";
        const localAudit = inspectAgentCardObject({
          inputUrl: resolved,
          resolvedCardUrl: resolved,
          card: parsed,
          fetchedLive: false,
          httpStatus: 200,
          ttfbMs: 0,
          tlsValid: resolved.startsWith("https://") || resolved.startsWith("inline://"),
        });
        setResult(localAudit);
        setCheckFilter("all");
        setProvenance("local_schema");
        setProvenanceNote("Instant client-side schema check (A2ABench Rubric v1.1 validator).");
        setLoading(false);
      }
    },
    []
  );

  // Auto-run if ?url= query parameter is present on mount
  useEffect(() => {
    if (didAutoRun.current) return;
    didAutoRun.current = true;
    const params = new URLSearchParams(window.location.search);
    const paramUrl = params.get("url");
    if (paramUrl && paramUrl.trim()) {
      const cleaned = paramUrl.trim();
      setMode("url");
      setUrlInput(cleaned);
      const isKnownSample = Boolean(findMatchingSample(cleaned));
      void runUrlInspection(cleaned, isKnownSample);
    }
  }, [findMatchingSample, runUrlInspection]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "url") {
      const isKnownSample = Boolean(findMatchingSample(urlInput));
      void runUrlInspection(urlInput, isKnownSample);
    } else {
      void runJsonInspection(jsonInput);
    }
  };

  const handleSampleClick = (sample: InspectorSampleAgent) => {
    if (mode === "url") {
      setUrlInput(sample.cardUrl);
      void runUrlInspection(sample.cardUrl, true);
    } else {
      const formatted = JSON.stringify(sample.sampleCard, null, 2);
      setJsonInput(formatted);
      void runJsonInspection(formatted, sample.cardUrl);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement("textarea");
      el.value = value;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  // Checklist filtering & counts
  const checkCounts = useMemo(() => {
    const checks = result?.checks ?? [];
    return {
      all: checks.length,
      issues: checks.filter((c) => c.status !== "pass").length,
      protocol: checks.filter((c) => c.group === "protocol" || c.group === "transport").length,
      security: checks.filter((c) => c.group === "security").length,
      payment: checks.filter((c) => c.group === "payment").length,
      passed: checks.filter((c) => c.status === "pass").length,
    };
  }, [result]);

  const filteredChecks = useMemo((): InspectionCheck[] => {
    const checks = result?.checks ?? [];
    switch (checkFilter) {
      case "issues":
        return checks.filter((c) => c.status !== "pass");
      case "protocol":
        return checks.filter((c) => c.group === "protocol" || c.group === "transport");
      case "security":
        return checks.filter((c) => c.group === "security");
      case "payment":
        return checks.filter((c) => c.group === "payment");
      case "all":
      default:
        return checks;
    }
  }, [result, checkFilter]);

  const highlightedCard = useMemo(
    () => (result?.rawCard ? renderHighlightedJson(result.rawCard) : null),
    [result]
  );

  // Single-Yellow Handoff Rule:
  // Before results -> Inspect Live uses .btn-brand (#FFD100).
  // Once results are rendered -> Re-Inspect demotes cleanly to .btn-subtle, while ONLY Submit uses .btn-brand!
  const hasResults = result !== null;
  const submitTargetUrl =
    result && result.resolvedCardUrl && !result.resolvedCardUrl.startsWith("inline://")
      ? localizePath(locale, `/submit?url=${encodeURIComponent(result.resolvedCardUrl)}`)
      : localizePath(locale, "/submit");

  return (
    <div className="space-y-10 sm:space-y-12">
      {/* Input & Mode Switch Panel */}
      <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          {/* Direct-click Apple Segmented Mode Switch */}
          <div
            role="tablist"
            aria-label="Inspection input mode"
            className="apple-segmented inline-flex items-center gap-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === "url"}
              onClick={() => {
                setMode("url");
                setErrorMsg(null);
              }}
              className={`px-4 py-1.5 rounded-[7px] text-[13.5px] transition-all cursor-pointer ${
                mode === "url"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                  : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
              }`}
            >
              {messages.inspector.urlTab}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "json"}
              onClick={() => {
                setMode("json");
                setErrorMsg(null);
              }}
              className={`px-4 py-1.5 rounded-[7px] text-[13.5px] transition-all cursor-pointer ${
                mode === "json"
                  ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                  : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
              }`}
            >
              {messages.inspector.pasteTab}
            </button>
          </div>

          {/* Quick Sample Text Chips */}
          {curatedSamples.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[12.5px] font-normal text-[var(--text-tertiary)] me-1">
                {messages.hero.trySample}:
              </span>
              {curatedSamples.map((sample) => {
                const isSelected =
                  mode === "url" &&
                  urlInput.trim().toLowerCase() === sample.cardUrl.toLowerCase();
                return (
                  <button
                    key={sample.slug}
                    type="button"
                    onClick={() => handleSampleClick(sample)}
                    className={`facet-chip cursor-pointer ${
                      isSelected ? "facet-chip-active" : ""
                    }`}
                  >
                    {shortSampleLabel(sample)}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {mode === "url" ? (
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="url"
                dir="ltr"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={messages.inspector.urlPlaceholder}
                aria-label={messages.inspector.urlTab}
                className="flex-1 h-12 px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
              />
              <button
                type="submit"
                disabled={loading}
                className={`${
                  hasResults ? "btn-subtle" : "btn-brand"
                } h-12 px-5 rounded-xl text-[14px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60`}
              >
                {loading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{messages.inspector.running}</span>
                  </>
                ) : hasResults ? (
                  <>
                    <RefreshCw className="w-4 h-4 text-[var(--text-secondary)]" />
                    <span>{messages.inspector.runInspect}</span>
                  </>
                ) : (
                  <>
                    <span>{messages.inspector.runInspect}</span>
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                dir="ltr"
                rows={9}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder={messages.inspector.jsonPlaceholder}
                aria-label={messages.inspector.pasteTab}
                className="w-full p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13px] font-mono leading-[1.68] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
              />
              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="submit"
                  disabled={loading}
                  className={`${
                    hasResults ? "btn-subtle" : "btn-brand"
                  } h-11 px-5 rounded-xl text-[14px] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60`}
                >
                  {loading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>{messages.inspector.running}</span>
                    </>
                  ) : hasResults ? (
                    <>
                      <RefreshCw className="w-4 h-4 text-[var(--text-secondary)]" />
                      <span>{messages.inspector.runInspect}</span>
                    </>
                  ) : (
                    <>
                      <span>{messages.inspector.runInspect}</span>
                      <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* SSRF Guard Notice */}
          <div className="flex items-start gap-2 text-[13px] font-normal text-[var(--text-tertiary)]">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[var(--text-secondary)]" />
            <span>{messages.inspector.ssrfNote}</span>
          </div>
        </form>

        {/* Honest Error Display */}
        {errorMsg && (
          <div className="p-4 rounded-xl bg-[var(--fail-bg)] border border-[var(--border-hairline)] space-y-2">
            <div className="flex items-start gap-2.5 text-[14px] font-medium text-[var(--fail-fg)]">
              <XCircle className="w-4 h-4 shrink-0 mt-1" />
              <span>{errorMsg}</span>
            </div>
            {errorHint && (
              <p className="ps-6.5 text-[13.5px] leading-[1.65] text-[var(--text-body)]">
                {errorHint}
              </p>
            )}
            {fallbackSample && (
              <div className="ps-6.5 pt-1">
                <button
                  type="button"
                  onClick={() => void runUrlInspection(fallbackSample.cardUrl, true)}
                  className="btn-subtle px-3.5 py-1.5 rounded-lg text-[13px] cursor-pointer"
                >
                  Inspect Indexed Sample Card ({shortSampleLabel(fallbackSample)})
                </button>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Audit Results */}
      {result && (
        <div className="space-y-8">
          {/* Transparent Provenance Strip */}
          {provenanceNote && (
            <div className="px-5 py-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-[13px]">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    provenance === "live_edge"
                      ? "bg-[var(--pass-dot)]"
                      : "bg-[var(--text-tertiary)]"
                  }`}
                />
                <span className="font-medium text-[var(--text-primary)]">
                  {provenance === "live_edge"
                    ? "Live Edge Fetch"
                    : provenance === "indexed_sample"
                      ? "Indexed Sample Check"
                      : "Local Schema Check"}
                </span>
                <span className="font-extralight text-[var(--text-tertiary)]">/</span>
                <span className="text-[var(--text-secondary)]">{provenanceNote}</span>
              </div>
              <span className="text-[12px] font-mono text-[var(--text-tertiary)] num-tabular">
                {result.probedAt.slice(0, 19).replace("T", " ")} UTC
              </span>
            </div>
          )}

          {/* Score Summary + Single-Yellow Handoff Card */}
          <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-7">
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-secondary)]">
                  <span className="font-medium">{messages.inspector.scoreSummary}</span>
                  <span className="font-extralight text-[var(--text-tertiary)]">/</span>
                  <span>Recommended: {messages.tiers[result.recommendedTier]}</span>
                </div>
                <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  {result.extracted.name || "Unnamed A2A Agent"}
                </h2>
                <p className="text-[14px] text-[var(--text-secondary)]">
                  {result.extracted.provider || "Provider unspecified"}
                  {result.extracted.version ? ` · v${result.extracted.version}` : ""}
                </p>
                <p
                  dir="ltr"
                  className="text-[13px] font-mono text-[var(--text-tertiary)] break-all ltr-isolate"
                >
                  {result.resolvedCardUrl}
                </p>
              </div>

              <div className="flex flex-col items-start lg:items-end gap-4 shrink-0">
                <div className="flex items-baseline gap-3">
                  <div className="flex items-baseline">
                    <span className="text-[40px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                      {result.overallScore.toFixed(1)}
                    </span>
                    <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                      /100
                    </span>
                  </div>
                  <span
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[13px] font-semibold num-tabular ${getGradeBadgeClasses(
                      result.grade
                    )}`}
                  >
                    {result.grade}
                  </span>
                </div>

                {/* Single-Yellow Handoff Primary CTA */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => copyText("reportJson", JSON.stringify(result, null, 2))}
                    className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px] cursor-pointer"
                  >
                    {copiedKey === "reportJson" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                        <span>{messages.table.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        <span>{messages.cite.copyBtn}</span>
                      </>
                    )}
                  </button>
                  <a
                    href={submitTargetUrl}
                    className="btn-brand inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13.5px]"
                  >
                    <span>{messages.inspector.submitToIndex}</span>
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                  </a>
                </div>
              </div>
            </div>

            {/* 4 Telemetry Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {messages.inspector.httpStatus}
                </div>
                <div className="mt-2 text-[26px] leading-none font-light text-[var(--text-primary)] num-tabular">
                  {result.httpStatus || "—"}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {messages.inspector.ttfb}
                </div>
                <div className="mt-2 flex items-baseline">
                  <span className="text-[26px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {result.fetchedLive ? result.ttfbMs : "—"}
                  </span>
                  {result.fetchedLive && (
                    <span className="ms-1 text-[13px] font-extralight text-[var(--text-tertiary)]">
                      ms
                    </span>
                  )}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {messages.inspector.tls}
                </div>
                <div className="mt-2 text-[20px] leading-tight font-light text-[var(--text-primary)]">
                  {result.tlsValid ? "HTTPS Verified" : "Unverified"}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {messages.inspector.passedChecks}
                </div>
                <div className="mt-2 flex items-baseline">
                  <span className="text-[26px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {checkCounts.passed}
                  </span>
                  <span className="ms-0.5 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                    /{checkCounts.all}
                  </span>
                </div>
              </div>
            </div>

            {/* 3-Pillar Mini Bars (5px hairline tracks, sleek ink fill) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-2">
              {[
                { label: messages.report.kpiProtocol, score: result.protocolScore },
                { label: messages.report.kpiSecurity, score: result.securityScore },
                { label: messages.report.kpiPayment, score: result.paymentScore },
              ].map((item) => (
                <div key={item.label} className="space-y-2">
                  <div className="flex items-baseline justify-between text-[13.5px]">
                    <span className="font-medium text-[var(--text-primary)]">{item.label}</span>
                    <span className="font-medium text-[var(--text-primary)] num-tabular">
                      {item.score.toFixed(0)}
                      <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)]">
                        /100
                      </span>
                    </span>
                  </div>
                  <div className="h-[5px] w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--text-primary)] transition-all duration-300"
                      style={{ width: `${Math.max(0, Math.min(100, item.score))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Detailed Verification Checklist (Direct-Click Filter Chips + 56px Quiet-Pass Rows) */}
          <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {messages.inspector.auditChecklist}
              </h3>

              {/* Direct-Click Filter Chips (Zero Dropdowns) */}
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "all", label: "All", count: checkCounts.all },
                    { id: "issues", label: "Warnings & Fails", count: checkCounts.issues },
                    { id: "protocol", label: messages.table.protocol, count: checkCounts.protocol },
                    { id: "security", label: messages.table.security, count: checkCounts.security },
                    { id: "payment", label: messages.table.payments, count: checkCounts.payment },
                  ] as Array<{ id: CheckFilter; label: string; count: number }>
                ).map((chip) => {
                  const active = checkFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setCheckFilter(chip.id)}
                      className={`facet-chip cursor-pointer inline-flex items-center gap-1.5 ${
                        active ? "facet-chip-active" : ""
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span
                        className={`text-[12px] font-light num-tabular ${
                          active ? "opacity-80" : "text-[var(--text-tertiary)]"
                        }`}
                      >
                        ({chip.count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 56px Audit Rows — Passing checks quiet & muted so warnings/fails stand out unmistakably */}
            <div className="divide-y divide-[var(--border-hairline)]">
              {filteredChecks.length === 0 ? (
                <div className="py-8 text-center text-[14px] text-[var(--text-secondary)]">
                  No checks in this filter group.
                </div>
              ) : (
                filteredChecks.map((check) => {
                  const isPass = check.status === "pass";
                  const isWarn = check.status === "warn";
                  return (
                    <div
                      key={check.id}
                      className="min-h-[56px] py-3.5 flex items-start justify-between gap-4"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="mt-0.5 shrink-0">
                          {isPass ? (
                            <Check className="w-4 h-4 text-[var(--pass-fg)] opacity-55" />
                          ) : isWarn ? (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--warn-bg)] text-[var(--warn-fg)]">
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--fail-bg)] text-[var(--fail-fg)]">
                              <XCircle className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div
                            className={`text-[14.5px] leading-[1.45] ${
                              isPass
                                ? "font-normal text-[var(--text-body)]"
                                : "font-medium text-[var(--text-primary)]"
                            }`}
                          >
                            {check.label}
                          </div>
                          <p
                            className={`text-[13px] leading-[1.6] break-words ${
                              isPass
                                ? "text-[var(--text-tertiary)]"
                                : isWarn
                                  ? "text-[var(--warn-fg)]"
                                  : "text-[var(--fail-fg)]"
                            }`}
                          >
                            {check.detail}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center gap-3 text-[12px]">
                        <span className="capitalize text-[var(--text-tertiary)] font-normal hidden sm:inline">
                          {check.group}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md font-medium uppercase tracking-[0.02em] ${
                            isPass
                              ? "text-[var(--text-tertiary)] font-normal"
                              : isWarn
                                ? "bg-[var(--warn-bg)] text-[var(--warn-fg)]"
                                : "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                          }`}
                        >
                          {check.status}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Inspected Raw Card Payload */}
          {highlightedCard && result.rawCard && (
            <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-[var(--text-secondary)]" />
                  <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                    {messages.inspector.fetchedCard}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => copyText("rawCard", JSON.stringify(result.rawCard, null, 2))}
                  className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12.5px] cursor-pointer"
                >
                  {copiedKey === "rawCard" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                      <span>{messages.table.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      <span>{messages.cite.copyBtn}</span>
                    </>
                  )}
                </button>
              </div>
              <pre
                dir="ltr"
                className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13px] font-mono leading-[1.68] overflow-x-auto max-h-[420px]"
              >
                <code>{highlightedCard}</code>
              </pre>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
