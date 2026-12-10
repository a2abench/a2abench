import { useEffect, useMemo, useState, type MouseEvent } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronUp,
  LogOut,
  RotateCcw,
  Search,
  SlidersHorizontal,
  X,
} from "lucide-react";
import EmailOtpAuthModal, { type VerifiedAuthUser } from "./EmailOtpAuthModal";
import type { LocaleCode, Messages } from "../i18n/locales";
import { localizePath } from "../i18n/locales";
import type {
  A2AAgentRecord,
  AgentCategory,
  AgentLanguageCode,
  AgentRegion,
  ConnectivityStatus,
  VerificationTier,
  WeeklyAuditSnapshot,
} from "../../packages/core/src/types";
import {
  formatQuietGeoAnnotation,
  GEO_FIELD_LABELS,
  getAgentGeoSearchText,
  getLanguageLabel,
  getRegionLabel,
  LANGUAGE_ORDER,
  REGION_ORDER,
} from "../i18n/regions";
import { sortAgents } from "../../packages/core/src/scoring";
import {
  buildAttributionEnvelope,
  SITE_URL,
} from "../../packages/core/src/attribution";

export interface LeaderboardWorkbenchProps {
  locale: LocaleCode;
  messages: Messages;
  agents: A2AAgentRecord[];
}

type DomainFilter = "all" | AgentCategory;
type RegionFilter = "all" | AgentRegion;
type LanguageFilter = "all" | AgentLanguageCode;
type TierFilter = "all" | VerificationTier;
type PaymentFilter = "all" | "x402" | "ap2" | "free";
type ConnectivityFilter = "all" | "executable" | "gated" | "discovery" | "issues";
type SortField = "score" | "latency" | "uptime";
type SortDirection = "asc" | "desc";

const CATEGORIES: readonly AgentCategory[] = [
  "devops",
  "finance",
  "data",
  "research",
  "enterprise",
  "commerce",
  "security",
  "travel",
] as const;

const MAX_COMPARE = 4;
const PAGE_SIZE = 25;

interface ExtraLabels {
  allShort: string;
  searchShort: string;
  filtersBtn: string;
  resetShort: string;
  clear: string;
  liveAudit: string;
  onlineExecutableShort: string;
  reliabilityShort: string;
  weeklyReportLink: string;
  colReliabilityProtocol: string;
  connectivityLabel: string;
  connExecutable: string;
  connGatedGroup: string;
  connDiscovery: string;
  connIssuesGroup: string;
  connAuthTooltip: string;
  connX402Tooltip: string;
  connDegradedTooltip: string;
  connUnreachableTooltip: string;
  freeShort: string;
  exportLabel: string;
  weeklyMd: string;
  selectForCompare: string;
  removeFromCompare: string;
  loadMore: string;
  showAll: string;
  colVotes: string;
  votesTooltip: string;
  selfHostedBadge: string;
  selfHostedTooltip: string;
  signOut: string;
}

const EXTRA_LABELS: Record<LocaleCode, ExtraLabels> = {
  en: {
    allShort: "All",
    searchShort: "Search...",
    filtersBtn: "Filters",
    resetShort: "Reset",
    clear: "Clear",
    liveAudit: "Audit",
    onlineExecutableShort: "online",
    reliabilityShort: "Reliability",
    weeklyReportLink: "Report",
    colReliabilityProtocol: "Reliability",
    connectivityLabel: "Connectivity",
    connExecutable: "Online",
    connGatedGroup: "Auth / x402",
    connDiscovery: "Card only",
    connIssuesGroup: "Issues",
    connAuthTooltip: "Auth required",
    connX402Tooltip: "x402 gated",
    connDegradedTooltip: "Degraded",
    connUnreachableTooltip: "Unreachable",
    freeShort: "Free",
    exportLabel: "Export",
    weeklyMd: "Weekly .md",
    selectForCompare: "Select to compare",
    removeFromCompare: "Remove from compare",
    loadMore: "Load more",
    showAll: "Show all",
    colVotes: "Votes",
    votesTooltip: "Verified-email community votes (separate from technical Bench Score)",
    selfHostedBadge: "Self-Hosted",
    selfHostedTooltip: "A2ABench self-hosted reference endpoint · Excluded from Top recommendations",
    signOut: "Sign out",
  },
  de: {
    allShort: "Alle",
    searchShort: "Suchen...",
    filtersBtn: "Filter",
    resetShort: "Zurücksetzen",
    clear: "Leeren",
    liveAudit: "Audit",
    onlineExecutableShort: "online",
    reliabilityShort: "Zuverlässigkeit",
    weeklyReportLink: "Bericht",
    colReliabilityProtocol: "Zuverlässigkeit",
    connectivityLabel: "Erreichbarkeit",
    connExecutable: "Online ausführbar",
    connGatedGroup: "Auth & x402",
    connDiscovery: "Nur Card",
    connIssuesGroup: "Gestört / Offline",
    connAuthTooltip: "Auth erforderlich",
    connX402Tooltip: "x402-Zahlungsgate",
    connDegradedTooltip: "Eingeschränkt",
    connUnreachableTooltip: "Unerreichbar",
    freeShort: "Kostenlos",
    exportLabel: "Export",
    weeklyMd: "Wochenbericht .md",
    selectForCompare: "Zum Vergleich wählen",
    removeFromCompare: "Aus Vergleich entfernen",
    loadMore: "Mehr laden",
    showAll: "Alle anzeigen",
    colVotes: "Stimmen",
    votesTooltip: "Verifizierte E-Mail-Stimmen (getrennt vom technischen Bench-Score)",
    selfHostedBadge: "Self-Hosted",
    selfHostedTooltip: "A2ABench Referenz-Endpunkt · Von Top-Empfehlungen ausgeschlossen",
    signOut: "Abmelden",
  },
  fr: {
    allShort: "Tous",
    searchShort: "Rechercher...",
    filtersBtn: "Filtres",
    resetShort: "Réinitialiser",
    clear: "Effacer",
    liveAudit: "Audit",
    onlineExecutableShort: "en ligne",
    reliabilityShort: "Fiabilité",
    weeklyReportLink: "Rapport",
    colReliabilityProtocol: "Fiabilité",
    connectivityLabel: "Connectivité",
    connExecutable: "Exécutable en ligne",
    connGatedGroup: "Auth & x402",
    connDiscovery: "Carte seule",
    connIssuesGroup: "Dégradé / Hors ligne",
    connAuthTooltip: "Auth requise",
    connX402Tooltip: "Paiement x402 requis",
    connDegradedTooltip: "Dégradé",
    connUnreachableTooltip: "Injoignable",
    freeShort: "Gratuit",
    exportLabel: "Export",
    weeklyMd: "Hebdo .md",
    selectForCompare: "Sélectionner pour comparer",
    removeFromCompare: "Retirer de la comparaison",
    loadMore: "Afficher plus",
    showAll: "Tout afficher",
    colVotes: "Votes",
    votesTooltip: "Votes vérifiés par e-mail (séparés du Bench Score technique)",
    selfHostedBadge: "Auto-hébergé",
    selfHostedTooltip: "Point de référence A2ABench · Exclu des recommandations Top",
    signOut: "Déconnexion",
  },
  ja: {
    allShort: "すべて",
    searchShort: "検索...",
    filtersBtn: "絞り込み",
    resetShort: "リセット",
    clear: "クリア",
    liveAudit: "監査",
    onlineExecutableShort: "オンライン",
    reliabilityShort: "信頼性",
    weeklyReportLink: "週報",
    colReliabilityProtocol: "信頼性",
    connectivityLabel: "接続状態",
    connExecutable: "オンライン実行可",
    connGatedGroup: "認証・x402",
    connDiscovery: "カードのみ",
    connIssuesGroup: "低下 / 到達不可",
    connAuthTooltip: "要認証",
    connX402Tooltip: "x402 課金ゲート",
    connDegradedTooltip: "性能低下",
    connUnreachableTooltip: "到達不可",
    freeShort: "無料",
    exportLabel: "出力",
    weeklyMd: "週報 .md",
    selectForCompare: "比較に追加",
    removeFromCompare: "比較から削除",
    loadMore: "さらに表示",
    showAll: "すべて表示",
    colVotes: "推薦",
    votesTooltip: "メール認証済み投票（技術スコアとは完全分離）",
    selfHostedBadge: "自前運用",
    selfHostedTooltip: "A2ABench 参照エンドポイント（Top 推薦から除外）",
    signOut: "ログアウト",
  },
  ko: {
    allShort: "전체",
    searchShort: "검색...",
    filtersBtn: "필터",
    resetShort: "초기화",
    clear: "지우기",
    liveAudit: "점검",
    onlineExecutableShort: "온라인",
    reliabilityShort: "신뢰성",
    weeklyReportLink: "주간 보고",
    colReliabilityProtocol: "신뢰성",
    connectivityLabel: "연결 상태",
    connExecutable: "온라인 실행 가능",
    connGatedGroup: "인증·x402",
    connDiscovery: "카드만",
    connIssuesGroup: "저하 / 불가",
    connAuthTooltip: "인증 필요",
    connX402Tooltip: "x402 결제 게이트",
    connDegradedTooltip: "성능 저하",
    connUnreachableTooltip: "연결 불가",
    freeShort: "무료",
    exportLabel: "내보내기",
    weeklyMd: "주간 .md",
    selectForCompare: "비교에 추가",
    removeFromCompare: "비교에서 제거",
    loadMore: "더 보기",
    showAll: "전체 보기",
    colVotes: "추천",
    votesTooltip: "이메일 인증 커뮤니티 투표(기술 점수와 완전 분리)",
    selfHostedBadge: "자체 호스팅",
    selfHostedTooltip: "A2ABench 기준 엔드포인트 · Top 추천에서 제외",
    signOut: "로그아웃",
  },
  zh: {
    allShort: "全部",
    searchShort: "搜索...",
    filtersBtn: "筛选",
    resetShort: "重置",
    clear: "清空",
    liveAudit: "巡检",
    onlineExecutableShort: "在线可用",
    reliabilityShort: "可靠性",
    weeklyReportLink: "周报",
    colReliabilityProtocol: "可靠性",
    connectivityLabel: "联通状态",
    connExecutable: "在线可执行",
    connGatedGroup: "鉴权 / x402",
    connDiscovery: "仅卡片",
    connIssuesGroup: "异常 / 离线",
    connAuthTooltip: "需鉴权",
    connX402Tooltip: "x402 付费",
    connDegradedTooltip: "降级",
    connUnreachableTooltip: "不可达",
    freeShort: "免费",
    exportLabel: "导出",
    weeklyMd: "周报 .md",
    selectForCompare: "加入对比",
    removeFromCompare: "移出对比",
    loadMore: "显示更多",
    showAll: "查看全部",
    colVotes: "推荐",
    votesTooltip: "已验证邮箱的社区投票（独立统计，不计入客观技术分）",
    selfHostedBadge: "本站自营",
    selfHostedTooltip: "A2ABench 自营参考端点 · 不参与 Top 推荐",
    signOut: "退出",
  },
  pt: {
    allShort: "Todos",
    searchShort: "Buscar...",
    filtersBtn: "Filtros",
    resetShort: "Limpar",
    clear: "Limpar",
    liveAudit: "Auditoria",
    onlineExecutableShort: "online",
    reliabilityShort: "Confiabilidade",
    weeklyReportLink: "Relatório",
    colReliabilityProtocol: "Confiabilidade",
    connectivityLabel: "Conectividade",
    connExecutable: "Executável Online",
    connGatedGroup: "Auth & x402",
    connDiscovery: "Apenas Card",
    connIssuesGroup: "Degradado / Offline",
    connAuthTooltip: "Requer autenticação",
    connX402Tooltip: "Portão x402",
    connDegradedTooltip: "Degradado",
    connUnreachableTooltip: "Inacessível",
    freeShort: "Grátis",
    exportLabel: "Exportar",
    weeklyMd: "Semanal .md",
    selectForCompare: "Selecionar para comparar",
    removeFromCompare: "Remover da comparação",
    loadMore: "Carregar mais",
    showAll: "Mostrar todos",
    colVotes: "Votos",
    votesTooltip: "Votos verificados por e-mail (separados da nota técnica)",
    selfHostedBadge: "Self-Hosted",
    selfHostedTooltip: "Endpoint de referência A2ABench · Excluído das recomendações Top",
    signOut: "Sair",
  },
  ar: {
    allShort: "الكل",
    searchShort: "بحث...",
    filtersBtn: "تصفية",
    resetShort: "إعادة ضبط",
    clear: "مسح",
    liveAudit: "فحص",
    onlineExecutableShort: "متاح",
    reliabilityShort: "الموثوقية",
    weeklyReportLink: "التقرير",
    colReliabilityProtocol: "الموثوقية",
    connectivityLabel: "الاتصال",
    connExecutable: "قابل للتنفيذ",
    connGatedGroup: "مصادقة / x402",
    connDiscovery: "البطاقة فقط",
    connIssuesGroup: "متدهور / غير متاح",
    connAuthTooltip: "يتطلب مصادقة",
    connX402Tooltip: "بوابة دفع x402",
    connDegradedTooltip: "متدهور",
    connUnreachableTooltip: "غير متاح",
    freeShort: "مجاني",
    exportLabel: "تصدير",
    weeklyMd: "أسبوعي .md",
    selectForCompare: "تحديد للمقارنة",
    removeFromCompare: "إزالة من المقارنة",
    loadMore: "عرض المزيد",
    showAll: "عرض الكل",
    colVotes: "التصويت",
    votesTooltip: "تصويت المجتمع عبر بريد موثق (منفصل عن الدرجة التقنية)",
    selfHostedBadge: "مستضاف ذاتياً",
    selfHostedTooltip: "نقطة مرجعية لـ A2ABench · مستبعدة من التوصيات العليا",
    signOut: "خروج",
  },
};

function resolveConnectivityStatus(agent: A2AAgentRecord): ConnectivityStatus {
  if (agent.connectivity?.status) return agent.connectivity.status;
  return agent.verificationTier === "L2"
    ? "online_executable"
    : "card_only_discovery";
}

function matchesConnectivity(
  agent: A2AAgentRecord,
  filter: ConnectivityFilter
): boolean {
  if (filter === "all") return true;
  const status = resolveConnectivityStatus(agent);
  if (filter === "executable") return status === "online_executable";
  if (filter === "gated") {
    return status === "online_auth_gated" || status === "online_x402_gated";
  }
  if (filter === "discovery") return status === "card_only_discovery";
  return status === "degraded" || status === "unreachable";
}

function getAgentReliabilityPct(agent: A2AAgentRecord): number {
  if (
    typeof agent.reliability?.uptime30dPct === "number" &&
    Number.isFinite(agent.reliability.uptime30dPct)
  ) {
    return agent.reliability.uptime30dPct;
  }
  if (
    typeof agent.reliability?.successRatePct === "number" &&
    Number.isFinite(agent.reliability.successRatePct) &&
    agent.reliability.successRatePct > 0
  ) {
    return agent.reliability.successRatePct;
  }
  return agent.uptime30d;
}

function formatPctCompact(value: number): string {
  if (!Number.isFinite(value)) return "0";
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(1);
}

function formatShortProtocolVersion(raw: string): string {
  const cleaned = (raw || "").trim().replace(/^v/i, "");
  if (!cleaned || cleaned.toLowerCase() === "unknown") return "v0.3";
  const parts = cleaned.split(".");
  if (parts.length >= 2) return `v${parts[0]}.${parts[1]}`;
  return `v${cleaned}`;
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

function connectivityDotClass(status: ConnectivityStatus): string {
  switch (status) {
    case "online_executable":
      return "bg-[var(--pass-dot)]";
    case "online_auth_gated":
    case "online_x402_gated":
      return "bg-[var(--warn-fg)]";
    case "degraded":
    case "unreachable":
      return "bg-[var(--fail-fg)]";
    case "card_only_discovery":
    default:
      return "bg-[var(--text-tertiary)]";
  }
}

function getConnectivityTooltip(
  status: ConnectivityStatus,
  extra: ExtraLabels
): string {
  switch (status) {
    case "online_executable":
      return extra.connExecutable;
    case "online_auth_gated":
      return extra.connAuthTooltip;
    case "online_x402_gated":
      return extra.connX402Tooltip;
    case "degraded":
      return extra.connDegradedTooltip;
    case "unreachable":
      return extra.connUnreachableTooltip;
    case "card_only_discovery":
    default:
      return extra.connDiscovery;
  }
}

function formatProtocolTag(agent: A2AAgentRecord): string | null {
  if (agent.payment.supportsX402 && agent.payment.supportsAP2) {
    return "x402 · AP2";
  }
  if (agent.payment.supportsX402) return "x402";
  if (agent.payment.supportsAP2) return "AP2";
  return null;
}

function matchesPayment(agent: A2AAgentRecord, payment: PaymentFilter): boolean {
  switch (payment) {
    case "x402":
      return agent.payment.supportsX402;
    case "ap2":
      return agent.payment.supportsAP2;
    case "free":
      return (
        agent.payment.pricingModel === "free" ||
        agent.payment.pricePerTaskUsd === 0
      );
    case "all":
    default:
      return true;
  }
}

function matchesSearch(agent: A2AAgentRecord, normalizedQuery: string): boolean {
  if (!normalizedQuery) return true;
  if (
    agent.name.toLowerCase().includes(normalizedQuery) ||
    agent.provider.toLowerCase().includes(normalizedQuery) ||
    agent.slug.toLowerCase().includes(normalizedQuery) ||
    agent.cardUrl.toLowerCase().includes(normalizedQuery) ||
    agent.summary.toLowerCase().includes(normalizedQuery)
  ) {
    return true;
  }
  if (agent.tags.some((t) => t.toLowerCase().includes(normalizedQuery))) {
    return true;
  }
  if (getAgentGeoSearchText(agent).includes(normalizedQuery)) {
    return true;
  }
  return agent.skills.some(
    (s) =>
      s.id.toLowerCase().includes(normalizedQuery) ||
      s.name.toLowerCase().includes(normalizedQuery) ||
      s.description.toLowerCase().includes(normalizedQuery)
  );
}

function escapeCsvCell(value: string | number | boolean | null): string {
  const raw = value === null ? "" : String(value);
  if (/[",\r\n]/.test(raw)) {
    return `"${raw.replace(/"/g, '""')}"`;
  }
  return raw;
}

function triggerBrowserDownload(
  content: string,
  filename: string,
  mimeType: string
): void {
  if (typeof window === "undefined" || typeof document === "undefined") return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function LeaderboardWorkbench({
  locale,
  messages,
  agents,
}: LeaderboardWorkbenchProps) {
  const extra = EXTRA_LABELS[locale] ?? EXTRA_LABELS.en;
  const geoLabels = GEO_FIELD_LABELS[locale] ?? GEO_FIELD_LABELS.en;

  const [liveAgents, setLiveAgents] = useState<A2AAgentRecord[]>(agents);
  const [weeklyAudit, setWeeklyAudit] = useState<WeeklyAuditSnapshot | null>(
    null
  );
  const [domain, setDomain] = useState<DomainFilter>("all");
  const [regionFilter, setRegionFilter] = useState<RegionFilter>("all");
  const [languageFilter, setLanguageFilter] = useState<LanguageFilter>("all");
  const [tier, setTier] = useState<TierFilter>("all");
  const [payment, setPayment] = useState<PaymentFilter>("all");
  const [connectivityFilter, setConnectivityFilter] =
    useState<ConnectivityFilter>("all");
  const [filtersOpen, setFiltersOpen] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<SortField>("score");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);
  const [authUser, setAuthUser] = useState<VerifiedAuthUser | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string>("");
  const [voteCounts, setVoteCounts] = useState<Record<string, number>>({});
  const [userVotes, setUserVotes] = useState<Set<string>>(new Set());
  const [votingSlug, setVotingSlug] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [pendingVoteTarget, setPendingVoteTarget] = useState<{ slug: string; name: string } | null>(null);

  // Quiet client-side live hydration from Cloudflare Worker + D1 APIs
  useEffect(() => {
    let cancelled = false;

    const hydrateLive = async (): Promise<void> => {
      const [leaderboardResult, auditResult, authResult, votesResult] = await Promise.allSettled([
        fetch("/api/v1/leaderboard.json", {
          headers: { Accept: "application/json" },
        }),
        fetch("/api/v1/audits/weekly", {
          headers: { Accept: "application/json" },
        }),
        fetch("/api/v1/auth/me", {
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        }),
        fetch("/api/v1/votes/summary", {
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        }),
      ]);

      if (cancelled) return;

      if (leaderboardResult.status === "fulfilled") {
        try {
          const res = leaderboardResult.value;
          const ct = res.headers.get("content-type") ?? "";
          if (res.ok && ct.includes("application/json")) {
            const payload = (await res.json()) as { agents?: unknown };
            if (Array.isArray(payload.agents) && payload.agents.length > 0) {
              const validAgents = payload.agents.filter(
                (item): item is A2AAgentRecord =>
                  Boolean(
                    item &&
                      typeof item === "object" &&
                      typeof (item as A2AAgentRecord).slug === "string" &&
                      (item as A2AAgentRecord).scores &&
                      (item as A2AAgentRecord).payment
                  )
              );
              if (!cancelled && validAgents.length > 0) {
                setLiveAgents(validAgents);
              }
            }
          }
        } catch {
          // Fallback gracefully to SSR agents prop
        }
      }

      if (auditResult.status === "fulfilled") {
        try {
          const res = auditResult.value;
          const ct = res.headers.get("content-type") ?? "";
          if (res.ok && ct.includes("application/json")) {
            const payload = (await res.json()) as {
              ok?: boolean;
              latest?: WeeklyAuditSnapshot;
            };
            if (
              !cancelled &&
              payload.ok &&
              payload.latest &&
              typeof payload.latest.weekLabel === "string"
            ) {
              setWeeklyAudit(payload.latest);
            }
          }
        } catch {
          // Fallback gracefully to computed seed summary
        }
      }

      if (authResult.status === "fulfilled") {
        try {
          const res = authResult.value;
          if (res.ok && (res.headers.get("content-type") ?? "").includes("application/json")) {
            const payload = (await res.json()) as {
              authenticated?: boolean;
              user?: VerifiedAuthUser | null;
              turnstileSiteKey?: string;
            };
            if (!cancelled) {
              if (payload.authenticated && payload.user) {
                setAuthUser(payload.user);
              }
              if (payload.turnstileSiteKey) {
                setTurnstileSiteKey(payload.turnstileSiteKey);
              }
            }
          }
        } catch {
          // ignore
        }
      }

      if (votesResult.status === "fulfilled") {
        try {
          const res = votesResult.value;
          if (res.ok && (res.headers.get("content-type") ?? "").includes("application/json")) {
            const payload = (await res.json()) as {
              ok?: boolean;
              counts?: Record<string, number>;
              userVotes?: string[];
            };
            if (!cancelled && payload.ok) {
              if (payload.counts) setVoteCounts(payload.counts);
              if (Array.isArray(payload.userVotes)) {
                setUserVotes(new Set(payload.userVotes));
              }
            }
          }
        } catch {
          // ignore
        }
      }
    };

    void hydrateLive();
    return () => {
      cancelled = true;
    };
  }, []);

  const submitVoteToggle = async (slug: string, name: string, assumeAuthed = false): Promise<void> => {
    if (!assumeAuthed && !authUser) {
      setPendingVoteTarget({ slug, name });
      setAuthModalOpen(true);
      return;
    }
    if (votingSlug === slug) return;
    setVotingSlug(slug);
    try {
      const res = await fetch(`/api/v1/agents/${encodeURIComponent(slug)}/vote`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.status === 401) {
        setAuthUser(null);
        setPendingVoteTarget({ slug, name });
        setAuthModalOpen(true);
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        voted?: boolean;
        verifiedVotes?: number;
      };
      if (res.ok && data.ok) {
        if (typeof data.verifiedVotes === "number") {
          setVoteCounts((prev) => ({ ...prev, [slug]: data.verifiedVotes! }));
        }
        setUserVotes((prev) => {
          const next = new Set(prev);
          if (data.voted) next.add(slug);
          else next.delete(slug);
          return next;
        });
      }
    } catch {
      // non-fatal
    } finally {
      setVotingSlug(null);
    }
  };

  const handleLogout = async (): Promise<void> => {
    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // ignore
    }
    setAuthUser(null);
    setUserVotes(new Set());
  };

  // Merge live audit items onto agents when individual connectivity fields are missing
  const effectiveAgents = useMemo(() => {
    const items = weeklyAudit?.items;
    if (!items || items.length === 0) return liveAgents;
    const itemBySlug = new Map(items.map((item) => [item.agentSlug, item]));
    return liveAgents.map((agent) => {
      const item = itemBySlug.get(agent.slug);
      if (!item) return agent;
      if (agent.connectivity && agent.reliability) return agent;
      return {
        ...agent,
        protocolVersion:
          item.protocolVersion && item.protocolVersion !== "unknown"
            ? item.protocolVersion
            : agent.protocolVersion,
        cardSha256: item.cardSha256 || agent.cardSha256,
        connectivity: agent.connectivity ?? {
          status: item.connectivityStatus,
          cardReachable: item.cardHttpStatus >= 200 && item.cardHttpStatus < 400,
          cardHttpStatus: item.cardHttpStatus,
          tlsValid: item.tlsValid,
          redirectHops: 0,
          rpcReachable:
            item.connectivityStatus === "online_executable" ||
            item.connectivityStatus === "online_auth_gated" ||
            item.connectivityStatus === "online_x402_gated",
          rpcHttpStatus: item.rpcHttpStatus,
          protocolBinding: item.protocolBinding,
          negotiatedProtocolVersion: item.protocolVersion,
          negotiatedMethod: null,
          corsAllowed: false,
          authRequired: item.connectivityStatus === "online_auth_gated",
          paymentRequired: item.connectivityStatus === "online_x402_gated",
          cardSha256: item.cardSha256,
        },
        reliability: agent.reliability ?? {
          successRatePct: item.successRatePct,
          roundsPassed: 1,
          roundsTotal: 1,
          jitterMs: item.jitterMs,
          coldStartPenaltyMs: 0,
          uptime30dPct: agent.uptime30d,
          schemaDriftDetected: item.schemaDrift,
          lastCheckedAt: item.checkedAt,
        },
      };
    });
  }, [liveAgents, weeklyAudit]);

  const auditSummary = useMemo(() => {
    if (weeklyAudit) {
      return {
        weekLabel: weeklyAudit.weekLabel,
        totalCount: weeklyAudit.totalAgents || effectiveAgents.length,
        executableCount: weeklyAudit.onlineExecutableCount,
        issuesCount: weeklyAudit.unreachableCount,
        avgReliabilityPct: weeklyAudit.avgReliabilityPct,
      };
    }

    let executableCount = 0;
    let issuesCount = 0;
    let reliabilitySum = 0;
    let latestIso = "";

    for (const agent of effectiveAgents) {
      const status = resolveConnectivityStatus(agent);
      if (status === "online_executable") executableCount += 1;
      else if (status === "degraded" || status === "unreachable") {
        issuesCount += 1;
      }
      reliabilitySum += getAgentReliabilityPct(agent);
      if (!latestIso || agent.lastProbedAt > latestIso) {
        latestIso = agent.lastProbedAt;
      }
    }

    const fallbackDate = latestIso
      ? new Date(latestIso)
      : new Date("2026-12-10T06:00:00Z");
    const safeDate = Number.isNaN(fallbackDate.getTime())
      ? new Date("2026-12-10T06:00:00Z")
      : fallbackDate;

    return {
      weekLabel: computeIsoWeekLabel(safeDate),
      totalCount: effectiveAgents.length,
      executableCount,
      issuesCount,
      avgReliabilityPct:
        effectiveAgents.length > 0
          ? Math.round((reliabilitySum / effectiveAgents.length) * 10) / 10
          : 0,
    };
  }, [effectiveAgents, weeklyAudit]);

  const hasL0Agents = useMemo(
    () => effectiveAgents.some((a) => a.verificationTier === "L0"),
    [effectiveAgents]
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredAgents = useMemo(() => {
    const matched = effectiveAgents.filter(
      (a) =>
        (domain === "all" || a.category === domain) &&
        (regionFilter === "all" || (a.region ?? "global") === regionFilter) &&
        (languageFilter === "all" ||
          (a.languages ?? ["en"]).includes(languageFilter)) &&
        (tier === "all" || a.verificationTier === tier) &&
        matchesPayment(a, payment) &&
        matchesConnectivity(a, connectivityFilter) &&
        matchesSearch(a, normalizedQuery)
    );

    if (sortBy === "uptime") {
      const factor = sortDirection === "asc" ? 1 : -1;
      return [...matched].sort((a, b) => {
        const diff = getAgentReliabilityPct(a) - getAgentReliabilityPct(b);
        if (diff !== 0) return diff * factor;
        const scoreDiff = b.compositeScore - a.compositeScore;
        if (scoreDiff !== 0) return scoreDiff;
        return a.slug.localeCompare(b.slug);
      });
    }

    return sortAgents(matched, sortBy, sortDirection);
  }, [
    effectiveAgents,
    domain,
    regionFilter,
    languageFilter,
    tier,
    payment,
    connectivityFilter,
    normalizedQuery,
    sortBy,
    sortDirection,
  ]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [
    domain,
    regionFilter,
    languageFilter,
    tier,
    payment,
    connectivityFilter,
    normalizedQuery,
    sortBy,
    sortDirection,
  ]);

  const visibleAgents = useMemo(
    () => filteredAgents.slice(0, visibleCount),
    [filteredAgents, visibleCount]
  );
  const remainingCount = Math.max(0, filteredAgents.length - visibleAgents.length);

  const agentsBySlug = useMemo(() => {
    const map = new Map<string, A2AAgentRecord>();
    for (const agent of effectiveAgents) {
      map.set(agent.slug, agent);
    }
    return map;
  }, [effectiveAgents]);

  const extraFilterCount =
    (regionFilter !== "all" ? 1 : 0) +
    (languageFilter !== "all" ? 1 : 0) +
    (connectivityFilter !== "all" ? 1 : 0) +
    (tier !== "all" ? 1 : 0) +
    (payment !== "all" ? 1 : 0);

  const hasActiveFilters =
    domain !== "all" || extraFilterCount > 0 || normalizedQuery.length > 0;

  const handleSortClick = (field: SortField): void => {
    if (sortBy === field) {
      setSortDirection((prev) => (prev === "asc" ? "desc" : "asc"));
      return;
    }
    setSortBy(field);
    setSortDirection(field === "latency" ? "asc" : "desc");
  };

  const handleResetFilters = (): void => {
    setDomain("all");
    setRegionFilter("all");
    setLanguageFilter("all");
    setTier("all");
    setPayment("all");
    setConnectivityFilter("all");
    setSearchQuery("");
  };

  const toggleCompare = (slug: string): void => {
    setSelectedSlugs((prev) => {
      if (prev.includes(slug)) {
        return prev.filter((item) => item !== slug);
      }
      if (prev.length >= MAX_COMPARE) {
        return prev;
      }
      return [...prev, slug];
    });
  };

  const handleRowNavigate = (
    event: MouseEvent<HTMLElement>,
    href: string
  ): void => {
    const target = event.target as HTMLElement | null;
    if (target?.closest("a, button, input")) return;
    if (typeof window !== "undefined" && window.getSelection()?.toString()) {
      return;
    }
    if (event.metaKey || event.ctrlKey) {
      window.open(href, "_blank", "noopener,noreferrer");
      return;
    }
    window.location.assign(href);
  };

  const handleExportCsv = (): void => {
    const attributionHeader = `# Source: A2ABench (${SITE_URL}) | CC BY 4.0 | TDM: ${SITE_URL}/.well-known/tdmrep.json`;
    const columns = [
      "rank",
      "slug",
      "name",
      "provider",
      "category",
      "region",
      "country_code",
      "languages",
      "tier",
      "grade",
      "composite_score",
      "protocol",
      "utility",
      "latency",
      "reliability",
      "security",
      "payment",
      "p50_ms",
      "p95_ms",
      "p99_ms",
      "uptime_30d",
      "supports_x402",
      "supports_ap2",
      "pricing_model",
      "price_per_task_usd",
      "card_url",
    ];
    const rows = filteredAgents.map((a, idx) =>
      [
        idx + 1,
        a.slug,
        a.name,
        a.provider,
        a.category,
        a.region ?? "global",
        a.countryCode ?? "",
        (a.languages ?? ["en"]).join("|"),
        a.verificationTier,
        a.grade,
        a.compositeScore,
        a.scores.protocol,
        a.scores.utility,
        a.scores.latency,
        a.scores.reliability,
        a.scores.security,
        a.scores.payment,
        a.p50Ms,
        a.p95Ms,
        a.p99Ms,
        a.uptime30d,
        a.payment.supportsX402,
        a.payment.supportsAP2,
        a.payment.pricingModel,
        a.payment.pricePerTaskUsd,
        a.cardUrl,
      ]
        .map(escapeCsvCell)
        .join(",")
    );
    const csv =
      [attributionHeader, columns.join(","), ...rows].join("\n") + "\n";
    triggerBrowserDownload(
      csv,
      "a2abench-leaderboard.csv",
      "text/csv;charset=utf-8"
    );
  };

  const handleExportJson = (): void => {
    const payload = {
      _attribution: buildAttributionEnvelope(`${SITE_URL}/${locale}`),
      exportedCount: filteredAgents.length,
      totalCount: effectiveAgents.length,
      filters: {
        domain,
        region: regionFilter,
        language: languageFilter,
        tier,
        payment,
        connectivity: connectivityFilter,
        sortBy,
        sortDirection,
        query: searchQuery.trim() || null,
      },
      agents: filteredAgents,
    };
    triggerBrowserDownload(
      JSON.stringify(payload, null, 2) + "\n",
      "a2abench-leaderboard.json",
      "application/json;charset=utf-8"
    );
  };

  const getAriaSort = (
    field: SortField
  ): "ascending" | "descending" | "none" => {
    if (sortBy !== field) return "none";
    return sortDirection === "asc" ? "ascending" : "descending";
  };

  const renderSortableHeader = (field: SortField, label: string) => {
    const active = sortBy === field;
    return (
      <button
        type="button"
        onClick={() => handleSortClick(field)}
        className={`group/sort inline-flex cursor-pointer items-center justify-end gap-1 whitespace-nowrap transition-colors focus-visible:outline-none ${
          active
            ? "font-semibold text-[var(--text-primary)]"
            : "font-medium text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
        }`}
      >
        <span>{label}</span>
        {active ? (
          sortDirection === "asc" ? (
            <ArrowUp aria-hidden="true" className="h-3 w-3 shrink-0" />
          ) : (
            <ArrowDown aria-hidden="true" className="h-3 w-3 shrink-0" />
          )
        ) : (
          <ArrowUpDown
            aria-hidden="true"
            className="h-3 w-3 shrink-0 opacity-45 transition-opacity group-hover/sort:opacity-90"
          />
        )}
      </button>
    );
  };

  const renderCompareCheckbox = (agent: A2AAgentRecord) => {
    const isChecked = selectedSlugs.includes(agent.slug);
    const isDisabled = !isChecked && selectedSlugs.length >= MAX_COMPARE;
    const visibilityClass = isChecked
      ? "opacity-100"
      : selectedSlugs.length > 0
        ? "opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
        : "opacity-45 md:opacity-0 md:group-hover:opacity-100 md:focus-visible:opacity-100";

    return (
      <button
        type="button"
        role="checkbox"
        aria-checked={isChecked}
        aria-label={
          isChecked
            ? `${extra.removeFromCompare}: ${agent.name}`
            : `${extra.selectForCompare}: ${agent.name}`
        }
        disabled={isDisabled}
        onClick={(e) => {
          e.stopPropagation();
          toggleCompare(agent.slug);
        }}
        className={`inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-[4px] border transition-all duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-strong)] ${visibilityClass} ${
          isChecked
            ? "cursor-pointer border-[var(--brand-yellow)] bg-[var(--brand-yellow)] text-[var(--on-brand)]"
            : isDisabled
              ? "cursor-not-allowed border-[var(--border-hairline)] bg-[var(--bg-subtle)] opacity-35"
              : "cursor-pointer border-[var(--border-strong)] bg-transparent hover:border-[var(--text-primary)]"
        }`}
      >
        {isChecked && <Check className="h-2.5 w-2.5" strokeWidth={3} />}
      </button>
    );
  };

  const tierOptions: readonly TierFilter[] = hasL0Agents
    ? (["all", "L2", "L1", "L0"] as const)
    : (["all", "L2", "L1"] as const);

  const connectivityOptions: ReadonlyArray<{
    id: ConnectivityFilter;
    label: string;
  }> = [
    { id: "all", label: extra.allShort },
    { id: "executable", label: extra.connExecutable },
    { id: "gated", label: extra.connGatedGroup },
    { id: "discovery", label: extra.connDiscovery },
    ...(auditSummary.issuesCount > 0
      ? [{ id: "issues" as const, label: extra.connIssuesGroup }]
      : []),
  ];

  const paymentOptions: ReadonlyArray<{ id: PaymentFilter; label: string }> = [
    { id: "all", label: extra.allShort },
    { id: "x402", label: "x402" },
    { id: "ap2", label: "AP2" },
    { id: "free", label: extra.freeShort },
  ];

  const compareHref = localizePath(
    locale,
    `/compare?ids=${selectedSlugs.join(",")}`
  );

  const chipClass = (active: boolean): string =>
    `cursor-pointer whitespace-nowrap rounded-full px-3 py-1 text-[12.5px] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[var(--border-strong)] ${
      active
        ? "bg-[var(--text-primary)] font-medium text-[var(--bg-surface)]"
        : "font-normal text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
    }`;

  return (
    <section
      aria-label={messages.nav.leaderboard}
      className="w-full pt-8 sm:pt-10"
    >
      {/* Calm 1-Row Open Toolbar (No outer box, zero dropdowns) */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        {/* Domain Tabs — quiet direct-click text tabs; count ONLY on All */}
        <div
          role="group"
          aria-label={messages.filters.domainLabel}
          className="flex items-center gap-0.5 overflow-x-auto pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:pb-0"
        >
          <button
            type="button"
            aria-pressed={domain === "all"}
            onClick={() => setDomain("all")}
            className={`cursor-pointer whitespace-nowrap rounded-full px-3 py-1.5 text-[13.5px] transition-colors focus-visible:outline-none ${
              domain === "all"
                ? "bg-[var(--text-primary)] font-medium text-[var(--bg-surface)]"
                : "font-normal text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
            }`}
          >
            <span>{extra.allShort}</span>
            <span
              dir="ltr"
              className={`ltr-isolate num-tabular ms-1 text-[12px] font-light ${
                domain === "all" ? "opacity-75" : "text-[var(--text-tertiary)]"
              }`}
            >
              ({effectiveAgents.length})
            </span>
          </button>

          {CATEGORIES.map((category) => {
            const active = domain === category;
            return (
              <button
                key={category}
                type="button"
                aria-pressed={active}
                onClick={() => setDomain(active ? "all" : category)}
                className={`cursor-pointer whitespace-nowrap rounded-full px-2.5 py-1.5 text-[13.5px] transition-colors focus-visible:outline-none ${
                  active
                    ? "bg-[var(--text-primary)] font-medium text-[var(--bg-surface)]"
                    : "font-normal text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                }`}
              >
                {messages.categories[category]}
              </button>
            );
          })}
        </div>

        {/* Compact Hairline Search + Quiet Filters Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          <div className="relative flex-1 sm:w-48 lg:w-52 lg:flex-none">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
            />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={extra.searchShort}
              aria-label={messages.filters.searchPlaceholder}
              className="w-full rounded-full border border-[var(--border-hairline)] bg-transparent py-1.5 ps-8 pe-7 text-[13px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] focus:outline-none"
            />
            {searchQuery.length > 0 && (
              <button
                type="button"
                onClick={() => setSearchQuery("")}
                aria-label={extra.clear}
                className="absolute end-2.5 top-1/2 -translate-y-1/2 cursor-pointer text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            aria-expanded={filtersOpen}
            aria-controls="leaderboard-filter-panel"
            onClick={() => setFiltersOpen((prev) => !prev)}
            className={`inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] transition-colors focus-visible:outline-none ${
              filtersOpen || extraFilterCount > 0
                ? "border-[var(--border-strong)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)]"
                : "border-[var(--border-hairline)] bg-transparent font-normal text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
            }`}
          >
            <SlidersHorizontal
              aria-hidden="true"
              className="h-3.5 w-3.5 shrink-0"
            />
            <span>{extra.filtersBtn}</span>
            {extraFilterCount > 0 && (
              <span
                dir="ltr"
                className="ltr-isolate num-tabular inline-flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--brand-yellow)] px-1 text-[11px] font-semibold leading-none text-[var(--on-brand)]"
              >
                {extraFilterCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Collapsible Filter Panel (Closed by default, direct-click chips only) */}
      {filtersOpen && (
        <div
          id="leaderboard-filter-panel"
          role="region"
          aria-label={extra.filtersBtn}
          className="mt-3 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-5 py-4"
        >
          <div className="flex flex-col gap-3">
            {/* Service Region */}
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
              <span className="shrink-0 text-[12px] font-medium text-[var(--text-tertiary)] sm:w-24">
                {geoLabels.regionLabel}
              </span>
              <div
                role="group"
                aria-label={geoLabels.regionLabel}
                className="flex flex-wrap items-center gap-1"
              >
                <button
                  type="button"
                  aria-pressed={regionFilter === "all"}
                  onClick={() => setRegionFilter("all")}
                  className={chipClass(regionFilter === "all")}
                >
                  {extra.allShort}
                </button>
                {REGION_ORDER.map((reg) => {
                  const active = regionFilter === reg;
                  return (
                    <button
                      key={reg}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRegionFilter(active ? "all" : reg)}
                      className={chipClass(active)}
                    >
                      {getRegionLabel(reg, locale)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Supported Language */}
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
              <span className="shrink-0 text-[12px] font-medium text-[var(--text-tertiary)] sm:w-24">
                {geoLabels.languageLabel}
              </span>
              <div
                role="group"
                aria-label={geoLabels.languageLabel}
                className="flex flex-wrap items-center gap-1"
              >
                <button
                  type="button"
                  aria-pressed={languageFilter === "all"}
                  onClick={() => setLanguageFilter("all")}
                  className={chipClass(languageFilter === "all")}
                >
                  {extra.allShort}
                </button>
                {LANGUAGE_ORDER.map((langCode) => {
                  const active = languageFilter === langCode;
                  return (
                    <button
                      key={langCode}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setLanguageFilter(active ? "all" : langCode)
                      }
                      className={chipClass(active)}
                    >
                      {getLanguageLabel(langCode, locale)}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Connectivity */}
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
              <span className="shrink-0 text-[12px] font-medium text-[var(--text-tertiary)] sm:w-24">
                {extra.connectivityLabel}
              </span>
              <div
                role="group"
                aria-label={extra.connectivityLabel}
                className="flex flex-wrap items-center gap-1"
              >
                {connectivityOptions.map((opt) => {
                  const active = connectivityFilter === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setConnectivityFilter(
                          opt.id === "all" ? "all" : active ? "all" : opt.id
                        )
                      }
                      className={chipClass(active)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Verification Tier */}
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
              <span className="shrink-0 text-[12px] font-medium text-[var(--text-tertiary)] sm:w-24">
                {messages.filters.tierLabel}
              </span>
              <div
                role="group"
                aria-label={messages.filters.tierLabel}
                className="flex flex-wrap items-center gap-1"
              >
                {tierOptions.map((opt) => {
                  const active = tier === opt;
                  const label = opt === "all" ? extra.allShort : opt;
                  const tooltip =
                    opt === "L2"
                      ? messages.tiers.L2Desc
                      : opt === "L1"
                        ? messages.tiers.L1Desc
                        : opt === "L0"
                          ? messages.tiers.L0Desc
                          : undefined;
                  return (
                    <button
                      key={opt}
                      type="button"
                      aria-pressed={active}
                      title={tooltip}
                      onClick={() =>
                        setTier(opt === "all" ? "all" : active ? "all" : opt)
                      }
                      className={chipClass(active)}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Payment */}
            <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-4">
              <span className="shrink-0 text-[12px] font-medium text-[var(--text-tertiary)] sm:w-24">
                {messages.filters.paymentLabel}
              </span>
              <div
                role="group"
                aria-label={messages.filters.paymentLabel}
                className="flex flex-wrap items-center gap-1"
              >
                {paymentOptions.map((opt) => {
                  const active = payment === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setPayment(
                          opt.id === "all" ? "all" : active ? "all" : opt.id
                        )
                      }
                      className={chipClass(active)}
                    >
                      {opt.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quiet Export Links + Reset */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-3 text-[12.5px]">
              <div className="flex flex-wrap items-center gap-2.5 text-[var(--text-secondary)]">
                <span className="text-[12px] font-medium text-[var(--text-tertiary)]">
                  {extra.exportLabel}
                </span>
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="cursor-pointer transition-colors hover:text-[var(--text-primary)]"
                >
                  CSV
                </button>
                <span aria-hidden="true" className="text-[var(--border-strong)]">
                  ·
                </span>
                <button
                  type="button"
                  onClick={handleExportJson}
                  className="cursor-pointer transition-colors hover:text-[var(--text-primary)]"
                >
                  JSON
                </button>
                <span aria-hidden="true" className="text-[var(--border-strong)]">
                  ·
                </span>
                <a
                  href="/audits/weekly.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 transition-colors hover:text-[var(--text-primary)]"
                >
                  <span>{extra.weeklyMd}</span>
                  <ArrowUpRight
                    aria-hidden="true"
                    className="h-3 w-3 rtl:-scale-x-100"
                  />
                </a>
              </div>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="inline-flex cursor-pointer items-center gap-1 text-[12px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
                >
                  <RotateCcw aria-hidden="true" className="h-3 w-3" />
                  <span>{extra.resetShort}</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Single Calm Editorial Live-Audit Whisper Line + Active Count / Reset */}
      <div className="mt-5 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 text-[12.5px] text-[var(--text-tertiary)]">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--pass-dot)]"
          />
          <span>
            <span dir="ltr" className="ltr-isolate num-tabular">
              {auditSummary.weekLabel}
            </span>{" "}
            {extra.liveAudit}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <span dir="ltr" className="ltr-isolate num-tabular">
              {auditSummary.executableCount}/{auditSummary.totalCount}
            </span>{" "}
            {extra.onlineExecutableShort}
          </span>
          <span aria-hidden="true">·</span>
          <span>
            {extra.reliabilityShort}{" "}
            <span dir="ltr" className="ltr-isolate num-tabular">
              {formatPctCompact(auditSummary.avgReliabilityPct)}%
            </span>
          </span>
          <span aria-hidden="true">·</span>
          <a
            href="/audits/weekly.md"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-0.5 text-[var(--text-secondary)] underline-offset-4 transition-colors hover:text-[var(--text-primary)] hover:underline"
          >
            <span>{extra.weeklyReportLink}</span>
            <ArrowUpRight
              aria-hidden="true"
              className="h-3 w-3 rtl:-scale-x-100"
            />
          </a>
        </p>

        <div className="flex items-center gap-3">
          {authUser && (
            <div className="flex items-center gap-2">
              <span dir="ltr" className="ltr-isolate text-[12px] text-[var(--text-tertiary)]">
                {authUser.emailMasked}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex cursor-pointer items-center gap-1 text-[12px] text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
              >
                <LogOut aria-hidden="true" className="h-3 w-3" />
                <span>{extra.signOut}</span>
              </button>
            </div>
          )}

          {hasActiveFilters && (
            <div className="flex items-center gap-3">
              <span dir="ltr" className="ltr-isolate num-tabular">
                {filteredAgents.length}/{effectiveAgents.length}
              </span>
              <button
                type="button"
                onClick={handleResetFilters}
                className="cursor-pointer text-[var(--text-secondary)] underline-offset-4 transition-colors hover:text-[var(--text-primary)] hover:underline"
              >
                {extra.resetShort}
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Empty State */}
      {filteredAgents.length === 0 ? (
        <div className="mt-6 border-t border-[var(--border-hairline)] py-20 text-center">
          <p className="text-[15px] font-normal text-[var(--text-secondary)]">
            {messages.table.noResults}
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="btn-subtle mt-5 inline-flex cursor-pointer items-center gap-1.5 rounded-full px-4 py-1.5 text-[13px]"
          >
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{messages.filters.resetFilters}</span>
          </button>
        </div>
      ) : (
        <>
          {/* Desktop 5-Column Minimalist Table (hidden md:block) */}
          <div className="mt-3 hidden md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)]">
                    <th
                      scope="col"
                      className="w-20 py-3 ps-2 pe-3 text-start font-medium"
                    >
                      <span className="ps-6">{messages.table.rank}</span>
                    </th>
                    <th
                      scope="col"
                      className="py-3 pe-6 text-start font-medium"
                    >
                      {messages.table.agent}
                    </th>
                    <th
                      scope="col"
                      aria-sort={getAriaSort("score")}
                      className="w-32 px-4 py-3 text-end font-medium"
                    >
                      {renderSortableHeader("score", messages.table.score)}
                    </th>
                    <th
                      scope="col"
                      aria-sort={getAriaSort("latency")}
                      className="w-32 px-4 py-3 text-end font-medium"
                    >
                      {renderSortableHeader("latency", messages.table.latency)}
                    </th>
                    <th
                      scope="col"
                      aria-sort={getAriaSort("uptime")}
                      className="w-40 py-3 ps-4 pe-3 text-end font-medium"
                    >
                      {renderSortableHeader(
                        "uptime",
                        extra.colReliabilityProtocol
                      )}
                    </th>
                    <th
                      scope="col"
                      title={extra.votesTooltip}
                      className="w-20 py-3 ps-3 pe-2 text-end font-medium"
                    >
                      {extra.colVotes}
                    </th>
                  </tr>
                </thead>

                <tbody className="divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)]">
                  {visibleAgents.map((agent, index) => {
                    const rankText = String(index + 1).padStart(2, "0");
                    const agentHref = localizePath(
                      locale,
                      `/agents/${agent.slug}`
                    );
                    const status = resolveConnectivityStatus(agent);
                    const statusTooltip = getConnectivityTooltip(status, extra);
                    const protoVer = formatShortProtocolVersion(
                      agent.connectivity?.negotiatedProtocolVersion ||
                        agent.protocolVersion
                    );
                    const reliabilityPct = getAgentReliabilityPct(agent);
                    const protocolTag = formatProtocolTag(agent);
                    const geoNote = formatQuietGeoAnnotation(agent, locale);

                    return (
                      <tr
                        key={agent.slug}
                        onClick={(e) => handleRowNavigate(e, agentHref)}
                        className="group h-[68px] cursor-pointer transition-colors hover:bg-[var(--bg-subtle)]/65"
                      >
                        {/* 1. # Rank + Subtle Compare Checkbox */}
                        <td className="py-4 ps-2 pe-3 align-middle">
                          <div className="flex items-center gap-2.5">
                            {renderCompareCheckbox(agent)}
                            <span
                              dir="ltr"
                              className="ltr-isolate num-tabular text-[13px] font-light text-[var(--text-tertiary)]"
                            >
                              {rankText}
                            </span>
                          </div>
                        </td>

                        {/* 2. Agent (MAX 2 clean lines) */}
                        <td className="max-w-[440px] py-4 pe-6 align-middle">
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-2 min-w-0">
                              <a
                                href={agentHref}
                                className="truncate text-[15px] font-semibold text-[var(--text-primary)] underline-offset-4 group-hover:underline"
                              >
                                {agent.name}
                              </a>
                              <span
                                role="img"
                                title={statusTooltip}
                                aria-label={statusTooltip}
                                className={`h-1.5 w-1.5 shrink-0 rounded-full ${connectivityDotClass(
                                  status
                                )}`}
                              />
                              {agent.selfHosted && (
                                <span
                                  title={extra.selfHostedTooltip}
                                  className="shrink-0 rounded-full border border-[var(--border-hairline)] px-1.5 py-0.5 text-[10.5px] font-normal leading-none text-[var(--text-tertiary)]"
                                >
                                  {extra.selfHostedBadge}
                                </span>
                              )}
                              {(agent.ownership?.orgVerified || agent.ownership?.claimed) && (
                                <span
                                  title={
                                    agent.ownership.orgVerified
                                      ? `${agent.ownership.legalEntityName || "Verified Org"}`
                                      : "Claimed"
                                  }
                                  className="inline-flex shrink-0 items-center text-[var(--pass-fg)]"
                                >
                                  <BadgeCheck aria-hidden="true" className="h-3.5 w-3.5" />
                                </span>
                              )}
                            </div>

                            <p className="truncate text-[12.5px] font-normal text-[var(--text-tertiary)]">
                              <span>{agent.provider}</span>
                              <span aria-hidden="true" className="mx-1.5">
                                ·
                              </span>
                              <span>{messages.categories[agent.category]}</span>
                              {geoNote && (
                                <>
                                  <span aria-hidden="true" className="mx-1.5">
                                    ·
                                  </span>
                                  <span className="text-[var(--text-secondary)]">
                                    {geoNote}
                                  </span>
                                </>
                              )}
                              <span aria-hidden="true" className="mx-1.5">
                                ·
                              </span>
                              <span dir="ltr" className="ltr-isolate">
                                A2A {protoVer}
                              </span>
                            </p>
                          </div>
                        </td>

                        {/* 3. Composite Score + Plain Grade */}
                        <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                          <span
                            dir="ltr"
                            className="ltr-isolate inline-flex items-baseline justify-end gap-2"
                          >
                            <span className="num-tabular text-[16px] font-semibold text-[var(--text-primary)]">
                              {agent.compositeScore.toFixed(1)}
                            </span>
                            <span className="inline-block w-5 text-start text-[12.5px] font-medium text-[var(--text-secondary)]">
                              {agent.grade}
                            </span>
                          </span>
                        </td>

                        {/* 4. P95 Latency */}
                        <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                          <span
                            dir="ltr"
                            className="ltr-isolate inline-flex items-baseline justify-end"
                          >
                            <span className="num-tabular text-[15px] font-normal text-[var(--text-primary)]">
                              {agent.p95Ms}
                            </span>
                            <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)]">
                              ms
                            </span>
                          </span>
                        </td>

                        {/* 5. Reliability / Protocol */}
                        <td className="py-4 ps-4 pe-3 text-end align-middle whitespace-nowrap">
                          <div className="inline-flex items-baseline justify-end gap-2.5">
                            {protocolTag && (
                              <span
                                dir="ltr"
                                className="ltr-isolate text-[11.5px] font-normal text-[var(--text-secondary)]"
                              >
                                {protocolTag}
                              </span>
                            )}
                            <span
                              dir="ltr"
                              className="ltr-isolate inline-flex items-baseline"
                            >
                              <span className="num-tabular text-[15px] font-normal text-[var(--text-primary)]">
                                {formatPctCompact(reliabilityPct)}
                              </span>
                              <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)]">
                                %
                              </span>
                            </span>
                          </div>
                        </td>

                        {/* 6. Verified Community Votes (Strictly separate from Bench Score) */}
                        <td className="py-4 ps-3 pe-2 text-end align-middle whitespace-nowrap">
                          {(() => {
                            const hasVoted = userVotes.has(agent.slug);
                            const count = voteCounts[agent.slug] ?? agent.verifiedVotes ?? 0;
                            const busy = votingSlug === agent.slug;
                            return (
                              <button
                                type="button"
                                disabled={busy}
                                aria-pressed={hasVoted}
                                title={extra.votesTooltip}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void submitVoteToggle(agent.slug, agent.name);
                                }}
                                className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[12px] transition-colors focus-visible:outline-none ${
                                  hasVoted
                                    ? "border-[var(--brand-yellow)] bg-[var(--brand-yellow)]/20 font-semibold text-[var(--text-primary)]"
                                    : "border-[var(--border-hairline)] bg-transparent font-normal text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                                }`}
                              >
                                <ChevronUp
                                  aria-hidden="true"
                                  className={`h-3 w-3 ${hasVoted ? "text-[var(--text-primary)]" : "text-[var(--text-tertiary)]"}`}
                                  strokeWidth={2.5}
                                />
                                <span dir="ltr" className="ltr-isolate num-tabular">
                                  {count}
                                </span>
                              </button>
                            );
                          })()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Minimalist Sort Strip + 3-Line Cards (md:hidden) */}
          <div className="mt-4 md:hidden">
            <div className="flex items-center justify-end gap-4 border-b border-[var(--border-hairline)] pb-2.5 text-[12px]">
              {renderSortableHeader("score", messages.table.score)}
              {renderSortableHeader("latency", messages.table.latency)}
              {renderSortableHeader("uptime", extra.reliabilityShort)}
            </div>

            <div className="divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)]">
              {visibleAgents.map((agent, index) => {
                const rankText = String(index + 1).padStart(2, "0");
                const agentHref = localizePath(locale, `/agents/${agent.slug}`);
                const status = resolveConnectivityStatus(agent);
                const statusTooltip = getConnectivityTooltip(status, extra);
                const protoVer = formatShortProtocolVersion(
                  agent.connectivity?.negotiatedProtocolVersion ||
                    agent.protocolVersion
                );
                const reliabilityPct = getAgentReliabilityPct(agent);
                const protocolTag = formatProtocolTag(agent);
                const geoNote = formatQuietGeoAnnotation(agent, locale);

                return (
                  <article
                    key={agent.slug}
                    onClick={(e) => handleRowNavigate(e, agentHref)}
                    className="group cursor-pointer py-4 transition-colors active:bg-[var(--bg-subtle)]/60"
                  >
                    {/* Line 1: Checkbox + Rank + Name + Dot | Score + Grade */}
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex min-w-0 items-center gap-2">
                        {renderCompareCheckbox(agent)}
                        <span
                          dir="ltr"
                          className="ltr-isolate num-tabular shrink-0 text-[12.5px] font-light text-[var(--text-tertiary)]"
                        >
                          {rankText}
                        </span>
                        <a
                          href={agentHref}
                          className="truncate text-[15px] font-semibold text-[var(--text-primary)]"
                        >
                          {agent.name}
                        </a>
                        <span
                          role="img"
                          title={statusTooltip}
                          aria-label={statusTooltip}
                          className={`h-1.5 w-1.5 shrink-0 rounded-full ${connectivityDotClass(
                            status
                          )}`}
                        />
                        {agent.selfHosted && (
                          <span className="shrink-0 rounded-full border border-[var(--border-hairline)] px-1.5 py-0.5 text-[10px] font-normal leading-none text-[var(--text-tertiary)]">
                            {extra.selfHostedBadge}
                          </span>
                        )}
                      </div>

                      <span
                        dir="ltr"
                        className="ltr-isolate inline-flex shrink-0 items-baseline gap-1.5"
                      >
                        <span className="num-tabular text-[15px] font-semibold text-[var(--text-primary)]">
                          {agent.compositeScore.toFixed(1)}
                        </span>
                        <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                          {agent.grade}
                        </span>
                      </span>
                    </div>

                    {/* Line 2: Quiet Subtitle */}
                    <p className="mt-1 truncate ps-6 text-[12.5px] font-normal text-[var(--text-tertiary)]">
                      <span>{agent.provider}</span>
                      <span aria-hidden="true" className="mx-1.5">
                        ·
                      </span>
                      <span>{messages.categories[agent.category]}</span>
                      {geoNote && (
                        <>
                          <span aria-hidden="true" className="mx-1.5">
                            ·
                          </span>
                          <span className="text-[var(--text-secondary)]">
                            {geoNote}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="mx-1.5">
                        ·
                      </span>
                      <span dir="ltr" className="ltr-isolate">
                        A2A {protoVer}
                      </span>
                    </p>

                    {/* Line 3: Quiet Metrics Row */}
                    <div className="mt-1.5 flex items-center gap-2.5 ps-6 text-[12.5px] text-[var(--text-secondary)]">
                      <span
                        dir="ltr"
                        className="ltr-isolate inline-flex items-baseline"
                      >
                        <span className="num-tabular text-[var(--text-primary)]">
                          {agent.p95Ms}
                        </span>
                        <span className="ms-0.5 text-[11.5px] font-extralight text-[var(--text-tertiary)]">
                          ms
                        </span>
                      </span>
                      <span
                        aria-hidden="true"
                        className="text-[var(--border-strong)]"
                      >
                        ·
                      </span>
                      <span
                        dir="ltr"
                        className="ltr-isolate inline-flex items-baseline"
                      >
                        <span className="num-tabular text-[var(--text-primary)]">
                          {formatPctCompact(reliabilityPct)}
                        </span>
                        <span className="ms-0.5 text-[11.5px] font-extralight text-[var(--text-tertiary)]">
                          %
                        </span>
                      </span>
                      {protocolTag && (
                        <>
                          <span
                            aria-hidden="true"
                            className="text-[var(--border-strong)]"
                          >
                            ·
                          </span>
                          <span
                            dir="ltr"
                            className="ltr-isolate text-[11.5px] text-[var(--text-secondary)]"
                          >
                            {protocolTag}
                          </span>
                        </>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>

          {/* Calm Progressive Pagination (shown only when > 25 rows match) */}
          {remainingCount > 0 && (
            <div className="mt-6 flex flex-wrap items-center justify-between gap-3 text-[13px]">
              <span
                dir="ltr"
                className="ltr-isolate num-tabular font-light text-[var(--text-tertiary)]"
              >
                {visibleAgents.length} / {filteredAgents.length}
              </span>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() =>
                    setVisibleCount((prev) =>
                      Math.min(filteredAgents.length, prev + PAGE_SIZE)
                    )
                  }
                  className="cursor-pointer rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-4 py-1.5 text-[13px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
                >
                  {extra.loadMore}{" "}
                  <span
                    dir="ltr"
                    className="ltr-isolate num-tabular font-light text-[var(--text-tertiary)]"
                  >
                    (+{Math.min(PAGE_SIZE, remainingCount)})
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setVisibleCount(filteredAgents.length)}
                  className="cursor-pointer text-[12.5px] font-normal text-[var(--text-secondary)] underline-offset-4 transition-colors hover:text-[var(--text-primary)] hover:underline"
                >
                  {extra.showAll} ({filteredAgents.length})
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {/* Floating Apple Frosted-Glass Compare Dock — 100% RTL-safe centering */}
      {selectedSlugs.length > 0 && (
        <div
          role="region"
          aria-label={messages.table.compare}
          className="pointer-events-none fixed inset-x-4 bottom-6 z-40 flex justify-center"
        >
          <div className="pointer-events-auto flex w-full max-w-3xl flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)]/85 px-4 py-3 shadow-[0_12px_36px_rgba(0,0,0,0.12)] backdrop-blur-xl sm:w-auto sm:justify-center dark:shadow-[0_12px_36px_rgba(0,0,0,0.5)]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13px] font-medium text-[var(--text-primary)]">
                <span
                  dir="ltr"
                  className="ltr-isolate num-tabular font-semibold"
                >
                  {selectedSlugs.length}
                </span>
                <span
                  dir="ltr"
                  className="ltr-isolate font-extralight text-[var(--text-tertiary)]"
                >
                  /{MAX_COMPARE}
                </span>{" "}
                <span className="font-normal text-[var(--text-secondary)]">
                  {messages.table.compareSelected}
                </span>
              </span>

              <div className="flex flex-wrap items-center gap-1.5">
                {selectedSlugs.map((slug) => {
                  const rec = agentsBySlug.get(slug);
                  if (!rec) return null;
                  return (
                    <span
                      key={slug}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[12.5px] font-medium text-[var(--text-primary)]"
                    >
                      <span className="max-w-[140px] truncate">{rec.name}</span>
                      <button
                        type="button"
                        onClick={() => toggleCompare(slug)}
                        aria-label={`${extra.removeFromCompare}: ${rec.name}`}
                        className="cursor-pointer text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={() => setSelectedSlugs([])}
                className="cursor-pointer px-2 py-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
              >
                {extra.clear}
              </button>

              <a
                href={compareHref}
                className="btn-brand inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-[13.5px]"
              >
                <span>{messages.table.openCompare}</span>
                <ArrowRight
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 rtl:rotate-180"
                />
              </a>
            </div>
          </div>
        </div>
      )}
      <EmailOtpAuthModal
        open={authModalOpen}
        locale={locale}
        turnstileSiteKey={turnstileSiteKey}
        pendingAgentName={pendingVoteTarget?.name ?? null}
        onClose={() => {
          setAuthModalOpen(false);
          setPendingVoteTarget(null);
        }}
        onAuthenticated={(user) => {
          setAuthUser(user);
          const target = pendingVoteTarget;
          setPendingVoteTarget(null);
          if (target) {
            void submitVoteToggle(target.slug, target.name, true);
          }
        }}
      />
    </section>
  );
}

export default LeaderboardWorkbench;
