import type { CatalogAddition } from "../../packages/core/src/catalog-additions";
import { getMessages, localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import WeeklyHistory from "./Weekly";

export function categoryName(key: CatalogAddition["category"], m: Messages) {
  switch (key) {
    case "tools": case "cloud": case "coding": case "productivity": return m.bench[key];
    case "search": return m.bench.searchCategory;
    default: return m.categories[key];
  }
}

export function Reviews({ entry, locale }: { entry: CatalogAddition; locale: LocaleCode }) {
  const b = getMessages(locale).bench;
  return <div className="space-y-1 text-sm">
    <p className="flex gap-x-3 gap-y-1 flex-wrap items-baseline">
      <a className="bench-link" href={entry.sourceUrl}>{b.source} ↗</a>
      <a className="bench-link" href={entry.reviewUrl}>{entry.reviewSource} · {entry.reviewedProduct} · {b.reviews} ↗</a>
      {entry.rating !== null && <bdi>{entry.rating.toLocaleString(locale)} / {entry.ratingScale}</bdi>}
      {entry.reviewCount !== null && <bdi>({entry.reviewCountApproximate ? "≈" : ""}{entry.reviewCount.toLocaleString(locale)})</bdi>}
      <time>{entry.reviewedOn}</time>
    </p>
    <p className="text-[var(--text-secondary)]">{b.reviewNote}</p>
  </div>;
}

export default function CatalogEntry({ entry, locale }: { entry: CatalogAddition; locale: LocaleCode }) {
  const m = getMessages(locale);
  const url = entry.protocol === "a2a" ? entry.cardUrl : entry.endpointUrl;
  return <article className="space-y-7">
    <a className="bench-link text-sm" href={localizePath(locale, `/?tab=${entry.protocol}`)}>← {m.report.backToLeaderboard}</a>
    <header className="space-y-2">
      <div className="text-sm text-[var(--text-secondary)]">{entry.protocol.toUpperCase()} · {categoryName(entry.category, m)} · {entry.provider}</div>
      <h1 className="text-3xl font-semibold tracking-tight">{entry.name}</h1>
      <p>{entry.description[locale]}</p>
      {url ? <a className="bench-link text-sm" href={localizePath(locale, `/inspector?mode=${entry.protocol === "a2a" ? "benchmark" : "mcp"}&url=${encodeURIComponent(url)}`)}>{m.hero.inspectBtn} →</a>
        : <span className="text-sm text-[var(--text-secondary)]">{m.bench.no_endpoint}</span>}
    </header>
    <WeeklyHistory locale={locale} protocol={entry.protocol} slug={entry.slug}/>
    <div className="bench-panel"><Reviews entry={entry} locale={locale}/></div>
  </article>;
}
