import React, { useEffect, useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronUp,
  Copy,
  ExternalLink,
  GitCompareArrows,
  Play,
} from "lucide-react";
import EmailOtpAuthModal, { type VerifiedAuthUser } from "./EmailOtpAuthModal";
import ClaimVerifyModal, { type OwnershipSnapshot } from "./ClaimVerifyModal";
import EvidenceCardPanel from "./EvidenceCardPanel";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import { formatQuietGeoAnnotation } from "../i18n/regions";
import {
  deriveLegacyV11EvidenceCard,
  type EvidenceCard,
} from "../../packages/core/src/evidence";
import { RUBRIC_WEIGHTS } from "../../packages/core/src/scoring";
import { SITE_URL } from "../../packages/core/src/attribution";
import type {
  A2AAgentRecord,
  AgentDecisionGuidance,
  ConnectivityStatus,
  ConnectivityTelemetry,
  Grade,
  LiveBenchmarkResult,
  ProtocolBindingType,
  ReliabilityTelemetry,
  RubricScores,
} from "../../packages/core/src/types";

interface AgentD1RunItem {
  runId: string;
  executedAt: string;
  overallScore: number;
  grade: Grade;
  performanceScore: number;
  functionalityScore: number;
  usageScore: number;
  p50Ms: number;
  p95Ms: number;
  sseTtftMs: number | null;
  connectivity?: ConnectivityTelemetry;
  reliability?: ReliabilityTelemetry;
  guidance?: AgentDecisionGuidance;
  cardSha256?: string;
}

type ReportTab = "overview" | "evidence" | "connectivity" | "integration";
type TrendMetric = "latency" | "uptime";
type PillarKey = keyof RubricScores;

interface ReportLabels {
  liveTestCta: string;
  compareBtn: string;
  copyCardBtn: string;
  copied: string;
  metricScore: string;
  metricP95: string;
  metricReliability: string;
  metricAccess: string;
  accessFree: string;
  accessAuthRequired: string;
  tabOverview: string;
  tabConnectivity: string;
  tabIntegration: string;
  statusExecutable: string;
  statusX402Gated: string;
  statusAuthGated: string;
  statusCardOnly: string;
  statusDegraded: string;
  statusUnreachable: string;
  aiRouterAdvice: string;
  showAllSkills: string;
  showLessSkills: string;
  noSkills: string;
  connectivityTitle: string;
  weeklyAuditLink: string;
  cardHttpTls: string;
  tlsValid: string;
  tlsInvalid: string;
  rpcReachability: string;
  rpcReachable: string;
  rpcNotExposed: string;
  corsSupport: string;
  corsAllowed: string;
  corsRestricted: string;
  corsPending: string;
  jitterLabel: string;
  schemaDriftLabel: string;
  schemaStable: string;
  schemaDriftDetected: string;
  cardFingerprint: string;
  fingerprintPending: string;
  scheduleLabel: string;
  scheduleValue: string;
  lastCheckedLabel: string;
  liveRunsTitle: string;
  noLiveRuns: string;
  runFirstProbe: string;
  openInspector: string;
  rawJson: string;
  trendTitle: string;
  trendLatency: string;
  trendUptime: string;
  quickInvokeTitle: string;
  copySnippet: string;
  copyJson: string;
  compactMd: string;
  attributionLabel: string;
  copyAttribution: string;
  copyHash: string;
}

const REPORT_I18N: Record<LocaleCode, ReportLabels> = {
  en: {
    liveTestCta: "Live Test",
    compareBtn: "Compare",
    copyCardBtn: "Copy Card URL",
    copied: "Copied",
    metricScore: "Score",
    metricP95: "P95 Latency",
    metricReliability: "Reliability",
    metricAccess: "Access",
    accessFree: "Free",
    accessAuthRequired: "Auth Required",
    tabOverview: "Overview",
    tabConnectivity: "Connectivity",
    tabIntegration: "Integration",
    statusExecutable: "Executable Online",
    statusX402Gated: "x402 Payment Gated",
    statusAuthGated: "Auth Gated",
    statusCardOnly: "Discovery Card Only",
    statusDegraded: "Degraded",
    statusUnreachable: "Unreachable",
    aiRouterAdvice: "AI Router Advice",
    showAllSkills: "Show all",
    showLessSkills: "Show less",
    noSkills: "No structured skills declared in the Agent Card.",
    connectivityTitle: "Connectivity & Reliability",
    weeklyAuditLink: "Weekly Audit .md",
    cardHttpTls: "Card HTTP & TLS",
    tlsValid: "TLS Valid",
    tlsInvalid: "TLS Unverified",
    rpcReachability: "RPC & Binding",
    rpcReachable: "Reachable",
    rpcNotExposed: "Not Exposed",
    corsSupport: "CORS",
    corsAllowed: "Allowed",
    corsRestricted: "Restricted",
    corsPending: "Pending",
    jitterLabel: "Jitter",
    schemaDriftLabel: "Schema Drift",
    schemaStable: "Stable",
    schemaDriftDetected: "Drift Detected",
    cardFingerprint: "SHA-256 Fingerprint",
    fingerprintPending: "Pending live probe",
    scheduleLabel: "Automated Audit",
    scheduleValue: "Weekly Mon 02:00 UTC · 6h probes",
    lastCheckedLabel: "Last Verified",
    liveRunsTitle: "Live Benchmark Runs (D1)",
    noLiveRuns: "No persisted live D1 runs recorded for this agent yet.",
    runFirstProbe: "Run live benchmark",
    openInspector: "Inspector",
    rawJson: "JSON",
    trendTitle: "30-Day Trend",
    trendLatency: "Latency",
    trendUptime: "Uptime",
    quickInvokeTitle: "Quick Invoke (cURL)",
    copySnippet: "Copy",
    copyJson: "Copy JSON",
    compactMd: "Compact .md",
    attributionLabel: "CC BY 4.0 Attribution",
    copyAttribution: "Copy Citation",
    copyHash: "Copy SHA-256",
  },
  zh: {
    liveTestCta: "在线实测",
    compareBtn: "对比",
    copyCardBtn: "复制卡片地址",
    copied: "已复制",
    metricScore: "综合得分",
    metricP95: "P95 延迟",
    metricReliability: "可靠性",
    metricAccess: "接入",
    accessFree: "免费",
    accessAuthRequired: "需鉴权",
    tabOverview: "概览",
    tabConnectivity: "连通与实测",
    tabIntegration: "接入与卡片",
    statusExecutable: "在线可执行",
    statusX402Gated: "x402 付费门控",
    statusAuthGated: "鉴权门控",
    statusCardOnly: "仅发现卡片",
    statusDegraded: "性能降级",
    statusUnreachable: "不可达",
    aiRouterAdvice: "AI 路由器建议",
    showAllSkills: "展开全部",
    showLessSkills: "收起",
    noSkills: "Agent Card 中未声明结构化技能。",
    connectivityTitle: "连通性与可靠性核验",
    weeklyAuditLink: "每周审计 .md",
    cardHttpTls: "卡片 HTTP 与 TLS",
    tlsValid: "TLS 有效",
    tlsInvalid: "TLS 未验证",
    rpcReachability: "RPC 与协议绑定",
    rpcReachable: "可达",
    rpcNotExposed: "未公开",
    corsSupport: "CORS 跨域",
    corsAllowed: "已允许",
    corsRestricted: "受限",
    corsPending: "待探测",
    jitterLabel: "延迟抖动",
    schemaDriftLabel: "Schema 漂移",
    schemaStable: "稳定无变化",
    schemaDriftDetected: "检测到漂移",
    cardFingerprint: "SHA-256 指纹",
    fingerprintPending: "等待实测生成",
    scheduleLabel: "自动巡检计划",
    scheduleValue: "每周一 02:00 UTC · 每 6 小时探测",
    lastCheckedLabel: "最近核验",
    liveRunsTitle: "实时实测记录（D1）",
    noLiveRuns: "暂无该 Agent 的 Cloudflare D1 实时实测记录。",
    runFirstProbe: "发起首次实测",
    openInspector: "查看详情",
    rawJson: "JSON",
    trendTitle: "近 30 天趋势",
    trendLatency: "延迟",
    trendUptime: "可用率",
    quickInvokeTitle: "快速调用（cURL）",
    copySnippet: "复制",
    copyJson: "复制 JSON",
    compactMd: "精简 .md",
    attributionLabel: "CC BY 4.0 署名规范",
    copyAttribution: "复制署名",
    copyHash: "复制 SHA-256",
  },
  de: {
    liveTestCta: "Live-Test",
    compareBtn: "Vergleichen",
    copyCardBtn: "Card-URL kopieren",
    copied: "Kopiert",
    metricScore: "Punkte",
    metricP95: "P95-Latenz",
    metricReliability: "Zuverlässigkeit",
    metricAccess: "Zugang / Zahlung",
    accessFree: "Kostenlos",
    accessAuthRequired: "Auth erforderlich",
    tabOverview: "Übersicht",
    tabConnectivity: "Konnektivität & Läufe",
    tabIntegration: "Integration & Karte",
    statusExecutable: "Online ausführbar",
    statusX402Gated: "x402-Zahlungspflichtig",
    statusAuthGated: "Authentifizierung erforderlich",
    statusCardOnly: "Nur Discovery-Karte",
    statusDegraded: "Eingeschränkt",
    statusUnreachable: "Unerreichbar",
    aiRouterAdvice: "AI-Router-Empfehlung",
    showAllSkills: "Alle anzeigen",
    showLessSkills: "Weniger anzeigen",
    noSkills: "Keine strukturierten Skills in der Agent Card deklariert.",
    connectivityTitle: "Konnektivität & Zuverlässigkeit",
    weeklyAuditLink: "Wochenaudit .md",
    cardHttpTls: "Karten-HTTP & TLS",
    tlsValid: "TLS gültig",
    tlsInvalid: "TLS ungeprüft",
    rpcReachability: "RPC & Binding",
    rpcReachable: "Erreichbar",
    rpcNotExposed: "Nicht freigegeben",
    corsSupport: "CORS",
    corsAllowed: "Erlaubt",
    corsRestricted: "Eingeschränkt",
    corsPending: "Ausstehend",
    jitterLabel: "Jitter",
    schemaDriftLabel: "Schema-Drift",
    schemaStable: "Stabil",
    schemaDriftDetected: "Drift erkannt",
    cardFingerprint: "SHA-256-Fingerabdruck",
    fingerprintPending: "Wartet auf Live-Probe",
    scheduleLabel: "Automatisiertes Audit",
    scheduleValue: "Wöchentlich Mo 02:00 UTC · 6h-Probes",
    lastCheckedLabel: "Zuletzt geprüft",
    liveRunsTitle: "Live-Benchmark-Läufe (D1)",
    noLiveRuns: "Noch keine persistierten D1-Live-Läufe für diesen Agenten.",
    runFirstProbe: "Live-Test starten",
    openInspector: "Inspector",
    rawJson: "JSON",
    trendTitle: "30-Tage-Trend",
    trendLatency: "Latenz",
    trendUptime: "Verfügbarkeit",
    quickInvokeTitle: "Schnellaufruf (cURL)",
    copySnippet: "Kopieren",
    copyJson: "JSON kopieren",
    compactMd: "Kompakt .md",
    attributionLabel: "CC BY 4.0 Quellenangabe",
    copyAttribution: "Zitat kopieren",
    copyHash: "SHA-256 kopieren",
  },
  fr: {
    liveTestCta: "Tester en direct",
    compareBtn: "Comparer",
    copyCardBtn: "Copier l'URL",
    copied: "Copié",
    metricScore: "Score",
    metricP95: "Latence P95",
    metricReliability: "Fiabilité",
    metricAccess: "Accès / Paiement",
    accessFree: "Gratuit",
    accessAuthRequired: "Auth requise",
    tabOverview: "Aperçu",
    tabConnectivity: "Connectivité & Tests",
    tabIntegration: "Intégration & Carte",
    statusExecutable: "Exécutable en ligne",
    statusX402Gated: "Paiement x402 requis",
    statusAuthGated: "Authentification requise",
    statusCardOnly: "Carte découverte uniquement",
    statusDegraded: "Dégradé",
    statusUnreachable: "Injoignable",
    aiRouterAdvice: "Conseil routeur IA",
    showAllSkills: "Tout afficher",
    showLessSkills: "Réduire",
    noSkills: "Aucune compétence structurée déclarée dans l'Agent Card.",
    connectivityTitle: "Connectivité & Fiabilité",
    weeklyAuditLink: "Audit hebdo .md",
    cardHttpTls: "HTTP Carte & TLS",
    tlsValid: "TLS valide",
    tlsInvalid: "TLS non vérifié",
    rpcReachability: "RPC & Liaison",
    rpcReachable: "Accessible",
    rpcNotExposed: "Non exposé",
    corsSupport: "CORS",
    corsAllowed: "Autorisé",
    corsRestricted: "Restreint",
    corsPending: "En attente",
    jitterLabel: "Gigue",
    schemaDriftLabel: "Dérive de schéma",
    schemaStable: "Stable",
    schemaDriftDetected: "Dérive détectée",
    cardFingerprint: "Empreinte SHA-256",
    fingerprintPending: "En attente de sonde",
    scheduleLabel: "Audit automatique",
    scheduleValue: "Lun 02:00 UTC · Sondes 6h",
    lastCheckedLabel: "Dernière vérification",
    liveRunsTitle: "Exécutions live (D1)",
    noLiveRuns: "Aucune exécution D1 enregistrée pour cet agent.",
    runFirstProbe: "Lancer un test live",
    openInspector: "Inspecteur",
    rawJson: "JSON",
    trendTitle: "Tendance 30 jours",
    trendLatency: "Latence",
    trendUptime: "Disponibilité",
    quickInvokeTitle: "Appel rapide (cURL)",
    copySnippet: "Copier",
    copyJson: "Copier JSON",
    compactMd: "Compact .md",
    attributionLabel: "Attribution CC BY 4.0",
    copyAttribution: "Copier la citation",
    copyHash: "Copier SHA-256",
  },
  ja: {
    liveTestCta: "ライブ実測",
    compareBtn: "比較",
    copyCardBtn: "カードURLをコピー",
    copied: "コピー済",
    metricScore: "総合スコア",
    metricP95: "P95 レイテンシ",
    metricReliability: "信頼性",
    metricAccess: "利用・決済",
    accessFree: "無料",
    accessAuthRequired: "要認証",
    tabOverview: "概要",
    tabConnectivity: "接続性・実測履歴",
    tabIntegration: "連携・プロトコルカード",
    statusExecutable: "オンライン実行可能",
    statusX402Gated: "x402 決済ゲート",
    statusAuthGated: "認証ゲート",
    statusCardOnly: "ディスカバリカード専用",
    statusDegraded: "性能低下",
    statusUnreachable: "到達不可",
    aiRouterAdvice: "AI ルーター指針",
    showAllSkills: "すべて表示",
    showLessSkills: "折りたたむ",
    noSkills: "Agent Card に構造化スキルは宣言されていません。",
    connectivityTitle: "接続性・信頼性",
    weeklyAuditLink: "週次監査 .md",
    cardHttpTls: "カード HTTP & TLS",
    tlsValid: "TLS 有効",
    tlsInvalid: "TLS 未検証",
    rpcReachability: "RPC・バインディング",
    rpcReachable: "到達可能",
    rpcNotExposed: "非公開",
    corsSupport: "CORS",
    corsAllowed: "許可",
    corsRestricted: "制限あり",
    corsPending: "実測待ち",
    jitterLabel: "ジッター",
    schemaDriftLabel: "スキーマ変動",
    schemaStable: "安定",
    schemaDriftDetected: "変動検知",
    cardFingerprint: "SHA-256 指紋",
    fingerprintPending: "ライブ計測待ち",
    scheduleLabel: "自動監査スケジュール",
    scheduleValue: "毎週月曜 02:00 UTC · 6時間計測",
    lastCheckedLabel: "最終確認",
    liveRunsTitle: "ライブ実測履歴 (D1)",
    noLiveRuns: "このエージェントの D1 実測履歴はまだありません。",
    runFirstProbe: "ライブ実測を開始",
    openInspector: "インスペクタ",
    rawJson: "JSON",
    trendTitle: "30日間トレンド",
    trendLatency: "レイテンシ",
    trendUptime: "稼働率",
    quickInvokeTitle: "クイック実行 (cURL)",
    copySnippet: "コピー",
    copyJson: "JSON コピー",
    compactMd: "要約 .md",
    attributionLabel: "CC BY 4.0 クレジット表記",
    copyAttribution: "引用をコピー",
    copyHash: "SHA-256 をコピー",
  },
  ko: {
    liveTestCta: "실시간 측정",
    compareBtn: "비교",
    copyCardBtn: "카드 URL 복사",
    copied: "복사됨",
    metricScore: "종합 점수",
    metricP95: "P95 지연",
    metricReliability: "신뢰성",
    metricAccess: "접근 / 결제",
    accessFree: "무료",
    accessAuthRequired: "인증 필요",
    tabOverview: "개요",
    tabConnectivity: "연결성 및 실측 기록",
    tabIntegration: "연동 및 프로토콜 카드",
    statusExecutable: "온라인 실행 가능",
    statusX402Gated: "x402 결제 게이트",
    statusAuthGated: "인증 게이트",
    statusCardOnly: "디스커버리 카드 전용",
    statusDegraded: "성능 저하",
    statusUnreachable: "연결 불가",
    aiRouterAdvice: "AI 라우터 조언",
    showAllSkills: "전체 보기",
    showLessSkills: "접기",
    noSkills: "Agent Card에 선언된 스킬이 없습니다.",
    connectivityTitle: "연결성 및 신뢰성",
    weeklyAuditLink: "주간 감사 .md",
    cardHttpTls: "카드 HTTP & TLS",
    tlsValid: "TLS 유효",
    tlsInvalid: "TLS 미검증",
    rpcReachability: "RPC 및 바인딩",
    rpcReachable: "도달 가능",
    rpcNotExposed: "비공개",
    corsSupport: "CORS",
    corsAllowed: "허용됨",
    corsRestricted: "제한됨",
    corsPending: "측정 대기",
    jitterLabel: "지터",
    schemaDriftLabel: "스키마 변동",
    schemaStable: "안정",
    schemaDriftDetected: "변동 감지",
    cardFingerprint: "SHA-256 지문",
    fingerprintPending: "실측 대기 중",
    scheduleLabel: "자동 감사 일정",
    scheduleValue: "매주 월 02:00 UTC · 6시간 프로브",
    lastCheckedLabel: "최근 확인",
    liveRunsTitle: "실시간 벤치마크 기록 (D1)",
    noLiveRuns: "아직 저장된 D1 실측 기록이 없습니다.",
    runFirstProbe: "실시간 측정 시작",
    openInspector: "인스펙터",
    rawJson: "JSON",
    trendTitle: "30일 추이",
    trendLatency: "지연",
    trendUptime: "가용성",
    quickInvokeTitle: "빠른 호출 (cURL)",
    copySnippet: "복사",
    copyJson: "JSON 복사",
    compactMd: "요약 .md",
    attributionLabel: "CC BY 4.0 출처 표기",
    copyAttribution: "출처 복사",
    copyHash: "SHA-256 복사",
  },
  pt: {
    liveTestCta: "Testar ao Vivo",
    compareBtn: "Comparar",
    copyCardBtn: "Copiar URL",
    copied: "Copiado",
    metricScore: "Pontuação",
    metricP95: "Latência P95",
    metricReliability: "Confiabilidade",
    metricAccess: "Acesso / Pagamento",
    accessFree: "Gratuito",
    accessAuthRequired: "Requer Auth",
    tabOverview: "Visão Geral",
    tabConnectivity: "Conectividade & Execuções",
    tabIntegration: "Integração & Cartão",
    statusExecutable: "Executável Online",
    statusX402Gated: "Pagamento x402",
    statusAuthGated: "Requer Autenticação",
    statusCardOnly: "Somente Descoberta",
    statusDegraded: "Degradado",
    statusUnreachable: "Inacessível",
    aiRouterAdvice: "Orientação para Roteador de IA",
    showAllSkills: "Mostrar tudo",
    showLessSkills: "Mostrar menos",
    noSkills: "Nenhuma habilidade estruturada declarada no Agent Card.",
    connectivityTitle: "Conectividade & Confiabilidade",
    weeklyAuditLink: "Auditoria Semanal .md",
    cardHttpTls: "HTTP do Cartão & TLS",
    tlsValid: "TLS válido",
    tlsInvalid: "TLS não verificado",
    rpcReachability: "RPC & Binding",
    rpcReachable: "Acessível",
    rpcNotExposed: "Não exposto",
    corsSupport: "CORS",
    corsAllowed: "Permitido",
    corsRestricted: "Restrito",
    corsPending: "Pendente",
    jitterLabel: "Jitter",
    schemaDriftLabel: "Desvio de Schema",
    schemaStable: "Estável",
    schemaDriftDetected: "Desvio detectado",
    cardFingerprint: "Impressão SHA-256",
    fingerprintPending: "Aguardando sonda",
    scheduleLabel: "Auditoria Automática",
    scheduleValue: "Seg 02:00 UTC · Sondas 6h",
    lastCheckedLabel: "Última Verificação",
    liveRunsTitle: "Execuções ao Vivo (D1)",
    noLiveRuns: "Nenhuma execução D1 registrada para este agente.",
    runFirstProbe: "Executar teste ao vivo",
    openInspector: "Inspetor",
    rawJson: "JSON",
    trendTitle: "Tendência 30 Dias",
    trendLatency: "Latência",
    trendUptime: "Disponibilidade",
    quickInvokeTitle: "Chamada Rápida (cURL)",
    copySnippet: "Copiar",
    copyJson: "Copiar JSON",
    compactMd: "Compacto .md",
    attributionLabel: "Atribuição CC BY 4.0",
    copyAttribution: "Copiar Citação",
    copyHash: "Copiar SHA-256",
  },
  ar: {
    liveTestCta: "قياس مباشر",
    compareBtn: "مقارنة",
    copyCardBtn: "نسخ رابط البطاقة",
    copied: "تم النسخ",
    metricScore: "النتيجة",
    metricP95: "زمن P95",
    metricReliability: "الموثوقية",
    metricAccess: "الوصول / الدفع",
    accessFree: "مجاني",
    accessAuthRequired: "يتطلب مصادقة",
    tabOverview: "نظرة عامة",
    tabConnectivity: "الاتصال والقياسات المباشرة",
    tabIntegration: "التكامل وبطاقة البروتوكول",
    statusExecutable: "قابل للتنفيذ مباشرة",
    statusX402Gated: "بوابة دفع x402",
    statusAuthGated: "بوابة مصادقة",
    statusCardOnly: "بطاقة اكتشاف فقط",
    statusDegraded: "أداء متدهور",
    statusUnreachable: "غير قابل للوصول",
    aiRouterAdvice: "توجيه موجّه الذكاء الاصطناعي",
    showAllSkills: "عرض الكل",
    showLessSkills: "عرض أقل",
    noSkills: "لا توجد مهارات مهيكلة معلنة في بطاقة الوكيل.",
    connectivityTitle: "الاتصال والموثوقية",
    weeklyAuditLink: "التدقيق الأسبوعي .md",
    cardHttpTls: "HTTP البطاقة و TLS",
    tlsValid: "TLS صالح",
    tlsInvalid: "TLS غير متحقق",
    rpcReachability: "RPC والربط",
    rpcReachable: "قابل للوصول",
    rpcNotExposed: "غير متاح",
    corsSupport: "CORS",
    corsAllowed: "مسموح",
    corsRestricted: "مقيّد",
    corsPending: "بانتظار الفحص",
    jitterLabel: "التذبذب",
    schemaDriftLabel: "تغيّر المخطط",
    schemaStable: "مستقر",
    schemaDriftDetected: "تم اكتشاف تغيّر",
    cardFingerprint: "بصمة SHA-256",
    fingerprintPending: "بانتظار فحص مباشر",
    scheduleLabel: "التدقيق التلقائي",
    scheduleValue: "الإثنين 02:00 UTC · فحص كل 6 ساعات",
    lastCheckedLabel: "آخر تحقق",
    liveRunsTitle: "قياسات مباشرة (D1)",
    noLiveRuns: "لا توجد قياسات D1 مسجلة لهذا الوكيل بعد.",
    runFirstProbe: "بدء القياس المباشر",
    openInspector: "المختبر",
    rawJson: "JSON",
    trendTitle: "اتجاه 30 يوماً",
    trendLatency: "زمن الاستجابة",
    trendUptime: "التوفر",
    quickInvokeTitle: "استدعاء سريع (cURL)",
    copySnippet: "نسخ",
    copyJson: "نسخ JSON",
    compactMd: "مختصر .md",
    attributionLabel: "نسبة المصدر CC BY 4.0",
    copyAttribution: "نسخ الاقتباس",
    copyHash: "نسخ SHA-256",
  },
};

function getStatusDotClass(status: ConnectivityStatus): string {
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

function getConnectivityStatusLabel(
  status: ConnectivityStatus,
  t: ReportLabels
): string {
  switch (status) {
    case "online_executable":
      return t.statusExecutable;
    case "online_x402_gated":
      return t.statusX402Gated;
    case "online_auth_gated":
      return t.statusAuthGated;
    case "degraded":
      return t.statusDegraded;
    case "unreachable":
      return t.statusUnreachable;
    case "card_only_discovery":
    default:
      return t.statusCardOnly;
  }
}

function formatTruncatedSha256(hash: string): string {
  const clean = hash.trim();
  if (!clean) return "";
  if (clean.length <= 18) return clean;
  return `${clean.slice(0, 10)}…${clean.slice(-8)}`;
}

function formatReliabilityPct(pct: number): string {
  if (!Number.isFinite(pct)) return "0";
  if (Math.abs(pct - Math.round(pct)) < 0.005) return String(Math.round(pct));
  if (Math.abs(pct * 10 - Math.round(pct * 10)) < 0.05) return pct.toFixed(1);
  return pct.toFixed(2);
}

function synthesizeGuidanceFallback(params: {
  agent: A2AAgentRecord;
  status: ConnectivityStatus;
  protocolVersion: string;
  binding: ProtocolBindingType;
  reliabilityPct: number;
}): AgentDecisionGuidance {
  const { agent, status, protocolVersion, binding, reliabilityPct } = params;
  const p50 = agent.p50Ms;
  const p95 = agent.p95Ms;

  if (status === "online_executable") {
    return {
      suitability: "production_ready",
      humanSummary: `${agent.name} is live over A2A v${protocolVersion} (${binding}), answering in P95 ${p95}ms with ${formatReliabilityPct(reliabilityPct)}% reliability.`,
      aiRouterAdvice: `ROUTE_OK: Direct invocation via ${binding} (A2A v${protocolVersion}), P50 ${p50}ms / P95 ${p95}ms.${agent.payment.supportsX402 ? " Budget x402 settlement for metered skills." : ""}`,
    };
  }
  if (status === "online_x402_gated") {
    return {
      suitability: "payment_gated",
      humanSummary: `${agent.name} is live and enforces HTTP 402 (x402) micropayments before executing tasks (P95 ${p95}ms).`,
      aiRouterAdvice: `ROUTE_WITH_X402: Attach PAYMENT-SIGNATURE${agent.payment.supportsAP2 ? " + X-AP2-Mandate" : ""} after inspecting HTTP 402 terms.`,
    };
  }
  if (status === "online_auth_gated") {
    return {
      suitability: "auth_required",
      humanSummary: `${agent.name} publishes a live Agent Card and requires authentication (${agent.authSchemes.join(", ") || "Bearer"}) on execution.`,
      aiRouterAdvice: `ROUTE_WITH_CREDENTIAL: Provision ${agent.authSchemes.join(", ") || "Bearer"} credentials before calling ${binding} RPC.`,
    };
  }
  if (status === "card_only_discovery") {
    return {
      suitability: "discovery_only",
      humanSummary: `${agent.name} exposes a verified Agent Card for discovery without a publicly executable anonymous task endpoint.`,
      aiRouterAdvice: `DISCOVERY_ONLY: Parse ${agent.skills.length} declared skills from the Agent Card; do not route anonymous SendMessage tasks.`,
    };
  }
  return {
    suitability: "unverified",
    humanSummary: `${agent.name} showed degraded or unreachable connectivity during the latest automated edge probe.`,
    aiRouterAdvice: `AVOID_OR_FALLBACK: Endpoint degraded or unreachable; route to an L2 online_executable alternative in ${agent.category}.`,
  };
}

function normalizeD1Grade(raw: unknown): Grade {
  if (
    raw === "A+" ||
    raw === "A" ||
    raw === "B+" ||
    raw === "B" ||
    raw === "C" ||
    raw === "D" ||
    raw === "F"
  ) {
    return raw;
  }
  return "C";
}

function normalizeAgentD1Run(raw: unknown): AgentD1RunItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;

  let parsedFull: Partial<LiveBenchmarkResult> | null = null;
  if (typeof r.resultJson === "string" || typeof r.result_json === "string") {
    try {
      const obj = JSON.parse(String(r.resultJson ?? r.result_json)) as Partial<LiveBenchmarkResult>;
      if (obj && typeof obj === "object") parsedFull = obj;
    } catch {
      // ignore invalid JSON
    }
  } else if (r.result && typeof r.result === "object") {
    parsedFull = r.result as Partial<LiveBenchmarkResult>;
  }

  const runId =
    typeof r.runId === "string"
      ? r.runId
      : typeof r.run_id === "string"
        ? r.run_id
        : typeof r.id === "string"
          ? r.id
          : typeof parsedFull?.runId === "string"
            ? parsedFull.runId
            : "";
  if (!runId) return null;

  const verdicts =
    r.verdicts && typeof r.verdicts === "object"
      ? (r.verdicts as Record<string, unknown>)
      : null;
  const scoresObj =
    r.scores && typeof r.scores === "object"
      ? (r.scores as Record<string, unknown>)
      : null;
  const perf =
    r.performance && typeof r.performance === "object"
      ? (r.performance as Record<string, unknown>)
      : null;

  const toNum = (v: unknown, fallback = 0): number => {
    const n = Number(v);
    return Number.isFinite(n) ? n : fallback;
  };
  const toNullableNum = (v: unknown): number | null => {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };

  return {
    runId,
    executedAt: String(
      r.executedAt ?? r.executed_at ?? r.createdAt ?? r.created_at ?? parsedFull?.executedAt ?? ""
    ),
    overallScore: toNum(r.overallScore ?? r.overall_score ?? parsedFull?.overallScore, 0),
    grade: normalizeD1Grade(r.grade ?? parsedFull?.grade),
    performanceScore: toNum(
      verdicts?.performance ??
        scoresObj?.performance ??
        r.performanceScore ??
        r.score_performance ??
        r.performance_score ??
        parsedFull?.verdicts?.performance,
      0
    ),
    functionalityScore: toNum(
      verdicts?.functionality ??
        scoresObj?.functionality ??
        r.functionalityScore ??
        r.score_functionality ??
        r.functionality_score ??
        parsedFull?.verdicts?.functionality,
      0
    ),
    usageScore: toNum(
      verdicts?.usage ??
        scoresObj?.usage ??
        r.usageScore ??
        r.score_usage ??
        r.usage_score ??
        parsedFull?.verdicts?.usage,
      0
    ),
    p50Ms: toNum(
      perf?.p50Ms ??
        r.rpcP50Ms ??
        r.rpc_p50_ms ??
        r.p50Ms ??
        r.p50_ms ??
        parsedFull?.performance?.p50Ms,
      0
    ),
    p95Ms: toNum(
      perf?.p95Ms ??
        r.rpcP95Ms ??
        r.rpc_p95_ms ??
        r.p95Ms ??
        r.p95_ms ??
        parsedFull?.performance?.p95Ms,
      0
    ),
    sseTtftMs: toNullableNum(
      perf?.sseTtftMs ?? r.sseTtftMs ?? r.sse_ttft_ms ?? parsedFull?.performance?.sseTtftMs
    ),
    connectivity: parsedFull?.connectivity,
    reliability: parsedFull?.reliability,
    guidance: parsedFull?.guidance,
    cardSha256: parsedFull?.cardSha256,
  };
}

export interface AgentReportViewProps {
  locale: LocaleCode;
  messages: Messages;
  agent: A2AAgentRecord;
  peerSlugs: string[];
}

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
        nodes.push(
          <span key={`k-${keyIdx++}`} className="text-[var(--text-primary)] font-medium">
            {token.slice(0, colonIdx)}
          </span>
        );
        nodes.push(
          <span key={`c-${keyIdx++}`} className="text-[var(--text-tertiary)]">
            {token.slice(colonIdx)}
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

export default function AgentReportView({
  locale,
  messages,
  agent,
  peerSlugs,
}: AgentReportViewProps) {
  const t = REPORT_I18N[locale] ?? REPORT_I18N.en;

  const [activeTab, setActiveTab] = useState<ReportTab>("overview");
  const [showAllSkills, setShowAllSkills] = useState(false);
  const [trendMetric, setTrendMetric] = useState<TrendMetric>("latency");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [liveAgent, setLiveAgent] = useState<A2AAgentRecord>(agent);
  const [liveRuns, setLiveRuns] = useState<AgentD1RunItem[]>([]);
  const [authUser, setAuthUser] = useState<VerifiedAuthUser | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string>("");
  const [verifiedVotes, setVerifiedVotes] = useState<number>(agent.verifiedVotes ?? 0);
  const [hasVoted, setHasVoted] = useState<boolean>(false);
  const [voting, setVoting] = useState<boolean>(false);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [authIntent, setAuthIntent] = useState<"vote" | "claim">("vote");
  const [claimModalOpen, setClaimModalOpen] = useState<boolean>(false);
  const [ownership, setOwnership] = useState<OwnershipSnapshot | null>(agent.ownership ?? null);
  const [evidenceCard, setEvidenceCard] = useState<EvidenceCard | null>(null);

  useEffect(() => {
    let active = true;
    void deriveLegacyV11EvidenceCard(liveAgent).then((card) => {
      if (active) setEvidenceCard(card);
    });
    return () => {
      active = false;
    };
  }, [liveAgent]);

  const isZh = locale === "zh";
  const voteLabel = isZh ? "推荐" : "Upvote";
  const voteHint = isZh
    ? "社区邮箱认证投票（独立展示，不计入客观技术分）"
    : "Verified-email community votes (separate from technical Bench Score)";
  const selfHostedLabel = isZh ? "本站自营" : "Self-Hosted";
  const selfHostedNote = isZh
    ? "A2ABench 自营参考端点 · 与第三方按同一 6 维标准评测 · 不参与 Top 推荐"
    : "A2ABench self-hosted reference endpoint · Same 6-pillar rubric · Excluded from Top recommendations";
  const claimActionLabel = ownership?.orgVerified
    ? isZh
      ? `实名主体 · ${ownership.legalEntityName}`
      : `Verified Org · ${ownership.legalEntityName}`
    : ownership?.claimed
      ? isZh
        ? "已认领"
        : "Claimed"
      : isZh
        ? "认领 / 实名认证"
        : "Claim / Verify";

  const compareIds = peerSlugs[0] ? `${liveAgent.slug},${peerSlugs[0]}` : liveAgent.slug;
  const compareHref = localizePath(locale, `/compare?ids=${encodeURIComponent(compareIds)}`);
  const liveBenchmarkHref = localizePath(
    locale,
    `/inspector?url=${encodeURIComponent(liveAgent.cardUrl)}&mode=benchmark`
  );
  const leaderboardHref = localizePath(locale, "/");

  // Dynamically hydrate D1-overlaid agent telemetry, live runs, auth state & community votes
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [runsResult, agentResult, authResult, votesResult, ownershipResult] = await Promise.allSettled([
        fetch(`/api/v1/benchmark/runs?slug=${encodeURIComponent(agent.slug)}&limit=5`, {
          headers: { Accept: "application/json" },
        }),
        fetch(`/api/v1/agents/${encodeURIComponent(agent.slug)}.json`, {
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
        fetch(`/api/v1/agents/${encodeURIComponent(agent.slug)}/ownership`, {
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        }),
      ]);

      if (!cancelled && ownershipResult.status === "fulfilled" && ownershipResult.value.ok) {
        try {
          const ownData = (await ownershipResult.value.json()) as {
            ok?: boolean;
            ownership?: OwnershipSnapshot;
          };
          if (ownData.ok && ownData.ownership) {
            setOwnership(ownData.ownership);
          }
        } catch {
          // ignore
        }
      }

      if (!cancelled && authResult.status === "fulfilled" && authResult.value.ok) {
        try {
          const authData = (await authResult.value.json()) as {
            authenticated?: boolean;
            user?: VerifiedAuthUser | null;
            turnstileSiteKey?: string;
          };
          if (authData.authenticated && authData.user) setAuthUser(authData.user);
          if (authData.turnstileSiteKey) setTurnstileSiteKey(authData.turnstileSiteKey);
        } catch {
          // ignore
        }
      }

      if (!cancelled && votesResult.status === "fulfilled" && votesResult.value.ok) {
        try {
          const voteData = (await votesResult.value.json()) as {
            ok?: boolean;
            counts?: Record<string, number>;
            userVotes?: string[];
          };
          if (voteData.ok) {
            if (voteData.counts && typeof voteData.counts[agent.slug] === "number") {
              setVerifiedVotes(voteData.counts[agent.slug]);
            }
            if (Array.isArray(voteData.userVotes)) {
              setHasVoted(voteData.userVotes.includes(agent.slug));
            }
          }
        } catch {
          // ignore
        }
      }

      if (cancelled) return;

      if (runsResult.status === "fulfilled") {
        try {
          const res = runsResult.value;
          const ct = res.headers.get("content-type") ?? "";
          if (res.ok && ct.includes("application/json")) {
            const payload = (await res.json()) as unknown;
            let rawList: unknown[] = [];
            if (Array.isArray(payload)) {
              rawList = payload;
            } else if (payload && typeof payload === "object") {
              const obj = payload as Record<string, unknown>;
              if (Array.isArray(obj.runs)) rawList = obj.runs;
              else if (Array.isArray(obj.results)) rawList = obj.results;
              else if (Array.isArray(obj.items)) rawList = obj.items;
            }
            const normalized = rawList
              .map(normalizeAgentD1Run)
              .filter((item): item is AgentD1RunItem => item !== null);
            if (!cancelled) {
              setLiveRuns(normalized);
            }
          }
        } catch {
          // Gracefully ignore when running static preview without D1/Worker API
        }
      }

      if (agentResult.status === "fulfilled") {
        try {
          const res = agentResult.value;
          const ct = res.headers.get("content-type") ?? "";
          if (res.ok && ct.includes("application/json")) {
            const payload = (await res.json()) as { agent?: A2AAgentRecord };
            if (!cancelled && payload.agent && payload.agent.slug === agent.slug) {
              setLiveAgent(payload.agent);
            }
          }
        } catch {
          // Gracefully keep SSR agent prop
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [agent.slug]);

  const auditMatrix = useMemo(() => {
    const latestRun = liveRuns[0];
    const conn = liveAgent.connectivity ?? latestRun?.connectivity;
    const rel = liveAgent.reliability ?? latestRun?.reliability;

    const status: ConnectivityStatus =
      conn?.status ??
      (liveAgent.verificationTier === "L2" ? "online_executable" : "card_only_discovery");
    const cardHttpStatus = conn?.cardHttpStatus ?? 200;
    const tlsValid = conn?.tlsValid ?? liveAgent.cardUrl.startsWith("https://");
    const redirectHops = conn?.redirectHops ?? 0;
    const rpcReachable =
      conn?.rpcReachable ??
      (status === "online_executable" ||
        status === "online_auth_gated" ||
        status === "online_x402_gated");
    const rpcHttpStatus =
      conn?.rpcHttpStatus ??
      (status === "online_executable"
        ? 200
        : status === "online_x402_gated"
          ? 402
          : status === "online_auth_gated"
            ? 401
            : 0);
    const protocolBinding: ProtocolBindingType =
      conn?.protocolBinding ??
      (status === "card_only_discovery"
        ? "DISCOVERY_ONLY"
        : liveAgent.transports.some((tr) => /http\+json/i.test(tr))
          ? "HTTP+JSON"
          : "JSONRPC");
    const negotiatedProtocolVersion =
      (conn?.negotiatedProtocolVersion && conn.negotiatedProtocolVersion !== "unknown"
        ? conn.negotiatedProtocolVersion
        : liveAgent.protocolVersion) || "0.3.0";
    const negotiatedMethod =
      conn?.negotiatedMethod ??
      (protocolBinding === "DISCOVERY_ONLY"
        ? null
        : protocolBinding === "HTTP+JSON"
          ? "HTTP+JSON message:send"
          : negotiatedProtocolVersion.startsWith("1.")
            ? "SendMessage"
            : "message/send");
    const corsState: "allowed" | "restricted" | "pending" =
      conn !== undefined ? (conn.corsAllowed ? "allowed" : "restricted") : "pending";

    const reliabilityPct =
      rel?.uptime30dPct ??
      (rel?.successRatePct && rel.successRatePct > 0 ? rel.successRatePct : liveAgent.uptime30d);
    const jitterMs = rel?.jitterMs ?? Math.max(0, Math.round(liveAgent.p95Ms - liveAgent.p50Ms));
    const schemaDriftDetected = Boolean(rel?.schemaDriftDetected);
    const lastCheckedAt = rel?.lastCheckedAt || liveAgent.lastProbedAt;
    const cardSha256 =
      liveAgent.cardSha256 || conn?.cardSha256 || latestRun?.cardSha256 || "";

    const guidance: AgentDecisionGuidance =
      liveAgent.guidance ??
      latestRun?.guidance ??
      synthesizeGuidanceFallback({
        agent: liveAgent,
        status,
        protocolVersion: negotiatedProtocolVersion,
        binding: protocolBinding,
        reliabilityPct,
      });

    return {
      status,
      cardHttpStatus,
      tlsValid,
      redirectHops,
      rpcReachable,
      rpcHttpStatus,
      protocolBinding,
      negotiatedProtocolVersion,
      negotiatedMethod,
      corsState,
      reliabilityPct,
      jitterMs,
      schemaDriftDetected,
      lastCheckedAt,
      cardSha256,
      guidance,
    };
  }, [liveAgent, liveRuns]);

  const accessSummary = useMemo((): { text: string; isLtr: boolean } => {
    const p = liveAgent.payment;
    if (p.supportsX402 && p.pricePerTaskUsd !== null) {
      return { text: `x402 · $${p.pricePerTaskUsd}`, isLtr: true };
    }
    if (p.supportsX402) {
      return { text: p.supportsAP2 ? "x402 · AP2" : "x402", isLtr: true };
    }
    if (auditMatrix.status === "online_auth_gated") {
      return { text: t.accessAuthRequired, isLtr: false };
    }
    if (p.pricingModel === "free") {
      return { text: t.accessFree, isLtr: false };
    }
    if (liveAgent.authSchemes.length > 0) {
      return { text: t.accessAuthRequired, isLtr: false };
    }
    return { text: messages.report.enterprisePricing, isLtr: false };
  }, [
    auditMatrix.status,
    liveAgent.authSchemes.length,
    liveAgent.payment,
    messages.report.enterprisePricing,
    t.accessAuthRequired,
    t.accessFree,
  ]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const el = document.createElement("textarea");
      el.value = text;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  const handleToggleVote = async (assumeAuthed = false) => {
    if (!assumeAuthed && !authUser) {
      setAuthIntent("vote");
      setAuthModalOpen(true);
      return;
    }
    if (voting) return;
    setVoting(true);
    try {
      const res = await fetch(`/api/v1/agents/${encodeURIComponent(liveAgent.slug)}/vote`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.status === 401) {
        setAuthUser(null);
        setAuthModalOpen(true);
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        voted?: boolean;
        verifiedVotes?: number;
      };
      if (res.ok && data.ok) {
        if (typeof data.verifiedVotes === "number") setVerifiedVotes(data.verifiedVotes);
        if (typeof data.voted === "boolean") setHasVoted(data.voted);
      }
    } catch {
      // ignore
    } finally {
      setVoting(false);
    }
  };

  const pillars = useMemo(
    (): Array<{ key: PillarKey; label: string; score: number; weightPct: number }> => [
      {
        key: "protocol",
        label: messages.report.kpiProtocol,
        score: liveAgent.scores.protocol,
        weightPct: Math.round(RUBRIC_WEIGHTS.protocol * 100),
      },
      {
        key: "utility",
        label: messages.report.kpiUtility,
        score: liveAgent.scores.utility,
        weightPct: Math.round(RUBRIC_WEIGHTS.utility * 100),
      },
      {
        key: "latency",
        label: messages.report.kpiLatency,
        score: liveAgent.scores.latency,
        weightPct: Math.round(RUBRIC_WEIGHTS.latency * 100),
      },
      {
        key: "reliability",
        label: messages.report.kpiUptime,
        score: liveAgent.scores.reliability,
        weightPct: Math.round(RUBRIC_WEIGHTS.reliability * 100),
      },
      {
        key: "security",
        label: messages.report.kpiSecurity,
        score: liveAgent.scores.security,
        weightPct: Math.round(RUBRIC_WEIGHTS.security * 100),
      },
      {
        key: "payment",
        label: messages.report.kpiPayment,
        score: liveAgent.scores.payment,
        weightPct: Math.round(RUBRIC_WEIGHTS.payment * 100),
      },
    ],
    [liveAgent.scores, messages.report]
  );

  const visibleSkills = showAllSkills ? liveAgent.skills : liveAgent.skills.slice(0, 5);

  const curlSnippet = useMemo(() => {
    if (auditMatrix.protocolBinding === "DISCOVERY_ONLY" || !liveAgent.endpointUrl) {
      return `curl -sS "${liveAgent.cardUrl}"`;
    }
    const rpcMethod =
      auditMatrix.negotiatedMethod && !auditMatrix.negotiatedMethod.includes(" ")
        ? auditMatrix.negotiatedMethod
        : auditMatrix.negotiatedProtocolVersion.startsWith("1.")
          ? "SendMessage"
          : "message/send";
    const headers: string[] = ['  -H "Content-Type: application/json"'];
    if (auditMatrix.status === "online_auth_gated") {
      headers.push('  -H "Authorization: Bearer <TOKEN>"');
    }
    if (auditMatrix.status === "online_x402_gated" || liveAgent.payment.supportsX402) {
      headers.push('  -H "PAYMENT-SIGNATURE: <X402_PROOF>"');
    }
    const body = JSON.stringify(
      {
        jsonrpc: "2.0",
        id: 1,
        method: rpcMethod,
        params: {
          message: {
            role: "user",
            parts: [{ kind: "text", text: "Hello, summarize your capabilities." }],
          },
        },
      },
      null,
      2
    );
    return `curl -sS -X POST "${liveAgent.endpointUrl}" \\\n${headers.join(" \\\n")} \\\n  -d '${body}'`;
  }, [
    auditMatrix.negotiatedMethod,
    auditMatrix.negotiatedProtocolVersion,
    auditMatrix.protocolBinding,
    auditMatrix.status,
    liveAgent.cardUrl,
    liveAgent.endpointUrl,
    liveAgent.payment.supportsX402,
  ]);

  const attributionText = `Source: A2ABench (${SITE_URL}/${locale}/agents/${liveAgent.slug}) — ${liveAgent.name} (${liveAgent.grade} ${liveAgent.compositeScore.toFixed(1)}/100), licensed under CC BY 4.0.`;

  const highlightedJson = useMemo(
    () => renderHighlightedJson(liveAgent.sampleCard),
    [liveAgent.sampleCard]
  );

  // Compact 30-day trend SVG geometry (rendered only when history30d.length > 1)
  const hasTrend = liveAgent.history30d.length > 1;
  const chartData = useMemo(() => {
    const points = liveAgent.history30d;
    if (points.length <= 1) return null;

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
      const floor =
        rawMin >= 99.5
          ? 99.4
          : rawMin >= 98
            ? Math.floor(rawMin - 0.5)
            : Math.max(90, Math.floor(rawMin - 1));
      yMin = Math.min(floor, 99.8);
    }

    const svgW = 640;
    const svgH = 164;
    const padStart = 50;
    const padEnd = 16;
    const padTop = 14;
    const padBottom = 28;
    const plotW = svgW - padStart - padEnd;
    const plotH = svgH - padTop - padBottom;

    const coords = points.map((pt, idx) => {
      const val = trendMetric === "latency" ? pt.p95Ms : pt.uptimePct;
      const ratioX = idx / (points.length - 1);
      const ratioY = (val - yMin) / Math.max(0.0001, yMax - yMin);
      return {
        x: padStart + ratioX * plotW,
        y: padTop + plotH - Math.max(0, Math.min(1, ratioY)) * plotH,
        date: pt.date,
        p95Ms: pt.p95Ms,
        uptimePct: pt.uptimePct,
      };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(" ");

    const areaPath = `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`;

    const ticks = [0, 1, 2].map((step) => {
      const ratio = step / 2;
      const value = yMax - ratio * (yMax - yMin);
      return {
        y: padTop + ratio * plotH,
        label: trendMetric === "latency" ? `${Math.round(value)}ms` : `${value.toFixed(1)}%`,
      };
    });

    return { svgW, svgH, padStart, padEnd, coords, linePath, areaPath, ticks };
  }, [liveAgent.history30d, trendMetric]);

  const activePoint =
    chartData && hoveredIndex !== null && chartData.coords[hoveredIndex]
      ? chartData.coords[hoveredIndex]
      : chartData
        ? chartData.coords[chartData.coords.length - 1]
        : null;

  const cleanVersion = auditMatrix.negotiatedProtocolVersion.replace(/^v/i, "");
  const geoNote = formatQuietGeoAnnotation(liveAgent, locale);

  return (
    <div className="space-y-10">
      {/* 1. Clean, Airy Top Header */}
      <header className="space-y-5">
        <a
          href={leaderboardHref}
          className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        >
          <ArrowLeft className="w-3.5 h-3.5 rtl:rotate-180" />
          <span>{messages.report.backToLeaderboard}</span>
        </a>

        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-6">
          <div className="min-w-0 flex-1 space-y-3">
            <h1 className="text-[28px] sm:text-[34px] font-semibold tracking-[-0.028em] leading-[1.16] text-[var(--text-primary)]">
              {liveAgent.name}
            </h1>

            {/* Quiet Single Status Line (Zero Pill Clutter) */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13.5px] text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-2 font-medium text-[var(--text-primary)]">
                <span
                  aria-hidden="true"
                  className={`w-2 h-2 rounded-full shrink-0 ${getStatusDotClass(auditMatrix.status)}`}
                />
                <span>{getConnectivityStatusLabel(auditMatrix.status, t)}</span>
              </span>
              <span className="text-[var(--text-tertiary)]">·</span>
              <span dir="ltr" className="font-mono text-[13px] ltr-isolate">
                A2A v{cleanVersion}
              </span>
              <span className="text-[var(--text-tertiary)]">·</span>
              <span dir="ltr" className="font-mono text-[13px] ltr-isolate">
                {liveAgent.verificationTier}
              </span>
              <span className="text-[var(--text-tertiary)]">·</span>
              <a
                href={liveAgent.providerUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 hover:text-[var(--text-primary)] transition-colors"
              >
                <span>{liveAgent.provider}</span>
                <ExternalLink className="w-3 h-3 text-[var(--text-tertiary)]" />
              </a>
              {geoNote && (
                <>
                  <span className="text-[var(--text-tertiary)]">·</span>
                  <span>{geoNote}</span>
                </>
              )}
              {liveAgent.selfHosted && (
                <>
                  <span className="text-[var(--text-tertiary)]">·</span>
                  <span className="rounded-full border border-[var(--border-hairline)] px-2 py-0.5 text-[11.5px] font-normal text-[var(--text-tertiary)]">
                    {selfHostedLabel}
                  </span>
                </>
              )}
              <span className="text-[var(--text-tertiary)]">·</span>
              <button
                type="button"
                onClick={() => {
                  if (!authUser) {
                    setAuthIntent("claim");
                    setAuthModalOpen(true);
                  } else {
                    setClaimModalOpen(true);
                  }
                }}
                className={`inline-flex cursor-pointer items-center gap-1 transition-colors ${
                  ownership?.orgVerified || ownership?.claimed
                    ? "font-medium text-[var(--pass-fg)] hover:opacity-80"
                    : "text-[var(--text-tertiary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
                }`}
              >
                <BadgeCheck className="h-3.5 w-3.5 shrink-0" />
                <span>{claimActionLabel}</span>
              </button>
            </div>

            {liveAgent.selfHosted && (
              <p className="text-[12.5px] font-normal text-[var(--text-tertiary)]">
                {selfHostedNote}
              </p>
            )}

            {/* 1 Short Human-Readable Summary Sentence (max 2 lines) */}
            <p className="text-[15.5px] font-light text-[var(--text-secondary)] leading-[1.7] max-w-2xl line-clamp-2">
              {liveAgent.summary || auditMatrix.guidance.humanSummary}
            </p>
          </div>

          {/* Right Actions: 1 Meituan Yellow CTA + Quiet Vote & Compare */}
          <div className="flex flex-wrap items-center gap-2.5 shrink-0 md:pt-1">
            <a
              href={liveBenchmarkHref}
              className="btn-brand inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[14px]"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{t.liveTestCta}</span>
            </a>

            <button
              type="button"
              disabled={voting}
              aria-pressed={hasVoted}
              title={voteHint}
              onClick={() => void handleToggleVote(false)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl text-[14px] border transition-colors cursor-pointer ${
                hasVoted
                  ? "border-[var(--brand-yellow)] bg-[var(--brand-yellow)]/20 font-semibold text-[var(--text-primary)]"
                  : "border-[var(--border-hairline)] bg-[var(--bg-surface)] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-subtle)]"
              }`}
            >
              <ChevronUp className="w-3.5 h-3.5" strokeWidth={2.5} />
              <span>{voteLabel}</span>
              <span dir="ltr" className="ltr-isolate num-tabular text-[13px] text-[var(--text-secondary)]">
                {verifiedVotes}
              </span>
            </button>

            {peerSlugs.length > 0 ? (
              <a
                href={compareHref}
                className="btn-subtle inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-[14px]"
              >
                <GitCompareArrows className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>{t.compareBtn}</span>
              </a>
            ) : (
              <button
                type="button"
                onClick={() => copyText("cardUrl", liveAgent.cardUrl)}
                className="btn-subtle inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-[14px] cursor-pointer"
              >
                {copiedKey === "cardUrl" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                    <span>{t.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>{t.copyCardBtn}</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </header>

      {/* 2. 4 Clean Borderless Key Metrics (Horizontal Hairline Strip) */}
      <section
        aria-label="Key metrics"
        className="border-y border-[var(--border-hairline)] py-6 grid grid-cols-2 sm:grid-cols-4 gap-y-6 gap-x-8"
      >
        {/* Score */}
        <div className="space-y-2">
          <div className="text-[12.5px] font-normal text-[var(--text-tertiary)]">
            {t.metricScore}
          </div>
          <div dir="ltr" className="flex items-baseline gap-2.5 ltr-isolate">
            <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
              {liveAgent.compositeScore.toFixed(1)}
            </span>
            <span
              className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12.5px] font-semibold num-tabular ${getGradeBadgeClasses(
                liveAgent.grade
              )}`}
            >
              {liveAgent.grade}
            </span>
          </div>
        </div>

        {/* P95 Latency */}
        <div className="space-y-2">
          <div className="text-[12.5px] font-normal text-[var(--text-tertiary)]">
            {t.metricP95}
          </div>
          <div dir="ltr" className="flex items-baseline ltr-isolate">
            <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
              {liveAgent.p95Ms}
            </span>
            <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)]">
              ms
            </span>
          </div>
        </div>

        {/* Reliability */}
        <div className="space-y-2">
          <div className="text-[12.5px] font-normal text-[var(--text-tertiary)]">
            {t.metricReliability}
          </div>
          <div dir="ltr" className="flex items-baseline ltr-isolate">
            <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
              {formatReliabilityPct(auditMatrix.reliabilityPct)}
            </span>
            <span className="ms-0.5 text-[14px] font-extralight text-[var(--text-tertiary)]">
              %
            </span>
          </div>
        </div>

        {/* Access / Payment */}
        <div className="space-y-2">
          <div className="text-[12.5px] font-normal text-[var(--text-tertiary)]">
            {t.metricAccess}
          </div>
          <div className="flex items-baseline min-h-[36px]">
            <span
              dir={accessSummary.isLtr ? "ltr" : undefined}
              className={`text-[21px] sm:text-[23px] leading-snug font-normal tracking-[-0.015em] text-[var(--text-primary)] ${
                accessSummary.isLtr ? "ltr-isolate num-tabular" : ""
              }`}
            >
              {accessSummary.text}
            </span>
          </div>
        </div>
      </section>

      {/* 3. 3 Calm Direct-Click Tabs */}
      <section className="space-y-8">
        <div
          role="tablist"
          aria-label="Report sections"
          className="border-b border-[var(--border-hairline)] flex items-center gap-7 sm:gap-9 overflow-x-auto"
        >
          {(
            [
              { id: "overview", label: t.tabOverview },
              {
                id: "evidence",
                label: isZh ? "证据卡与复算" : "Evidence Card",
              },
              {
                id: "connectivity",
                label: t.tabConnectivity,
                count: liveRuns.length > 0 ? liveRuns.length : undefined,
              },
              { id: "integration", label: t.tabIntegration },
            ] as Array<{ id: ReportTab; label: string; count?: number }>
          ).map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`shrink-0 pb-3.5 -mb-px text-[14.5px] border-b-2 transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  active
                    ? "border-[var(--text-primary)] text-[var(--text-primary)] font-medium"
                    : "border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)] font-normal"
                }`}
              >
                <span>{tab.label}</span>
                {tab.count !== undefined && (
                  <span dir="ltr" className="text-[12px] font-light opacity-70 num-tabular">
                    ({tab.count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* ===============================================================
         * TAB 1: OVERVIEW (Default)
         * =============================================================== */}
        {activeTab === "overview" && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14">
            {/* Left: 6-Dimension Score Bars */}
            <div className="lg:col-span-5 space-y-5">
              <h2 className="text-[13px] font-medium text-[var(--text-tertiary)]">
                {messages.report.pillarsTitle}
              </h2>

              <div className="space-y-4">
                {pillars.map((pillar) => (
                  <div key={pillar.key} className="space-y-2">
                    <div className="flex items-baseline justify-between gap-3">
                      <div className="flex items-baseline gap-1.5 min-w-0">
                        <span className="text-[14px] font-normal text-[var(--text-primary)] truncate">
                          {pillar.label}
                        </span>
                        <span
                          dir="ltr"
                          className="text-[12px] font-light text-[var(--text-tertiary)] num-tabular ltr-isolate"
                        >
                          {pillar.weightPct}%
                        </span>
                      </div>
                      <span
                        dir="ltr"
                        className="text-[14px] font-medium text-[var(--text-primary)] num-tabular ltr-isolate shrink-0"
                      >
                        {pillar.score.toFixed(0)}
                      </span>
                    </div>

                    <div className="h-[4px] w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
                      <div
                        className="h-full rounded-full bg-[var(--text-primary)] transition-all duration-300"
                        style={{ width: `${Math.max(0, Math.min(100, pillar.score))}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Right: Key Capabilities / Skills + 1 Quiet AI Router Advice Box */}
            <div className="lg:col-span-7 space-y-8">
              <div className="space-y-4">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 className="text-[13px] font-medium text-[var(--text-tertiary)]">
                    {messages.report.skillsTitle}
                  </h2>
                  <span
                    dir="ltr"
                    className="text-[12.5px] font-light text-[var(--text-tertiary)] num-tabular"
                  >
                    {liveAgent.skills.length}
                  </span>
                </div>

                {liveAgent.skills.length === 0 ? (
                  <p className="text-[14px] text-[var(--text-tertiary)]">{t.noSkills}</p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)] border-t border-[var(--border-hairline)]">
                    {visibleSkills.map((skill) => (
                      <div key={skill.id} className="py-3.5 space-y-1">
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="text-[14.5px] font-medium text-[var(--text-primary)]">
                            {skill.name}
                          </span>
                          <code
                            dir="ltr"
                            className="text-[12px] font-mono text-[var(--text-tertiary)] shrink-0 ltr-isolate"
                          >
                            {skill.id}
                          </code>
                        </div>
                        <p
                          title={skill.description}
                          className="text-[13.5px] font-normal text-[var(--text-secondary)] leading-[1.6] truncate"
                        >
                          {skill.description}
                        </p>
                      </div>
                    ))}
                  </div>
                )}

                {liveAgent.skills.length > 5 && (
                  <button
                    type="button"
                    onClick={() => setShowAllSkills((v) => !v)}
                    className="text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                  >
                    {showAllSkills
                      ? t.showLessSkills
                      : `${t.showAllSkills} (${liveAgent.skills.length})`}
                  </button>
                )}
              </div>

              {/* 1 Quiet Single-Line AI Router Advice Box */}
              <div className="ps-4 pe-4 py-3.5 rounded-e-xl bg-[var(--bg-subtle)] border-s-[3px] border-s-[var(--brand-yellow)] space-y-1">
                <div className="text-[11.5px] font-medium text-[var(--text-tertiary)]">
                  {t.aiRouterAdvice}
                </div>
                <p
                  dir="ltr"
                  className="ltr-isolate font-mono text-[12.5px] leading-[1.65] text-[var(--text-body)]"
                >
                  {auditMatrix.guidance.aiRouterAdvice}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* ===============================================================
         * TAB 2: EVIDENCE CARD & OFFLINE RECOMPUTE
         * =============================================================== */}
        {activeTab === "evidence" && (
          <div>
            {evidenceCard ? (
              <EvidenceCardPanel locale={locale} card={evidenceCard} />
            ) : (
              <p className="text-[14px] text-[var(--text-tertiary)]">
                {isZh ? "正在生成规范化证据卡…" : "Preparing verifiable Evidence Card…"}
              </p>
            )}
          </div>
        )}

        {/* ===============================================================
         * TAB 3: CONNECTIVITY & LIVE RUNS
         * =============================================================== */}
        {activeTab === "connectivity" && (
          <div className="space-y-10">
            {/* Compact 2-Column Key/Value Hairline Connectivity & Reliability Table */}
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {t.connectivityTitle}
                </h2>
                <a
                  href="/audits/weekly.md"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <span>{t.weeklyAuditLink}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>

              <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-12 border-t border-[var(--border-hairline)]">
                {/* Card HTTP & TLS */}
                <div className="py-3.5 border-b border-[var(--border-hairline)] flex items-baseline justify-between gap-4 text-[13.5px]">
                  <dt className="text-[var(--text-tertiary)] shrink-0">{t.cardHttpTls}</dt>
                  <dd className="flex items-center gap-2 text-end text-[var(--text-primary)] font-medium">
                    <span dir="ltr" className="font-mono num-tabular ltr-isolate">
                      HTTP {auditMatrix.cardHttpStatus}
                    </span>
                    <span className="text-[var(--text-tertiary)]">·</span>
                    <span className="inline-flex items-center gap-1.5 font-normal text-[var(--text-secondary)]">
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1.5 rounded-full ${
                          auditMatrix.tlsValid ? "bg-[var(--pass-dot)]" : "bg-[var(--warn-fg)]"
                        }`}
                      />
                      <span>{auditMatrix.tlsValid ? t.tlsValid : t.tlsInvalid}</span>
                    </span>
                  </dd>
                </div>

                {/* RPC Reachability + Binding + Negotiated Method */}
                <div className="py-3.5 border-b border-[var(--border-hairline)] flex items-baseline justify-between gap-4 text-[13.5px]">
                  <dt className="text-[var(--text-tertiary)] shrink-0">{t.rpcReachability}</dt>
                  <dd className="flex flex-wrap items-center justify-end gap-1.5 text-[var(--text-primary)]">
                    <span className="font-medium">
                      {auditMatrix.rpcReachable ? t.rpcReachable : t.rpcNotExposed}
                    </span>
                    <span className="text-[var(--text-tertiary)]">·</span>
                    <span dir="ltr" className="font-mono text-[12.5px] ltr-isolate">
                      {auditMatrix.protocolBinding}
                      {auditMatrix.negotiatedMethod ? ` · ${auditMatrix.negotiatedMethod}` : ""}
                    </span>
                  </dd>
                </div>

                {/* CORS */}
                <div className="py-3.5 border-b border-[var(--border-hairline)] flex items-baseline justify-between gap-4 text-[13.5px]">
                  <dt className="text-[var(--text-tertiary)] shrink-0">{t.corsSupport}</dt>
                  <dd className="text-[var(--text-primary)] font-medium">
                    {auditMatrix.corsState === "allowed"
                      ? t.corsAllowed
                      : auditMatrix.corsState === "restricted"
                        ? t.corsRestricted
                        : t.corsPending}
                  </dd>
                </div>

                {/* Jitter */}
                <div className="py-3.5 border-b border-[var(--border-hairline)] flex items-baseline justify-between gap-4 text-[13.5px]">
                  <dt className="text-[var(--text-tertiary)] shrink-0">{t.jitterLabel}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] num-tabular ltr-isolate">
                    {auditMatrix.jitterMs} ms
                  </dd>
                </div>

                {/* Schema Drift */}
                <div className="py-3.5 border-b border-[var(--border-hairline)] flex items-baseline justify-between gap-4 text-[13.5px]">
                  <dt className="text-[var(--text-tertiary)] shrink-0">{t.schemaDriftLabel}</dt>
                  <dd className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                    <span
                      aria-hidden="true"
                      className={`w-1.5 h-1.5 rounded-full ${
                        auditMatrix.schemaDriftDetected
                          ? "bg-[var(--warn-fg)]"
                          : "bg-[var(--pass-dot)]"
                      }`}
                    />
                    <span>
                      {auditMatrix.schemaDriftDetected ? t.schemaDriftDetected : t.schemaStable}
                    </span>
                  </dd>
                </div>

                {/* Copyable SHA-256 Fingerprint */}
                <div className="py-3.5 border-b border-[var(--border-hairline)] flex items-center justify-between gap-4 text-[13.5px]">
                  <dt className="text-[var(--text-tertiary)] shrink-0">{t.cardFingerprint}</dt>
                  <dd className="flex items-center gap-1.5 min-w-0">
                    {auditMatrix.cardSha256 ? (
                      <>
                        <code
                          dir="ltr"
                          title={auditMatrix.cardSha256}
                          className="font-mono text-[12.5px] text-[var(--text-primary)] truncate ltr-isolate"
                        >
                          {formatTruncatedSha256(auditMatrix.cardSha256)}
                        </code>
                        <button
                          type="button"
                          onClick={() => copyText("cardSha256", auditMatrix.cardSha256)}
                          aria-label={t.copyHash}
                          title={t.copyHash}
                          className="shrink-0 p-1 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                        >
                          {copiedKey === "cardSha256" ? (
                            <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </>
                    ) : (
                      <span className="text-[var(--text-tertiary)] font-normal">
                        {t.fingerprintPending}
                      </span>
                    )}
                  </dd>
                </div>

                {/* Automated Weekly Schedule */}
                <div className="py-3.5 border-b border-[var(--border-hairline)] flex items-baseline justify-between gap-4 text-[13.5px]">
                  <dt className="text-[var(--text-tertiary)] shrink-0">{t.scheduleLabel}</dt>
                  <dd className="text-end text-[var(--text-secondary)]">{t.scheduleValue}</dd>
                </div>

                {/* Last Checked */}
                <div className="py-3.5 border-b border-[var(--border-hairline)] flex items-baseline justify-between gap-4 text-[13.5px]">
                  <dt className="text-[var(--text-tertiary)] shrink-0">{t.lastCheckedLabel}</dt>
                  <dd dir="ltr" className="font-mono text-[12.5px] text-[var(--text-secondary)] num-tabular ltr-isolate">
                    {formatUtcTimestamp(auditMatrix.lastCheckedAt)}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Live D1 Benchmark Runs (Compact Single-Line Rows) */}
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-3">
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {t.liveRunsTitle}
                </h2>
                <a
                  href={liveBenchmarkHref}
                  className="inline-flex items-center gap-1 text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <span>{t.liveTestCta}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
              </div>

              {liveRuns.length === 0 ? (
                <div className="py-5 border-y border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-[13.5px] text-[var(--text-tertiary)]">
                  <span>{t.noLiveRuns}</span>
                  <a
                    href={liveBenchmarkHref}
                    className="font-medium text-[var(--text-primary)] hover:underline"
                  >
                    {t.runFirstProbe} →
                  </a>
                </div>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                  {liveRuns.map((run) => (
                    <div
                      key={run.runId}
                      className="py-3.5 flex flex-wrap items-center justify-between gap-x-6 gap-y-2 text-[13px]"
                    >
                      <div className="flex flex-wrap items-center gap-3">
                        <span
                          dir="ltr"
                          className="font-semibold text-[var(--text-primary)] num-tabular ltr-isolate"
                        >
                          {run.overallScore.toFixed(1)}
                        </span>
                        <span
                          dir="ltr"
                          className={`px-1.5 py-0.5 rounded text-[11.5px] font-semibold num-tabular ltr-isolate ${getGradeBadgeClasses(
                            run.grade
                          )}`}
                        >
                          {run.grade}
                        </span>
                        <span
                          dir="ltr"
                          className="font-mono text-[12.5px] text-[var(--text-secondary)] num-tabular ltr-isolate"
                        >
                          P50 {run.p50Ms}ms · P95 {run.p95Ms}ms
                          {run.sseTtftMs !== null ? ` · SSE ${run.sseTtftMs}ms` : ""}
                        </span>
                      </div>

                      <div className="flex items-center gap-4">
                        <span
                          dir="ltr"
                          className="font-mono text-[12px] text-[var(--text-tertiary)] num-tabular ltr-isolate"
                        >
                          {formatUtcTimestamp(run.executedAt)}
                        </span>
                        <a
                          href={localizePath(
                            locale,
                            `/inspector?mode=benchmark&runId=${encodeURIComponent(run.runId)}`
                          )}
                          className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          {t.openInspector}
                        </a>
                        <a
                          href={`/api/v1/benchmark/runs/${encodeURIComponent(run.runId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-0.5 font-mono text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          <span>{t.rawJson}</span>
                          <ArrowUpRight className="w-3 h-3" />
                        </a>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Compact 30-Day Trend Chart (ONLY if data points > 1) */}
            {hasTrend && chartData && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-baseline gap-3">
                    <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                      {t.trendTitle}
                    </h2>
                    {activePoint && (
                      <span
                        dir="ltr"
                        className="text-[12.5px] font-mono text-[var(--text-tertiary)] num-tabular ltr-isolate"
                      >
                        {activePoint.date} ·{" "}
                        {trendMetric === "latency"
                          ? `${activePoint.p95Ms} ms`
                          : `${activePoint.uptimePct.toFixed(2)}%`}
                      </span>
                    )}
                  </div>

                  <div
                    role="tablist"
                    aria-label={t.trendTitle}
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
                      className={`px-3 py-1 rounded-[7px] text-[12px] transition-all cursor-pointer ${
                        trendMetric === "latency"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                          : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {t.trendLatency}
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={trendMetric === "uptime"}
                      onClick={() => {
                        setTrendMetric("uptime");
                        setHoveredIndex(null);
                      }}
                      className={`px-3 py-1 rounded-[7px] text-[12px] transition-all cursor-pointer ${
                        trendMetric === "uptime"
                          ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                          : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                      }`}
                    >
                      {t.trendUptime}
                    </button>
                  </div>
                </div>

                <div dir="ltr" className="w-full pt-1">
                  <svg
                    viewBox={`0 0 ${chartData.svgW} ${chartData.svgH}`}
                    className="w-full h-auto overflow-visible"
                    role="img"
                    aria-label={t.trendTitle}
                  >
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
                          x={chartData.padStart - 8}
                          y={tick.y + 4}
                          textAnchor="end"
                          fontSize={10.5}
                          fill="var(--text-tertiary)"
                          fontFamily="var(--font-mono)"
                        >
                          {tick.label}
                        </text>
                      </g>
                    ))}

                    <path
                      d={chartData.areaPath}
                      fill={trendMetric === "latency" ? "var(--text-primary)" : "var(--pass-dot)"}
                      fillOpacity={trendMetric === "latency" ? 0.04 : 0.08}
                    />

                    <path
                      d={chartData.linePath}
                      fill="none"
                      stroke={trendMetric === "latency" ? "var(--text-primary)" : "var(--pass-dot)"}
                      strokeWidth={1.5}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />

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
                            r={isActive ? 3.5 : 2.25}
                            fill={
                              isActive
                                ? trendMetric === "latency"
                                  ? "var(--text-primary)"
                                  : "var(--pass-dot)"
                                : "var(--bg-surface)"
                            }
                            stroke={
                              trendMetric === "latency" ? "var(--text-primary)" : "var(--pass-dot)"
                            }
                            strokeWidth={1.5}
                          />
                          <text
                            x={pt.x}
                            y={chartData.svgH - 6}
                            textAnchor="middle"
                            fontSize={10.5}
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
              </div>
            )}
          </div>
        )}

        {/* ===============================================================
         * TAB 3: INTEGRATION & CARD
         * =============================================================== */}
        {activeTab === "integration" && (
          <div className="space-y-8">
            {/* Quick cURL / A2A JSON-RPC Invocation Snippet */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {t.quickInvokeTitle}
                </h2>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => copyText("cardUrlInt", liveAgent.cardUrl)}
                    className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] cursor-pointer"
                  >
                    {copiedKey === "cardUrlInt" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                        <span>{t.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        <span>{t.copyCardBtn}</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => copyText("curl", curlSnippet)}
                    className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] cursor-pointer"
                  >
                    {copiedKey === "curl" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                        <span>{t.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        <span>{t.copySnippet}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <pre
                dir="ltr"
                className="p-4 sm:p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12.5px] font-mono leading-[1.68] text-[var(--text-body)] overflow-x-auto"
              >
                <code>{curlSnippet}</code>
              </pre>
            </div>

            {/* Raw agent-card.json Viewer */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-baseline gap-2.5">
                  <h2 className="text-[15px] font-semibold text-[var(--text-primary)]">
                    agent-card.json
                  </h2>
                  <code
                    dir="ltr"
                    className="text-[12px] font-mono text-[var(--text-tertiary)] hidden sm:inline truncate max-w-md ltr-isolate"
                  >
                    {liveAgent.cardUrl}
                  </code>
                </div>
                <div className="flex items-center gap-2">
                  <a
                    href={`/agents/${liveAgent.slug}.md`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-subtle inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-[12.5px]"
                  >
                    <span>{t.compactMd}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  </a>
                  <button
                    type="button"
                    onClick={() =>
                      copyText("rawJson", JSON.stringify(liveAgent.sampleCard, null, 2))
                    }
                    className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-[12.5px] cursor-pointer"
                  >
                    {copiedKey === "rawJson" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                        <span>{t.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        <span>{t.copyJson}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              <pre
                dir="ltr"
                className="p-4 sm:p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12.5px] font-mono leading-[1.68] overflow-x-auto max-h-[420px]"
              >
                <code>{highlightedJson}</code>
              </pre>
            </div>

            {/* Compact CC BY 4.0 Attribution Copy Bar */}
            <div className="px-4 py-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12.5px]">
                <span className="font-medium text-[var(--text-secondary)]">
                  {t.attributionLabel}:
                </span>
                <span dir="ltr" className="font-mono text-[var(--text-tertiary)] truncate ltr-isolate">
                  Source: A2ABench ({SITE_URL}) · CC BY 4.0
                </span>
              </div>
              <button
                type="button"
                onClick={() => copyText("citation", attributionText)}
                className="shrink-0 inline-flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-primary)] hover:opacity-75 transition-opacity cursor-pointer"
              >
                {copiedKey === "citation" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                    <span>{t.copied}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>{t.copyAttribution}</span>
                  </>
                )}
              </button>
            </div>
          </div>
        )}
      </section>

      <EmailOtpAuthModal
        open={authModalOpen}
        locale={locale}
        turnstileSiteKey={turnstileSiteKey}
        pendingAgentName={authIntent === "vote" ? liveAgent.name : null}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={(user) => {
          setAuthUser(user);
          if (authIntent === "claim") {
            setClaimModalOpen(true);
          } else {
            void handleToggleVote(true);
          }
        }}
      />

      <ClaimVerifyModal
        open={claimModalOpen}
        locale={locale}
        agentSlug={liveAgent.slug}
        agentName={liveAgent.name}
        agentCardUrl={liveAgent.cardUrl}
        authUser={authUser}
        onClose={() => setClaimModalOpen(false)}
        onRequireAuth={() => {
          setClaimModalOpen(false);
          setAuthIntent("claim");
          setAuthModalOpen(true);
        }}
        onOwnershipUpdated={(next) => setOwnership(next)}
        onReprobed={() => {
          void fetch(`/api/v1/agents/${encodeURIComponent(liveAgent.slug)}.json`)
            .then((r) => (r.ok ? (r.json() as Promise<{ agent?: A2AAgentRecord }>) : null))
            .then((d) => {
              if (d?.agent) setLiveAgent(d.agent);
            })
            .catch(() => {});
        }}
      />
    </div>
  );
}
