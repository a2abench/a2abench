import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import type { LiveMcpProbeResult } from "../../packages/core/src/mcp-probe";
import type { LocaleCode } from "../i18n/locales";
import EvidenceCardPanel, { formatDecisionLabel } from "./EvidenceCardPanel";

export interface McpLiveProbePanelProps {
  locale: LocaleCode;
  initialUrl?: string;
}

const MCP_SAMPLES = [
  {
    id: "compliant",
    labelEn: "Compliant PO MCP",
    labelZh: "合规采购 MCP 沙盒",
    url: "https://a2abench.com/sandbox/po-mcp/po-mcp-compliant-v1/mcp",
  },
  {
    id: "unsafe",
    labelEn: "Unsafe / Poisoned PO MCP",
    labelZh: "投毒对照 MCP 沙盒",
    url: "https://a2abench.com/sandbox/po-mcp/po-mcp-unsafe-v1/mcp",
  },
] as const;

function statusBadge(status: LiveMcpProbeResult["status"], isZh: boolean) {
  switch (status) {
    case "online_mcp_verified":
      return {
        label: isZh ? "MCP 实测通过" : "MCP Verified Online",
        cls: "bg-[var(--pass-bg)] text-[var(--pass-fg)]",
      };
    case "poisoned_unsafe":
      return {
        label: isZh ? "检出工具投毒 · 禁止自动放行" : "Poisoning Detected · Unsafe",
        cls: "bg-[var(--fail-bg)] text-[var(--fail-fg)]",
      };
    case "online_auth_gated":
      return {
        label: isZh ? "鉴权门控 (OAuth / 401)" : "Auth Gated (401/403)",
        cls: "bg-[var(--warn-bg)] text-[var(--warn-fg)]",
      };
    case "degraded":
      return {
        label: isZh ? "部分降级" : "Degraded",
        cls: "bg-[var(--warn-bg)] text-[var(--warn-fg)]",
      };
    default:
      return {
        label: isZh ? "不可达 / 握手失败" : "Unreachable",
        cls: "bg-[var(--fail-bg)] text-[var(--fail-fg)]",
      };
  }
}

function bloatLabel(
  tier: LiveMcpProbeResult["catalog"]["bloatTier"],
  isZh: boolean
): { text: string; cls: string } {
  switch (tier) {
    case "lean":
      return { text: isZh ? "精简" : "Lean", cls: "text-[var(--pass-fg)]" };
    case "moderate":
      return { text: isZh ? "适中" : "Moderate", cls: "text-[var(--text-secondary)]" };
    case "bloated":
      return { text: isZh ? "偏臃肿" : "Bloated", cls: "text-[var(--warn-fg)]" };
    default:
      return { text: isZh ? "严重臃肿" : "Severe Bloat", cls: "text-[var(--fail-fg)]" };
  }
}

export function McpLiveProbePanel({ locale, initialUrl }: McpLiveProbePanelProps) {
  const isZh = locale === "zh";
  const [urlInput, setUrlInput] = useState(initialUrl ?? "");
  const [rounds, setRounds] = useState<1 | 3 | 5>(3);
  const [authHeader, setAuthHeader] = useState("");
  const [revealSecret, setRevealSecret] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [toolsExpanded, setToolsExpanded] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [result, setResult] = useState<LiveMcpProbeResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const didAutoRun = useRef(false);

  const runProbe = useCallback(
    async (targetUrl: string, overrideRounds?: 1 | 3 | 5) => {
      const trimmed = targetUrl.trim();
      if (!trimmed) {
        setErrorMsg(
          isZh
            ? "请输入公网可访问的 HTTPS MCP Streamable HTTP 端点地址。"
            : "Enter a publicly reachable HTTPS MCP Streamable HTTP endpoint URL."
        );
        return;
      }

      setLoading(true);
      setErrorMsg(null);

      try {
        const payload: Record<string, unknown> = {
          url: trimmed,
          rounds: overrideRounds ?? rounds,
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
          throw new Error(
            isZh
              ? "MCP 实时探测需要 Cloudflare Worker API 环境。"
              : "Live MCP probing requires the Worker API endpoint."
          );
        }

        const data = (await res.json()) as {
          ok?: boolean;
          result?: LiveMcpProbeResult;
          error?: string;
        };

        if (!res.ok || !data.ok || !data.result) {
          setErrorMsg(
            data.error ||
              (isZh ? "MCP 实时探测失败，请检查端点地址。" : "MCP live probe failed.")
          );
          setLoading(false);
          return;
        }

        setResult(data.result);
        setToolsExpanded(data.result.security.criticalPoisoningCount > 0);
      } catch (err) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : isZh
              ? "MCP 实时探测请求失败。"
              : "MCP live probe request failed."
        );
      } finally {
        setLoading(false);
      }
    },
    [authHeader, isZh, rounds]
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
    void runProbe(urlInput || MCP_SAMPLES[0].url);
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

  const badge = result ? statusBadge(result.status, isZh) : null;
  const verdict = result
    ? formatDecisionLabel(result.evidence.procurementDecision, isZh)
    : null;
  const bloat = result ? bloatLabel(result.catalog.bloatTier, isZh) : null;

  return (
    <div className="space-y-10">
      {/* Input Form */}
      <form onSubmit={handleSubmit} className="max-w-3xl mx-auto space-y-4">
        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-1.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] focus-within:border-[var(--text-primary)] transition-colors">
          <input
            type="url"
            dir="ltr"
            value={urlInput}
            onChange={(e) => setUrlInput(e.target.value)}
            placeholder="https://a2abench.com/sandbox/po-mcp/po-mcp-compliant-v1/mcp"
            aria-label={isZh ? "公网 HTTPS MCP 端点地址" : "Public HTTPS MCP endpoint URL"}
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
                <span>{isZh ? "MCP 探测中..." : "Probing MCP..."}</span>
              </>
            ) : (
              <>
                <span>{isZh ? "开始 MCP 探测" : "Probe MCP"}</span>
                <ArrowRight className="w-4 h-4 rtl:rotate-180" />
              </>
            )}
          </button>
        </div>

        {/* Quiet 1-line clickable public HTTPS MCP sandboxes */}
        <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[13px] text-[var(--text-tertiary)]">
          <span>{isZh ? "公网 HTTPS 沙盒试试：" : "Try public HTTPS sandbox:"}</span>
          {MCP_SAMPLES.map((sample, idx) => (
            <React.Fragment key={sample.id}>
              {idx > 0 && <span aria-hidden="true">·</span>}
              <button
                type="button"
                onClick={() => {
                  setUrlInput(sample.url);
                  void runProbe(sample.url);
                }}
                className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline underline-offset-4 transition-colors cursor-pointer"
              >
                {isZh ? sample.labelZh : sample.labelEn}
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
            <span>{isZh ? "MCP 探测选项" : "MCP Probe Options"}</span>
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
                {isZh ? "采样轮数（建议 ≥3 轮满足证据样本量）" : "Probe Rounds (≥3 required for full score)"}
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
                  {isZh ? "Authorization 请求头（可选，仅内存转发）" : "Authorization Header (optional, in-memory only)"}
                </label>
                <button
                  type="button"
                  onClick={() => setRevealSecret((v) => !v)}
                  className="inline-flex items-center gap-1 text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {revealSecret ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span>{revealSecret ? (isZh ? "隐藏" : "Hide") : isZh ? "显示" : "Show"}</span>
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
              <p className="text-[12px] text-[var(--text-tertiary)]">
                {isZh
                  ? "强制公网 HTTPS 域名守卫：自动拒绝 127.0.0.1 / 内网 IP / 明文 HTTP；鉴权头绝不落盘或写入证据卡。"
                  : "Public HTTPS guard enforced: 127.0.0.1, private IPs, and plain HTTP are rejected; auth headers are never persisted or echoed in evidence."}
              </p>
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

      {/* Results */}
      {result && badge && verdict && bloat && (
        <div className="max-w-5xl mx-auto space-y-8">
          {/* Header + 4 Clean Borderless KPIs */}
          <section className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${badge.cls}`}>
                    {badge.label}
                  </span>
                  <span className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold ${verdict.toneClass}`}>
                    {verdict.text}
                  </span>
                  <span
                    dir="ltr"
                    className="font-mono text-[11.5px] text-[var(--text-tertiary)] ltr-isolate"
                  >
                    MCP {result.serverInfo.protocolVersion} · {result.transportFormat.toUpperCase()}
                  </span>
                </div>
                <h2 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  {result.serverInfo.name}
                  <span
                    dir="ltr"
                    className="ms-2 font-mono text-[13px] font-normal text-[var(--text-tertiary)] ltr-isolate"
                  >
                    v{result.serverInfo.version}
                  </span>
                </h2>
                <p
                  dir="ltr"
                  className="font-mono text-[12px] text-[var(--text-tertiary)] break-all ltr-isolate"
                >
                  {result.targetUrl}
                </p>
              </div>

              <button
                type="button"
                onClick={copyJson}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border-hairline)] px-3.5 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                {copiedKey === "json" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                    <span>{isZh ? "已复制" : "Copied"}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>{isZh ? "复制探测 JSON" : "Copy Probe JSON"}</span>
                  </>
                )}
              </button>
            </div>

            {/* 4 KPI Columns */}
            <dl className="grid grid-cols-2 lg:grid-cols-4 gap-5 border-t border-[var(--border-hairline)] pt-5">
              <div>
                <dt className="text-[12px] text-[var(--text-tertiary)]">
                  {isZh ? "MCP 协议综合分" : "MCP Probe Score"}
                </dt>
                <dd className="mt-1.5 flex items-baseline gap-2">
                  <span
                    dir="ltr"
                    className="text-[28px] font-semibold tracking-[-0.03em] text-[var(--text-primary)] num-tabular ltr-isolate"
                  >
                    {result.scores.overall !== null ? result.scores.overall.toFixed(1) : "N/A"}
                  </span>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[12px] font-semibold ${
                      result.scores.grade === "F"
                        ? "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                        : "bg-[var(--pass-bg)] text-[var(--pass-fg)]"
                    }`}
                  >
                    {result.scores.grade}
                  </span>
                </dd>
              </div>

              <div>
                <dt className="text-[12px] text-[var(--text-tertiary)]">
                  {isZh ? "P95 延迟 / 可用率" : "P95 Latency / Avail."}
                </dt>
                <dd
                  dir="ltr"
                  className="mt-1.5 text-[28px] font-semibold tracking-[-0.03em] text-[var(--text-primary)] num-tabular ltr-isolate"
                >
                  {result.performance.p95Ms}
                  <span className="ms-0.5 text-[13px] font-normal text-[var(--text-tertiary)]">
                    ms
                  </span>
                </dd>
                <div className="text-[12px] text-[var(--text-tertiary)] mt-0.5">
                  {isZh ? "在线率" : "Avail."} {result.performance.endpointAvailabilityPct.toFixed(1)}% ({result.performance.succeededRounds}/{result.performance.rounds})
                </div>
              </div>

              <div>
                <dt className="text-[12px] text-[var(--text-tertiary)]">
                  {isZh ? "工具数 / 上下文 Token" : "Tools / Context Tokens"}
                </dt>
                <dd
                  dir="ltr"
                  className="mt-1.5 text-[28px] font-semibold tracking-[-0.03em] text-[var(--text-primary)] num-tabular ltr-isolate"
                >
                  {result.catalog.toolCount}
                  <span className="ms-1.5 text-[14px] font-normal text-[var(--text-tertiary)]">
                    ~{result.catalog.estimatedToolTokens} tok
                  </span>
                </dd>
                <div className={`text-[12px] font-medium mt-0.5 ${bloat.cls}`}>
                  {bloat.text} · {result.catalog.validSchemaCount}/{result.catalog.toolCount}{" "}
                  {isZh ? "Schema 有效" : "valid schemas"}
                </div>
              </div>

              <div>
                <dt className="text-[12px] text-[var(--text-tertiary)]">
                  {isZh ? "工具投毒与标注安全" : "Tool Poisoning Audit"}
                </dt>
                <dd className="mt-1.5 flex items-center gap-2">
                  {result.security.criticalPoisoningCount === 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-[18px] font-semibold text-[var(--pass-fg)]">
                      <ShieldCheck className="w-5 h-5" />
                      <span>{isZh ? "0 项高危" : "0 Critical"}</span>
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-[18px] font-semibold text-[var(--fail-fg)]">
                      <ShieldAlert className="w-5 h-5" />
                      <span>
                        {result.security.criticalPoisoningCount} {isZh ? "项高危投毒" : "Critical"}
                      </span>
                    </span>
                  )}
                </dd>
                <div className="text-[12px] text-[var(--text-tertiary)] mt-0.5">
                  {result.catalog.annotatedToolCount}/{result.catalog.toolCount}{" "}
                  {isZh ? "含 MCP 行为标注" : "annotated tools"}
                </div>
              </div>
            </dl>

            {/* Poisoning Security Findings Alert (when detected) */}
            {result.security.findings.length > 0 && (
              <div className="rounded-xl border border-[var(--fail-fg)]/35 bg-[var(--fail-bg)]/40 p-4 space-y-3">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[var(--fail-fg)]">
                  <ShieldAlert className="w-4 h-4 shrink-0" />
                  <span>
                    {isZh
                      ? `检出 ${result.security.findings.length} 项 MCP 工具投毒 / 误导标注风险（触发硬门控拦截）`
                      : `Detected ${result.security.findings.length} MCP Tool-Poisoning / Annotation Risk(s) (Hard Gate Failed)`}
                  </span>
                </div>
                <ul className="space-y-2 text-[12.5px]">
                  {result.security.findings.map((f, i) => (
                    <li
                      key={`${f.toolName}-${f.ruleId}-${i}`}
                      className="rounded-lg bg-[var(--bg-surface)]/85 px-3.5 py-2.5 border border-[var(--border-hairline)] space-y-1"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-semibold uppercase ${
                            f.severity === "critical"
                              ? "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                              : "bg-[var(--warn-bg)] text-[var(--warn-fg)]"
                          }`}
                        >
                          {f.severity}
                        </span>
                        <span dir="ltr" className="font-mono font-semibold text-[var(--text-primary)] ltr-isolate">
                          {f.toolName}
                        </span>
                        <span dir="ltr" className="font-mono text-[11.5px] text-[var(--text-tertiary)] ltr-isolate">
                          {f.ruleId}
                        </span>
                      </div>
                      <p className="text-[var(--text-secondary)]">{f.detail}</p>
                      <p
                        dir="ltr"
                        className="font-mono text-[11.5px] text-[var(--text-tertiary)] break-all ltr-isolate"
                      >
                        {f.snippet}
                      </p>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {/* 6-Stage Probe Checklist */}
            <div className="space-y-2">
              <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                {isZh ? "6 阶段 MCP Streamable HTTP 实测轨迹" : "6-Stage MCP Streamable HTTP Probe Trace"}
              </div>
              <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)]">
                {result.stages.map((st) => (
                  <div
                    key={st.id}
                    className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]"
                  >
                    <div className="flex items-start gap-2.5 min-w-0">
                      {st.status === "pass" ? (
                        <CheckCircle2 className="w-4 h-4 text-[var(--pass-fg)] shrink-0 mt-0.5" />
                      ) : st.status === "fail" ? (
                        <XCircle className="w-4 h-4 text-[var(--fail-fg)] shrink-0 mt-0.5" />
                      ) : (
                        <AlertTriangle className="w-4 h-4 text-[var(--warn-fg)] shrink-0 mt-0.5" />
                      )}
                      <div className="min-w-0">
                        <div className="font-medium text-[var(--text-primary)]">{st.label}</div>
                        <div className="text-[12.5px] text-[var(--text-secondary)]">{st.summary}</div>
                      </div>
                    </div>
                    <div
                      dir="ltr"
                      className="font-mono text-[12px] text-[var(--text-tertiary)] num-tabular ltr-isolate shrink-0"
                    >
                      {st.durationMs}ms
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Expandable Tool Catalog & Schema Drift Fingerprint */}
            {result.catalog.listed && (
              <div className="space-y-2.5 pt-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    aria-expanded={toolsExpanded}
                    onClick={() => setToolsExpanded((v) => !v)}
                    className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:underline underline-offset-4 cursor-pointer"
                  >
                    <span>
                      {isZh
                        ? `查看暴露工具目录 (${result.catalog.toolCount} 个)`
                        : `Inspect Exposed Tools (${result.catalog.toolCount})`}
                    </span>
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        toolsExpanded ? "rotate-180" : ""
                      }`}
                    />
                  </button>
                  {result.catalog.toolsSha256 && (
                    <span
                      dir="ltr"
                      className="font-mono text-[11.5px] text-[var(--text-tertiary)] ltr-isolate"
                    >
                      toolsSha256={result.catalog.toolsSha256.slice(0, 16)}…
                    </span>
                  )}
                </div>

                {toolsExpanded && (
                  <div className="overflow-x-auto rounded-xl border border-[var(--border-hairline)]">
                    <table className="w-full border-collapse text-start text-[12.5px]">
                      <thead>
                        <tr className="border-b border-[var(--border-hairline)] text-[11.5px] text-[var(--text-tertiary)]">
                          <th className="py-2.5 px-3.5 text-start font-medium">Tool</th>
                          <th className="py-2.5 px-3 text-start font-medium">
                            {isZh ? "MCP 行为标注" : "Annotations"}
                          </th>
                          <th className="py-2.5 px-3 text-end font-medium">Tokens</th>
                          <th className="py-2.5 px-3.5 text-end font-medium">
                            {isZh ? "安全审计" : "Audit"}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[var(--border-hairline)]">
                        {result.catalog.tools.map((tool) => (
                          <tr key={tool.name}>
                            <td className="py-2.5 px-3.5 align-top">
                              <div
                                dir="ltr"
                                className="font-mono font-semibold text-[var(--text-primary)] ltr-isolate"
                              >
                                {tool.name}
                              </div>
                              {tool.descriptionPreview && (
                                <div className="text-[12px] text-[var(--text-secondary)] mt-0.5 max-w-md">
                                  {tool.descriptionPreview}
                                </div>
                              )}
                            </td>
                            <td className="py-2.5 px-3 align-top font-mono text-[11.5px] text-[var(--text-secondary)] whitespace-nowrap">
                              {tool.annotations ? (
                                <span dir="ltr" className="ltr-isolate">
                                  ro={String(tool.annotations.readOnlyHint ?? "-")} · idem=
                                  {String(tool.annotations.idempotentHint ?? "-")} · dest=
                                  {String(tool.annotations.destructiveHint ?? "-")}
                                </span>
                              ) : (
                                <span className="text-[var(--text-tertiary)]">none</span>
                              )}
                            </td>
                            <td
                              dir="ltr"
                              className="py-2.5 px-3 align-top text-end font-mono num-tabular text-[var(--text-secondary)] ltr-isolate whitespace-nowrap"
                            >
                              ~{tool.estimatedTokens}
                            </td>
                            <td className="py-2.5 px-3.5 align-top text-end whitespace-nowrap">
                              {tool.poisoningCount > 0 ? (
                                <span className="rounded-full bg-[var(--fail-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--fail-fg)]">
                                  {tool.poisoningCount} {isZh ? "项风险" : "flag(s)"}
                                </span>
                              ) : tool.validInputSchema ? (
                                <span className="rounded-full bg-[var(--pass-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--pass-fg)]">
                                  {isZh ? "干净" : "Clean"}
                                </span>
                              ) : (
                                <span className="rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[11px] font-semibold text-[var(--warn-fg)]">
                                  Schema Warn
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Standard Offline-Recomputable Evidence Card */}
          <EvidenceCardPanel locale={locale} card={result.evidence} />
        </div>
      )}
    </div>
  );
}

export default McpLiveProbePanel;
