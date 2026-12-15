import { useMemo, useState, type ReactNode } from "react";
import { ArrowRight, ChevronDown, Search, SlidersHorizontal } from "lucide-react";
import { getMessages, localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import { projectSummary } from "../i18n/projects";
import { GEO_FIELD_LABELS, REGION_ORDER, LANGUAGE_ORDER, getLanguageLabel, getRegionLabel } from "../i18n/regions";
import type { A2AAgentRecord } from "../../packages/core/src/types";
import type { McpServerRecord } from "../../packages/core/src/mcp-index";
import type { WeeklyProtocol, WeeklyResult } from "../../packages/core/src/weekly";
import { catalogAdditions, type CatalogAddition } from "../../packages/core/src/catalog-additions";
import { buildAttributionEnvelope, SITE_URL } from "../../packages/core/src/attribution";
import { categoryName, Reviews } from "./CatalogEntry";
import { useWeekly, WeekBar, WeeklyEvidence } from "./Weekly";

type Entry = A2AAgentRecord | McpServerRecord | CatalogAddition;
type Props = {
  projects: A2AAgentRecord[] | McpServerRecord[];
  protocol: WeeklyProtocol;
  locale: LocaleCode;
  vote?: (agent: A2AAgentRecord) => ReactNode;
  account?: ReactNode;
};
type Order = "score" | "latency" | "passed" | "name";
const PAGE_SIZE = 20;

function snapshot(p: Entry, b: Messages["bench"]) {
  if ("reviewUrl" in p || ("dataSource" in p && p.dataSource === "community_submission")) return { score: null, date: null, status: b.listed, ms: null, n: 0, passed: 0 };
  if ("ossAudit" in p) {
    const live = p.liveProbe;
    return {
      score: p.scores.compositeScore, date: p.lastAuditedAt,
      status: !live ? b.oss : live.authGated ? b.auth_required : b.remote,
      ms: live?.p95Ms || null, n: live?.rounds ?? 0, passed: live?.succeededRounds ?? 0,
    };
  }
  const statuses = {
    online_executable: b.connExecutable, online_auth_gated: b.auth_required, online_x402_gated: b.payment_required,
    card_only_discovery: b.discovery, degraded: b.degraded, unreachable: b.unavailable,
  };
  return {
    score: p.compositeScore, date: p.lastProbedAt,
    status: p.connectivity ? statuses[p.connectivity.status] : b.listed,
    ms: p.p95Ms || null, n: p.reliability?.roundsTotal ?? 0, passed: p.reliability?.roundsPassed ?? 0,
  };
}

const initialFilters = { category: "", region: "", language: "", payment: "", tier: "", connection: "", license: "", track: "", reviews: "" };
type Filters = typeof initialFilters;
function matches(p: Entry, f: Filters) {
  if (f.category && p.category !== f.category) return false;
  if (f.reviews && !("reviewUrl" in p)) return false;
  if ("reviewUrl" in p) return !(f.region || f.language || f.tier || f.payment || f.connection || f.license)
    && (!f.track || (f.track === "http" && p.transport === "http"));
  if ("ossAudit" in p) {
    if (f.track === "http" && !p.liveProbe || f.track === "oss" && !p.ossAudit) return false;
    return !f.license || (f.license === "oss" ? p.isOpenSource : p.license === f.license);
  }
  if (f.region && (p.region ?? "global") !== f.region) return false;
  if (f.language && !p.languages?.some(lang => lang === f.language)) return false;
  if (f.tier && p.verificationTier !== f.tier) return false;
  if (f.payment === "free" && p.payment.pricingModel !== "free" && p.payment.pricePerTaskUsd !== 0) return false;
  if (f.payment === "x402" && !p.payment.supportsX402 || f.payment === "ap2" && !p.payment.supportsAP2) return false;
  return !f.connection || p.connectivity?.status === f.connection;
}

function download(rows: object[], format: "csv" | "json", protocol: WeeklyProtocol) {
  const labels = Object.keys(rows[0]);
  const attribution = buildAttributionEnvelope(SITE_URL + "/?tab=" + protocol);
  const cell = (value: unknown) => {
    const raw = String(value ?? "");
    return '"' + (/^[=+@\-\t\r]/.test(raw) ? "'" : "") + raw.replaceAll('"', '""') + '"';
  };
  const contents = format === "json" ? JSON.stringify({ _attribution: attribution, rows }, null, 2)
    : "\uFEFF" + [labels, ...rows.map(r => Object.values(r))].map(r => r.map(cell).join(",")).join("\r\n");
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([contents], { type: format === "json" ? "application/json" : "text/csv;charset=utf-8" }));
  link.download = `a2abench-${protocol}.${format}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

export default function Catalog({ projects, protocol, locale, vote, account }: Props) {
  const m = getMessages(locale);
  const b = m.bench;
  const geo = GEO_FIELD_LABELS[locale];
  const weekly = useWeekly();
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState(initialFilters);
  const [advanced, setAdvanced] = useState(false);
  const [old, setOld] = useState(false);
  const [order, setOrder] = useState<Order | "">("");
  const [reverse, setReverse] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [expanded, setExpanded] = useState("");
  const [selected, setSelected] = useState<string[]>([]);
  const isAgent = protocol === "a2a";
  const live = !!weekly.report && !old;
  const sort = order || (filters.reviews ? "name" : live || isAgent ? "score" : "name");
  const entries = useMemo<Entry[]>(() => [...projects, ...catalogAdditions.filter(x => x.protocol === protocol)], [projects, protocol]);
  const categories = [...new Set(entries.map(p => p.category))].sort();
  const count = Object.values(filters).filter(Boolean).length;
  const rows = useMemo(() => {
    const resultMap = new Map(weekly.report?.items.filter(i => i.protocol === protocol).map(i => [i.slug, i]));
    const q = query.trim().toLocaleLowerCase(locale);
    const rows = entries.filter(p => matches(p, filters)).map(p => {
      const desc = "reviewUrl" in p ? p.description[locale] : projectSummary(p, locale);
      const record: WeeklyResult | undefined = resultMap.get(p.slug);
      const snap = snapshot(p, b);
      const metric = live ? {
        score: record?.score ?? null, ms: record?.medianMs ?? null, date: record?.checkedAt ?? null,
        status: record ? b[record.status] : b.pending, n: record?.attempts ?? 0, passed: record?.passed ?? 0,
      } : snap;
      return { p, desc, record, metric, href: "skills" in p && p.dataSource === "community_submission" ? "/api/v1/agents/" + encodeURIComponent(p.slug) + ".json" : localizePath(locale, `/${isAgent ? "agents" : "mcp"}/${p.slug}`) };
    }).filter(({p, desc}) => {
      if (!q) return true;
      const raw = "skills" in p ? [p.cardUrl, p.summary, ...p.skills.flatMap(s => [s.id,s.name,s.description])]
        : "ossAudit" in p ? [p.license, p.description, p.repoUrl] : [p.reviewSource];
      return [p.name, p.provider, p.slug, desc, categoryName(p.category, m), ...raw, ...("tags" in p ? p.tags : [])]
        .join(" ").toLocaleLowerCase(locale).includes(q);
    });
    const value = (row: typeof rows[number]) => {
      const r = row.metric;
      if (sort === "passed") return r.n ? r.passed / r.n : null;
      return sort === "latency" ? r.ms : r.score;
    };
    const collator = new Intl.Collator(locale, { numeric: true });
    return rows.sort((a, c) => {
      if (sort !== "name") {
        const x = value(a), y = value(c);
        if (x === null && y !== null) return 1;
        if (y === null && x !== null) return -1;
        if (x !== null && y !== null && x !== y) return (x-y) * (sort === "latency" ? 1 : -1) * (reverse ? -1 : 1);
      }
      return collator.compare(a.p.name, c.p.name) * (sort === "name" && reverse ? -1 : 1);
    });
  }, [entries, filters, query, live, sort, reverse, weekly.report, locale, b, m, isAgent, protocol]);

  function exportData(format: "json" | "csv") {
    download(rows.map(({p, metric, href, record}) => ({
      protocol, slug: p.slug, name: p.name, provider: p.provider, category: p.category,
      basis: live ? record?.rubricVersion ?? "pending" : "reviewUrl" in p ? "listed" : "comparableKey" in p ? p.comparableKey : "v1.1",
      week: live ? weekly.report?.weekLabel : null, checkedAt: metric.date, status: metric.status,
      score: metric.score, attempts: metric.n, passed: metric.n ? metric.passed : null,
      medianMs: live ? metric.ms : null, p95Ms: live ? null : metric.ms,
      source: SITE_URL + href, license: "CC BY 4.0",
    })), format, protocol);
  }
  function setFilter(key: keyof Filters, value: string) {
    setFilters(current => ({ ...current, [key]: value }));
    setLimit(PAGE_SIZE);
  }
  function dropdown(key: keyof Filters, label: string, options: string[][]) {
    return <label className="flex flex-col gap-1 text-xs text-[var(--text-secondary)]">{label}
      <select className="bench-select" value={filters[key]} onChange={e => setFilter(key, e.target.value)}>
        <option value="">{b.all}</option>
        {options.map(([k,v]) => <option key={k} value={k}>{v}</option>)}
      </select></label>;
  }
  const msLabel = live ? b.median : m.table.latency;
  const scoreLabel = live ? b.score : b.oldScore;
  const responseLabel = live ? b.passed : b.responses;
  const sortLabels = { score: scoreLabel, latency: msLabel, passed: responseLabel, name: b.project };
  function reset() { setFilters(initialFilters); setQuery(""); setLimit(PAGE_SIZE); setOrder(""); setReverse(false); }
  return <section className="space-y-4">
    <div className="bench-tools flex gap-2 flex-wrap items-center">
      <label className="bench-input flex items-center gap-2 flex-1 min-w-36">
        <Search size={17} className="shrink-0 text-[var(--text-secondary)]"/>
        <input type="search" aria-label={b.search} placeholder={b.search} value={query} className="w-full min-w-0 focus:outline-none"
          onChange={e => { setQuery(e.target.value); setLimit(PAGE_SIZE); }}/>
      </label>
      <button type="button" className="bench-select inline-flex gap-2 items-center" aria-expanded={advanced}
        onClick={() => setAdvanced(!advanced)}><SlidersHorizontal size={15}/>{b.filters}{count ? ` (${count})` : ""}</button>
      <button type="button" aria-pressed={!!filters.reviews} className="bench-select"
        onClick={() => { setExpanded(""); setFilter("reviews", filters.reviews ? "" : "1"); }}>{b.reviews}</button>
      {(count > 0 || query) && <button className="bench-link text-sm" onClick={reset}>{m.filters.resetFilters}</button>}
      {account}
    </div>
    {advanced && <div className="bench-panel flex flex-wrap items-end gap-3">
      {dropdown("category", m.filters.domainLabel, categories.map(c => [c, categoryName(c, m)]))}
      {isAgent ? <>
        {dropdown("region", geo.regionLabel, REGION_ORDER.map(r => [r, getRegionLabel(r,locale)]))}
        {dropdown("language", geo.languageLabel, LANGUAGE_ORDER.map(l => [l, getLanguageLabel(l,locale)]))}
        {dropdown("payment", m.filters.paymentLabel, [["free",m.filters.freeOnly],["x402","x402"],["ap2","AP2"]])}
        {dropdown("tier", m.filters.tierLabel, ["L0","L1","L2"].map(k => [k,k]))}
        {dropdown("connection", b.snapshot + " · " + b.connectivityLabel, [
          ["online_executable", b.connExecutable], ["online_auth_gated", b.auth_required], ["online_x402_gated", b.payment_required],
          ["card_only_discovery", b.discovery], ["degraded", b.degraded], ["unreachable", b.unavailable]])}
      </> : <>
        {dropdown("track", b.source, [["http", b.remote],["oss",b.oss]])}
        {dropdown("license", b.license, [["oss",b.opensource],["Apache-2.0","Apache-2.0"],["MIT","MIT"]])}
      </>}
      {rows.length > 0 && <div className="flex gap-3 items-center text-sm py-2 ms-auto">
        <button className="bench-link" onClick={() => exportData("csv")}>↓ CSV</button>
        <button className="bench-link" onClick={() => exportData("json")}>↓ JSON</button>
      </div>}
    </div>}
    {filters.reviews && <p className="text-sm text-[var(--text-secondary)]">{b.reviewNote}</p>}
    <WeekBar locale={locale} weekly={weekly}/>
    <div className="bench-list">
      <div className="flex gap-3 flex-wrap items-center px-4 py-3 border-b border-[var(--border-hairline)] text-[13px]">
        {weekly.report ? <div className="flex gap-1">
          {[false,true].map(historic => <button key={String(historic)} aria-pressed={old === historic} className="facet-chip aria-pressed:font-semibold"
            onClick={() => { setOld(historic); setOrder(""); setReverse(false); }}>{historic ? b.snapshot : b.records}</button>)}
        </div> : <strong>{b.snapshot}</strong>}
        <span className="text-[var(--text-secondary)] num-tabular">{rows.length} / {entries.length}</span>
        <div className="flex gap-1 ms-auto items-center">
          <select className="cursor-pointer max-w-44" aria-label={m.filters.sortLabel} value={sort} onChange={e => {
            setOrder(e.target.value as Order); setReverse(false);
          }}>
            {Object.entries(sortLabels).map(([key,label]) => <option value={key} key={key}>{label}</option>)}
          </select>
          <button className="px-1 cursor-pointer" aria-label={m.filters.sortLabel} onClick={() => setReverse(!reverse)}>
            {reverse === (sort === "score" || sort === "passed") ? "↑" : "↓"}
          </button>
        </div>
      </div>
      <div className="bench-grid bench-head">
        <span>{b.project}</span><span>{b.status}</span><span>{responseLabel}</span><span>{msLabel}</span><span>{scoreLabel}</span><span>{b.evidence}</span>
      </div>
      {rows.slice(0, limit).map(({p, desc, record, metric, href}) => {
        const open = expanded === p.slug;
        const picked = selected.includes(p.slug);
        return <article key={p.slug} className="bench-row">
          <div className="bench-grid">
            <div className="bench-name flex items-center gap-3 min-w-0">
              {"skills" in p && p.dataSource !== "community_submission" && <input type="checkbox" checked={picked} aria-label={b.selectForCompare+" "+p.name}
                disabled={!picked && selected.length >= 4} className="cursor-pointer shrink-0"
                onChange={() => setSelected(picked ? selected.filter(x => x !== p.slug) : [...selected, p.slug])}/>}
              <div className="min-w-0">
                <a href={href} className="block font-semibold hover:underline truncate" title={p.name}><bdi>{p.name}</bdi></a>
                <p className="truncate text-xs text-[var(--text-secondary)]">{desc}</p>
                {"reviewUrl" in p && <a className="bench-link text-xs" href={p.reviewUrl}>
                  <bdi>{p.reviewSource} · {p.rating.toLocaleString(locale)}/5 ({p.reviewCountApproximate ? "≈" : ""}{p.reviewCount.toLocaleString(locale)}) ↗</bdi>
                </a>}
                {"operatorAffiliated" in p && p.operatorAffiliated && <span className="text-xs text-[var(--warn-fg)]">{b.affiliated}</span>}
              </div>
            </div>
            <div className="bench-status">
              <span>{metric.status}</span>
              {metric.date && <time dateTime={metric.date} className="block text-xs text-[var(--text-secondary)]">{metric.date.slice(0,10)}</time>}
            </div>
            <span className="bench-stat"><small>{responseLabel}</small><bdi>{metric.n ? metric.passed+"/"+metric.n : "—"}</bdi></span>
            <span className="bench-stat"><small>{msLabel}</small><bdi>{metric.ms === null ? "—" : metric.ms.toLocaleString(locale)+" ms"}</bdi></span>
            <strong className="bench-stat bench-score"><small>{scoreLabel}</small><bdi>{metric.score == null ? "—" : metric.score.toLocaleString(locale,{minimumFractionDigits:1,maximumFractionDigits:1})}</bdi></strong>
            <button type="button" aria-expanded={open} aria-label={b.evidence+" "+p.name} className="bench-open"
              onClick={() => setExpanded(open ? "" : p.slug)}><ChevronDown size={17}/></button>
          </div>
          {open && <div className="bench-expanded space-y-3">
            <div className="flex gap-2 items-center flex-wrap">
              <a className="bench-link font-semibold" href={href}>{m.table.viewReport} <ArrowRight size={15} className="rtl:rotate-180"/></a>
              <span><bdi>{p.provider}</bdi> · {categoryName(p.category,m)}</span>
              {"skills" in p && <a className="bench-link" href={p.cardUrl}>{m.report.cardUrl} ↗</a>}
              {"repoUrl" in p && p.repoUrl && <a className="bench-link" href={p.repoUrl}>GitHub ↗</a>}
              {"skills" in p && vote?.(p)}
            </div>
            <p>{desc}</p>
            {live && record ? <WeeklyEvidence locale={locale} result={record}/> : !live && metric.score !== null &&
              <div className="space-y-1">
                <p>{b.snapshot} · <bdi>{isAgent ? "A2A v1.1" : "MCP v1.0"}</bdi> · {b.samples} {metric.n} · {metric.date && new Date(metric.date).toLocaleString(locale)}</p>
                <p className="text-[var(--text-secondary)]">{b.legacy}</p>
                <a className="bench-link" href={href+"#evidence"}>{b.evidence} →</a>
              </div>}
            {"skills" in p && p.dataSource === "community_submission" && <a className="bench-link" href={localizePath(locale, "/inspector?url="+encodeURIComponent(p.cardUrl))}>{m.hero.inspectBtn} ↗</a>}
            {"reviewUrl" in p && <Reviews entry={p} locale={locale}/>}
          </div>}
        </article>;
      })}
      {!rows.length && <div className="p-8 text-center text-sm">{m.table.noResults} <button className="bench-link" onClick={reset}>{m.filters.resetFilters}</button></div>}
    </div>
    {rows.length > limit && <div className="flex justify-center items-center gap-6 text-sm">
      <button className="bench-select" onClick={() => setLimit(limit+PAGE_SIZE)}>{b.more} · {rows.length-limit}</button>
      <button className="bench-link" onClick={() => setLimit(rows.length)}>{b.showAll}</button>
    </div>}
    {selected.length > 0 && <div className="sticky z-20 bottom-4 mx-auto w-fit max-w-full flex flex-wrap items-center gap-4 bench-panel shadow-lg">
      <span>{m.table.compareSelected} {selected.length}/4</span>
      <button className="bench-link" onClick={() => setSelected([])}>{b.clear}</button>
      {selected.length > 1 && <a className="btn-brand rounded-lg px-4 py-1.5" href={localizePath(locale, "/compare?ids="+selected.join(","))}>{m.table.openCompare}</a>}
    </div>}
  </section>;
}
