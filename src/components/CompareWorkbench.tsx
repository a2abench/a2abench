import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Check, ExternalLink, Link2, X } from "lucide-react";
import { projectSummary } from "../i18n/projects";
import type { LocaleCode, Messages } from "../i18n/locales";
import { localizePath } from "../i18n/locales";
import type {
  A2AAgentRecord,
  Grade,
  VerificationTier,
} from "../../packages/core/src/types";

export interface CompareWorkbenchProps {
  locale: LocaleCode;
  messages: Messages;
  agents: A2AAgentRecord[];
}

type DiffFilterMode = "all" | "diff" | "winners";

const DEFAULT_COMPARE_SLUGS: readonly string[] = [
  "khoaphan-a2a-engineering",
  "mandateshield-payments-a2a",
  "amplitude-discovery-a2a",
] as const;

const MAX_COMPARE = 4;

const COMPARE_EXTRA: Record<
  LocaleCode,
  {
    allMetrics: string;
    differencesOnly: string;
    winnersOnly: string;
    metricCol: string;
    yes: string;
    no: string;
    p99: string;
    noDiffState: string;
    showAllMetrics: string;
    selectMoreHint: string;
    removeAgent: string;
  }
> = {
  en: {
    allMetrics: "All Metrics",
    differencesOnly: "Differences Only",
    winnersOnly: "Winners Only",
    metricCol: "Metric",
    yes: "Yes",
    no: "No",
    p99: "P99 Latency",
    noDiffState: "All compared agents share identical values for this view.",
    showAllMetrics: "Show all metrics",
    selectMoreHint: "Select at least 2 agents above to compare metrics side by side.",
    removeAgent: "Remove agent",
  },
  de: {
    allMetrics: "Alle Metriken",
    differencesOnly: "Nur Unterschiede",
    winnersOnly: "Nur Bestwerte",
    metricCol: "Metrik",
    yes: "Ja",
    no: "Nein",
    p99: "P99-Latenz",
    noDiffState: "Alle verglichenen Agenten haben identische Werte in dieser Ansicht.",
    showAllMetrics: "Alle Metriken anzeigen",
    selectMoreHint: "Wählen Sie oben mindestens 2 Agenten für den Vergleich aus.",
    removeAgent: "Agent entfernen",
  },
  fr: {
    allMetrics: "Toutes les métriques",
    differencesOnly: "Différences uniquement",
    winnersOnly: "Gagnants uniquement",
    metricCol: "Métrique",
    yes: "Oui",
    no: "Non",
    p99: "Latence P99",
    noDiffState: "Tous les agents comparés ont des valeurs identiques dans cette vue.",
    showAllMetrics: "Afficher toutes les métriques",
    selectMoreHint: "Sélectionnez au moins 2 agents ci-dessus pour les comparer.",
    removeAgent: "Retirer l'agent",
  },
  ja: {
    allMetrics: "すべての指標",
    differencesOnly: "差分のみ",
    winnersOnly: "優位項目のみ",
    metricCol: "指標",
    yes: "対応",
    no: "非対応",
    p99: "P99 レイテンシ",
    noDiffState: "この表示では比較対象のエージェント間に差分がありません。",
    showAllMetrics: "すべての指標を表示",
    selectMoreHint: "比較するには上で 2 つ以上のエージェントを選択してください。",
    removeAgent: "エージェントを削除",
  },
  ko: {
    allMetrics: "전체 지표",
    differencesOnly: "차이점만 보기",
    winnersOnly: "우위 항목만",
    metricCol: "지표",
    yes: "지원",
    no: "미지원",
    p99: "P99 지연 시간",
    noDiffState: "선택된 에이전트 간 이 보기의 모든 값이 동일합니다.",
    showAllMetrics: "전체 지표 보기",
    selectMoreHint: "비교하려면 위에서 2개 이상의 에이전트를 선택하세요.",
    removeAgent: "에이전트 제거",
  },
  zh: {
    allMetrics: "全部维度",
    differencesOnly: "仅看差异项",
    winnersOnly: "仅看胜出项",
    metricCol: "评测指标",
    yes: "支持",
    no: "不支持",
    p99: "P99 延迟",
    noDiffState: "所选项目在这些指标上没有差异。",
    showAllMetrics: "查看全部维度",
    selectMoreHint: "请至少选择 2 个智能体。",
    removeAgent: "移除智能体",
  },
  pt: {
    allMetrics: "Todas as métricas",
    differencesOnly: "Apenas diferenças",
    winnersOnly: "Apenas vencedores",
    metricCol: "Métrica",
    yes: "Sim",
    no: "Não",
    p99: "Latência P99",
    noDiffState: "Todos os agentes comparados possuem valores idênticos nesta visualização.",
    showAllMetrics: "Mostrar todas as métricas",
    selectMoreHint: "Selecione pelo menos 2 agentes acima para comparar lado a lado.",
    removeAgent: "Remover agente",
  },
  ar: {
    allMetrics: "جميع المقاييس",
    differencesOnly: "الفروقات فقط",
    winnersOnly: "الأفضل فقط",
    metricCol: "المقياس",
    yes: "نعم",
    no: "لا",
    p99: "زمن الاستجابة P99",
    noDiffState: "تتطابق قيم جميع الوكلاء المقارَنين في هذا العرض.",
    showAllMetrics: "عرض جميع المقاييس",
    selectMoreHint: "اختر وكيلين على الأقل أعلاه للمقارنة جنباً إلى جنب.",
    removeAgent: "إزالة الوكيل",
  },
};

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

function tierRank(tier: VerificationTier): number {
  if (tier === "L2") return 3;
  if (tier === "L1") return 2;
  return 1;
}

function resolveDefaultSlugs(agents: A2AAgentRecord[]): string[] {
  const slugSet = new Set(agents.map((a) => a.slug));
  const defaults = DEFAULT_COMPARE_SLUGS.filter((slug) => slugSet.has(slug));
  if (defaults.length >= 2) {
    return defaults;
  }
  return agents.slice(0, Math.min(3, agents.length)).map((a) => a.slug);
}

interface CompareMetricRow {
  id: string;
  label: string;
  getComparisonKey: (agent: A2AAgentRecord) => string;
  getWinnerSlugs?: (selected: A2AAgentRecord[]) => Set<string>;
  renderValue: (agent: A2AAgentRecord, isWinner: boolean) => ReactNode;
}

interface CompareMetricGroup {
  id: string;
  title: string;
  rows: CompareMetricRow[];
}

function bestNumericWinners(
  selected: A2AAgentRecord[],
  getter: (agent: A2AAgentRecord) => number | null,
  mode: "max" | "min"
): Set<string> {
  const entries = selected
    .map((a) => ({ slug: a.slug, value: getter(a) }))
    .filter((item): item is { slug: string; value: number } => item.value !== null);
  if (entries.length < 2) return new Set();

  let best = entries[0].value;
  let worst = entries[0].value;
  for (const item of entries) {
    if (mode === "max") {
      if (item.value > best) best = item.value;
      if (item.value < worst) worst = item.value;
    } else {
      if (item.value < best) best = item.value;
      if (item.value > worst) worst = item.value;
    }
  }
  if (best === worst) return new Set();

  const winners = new Set<string>();
  for (const item of entries) {
    if (item.value === best) {
      winners.add(item.slug);
    }
  }
  return winners;
}

function bestBooleanWinners(
  selected: A2AAgentRecord[],
  getter: (agent: A2AAgentRecord) => boolean
): Set<string> {
  if (selected.length < 2) return new Set();
  const trues = selected.filter(getter);
  if (trues.length === 0 || trues.length === selected.length) {
    return new Set();
  }
  return new Set(trues.map((a) => a.slug));
}

export function CompareWorkbench({
  locale,
  messages,
  agents,
}: CompareWorkbenchProps) {
  const [search, setSearch] = useState("");
  const extra = COMPARE_EXTRA[locale] ?? COMPARE_EXTRA.en;

  const [selectedSlugs, setSelectedSlugs] = useState<string[]>(() =>
    resolveDefaultSlugs(agents)
  );
  const [diffMode, setDiffMode] = useState<DiffFilterMode>("all");
  const [copiedShare, setCopiedShare] = useState<boolean>(false);
  const hasHydratedUrlRef = useRef<boolean>(false);

  // Read initial ?ids=slug1,slug2,slug3 from URL on mount
  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const idsParam = params.get("ids");
    if (idsParam) {
      const slugSet = new Set(agents.map((a) => a.slug));
      const parsed: string[] = [];
      for (const raw of idsParam.split(",")) {
        const clean = raw.trim();
        if (clean && slugSet.has(clean) && !parsed.includes(clean)) {
          parsed.push(clean);
          if (parsed.length >= MAX_COMPARE) break;
        }
      }
      if (parsed.length === 1) {
        // Pair a single incoming slug with the highest-ranked distinct peer
        const peer = agents.find((a) => a.slug !== parsed[0]);
        if (peer) parsed.push(peer.slug);
      }
      if (parsed.length > 0) {
        setSelectedSlugs(parsed);
      }
    }
    hasHydratedUrlRef.current = true;
  }, [agents]);

  // Keep browser query string synchronized when user toggles agents
  useEffect(() => {
    if (typeof window === "undefined" || !hasHydratedUrlRef.current) return;
    if (selectedSlugs.length === 0) return;
    const url = new URL(window.location.href);
    url.searchParams.set("ids", selectedSlugs.join(","));
    window.history.replaceState({}, "", `${url.pathname}${url.search}${url.hash}`);
  }, [selectedSlugs]);

  const agentsBySlug = useMemo(() => {
    const map = new Map<string, A2AAgentRecord>();
    for (const agent of agents) {
      map.set(agent.slug, agent);
    }
    return map;
  }, [agents]);

  const selectedAgents = useMemo(() => {
    return selectedSlugs
      .map((slug) => agentsBySlug.get(slug))
      .filter((item): item is A2AAgentRecord => item !== undefined);
  }, [selectedSlugs, agentsBySlug]);

  const toggleAgent = (slug: string): void => {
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

  const handleCopyShareLink = (): void => {
    if (typeof window === "undefined" || !navigator.clipboard) return;
    const shareUrl = `${window.location.origin}${localizePath(
      locale,
      "/compare"
    )}?ids=${selectedSlugs.join(",")}`;
    void navigator.clipboard.writeText(shareUrl).then(() => {
      setCopiedShare(true);
      window.setTimeout(() => setCopiedShare(false), 1800);
    });
  };

  const metricGroups = useMemo<CompareMetricGroup[]>(() => {
    const renderScoreUnit = (value: number, isWinner: boolean) => (
      <span dir="ltr" className="ltr-isolate inline-flex items-baseline whitespace-nowrap">
        <span
          className={`num-tabular text-[14.5px] ${
            isWinner
              ? "font-semibold text-[var(--text-primary)]"
              : "font-normal text-[var(--text-body)]"
          }`}
        >
          {value}
        </span>
        <span className="text-[12px] font-extralight text-[var(--text-tertiary)]">
          /100
        </span>
      </span>
    );

    const renderLatencyUnit = (value: number, isWinner: boolean) => (
      <span dir="ltr" className="ltr-isolate inline-flex items-baseline whitespace-nowrap">
        <span
          className={`num-tabular text-[14.5px] ${
            isWinner
              ? "font-semibold text-[var(--text-primary)]"
              : "font-normal text-[var(--text-body)]"
          }`}
        >
          {value}
        </span>
        <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)]">
          ms
        </span>
      </span>
    );

    const renderBool = (supported: boolean, isWinner: boolean) => (
      <span
        className={`text-[13.5px] ${
          isWinner
            ? "font-semibold text-[var(--text-primary)]"
            : supported
              ? "font-normal text-[var(--text-body)]"
              : "font-normal text-[var(--text-tertiary)]"
        }`}
      >
        {supported ? extra.yes : extra.no}
      </span>
    );

    const getComparablePrice = (agent: A2AAgentRecord): number | null => {
      if (agent.payment.pricePerTaskUsd !== null) {
        return agent.payment.pricePerTaskUsd;
      }
      if (agent.payment.pricingModel === "free") {
        return 0;
      }
      return null;
    };

    return [
      {
        id: "protocol",
        title: messages.compare.groupProtocol,
        rows: [
          {
            id: "tier",
            label: messages.compare.rowTier,
            getComparisonKey: (a) => a.verificationTier,
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => tierRank(a.verificationTier), "max"),
            renderValue: (a, isWinner) => (
              <span
                className={`text-[13.5px] whitespace-nowrap ${
                  isWinner
                    ? "font-semibold text-[var(--text-primary)]"
                    : a.verificationTier === "L2"
                      ? "font-medium text-[var(--text-primary)]"
                      : "font-normal text-[var(--text-tertiary)]"
                }`}
              >
                {messages.tiers[a.verificationTier]}
              </span>
            ),
          },
          {
            id: "compositeScore",
            label: messages.compare.rowScore,
            getComparisonKey: (a) => a.compositeScore.toFixed(1),
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => a.compositeScore, "max"),
            renderValue: (a, isWinner) => (
              <span dir="ltr" className="ltr-isolate inline-flex items-center gap-2 whitespace-nowrap">
                <span
                  className={`num-tabular text-[15px] ${
                    isWinner
                      ? "font-semibold text-[var(--text-primary)]"
                      : "font-medium text-[var(--text-body)]"
                  }`}
                >
                  {a.compositeScore.toFixed(1)}
                </span>
                <span
                  dir="ltr"
                  className={`ltr-isolate inline-flex min-w-[26px] items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-none ${gradeBadgeClass(
                    a.grade
                  )}`}
                >
                  {a.grade}
                </span>
              </span>
            ),
          },
          {
            id: "protocolScore",
            label: messages.table.protocol,
            getComparisonKey: (a) => String(a.scores.protocol),
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => a.scores.protocol, "max"),
            renderValue: (a, isWinner) =>
              renderScoreUnit(a.scores.protocol, isWinner),
          },
          {
            id: "utilityScore",
            label: messages.table.utility,
            getComparisonKey: (a) => String(a.scores.utility),
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => a.scores.utility, "max"),
            renderValue: (a, isWinner) =>
              renderScoreUnit(a.scores.utility, isWinner),
          },
          {
            id: "protocolVersion",
            label: messages.compare.rowProtocolVersion,
            getComparisonKey: (a) => a.protocolVersion,
            renderValue: (a) => (
              <span className="ltr-isolate font-mono text-[13px] font-normal text-[var(--text-body)]">
                v{a.protocolVersion}
              </span>
            ),
          },
          {
            id: "transports",
            label: messages.compare.rowTransports,
            getComparisonKey: (a) => [...a.transports].sort().join("|"),
            renderValue: (a) => (
              <span className="ltr-isolate text-[13px] font-normal text-[var(--text-body)]">
                {a.transports.join(" · ")}
              </span>
            ),
          },
          {
            id: "streaming",
            label: messages.compare.rowStreaming,
            getComparisonKey: (a) => String(a.supportsStreaming),
            getWinnerSlugs: (sel) =>
              bestBooleanWinners(sel, (a) => a.supportsStreaming),
            renderValue: (a, isWinner) =>
              renderBool(a.supportsStreaming, isWinner),
          },
        ],
      },
      {
        id: "performance",
        title: messages.compare.groupPerformance,
        rows: [
          {
            id: "p50",
            label: messages.compare.rowP50,
            getComparisonKey: (a) => String(a.p50Ms),
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => a.p50Ms, "min"),
            renderValue: (a, isWinner) => renderLatencyUnit(a.p50Ms, isWinner),
          },
          {
            id: "p95",
            label: messages.compare.rowP95,
            getComparisonKey: (a) => String(a.p95Ms),
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => a.p95Ms, "min"),
            renderValue: (a, isWinner) => renderLatencyUnit(a.p95Ms, isWinner),
          },
          {
            id: "p99",
            label: extra.p99,
            getComparisonKey: (a) => String(a.p99Ms),
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => a.p99Ms, "min"),
            renderValue: (a, isWinner) => renderLatencyUnit(a.p99Ms, isWinner),
          },
          {
            id: "uptime",
            label: messages.compare.rowUptime,
            getComparisonKey: (a) => (a.reliability?.successRatePct ?? a.uptime30d).toFixed(2),
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => a.reliability?.successRatePct ?? a.uptime30d, "max"),
            renderValue: (a, isWinner) => (
              <span dir="ltr" className="ltr-isolate inline-flex items-baseline whitespace-nowrap">
                <span
                  className={`num-tabular text-[14.5px] ${
                    isWinner
                      ? "font-semibold text-[var(--text-primary)]"
                      : "font-normal text-[var(--text-body)]"
                  }`}
                >
                  {(a.reliability?.successRatePct ?? a.uptime30d).toFixed(2)}
                </span>
                <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)]">
                  %
                </span>
              </span>
            ),
          },
        ],
      },
      {
        id: "security",
        title: messages.compare.groupSecurity,
        rows: [
          {
            id: "securityScore",
            label: messages.table.security,
            getComparisonKey: (a) => String(a.scores.security),
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => a.scores.security, "max"),
            renderValue: (a, isWinner) =>
              renderScoreUnit(a.scores.security, isWinner),
          },
          {
            id: "authSchemes",
            label: messages.compare.rowAuth,
            getComparisonKey: (a) => [...a.authSchemes].sort().join("|"),
            renderValue: (a) => (
              <span className="ltr-isolate text-[13px] font-normal text-[var(--text-body)]">
                {a.authSchemes.length > 0 ? a.authSchemes.join(" · ") : "—"}
              </span>
            ),
          },
          {
            id: "extendedCard",
            label: messages.compare.rowExtendedCard,
            getComparisonKey: (a) => String(a.supportsExtendedCard),
            getWinnerSlugs: (sel) =>
              bestBooleanWinners(sel, (a) => a.supportsExtendedCard),
            renderValue: (a, isWinner) =>
              renderBool(a.supportsExtendedCard, isWinner),
          },
        ],
      },
      {
        id: "payments",
        title: messages.compare.groupPayments,
        rows: [
          {
            id: "paymentScore",
            label: messages.table.payments,
            getComparisonKey: (a) => String(a.scores.payment),
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, (a) => a.scores.payment, "max"),
            renderValue: (a, isWinner) =>
              renderScoreUnit(a.scores.payment, isWinner),
          },
          {
            id: "x402",
            label: messages.compare.rowX402,
            getComparisonKey: (a) => String(a.payment.supportsX402),
            getWinnerSlugs: (sel) =>
              bestBooleanWinners(sel, (a) => a.payment.supportsX402),
            renderValue: (a, isWinner) =>
              renderBool(a.payment.supportsX402, isWinner),
          },
          {
            id: "ap2",
            label: messages.compare.rowAP2,
            getComparisonKey: (a) => String(a.payment.supportsAP2),
            getWinnerSlugs: (sel) =>
              bestBooleanWinners(sel, (a) => a.payment.supportsAP2),
            renderValue: (a, isWinner) =>
              renderBool(a.payment.supportsAP2, isWinner),
          },
          {
            id: "price",
            label: messages.compare.rowPrice,
            getComparisonKey: (a) =>
              `${a.payment.pricingModel}:${a.payment.pricePerTaskUsd ?? ""}`,
            getWinnerSlugs: (sel) =>
              bestNumericWinners(sel, getComparablePrice, "min"),
            renderValue: (a, isWinner) => {
              const label =
                a.payment.pricePerTaskUsd !== null
                  ? a.payment.pricePerTaskUsd === 0
                    ? messages.report.freePricing
                    : `$${a.payment.pricePerTaskUsd}`
                  : a.payment.pricingModel === "free"
                    ? messages.report.freePricing
                    : a.payment.pricingModel === "enterprise"
                      ? messages.report.enterprisePricing
                      : a.payment.pricingModel;
              return (
                <span
                  className={`num-tabular text-[13.5px] ${
                    isWinner
                      ? "font-semibold text-[var(--text-primary)]"
                      : "font-normal text-[var(--text-body)]"
                  }`}
                >
                  {label}
                </span>
              );
            },
          },
          {
            id: "rails",
            label: messages.payments.railsLabel,
            getComparisonKey: (a) =>
              [...a.payment.settlementRails].sort().join("|"),
            renderValue: (a) => (
              <span className="ltr-isolate text-[12.5px] font-normal text-[var(--text-secondary)]">
                {a.payment.settlementRails.length > 0
                  ? a.payment.settlementRails.join(" · ")
                  : "—"}
              </span>
            ),
          },
          {
            id: "mandateCaps",
            label: messages.payments.mandateLabel,
            getComparisonKey: (a) => String(a.payment.mandateCapsSupported),
            getWinnerSlugs: (sel) =>
              bestBooleanWinners(sel, (a) => a.payment.mandateCapsSupported),
            renderValue: (a, isWinner) =>
              renderBool(a.payment.mandateCapsSupported, isWinner),
          },
          {
            id: "refund",
            label: messages.compare.rowRefund,
            getComparisonKey: (a) => String(a.payment.refundIdempotent),
            getWinnerSlugs: (sel) =>
              bestBooleanWinners(sel, (a) => a.payment.refundIdempotent),
            renderValue: (a, isWinner) =>
              renderBool(a.payment.refundIdempotent, isWinner),
          },
        ],
      },
    ];
  }, [messages, extra]);

  const evaluatedGroups = useMemo(() => {
    return metricGroups
      .map((group) => {
        const rows = group.rows
          .map((row) => {
            const keys = new Set(
              selectedAgents.map((a) => row.getComparisonKey(a))
            );
            const isDifferent = keys.size > 1;
            const winners = row.getWinnerSlugs
              ? row.getWinnerSlugs(selectedAgents)
              : new Set<string>();
            const hasWinner =
              winners.size > 0 && winners.size < selectedAgents.length;
            return { row, isDifferent, winners, hasWinner };
          })
          .filter((entry) => {
            if (diffMode === "diff") return entry.isDifferent;
            if (diffMode === "winners") return entry.hasWinner;
            return true;
          });
        return { ...group, rows };
      })
      .filter((group) => group.rows.length > 0);
  }, [metricGroups, selectedAgents, diffMode]);

  const diffTabs: ReadonlyArray<{ id: DiffFilterMode; label: string }> = [
    { id: "all", label: extra.allMetrics },
    { id: "diff", label: extra.differencesOnly },
    { id: "winners", label: extra.winnersOnly },
  ];

  const compactMdHref = `/compare.md?ids=${encodeURIComponent(
    selectedSlugs.join(",")
  )}`;

  return (
    <section
      aria-label={messages.compare.title}
      className="mx-auto max-w-7xl"
    >
      <h1 className="text-3xl font-semibold">{messages.compare.title}</h1>
      <p className="mt-2 mb-5 text-sm text-[var(--text-secondary)]">{messages.bench.snapshot} · A2A v1.1 · {messages.bench.legacy}</p>
      <div className="rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div className="flex items-baseline gap-2.5">
            <h2 className="text-[14px] font-semibold text-[var(--text-primary)]">
              {messages.compare.selectAgents}
            </h2>
            <span className="num-tabular text-[12.5px] font-light text-[var(--text-tertiary)]">
              ({selectedSlugs.length}/{MAX_COMPARE})
            </span>
          </div>
          <p className="text-[12.5px] font-normal text-[var(--text-tertiary)]">
            {messages.compare.maxFourHint}
          </p>
        </div>

        <input type="search" value={search} className="bench-input mt-4 w-full" aria-label={messages.bench.search}
          placeholder={messages.bench.search} onChange={e => setSearch(e.target.value)} />
        <div
          role="group"
          aria-label={messages.compare.selectAgents}
          className="mt-3.5 flex flex-wrap items-center gap-1.5 max-h-44 overflow-y-auto"
        >
          {[...selectedAgents, ...agents.filter(a => !selectedSlugs.includes(a.slug) && (a.name+" "+a.provider+" "+a.slug+" "+projectSummary(a,locale)).toLowerCase().includes(search.trim().toLowerCase()))].map((agent) => {
            const isSelected = selectedSlugs.includes(agent.slug);
            const isDisabled =
              !isSelected && selectedSlugs.length >= MAX_COMPARE;
            return (
              <button
                key={agent.slug}
                type="button"
                aria-pressed={isSelected}
                disabled={isDisabled}
                onClick={() => toggleAgent(agent.slug)}
                className={`facet-chip max-w-full inline-flex items-center gap-1.5 ${
                  isSelected
                    ? "facet-chip-active cursor-pointer"
                    : isDisabled
                      ? "cursor-not-allowed opacity-45"
                      : "cursor-pointer"
                }`}
              >
                {isSelected && (
                  <Check aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                )}
                <span className="truncate" title={agent.name}>{agent.name}</span>
                <span
                  className={`num-tabular text-[11.5px] font-light ${
                    isSelected ? "opacity-75" : "text-[var(--text-tertiary)]"
                  }`}
                >
                  {agent.compositeScore.toFixed(1)}
                </span>
              </button>
            );
          })}
        </div>

        {/* E-Commerce Diff Filter Segmented Bar + Share & Compact Markdown Actions */}
        <div className="mt-5 flex flex-col gap-3 border-t border-[var(--border-hairline)] pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div
            role="tablist"
            aria-label={extra.allMetrics}
            className="apple-segmented inline-flex flex-wrap items-center gap-0.5 self-start"
          >
            {diffTabs.map((tab) => {
              const active = diffMode === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setDiffMode(tab.id)}
                  className={`cursor-pointer rounded-[7px] px-3 py-1.5 text-[13px] transition-all ${
                    active
                      ? "bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                      : "font-normal text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={compactMdHref}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-subtle inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3.5 py-2 text-[13px]"
            >
              <span>{messages.compare.viewCompactMd}</span>
              <ExternalLink aria-hidden="true" className="h-3.5 w-3.5" />
            </a>

            {/* Single Meituan Yellow CTA on Compare page */}
            <button
              type="button"
              onClick={handleCopyShareLink}
              disabled={selectedAgents.length === 0}
              className="btn-brand inline-flex cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-[13px] disabled:opacity-60"
            >
              {copiedShare ? (
                <>
                  <Check aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{messages.table.copied}</span>
                </>
              ) : (
                <>
                  <Link2 aria-hidden="true" className="h-3.5 w-3.5" />
                  <span>{messages.compare.shareCompare}</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      {/* Comparison Matrix */}
      {selectedAgents.length < 2 ? (
        <div className="mt-6 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-16 text-center">
          <p className="text-[15px] font-normal text-[var(--text-secondary)]">
            {extra.selectMoreHint}
          </p>
        </div>
      ) : evaluatedGroups.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-6 py-16 text-center">
          <p className="text-[15px] font-normal text-[var(--text-secondary)]">
            {extra.noDiffState}
          </p>
          <button
            type="button"
            onClick={() => setDiffMode("all")}
            className="btn-subtle mt-4 inline-flex cursor-pointer items-center rounded-xl px-4 py-2 text-[13px]"
          >
            {extra.showAllMetrics}
          </button>
        </div>
      ) : (
        <div className="mt-6 overflow-clip rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
          <div className="overflow-x-auto xl:overflow-x-clip">
            <table className="w-full border-collapse text-start">
              {/* Sticky Agent Column Headers */}
              <thead className="sticky top-0 z-20 border-b border-[var(--border-hairline)] bg-[var(--bg-surface)]/95 backdrop-blur-md">
                <tr>
                  <th
                    scope="col"
                    className="w-52 min-w-[180px] px-5 py-4 text-start align-bottom text-[12px] font-medium text-[var(--text-tertiary)] sm:w-60"
                  >
                    {extra.metricCol}
                  </th>

                  {selectedAgents.map((agent) => {
                    const agentHref = localizePath(
                      locale,
                      `/agents/${agent.slug}`
                    );
                    return (
                      <th
                        key={agent.slug}
                        scope="col"
                        className="min-w-[200px] border-s border-[var(--border-hairline)] px-5 py-4 text-start align-top"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <a
                            href={agentHref}
                            className="text-[15px] font-semibold leading-snug text-[var(--text-primary)] underline-offset-4 hover:underline"
                          >
                            {agent.name}
                          </a>
                          {selectedAgents.length > 2 && (
                            <button
                              type="button"
                              onClick={() => toggleAgent(agent.slug)}
                              aria-label={`${extra.removeAgent}: ${agent.name}`}
                              className="shrink-0 cursor-pointer rounded p-0.5 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>

                        <div className="mt-1.5 flex items-center gap-2">
                          <span className="truncate text-[12.5px] font-normal text-[var(--text-secondary)]">
                            {agent.provider}
                          </span>
                          <span
                            dir="ltr"
                            className={`ltr-isolate inline-flex shrink-0 items-center justify-center rounded-md px-1.5 py-0.5 text-[11px] font-medium leading-none ${gradeBadgeClass(
                              agent.grade
                            )}`}
                          >
                            {agent.grade}
                          </span>
                        </div>

                        <p className="ltr-isolate mt-1.5 max-w-[220px] truncate font-mono text-[11.5px] font-normal text-[var(--text-tertiary)]">
                          {agent.cardUrl}
                        </p>
                      </th>
                    );
                  })}
                </tr>
              </thead>

              {evaluatedGroups.map((group) => (
                <tbody
                  key={group.id}
                  className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)] first:border-t-0"
                >
                  {/* Group Heading Row */}
                  <tr className="bg-[var(--bg-subtle)]/70">
                    <th
                      scope="colgroup"
                      colSpan={selectedAgents.length + 1}
                      className="px-5 py-2.5 text-start text-[12px] font-medium tracking-[0.02em] text-[var(--text-secondary)]"
                    >
                      {group.title}
                    </th>
                  </tr>

                  {/* Metric Rows — generous 56px height, pure white surface, tiny 6px emerald dot ONLY on winner */}
                  {group.rows.map(({ row, winners }) => (
                    <tr
                      key={row.id}
                      className="min-h-[56px] bg-[var(--bg-surface)] transition-colors hover:bg-[var(--bg-subtle)]/35"
                    >
                      <th
                        scope="row"
                        className="px-5 py-3.5 text-start align-middle text-[13.5px] font-normal text-[var(--text-secondary)]"
                      >
                        {row.label}
                      </th>

                      {selectedAgents.map((agent) => {
                        const isWinner = winners.has(agent.slug);
                        return (
                          <td
                            key={agent.slug}
                            className="min-h-[56px] border-s border-[var(--border-hairline)] px-5 py-3.5 text-start align-middle"
                          >
                            <div className="inline-flex items-center gap-2">
                              {isWinner && (
                                <span
                                  aria-label={messages.compare.winnerLabel}
                                  title={messages.compare.winnerLabel}
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-[var(--pass-dot)]"
                                />
                              )}
                              {row.renderValue(agent, isWinner)}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              ))}
            </table>
          </div>
        </div>
      )}
    </section>
  );
}

export default CompareWorkbench;
