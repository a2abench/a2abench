import { catalogAdditions, type CatalogAddition } from "../../../../packages/core/src/catalog-additions";
import type { McpServerRecord } from "../../../../packages/core/src/mcp-index";
import type { LocaleCode } from "../../../../packages/core/src/types";
import { mcpPurposes } from "../../../../src/i18n/mcpPurposes";

// Catalog reviews describe products, not benchmark runs. These entries must stay
// out of scored leaderboards, badges and generated evidence.
export function findCatalogEntry(protocol: CatalogAddition["protocol"], slug: string) {
  const normalized = slug.trim().toLowerCase();
  return catalogAdditions.find((entry) => entry.protocol === protocol && entry.slug === normalized);
}

export function catalogRecord(entry: CatalogAddition) {
  return {
    ...entry, dataSource: "product_catalog", scoreStatus: "unrated", grade: null,
    compositeScore: null, scores: null, lastProbedAt: null, p95Ms: null,
    reviewScope: "product", reviewIncludedInScore: false,
  };
}

export function weeklyItemUrl(site: string, protocol: CatalogAddition["protocol"], slug: string) {
  return `${site}/api/v1/weekly/item/${protocol}/${slug}`;
}

const labels = {
  en: ["Listed without a benchmark score", "Product reviews · excluded from scoring", "Source", "Weekly tests", "Historical score"],
  zh: ["仅收录，暂无评测分", "产品评价 · 不计入评分", "来源", "每周回测", "历史评分"],
  de: ["Gelistet, noch ohne Testwert", "Produktbewertungen · ohne Einfluss auf den Testwert", "Quelle", "Wöchentliche Tests", "Frühere Bewertung"],
  fr: ["Référencé sans score de test", "Avis sur le produit · exclus du score", "Source", "Tests hebdomadaires", "Score historique"],
  ja: ["掲載のみ、未採点", "製品レビュー · 採点対象外", "出典", "週次テスト", "過去のスコア"],
  ko: ["목록에 등록됨, 평가 점수 없음", "제품 리뷰 · 점수에서 제외", "출처", "주간 테스트", "이전 점수"],
  pt: ["Listado sem nota de teste", "Avaliações do produto · fora da nota", "Fonte", "Testes semanais", "Nota histórica"],
  ar: ["مدرج دون درجة اختبار", "مراجعات المنتج · لا تدخل في الدرجة", "المصدر", "الاختبارات الأسبوعية", "الدرجة السابقة"],
} satisfies Record<LocaleCode, [string, string, string, string, string]>;

export function catalogMarkdown(entry: CatalogAddition, site: string, locale: LocaleCode) {
  const [unrated, reviews, source, weekly] = labels[locale];
  const { protocol, slug, reviewCountApproximate, reviewCount } = entry;
  const path = protocol === "a2a" ? "agents" : "mcp";
  const apiPath = protocol === "a2a" ? `agents/${slug}.json` : `mcp/servers/${slug}`;
  return [
    "---",
    `source: A2ABench (${site}/${locale}/${path}/${slug})`,
    "license: CC-BY-4.0",
    `protocol: ${protocol}`,
    "score_status: unrated",
    "composite_score: null",
    "review_included_in_score: false",
    "---", "",
    `# ${entry.name} · ${protocol.toUpperCase()}`,
    "", entry.description[locale], "",
    `- ${unrated}`,
    `- [${source} · ${entry.provider}](${entry.sourceUrl})`,
    `- ${reviews} · [${entry.reviewedProduct} · ${entry.reviewSource}](${entry.reviewUrl}) · ${entry.rating}/${entry.ratingScale} (n=${reviewCountApproximate ? "~" : ""}${reviewCount}) · ${entry.reviewedOn}`,
    `- [${weekly}](${weeklyItemUrl(site, protocol, slug)})`,
    `- [JSON](${site}/api/v1/${apiPath})`, "",
  ].join("\n");
}

export function mcpMarkdown(server: McpServerRecord, site: string, locale: LocaleCode) {
  const [, , source, weekly, snapshot] = labels[locale];
  return [
    "---",
    `source: A2ABench (${site}/${locale}/mcp/${server.slug})`,
    "license: CC-BY-4.0",
    "protocol: mcp",
    `comparable_key: ${server.comparableKey}`,
    `operator_affiliated: ${server.operatorAffiliated}`,
    "---", "",
    `# ${server.name} · MCP`,
    "", mcpPurposes[server.slug]?.[locale] ?? server.description, "",
    `- ${snapshot} · ${server.scores.compositeScore}/100 · ${server.scores.grade} · ${server.lastAuditedAt}`,
    ...(server.liveProbe && server.liveProbe.p95Ms > 0 ? [`- P95 · ${server.liveProbe.p95Ms} ms (n=${server.liveProbe.rounds})`] : []),
    `- [${source} · ${server.provider}](${server.repoUrl ?? server.providerUrl})`,
    `- [${weekly}](${weeklyItemUrl(site, "mcp", server.slug)})`,
    `- [JSON](${site}/api/v1/mcp/servers/${server.slug})`, "",
  ].join("\n");
}
