import { useEffect, useState } from "react";
import { CalendarDays, ChevronDown, ExternalLink } from "lucide-react";
import { getMessages, localizePath, type LocaleCode } from "../i18n/locales";
import type { WeeklyProtocol, WeeklyReport, WeeklyResult, WeeklySummary } from "../../packages/core/src/weekly";

type WeeklyPayload = {
  latest?: WeeklyReport | null;
  history: WeeklySummary[];
  audit?: WeeklyReport;
};
type FetchState = "loading" | "error" | "unconfigured" | "ready";

export function useRecords<T>(url: string) {
  const [revision, setRevision] = useState(0);
  const [response, setResponse] = useState<{ url: string; data?: T; state: FetchState }>();
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    const timeout = setTimeout(() => controller.abort(), 12000);
    let active = true;
    setResponse({ url, state: "loading" });
    fetch(url, { signal, headers: { Accept: "application/json" } })
      .then(async res => {
        const json = await res.json() as T & {ok?: boolean; error?: string};
        if (!active) return;
        if (res.ok && json.ok === true) setResponse({ url, state: "ready", data: json });
        else setResponse({ url, state: json.error === "storage_unconfigured" ? "unconfigured" : "error" });
      })
      .catch(() => { if (active) setResponse({ url, state: "error" }); })
      .finally(() => clearTimeout(timeout));
    return () => { active = false; clearTimeout(timeout); controller.abort(); };
  }, [url, revision]);
  const current = response?.url === url ? response : undefined;
  return { data: current?.data, state: current?.state ?? "loading", retry: () => setRevision(n => n + 1) };
}

export function useWeekly() {
  const [auditId, setAuditId] = useState("");
  const [history, setHistory] = useState<WeeklySummary[]>([]);
  const result = useRecords<WeeklyPayload>("/api/v1/weekly" + (auditId ? "/" + encodeURIComponent(auditId) : ""));
  useEffect(() => {
    if (result.data?.history) setHistory(result.data.history);
  }, [result.data]);
  return { ...result, history, auditId, setAuditId, report: result.data?.latest ?? result.data?.audit };
}

function State({ locale, state, retry }: { locale: LocaleCode; state: FetchState; retry: () => void }) {
  const b = getMessages(locale).bench;
  return <span role="status">{b[state === "ready" ? "empty" : state]}
    {(state === "error" || state === "unconfigured") && <button className="ms-2 cursor-pointer underline" onClick={retry}>{b.retry}</button>}
  </span>;
}

export function WeekBar({ locale, weekly }: { locale: LocaleCode; weekly: ReturnType<typeof useWeekly> }) {
  const b = getMessages(locale).bench;
  const { report, history, setAuditId, auditId } = weekly;
  return <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px] text-[var(--text-secondary)]">
    <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]"><CalendarDays size={16} />{b.records}</span>
    {history.length > 1 && <select aria-label={b.history} className="max-w-full cursor-pointer" value={auditId || history[0].auditId}
      onChange={e => setAuditId(e.target.value === history[0].auditId ? "" : e.target.value)}>
      {history.map(h => <option value={h.auditId} key={h.auditId}>{h.weekLabel}</option>)}
    </select>}
    {report ? <>
      {history.length < 2 && <bdi>{report.weekLabel}</bdi>}
      <span>{b.coverage} <bdi>{report.recorded}/{report.expected}</bdi> · {b.scored} {report.scored}</span>
      {!report.complete && <span className="text-[var(--warn-fg)]">{b.inProgress}</span>}
      <a className="underline" href={`/api/v1/weekly/${report.auditId}`}>JSON</a>
    </> : <><State locale={locale} {...weekly} /><span>{b.schedule}</span></>}
    <a href={localizePath(locale, "/methodology")} className="ms-auto bench-link">{b.how} <ExternalLink size={13}/></a>
  </div>;
}

export function WeeklyEvidence({ result, locale }: { result: WeeklyResult; locale: LocaleCode }) {
  const b = getMessages(locale).bench;
  return <div className="space-y-2 text-[13px] min-w-0">
    <div className="flex gap-2 flex-wrap text-[var(--text-secondary)]">
      <bdi>{result.rubricVersion}</bdi>
      {result.target && <bdi className="break-all">{result.target}</bdi>}
    </div>
    {result.samples.map(sample => <div key={sample.round} className="flex flex-wrap gap-x-4 gap-y-1 items-center">
      <span>#{sample.round}</span>
      <time dateTime={sample.checkedAt}>{new Date(sample.checkedAt).toLocaleString(locale)}</time>
      <span>{b[sample.status]}</span>
      {sample.httpStatus !== null && <bdi>HTTP {sample.httpStatus}</bdi>}
      <bdi>{sample.elapsedMs} ms</bdi>
      {sample.sha256 && <details className="min-w-0">
        <summary className="cursor-pointer">SHA-256</summary>
        <code dir="ltr" className="break-all">{sample.sha256}</code>
      </details>}
    </div>)}
    <p className="text-[var(--text-secondary)]">{result.score === null ? b.rule : b.formula}</p>
  </div>;
}

export function WeeklyHistory({ locale, protocol, slug }: { locale: LocaleCode; protocol: WeeklyProtocol; slug: string }) {
  const b = getMessages(locale).bench;
  const url = `/api/v1/weekly/item/${protocol}/${encodeURIComponent(slug)}`;
  const query = useRecords<{ history: WeeklyResult[] }>(url);
  const rows = query.data?.history ?? [];
  return <section className="bench-panel" id="weekly">
    <div className="flex flex-wrap gap-3 items-center justify-between">
      <h2 className="font-semibold">{b.history}</h2>
      <a className="bench-link text-sm" href={localizePath(locale, "/methodology")}>{b.how} <ExternalLink size={14}/></a>
    </div>
    {rows.length ? <>
      {rows.map(result => <details key={result.weekLabel} className="weekly-row">
        <summary className="text-sm flex flex-wrap items-center gap-x-5 gap-y-1 cursor-pointer">
          <strong>{result.weekLabel}</strong>
          <span>{b[result.status]}</span>
          {result.attempts > 0 && <span>{b.passed} <bdi>{result.passed}/{result.attempts}</bdi></span>}
          {result.medianMs !== null && <span>{b.median} <bdi>{result.medianMs} ms</bdi></span>}
          <strong className="ms-auto">{b.score} <bdi>{result.score ?? "—"}</bdi></strong>
          <ChevronDown size={16}/>
        </summary>
        <div className="mt-4"><WeeklyEvidence locale={locale} result={result}/></div>
      </details>)}
      <a href={url} className="bench-link text-xs">{b.source} · JSON</a>
    </> : <p className="text-[13px] text-[var(--text-secondary)]"><State locale={locale} {...query}/> · {b.schedule}</p>}
  </section>;
}
export default WeeklyHistory;
