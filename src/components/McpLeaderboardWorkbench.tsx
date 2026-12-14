import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  ExternalLink,
  GitBranch,
  Globe,
  Search,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import type { McpCategory, McpServerRecord } from "../../packages/core/src/mcp-index";
import { localizePath, type LocaleCode } from "../i18n/locales";

export interface McpLeaderboardWorkbenchProps {
  locale: LocaleCode;
  servers: McpServerRecord[];
}

const PAGE_SIZE = 25;

const CATEGORIES: Array<{ id: "all" | McpCategory; en: string; zh: string }> = [
  { id: "all", en: "All", zh: "全部" },
  { id: "tools", en: "Tools", zh: "工具类" },
  { id: "data", en: "Data & Storage", zh: "数据与存储" },
  { id: "cloud", en: "Cloud & DevOps", zh: "云与运维" },
  { id: "coding", en: "Coding & Docs", zh: "编程与文档" },
  { id: "productivity", en: "Productivity", zh: "效率协作" },
  { id: "search", en: "Search", zh: "搜索研究" },
  { id: "finance", en: "Finance", zh: "金融支付" },
  { id: "security", en: "Security", zh: "安全审计" },
];

function categoryLabel(cat: McpCategory, isZh: boolean): string {
  const found = CATEGORIES.find((c) => c.id === cat);
  return found ? (isZh ? found.zh : found.en) : cat;
}

function gradeBadgeClass(grade: string): string {
  if (grade === "A+" || grade === "A") return "bg-[var(--pass-bg)] text-[var(--pass-fg)]";
  if (grade === "B+" || grade === "B") return "bg-[var(--bg-subtle)] text-[var(--text-primary)]";
  if (grade === "C") return "bg-[var(--warn-bg)] text-[var(--warn-fg)]";
  return "bg-[var(--fail-bg)] text-[var(--fail-fg)]";
}

export function McpLeaderboardWorkbench({
  locale,
  servers,
}: McpLeaderboardWorkbenchProps) {
  const isZh = locale === "zh";
  const [category, setCategory] = useState<"all" | McpCategory>("all");
  const [trackFilter, setTrackFilter] = useState<"all" | "live_http" | "oss_audited">("all");
  const [licenseFilter, setLicenseFilter] = useState<"all" | "Apache-2.0" | "MIT" | "oss">("all");
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(1);

  const categoryCounts = useMemo(() => {
    const map: Record<string, number> = { all: servers.length };
    for (const s of servers) {
      map[s.category] = (map[s.category] || 0) + 1;
    }
    return map;
  }, [servers]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return servers.filter((s) => {
      if (category !== "all" && s.category !== category) return false;
      if (trackFilter === "live_http" && s.track !== "live_http" && s.track !== "hybrid") {
        return false;
      }
      if (trackFilter === "oss_audited" && s.track !== "oss_audited" && s.track !== "hybrid") {
        return false;
      }
      if (licenseFilter === "oss" && !s.isOpenSource) return false;
      if (
        licenseFilter !== "all" &&
        licenseFilter !== "oss" &&
        s.license.toLowerCase() !== licenseFilter.toLowerCase()
      ) {
        return false;
      }
      if (q) {
        const hay = `${s.name} ${s.slug} ${s.provider} ${s.description} ${s.license} ${s.tags.join(" ")}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [servers, category, trackFilter, licenseFilter, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = filtered.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);

  const liveCount = useMemo(
    () => servers.filter((s) => s.track === "live_http" || s.track === "hybrid").length,
    [servers]
  );
  const ossCount = useMemo(() => servers.filter((s) => s.isOpenSource).length, [servers]);

  return (
    <section aria-label={isZh ? "MCP 实测与开源审计榜单" : "MCP Server Benchmark Index"} className="space-y-6">
      {/* Calm Transparency & Protocol Isolation Header */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2 text-[12px] font-mono text-[var(--text-tertiary)] ltr-isolate">
              <span className="rounded-full bg-[var(--brand-yellow)] px-2.5 py-0.5 font-sans text-[11.5px] font-semibold text-[var(--on-brand)]">
                MCP Index
              </span>
              <span>mcp-v1.0 · mcp-oss-v1.0</span>
              <span>·</span>
              <span>
                {isZh
                  ? `${servers.length} 个实测收录 · ${ossCount} 个开源 · ${liveCount} 个公网 HTTP`
                  : `${servers.length} verified · ${ossCount} open-source · ${liveCount} live HTTP`}
              </span>
            </div>
            <h2 className="text-[20px] sm:text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              {isZh ? "MCP Server 独立实测与开源审计榜" : "Independent MCP Server Benchmark & OSS Audit Index"}
            </h2>
          </div>

          <a
            href={localizePath(locale, "/inspector?mode=mcp")}
            className="btn-brand inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-[13px] shrink-0"
          >
            <span>{isZh ? "在线实测任意 MCP" : "Probe Any MCP Live"}</span>
            <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
          </a>
        </div>

        <p className="text-[13.5px] leading-[1.68] text-[var(--text-secondary)]">
          {isZh
            ? "与 A2A 综合榜严格隔离。所有 MCP 均采用同一公开开源公式自动打分（开源许可透明度 30% · 安全与工程规范 30% · 维护与分发 20% · 公网 Streamable HTTP 实测性能 20%，本地 Stdio 开源项不伪造延迟、未测维度不计零分）。关联开源项目强制标注利益冲突披露，零人工加权，每一条均可点击进入详情页执行浏览器离线复算。"
            : "Strictly isolated from A2A rankings. Every MCP server is scored by the identical open-source deterministic rubric (OSS transparency 30%, security & engineering 30%, maintenance & distribution 20%, live Streamable HTTP performance 20% — self-hosted stdio servers omit live HTTP without fake latency or zero-penalty). Operator-affiliated OSS projects carry mandatory COI disclosure with zero manual boosts."}
        </p>
      </div>

      {/* Calm Direct-Click Filters (ZERO <select> dropdowns) */}
      <div className="space-y-3">
        {/* Category Pills */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={isZh ? "按分类筛选" : "Filter by category"}>
          {CATEGORIES.map((c) => {
            const active = category === c.id;
            const cnt = categoryCounts[c.id] || 0;
            return (
              <button
                key={c.id}
                type="button"
                aria-pressed={active}
                onClick={() => {
                  setCategory(c.id);
                  setPage(1);
                }}
                className={`rounded-full border px-3.5 py-1.5 text-[12.5px] transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? "border-[var(--text-primary)] bg-[var(--text-primary)] font-medium text-[var(--bg-surface)]"
                    : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{isZh ? c.zh : c.en}</span>
                <span dir="ltr" className="text-[11px] opacity-70 num-tabular ltr-isolate">
                  {cnt}
                </span>
              </button>
            );
          })}
        </div>

        {/* Track + License + Search Bar */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="apple-segmented inline-flex items-center gap-0.5">
              {(
                [
                  { id: "all", en: "All Tracks", zh: "全部类型" },
                  { id: "live_http", en: "Live HTTP", zh: "公网 HTTP 实测" },
                  { id: "oss_audited", en: "OSS Audited", zh: "开源仓库审计" },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  aria-pressed={trackFilter === t.id}
                  onClick={() => {
                    setTrackFilter(t.id);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-[7px] text-[12px] transition-all cursor-pointer ${
                    trackFilter === t.id
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {isZh ? t.zh : t.en}
                </button>
              ))}
            </div>

            <div className="apple-segmented inline-flex items-center gap-0.5">
              {(
                [
                  { id: "all", label: isZh ? "全部许可" : "Any License" },
                  { id: "Apache-2.0", label: "Apache-2.0" },
                  { id: "MIT", label: "MIT" },
                  { id: "oss", label: isZh ? "仅开源" : "Open Source" },
                ] as const
              ).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  aria-pressed={licenseFilter === l.id}
                  onClick={() => {
                    setLicenseFilter(l.id);
                    setPage(1);
                  }}
                  className={`px-3 py-1 rounded-[7px] text-[12px] transition-all cursor-pointer ${
                    licenseFilter === l.id
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                      : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {l.label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full md:w-64">
            <Search className="w-3.5 h-3.5 text-[var(--text-tertiary)] absolute start-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(1);
              }}
              placeholder={isZh ? "搜索 MCP、RustFS、Apache-2.0..." : "Search MCP, RustFS, Apache-2.0..."}
              className="w-full h-9 ps-8 pe-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
            />
          </div>
        </div>
      </div>

      {/* Borderless Hairline Table */}
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-start">
          <thead>
            <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)]">
              <th className="py-3 pe-3 text-start font-medium w-10">#</th>
              <th className="py-3 px-3 text-start font-medium">
                {isZh ? "MCP Server 与开源许可" : "MCP Server & License"}
              </th>
              <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                {isZh ? "分类" : "Category"}
              </th>
              <th className="py-3 px-3 text-start font-medium whitespace-nowrap">
                {isZh ? "证据轨道" : "Evidence Track"}
              </th>
              <th className="py-3 px-3 text-end font-medium whitespace-nowrap">
                {isZh ? "客观得分" : "Score"}
              </th>
              <th className="py-3 px-3 text-end font-medium whitespace-nowrap">
                {isZh ? "P95 / 规模" : "P95 / Scale"}
              </th>
              <th className="py-3 ps-3 text-end font-medium whitespace-nowrap">
                {isZh ? "证据卡" : "Evidence"}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)]">
            {pageItems.map((s, idx) => {
              const rank = (safePage - 1) * PAGE_SIZE + idx + 1;
              const detailHref = localizePath(locale, `/mcp/${s.slug}`);
              return (
                <tr key={s.slug} className="hover:bg-[var(--bg-subtle)]/65 transition-colors">
                  <td
                    dir="ltr"
                    className="py-4 pe-3 align-middle font-mono text-[13px] text-[var(--text-tertiary)] num-tabular ltr-isolate"
                  >
                    {rank}
                  </td>
                  <td className="py-4 px-3 align-middle">
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={detailHref}
                        className="font-semibold text-[15px] text-[var(--text-primary)] hover:underline underline-offset-4"
                      >
                        {s.name}
                      </a>
                      <span
                        className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                          s.isOpenSource
                            ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] border border-[var(--border-hairline)]"
                            : "text-[var(--text-tertiary)] bg-[var(--bg-subtle)]/60"
                        }`}
                      >
                        {s.license}
                      </span>
                      {s.operatorAffiliated && (
                        <span
                          title={s.affiliationDisclosure ?? undefined}
                          className="inline-flex items-center gap-1 rounded-full bg-[var(--warn-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--warn-fg)]"
                        >
                          <ShieldCheck className="w-3 h-3" />
                          <span>{isZh ? "关联披露 · 同公式计分" : "COI Disclosed"}</span>
                        </span>
                      )}
                    </div>
                    <div className="text-[12.5px] text-[var(--text-secondary)] line-clamp-1 mt-0.5 max-w-xl">
                      {s.description}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[11.5px] text-[var(--text-tertiary)]">
                      <span>{s.provider}</span>
                      {s.version !== "unknown" && (
                        <>
                          <span>·</span>
                          <span dir="ltr" className="font-mono ltr-isolate">
                            {s.version}
                          </span>
                        </>
                      )}
                      {s.ossAudit && (
                        <>
                          <span>·</span>
                          <span dir="ltr" className="font-mono ltr-isolate">
                            {s.ossAudit.language} · ★{s.ossAudit.stars.toLocaleString()}
                          </span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="py-4 px-3 align-middle text-[12.5px] text-[var(--text-secondary)] whitespace-nowrap">
                    {categoryLabel(s.category, isZh)}
                  </td>
                  <td className="py-4 px-3 align-middle whitespace-nowrap">
                    {s.track === "hybrid" ? (
                      <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-primary)]">
                        <Globe className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                        <span>{isZh ? "开源 + HTTP 实测" : "OSS + Live HTTP"}</span>
                      </span>
                    ) : s.track === "live_http" ? (
                      <span className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
                        <Globe className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                        <span>{isZh ? "公网 HTTP 实测" : "Live HTTP"}</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)]">
                        <Terminal className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                        <span>{isZh ? "开源审计 · Stdio" : "OSS Audited · Stdio"}</span>
                      </span>
                    )}
                  </td>
                  <td
                    dir="ltr"
                    className="py-4 px-3 text-end align-middle whitespace-nowrap ltr-isolate"
                  >
                    <span className="font-mono text-[15px] font-semibold text-[var(--text-primary)] num-tabular">
                      {s.scores.compositeScore.toFixed(1)}
                    </span>
                    <span
                      className={`ms-1.5 inline-block rounded-md px-1.5 py-0.5 text-[11.5px] font-semibold ${gradeBadgeClass(
                        s.scores.grade
                      )}`}
                    >
                      {s.scores.grade}
                    </span>
                  </td>
                  <td
                    dir="ltr"
                    className="py-4 px-3 text-end align-middle font-mono text-[12.5px] text-[var(--text-secondary)] num-tabular ltr-isolate whitespace-nowrap"
                  >
                    {s.liveProbe && s.liveProbe.p95Ms > 0 ? (
                      <div>
                        <span className="text-[var(--text-primary)]">{s.liveProbe.p95Ms}ms</span>
                        <span className="text-[var(--text-tertiary)] ms-1">
                          {s.liveProbe.toolCount > 0
                            ? `· ${s.liveProbe.toolCount} tools`
                            : s.liveProbe.authGated
                              ? "· OAuth"
                              : ""}
                        </span>
                      </div>
                    ) : (
                      <div className="text-[var(--text-tertiary)]">
                        {s.ossAudit?.declaredToolCount
                          ? `Stdio · ${s.ossAudit.declaredToolCount} tools`
                          : "Stdio / Local"}
                      </div>
                    )}
                  </td>
                  <td className="py-4 ps-3 text-end align-middle whitespace-nowrap">
                    <div className="inline-flex items-center gap-1.5">
                      <a
                        href={detailHref}
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border-hairline)] px-3 py-1 text-[12px] font-medium text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
                      >
                        <span>{isZh ? "证据卡" : "Evidence"}</span>
                      </a>
                      {s.repoUrl && (
                        <a
                          href={s.repoUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`${s.name} GitHub`}
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-[var(--border-hairline)] text-[var(--text-tertiary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          <GitBranch className="w-3.5 h-3.5" />
                        </a>
                      )}
                      {s.endpointUrl && (
                        <a
                          href={localizePath(
                            locale,
                            `/inspector?mode=mcp&url=${encodeURIComponent(s.endpointUrl)}`
                          )}
                          title={isZh ? "立即用探针实测该端点" : "Probe this MCP endpoint live"}
                          className="inline-flex items-center justify-center w-7 h-7 rounded-full border border-[var(--border-hairline)] text-[var(--text-tertiary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {pageItems.length === 0 && (
              <tr>
                <td colSpan={7} className="py-10 text-center text-[13.5px] text-[var(--text-tertiary)]">
                  {isZh ? "当前筛选条件下暂无匹配的 MCP Server。" : "No MCP servers match the current filters."}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-between pt-1 text-[13px] text-[var(--text-secondary)]">
          <span>
            {isZh
              ? `第 ${safePage} / ${totalPages} 页 · 共 ${filtered.length} 个 MCP Server`
              : `Page ${safePage} of ${totalPages} · ${filtered.length} MCP servers`}
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-[var(--border-hairline)] px-3 py-1 text-[12.5px] disabled:opacity-40 hover:border-[var(--border-strong)] cursor-pointer disabled:cursor-default"
            >
              {isZh ? "上一页" : "Prev"}
            </button>
            <button
              type="button"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className="rounded-lg border border-[var(--border-hairline)] px-3 py-1 text-[12.5px] disabled:opacity-40 hover:border-[var(--border-strong)] cursor-pointer disabled:cursor-default"
            >
              {isZh ? "下一页" : "Next"}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export default McpLeaderboardWorkbench;
