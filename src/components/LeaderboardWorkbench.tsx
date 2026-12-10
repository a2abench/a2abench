import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  RotateCcw,
  Search,
  X,
} from "lucide-react";
import type { LocaleCode, Messages } from "../i18n/locales";
import { localizePath } from "../i18n/locales";
import type {
  A2AAgentRecord,
  AgentCategory,
  ConnectivityStatus,
  Grade,
  VerificationTier,
  WeeklyAuditSnapshot,
} from "../../packages/core/src/types";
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
type TierFilter = "all" | VerificationTier;
type PaymentFilter = "all" | "x402" | "ap2" | "free";
type ConnectivityFilter = "all" | "executable" | "gated" | "discovery" | "issues";
type ViewPreset = "overview" | "performance" | "security" | "payments";
type SortField = "score" | "latency" | "uptime" | "payment";
type SortDirection = "asc" | "desc";

const CATEGORIES: readonly AgentCategory[] = [
  "finance",
  "devops",
  "commerce",
  "research",
  "enterprise",
  "security",
  "travel",
  "data",
] as const;

const TIERS: readonly VerificationTier[] = ["L2", "L1", "L0"] as const;

const MAX_COMPARE = 4;

const EXTRA_LABELS: Record<
  LocaleCode,
  {
    clear: string;
    yes: string;
    no: string;
    p50: string;
    p99: string;
    transports: string;
    auth: string;
    extCard: string;
    rails: string;
    capsRefund: string;
    caps: string;
    refund: string;
    selectForCompare: string;
    removeFromCompare: string;
    removeFilter: string;
    weeklyAuditTitle: string;
    scheduleBadge: string;
    verifiedAt: string;
    connExecutable: string;
    connExecutableShort: string;
    connGatedGroup: string;
    connAuthShort: string;
    connX402Short: string;
    connDiscovery: string;
    connDiscoveryShort: string;
    connDegradedShort: string;
    connUnreachableShort: string;
    connIssuesGroup: string;
    avgReliability: string;
    schemaDrifts: string;
    auditMarkdownLink: string;
    auditJsonLink: string;
    liveD1: string;
    driftBadge: string;
  }
> = {
  en: {
    clear: "Clear",
    yes: "Yes",
    no: "No",
    p50: "P50",
    p99: "P99",
    transports: "Transports",
    auth: "Auth",
    extCard: "Extended Card",
    rails: "Settlement Rails",
    capsRefund: "AP2 / Refund",
    caps: "Caps",
    refund: "Refund",
    selectForCompare: "Select to compare",
    removeFromCompare: "Remove from compare",
    removeFilter: "Remove filter",
    weeklyAuditTitle: "Weekly Live Audit",
    scheduleBadge: "Weekly Mon 02:00 UTC · 6h Probes",
    verifiedAt: "Verified",
    connExecutable: "Executable Online",
    connExecutableShort: "Executable",
    connGatedGroup: "Auth & x402 Gated",
    connAuthShort: "Auth Gate",
    connX402Short: "x402 Gate",
    connDiscovery: "Discovery Card",
    connDiscoveryShort: "Card Only",
    connDegradedShort: "Degraded",
    connUnreachableShort: "Unreachable",
    connIssuesGroup: "Degraded / Offline",
    avgReliability: "Avg Reliability",
    schemaDrifts: "Schema Drifts",
    auditMarkdownLink: "Audit .md",
    auditJsonLink: "JSON",
    liveD1: "Live D1",
    driftBadge: "Drift",
  },
  de: {
    clear: "Leeren",
    yes: "Ja",
    no: "Nein",
    p50: "P50",
    p99: "P99",
    transports: "Protokolle",
    auth: "Auth",
    extCard: "Erweiterte Karte",
    rails: "Abrechnung",
    capsRefund: "AP2 / Erstattung",
    caps: "Limits",
    refund: "Erstattung",
    selectForCompare: "Zum Vergleich wählen",
    removeFromCompare: "Aus Vergleich entfernen",
    removeFilter: "Filter entfernen",
    weeklyAuditTitle: "Wöchentliches Live-Audit",
    scheduleBadge: "Mo 02:00 UTC · 6h-Probes",
    verifiedAt: "Geprüft",
    connExecutable: "Online ausführbar",
    connExecutableShort: "Ausführbar",
    connGatedGroup: "Auth & x402 geschützt",
    connAuthShort: "Auth-Gate",
    connX402Short: "x402-Gate",
    connDiscovery: "Discovery-Karte",
    connDiscoveryShort: "Nur Karte",
    connDegradedShort: "Eingeschränkt",
    connUnreachableShort: "Unerreichbar",
    connIssuesGroup: "Gestört / Offline",
    avgReliability: "Ø Zuverlässigkeit",
    schemaDrifts: "Schema-Drifts",
    auditMarkdownLink: "Audit .md",
    auditJsonLink: "JSON",
    liveD1: "Live D1",
    driftBadge: "Drift",
  },
  fr: {
    clear: "Effacer",
    yes: "Oui",
    no: "Non",
    p50: "P50",
    p99: "P99",
    transports: "Transports",
    auth: "Auth",
    extCard: "Carte étendue",
    rails: "Règlement",
    capsRefund: "AP2 / Remboursement",
    caps: "Plafonds",
    refund: "Remb.",
    selectForCompare: "Sélectionner pour comparer",
    removeFromCompare: "Retirer de la comparaison",
    removeFilter: "Retirer le filtre",
    weeklyAuditTitle: "Audit live hebdomadaire",
    scheduleBadge: "Lun 02:00 UTC · Sondes 6h",
    verifiedAt: "Vérifié",
    connExecutable: "Exécutable en ligne",
    connExecutableShort: "Exécutable",
    connGatedGroup: "Protégé Auth & x402",
    connAuthShort: "Auth requis",
    connX402Short: "x402 requis",
    connDiscovery: "Carte découverte",
    connDiscoveryShort: "Carte seule",
    connDegradedShort: "Dégradé",
    connUnreachableShort: "Injoignable",
    connIssuesGroup: "Dégradé / Hors ligne",
    avgReliability: "Fiabilité moy.",
    schemaDrifts: "Dérives schéma",
    auditMarkdownLink: "Audit .md",
    auditJsonLink: "JSON",
    liveD1: "Live D1",
    driftBadge: "Dérive",
  },
  ja: {
    clear: "クリア",
    yes: "対応",
    no: "非対応",
    p50: "P50",
    p99: "P99",
    transports: "トランスポート",
    auth: "認証",
    extCard: "拡張カード",
    rails: "決済レール",
    capsRefund: "AP2 / 返金",
    caps: "上限",
    refund: "返金",
    selectForCompare: "比較に追加",
    removeFromCompare: "比較から削除",
    removeFilter: "フィルタ解除",
    weeklyAuditTitle: "週次ライブ監査",
    scheduleBadge: "毎週月曜 02:00 UTC · 6時間計測",
    verifiedAt: "検証済",
    connExecutable: "オンライン実行可",
    connExecutableShort: "実行可",
    connGatedGroup: "認証・x402 ゲート",
    connAuthShort: "要認証",
    connX402Short: "x402 課金",
    connDiscovery: "ディスカバリ専用",
    connDiscoveryShort: "カードのみ",
    connDegradedShort: "性能低下",
    connUnreachableShort: "到達不可",
    connIssuesGroup: "低下 / 到達不可",
    avgReliability: "平均信頼性",
    schemaDrifts: "スキーマ変動",
    auditMarkdownLink: "監査 .md",
    auditJsonLink: "JSON",
    liveD1: "ライブ D1",
    driftBadge: "変動",
  },
  ko: {
    clear: "지우기",
    yes: "지원",
    no: "미지원",
    p50: "P50",
    p99: "P99",
    transports: "전송 방식",
    auth: "인증",
    extCard: "확장 카드",
    rails: "정산 레일",
    capsRefund: "AP2 / 환불",
    caps: "한도",
    refund: "환불",
    selectForCompare: "비교에 추가",
    removeFromCompare: "비교에서 제거",
    removeFilter: "필터 제거",
    weeklyAuditTitle: "주간 라이브 감사",
    scheduleBadge: "매주 월 02:00 UTC · 6시간 프로브",
    verifiedAt: "검증",
    connExecutable: "온라인 실행 가능",
    connExecutableShort: "실행 가능",
    connGatedGroup: "인증·x402 게이트",
    connAuthShort: "인증 필요",
    connX402Short: "x402 결제",
    connDiscovery: "디스커버리 카드",
    connDiscoveryShort: "카드 전용",
    connDegradedShort: "저하됨",
    connUnreachableShort: "연결 불가",
    connIssuesGroup: "저하 / 오프라인",
    avgReliability: "평균 신뢰성",
    schemaDrifts: "스키마 변동",
    auditMarkdownLink: "감사 .md",
    auditJsonLink: "JSON",
    liveD1: "실시간 D1",
    driftBadge: "변동",
  },
  zh: {
    clear: "清空",
    yes: "支持",
    no: "不支持",
    p50: "P50 延迟",
    p99: "P99 延迟",
    transports: "传输协议",
    auth: "鉴权方案",
    extCard: "扩展卡片",
    rails: "结算通道",
    capsRefund: "额度 / 退款",
    caps: "额度上限",
    refund: "幂等退款",
    selectForCompare: "加入对比",
    removeFromCompare: "移出对比",
    removeFilter: "移除筛选",
    weeklyAuditTitle: "每周实时联通审计",
    scheduleBadge: "每周一 02:00 UTC · 每 6 小时巡检",
    verifiedAt: "最近核验",
    connExecutable: "在线可执行",
    connExecutableShort: "可执行",
    connGatedGroup: "鉴权 / x402 门控",
    connAuthShort: "需鉴权",
    connX402Short: "x402 付费",
    connDiscovery: "仅发现卡片",
    connDiscoveryShort: "仅卡片",
    connDegradedShort: "性能降级",
    connUnreachableShort: "不可达",
    connIssuesGroup: "降级 / 不可达",
    avgReliability: "平均可靠性",
    schemaDrifts: "Schema 漂移",
    auditMarkdownLink: "审计 .md",
    auditJsonLink: "JSON",
    liveD1: "实时 D1",
    driftBadge: "漂移",
  },
  pt: {
    clear: "Limpar",
    yes: "Sim",
    no: "Não",
    p50: "P50",
    p99: "P99",
    transports: "Transportes",
    auth: "Autenticação",
    extCard: "Cartão estendido",
    rails: "Liquidação",
    capsRefund: "AP2 / Reembolso",
    caps: "Limites",
    refund: "Reembolso",
    selectForCompare: "Selecionar para comparar",
    removeFromCompare: "Remover da comparação",
    removeFilter: "Remover filtro",
    weeklyAuditTitle: "Auditoria Semanal ao Vivo",
    scheduleBadge: "Seg 02:00 UTC · Sondas 6h",
    verifiedAt: "Verificado",
    connExecutable: "Executável Online",
    connExecutableShort: "Executável",
    connGatedGroup: "Portão Auth & x402",
    connAuthShort: "Requer Auth",
    connX402Short: "Portão x402",
    connDiscovery: "Cartão Descoberta",
    connDiscoveryShort: "Só Cartão",
    connDegradedShort: "Degradado",
    connUnreachableShort: "Inacessível",
    connIssuesGroup: "Degradado / Offline",
    avgReliability: "Confiabilidade méd.",
    schemaDrifts: "Desvios de Schema",
    auditMarkdownLink: "Auditoria .md",
    auditJsonLink: "JSON",
    liveD1: "D1 ao Vivo",
    driftBadge: "Desvio",
  },
  ar: {
    clear: "مسح",
    yes: "نعم",
    no: "لا",
    p50: "P50",
    p99: "P99",
    transports: "النقل",
    auth: "المصادقة",
    extCard: "البطاقة الموسّعة",
    rails: "قنوات التسوية",
    capsRefund: "AP2 / الاسترداد",
    caps: "حدود",
    refund: "استرداد",
    selectForCompare: "تحديد للمقارنة",
    removeFromCompare: "إزالة من المقارنة",
    removeFilter: "إزالة الفلتر",
    weeklyAuditTitle: "التدقيق الأسبوعي المباشر",
    scheduleBadge: "الإثنين 02:00 UTC · فحص كل 6 ساعات",
    verifiedAt: "آخر تحقق",
    connExecutable: "قابل للتنفيذ مباشرة",
    connExecutableShort: "قابل للتنفيذ",
    connGatedGroup: "بوابة مصادقة / x402",
    connAuthShort: "بوابة مصادقة",
    connX402Short: "بوابة x402",
    connDiscovery: "بطاقة اكتشاف",
    connDiscoveryShort: "بطاقة فقط",
    connDegradedShort: "متدهور",
    connUnreachableShort: "غير متاح",
    connIssuesGroup: "متدهور / غير متاح",
    avgReliability: "متوسط الموثوقية",
    schemaDrifts: "تغيرات المخطط",
    auditMarkdownLink: "تقرير .md",
    auditJsonLink: "JSON",
    liveD1: "D1 مباشر",
    driftBadge: "تغيّر",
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

function formatShortProtocolVersion(raw: string): string {
  const cleaned = (raw || "").trim().replace(/^v/i, "");
  if (!cleaned || cleaned.toLowerCase() === "unknown") return "v0.3";
  const parts = cleaned.split(".");
  if (parts.length >= 2) return `v${parts[0]}.${parts[1]}`;
  return `v${cleaned}`;
}

function formatAuditUtcTimestamp(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().slice(0, 16).replace("T", " ")} UTC`;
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
    case "online_x402_gated":
      return "bg-[#D4A800] dark:bg-[var(--brand-yellow)]";
    case "online_auth_gated":
    case "degraded":
      return "bg-[var(--warn-fg)]";
    case "unreachable":
      return "bg-[var(--fail-fg)]";
    case "card_only_discovery":
    default:
      return "bg-[var(--text-tertiary)]";
  }
}

function connectivityBadgeClass(status: ConnectivityStatus): string {
  switch (status) {
    case "online_executable":
      return "bg-[var(--pass-bg)] text-[var(--pass-fg)]";
    case "online_x402_gated":
      return "bg-[var(--brand-yellow-soft)] text-[var(--text-primary)]";
    case "online_auth_gated":
    case "degraded":
      return "bg-[var(--warn-bg)] text-[var(--warn-fg)]";
    case "unreachable":
      return "bg-[var(--fail-bg)] text-[var(--fail-fg)]";
    case "card_only_discovery":
    default:
      return "bg-[var(--bg-subtle)] text-[var(--text-secondary)]";
  }
}

function gradeBadgeClass(grade: Grade): string {
  switch (grade) {
    case "A+":
    case "A":
      return "bg-[var(--pass-bg)] text-[var(--pass-fg)]";
    case "B+":
    case "B":
      // Strictly neutral Apple gray — NEVER warning orange!
      return "bg-[var(--bg-subtle)] text-[var(--text-body)]";
    case "C":
      return "bg-[var(--warn-bg)] text-[var(--warn-fg)]";
    case "D":
    case "F":
    default:
      return "bg-[var(--fail-bg)] text-[var(--fail-fg)]";
  }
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
  return agent.skills.some(
    (s) =>
      s.id.toLowerCase().includes(normalizedQuery) ||
      s.name.toLowerCase().includes(normalizedQuery) ||
      s.description.toLowerCase().includes(normalizedQuery)
  );
}

function formatPaymentSummary(
  agent: A2AAgentRecord,
  messages: Messages
): string {
  const protocols: string[] = [];
  if (agent.payment.supportsX402) protocols.push("x402");
  if (agent.payment.supportsAP2) protocols.push("AP2");
  if (protocols.length > 0) {
    return protocols.join(" · ");
  }
  if (agent.payment.pricingModel === "free") {
    return messages.report.freePricing;
  }
  if (agent.payment.pricingModel === "enterprise") {
    return messages.report.enterprisePricing;
  }
  return agent.payment.pricingModel;
}

function formatPriceLabel(agent: A2AAgentRecord, messages: Messages): string {
  if (agent.payment.pricePerTaskUsd !== null) {
    if (agent.payment.pricePerTaskUsd === 0) {
      return messages.report.freePricing;
    }
    return `$${agent.payment.pricePerTaskUsd}`;
  }
  if (agent.payment.pricingModel === "free") {
    return messages.report.freePricing;
  }
  if (agent.payment.pricingModel === "enterprise") {
    return messages.report.enterprisePricing;
  }
  return agent.payment.pricingModel;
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

  const [liveAgents, setLiveAgents] = useState<A2AAgentRecord[]>(agents);
  const [weeklyAudit, setWeeklyAudit] = useState<WeeklyAuditSnapshot | null>(null);
  const [auditPersisted, setAuditPersisted] = useState<boolean>(false);
  const [domain, setDomain] = useState<DomainFilter>("all");
  const [tier, setTier] = useState<TierFilter>("all");
  const [payment, setPayment] = useState<PaymentFilter>("all");
  const [connectivityFilter, setConnectivityFilter] =
    useState<ConnectivityFilter>("all");
  const [viewPreset, setViewPreset] = useState<ViewPreset>("overview");
  const [sortBy, setSortBy] = useState<SortField>("score");
  const [sortDirection, setSortDirection] = useState<SortDirection>("desc");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [selectedSlugs, setSelectedSlugs] = useState<string[]>([]);
  const [copiedSlug, setCopiedSlug] = useState<string | null>(null);

  // Quiet client-side live hydration from Cloudflare Worker + D1 APIs
  useEffect(() => {
    let cancelled = false;

    const hydrateLive = async (): Promise<void> => {
      const [leaderboardResult, auditResult] = await Promise.allSettled([
        fetch("/api/v1/leaderboard.json", {
          headers: { Accept: "application/json" },
        }),
        fetch("/api/v1/audits/weekly", {
          headers: { Accept: "application/json" },
        }),
      ]);

      if (cancelled) return;

      if (leaderboardResult.status === "fulfilled") {
        try {
          const res = leaderboardResult.value;
          const ct = res.headers.get("content-type") ?? "";
          if (res.ok && ct.includes("application/json")) {
            const payload = (await res.json()) as {
              agents?: unknown;
            };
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
              persisted?: boolean;
              latest?: WeeklyAuditSnapshot;
            };
            if (
              !cancelled &&
              payload.ok &&
              payload.latest &&
              typeof payload.latest.weekLabel === "string"
            ) {
              setWeeklyAudit(payload.latest);
              setAuditPersisted(Boolean(payload.persisted));
            }
          }
        } catch {
          // Fallback gracefully to computed seed summary
        }
      }
    };

    void hydrateLive();
    return () => {
      cancelled = true;
    };
  }, []);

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
        completedAt: weeklyAudit.completedAt,
        executableCount: weeklyAudit.onlineExecutableCount,
        gatedCount: weeklyAudit.authGatedCount + weeklyAudit.x402GatedCount,
        discoveryCount: weeklyAudit.cardOnlyCount,
        issuesCount: weeklyAudit.unreachableCount,
        avgReliabilityPct: weeklyAudit.avgReliabilityPct,
        schemaDriftCount: weeklyAudit.schemaDriftCount,
      };
    }

    let executableCount = 0;
    let gatedCount = 0;
    let discoveryCount = 0;
    let issuesCount = 0;
    let schemaDriftCount = 0;
    let reliabilitySum = 0;
    let latestIso = "";

    for (const agent of effectiveAgents) {
      const status = resolveConnectivityStatus(agent);
      if (status === "online_executable") executableCount += 1;
      else if (status === "online_auth_gated" || status === "online_x402_gated") {
        gatedCount += 1;
      } else if (status === "card_only_discovery") discoveryCount += 1;
      else issuesCount += 1;

      if (agent.reliability?.schemaDriftDetected) schemaDriftCount += 1;
      reliabilitySum += getAgentReliabilityPct(agent);
      if (!latestIso || agent.lastProbedAt > latestIso) {
        latestIso = agent.lastProbedAt;
      }
    }

    const fallbackDate = latestIso ? new Date(latestIso) : new Date("2026-12-10T06:00:00Z");
    const safeDate = Number.isNaN(fallbackDate.getTime())
      ? new Date("2026-12-10T06:00:00Z")
      : fallbackDate;

    return {
      weekLabel: computeIsoWeekLabel(safeDate),
      completedAt: latestIso || "2026-12-10T06:00:00Z",
      executableCount,
      gatedCount,
      discoveryCount,
      issuesCount,
      avgReliabilityPct:
        effectiveAgents.length > 0
          ? Math.round((reliabilitySum / effectiveAgents.length) * 10) / 10
          : 0,
      schemaDriftCount,
    };
  }, [effectiveAgents, weeklyAudit]);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  // Live e-commerce facet counts computed dynamically against orthogonal filters
  const domainCounts = useMemo(() => {
    const base = effectiveAgents.filter(
      (a) =>
        (tier === "all" || a.verificationTier === tier) &&
        matchesPayment(a, payment) &&
        matchesConnectivity(a, connectivityFilter) &&
        matchesSearch(a, normalizedQuery)
    );
    const counts: Record<DomainFilter, number> = {
      all: base.length,
      finance: 0,
      devops: 0,
      commerce: 0,
      research: 0,
      enterprise: 0,
      security: 0,
      travel: 0,
      data: 0,
    };
    for (const a of base) {
      counts[a.category] += 1;
    }
    return counts;
  }, [effectiveAgents, tier, payment, connectivityFilter, normalizedQuery]);

  const tierCounts = useMemo(() => {
    const base = effectiveAgents.filter(
      (a) =>
        (domain === "all" || a.category === domain) &&
        matchesPayment(a, payment) &&
        matchesConnectivity(a, connectivityFilter) &&
        matchesSearch(a, normalizedQuery)
    );
    const counts: Record<TierFilter, number> = {
      all: base.length,
      L2: 0,
      L1: 0,
      L0: 0,
    };
    for (const a of base) {
      counts[a.verificationTier] += 1;
    }
    return counts;
  }, [effectiveAgents, domain, payment, connectivityFilter, normalizedQuery]);

  const paymentCounts = useMemo(() => {
    const base = effectiveAgents.filter(
      (a) =>
        (domain === "all" || a.category === domain) &&
        (tier === "all" || a.verificationTier === tier) &&
        matchesConnectivity(a, connectivityFilter) &&
        matchesSearch(a, normalizedQuery)
    );
    const counts: Record<PaymentFilter, number> = {
      all: base.length,
      x402: 0,
      ap2: 0,
      free: 0,
    };
    for (const a of base) {
      if (a.payment.supportsX402) counts.x402 += 1;
      if (a.payment.supportsAP2) counts.ap2 += 1;
      if (
        a.payment.pricingModel === "free" ||
        a.payment.pricePerTaskUsd === 0
      ) {
        counts.free += 1;
      }
    }
    return counts;
  }, [effectiveAgents, domain, tier, connectivityFilter, normalizedQuery]);

  const filteredAgents = useMemo(() => {
    const matched = effectiveAgents.filter(
      (a) =>
        (domain === "all" || a.category === domain) &&
        (tier === "all" || a.verificationTier === tier) &&
        matchesPayment(a, payment) &&
        matchesConnectivity(a, connectivityFilter) &&
        matchesSearch(a, normalizedQuery)
    );
    return sortAgents(matched, sortBy, sortDirection);
  }, [
    effectiveAgents,
    domain,
    tier,
    payment,
    connectivityFilter,
    normalizedQuery,
    sortBy,
    sortDirection,
  ]);

  const agentsBySlug = useMemo(() => {
    const map = new Map<string, A2AAgentRecord>();
    for (const agent of effectiveAgents) {
      map.set(agent.slug, agent);
    }
    return map;
  }, [effectiveAgents]);

  const hasActiveFilters =
    domain !== "all" ||
    tier !== "all" ||
    payment !== "all" ||
    connectivityFilter !== "all" ||
    normalizedQuery.length > 0;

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

  const handleCopyCardUrl = (slug: string, cardUrl: string): void => {
    if (typeof navigator !== "undefined" && navigator.clipboard) {
      void navigator.clipboard.writeText(cardUrl).then(() => {
        setCopiedSlug(slug);
        window.setTimeout(() => {
          setCopiedSlug((curr) => (curr === slug ? null : curr));
        }, 1600);
      });
    }
  };

  const handleExportCsv = (): void => {
    const attributionHeader = `# Source: A2ABench (${SITE_URL}) | CC BY 4.0 | TDM: ${SITE_URL}/.well-known/tdmrep.json`;
    const columns = [
      "rank",
      "slug",
      "name",
      "provider",
      "category",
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
    const csv = [attributionHeader, columns.join(","), ...rows].join("\n") + "\n";
    triggerBrowserDownload(csv, "a2abench-leaderboard.csv", "text/csv;charset=utf-8");
  };

  const handleExportJson = (): void => {
    const payload = {
      _attribution: buildAttributionEnvelope(`${SITE_URL}/${locale}`),
      exportedCount: filteredAgents.length,
      totalCount: effectiveAgents.length,
      filters: {
        domain,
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

  const showingLabel = messages.filters.showingCount
    .replace("{count}", String(filteredAgents.length))
    .replace("{total}", String(effectiveAgents.length));

  const getConnectivityShortLabel = (status: ConnectivityStatus): string => {
    switch (status) {
      case "online_executable":
        return extra.connExecutableShort;
      case "online_auth_gated":
        return extra.connAuthShort;
      case "online_x402_gated":
        return extra.connX402Short;
      case "degraded":
        return extra.connDegradedShort;
      case "unreachable":
        return extra.connUnreachableShort;
      case "card_only_discovery":
      default:
        return extra.connDiscoveryShort;
    }
  };

  const renderConnectivityMeta = (agent: A2AAgentRecord) => {
    const status = resolveConnectivityStatus(agent);
    const shortLabel = getConnectivityShortLabel(status);
    const protoVer = formatShortProtocolVersion(
      agent.connectivity?.negotiatedProtocolVersion || agent.protocolVersion
    );
    const hasDrift = Boolean(agent.reliability?.schemaDriftDetected);

    return (
      <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
        <span
          className={`inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-medium leading-none ${connectivityBadgeClass(
            status
          )}`}
        >
          <span
            aria-hidden="true"
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${connectivityDotClass(
              status
            )}`}
          />
          <span>{shortLabel}</span>
        </span>
        <span
          dir="ltr"
          className="ltr-isolate font-mono text-[11px] font-normal text-[var(--text-tertiary)]"
        >
          A2A {protoVer}
        </span>
        {hasDrift && (
          <span className="inline-flex items-center gap-1 rounded-md bg-[var(--warn-bg)] px-1.5 py-0.5 text-[10.5px] font-medium leading-none text-[var(--warn-fg)]">
            {extra.driftBadge}
          </span>
        )}
      </div>
    );
  };

  const renderTierCell = (verificationTier: VerificationTier) => {
    if (verificationTier === "L2") {
      return (
        <span
          className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] whitespace-nowrap"
          title={messages.tiers.L2Desc}
        >
          <span
            aria-hidden="true"
            className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--pass-dot)]"
          />
          <span>{messages.tiers.L2}</span>
        </span>
      );
    }
    return (
      <span
        className="text-[13px] font-normal text-[var(--text-tertiary)] whitespace-nowrap"
        title={
          verificationTier === "L1"
            ? messages.tiers.L1Desc
            : messages.tiers.L0Desc
        }
      >
        {messages.tiers[verificationTier]}
      </span>
    );
  };

  const renderScoreAndGrade = (agent: A2AAgentRecord) => (
    <div className="inline-flex items-center gap-2 whitespace-nowrap">
      <span className="num-tabular text-[16px] font-semibold text-[var(--text-primary)]">
        {agent.compositeScore.toFixed(1)}
      </span>
      <span
        className={`inline-flex min-w-[26px] items-center justify-center rounded-md px-1.5 py-0.5 text-[11.5px] font-medium leading-none ${gradeBadgeClass(
          agent.grade
        )}`}
      >
        {agent.grade}
      </span>
    </div>
  );

  const renderCompareCheckbox = (agent: A2AAgentRecord) => {
    const isChecked = selectedSlugs.includes(agent.slug);
    const isDisabled = !isChecked && selectedSlugs.length >= MAX_COMPARE;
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
        onClick={() => toggleCompare(agent.slug)}
        className={`inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
          isChecked
            ? "cursor-pointer border-[var(--brand-yellow)] bg-[var(--brand-yellow)] text-[var(--on-brand)]"
            : isDisabled
              ? "cursor-not-allowed border-[var(--border-hairline)] bg-[var(--bg-subtle)] opacity-45"
              : "cursor-pointer border-[var(--border-strong)] bg-[var(--bg-surface)] hover:border-[var(--text-primary)]"
        }`}
      >
        {isChecked && <Check className="h-3 w-3" strokeWidth={3} />}
      </button>
    );
  };

  const viewPresets: ReadonlyArray<{ id: ViewPreset; label: string }> = [
    { id: "overview", label: messages.filters.presetOverview },
    { id: "performance", label: messages.filters.presetPerformance },
    { id: "security", label: messages.filters.presetSecurity },
    { id: "payments", label: messages.filters.presetPayments },
  ];

  const sortOptions: ReadonlyArray<{ id: SortField; label: string }> = [
    { id: "score", label: messages.filters.sortScore },
    { id: "latency", label: messages.filters.sortLatency },
    { id: "uptime", label: messages.filters.sortUptime },
    { id: "payment", label: messages.filters.sortPayment },
  ];

  const compareHref = localizePath(
    locale,
    `/compare?ids=${selectedSlugs.join(",")}`
  );

  return (
    <section
      aria-label={messages.nav.leaderboard}
      className="mx-auto max-w-7xl px-4 py-10 sm:px-6 sm:py-14"
    >
      {/* Calm Compact Weekly Live Audit & Connectivity Status Strip */}
      <div
        role="region"
        aria-label={extra.weeklyAuditTitle}
        className="mb-4 rounded-2xl border border-[var(--border-hairline)] bg-[#F5F5F7] px-4 py-3.5 sm:px-5 dark:bg-[#1C1C1E]"
      >
        <div className="flex flex-col gap-3">
          {/* Top line: Week + Verified UTC + Automated Schedule + Agent Markdown / JSON links */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[12.5px]">
              <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                <span
                  aria-hidden="true"
                  className="relative flex h-2 w-2 shrink-0"
                >
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[var(--pass-dot)] opacity-45" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-[var(--pass-dot)]" />
                </span>
                <span>{extra.weeklyAuditTitle}</span>
              </span>

              <span
                dir="ltr"
                className="ltr-isolate num-tabular rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-1.5 py-0.5 font-mono text-[11.5px] font-medium leading-none text-[var(--text-primary)]"
              >
                {auditSummary.weekLabel}
              </span>

              {auditPersisted && (
                <span className="rounded-md bg-[var(--pass-bg)] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[var(--pass-fg)]">
                  {extra.liveD1}
                </span>
              )}

              <span
                aria-hidden="true"
                className="font-extralight text-[var(--border-strong)]"
              >
                ·
              </span>

              <span className="inline-flex items-center gap-1.5 text-[12px] text-[var(--text-secondary)]">
                <span>{extra.verifiedAt}</span>
                <span
                  dir="ltr"
                  className="ltr-isolate num-tabular font-mono text-[11.5px] text-[var(--text-primary)]"
                >
                  {formatAuditUtcTimestamp(auditSummary.completedAt)}
                </span>
              </span>

              <span
                aria-hidden="true"
                className="hidden font-extralight text-[var(--border-strong)] lg:inline"
              >
                ·
              </span>

              <span className="inline-flex items-center rounded-full border border-[var(--border-hairline)] bg-[var(--bg-surface)]/80 px-2.5 py-0.5 text-[11.5px] font-normal text-[var(--text-secondary)]">
                {extra.scheduleBadge}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <a
                href="/audits/weekly.md"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-primary)] transition-colors hover:border-[var(--border-strong)]"
              >
                <span>{extra.auditMarkdownLink}</span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="h-3 w-3 text-[var(--text-tertiary)]"
                />
              </a>
              <a
                href="/api/v1/audits/weekly"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
              >
                <span dir="ltr" className="ltr-isolate font-mono">
                  {extra.auditJsonLink}
                </span>
                <ArrowUpRight
                  aria-hidden="true"
                  className="h-3 w-3 text-[var(--text-tertiary)]"
                />
              </a>
            </div>
          </div>

          {/* Bottom line: Direct-click connectivity filter pills + Avg Reliability & Schema Drift */}
          <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-[var(--border-hairline)] pt-2.5">
            <div
              role="group"
              aria-label={extra.weeklyAuditTitle}
              className="flex flex-wrap items-center gap-1.5"
            >
              {(
                [
                  {
                    id: "executable" as const,
                    label: extra.connExecutable,
                    count: auditSummary.executableCount,
                    dot: "bg-[var(--pass-dot)]",
                  },
                  {
                    id: "gated" as const,
                    label: extra.connGatedGroup,
                    count: auditSummary.gatedCount,
                    dot: "bg-[var(--warn-fg)]",
                  },
                  {
                    id: "discovery" as const,
                    label: extra.connDiscovery,
                    count: auditSummary.discoveryCount,
                    dot: "bg-[var(--text-tertiary)]",
                  },
                  ...(auditSummary.issuesCount > 0
                    ? [
                        {
                          id: "issues" as const,
                          label: extra.connIssuesGroup,
                          count: auditSummary.issuesCount,
                          dot: "bg-[var(--fail-fg)]",
                        },
                      ]
                    : []),
                ]
              ).map((pill) => {
                const active = connectivityFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      setConnectivityFilter(active ? "all" : pill.id)
                    }
                    className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[12px] transition-colors ${
                      active
                        ? "border-[var(--text-primary)] bg-[var(--text-primary)] font-medium text-[var(--bg-surface)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-surface)] font-normal text-[var(--text-body)] hover:border-[var(--border-strong)] hover:text-[var(--text-primary)]"
                    } ${!active && pill.count === 0 ? "opacity-55" : ""}`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                        active ? "bg-[var(--brand-yellow)]" : pill.dot
                      }`}
                    />
                    <span>{pill.label}</span>
                    <span
                      dir="ltr"
                      className={`num-tabular ltr-isolate text-[11.5px] font-light ${
                        active ? "opacity-80" : "text-[var(--text-tertiary)]"
                      }`}
                    >
                      {pill.count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span>{extra.avgReliability}</span>
                <span
                  dir="ltr"
                  className="ltr-isolate num-tabular font-semibold text-[var(--text-primary)]"
                >
                  {auditSummary.avgReliabilityPct.toFixed(1)}%
                </span>
              </span>

              <span
                aria-hidden="true"
                className="font-extralight text-[var(--border-strong)]"
              >
                |
              </span>

              <span className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden="true"
                  className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                    auditSummary.schemaDriftCount > 0
                      ? "bg-[var(--warn-fg)]"
                      : "bg-[var(--pass-dot)]"
                  }`}
                />
                <span>{extra.schemaDrifts}</span>
                <span
                  dir="ltr"
                  className={`ltr-isolate num-tabular font-semibold ${
                    auditSummary.schemaDriftCount > 0
                      ? "text-[var(--warn-fg)]"
                      : "text-[var(--text-primary)]"
                  }`}
                >
                  {auditSummary.schemaDriftCount}
                </span>
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* E-Commerce 3-Row Direct-Click Faceted Filter Shelf (Zero Dropdowns!) */}
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="divide-y divide-[var(--border-hairline)]">
          {/* Row 1: Domain Facets */}
          <div className="flex flex-col gap-2.5 pb-4 sm:flex-row sm:items-start sm:gap-4">
            <span className="shrink-0 pt-1.5 text-start text-[12.5px] font-medium text-[var(--text-secondary)] sm:w-28">
              {messages.filters.domainLabel}
            </span>
            <div
              role="group"
              aria-label={messages.filters.domainLabel}
              className="flex flex-wrap items-center gap-1"
            >
              <button
                type="button"
                aria-pressed={domain === "all"}
                onClick={() => setDomain("all")}
                className={`facet-chip cursor-pointer ${
                  domain === "all" ? "facet-chip-active" : ""
                }`}
              >
                <span>{messages.filters.allDomains}</span>
                <span
                  className={`num-tabular ms-1 text-[12px] font-light ${
                    domain === "all"
                      ? "opacity-75"
                      : "text-[var(--text-tertiary)]"
                  }`}
                >
                  ({domainCounts.all})
                </span>
              </button>

              {CATEGORIES.map((category) => {
                const active = domain === category;
                const count = domainCounts[category];
                return (
                  <button
                    key={category}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setDomain(active ? "all" : category)}
                    className={`facet-chip cursor-pointer ${
                      active ? "facet-chip-active" : ""
                    } ${!active && count === 0 ? "opacity-50" : ""}`}
                  >
                    <span>{messages.categories[category]}</span>
                    <span
                      className={`num-tabular ms-1 text-[12px] font-light ${
                        active ? "opacity-75" : "text-[var(--text-tertiary)]"
                      }`}
                    >
                      ({count})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Row 2: Verification Tier + A2A Payments Facets */}
          <div className="flex flex-col gap-4 py-4 lg:flex-row lg:items-center lg:gap-6">
            {/* Verification Tier */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
              <span className="shrink-0 text-start text-[12.5px] font-medium text-[var(--text-secondary)] sm:w-28">
                {messages.filters.tierLabel}
              </span>
              <div
                role="group"
                aria-label={messages.filters.tierLabel}
                className="flex flex-wrap items-center gap-1"
              >
                <button
                  type="button"
                  aria-pressed={tier === "all"}
                  onClick={() => setTier("all")}
                  className={`facet-chip cursor-pointer ${
                    tier === "all" ? "facet-chip-active" : ""
                  }`}
                >
                  <span>{messages.filters.allTiers}</span>
                  <span
                    className={`num-tabular ms-1 text-[12px] font-light ${
                      tier === "all"
                        ? "opacity-75"
                        : "text-[var(--text-tertiary)]"
                    }`}
                  >
                    ({tierCounts.all})
                  </span>
                </button>

                {TIERS.map((tierOption) => {
                  const active = tier === tierOption;
                  const count = tierCounts[tierOption];
                  return (
                    <button
                      key={tierOption}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setTier(active ? "all" : tierOption)}
                      className={`facet-chip inline-flex cursor-pointer items-center gap-1.5 ${
                        active ? "facet-chip-active" : ""
                      } ${!active && count === 0 ? "opacity-50" : ""}`}
                    >
                      {tierOption === "L2" && (
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--pass-dot)]"
                        />
                      )}
                      <span>{messages.tiers[tierOption]}</span>
                      <span
                        className={`num-tabular text-[12px] font-light ${
                          active ? "opacity-75" : "text-[var(--text-tertiary)]"
                        }`}
                      >
                        ({count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              aria-hidden="true"
              className="hidden h-5 w-px shrink-0 bg-[var(--border-hairline)] lg:block"
            />

            {/* A2A Payments */}
            <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-3">
              <span className="shrink-0 text-start text-[12.5px] font-medium text-[var(--text-secondary)] sm:w-28 lg:w-auto">
                {messages.filters.paymentLabel}
              </span>
              <div
                role="group"
                aria-label={messages.filters.paymentLabel}
                className="flex flex-wrap items-center gap-1"
              >
                {(
                  [
                    { id: "all", label: messages.filters.allPayments },
                    { id: "x402", label: messages.filters.x402Only },
                    { id: "ap2", label: messages.filters.ap2Only },
                    { id: "free", label: messages.filters.freeOnly },
                  ] as const
                ).map((option) => {
                  const active = payment === option.id;
                  const count = paymentCounts[option.id];
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() =>
                        setPayment(
                          option.id === "all"
                            ? "all"
                            : active
                              ? "all"
                              : option.id
                        )
                      }
                      className={`facet-chip cursor-pointer ${
                        active ? "facet-chip-active" : ""
                      } ${!active && count === 0 ? "opacity-50" : ""}`}
                    >
                      <span>{option.label}</span>
                      <span
                        className={`num-tabular ms-1 text-[12px] font-light ${
                          active ? "opacity-75" : "text-[var(--text-tertiary)]"
                        }`}
                      >
                        ({count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Row 3: View Preset Segmented Control + Direct-Click Sort + Search + Export */}
          <div className="flex flex-col gap-4 pt-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex flex-wrap items-center gap-4">
              {/* 4 Direct-Click View Presets (Apple Native Segmented Control) */}
              <div
                role="tablist"
                aria-label={messages.filters.viewPresetLabel}
                className="apple-segmented inline-flex flex-wrap items-center gap-0.5"
              >
                {viewPresets.map((preset) => {
                  const active = viewPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setViewPreset(preset.id)}
                      className={`cursor-pointer rounded-[7px] px-3 py-1.5 text-[13px] transition-all ${
                        active
                          ? "bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                          : "font-normal text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Direct-Click Sort Strip */}
              <div
                role="group"
                aria-label={messages.filters.sortLabel}
                className="flex flex-wrap items-center gap-1"
              >
                <span className="me-1 text-[12px] font-medium text-[var(--text-tertiary)]">
                  {messages.filters.sortLabel}:
                </span>
                {sortOptions.map((option) => {
                  const active = sortBy === option.id;
                  const displayDir: SortDirection = active
                    ? sortDirection
                    : option.id === "latency"
                      ? "asc"
                      : "desc";
                  return (
                    <button
                      key={option.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handleSortClick(option.id)}
                      className={`inline-flex cursor-pointer items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12.5px] transition-colors ${
                        active
                          ? "bg-[var(--bg-subtle)] font-medium text-[var(--text-primary)]"
                          : "font-normal text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/60 hover:text-[var(--text-primary)]"
                      }`}
                    >
                      <span>{option.label}</span>
                      {displayDir === "asc" ? (
                        <ArrowUp
                          aria-hidden="true"
                          className={`h-3 w-3 ${
                            active
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-tertiary)]"
                          }`}
                        />
                      ) : (
                        <ArrowDown
                          aria-hidden="true"
                          className={`h-3 w-3 ${
                            active
                              ? "text-[var(--text-primary)]"
                              : "text-[var(--text-tertiary)]"
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Search + CSV / JSON Export */}
            <div className="flex flex-wrap items-center gap-2 sm:flex-nowrap">
              <div className="relative min-w-[200px] flex-1 sm:w-56 xl:w-60">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-tertiary)]"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={messages.filters.searchPlaceholder}
                  aria-label={messages.filters.searchPlaceholder}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] py-1.5 ps-8 pe-7 text-[13px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors focus:border-[var(--border-strong)] focus:bg-[var(--bg-surface)] focus:outline-none"
                />
                {searchQuery.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery("")}
                    aria-label={extra.clear}
                    className="absolute end-2 top-1/2 -translate-y-1/2 cursor-pointer rounded p-0.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleExportCsv}
                className="btn-subtle inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-[12.5px]"
              >
                <Download aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{messages.filters.exportCsv}</span>
              </button>

              <button
                type="button"
                onClick={handleExportJson}
                className="btn-subtle inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-1.5 text-[12.5px]"
              >
                <Download aria-hidden="true" className="h-3.5 w-3.5" />
                <span>{messages.filters.exportJson}</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Active Filter Tags Summary Bar + Showing Count */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 px-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[13px] font-normal text-[var(--text-secondary)]">
            {showingLabel}
          </p>

          {hasActiveFilters && (
            <div className="flex flex-wrap items-center gap-1.5">
              {domain !== "all" && (
                <button
                  type="button"
                  onClick={() => setDomain("all")}
                  aria-label={`${extra.removeFilter}: ${messages.categories[domain]}`}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-body)] hover:text-[var(--text-primary)]"
                >
                  <span>{messages.categories[domain]}</span>
                  <X className="h-3 w-3 text-[var(--text-tertiary)]" />
                </button>
              )}

              {tier !== "all" && (
                <button
                  type="button"
                  onClick={() => setTier("all")}
                  aria-label={`${extra.removeFilter}: ${messages.tiers[tier]}`}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-body)] hover:text-[var(--text-primary)]"
                >
                  <span>{messages.tiers[tier]}</span>
                  <X className="h-3 w-3 text-[var(--text-tertiary)]" />
                </button>
              )}

              {payment !== "all" && (
                <button
                  type="button"
                  onClick={() => setPayment("all")}
                  aria-label={`${extra.removeFilter}: ${payment}`}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-body)] hover:text-[var(--text-primary)]"
                >
                  <span>
                    {payment === "x402"
                      ? messages.filters.x402Only
                      : payment === "ap2"
                        ? messages.filters.ap2Only
                        : messages.filters.freeOnly}
                  </span>
                  <X className="h-3 w-3 text-[var(--text-tertiary)]" />
                </button>
              )}

              {connectivityFilter !== "all" && (
                <button
                  type="button"
                  onClick={() => setConnectivityFilter("all")}
                  aria-label={`${extra.removeFilter}: ${connectivityFilter}`}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-body)] hover:text-[var(--text-primary)]"
                >
                  <span>
                    {connectivityFilter === "executable"
                      ? extra.connExecutable
                      : connectivityFilter === "gated"
                        ? extra.connGatedGroup
                        : connectivityFilter === "discovery"
                          ? extra.connDiscovery
                          : extra.connIssuesGroup}
                  </span>
                  <X className="h-3 w-3 text-[var(--text-tertiary)]" />
                </button>
              )}

              {normalizedQuery.length > 0 && (
                <button
                  type="button"
                  onClick={() => setSearchQuery("")}
                  aria-label={`${extra.removeFilter}: ${searchQuery}`}
                  className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1 text-[12px] font-medium text-[var(--text-body)] hover:text-[var(--text-primary)]"
                >
                  <span>&ldquo;{searchQuery.trim()}&rdquo;</span>
                  <X className="h-3 w-3 text-[var(--text-tertiary)]" />
                </button>
              )}
            </div>
          )}
        </div>

        {hasActiveFilters && (
          <button
            type="button"
            onClick={handleResetFilters}
            className="inline-flex cursor-pointer items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)] transition-colors hover:text-[var(--text-primary)]"
          >
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{messages.filters.resetFilters}</span>
          </button>
        )}
      </div>

      {/* Empty State */}
      {filteredAgents.length === 0 ? (
        <div className="mt-5 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-16 text-center">
          <p className="text-[15px] font-normal text-[var(--text-secondary)]">
            {messages.table.noResults}
          </p>
          <button
            type="button"
            onClick={handleResetFilters}
            className="btn-subtle mt-5 inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-[13px]"
          >
            <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" />
            <span>{messages.filters.resetFilters}</span>
          </button>
        </div>
      ) : (
        <>
          {/* Desktop Table (hidden md:block) — 72px generous rows */}
          <div className="mt-4 hidden overflow-hidden rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] md:block">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-start">
                <thead>
                  <tr className="border-b border-[var(--border-hairline)] bg-[var(--bg-subtle)]/55 text-[12px] font-medium text-[var(--text-secondary)]">
                    <th scope="col" className="w-12 py-3.5 ps-5 pe-2 text-start">
                      <span className="sr-only">{messages.table.compare}</span>
                    </th>
                    <th scope="col" className="w-14 px-2 py-3.5 text-start">
                      {messages.table.rank}
                    </th>
                    <th scope="col" className="px-4 py-3.5 text-start">
                      {messages.table.agent}
                    </th>
                    <th scope="col" className="px-4 py-3.5 text-start">
                      {messages.table.score}
                    </th>

                    {viewPreset === "overview" && (
                      <>
                        <th scope="col" className="px-4 py-3.5 text-start">
                          {messages.table.tier}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {messages.table.latency}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {messages.table.uptime}
                        </th>
                        <th scope="col" className="py-3.5 ps-4 pe-5 text-start">
                          {messages.table.payments}
                        </th>
                      </>
                    )}

                    {viewPreset === "performance" && (
                      <>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {extra.p50}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {messages.table.latency}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {extra.p99}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {messages.table.uptime}
                        </th>
                        <th scope="col" className="py-3.5 ps-4 pe-5 text-start">
                          {extra.transports}
                        </th>
                      </>
                    )}

                    {viewPreset === "security" && (
                      <>
                        <th scope="col" className="px-4 py-3.5 text-start">
                          {messages.table.tier}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {messages.table.security}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {messages.table.protocol}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-start">
                          {extra.auth}
                        </th>
                        <th scope="col" className="py-3.5 ps-4 pe-5 text-start">
                          {extra.extCard}
                        </th>
                      </>
                    )}

                    {viewPreset === "payments" && (
                      <>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {messages.table.payments}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-start">
                          x402 / AP2
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-end">
                          {messages.table.price}
                        </th>
                        <th scope="col" className="px-4 py-3.5 text-start">
                          {extra.rails}
                        </th>
                        <th scope="col" className="py-3.5 ps-4 pe-5 text-start">
                          {extra.capsRefund}
                        </th>
                      </>
                    )}
                  </tr>
                </thead>

                <tbody className="divide-y divide-[var(--border-hairline)]">
                  {filteredAgents.map((agent, index) => {
                    const rankText = String(index + 1).padStart(2, "0");
                    const agentHref = localizePath(
                      locale,
                      `/agents/${agent.slug}`
                    );
                    const isCopied = copiedSlug === agent.slug;

                    return (
                      <tr
                        key={agent.slug}
                        className="group min-h-[72px] transition-colors hover:bg-[var(--bg-subtle)]/50"
                      >
                        <td className="py-4 ps-5 pe-2 align-middle">
                          {renderCompareCheckbox(agent)}
                        </td>

                        {/* Rank number: Apple Light 300 tabular */}
                        <td className="px-2 py-4 align-middle">
                          <span className="num-tabular text-[18px] font-light text-[var(--text-tertiary)]">
                            {rankText}
                          </span>
                        </td>

                        {/* Agent name + connectivity/version metadata + copyable card URL */}
                        <td className="max-w-[360px] px-4 py-4 align-middle">
                          <div className="flex flex-col gap-1.5">
                            <div className="flex items-baseline gap-2">
                              <a
                                href={agentHref}
                                className="truncate text-[15px] font-semibold text-[var(--text-primary)] underline-offset-4 hover:underline"
                              >
                                {agent.name}
                              </a>
                              <span className="hidden shrink-0 text-[12px] font-normal text-[var(--text-tertiary)] xl:inline">
                                {messages.categories[agent.category]}
                              </span>
                            </div>

                            {renderConnectivityMeta(agent)}

                            <div className="flex items-center gap-1.5">
                              <span
                                dir="ltr"
                                className="ltr-isolate truncate font-mono text-[12px] font-normal text-[var(--text-tertiary)]"
                              >
                                {agent.cardUrl}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopyCardUrl(agent.slug, agent.cardUrl)
                                }
                                aria-label={
                                  isCopied
                                    ? messages.table.copied
                                    : messages.table.copyCard
                                }
                                title={
                                  isCopied
                                    ? messages.table.copied
                                    : messages.table.copyCard
                                }
                                className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                              >
                                {isCopied ? (
                                  <>
                                    <Check className="h-3 w-3 text-[var(--pass-fg)]" />
                                    <span className="text-[var(--pass-fg)]">
                                      {messages.table.copied}
                                    </span>
                                  </>
                                ) : (
                                  <Copy className="h-3 w-3 opacity-70 group-hover:opacity-100" />
                                )}
                              </button>
                            </div>
                          </div>
                        </td>

                        {/* Composite Score + Subtle Grade Pill */}
                        <td className="px-4 py-4 align-middle">
                          {renderScoreAndGrade(agent)}
                        </td>

                        {/* Overview Columns */}
                        {viewPreset === "overview" && (
                          <>
                            <td className="px-4 py-4 align-middle">
                              {renderTierCell(agent.verificationTier)}
                            </td>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span
                                dir="ltr"
                                className="ltr-isolate inline-flex items-baseline"
                              >
                                <span className="num-tabular text-[14px] font-normal text-[var(--text-primary)]">
                                  {agent.p95Ms}
                                </span>
                                <span className="ms-0.5 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                                  ms
                                </span>
                              </span>
                            </td>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span
                                dir="ltr"
                                className="ltr-isolate inline-flex items-baseline"
                              >
                                <span className="num-tabular text-[14px] font-normal text-[var(--text-primary)]">
                                  {getAgentReliabilityPct(agent).toFixed(2)}
                                </span>
                                <span className="ms-0.5 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                                  %
                                </span>
                              </span>
                            </td>
                            <td className="py-4 ps-4 pe-5 align-middle whitespace-nowrap">
                              <div className="flex flex-col gap-0.5">
                                <span className="text-[13px] font-normal text-[var(--text-body)]">
                                  {formatPaymentSummary(agent, messages)}
                                </span>
                                {agent.payment.pricePerTaskUsd !== null && (
                                  <span
                                    dir="ltr"
                                    className="ltr-isolate num-tabular text-[11.5px] font-light text-[var(--text-tertiary)]"
                                  >
                                    {formatPriceLabel(agent, messages)}
                                  </span>
                                )}
                              </div>
                            </td>
                          </>
                        )}

                        {/* Performance Columns */}
                        {viewPreset === "performance" && (
                          <>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span
                                dir="ltr"
                                className="ltr-isolate inline-flex items-baseline"
                              >
                                <span className="num-tabular text-[14px] font-normal text-[var(--text-body)]">
                                  {agent.p50Ms}
                                </span>
                                <span className="ms-0.5 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                                  ms
                                </span>
                              </span>
                            </td>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span
                                dir="ltr"
                                className="ltr-isolate inline-flex items-baseline"
                              >
                                <span className="num-tabular text-[14px] font-medium text-[var(--text-primary)]">
                                  {agent.p95Ms}
                                </span>
                                <span className="ms-0.5 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                                  ms
                                </span>
                              </span>
                            </td>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span
                                dir="ltr"
                                className="ltr-isolate inline-flex items-baseline"
                              >
                                <span className="num-tabular text-[14px] font-normal text-[var(--text-body)]">
                                  {agent.p99Ms}
                                </span>
                                <span className="ms-0.5 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                                  ms
                                </span>
                              </span>
                            </td>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span
                                dir="ltr"
                                className="ltr-isolate inline-flex items-baseline"
                              >
                                <span className="num-tabular text-[14px] font-normal text-[var(--text-primary)]">
                                  {getAgentReliabilityPct(agent).toFixed(2)}
                                </span>
                                <span className="ms-0.5 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                                  %
                                </span>
                              </span>
                            </td>
                            <td className="py-4 ps-4 pe-5 align-middle whitespace-nowrap text-[13px] font-normal text-[var(--text-body)]">
                              <span className="ltr-isolate">
                                {agent.transports.join(" · ")}
                              </span>
                            </td>
                          </>
                        )}

                        {/* Security Columns */}
                        {viewPreset === "security" && (
                          <>
                            <td className="px-4 py-4 align-middle">
                              {renderTierCell(agent.verificationTier)}
                            </td>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span className="num-tabular text-[14px] font-medium text-[var(--text-primary)]">
                                {agent.scores.security}
                              </span>
                              <span className="text-[12px] font-extralight text-[var(--text-tertiary)]">
                                /100
                              </span>
                            </td>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span className="num-tabular text-[14px] font-normal text-[var(--text-body)]">
                                {agent.scores.protocol}
                              </span>
                              <span className="text-[12px] font-extralight text-[var(--text-tertiary)]">
                                /100
                              </span>
                            </td>
                            <td className="px-4 py-4 align-middle text-[13px] font-normal text-[var(--text-body)]">
                              <span className="ltr-isolate">
                                {agent.authSchemes.length > 0
                                  ? agent.authSchemes.join(" · ")
                                  : "—"}
                              </span>
                            </td>
                            <td className="py-4 ps-4 pe-5 align-middle whitespace-nowrap text-[13px]">
                              {agent.supportsExtendedCard ? (
                                <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                                  <span
                                    aria-hidden="true"
                                    className="h-1.5 w-1.5 rounded-full bg-[var(--pass-dot)]"
                                  />
                                  <span>{extra.yes}</span>
                                </span>
                              ) : (
                                <span className="font-normal text-[var(--text-tertiary)]">
                                  {extra.no}
                                </span>
                              )}
                            </td>
                          </>
                        )}

                        {/* Payments Columns */}
                        {viewPreset === "payments" && (
                          <>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span className="num-tabular text-[14px] font-medium text-[var(--text-primary)]">
                                {agent.scores.payment}
                              </span>
                              <span className="text-[12px] font-extralight text-[var(--text-tertiary)]">
                                /100
                              </span>
                            </td>
                            <td className="px-4 py-4 align-middle whitespace-nowrap text-[13px] font-normal text-[var(--text-body)]">
                              {formatPaymentSummary(agent, messages)}
                            </td>
                            <td className="px-4 py-4 text-end align-middle whitespace-nowrap">
                              <span className="num-tabular text-[13.5px] font-normal text-[var(--text-primary)]">
                                {formatPriceLabel(agent, messages)}
                              </span>
                            </td>
                            <td className="max-w-[200px] truncate px-4 py-4 align-middle text-[12.5px] font-normal text-[var(--text-secondary)]">
                              <span className="ltr-isolate">
                                {agent.payment.settlementRails.length > 0
                                  ? agent.payment.settlementRails
                                      .slice(0, 2)
                                      .join(" · ")
                                  : "—"}
                              </span>
                            </td>
                            <td className="py-4 ps-4 pe-5 align-middle whitespace-nowrap text-[12.5px]">
                              {agent.payment.mandateCapsSupported ||
                              agent.payment.refundIdempotent ? (
                                <span className="inline-flex items-center gap-1.5 font-normal text-[var(--text-body)]">
                                  {agent.payment.mandateCapsSupported &&
                                    agent.payment.refundIdempotent && (
                                      <span
                                        aria-hidden="true"
                                        className="h-1.5 w-1.5 rounded-full bg-[var(--pass-dot)]"
                                      />
                                    )}
                                  <span>
                                    {[
                                      agent.payment.mandateCapsSupported
                                        ? extra.caps
                                        : null,
                                      agent.payment.refundIdempotent
                                        ? extra.refund
                                        : null,
                                    ]
                                      .filter(Boolean)
                                      .join(" · ")}
                                  </span>
                                </span>
                              ) : (
                                <span className="text-[var(--text-tertiary)]">
                                  —
                                </span>
                              )}
                            </td>
                          </>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Mobile Cards (md:hidden) */}
          <div className="mt-4 space-y-3 md:hidden">
            {filteredAgents.map((agent, index) => {
              const rankText = String(index + 1).padStart(2, "0");
              const agentHref = localizePath(locale, `/agents/${agent.slug}`);
              const isCopied = copiedSlug === agent.slug;

              return (
                <article
                  key={agent.slug}
                  className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                      <div className="pt-0.5">{renderCompareCheckbox(agent)}</div>
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2">
                          <span className="num-tabular text-[16px] font-light text-[var(--text-tertiary)]">
                            {rankText}
                          </span>
                          <a
                            href={agentHref}
                            className="truncate text-[15px] font-semibold text-[var(--text-primary)] underline-offset-4 hover:underline"
                          >
                            {agent.name}
                          </a>
                        </div>
                        <p className="mt-0.5 text-[12.5px] font-normal text-[var(--text-secondary)]">
                          {agent.provider}
                          <span className="mx-1.5 font-extralight text-[var(--text-tertiary)]">
                            ·
                          </span>
                          {messages.categories[agent.category]}
                        </p>
                        <div className="mt-1.5">{renderConnectivityMeta(agent)}</div>
                      </div>
                    </div>

                    <div className="shrink-0">{renderScoreAndGrade(agent)}</div>
                  </div>

                  {/* Copyable real card URL */}
                  <div className="mt-2.5 flex items-center gap-1.5">
                    <span
                      dir="ltr"
                      className="ltr-isolate truncate font-mono text-[12px] font-normal text-[var(--text-tertiary)]"
                    >
                      {agent.cardUrl}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopyCardUrl(agent.slug, agent.cardUrl)
                      }
                      aria-label={
                        isCopied
                          ? messages.table.copied
                          : messages.table.copyCard
                      }
                      className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                    >
                      {isCopied ? (
                        <>
                          <Check className="h-3 w-3 text-[var(--pass-fg)]" />
                          <span className="text-[var(--pass-fg)]">
                            {messages.table.copied}
                          </span>
                        </>
                      ) : (
                        <Copy className="h-3 w-3" />
                      )}
                    </button>
                  </div>

                  {/* Preset-aware 3-column metrics strip */}
                  <dl className="mt-4 grid grid-cols-3 gap-3 border-t border-[var(--border-hairline)] pt-3.5 text-start">
                    {viewPreset === "overview" && (
                      <>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {messages.table.tier}
                          </dt>
                          <dd className="mt-1">
                            {renderTierCell(agent.verificationTier)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {messages.table.latency}
                          </dt>
                          <dd className="mt-1 whitespace-nowrap text-[13.5px] font-normal text-[var(--text-primary)]">
                            <span
                              dir="ltr"
                              className="ltr-isolate inline-flex items-baseline"
                            >
                              <span className="num-tabular">{agent.p95Ms}</span>
                              <span className="ms-0.5 text-[11.5px] font-extralight text-[var(--text-tertiary)]">
                                ms
                              </span>
                            </span>
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {messages.table.uptime}
                          </dt>
                          <dd className="mt-1 whitespace-nowrap text-[13.5px] font-normal text-[var(--text-primary)]">
                            <span
                              dir="ltr"
                              className="ltr-isolate inline-flex items-baseline"
                            >
                              <span className="num-tabular">
                                {getAgentReliabilityPct(agent).toFixed(2)}
                              </span>
                              <span className="ms-0.5 text-[11.5px] font-extralight text-[var(--text-tertiary)]">
                                %
                              </span>
                            </span>
                          </dd>
                        </div>
                      </>
                    )}

                    {viewPreset === "performance" && (
                      <>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {extra.p50}
                          </dt>
                          <dd className="mt-1 whitespace-nowrap text-[13.5px] text-[var(--text-body)]">
                            <span
                              dir="ltr"
                              className="ltr-isolate inline-flex items-baseline"
                            >
                              <span className="num-tabular">{agent.p50Ms}</span>
                              <span className="ms-0.5 text-[11.5px] font-extralight text-[var(--text-tertiary)]">
                                ms
                              </span>
                            </span>
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {messages.table.latency}
                          </dt>
                          <dd className="mt-1 whitespace-nowrap text-[13.5px] font-medium text-[var(--text-primary)]">
                            <span
                              dir="ltr"
                              className="ltr-isolate inline-flex items-baseline"
                            >
                              <span className="num-tabular">{agent.p95Ms}</span>
                              <span className="ms-0.5 text-[11.5px] font-extralight text-[var(--text-tertiary)]">
                                ms
                              </span>
                            </span>
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {messages.table.uptime}
                          </dt>
                          <dd className="mt-1 whitespace-nowrap text-[13.5px] text-[var(--text-primary)]">
                            <span
                              dir="ltr"
                              className="ltr-isolate inline-flex items-baseline"
                            >
                              <span className="num-tabular">
                                {getAgentReliabilityPct(agent).toFixed(2)}
                              </span>
                              <span className="ms-0.5 text-[11.5px] font-extralight text-[var(--text-tertiary)]">
                                %
                              </span>
                            </span>
                          </dd>
                        </div>
                      </>
                    )}

                    {viewPreset === "security" && (
                      <>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {messages.table.security}
                          </dt>
                          <dd className="mt-1 whitespace-nowrap text-[13.5px] font-medium text-[var(--text-primary)]">
                            <span className="num-tabular">
                              {agent.scores.security}
                            </span>
                            <span className="text-[11.5px] font-extralight text-[var(--text-tertiary)]">
                              /100
                            </span>
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {extra.auth}
                          </dt>
                          <dd className="mt-1 truncate text-[12.5px] text-[var(--text-body)]">
                            {agent.authSchemes[0] ?? "—"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {extra.extCard}
                          </dt>
                          <dd className="mt-1 text-[12.5px] text-[var(--text-body)]">
                            {agent.supportsExtendedCard ? extra.yes : extra.no}
                          </dd>
                        </div>
                      </>
                    )}

                    {viewPreset === "payments" && (
                      <>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {messages.table.payments}
                          </dt>
                          <dd className="mt-1 whitespace-nowrap text-[13.5px] font-medium text-[var(--text-primary)]">
                            <span className="num-tabular">
                              {agent.scores.payment}
                            </span>
                            <span className="text-[11.5px] font-extralight text-[var(--text-tertiary)]">
                              /100
                            </span>
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            x402 / AP2
                          </dt>
                          <dd className="mt-1 truncate text-[12.5px] text-[var(--text-body)]">
                            {formatPaymentSummary(agent, messages)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                            {messages.table.price}
                          </dt>
                          <dd className="mt-1 num-tabular text-[13px] text-[var(--text-primary)]">
                            {formatPriceLabel(agent, messages)}
                          </dd>
                        </div>
                      </>
                    )}
                  </dl>
                </article>
              );
            })}
          </div>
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
                <span className="num-tabular font-semibold">
                  {selectedSlugs.length}
                </span>
                <span className="font-extralight text-[var(--text-tertiary)]">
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
    </section>
  );
}

export default LeaderboardWorkbench;
