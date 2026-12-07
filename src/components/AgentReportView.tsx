import React, { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Code2,
  Copy,
  ExternalLink,
  GitCompareArrows,
  RefreshCw,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import { RUBRIC_WEIGHTS } from "../../packages/core/src/scoring";
import { SITE_URL } from "../../packages/core/src/attribution";
import type { A2AAgentRecord, Grade, RubricScores } from "../../packages/core/src/types";

export interface AgentReportViewProps {
  locale: LocaleCode;
  messages: Messages;
  agent: A2AAgentRecord;
  peerSlugs: string[];
}

type TrendMetric = "latency" | "uptime";
type PillarKey = keyof RubricScores;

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

function formatUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

function formatShortDate(dateStr: string): string {
  if (dateStr.length >= 10) {
    return dateStr.slice(5, 10);
  }
  return dateStr;
}

/**
 * Xcode-neutral JSON syntax highlighter (strictly zero blue).
 * Keys: primary ink Medium; Strings: muted emerald; Numbers/Booleans: muted amber; Punctuation: tertiary gray.
 */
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
        const keyPart = token.slice(0, colonIdx);
        const colonPart = token.slice(colonIdx);
        nodes.push(
          <span key={`k-${keyIdx++}`} className="text-[var(--text-primary)] font-medium">
            {keyPart}
          </span>
        );
        nodes.push(
          <span key={`c-${keyIdx++}`} className="text-[var(--text-tertiary)]">
            {colonPart}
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

function InlineFallbackBadge({ grade, score }: { grade: Grade; score: number }) {
  const rightText = `${grade} ${score.toFixed(1)}`;
  const rightBg = score >= 89 ? "#FFD100" : score >= 77 ? "#1D1D1F" : "#B45309";
  const rightFg = score >= 89 ? "#111111" : "#FFFFFF";
  const leftW = 76;
  const rightW = Math.max(66, Math.round(rightText.length * 7.6 + 18));
  const totalW = leftW + rightW;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={totalW}
      height={24}
      viewBox={`0 0 ${totalW} 24`}
      role="img"
      aria-label={`A2ABench ${rightText}`}
      className="h-[24px] w-auto"
    >
      <clipPath id="report-badge-clip">
        <rect width={totalW} height={24} rx={5} fill="#ffffff" />
      </clipPath>
      <g clipPath="url(#report-badge-clip)">
        <rect width={leftW} height={24} fill="#111111" />
        <rect x={leftW} width={rightW} height={24} fill={rightBg} />
      </g>
      <rect
        x={0.5}
        y={0.5}
        width={totalW - 1}
        height={23}
        rx={4.5}
        fill="none"
        stroke="#111111"
        strokeOpacity={0.14}
      />
      <g
        textAnchor="middle"
        fontFamily="-apple-system, BlinkMacSystemFont, SF Pro Text, sans-serif"
        fontSize={11}
        fontWeight={600}
      >
        <text x={leftW / 2} y={16} fill="#FFD100">
          A2ABench
        </text>
        <text x={leftW + rightW / 2} y={16} fill={rightFg}>
          {rightText}
        </text>
      </g>
    </svg>
  );
}

export default function AgentReportView({
  locale,
  messages,
  agent,
  peerSlugs,
}: AgentReportViewProps) {
  const [trendMetric, setTrendMetric] = useState<TrendMetric>("latency");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [expandedPillar, setExpandedPillar] = useState<PillarKey | null>("protocol");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [badgeImgError, setBadgeImgError] = useState(false);

  const compareIds = peerSlugs[0] ? `${agent.slug},${peerSlugs[0]}` : agent.slug;
  const compareHref = localizePath(locale, `/compare?ids=${encodeURIComponent(compareIds)}`);
  const inspectHref = localizePath(locale, `/inspector?url=${encodeURIComponent(agent.cardUrl)}`);
  const leaderboardHref = localizePath(locale, "/");
  const badgeMarkdown = `[![A2ABench Score](${SITE_URL}/badge/${agent.slug}.svg)](${SITE_URL}/${locale}/agents/${agent.slug})`;

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      // Fallback for restricted clipboard contexts
      const el = document.createElement("textarea");
      el.value = text;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    }
  };

  const handleOpenApiDrawer = () => {
    window.dispatchEvent(
      new CustomEvent("a2abench:open-api-drawer", {
        detail: { slug: agent.slug },
      })
    );
  };

  const paymentSummaryTokens = useMemo(() => {
    const tokens: string[] = [];
    if (agent.payment.supportsX402) tokens.push("x402");
    if (agent.payment.supportsAP2) tokens.push("AP2");
    if (tokens.length === 0) {
      tokens.push(
        agent.payment.pricingModel === "free"
          ? messages.report.freePricing
          : messages.report.enterprisePricing
      );
    }
    return tokens.join(" · ");
  }, [agent.payment, messages.report.enterprisePricing, messages.report.freePricing]);

  // 30-day trend SVG geometry (single-axis, clean Swiss precision)
  const chartData = useMemo(() => {
    const points =
      agent.history30d.length > 0
        ? agent.history30d
        : [{ date: agent.lastProbedAt.slice(0, 10), p95Ms: agent.p95Ms, uptimePct: agent.uptime30d }];

    const values = points.map((p) => (trendMetric === "latency" ? p.p95Ms : p.uptimePct));
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);

    let yMin: number;
    let yMax: number;

    if (trendMetric === "latency") {
      const span = Math.max(40, rawMax - rawMin);
      const pad = Math.ceil(span * 0.25);
      yMin = Math.max(0, Math.floor((rawMin - pad) / 10) * 10);
      yMax = Math.ceil((rawMax + pad) / 10) * 10;
      if (yMax <= yMin) yMax = yMin + 100;
    } else {
      yMax = 100;
      const floor = rawMin >= 99.5 ? 99.4 : rawMin >= 98 ? Math.floor(rawMin - 0.5) : Math.max(90, Math.floor(rawMin - 1));
      yMin = Math.min(floor, 99.8);
    }

    const svgW = 520;
    const svgH = 216;
    const padStart = 54;
    const padEnd = 20;
    const padTop = 18;
    const padBottom = 34;
    const plotW = svgW - padStart - padEnd;
    const plotH = svgH - padTop - padBottom;

    const coords = points.map((pt, idx) => {
      const val = trendMetric === "latency" ? pt.p95Ms : pt.uptimePct;
      const ratioX = points.length === 1 ? 0.5 : idx / (points.length - 1);
      const ratioY = (val - yMin) / Math.max(0.0001, yMax - yMin);
      const x = padStart + ratioX * plotW;
      const y = padTop + plotH - Math.max(0, Math.min(1, ratioY)) * plotH;
      return {
        x,
        y,
        val,
        date: pt.date,
        p95Ms: pt.p95Ms,
        uptimePct: pt.uptimePct,
      };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(" ");

    const areaPath =
      coords.length > 0
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : "";

    const ticks = [0, 1, 2, 3].map((step) => {
      const t = step / 3;
      const value = yMax - t * (yMax - yMin);
      const y = padTop + t * plotH;
      const label =
        trendMetric === "latency" ? `${Math.round(value)}ms` : `${value.toFixed(2)}%`;
      return { y, label };
    });

    return {
      svgW,
      svgH,
      padStart,
      padEnd,
      padTop,
      plotW,
      plotH,
      coords,
      linePath,
      areaPath,
      ticks,
      minVal: rawMin,
      maxVal: rawMax,
      latestVal: values[values.length - 1],
    };
  }, [agent.history30d, agent.lastProbedAt, agent.p95Ms, agent.uptime30d, trendMetric]);

  const pillars = useMemo(
    (): Array<{
      key: PillarKey;
      label: string;
      score: number;
      weightPct: number;
      contribution: number;
      evidence: string[];
      note: string;
    }> => {
      const latencyMin =
        agent.history30d.length > 0
          ? Math.min(...agent.history30d.map((h) => h.p95Ms))
          : agent.p95Ms;
      const latencyMax =
        agent.history30d.length > 0
          ? Math.max(...agent.history30d.map((h) => h.p95Ms))
          : agent.p95Ms;

      return [
        {
          key: "protocol",
          label: messages.report.kpiProtocol,
          score: agent.scores.protocol,
          weightPct: Math.round(RUBRIC_WEIGHTS.protocol * 100),
          contribution: Math.round(agent.scores.protocol * RUBRIC_WEIGHTS.protocol * 10) / 10,
          evidence: [
            `A2A v${agent.protocolVersion} · Transports: ${agent.transports.join(", ")}`,
            `Streaming SSE: ${agent.supportsStreaming ? "Supported" : "Not declared"} · Push Notifications: ${agent.supportsPush ? "Supported" : "Not declared"}`,
            `Canonical Agent Card: ${agent.cardUrl}`,
          ],
          note: agent.benchmarkNotes,
        },
        {
          key: "utility",
          label: messages.report.kpiUtility,
          score: agent.scores.utility,
          weightPct: Math.round(RUBRIC_WEIGHTS.utility * 100),
          contribution: Math.round(agent.scores.utility * RUBRIC_WEIGHTS.utility * 10) / 10,
          evidence: [
            `${agent.skills.length} structured A2A skill(s): ${agent.skills.map((s) => s.id).join(", ") || "None"}`,
            `Primary Domain: ${messages.categories[agent.category]} · Tags: ${agent.tags.slice(0, 5).join(", ")}`,
          ],
          note: agent.summary,
        },
        {
          key: "latency",
          label: messages.report.kpiLatency,
          score: agent.scores.latency,
          weightPct: Math.round(RUBRIC_WEIGHTS.latency * 100),
          contribution: Math.round(agent.scores.latency * RUBRIC_WEIGHTS.latency * 10) / 10,
          evidence: [
            `P50 ${agent.p50Ms}ms · P95 ${agent.p95Ms}ms · P99 ${agent.p99Ms}ms`,
            `30-day observed P95 range: ${latencyMin}ms – ${latencyMax}ms`,
          ],
          note: "Measured from Cloudflare global edge probes against the declared JSON-RPC 2.0 endpoint.",
        },
        {
          key: "reliability",
          label: messages.report.kpiUptime,
          score: agent.scores.reliability,
          weightPct: Math.round(RUBRIC_WEIGHTS.reliability * 100),
          contribution: Math.round(agent.scores.reliability * RUBRIC_WEIGHTS.reliability * 10) / 10,
          evidence: [
            `30d Uptime: ${agent.uptime30d.toFixed(2)}% · Verification Tier: ${agent.verificationTier}`,
            `Data Source: ${agent.dataSource.replace(/_/g, " ")} · Last Probed: ${formatUtcTimestamp(agent.lastProbedAt)}`,
          ],
          note: "Continuous non-destructive health checks tracking HTTP 2xx consistency and valid JSON-RPC responses.",
        },
        {
          key: "security",
          label: messages.report.kpiSecurity,
          score: agent.scores.security,
          weightPct: Math.round(RUBRIC_WEIGHTS.security * 100),
          contribution: Math.round(agent.scores.security * RUBRIC_WEIGHTS.security * 10) / 10,
          evidence: [
            `Auth Schemes: ${agent.authSchemes.length > 0 ? agent.authSchemes.join(", ") : "None declared"}`,
            `Authenticated Extended Card Isolation: ${agent.supportsExtendedCard ? "Enabled" : "Not enabled"}`,
            `HTTPS / TLS Endpoint: ${agent.endpointUrl.startsWith("https://") ? "Verified HTTPS" : "Unverified"}`,
          ],
          note: "Audits TLS posture, explicit securitySchemes declarations, and privileged extended card gating.",
        },
        {
          key: "payment",
          label: messages.report.kpiPayment,
          score: agent.scores.payment,
          weightPct: Math.round(RUBRIC_WEIGHTS.payment * 100),
          contribution: Math.round(agent.scores.payment * RUBRIC_WEIGHTS.payment * 10) / 10,
          evidence: [
            `x402 HTTP 402: ${agent.payment.supportsX402 ? "Supported" : "No"} · AP2 Spend Mandates: ${agent.payment.supportsAP2 ? "Supported" : "No"}`,
            `Settlement Rails: ${agent.payment.settlementRails.length > 0 ? agent.payment.settlementRails.join(", ") : "None"}`,
            `AP2 Budget Caps: ${agent.payment.mandateCapsSupported ? "Enforced" : "Not declared"} · Idempotent Refunds: ${agent.payment.refundIdempotent ? "Verified" : "Not declared"}`,
          ],
          note:
            agent.payment.pricePerTaskUsd !== null
              ? `Published transparent task unit price: $${agent.payment.pricePerTaskUsd} USD per task.`
              : `Pricing model: ${agent.payment.pricingModel}.`,
        },
      ];
    },
    [agent, messages.categories, messages.report]
  );

  const highlightedJson = useMemo(() => renderHighlightedJson(agent.sampleCard), [agent.sampleCard]);

  const activePoint =
    hoveredIndex !== null && chartData.coords[hoveredIndex]
      ? chartData.coords[hoveredIndex]
      : chartData.coords[chartData.coords.length - 1];

  return (
    <div className="space-y-12 sm:space-y-14">
      {/* Top Breadcrumb & Freshness */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <a
          href={leaderboardHref}
          className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          <span>{messages.report.backToLeaderboard}</span>
        </a>
        <div className="text-[13px] font-normal text-[var(--text-tertiary)] flex items-center gap-2">
          <span>{messages.report.lastProbed}</span>
          <span className="font-extralight text-[var(--border-strong)]">/</span>
          <span className="num-tabular">{formatUtcTimestamp(agent.lastProbedAt)}</span>
        </div>
      </div>

      {/* 1. Decision Header Card */}
      <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-7">
          {/* Start side */}
          <div className="min-w-0 flex-1 space-y-4">
            {/* Quiet Verification & Metadata Line (Zero Pill Soup) */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px]">
              <span className="inline-flex items-center gap-2">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    agent.verificationTier === "L2"
                      ? "bg-[var(--pass-dot)]"
                      : "bg-[var(--text-tertiary)]"
                  }`}
                />
                <span
                  className={
                    agent.verificationTier === "L2"
                      ? "font-medium text-[var(--text-secondary)]"
                      : "font-normal text-[var(--text-tertiary)]"
                  }
                >
                  {messages.tiers[agent.verificationTier]}
                </span>
              </span>
              <span className="font-extralight text-[var(--text-tertiary)]">/</span>
              <span className="font-normal text-[var(--text-secondary)]">
                {messages.categories[agent.category]}
              </span>
              <span className="font-extralight text-[var(--text-tertiary)]">/</span>
              <span className="font-mono text-[12.5px] text-[var(--text-secondary)] ltr-isolate">
                A2A v{agent.protocolVersion}
              </span>
              <span className="font-extralight text-[var(--text-tertiary)]">/</span>
              <span className="font-medium text-[var(--text-secondary)] ltr-isolate">
                {paymentSummaryTokens}
              </span>
            </div>

            {/* Agent Name & Provider */}
            <div className="space-y-1.5">
              <h1 className="text-[26px] sm:text-[28px] font-semibold tracking-[-0.025em] leading-[1.22] text-[var(--text-primary)]">
                {agent.name}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px]">
                <a
                  href={agent.providerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <span>{agent.provider}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                </a>
                <span className="font-extralight text-[var(--text-tertiary)]">|</span>
                <span className="text-[var(--text-tertiary)] font-normal ltr-isolate">
                  {agent.slug}
                </span>
              </div>
            </div>

            <p className="text-[15px] leading-[1.72] font-normal text-[var(--text-body)] max-w-2xl">
              {agent.summary}
            </p>

            {/* Copyable Monospace Agent Card URL (Zero Overlap) */}
            <div className="pt-1">
              <div className="inline-flex max-w-full items-center gap-3 ps-3.5 pe-2 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <span
                  dir="ltr"
                  className="text-[13px] font-mono text-[var(--text-secondary)] truncate ltr-isolate"
                  title={agent.cardUrl}
                >
                  {agent.cardUrl}
                </span>
                <button
                  type="button"
                  onClick={() => copyText("cardUrl", agent.cardUrl)}
                  className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12.5px] font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                >
                  {copiedKey === "cardUrl" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                      <span>{messages.table.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      <span>{messages.table.copyCard}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* End side: Composite Score + Actions */}
          <div className="flex flex-col items-start lg:items-end justify-between gap-6 shrink-0 lg:min-w-[280px]">
            <div className="flex items-baseline gap-3">
              <div className="flex items-baseline">
                <span className="text-[40px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                  {agent.compositeScore.toFixed(1)}
                </span>
                <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                  /100
                </span>
              </div>
              <span
                className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[13px] font-semibold num-tabular ${getGradeBadgeClasses(
                  agent.grade
                )}`}
              >
                {agent.grade}
              </span>
            </div>

            <div className="flex flex-wrap items-center lg:justify-end gap-2.5">
              <a
                href={compareHref}
                className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px]"
              >
                <GitCompareArrows className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>+ {messages.nav.compare}</span>
              </a>
              <a
                href={inspectHref}
                className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px]"
              >
                <RefreshCw className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>Re-Inspect</span>
              </a>
              <button
                type="button"
                onClick={handleOpenApiDrawer}
                className="btn-brand inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13.5px] cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Agent API / x402</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 5-Card Generous KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-5">
        {/* Protocol */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiProtocol}
          </span>
          <div>
            <div className="flex items-baseline">
              <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                {agent.scores.protocol.toFixed(0)}
              </span>
              <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                /100
              </span>
            </div>
            <p className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)] truncate ltr-isolate">
              {agent.transports.join(" · ")}
            </p>
          </div>
        </div>

        {/* Task Utility */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiUtility}
          </span>
          <div>
            <div className="flex items-baseline">
              <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                {agent.scores.utility.toFixed(0)}
              </span>
              <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                /100
              </span>
            </div>
            <p className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)]">
              <span className="num-tabular">{agent.skills.length}</span> {messages.report.skillsTitle}
            </p>
          </div>
        </div>

        {/* P95 Latency */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiLatency}
          </span>
          <div>
            <div className="flex items-baseline">
              <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                {agent.p95Ms}
              </span>
              <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)]">
                ms
              </span>
            </div>
            <p className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)] num-tabular">
              P50 {agent.p50Ms}ms · P99 {agent.p99Ms}ms
            </p>
          </div>
        </div>

        {/* 30d Uptime */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiUptime}
          </span>
          <div>
            <div className="flex items-baseline">
              <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                {agent.uptime30d.toFixed(2)}
              </span>
              <span className="ms-0.5 text-[14px] font-extralight text-[var(--text-tertiary)]">
                %
              </span>
            </div>
            <p className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)]">
              {messages.report.kpiSecurity}:{" "}
              <span className="num-tabular">{agent.scores.security}</span>
              <span className="font-extralight">/100</span>
            </p>
          </div>
        </div>

        {/* A2A Payment */}
        <div className="col-span-2 lg:col-span-1 p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiPayment}
          </span>
          <div>
            {agent.payment.pricePerTaskUsd !== null ? (
              <div className="flex items-baseline">
                <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                  ${agent.payment.pricePerTaskUsd}
                </span>
                <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)]">
                  /task
                </span>
              </div>
            ) : (
              <div className="flex items-baseline">
                <span className="text-[28px] sm:text-[32px] leading-none font-light tracking-[-0.02em] text-[var(--text-primary)]">
                  {agent.payment.pricingModel === "free"
                    ? messages.report.freePricing
                    : messages.report.enterprisePricing}
                </span>
              </div>
            )}
            <p className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)] ltr-isolate">
              {paymentSummaryTokens} · <span className="num-tabular">{agent.scores.payment}</span>
              <span className="font-extralight">/100</span>
            </p>
          </div>
        </div>
      </section>

      {/* 3. 2-Column Analytics Section: Single-Axis Trend + Expandable 6-Pillar Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Card: 30-Day Trend Chart (Single-Axis Segmented Toggle) */}
        <div className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {messages.report.trendTitle}
              </h2>
              {activePoint && (
                <p className="mt-1 text-[13px] font-normal text-[var(--text-secondary)] num-tabular">
                  {activePoint.date} ·{" "}
                  {trendMetric === "latency"
                    ? `${activePoint.p95Ms} ms`
                    : `${activePoint.uptimePct.toFixed(2)}%`}
                </p>
              )}
            </div>

            {/* Apple Segmented Control */}
            <div
              role="tablist"
              aria-label="Trend metric"
              className="apple-segmented inline-flex items-center gap-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={trendMetric === "latency"}
                onClick={() => {
                  setTrendMetric("latency");
                  setHoveredIndex(null);
                }}
                className={`px-3 py-1.5 rounded-[7px] text-[12.5px] transition-all cursor-pointer ${
                  trendMetric === "latency"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                }`}
              >
                {messages.report.kpiLatency} (ms)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={trendMetric === "uptime"}
                onClick={() => {
                  setTrendMetric("uptime");
                  setHoveredIndex(null);
                }}
                className={`px-3 py-1.5 rounded-[7px] text-[12.5px] transition-all cursor-pointer ${
                  trendMetric === "uptime"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                }`}
              >
                {messages.report.kpiUptime} (%)
              </button>
            </div>
          </div>

          {/* Responsive Single-Axis SVG Chart */}
          <div dir="ltr" className="w-full">
            <svg
              viewBox={`0 0 ${chartData.svgW} ${chartData.svgH}`}
              className="w-full h-auto overflow-visible"
              role="img"
              aria-label={
                trendMetric === "latency"
                  ? "30-day P95 latency trend chart"
                  : "30-day uptime percentage trend chart"
              }
            >
              {/* Horizontal Hairline Gridlines & Y-Axis Labels */}
              {chartData.ticks.map((tick, idx) => (
                <g key={idx}>
                  <line
                    x1={chartData.padStart}
                    x2={chartData.svgW - chartData.padEnd}
                    y1={tick.y}
                    y2={tick.y}
                    stroke="var(--border-hairline)"
                    strokeWidth={1}
                  />
                  <text
                    x={chartData.padStart - 10}
                    y={tick.y + 4}
                    textAnchor="end"
                    fontSize={11}
                    fill="var(--text-tertiary)"
                    fontFamily="var(--font-mono)"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}

              {/* Subtle Area Under Curve */}
              {chartData.areaPath && (
                <path
                  d={chartData.areaPath}
                  fill={trendMetric === "latency" ? "var(--text-primary)" : "var(--pass-dot)"}
                  fillOpacity={trendMetric === "latency" ? 0.045 : 0.08}
                />
              )}

              {/* Crisp 1.5px Trend Stroke */}
              {chartData.linePath && (
                <path
                  d={chartData.linePath}
                  fill="none"
                  stroke={trendMetric === "latency" ? "var(--text-primary)" : "var(--pass-dot)"}
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Interactive Data Points & X-Axis Dates */}
              {chartData.coords.map((pt, idx) => {
                const isActive =
                  hoveredIndex === idx ||
                  (hoveredIndex === null && idx === chartData.coords.length - 1);
                return (
                  <g
                    key={pt.date}
                    onMouseEnter={() => setHoveredIndex(idx)}
                    onMouseLeave={() => setHoveredIndex(null)}
                    className="cursor-pointer"
                  >
                    <circle cx={pt.x} cy={pt.y} r={14} fill="transparent" />
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isActive ? 4 : 2.75}
                      fill={
                        isActive
                          ? trendMetric === "latency"
                            ? "var(--text-primary)"
                            : "var(--pass-dot)"
                          : "var(--bg-surface)"
                      }
                      stroke={trendMetric === "latency" ? "var(--text-primary)" : "var(--pass-dot)"}
                      strokeWidth={1.5}
                    />
                    <text
                      x={pt.x}
                      y={chartData.svgH - 8}
                      textAnchor="middle"
                      fontSize={11}
                      fill={isActive ? "var(--text-primary)" : "var(--text-tertiary)"}
                      fontFamily="var(--font-mono)"
                    >
                      {formatShortDate(pt.date)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          {/* Chart Summary Strip */}
          <div className="pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4 text-[13px]">
            <div className="flex items-center gap-5">
              <div>
                <span className="text-[var(--text-tertiary)] me-1.5">Min</span>
                <span className="font-medium text-[var(--text-primary)] num-tabular">
                  {trendMetric === "latency"
                    ? `${chartData.minVal}ms`
                    : `${chartData.minVal.toFixed(2)}%`}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-tertiary)] me-1.5">Max</span>
                <span className="font-medium text-[var(--text-primary)] num-tabular">
                  {trendMetric === "latency"
                    ? `${chartData.maxVal}ms`
                    : `${chartData.maxVal.toFixed(2)}%`}
                </span>
              </div>
            </div>
            <div className="text-[var(--text-tertiary)] font-normal">
              Latest:{" "}
              <span className="font-medium text-[var(--text-primary)] num-tabular">
                {trendMetric === "latency"
                  ? `${chartData.latestVal}ms`
                  : `${chartData.latestVal.toFixed(2)}%`}
              </span>
            </div>
          </div>
        </div>

        {/* Right Card: Expandable 6-Pillar Breakdown */}
        <div className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col gap-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {messages.report.pillarsTitle}
            </h2>
            <span className="text-[12.5px] font-normal text-[var(--text-tertiary)]">
              {messages.hero.trustRubric}
            </span>
          </div>

          <div className="space-y-1.5">
            {pillars.map((pillar) => {
              const isSelected = expandedPillar === pillar.key;
              return (
                <div key={pillar.key} className="rounded-xl">
                  <button
                    type="button"
                    aria-expanded={isSelected}
                    onClick={() => setExpandedPillar(isSelected ? null : pillar.key)}
                    className={`w-full text-start px-3.5 py-3 rounded-xl transition-colors cursor-pointer ${
                      isSelected ? "bg-[var(--bg-subtle)]" : "hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                          {pillar.label}
                        </span>
                        <span className="text-[12px] font-light text-[var(--text-tertiary)] num-tabular">
                          ({pillar.weightPct}%)
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[14.5px] font-medium text-[var(--text-primary)] num-tabular">
                          {pillar.score.toFixed(0)}
                          <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)]">
                            /100
                          </span>
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-[var(--text-tertiary)] transition-transform duration-150 ${
                            isSelected ? "rotate-180 text-[var(--text-primary)]" : ""
                          }`}
                        />
                      </div>
                    </div>

                    {/* Borderless 5px Hairline Track — Sleek Ink Fill (Meituan Yellow when selected!) */}
                    <div className="mt-2.5 h-[5px] w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isSelected ? "bg-[var(--brand-yellow)]" : "bg-[var(--text-primary)]"
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, pillar.score))}%` }}
                      />
                    </div>
                  </button>

                  {/* Inline Expanded Audit Evidence Panel */}
                  {isSelected && (
                    <div className="mt-2 mb-2 px-4 py-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                        <span className="font-medium text-[var(--text-primary)]">
                          Audit Evidence
                        </span>
                        <span className="font-normal text-[var(--text-secondary)] num-tabular">
                          Weight {pillar.weightPct}% → +{pillar.contribution.toFixed(1)} pts
                        </span>
                      </div>
                      <ul className="space-y-1.5 text-[13.5px] leading-[1.65] text-[var(--text-body)]">
                        {pillar.evidence.map((line, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-2 w-1 h-1 rounded-full bg-[var(--text-tertiary)] shrink-0" />
                            <span className="break-all">{line}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="pt-2 border-t border-[var(--border-hairline)] text-[13px] leading-[1.65] text-[var(--text-secondary)]">
                        {pillar.note}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Skills & Quick Facts + Live SVG Badge Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Skills & Technical Facts (7 cols) */}
        <div className="lg:col-span-7 p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {messages.report.skillsTitle}
            </h2>
            <span className="text-[13px] font-light text-[var(--text-tertiary)] num-tabular">
              ({agent.skills.length})
            </span>
          </div>

          <div className="divide-y divide-[var(--border-hairline)]">
            {agent.skills.map((skill) => (
              <div key={skill.id} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                    {skill.name}
                  </h3>
                  <code
                    dir="ltr"
                    className="text-[12.5px] font-mono text-[var(--text-tertiary)] ltr-isolate"
                  >
                    {skill.id}
                  </code>
                </div>
                <p className="text-[14.5px] leading-[1.72] font-normal text-[var(--text-body)]">
                  {skill.description}
                </p>
                {skill.tags && skill.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[12.5px] text-[var(--text-tertiary)]">
                    {skill.tags.map((tag) => (
                      <span key={tag} className="ltr-isolate">
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Technical Quick Facts */}
          <div className="pt-6 border-t border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
                {messages.report.endpointUrl}
              </span>
              <div className="flex items-center gap-2">
                <code
                  dir="ltr"
                  className="text-[13px] font-mono text-[var(--text-primary)] truncate ltr-isolate"
                  title={agent.endpointUrl}
                >
                  {agent.endpointUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyText("endpoint", agent.endpointUrl)}
                  className="shrink-0 p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                  aria-label={messages.report.copyEndpoint}
                >
                  {copiedKey === "endpoint" ? (
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
                {messages.compare.rowAuth}
              </span>
              <p className="text-[14px] font-normal text-[var(--text-primary)]">
                {agent.authSchemes.length > 0 ? agent.authSchemes.join(" · ") : "None"}
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
                {messages.payments.railsLabel}
              </span>
              <p className="text-[14px] font-normal text-[var(--text-primary)] ltr-isolate">
                {agent.payment.settlementRails.length > 0
                  ? agent.payment.settlementRails.join(" · ")
                  : "—"}
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
                Protocol Controls
              </span>
              <p className="text-[13.5px] font-normal text-[var(--text-body)]">
                {agent.supportsStreaming ? "SSE Streaming" : "Sync HTTP"} ·{" "}
                {agent.supportsExtendedCard ? "Extended Card" : "Standard Card"} ·{" "}
                {agent.payment.refundIdempotent ? "Idempotent Refund" : "Standard Settlement"}
              </p>
            </div>
          </div>
        </div>

        {/* Live SVG Badge Card (5 cols) */}
        <div className="lg:col-span-5 p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {messages.report.badgeTitle}
            </h2>
            <p className="text-[14px] leading-[1.7] font-normal text-[var(--text-secondary)]">
              {messages.report.badgeDesc}
            </p>
          </div>

          <div className="p-6 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-col items-center justify-center gap-3">
            {!badgeImgError ? (
              <img
                src={`/badge/${agent.slug}.svg`}
                alt={`A2ABench ${agent.name} ${agent.grade} ${agent.compositeScore.toFixed(1)}`}
                className="h-[24px] w-auto"
                onError={() => setBadgeImgError(true)}
              />
            ) : (
              <InlineFallbackBadge grade={agent.grade} score={agent.compositeScore} />
            )}
            <span className="text-[12px] font-mono text-[var(--text-tertiary)] ltr-isolate">
              /badge/{agent.slug}.svg
            </span>
          </div>

          {/* Copyable Markdown Snippet — Dedicated Header Row so Copy Button NEVER overlaps URL */}
          <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border-hairline)]">
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                README Markdown
              </span>
              <button
                type="button"
                onClick={() => copyText("badgeMd", badgeMarkdown)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                {copiedKey === "badgeMd" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                    <span>{messages.cite.copiedBtn}</span>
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
              className="p-4 text-[12.5px] font-mono leading-[1.68] text-[var(--text-body)] overflow-x-auto"
            >
              <code>{badgeMarkdown}</code>
            </pre>
          </div>

          <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-tertiary)]">
            <ShieldCheck className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
            <span>CC BY 4.0 · Source: A2ABench (https://a2abench.com)</span>
          </div>
        </div>
      </section>

      {/* 5. Raw agent-card.json Viewer */}
      <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Code2 className="w-4 h-4 text-[var(--text-secondary)]" />
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {messages.report.rawCardTitle}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={`/agents/${agent.slug}.md`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px]"
            >
              <span>Compact .md</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            </a>
            <button
              type="button"
              onClick={() => copyText("rawJson", JSON.stringify(agent.sampleCard, null, 2))}
              className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] cursor-pointer"
            >
              {copiedKey === "rawJson" ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                  <span>{messages.table.copied}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>Copy JSON</span>
                </>
              )}
            </button>
          </div>
        </div>

        <pre
          dir="ltr"
          className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13px] font-mono leading-[1.68] overflow-x-auto"
        >
          <code>{highlightedJson}</code>
        </pre>

        {/* Bottom quick link to explore peer comparison */}
        {peerSlugs.length > 0 && (
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-[13.5px]">
            <span className="text-[var(--text-secondary)]">{messages.report.compareWith}</span>
            <a
              href={compareHref}
              className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] hover:underline"
            >
              <span>{messages.table.openCompare}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </a>
          </div>
        )}
      </section>
    </div>
  );
}
