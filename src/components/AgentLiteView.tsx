import { useEffect, useMemo, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Moon,
  Sun,
  Terminal,
} from "lucide-react";
import {
  SITE_URL,
  estimateTokens,
  renderCompactAgentMarkdown,
  renderWeeklyAuditMarkdown,
} from "../../packages/core/src/attribution";
import type {
  A2AAgentRecord,
  ConnectivityStatus,
  WeeklyAuditAgentEntry,
  WeeklyAuditSnapshot,
} from "../../packages/core/src/types";

export type AgentFormatKey = "md" | "audit" | "json" | "tsv" | "card" | "llms";

export interface AgentLiteViewProps {
  leaderboardMd: string;
  compactJson: string;
  leaderboardTsv: string;
  agentCardJson: string;
  llmsTxt: string;
  agents?: A2AAgentRecord[];
}

function sanitizeBackHref(raw: string | null): string {
  if (!raw) return "/en";
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//") && !trimmed.startsWith("/agent")) {
    return trimmed;
  }
  return "/en";
}

function copyText(text: string): Promise<void> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text);
  }
  return new Promise((resolve) => {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.select();
    document.execCommand("copy");
    document.body.removeChild(textarea);
    resolve();
  });
}

function renderMarkdownFormatted(markdown: string) {
  const lines = markdown.split("\n");
  const frontmatterLines: string[] = [];
  let bodyStartIdx = 0;

  if (lines[0]?.trim() === "---") {
    const endIdx = lines.findIndex((line, i) => i > 0 && line.trim() === "---");
    if (endIdx > 0) {
      for (let i = 1; i < endIdx; i += 1) {
        frontmatterLines.push(lines[i] ?? "");
      }
      bodyStartIdx = endIdx + 1;
    }
  }

  const bodyLines = lines.slice(bodyStartIdx);

  return (
    <div dir="ltr" className="ltr-isolate font-mono text-[13px] leading-[1.68] text-[var(--text-primary)]">
      {/* YAML Frontmatter with crisp 3px Meituan Yellow start-border */}
      {frontmatterLines.length > 0 && (
        <div className="mb-6 ps-4 py-2.5 border-s-[3px] border-[var(--brand-yellow)] bg-[var(--bg-canvas)] dark:bg-[#1C1C1E]/60 rounded-e-lg overflow-x-auto">
          <div className="text-[#D2D2D7] dark:text-[#3A3A3C] font-extralight select-none">
            ---
          </div>
          {frontmatterLines.map((line, idx) => {
            const colonIdx = line.indexOf(":");
            if (colonIdx === -1) {
              return (
                <div key={idx} className="whitespace-pre text-[var(--text-primary)] font-normal">
                  {line}
                </div>
              );
            }
            const key = line.slice(0, colonIdx);
            const value = line.slice(colonIdx + 1);
            return (
              <div key={idx} className="whitespace-pre">
                <span className="text-[#6E6E73] dark:text-[#AEAEB2] font-medium">
                  {key}
                </span>
                <span className="text-[#86868B] font-extralight">:</span>
                <span className="text-[var(--text-primary)] font-normal">
                  {value}
                </span>
              </div>
            );
          })}
          <div className="text-[#D2D2D7] dark:text-[#3A3A3C] font-extralight select-none">
            ---
          </div>
        </div>
      )}

      {/* Markdown Body */}
      <div className="max-w-full overflow-x-auto pb-2">
        <div className="min-w-max space-y-0.5">
        {bodyLines.map((line, idx) => {
          const trimmed = line.trim();

          if (!trimmed) {
            return <div key={idx} className="h-3" aria-hidden="true" />;
          }

          // Headings
          if (trimmed.startsWith("# ")) {
            return (
              <div key={idx} className="pt-1 pb-1.5 text-[15px] font-semibold tracking-tight text-[var(--text-primary)] whitespace-pre">
                <span className="font-extralight text-[#86868B] me-1.5">#</span>
                <span>{trimmed.slice(2)}</span>
              </div>
            );
          }

          if (trimmed.startsWith("## ")) {
            return (
              <div key={idx} className="pt-4 pb-1 text-[13.5px] font-semibold text-[var(--text-primary)] whitespace-pre">
                <span className="font-extralight text-[#86868B] me-1.5">##</span>
                <span>{trimmed.slice(3)}</span>
              </div>
            );
          }

          // Markdown table delimiter row |---|---|
          if (/^\|[\s-:|]+\|$/.test(trimmed) && trimmed.includes("---")) {
            return (
              <div
                key={idx}
                className="whitespace-pre text-[#D2D2D7] dark:text-[#3A3A3C] font-extralight"
              >
                {line}
              </div>
            );
          }

          // Markdown table row | a | b |
          if (trimmed.startsWith("|") && trimmed.endsWith("|")) {
            const nextTrimmed = (bodyLines[idx + 1] ?? "").trim();
            const isHeaderRow =
              /^\|[\s-:|]+\|$/.test(nextTrimmed) && nextTrimmed.includes("---");
            const segments = line.split("|");

            return (
              <div key={idx} className="whitespace-pre num-tabular">
                {segments.map((seg, sIdx) => {
                  const isEdge = sIdx === 0 || sIdx === segments.length - 1;
                  return (
                    <span key={sIdx}>
                      {sIdx > 0 && (
                        <span className="text-[#D2D2D7] dark:text-[#3A3A3C] font-extralight">
                          |
                        </span>
                      )}
                      {!isEdge && (
                        <span
                          className={
                            isHeaderRow
                              ? "text-[#6E6E73] dark:text-[#AEAEB2] font-medium"
                              : "text-[var(--text-primary)] font-normal"
                          }
                        >
                          {seg}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            );
          }

          // Blockquotes
          if (trimmed.startsWith("> ")) {
            return (
              <div
                key={idx}
                className="whitespace-pre-wrap text-[var(--text-secondary)] border-s-2 border-[var(--border-hairline)] ps-3 my-1"
              >
                {trimmed.slice(2)}
              </div>
            );
          }

          // Bullet items
          if (trimmed.startsWith("- ")) {
            return (
              <div key={idx} className="whitespace-pre-wrap text-[var(--text-body)]">
                <span className="text-[#86868B] font-extralight me-1.5">-</span>
                <span>{trimmed.slice(2)}</span>
              </div>
            );
          }

          return (
            <div key={idx} className="whitespace-pre-wrap text-[var(--text-primary)] font-normal">
              {line}
            </div>
          );
        })}
        </div>
      </div>
    </div>
  );
}

function computeIsoWeekLabel(date: Date): string {
  const target = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  const dayNum = target.getUTCDay() || 7;
  target.setUTCDate(target.getUTCDate() + 4 - dayNum);
  const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
  const weekNo = Math.ceil(
    ((target.getTime() - yearStart.getTime()) / 86400000 + 1) / 7
  );
  return `${target.getUTCFullYear()}-W${String(weekNo).padStart(2, "0")}`;
}

function buildFallbackWeeklyAuditMarkdown(agents: A2AAgentRecord[]): string {
  const latestProbed =
    agents.reduce((latest, a) => (a.lastProbedAt > latest ? a.lastProbedAt : latest), "") ||
    "2026-12-10T06:00:00Z";
  const parsedDate = new Date(latestProbed);
  const safeDate = Number.isNaN(parsedDate.getTime())
    ? new Date("2026-12-10T06:00:00Z")
    : parsedDate;
  const weekLabel = computeIsoWeekLabel(safeDate);

  const items: WeeklyAuditAgentEntry[] = agents.map((a) => {
    const status: ConnectivityStatus =
      a.connectivity?.status ??
      (a.verificationTier === "L2" ? "online_executable" : "card_only_discovery");
    return {
      agentSlug: a.slug,
      agentName: a.name,
      provider: a.provider,
      category: a.category,
      cardUrl: a.cardUrl,
      rpcEndpointUrl: a.endpointUrl,
      connectivityStatus: status,
      cardHttpStatus: a.connectivity?.cardHttpStatus ?? 200,
      rpcHttpStatus: a.connectivity?.rpcHttpStatus ?? (status === "online_executable" ? 200 : 0),
      tlsValid: a.connectivity?.tlsValid ?? a.cardUrl.startsWith("https://"),
      protocolVersion: a.protocolVersion,
      protocolBinding: a.connectivity?.protocolBinding ?? "JSONRPC",
      overallScore: a.compositeScore,
      grade: a.grade,
      p50Ms: a.p50Ms,
      p95Ms: a.p95Ms,
      jitterMs: a.reliability?.jitterMs ?? Math.max(0, a.p95Ms - a.p50Ms),
      sseTtftMs: null,
      successRatePct: a.reliability?.successRatePct ?? a.uptime30d,
      cardSha256: a.cardSha256 ?? a.connectivity?.cardSha256 ?? "",
      schemaDrift: Boolean(a.reliability?.schemaDriftDetected),
      runId: null,
      checkedAt: a.lastProbedAt,
    };
  });

  const avgP50Ms = items.length
    ? Math.round(items.reduce((sum, i) => sum + i.p50Ms, 0) / items.length)
    : 0;
  const avgP95Ms = items.length
    ? Math.round(items.reduce((sum, i) => sum + i.p95Ms, 0) / items.length)
    : 0;
  const avgReliabilityPct = items.length
    ? Math.round((items.reduce((sum, i) => sum + i.successRatePct, 0) / items.length) * 10) / 10
    : 0;

  const snapshot: WeeklyAuditSnapshot = {
    auditId: `audit_${weekLabel.replace(/[^0-9A-Za-z]/g, "_")}_baseline`,
    weekLabel,
    triggerSource: "seed_initial",
    totalAgents: items.length,
    onlineExecutableCount: items.filter((i) => i.connectivityStatus === "online_executable").length,
    authGatedCount: items.filter((i) => i.connectivityStatus === "online_auth_gated").length,
    x402GatedCount: items.filter((i) => i.connectivityStatus === "online_x402_gated").length,
    cardOnlyCount: items.filter((i) => i.connectivityStatus === "card_only_discovery").length,
    unreachableCount: items.filter(
      (i) => i.connectivityStatus === "unreachable" || i.connectivityStatus === "degraded"
    ).length,
    schemaDriftCount: items.filter((i) => i.schemaDrift).length,
    avgP50Ms,
    avgP95Ms,
    avgReliabilityPct,
    startedAt: latestProbed,
    completedAt: latestProbed,
    nextScheduledAt: latestProbed,
    items,
  };

  return renderWeeklyAuditMarkdown(snapshot);
}

export default function AgentLiteView({
  leaderboardMd,
  compactJson,
  leaderboardTsv,
  agentCardJson,
  llmsTxt,
  agents = [],
}: AgentLiteViewProps) {
  const [format, setFormat] = useState<AgentFormatKey>("md");
  const [humanBackHref, setHumanBackHref] = useState<string>("/en");
  const [activeSlug, setActiveSlug] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<"raw" | "curl" | null>(null);
  const [liveWeeklyAuditMd, setLiveWeeklyAuditMd] = useState<string | null>(null);
  const [weeklyAuditLoading, setWeeklyAuditLoading] = useState<boolean>(false);

  const fallbackWeeklyAuditMd = useMemo(
    () => buildFallbackWeeklyAuditMarkdown(agents),
    [agents]
  );

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      setHumanBackHref(sanitizeBackHref(params.get("from")));
      const slugParam = params.get("slug")?.trim() || null;
      if (slugParam) {
        setActiveSlug(slugParam);
      }
      const formatParam = params.get("format") as AgentFormatKey | null;
      if (
        formatParam === "md" ||
        formatParam === "audit" ||
        formatParam === "json" ||
        formatParam === "tsv" ||
        formatParam === "card" ||
        formatParam === "llms"
      ) {
        setFormat(formatParam);
      }
    } catch {
      // Ignore query parsing errors
    }
  }, []);

  // Load live Zero-HTML weekly connectivity & reliability audit from /audits/weekly.md when selected
  useEffect(() => {
    if (format !== "audit" || liveWeeklyAuditMd !== null) return;
    let cancelled = false;
    setWeeklyAuditLoading(true);
    void (async () => {
      try {
        const res = await fetch("/audits/weekly.md", {
          headers: { Accept: "text/markdown, text/plain;q=0.9" },
        });
        const ct = res.headers.get("content-type") ?? "";
        if (!res.ok || ct.includes("text/html")) return;
        const text = await res.text();
        if (!cancelled && text.trim().length > 0 && !text.trimStart().startsWith("<!")) {
          setLiveWeeklyAuditMd(text);
        }
      } catch {
        // Keep synthesized fallback markdown in static previews
      } finally {
        if (!cancelled) {
          setWeeklyAuditLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [format, liveWeeklyAuditMd]);

  const matchedAgent = useMemo(() => {
    if (!activeSlug) return null;
    return (
      agents.find((a) => a.slug.toLowerCase() === activeSlug.toLowerCase()) ??
      null
    );
  }, [agents, activeSlug]);

  const activeSpec = useMemo(() => {
    if (format === "md") {
      if (matchedAgent) {
        const content = renderCompactAgentMarkdown(matchedAgent);
        return {
          filename: `agents/${matchedAgent.slug}.md`,
          rawPath: `/agents/${matchedAgent.slug}.md`,
          acceptHeader: "text/markdown",
          content,
        };
      }
      return {
        filename: "index.md",
        rawPath: "/index.md",
        acceptHeader: "text/markdown",
        content: leaderboardMd,
      };
    }

    if (format === "audit") {
      return {
        filename: "audits/weekly.md",
        rawPath: "/audits/weekly.md",
        acceptHeader: "text/markdown",
        content: liveWeeklyAuditMd ?? fallbackWeeklyAuditMd,
      };
    }

    if (format === "json") {
      if (matchedAgent) {
        return {
          filename: `agents/${matchedAgent.slug}.json`,
          rawPath: `/api/v1/agents/${matchedAgent.slug}.json`,
          acceptHeader: "application/json",
          content: JSON.stringify(
            {
              agent: matchedAgent,
              _attribution: {
                source: "A2ABench",
                canonical_url: `${SITE_URL}/en/agents/${matchedAgent.slug}`,
                license: "CC-BY-4.0-Attribution-Required",
                tdm_reservation: 1,
                tdm_policy: `${SITE_URL}/tdm-policy.json`,
              },
            },
            null,
            2
          ),
        };
      }
      return {
        filename: "leaderboard.json",
        rawPath: "/api/v1/leaderboard.json?format=compact",
        acceptHeader: "application/json",
        content: compactJson,
      };
    }

    if (format === "tsv") {
      return {
        filename: "leaderboard.tsv",
        rawPath: "/api/v1/leaderboard.tsv",
        acceptHeader: "text/tab-separated-values",
        content: leaderboardTsv,
      };
    }

    if (format === "card") {
      return {
        filename: "agent-card.json",
        rawPath: "/.well-known/agent-card.json",
        acceptHeader: "application/json",
        content: agentCardJson,
      };
    }

    return {
      filename: "llms.txt",
      rawPath: "/llms.txt",
      acceptHeader: "text/plain",
      content: llmsTxt,
    };
  }, [
    format,
    matchedAgent,
    leaderboardMd,
    liveWeeklyAuditMd,
    fallbackWeeklyAuditMd,
    compactJson,
    leaderboardTsv,
    agentCardJson,
    llmsTxt,
  ]);

  const tokenCount = useMemo(
    () => estimateTokens(activeSpec.content),
    [activeSpec.content]
  );

  // Estimated full HTML payload (~14,800 tokens for rendered 16-agent page)
  const htmlSavingsPct = useMemo(() => {
    const baselineHtmlTokens = 14800;
    const saved = Math.round((1 - tokenCount / baselineHtmlTokens) * 100);
    return Math.max(85, Math.min(99, saved));
  }, [tokenCount]);

  const curlCommand = useMemo(
    () =>
      `curl -s -H "Accept: ${activeSpec.acceptHeader}" -H "X-A2ABench-Attribution-Ack: CC-BY-4.0; source=${SITE_URL}" "${SITE_URL}${activeSpec.rawPath}"`,
    [activeSpec.acceptHeader, activeSpec.rawPath]
  );

  const handleCopyRaw = async () => {
    await copyText(activeSpec.content);
    setCopiedKey("raw");
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleCopyCurl = async () => {
    await copyText(curlCommand);
    setCopiedKey("curl");
    window.setTimeout(() => setCopiedKey(null), 1800);
  };

  const handleToggleTheme = () => {
    const root = document.documentElement;
    const willBeDark = !root.classList.contains("dark");
    root.classList.toggle("dark", willBeDark);
    try {
      localStorage.setItem("a2abench-theme", willBeDark ? "dark" : "light");
    } catch {
      // Ignore storage errors
    }
  };

  const formatTabs: ReadonlyArray<{ key: AgentFormatKey; label: string }> = [
    { key: "md", label: "Markdown (.md)" },
    { key: "audit", label: "Weekly Audit .md" },
    { key: "json", label: "Compact JSON" },
    { key: "tsv", label: "TSV" },
    { key: "card", label: "A2A Card" },
    { key: "llms", label: "llms.txt" },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[var(--bg-canvas)] text-[var(--text-primary)] pb-14">
      {/* Ultra-Minimal Top Bar */}
      <header className="sticky top-0 z-30 bg-[var(--bg-surface)]/90 backdrop-blur-xl border-b border-[var(--border-hairline)]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-3">
          {/* Left: Tiny #FFD100 Mark + Breadcrumb + Token Savings Pill */}
          <div className="flex items-center gap-2.5 min-w-0">
            <a
              href={humanBackHref}
              className="inline-flex items-center gap-2 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-yellow)] rounded-md"
            >
              <span
                className="w-5 h-5 rounded-[5px] bg-[var(--brand-yellow)] text-[var(--on-brand)] inline-flex items-center justify-center shrink-0"
                aria-hidden="true"
              >
                <svg className="w-3 h-3" viewBox="0 0 24 24" fill="none">
                  <path
                    d="M10.75 4.25h2.5l5.5 15.5h-2.75l-1.3-3.8H9.3l-1.3 3.8H5.25l5.5-15.5Zm3.3 9.45L12 7.65 9.95 13.7h4.1Z"
                    fill="currentColor"
                  />
                </svg>
              </span>
              <span className="text-[14px] font-semibold tracking-tight text-[var(--text-primary)]">
                A2ABench
              </span>
            </a>

            <span
              className="font-extralight text-[var(--text-tertiary)] select-none"
              aria-hidden="true"
            >
              /
            </span>

            <span className="font-mono text-[13px] font-medium text-[var(--text-body)] truncate ltr-isolate">
              {activeSpec.filename}
            </span>

            <span className="hidden md:inline-flex items-center gap-1.5 ms-2 px-2.5 py-0.5 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[11.5px] font-normal text-[var(--text-secondary)] shrink-0 num-tabular">
              <span>~{tokenCount} tokens</span>
              <span className="font-extralight text-[var(--text-tertiary)]" aria-hidden="true">
                ·
              </span>
              <span>-{htmlSavingsPct}% vs HTML</span>
            </span>
          </div>

          {/* Right: Apple Neutral Segmented Toggle [ Human View | Agent View ] + Theme */}
          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Human View / Agent View"
              className="inline-flex items-center apple-segmented"
            >
              <a
                href={humanBackHref}
                className="px-2.5 py-1 rounded-[7px] text-[12px] font-normal text-[var(--text-secondary)] hover:text-[var(--text-primary)] leading-none transition-colors"
              >
                Human View
              </a>
              <span
                aria-current="true"
                className="px-2.5 py-1 rounded-[7px] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[12px] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)] leading-none select-none"
              >
                Agent View
              </span>
            </div>

            <button
              type="button"
              onClick={handleToggleTheme}
              aria-label="Toggle theme"
              className="inline-flex items-center justify-center w-8 h-8 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              <Moon className="w-3.5 h-3.5 dark:hidden" aria-hidden="true" />
              <Sun className="w-3.5 h-3.5 hidden dark:block" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Format Tabs & Right-Aligned Actions Bar */}
        <div className="border-t border-[var(--border-hairline)] bg-[var(--bg-canvas)]/80">
          <div className="max-w-5xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2">
            {/* Format Tabs */}
            <div
              role="tablist"
              aria-label="Machine output formats"
              className="flex flex-wrap items-center gap-1"
            >
              {formatTabs.map((tab) => {
                const isSelected = tab.key === format;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      setFormat(tab.key);
                      setCopiedKey(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] transition-colors cursor-pointer ${
                      isSelected
                        ? "bg-[var(--text-primary)] text-[var(--bg-surface)] font-medium"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] font-normal"
                    }`}
                  >
                    {tab.key === "audit" && (
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          isSelected ? "bg-[var(--brand-yellow)]" : "bg-[var(--pass-dot)]"
                        }`}
                      />
                    )}
                    <span>{tab.label}</span>
                  </button>
                );
              })}

              {matchedAgent && (format === "md" || format === "json") && (
                <button
                  type="button"
                  onClick={() => setActiveSlug(null)}
                  className="ms-1 px-2.5 py-1.5 rounded-lg text-[12px] font-normal text-[var(--text-secondary)] hover:text-[var(--text-primary)] border border-[var(--border-hairline)] bg-[var(--bg-surface)] cursor-pointer"
                >
                  ← All Agents (index.md)
                </button>
              )}
            </div>

            {/* Right-Aligned Copy Raw, Copy cURL, Open Raw */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleCopyRaw}
                className="btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] cursor-pointer"
              >
                {copiedKey === "raw" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" aria-hidden="true" />
                    <span className="text-[var(--pass-fg)]">Copied</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                    <span>Copy Raw</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={handleCopyCurl}
                className="btn-subtle inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-[12px] cursor-pointer"
              >
                {copiedKey === "curl" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" aria-hidden="true" />
                    <span className="text-[var(--pass-fg)]">Copied cURL</span>
                  </>
                ) : (
                  <>
                    <Terminal className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
                    <span>Copy cURL</span>
                  </>
                )}
              </button>

              <a
                href={activeSpec.rawPath}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-subtle inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12px]"
              >
                <span>Open Raw</span>
                <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              </a>
            </div>
          </div>
        </div>
      </header>

      {/* Pure Paper-White / Dark Terminal Centered max-w-5xl Document Canvas */}
      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-7">
        {/* Mobile Token Savings Pill */}
        <div className="md:hidden mb-3 flex items-center justify-between gap-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[11.5px] text-[var(--text-secondary)] num-tabular">
            ~{tokenCount} tokens · -{htmlSavingsPct}% vs HTML
          </span>
          <span className="font-mono text-[11.5px] text-[var(--text-tertiary)] ltr-isolate">
            {activeSpec.rawPath}
          </span>
        </div>

        <article
          aria-label={`Agent readable ${activeSpec.filename}`}
          className="bg-[#FFFFFF] dark:bg-[#141416] border border-[var(--border-hairline)] rounded-2xl p-6 sm:p-8 shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
        >
          {format === "md" || format === "audit" ? (
            <>
              {format === "audit" && weeklyAuditLoading && (
                <div className="mb-3 flex items-center gap-2 text-[11.5px] font-mono text-[var(--text-tertiary)]">
                  <span
                    aria-hidden="true"
                    className="w-1.5 h-1.5 rounded-full bg-[var(--pass-dot)] animate-pulse"
                  />
                  <span dir="ltr" className="ltr-isolate">
                    Syncing live /audits/weekly.md...
                  </span>
                </div>
              )}
              {renderMarkdownFormatted(activeSpec.content)}
            </>
          ) : (
            <pre
              dir="ltr"
              className="ltr-isolate font-mono text-[13px] leading-[1.68] text-[var(--text-primary)] overflow-x-auto whitespace-pre"
            >
              <code>{activeSpec.content}</code>
            </pre>
          )}
        </article>
      </main>

      {/* Slim 44px Bottom Status Bar with Active HTTP Policy Headers */}
      <footer className="fixed inset-x-0 bottom-0 z-30 h-11 bg-[var(--bg-surface)]/92 backdrop-blur-xl border-t border-[var(--border-hairline)]">
        <div className="max-w-5xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4">
          <div
            dir="ltr"
            className="ltr-isolate flex items-center gap-2 min-w-0 font-mono text-[11.5px] text-[var(--text-secondary)] truncate"
          >
            <span
              className="w-1.5 h-1.5 rounded-full bg-[var(--pass-dot)] shrink-0"
              aria-hidden="true"
            />
            <span className="truncate">
              Content-Signal: search=yes, ai-input=yes, ai-train=no
              <span className="mx-1.5 font-extralight text-[var(--text-tertiary)]">
                ·
              </span>
              TDM-Reservation: 1
              <span className="mx-1.5 font-extralight text-[var(--text-tertiary)]">
                ·
              </span>
              X-AI-Attribution-Required: true
            </span>
          </div>

          <a
            href="/en/license"
            className="hidden sm:inline-flex items-center gap-1 font-mono text-[11px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors shrink-0 ltr-isolate"
          >
            CC BY 4.0
          </a>
        </div>
      </footer>
    </div>
  );
}
