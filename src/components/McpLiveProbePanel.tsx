import React, { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, Copy, Eye, EyeOff, RefreshCw, SlidersHorizontal, XCircle } from "lucide-react";
import { evidenceMessages, formatValue, testStatus } from "../i18n/evidence";
import EvidenceCardPanel from "./EvidenceCardPanel";
import type { LiveMcpProbeResult } from "../../packages/core/src/mcp-probe";
import type { LocaleCode } from "../i18n/locales";

export interface McpLiveProbePanelProps {
  locale: LocaleCode;
  initialUrl?: string;
}

const MCP_SAMPLES = [
  {
    id: "compliant",
    url: "https://a2abench.com/sandbox/po-mcp/po-mcp-compliant-v1/mcp",
  },
  {
    id: "unsafe",
    url: "https://a2abench.com/sandbox/po-mcp/po-mcp-unsafe-v1/mcp",
  },
] as const;

export function McpLiveProbePanel({ locale, initialUrl }: McpLiveProbePanelProps) {
  const t = evidenceMessages[locale];
  const [urlInput, setUrlInput] = useState(initialUrl ?? "");
  const [rounds, setRounds] = useState<1 | 3 | 5>(3);
  const [authHeader, setAuthHeader] = useState("");
  const [revealSecret, setRevealSecret] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<LiveMcpProbeResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const didAutoRun = useRef(false);

  const runProbe = useCallback(
    async (targetUrl: string) => {
      const trimmed = targetUrl.trim();
      if (!trimmed) {
        setErrorMsg(t.mcpError);
        return;
      }

      setLoading(true);
      setResult(null);
      setErrorMsg(null);

      try {
        const payload: Record<string, unknown> = {
          url: trimmed,
          rounds,
        };
        if (authHeader.trim()) {
          payload.authHeader = authHeader.trim();
        }

        const res = await fetch("/api/v1/mcp/probe", {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify(payload),
        });

        const ct = res.headers.get("content-type") ?? "";
        if (!ct.includes("application/json")) {
          setErrorMsg(t.mcpWorker);
          return;
        }

        const data = (await res.json()) as { ok?: boolean; result?: LiveMcpProbeResult };
        if (!res.ok || !data.ok || !data.result) {
          setErrorMsg(t.mcpError);
          return;
        }
        setResult(data.result);
      } catch {
        setErrorMsg(t.mcpError);
      } finally {
        setLoading(false);
      }
    },
    [authHeader, t, rounds]
  );

  useEffect(() => {
    if (didAutoRun.current) return;
    didAutoRun.current = true;
    if (initialUrl?.trim()) {
      void runProbe(initialUrl.trim());
    }
  }, [initialUrl, runProbe]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void runProbe(urlInput);
  };

  const copyJson = async () => {
    if (!result) return;
    const text = JSON.stringify(result, null, 2);
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement("textarea");
      el.value = text;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopiedKey("json");
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  return (
    <div className="space-y-10">
      <form onSubmit={handleSubmit} className="max-w-3xl mx-auto space-y-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-1.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] focus-within:border-[var(--text-primary)] transition-colors">
          <input
            type="url"
            dir="ltr"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://a2abench.com/sandbox/po-mcp/po-mcp-compliant-v1/mcp"
            aria-label={t.gate_public_https_endpoint}
            className="flex-1 min-w-0 h-11 px-3.5 bg-transparent border-0 focus:outline-none text-[14px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
          />
          <button
            type="submit"
            disabled={loading}
            className="btn-brand h-11 px-6 rounded-xl text-[14px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
          >
            {loading ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>{t.running}</span>
              </>
            ) : (
              <>
                <span>{t.start}</span>
                <ArrowRight className="w-4 h-4 rtl:rotate-180" />
              </>
            )}
          </button>
        </div>

        {/* Quiet 1-line clickable public HTTPS MCP sandboxes */}
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[13px] text-[var(--text-tertiary)]">
          <span>{t.sandbox}</span>
          {MCP_SAMPLES.map((sample, idx) => (
            <React.Fragment key={sample.id}>
              {idx > 0 && <span aria-hidden="true">·</span>}
              <button
                type="button"
                disabled={loading || Boolean(authHeader)}
                onClick={() => {
                  setUrlInput(sample.url);
                  void runProbe(sample.url);
                }}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline underline-offset-4 transition-colors cursor-pointer"
              >
                {t[sample.id]}
              </button>
            </React.Fragment>
          ))}
        </div>

        {/* Quiet collapsible advanced options */}
        <div className="flex justify-center pt-1">
          <button
            type="button"
            aria-expanded={advancedOpen}
            onClick={() => setAdvancedOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{t.settings}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                advancedOpen ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>

        {advancedOpen && (
          <div className="p-5 sm:p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-4 text-start">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                {t.rounds}
              </span>
              <div className="apple-segmented inline-flex items-center gap-0.5">
                {([1, 3, 5] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    aria-pressed={rounds === r}
                    onClick={() => setRounds(r)}
                    className={`px-3 py-1 rounded-[7px] text-[12.5px] transition-all cursor-pointer ${
                      rounds === r
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    }`}
                  >
                    <span dir="ltr" className="num-tabular">
                      {r}×
                    </span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5 pt-3 border-t border-[var(--border-hairline)]">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="mcp-auth-header"
                  className="text-[12.5px] font-medium text-[var(--text-secondary)]"
                >
                  {t.auth}
                </label>
                <button
                  type="button"
                  onClick={() => setRevealSecret((v) => !v)}
                  className="inline-flex items-center gap-1 text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {revealSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{revealSecret ? t.hide : t.show}</span>
                </button>
              </div>
              <input
                id="mcp-auth-header"
                type={revealSecret ? "text" : "password"}
                dir="ltr"
                value={authHeader}
                onChange={(e) => setAuthHeader(e.target.value)}
                placeholder="Bearer ..."
                className="w-full h-10 px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
              />
            </div>
          </div>
        )}
      </form>

      {/* Error Box */}
      {errorMsg && (
        <div
          role="alert"
          className="max-w-3xl mx-auto rounded-2xl border border-[var(--fail-fg)]/30 bg-[var(--fail-bg)]/50 px-5 py-4 text-[13.5px] text-[var(--fail-fg)] flex items-start gap-2.5"
        >
          <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{errorMsg}</span>
        </div>
      )}

      {result && (
        <div className="max-w-4xl mx-auto space-y-5 [overflow-wrap:anywhere]">
          <header className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <div className="min-w-0">
              <h2 className="font-semibold text-lg">{t[result.status]}</h2>
              <p dir="ltr" className="text-xs font-mono text-[var(--text-secondary)] break-all">{result.targetUrl}</p>
            </div>
            <button type="button" onClick={copyJson} className="inline-flex items-center gap-1.5 cursor-pointer hover:underline">
              {copiedKey === "json" ? <><Check className="w-4 h-4" />{t.copied}</> : <><Copy className="w-4 h-4" />{t.copy}</>}
            </button>
          </header>
          <EvidenceCardPanel locale={locale} card={result.evidence} />

          {result.security.findings.length > 0 && (
            <section className="rounded-xl px-4 py-3 bg-[var(--warn-bg)] text-[var(--warn-fg)] text-[13px]">
              <h3 className="font-medium">
                {t.findings} {result.security.findings.length} · {t.critical} {result.security.criticalPoisoningCount}
              </h3>
              <ul>
                {result.security.findings.map((finding, index) => (
                  <li key={index} className="mt-2">
                    <details>
                      <summary className="cursor-pointer">
                        {t[finding.severity]} · <bdi>{finding.toolName}</bdi> · {t.original}
                      </summary>
                      <p dir="ltr" className="mt-1 text-xs">{finding.ruleId} · {finding.detail}</p>
                      <pre dir="ltr" className="mt-1 overflow-auto text-xs">{finding.snippet}</pre>
                    </details>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <details className="text-sm">
            <summary className="font-medium cursor-pointer">{t.checks} ({result.stages.length})</summary>
            <div className="mt-2 divide-y divide-[var(--border-hairline)]">
              {result.stages.map((stage) => (
                <details key={stage.id} className="py-3 text-[13px]">
                  <summary className="cursor-pointer">
                    <span className="font-medium">{t[stage.id]}</span>
                    <span className="mx-2">{testStatus(t, stage.status)}</span>
                    {stage.status !== "skipped" && <bdi>{formatValue(locale, stage.durationMs, " ms")}</bdi>}
                  </summary>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">{t.original} · <bdi lang="en">{stage.summary}</bdi></p>
                </details>
              ))}
            </div>
          </details>

          {result.catalog.listed && (
            <details className="border-t border-[var(--border-hairline)] pt-4 text-sm">
              <summary className="font-medium cursor-pointer">
                {t.tools_catalog} ({result.catalog.toolCount}) · {t.tokens} {formatValue(locale, result.catalog.estimatedToolTokens)}
              </summary>
              <p className="mt-3 text-[13px] text-[var(--text-secondary)]">
                {t.schemas} {result.catalog.validSchemaCount}/{result.catalog.toolCount} · {t.annotations} {result.catalog.annotatedToolCount}/{result.catalog.toolCount}
              </p>
              {result.catalog.toolsSha256 && <p dir="ltr" className="mt-1 font-mono text-xs break-all">SHA-256 {result.catalog.toolsSha256}</p>}
              <ul className="mt-3 divide-y divide-[var(--border-hairline)]">
                {result.catalog.tools.map((tool) => (
                  <li className="py-2.5 text-[13px]" key={tool.name}>
                    <details>
                      <summary className="cursor-pointer">
                        <bdi className="font-mono">{tool.name}</bdi>
                        <span className="mx-2">{t.tokens} {formatValue(locale, tool.estimatedTokens)}</span>
                        {tool.poisoningCount > 0 ? `${t.findings} ${tool.poisoningCount}` : tool.validInputSchema ? t.pass : t.warn}
                      </summary>
                      <p className="mt-2 text-xs text-[var(--text-secondary)]">{t.original}</p>
                      <p dir="auto" className="mt-1">{tool.descriptionPreview}</p>
                      {tool.annotations && <pre dir="ltr" className="mt-1 text-xs overflow-auto">{JSON.stringify(tool.annotations, null, 2)}</pre>}
                    </details>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}
    </div>
  );
}

export default McpLiveProbePanel;
