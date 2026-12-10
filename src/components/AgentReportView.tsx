import React, { useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Code2,
  Copy,
  ExternalLink,
  GitCompareArrows,
  ShieldCheck,
  Terminal,
} from "lucide-react";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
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

interface ReportExtraLabels {
  runLiveBenchmark: string;
  liveRunsTitle: string;
  liveRunsSubtitle: string;
  pillarPerformance: string;
  pillarFunctionality: string;
  pillarUsage: string;
  rawRunJson: string;
  openInLab: string;
  auditEvidence: string;
  protocolControls: string;
  copyJson: string;
  minLabel: string;
  maxLabel: string;
  latestLabel: string;
  matrixTitle: string;
  matrixSubtitle: string;
  scheduleBadge: string;
  weeklyAuditMd: string;
  weeklyAuditJson: string;
  connectivityGroup: string;
  reliabilityGroup: string;
  statusExecutable: string;
  statusX402Gated: string;
  statusAuthGated: string;
  statusCardOnly: string;
  statusDegraded: string;
  statusUnreachable: string;
  cardHttpTls: string;
  tlsValid: string;
  tlsInvalid: string;
  redirectHops: string;
  rpcReachability: string;
  rpcReachable: string;
  rpcNotExposed: string;
  protocolBinding: string;
  negotiatedProtocol: string;
  corsSupport: string;
  corsAllowed: string;
  corsRestricted: string;
  corsPending: string;
  rollingReliability: string;
  jitterLabel: string;
  coldStartPenalty: string;
  weeklyChecks: string;
  schemaDriftLabel: string;
  schemaStable: string;
  schemaDriftDetected: string;
  cardFingerprint: string;
  fingerprintPending: string;
  humanDecisionTitle: string;
  aiRouterAdviceTitle: string;
  copyHash: string;
}

const REPORT_EXTRA: Record<LocaleCode, ReportExtraLabels> = {
  en: {
    runLiveBenchmark: "Run Live 6-Stage Benchmark",
    liveRunsTitle: "Live Verified Benchmark Runs (D1 Telemetry)",
    liveRunsSubtitle: "Real persisted 6-stage edge probes recorded for this agent in Cloudflare D1.",
    pillarPerformance: "Performance",
    pillarFunctionality: "Functionality",
    pillarUsage: "Usage",
    rawRunJson: "Raw Run JSON",
    openInLab: "Open in Lab",
    auditEvidence: "Audit Evidence",
    protocolControls: "Protocol Controls",
    copyJson: "Copy JSON",
    minLabel: "Min",
    maxLabel: "Max",
    latestLabel: "Latest",
    matrixTitle: "Connectivity, Reliability & Weekly Audit Matrix",
    matrixSubtitle: "Live edge discovery, RPC binding conformance, stability jitter, and automated weekly schema-drift verification.",
    scheduleBadge: "Weekly Mon 02:00 UTC · 6h Probes",
    weeklyAuditMd: "Weekly Audit .md",
    weeklyAuditJson: "Audit JSON",
    connectivityGroup: "Endpoint Connectivity & Wire Negotiation",
    reliabilityGroup: "Reliability, Stability & Schema Integrity",
    statusExecutable: "Executable Online",
    statusX402Gated: "x402 Payment Gated",
    statusAuthGated: "Auth Gated",
    statusCardOnly: "Discovery Card Only",
    statusDegraded: "Degraded",
    statusUnreachable: "Unreachable",
    cardHttpTls: "Card HTTP & TLS",
    tlsValid: "TLS Valid",
    tlsInvalid: "TLS Unverified",
    redirectHops: "Redirect Hops",
    rpcReachability: "RPC Reachability",
    rpcReachable: "Reachable",
    rpcNotExposed: "Not Exposed",
    protocolBinding: "Protocol Binding",
    negotiatedProtocol: "Negotiated A2A & Method",
    corsSupport: "CORS Support",
    corsAllowed: "Allowed",
    corsRestricted: "Restricted",
    corsPending: "Pending Probe",
    rollingReliability: "30d / Rolling Reliability",
    jitterLabel: "Latency Jitter",
    coldStartPenalty: "Cold-Start Penalty",
    weeklyChecks: "Weekly Audit Checks",
    schemaDriftLabel: "Schema Drift",
    schemaStable: "Stable",
    schemaDriftDetected: "Drift Detected",
    cardFingerprint: "Card Fingerprint (SHA-256)",
    fingerprintPending: "Awaiting live probe",
    humanDecisionTitle: "Human Decision Summary",
    aiRouterAdviceTitle: "AI Router Advice",
    copyHash: "Copy SHA-256",
  },
  zh: {
    runLiveBenchmark: "运行 6 阶段实时评测",
    liveRunsTitle: "实时实测基准记录（D1 遥测）",
    liveRunsSubtitle: "来自 Cloudflare D1 的该 Agent 真实 6 阶段边缘实测历史记录。",
    pillarPerformance: "性能",
    pillarFunctionality: "功能",
    pillarUsage: "使用",
    rawRunJson: "原始运行 JSON",
    openInLab: "在实验室打开",
    auditEvidence: "审计依据",
    protocolControls: "协议能力控制",
    copyJson: "复制 JSON",
    minLabel: "最低",
    maxLabel: "最高",
    latestLabel: "最新",
    matrixTitle: "联通性、可靠性与每周自动审计矩阵",
    matrixSubtitle: "涵盖实时边缘发现、RPC 协议绑定协商、稳定性抖动与每周自动 Schema 漂移核验。",
    scheduleBadge: "每周一 02:00 UTC · 每 6 小时巡检",
    weeklyAuditMd: "每周审计 .md",
    weeklyAuditJson: "审计 JSON",
    connectivityGroup: "端点联通性与协议协商",
    reliabilityGroup: "可靠性、稳定性与 Schema 完整性",
    statusExecutable: "在线可执行",
    statusX402Gated: "x402 支付门控",
    statusAuthGated: "鉴权门控",
    statusCardOnly: "仅发现卡片",
    statusDegraded: "性能降级",
    statusUnreachable: "不可达",
    cardHttpTls: "卡片 HTTP 与 TLS",
    tlsValid: "TLS 有效",
    tlsInvalid: "TLS 未验证",
    redirectHops: "重定向跳数",
    rpcReachability: "RPC 可达性",
    rpcReachable: "可达",
    rpcNotExposed: "未公开",
    protocolBinding: "协议绑定",
    negotiatedProtocol: "协商 A2A 版本与方法",
    corsSupport: "CORS 跨域支持",
    corsAllowed: "已允许",
    corsRestricted: "受限",
    corsPending: "待实测",
    rollingReliability: "30 天 / 滚动可靠性",
    jitterLabel: "延迟抖动",
    coldStartPenalty: "冷启动开销",
    weeklyChecks: "每周审计次数",
    schemaDriftLabel: "Schema 漂移检测",
    schemaStable: "稳定无变化",
    schemaDriftDetected: "检测到漂移",
    cardFingerprint: "卡片指纹 (SHA-256)",
    fingerprintPending: "等待实测生成",
    humanDecisionTitle: "人类选型决策摘要",
    aiRouterAdviceTitle: "AI 路由器调度建议",
    copyHash: "复制 SHA-256",
  },
  de: {
    runLiveBenchmark: "6-Stufen Live-Benchmark starten",
    liveRunsTitle: "Verifizierte Live-Benchmark-Läufe (D1-Telemetrie)",
    liveRunsSubtitle: "Echte 6-Stufen-Edge-Messungen für diesen Agenten aus Cloudflare D1.",
    pillarPerformance: "Leistung",
    pillarFunctionality: "Funktion",
    pillarUsage: "Nutzung",
    rawRunJson: "Roh-JSON",
    openInLab: "Im Labor öffnen",
    auditEvidence: "Prüfnachweise",
    protocolControls: "Protokollfunktionen",
    copyJson: "JSON kopieren",
    minLabel: "Min",
    maxLabel: "Max",
    latestLabel: "Aktuell",
    matrixTitle: "Konnektivitäts-, Zuverlässigkeits- & Wochenaudit-Matrix",
    matrixSubtitle: "Live-Edge-Discovery, RPC-Binding-Konformität, Stabilitäts-Jitter und wöchentliche Schema-Drift-Prüfung.",
    scheduleBadge: "Mo 02:00 UTC · 6h-Probes",
    weeklyAuditMd: "Wochenaudit .md",
    weeklyAuditJson: "Audit JSON",
    connectivityGroup: "Endpunkt-Konnektivität & Protokoll-Aushandlung",
    reliabilityGroup: "Zuverlässigkeit, Stabilität & Schema-Integrität",
    statusExecutable: "Online ausführbar",
    statusX402Gated: "x402-Zahlungspflichtig",
    statusAuthGated: "Authentifizierung erforderlich",
    statusCardOnly: "Nur Discovery-Karte",
    statusDegraded: "Eingeschränkt",
    statusUnreachable: "Unerreichbar",
    cardHttpTls: "Karten-HTTP & TLS",
    tlsValid: "TLS gültig",
    tlsInvalid: "TLS ungeprüft",
    redirectHops: "Weiterleitungen",
    rpcReachability: "RPC-Erreichbarkeit",
    rpcReachable: "Erreichbar",
    rpcNotExposed: "Nicht freigegeben",
    protocolBinding: "Protokoll-Binding",
    negotiatedProtocol: "A2A-Version & Methode",
    corsSupport: "CORS-Unterstützung",
    corsAllowed: "Erlaubt",
    corsRestricted: "Eingeschränkt",
    corsPending: "Ausstehend",
    rollingReliability: "30T / Laufende Zuverlässigkeit",
    jitterLabel: "Latenz-Jitter",
    coldStartPenalty: "Kaltstart-Zuschlag",
    weeklyChecks: "Wöchentliche Prüfungen",
    schemaDriftLabel: "Schema-Drift",
    schemaStable: "Stabil",
    schemaDriftDetected: "Drift erkannt",
    cardFingerprint: "Karten-Fingerabdruck (SHA-256)",
    fingerprintPending: "Wartet auf Live-Probe",
    humanDecisionTitle: "Entscheidungszusammenfassung",
    aiRouterAdviceTitle: "AI-Router-Empfehlung",
    copyHash: "SHA-256 kopieren",
  },
  fr: {
    runLiveBenchmark: "Lancer le benchmark live 6 étapes",
    liveRunsTitle: "Exécutions live vérifiées (Télémétrie D1)",
    liveRunsSubtitle: "Mesures réelles en 6 étapes persistées pour cet agent dans Cloudflare D1.",
    pillarPerformance: "Performance",
    pillarFunctionality: "Fonctionnalité",
    pillarUsage: "Usage",
    rawRunJson: "JSON brut",
    openInLab: "Ouvrir au labo",
    auditEvidence: "Preuves d'audit",
    protocolControls: "Contrôles protocole",
    copyJson: "Copier JSON",
    minLabel: "Min",
    maxLabel: "Max",
    latestLabel: "Dernier",
    matrixTitle: "Matrice de connectivité, fiabilité et audit hebdomadaire",
    matrixSubtitle: "Découverte edge en direct, conformité RPC, gigue de latence et détection hebdomadaire de dérive de schéma.",
    scheduleBadge: "Lun 02:00 UTC · Sondes 6h",
    weeklyAuditMd: "Audit hebdo .md",
    weeklyAuditJson: "Audit JSON",
    connectivityGroup: "Connectivité & négociation protocolaire",
    reliabilityGroup: "Fiabilité, stabilité & intégrité du schéma",
    statusExecutable: "Exécutable en ligne",
    statusX402Gated: "Paiement x402 requis",
    statusAuthGated: "Authentification requise",
    statusCardOnly: "Carte découverte uniquement",
    statusDegraded: "Dégradé",
    statusUnreachable: "Injoignable",
    cardHttpTls: "HTTP Carte & TLS",
    tlsValid: "TLS valide",
    tlsInvalid: "TLS non vérifié",
    redirectHops: "Redirections",
    rpcReachability: "Accessibilité RPC",
    rpcReachable: "Accessible",
    rpcNotExposed: "Non exposé",
    protocolBinding: "Liaison protocole",
    negotiatedProtocol: "Version A2A & méthode",
    corsSupport: "Support CORS",
    corsAllowed: "Autorisé",
    corsRestricted: "Restreint",
    corsPending: "En attente",
    rollingReliability: "Fiabilité 30j / glissante",
    jitterLabel: "Gigue de latence",
    coldStartPenalty: "Pénalité démarrage à froid",
    weeklyChecks: "Contrôles hebdomadaires",
    schemaDriftLabel: "Dérive de schéma",
    schemaStable: "Stable",
    schemaDriftDetected: "Dérive détectée",
    cardFingerprint: "Empreinte Carte (SHA-256)",
    fingerprintPending: "En attente de sonde",
    humanDecisionTitle: "Synthèse décisionnelle",
    aiRouterAdviceTitle: "Conseil routeur IA",
    copyHash: "Copier SHA-256",
  },
  ja: {
    runLiveBenchmark: "6段階ライブ評価を実行",
    liveRunsTitle: "ライブ検証済ベンチマーク履歴（D1 テレメトリ）",
    liveRunsSubtitle: "Cloudflare D1 に保存されたこのエージェントの6段階実測履歴です。",
    pillarPerformance: "性能",
    pillarFunctionality: "機能",
    pillarUsage: "実用",
    rawRunJson: "生 JSON",
    openInLab: "ラボで開く",
    auditEvidence: "監査エビデンス",
    protocolControls: "プロトコル制御",
    copyJson: "JSON コピー",
    minLabel: "最小",
    maxLabel: "最大",
    latestLabel: "最新",
    matrixTitle: "接続性・信頼性・週次自動監査マトリクス",
    matrixSubtitle: "ライブエッジ検出、RPC バインディング準拠性、ジッター計測、週次自動スキーマ変動検知の結果です。",
    scheduleBadge: "毎週月曜 02:00 UTC · 6時間計測",
    weeklyAuditMd: "週次監査 .md",
    weeklyAuditJson: "監査 JSON",
    connectivityGroup: "エンドポイント接続性とプロトコル交渉",
    reliabilityGroup: "信頼性・安定性・スキーマ整合性",
    statusExecutable: "オンライン実行可能",
    statusX402Gated: "x402 決済ゲート",
    statusAuthGated: "認証ゲート",
    statusCardOnly: "ディスカバリカード専用",
    statusDegraded: "性能低下",
    statusUnreachable: "到達不可",
    cardHttpTls: "カード HTTP & TLS",
    tlsValid: "TLS 有効",
    tlsInvalid: "TLS 未検証",
    redirectHops: "リダイレクト数",
    rpcReachability: "RPC 到達性",
    rpcReachable: "到達可能",
    rpcNotExposed: "非公開",
    protocolBinding: "プロトコルバインディング",
    negotiatedProtocol: "交渉 A2A バージョン / メソッド",
    corsSupport: "CORS 対応",
    corsAllowed: "許可",
    corsRestricted: "制限あり",
    corsPending: "実測待ち",
    rollingReliability: "30日 / ローリング信頼性",
    jitterLabel: "遅延ジッター",
    coldStartPenalty: "コールドスタート遅延",
    weeklyChecks: "週次監査回数",
    schemaDriftLabel: "スキーマ変動検知",
    schemaStable: "安定",
    schemaDriftDetected: "変動を検知",
    cardFingerprint: "カード指紋 (SHA-256)",
    fingerprintPending: "ライブ計測待ち",
    humanDecisionTitle: "導入判断サマリー",
    aiRouterAdviceTitle: "AI ルーター推奨指針",
    copyHash: "SHA-256 コピー",
  },
  ko: {
    runLiveBenchmark: "6단계 라이브 벤치마크 실행",
    liveRunsTitle: "실시간 검증 벤치마크 기록 (D1 텔레메트리)",
    liveRunsSubtitle: "Cloudflare D1에 저장된 이 에이전트의 실제 6단계 엣지 실측 기록입니다.",
    pillarPerformance: "성능",
    pillarFunctionality: "기능",
    pillarUsage: "사용성",
    rawRunJson: "원본 JSON",
    openInLab: "랩에서 열기",
    auditEvidence: "감사 근거",
    protocolControls: "프로토콜 제어",
    copyJson: "JSON 복사",
    minLabel: "최소",
    maxLabel: "최대",
    latestLabel: "최신",
    matrixTitle: "연결성·신뢰성 및 주간 자동 감사 매트릭스",
    matrixSubtitle: "실시간 엣지 탐색, RPC 바인딩 준수, 지연 지터 및 주간 자동 스키마 변동 점검 결과입니다.",
    scheduleBadge: "매주 월 02:00 UTC · 6시간 프로브",
    weeklyAuditMd: "주간 감사 .md",
    weeklyAuditJson: "감사 JSON",
    connectivityGroup: "엔드포인트 연결성 및 프로토콜 협상",
    reliabilityGroup: "신뢰성·안정성 및 스키마 무결성",
    statusExecutable: "온라인 실행 가능",
    statusX402Gated: "x402 결제 게이트",
    statusAuthGated: "인증 게이트",
    statusCardOnly: "디스커버리 카드 전용",
    statusDegraded: "성능 저하",
    statusUnreachable: "연결 불가",
    cardHttpTls: "카드 HTTP & TLS",
    tlsValid: "TLS 유효",
    tlsInvalid: "TLS 미검증",
    redirectHops: "리디렉션 홉",
    rpcReachability: "RPC 도달성",
    rpcReachable: "도달 가능",
    rpcNotExposed: "비공개",
    protocolBinding: "프로토콜 바인딩",
    negotiatedProtocol: "협상된 A2A 버전 및 메서드",
    corsSupport: "CORS 지원",
    corsAllowed: "허용됨",
    corsRestricted: "제한됨",
    corsPending: "측정 대기",
    rollingReliability: "30일 / 롤링 신뢰성",
    jitterLabel: "지연 지터",
    coldStartPenalty: "콜드 스타트 페널티",
    weeklyChecks: "주간 감사 횟수",
    schemaDriftLabel: "스키마 변동 감지",
    schemaStable: "안정",
    schemaDriftDetected: "변동 감지됨",
    cardFingerprint: "카드 지문 (SHA-256)",
    fingerprintPending: "실측 대기 중",
    humanDecisionTitle: "의사결정 요약",
    aiRouterAdviceTitle: "AI 라우터 조언",
    copyHash: "SHA-256 복사",
  },
  pt: {
    runLiveBenchmark: "Executar Benchmark ao Vivo 6 Etapas",
    liveRunsTitle: "Execuções ao Vivo Verificadas (Telemetria D1)",
    liveRunsSubtitle: "Sondagens reais em 6 etapas persistidas para este agente no Cloudflare D1.",
    pillarPerformance: "Desempenho",
    pillarFunctionality: "Funcionalidade",
    pillarUsage: "Uso",
    rawRunJson: "JSON Bruto",
    openInLab: "Abrir no Lab",
    auditEvidence: "Evidências de Auditoria",
    protocolControls: "Controles de Protocolo",
    copyJson: "Copiar JSON",
    minLabel: "Mín",
    maxLabel: "Máx",
    latestLabel: "Recente",
    matrixTitle: "Matriz de Conectividade, Confiabilidade e Auditoria Semanal",
    matrixSubtitle: "Descoberta em borda ao vivo, conformidade RPC, jitter de estabilidade e verificação semanal de desvio de schema.",
    scheduleBadge: "Seg 02:00 UTC · Sondas 6h",
    weeklyAuditMd: "Auditoria Semanal .md",
    weeklyAuditJson: "Auditoria JSON",
    connectivityGroup: "Conectividade do Endpoint e Negociação",
    reliabilityGroup: "Confiabilidade, Estabilidade e Integridade do Schema",
    statusExecutable: "Executável Online",
    statusX402Gated: "Portão de Pagamento x402",
    statusAuthGated: "Portão de Autenticação",
    statusCardOnly: "Somente Cartão de Descoberta",
    statusDegraded: "Degradado",
    statusUnreachable: "Inacessível",
    cardHttpTls: "HTTP do Cartão e TLS",
    tlsValid: "TLS válido",
    tlsInvalid: "TLS não verificado",
    redirectHops: "Saltos de Redirecionamento",
    rpcReachability: "Alcance RPC",
    rpcReachable: "Acessível",
    rpcNotExposed: "Não exposto",
    protocolBinding: "Binding de Protocolo",
    negotiatedProtocol: "A2A Negociado e Método",
    corsSupport: "Suporte CORS",
    corsAllowed: "Permitido",
    corsRestricted: "Restrito",
    corsPending: "Sonda pendente",
    rollingReliability: "Confiabilidade 30d / Contínua",
    jitterLabel: "Jitter de Latência",
    coldStartPenalty: "Penalidade Cold-Start",
    weeklyChecks: "Verificações Semanais",
    schemaDriftLabel: "Desvio de Schema",
    schemaStable: "Estável",
    schemaDriftDetected: "Desvio detectado",
    cardFingerprint: "Impressão Digital (SHA-256)",
    fingerprintPending: "Aguardando sonda ao vivo",
    humanDecisionTitle: "Resumo de Decisão Humana",
    aiRouterAdviceTitle: "Orientação para Roteador de IA",
    copyHash: "Copiar SHA-256",
  },
  ar: {
    runLiveBenchmark: "تشغيل القياس المباشر (6 مراحل)",
    liveRunsTitle: "عمليات القياس المباشرة الموثّقة (قياسات D1)",
    liveRunsSubtitle: "اختبارات حافة حقيقية من 6 مراحل محفوظة لهذا الوكيل في Cloudflare D1.",
    pillarPerformance: "الأداء",
    pillarFunctionality: "الوظائف",
    pillarUsage: "الاستخدام",
    rawRunJson: "JSON الخام",
    openInLab: "فتح في المختبر",
    auditEvidence: "أدلة التدقيق",
    protocolControls: "ضوابط البروتوكول",
    copyJson: "نسخ JSON",
    minLabel: "الأدنى",
    maxLabel: "الأقصى",
    latestLabel: "الأحدث",
    matrixTitle: "مصفوفة الاتصال والموثوقية والتدقيق الأسبوعي",
    matrixSubtitle: "اكتشاف مباشر من الحافة، مطابقة ربط RPC، تذبذب الاستقرار، وفحص تلقائي أسبوعي لتغيّرات المخطط.",
    scheduleBadge: "الإثنين 02:00 UTC · فحص كل 6 ساعات",
    weeklyAuditMd: "التدقيق الأسبوعي .md",
    weeklyAuditJson: "تدقيق JSON",
    connectivityGroup: "اتصال نقطة النهاية والتفاوض البروتوكولي",
    reliabilityGroup: "الموثوقية والاستقرار وسلامة المخطط",
    statusExecutable: "قابل للتنفيذ مباشرة",
    statusX402Gated: "بوابة دفع x402",
    statusAuthGated: "بوابة مصادقة",
    statusCardOnly: "بطاقة اكتشاف فقط",
    statusDegraded: "أداء متدهور",
    statusUnreachable: "غير قابل للوصول",
    cardHttpTls: "حالة HTTP للبطاقة و TLS",
    tlsValid: "TLS صالح",
    tlsInvalid: "TLS غير متحقق",
    redirectHops: "قفزات إعادة التوجيه",
    rpcReachability: "إمكانية الوصول إلى RPC",
    rpcReachable: "قابل للوصول",
    rpcNotExposed: "غير متاح للعامة",
    protocolBinding: "ربط البروتوكول",
    negotiatedProtocol: "إصدار A2A والطريقة المتفاوض عليها",
    corsSupport: "دعم CORS",
    corsAllowed: "مسموح",
    corsRestricted: "مقيّد",
    corsPending: "بانتظار الفحص",
    rollingReliability: "الموثوقية المتجددة / 30 يوماً",
    jitterLabel: "تذبذب زمن الاستجابة",
    coldStartPenalty: "تكلفة البدء البارد",
    weeklyChecks: "فحوصات التدقيق الأسبوعية",
    schemaDriftLabel: "اكتشاف تغيّر المخطط",
    schemaStable: "مستقر",
    schemaDriftDetected: "تم اكتشاف تغيّر",
    cardFingerprint: "بصمة البطاقة (SHA-256)",
    fingerprintPending: "بانتظار فحص مباشر",
    humanDecisionTitle: "ملخص قرار الاختيار البشري",
    aiRouterAdviceTitle: "توجيه موجّه الذكاء الاصطناعي",
    copyHash: "نسخ SHA-256",
  },
};

function getConnectivityStatusStyle(status: ConnectivityStatus): {
  pill: string;
  dot: string;
} {
  switch (status) {
    case "online_executable":
      return {
        pill: "bg-[var(--pass-bg)] text-[var(--pass-fg)]",
        dot: "bg-[var(--pass-dot)]",
      };
    case "online_x402_gated":
      return {
        pill: "bg-[var(--brand-yellow-soft)] text-[var(--text-primary)] border border-[var(--brand-yellow)]/50",
        dot: "bg-[#D4A800] dark:bg-[var(--brand-yellow)]",
      };
    case "online_auth_gated":
    case "degraded":
      return {
        pill: "bg-[var(--warn-bg)] text-[var(--warn-fg)]",
        dot: "bg-[var(--warn-fg)]",
      };
    case "unreachable":
      return {
        pill: "bg-[var(--fail-bg)] text-[var(--fail-fg)]",
        dot: "bg-[var(--fail-fg)]",
      };
    case "card_only_discovery":
    default:
      return {
        pill: "bg-[var(--bg-subtle)] text-[var(--text-secondary)] border border-[var(--border-hairline)]",
        dot: "bg-[var(--text-tertiary)]",
      };
  }
}

function getConnectivityStatusLabel(
  status: ConnectivityStatus,
  extra: ReportExtraLabels
): string {
  switch (status) {
    case "online_executable":
      return extra.statusExecutable;
    case "online_x402_gated":
      return extra.statusX402Gated;
    case "online_auth_gated":
      return extra.statusAuthGated;
    case "degraded":
      return extra.statusDegraded;
    case "unreachable":
      return extra.statusUnreachable;
    case "card_only_discovery":
    default:
      return extra.statusCardOnly;
  }
}

function formatTruncatedSha256(hash: string): string {
  const clean = hash.trim();
  if (!clean) return "";
  if (clean.length <= 18) return clean;
  return `${clean.slice(0, 10)}…${clean.slice(-8)}`;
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
    const extras = [
      agent.supportsStreaming ? "SSE streaming" : null,
      agent.payment.supportsX402 ? "x402 payment-aware" : null,
      agent.payment.supportsAP2 ? "AP2 mandate-ready" : null,
    ].filter(Boolean);
    return {
      suitability: "production_ready",
      humanSummary: `${agent.name} is live and executable over A2A v${protocolVersion} (${binding}), answering in P50 ${p50}ms / P95 ${p95}ms with ${reliabilityPct.toFixed(2)}% reliability${extras.length ? ` (${extras.join(", ")})` : ""}.`,
      aiRouterAdvice: `ROUTE_OK: Direct invocation supported via ${binding} (A2A v${protocolVersion}). Expect ~${p95}ms P95 latency.${agent.payment.supportsX402 ? " Budget x402 settlement for metered skills." : ""}`,
    };
  }
  if (status === "online_x402_gated") {
    return {
      suitability: "payment_gated",
      humanSummary: `${agent.name} is live and enforces HTTP 402 (x402) machine micropayments before executing tasks (P95 ${p95}ms).`,
      aiRouterAdvice: `ROUTE_WITH_X402: Attach PAYMENT-SIGNATURE${agent.payment.supportsAP2 ? " and X-AP2-Mandate spend cap" : ""} after inspecting HTTP 402 PAYMENT-REQUIRED terms.`,
    };
  }
  if (status === "online_auth_gated") {
    return {
      suitability: "auth_required",
      humanSummary: `${agent.name} publishes a valid live Agent Card and enforces authentication (${agent.authSchemes.join(", ") || "Bearer / OAuth 2.0"}) on task execution (P95 ${p95}ms).`,
      aiRouterAdvice: `ROUTE_WITH_CREDENTIAL: Provision credentials per card securitySchemes (${agent.authSchemes.join(", ") || "Bearer"}) before invoking ${binding} RPC.`,
    };
  }
  if (status === "card_only_discovery") {
    return {
      suitability: "discovery_only",
      humanSummary: `${agent.name} exposes a verified Agent Card for capability and documentation discovery, without a publicly executable anonymous A2A task endpoint.`,
      aiRouterAdvice: `DISCOVERY_ONLY: Parse declared skills (${agent.skills.length}) and linked service endpoints from the Agent Card; do not route anonymous A2A SendMessage tasks.`,
    };
  }
  return {
    suitability: "unverified",
    humanSummary: `${agent.name} showed degraded or unreachable connectivity during the latest automated edge probe.`,
    aiRouterAdvice: `AVOID_OR_FALLBACK: Endpoint degraded or unreachable; route to an L2 online_executable alternative in the ${agent.category} domain.`,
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

type TrendMetric = "latency" | "uptime";
type PillarKey = keyof RubricScores;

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
 * Keys: primary ink Medium; Strings: muted emerald; Numbers/Booleans: muted amber; Punctuation: tertiary gray.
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
        const keyPart = token.slice(0, colonIdx);
        const colonPart = token.slice(colonIdx);
        nodes.push(
          <span key={`k-${keyIdx++}`} className="text-[var(--text-primary)] font-medium">
            {keyPart}
          </span>
        );
        nodes.push(
          <span key={`c-${keyIdx++}`} className="text-[var(--text-tertiary)]">
            {colonPart}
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

function InlineFallbackBadge({ grade, score }: { grade: Grade; score: number }) {
  const rightText = `${grade} ${score.toFixed(1)}`;
  const rightBg = score >= 89 ? "#FFD100" : score >= 77 ? "#1D1D1F" : "#B45309";
  const rightFg = score >= 89 ? "#111111" : "#FFFFFF";
  const leftW = 76;
  const rightW = Math.max(66, Math.round(rightText.length * 7.6 + 18));
  const totalW = leftW + rightW;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={totalW}
      height={24}
      viewBox={`0 0 ${totalW} 24`}
      role="img"
      aria-label={`A2ABench ${rightText}`}
      className="h-[24px] w-auto"
    >
      <clipPath id="report-badge-clip">
        <rect width={totalW} height={24} rx={5} fill="#ffffff" />
      </clipPath>
      <g clipPath="url(#report-badge-clip)">
        <rect width={leftW} height={24} fill="#111111" />
        <rect x={leftW} width={rightW} height={24} fill={rightBg} />
      </g>
      <rect
        x={0.5}
        y={0.5}
        width={totalW - 1}
        height={23}
        rx={4.5}
        fill="none"
        stroke="#111111"
        strokeOpacity={0.14}
      />
      <g
        textAnchor="middle"
        fontFamily="-apple-system, BlinkMacSystemFont, SF Pro Text, sans-serif"
        fontSize={11}
        fontWeight={600}
      >
        <text x={leftW / 2} y={16} fill="#FFD100">
          A2ABench
        </text>
        <text x={leftW + rightW / 2} y={16} fill={rightFg}>
          {rightText}
        </text>
      </g>
    </svg>
  );
}

export default function AgentReportView({
  locale,
  messages,
  agent,
  peerSlugs,
}: AgentReportViewProps) {
  const extra = REPORT_EXTRA[locale] ?? REPORT_EXTRA.en;

  const [trendMetric, setTrendMetric] = useState<TrendMetric>("latency");
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const [expandedPillar, setExpandedPillar] = useState<PillarKey | null>("protocol");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [badgeImgError, setBadgeImgError] = useState(false);
  const [liveAgent, setLiveAgent] = useState<A2AAgentRecord>(agent);
  const [liveRuns, setLiveRuns] = useState<AgentD1RunItem[]>([]);

  const compareIds = peerSlugs[0] ? `${liveAgent.slug},${peerSlugs[0]}` : liveAgent.slug;
  const compareHref = localizePath(locale, `/compare?ids=${encodeURIComponent(compareIds)}`);
  const liveBenchmarkHref = localizePath(
    locale,
    `/inspector?url=${encodeURIComponent(liveAgent.cardUrl)}&mode=benchmark`
  );
  const leaderboardHref = localizePath(locale, "/");
  const badgeMarkdown = `[![A2ABench Score](${SITE_URL}/badge/${liveAgent.slug}.svg)](${SITE_URL}/${locale}/agents/${liveAgent.slug})`;

  // Dynamically hydrate D1-overlaid agent telemetry + persisted live benchmark runs
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [runsResult, agentResult] = await Promise.allSettled([
        fetch(`/api/v1/benchmark/runs?slug=${encodeURIComponent(agent.slug)}&limit=5`, {
          headers: { Accept: "application/json" },
        }),
        fetch(`/api/v1/agents/${encodeURIComponent(agent.slug)}.json`, {
          headers: { Accept: "application/json" },
        }),
      ]);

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
        : liveAgent.transports.some((t) => /http\+json/i.test(t))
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
    const roundsPassed = rel?.roundsPassed ?? null;
    const roundsTotal = rel?.roundsTotal ?? null;
    const jitterMs = rel?.jitterMs ?? Math.max(0, Math.round(liveAgent.p95Ms - liveAgent.p50Ms));
    const coldStartPenaltyMs = rel?.coldStartPenaltyMs ?? null;
    const weeklyChecksCount =
      rel?.weeklyChecksCount ?? Math.max(liveRuns.length, liveAgent.history30d.length, 1);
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
      roundsPassed,
      roundsTotal,
      jitterMs,
      coldStartPenaltyMs,
      weeklyChecksCount,
      schemaDriftDetected,
      lastCheckedAt,
      cardSha256,
      guidance,
    };
  }, [liveAgent, liveRuns]);

  const copyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    } catch {
      // Fallback for restricted clipboard contexts
      const el = document.createElement("textarea");
      el.value = text;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((curr) => (curr === key ? null : curr));
      }, 1800);
    }
  };

  const handleOpenApiDrawer = () => {
    window.dispatchEvent(
      new CustomEvent("a2abench:open-api-drawer", {
        detail: { slug: agent.slug },
      })
    );
  };

  const paymentSummaryTokens = useMemo(() => {
    const tokens: string[] = [];
    if (agent.payment.supportsX402) tokens.push("x402");
    if (agent.payment.supportsAP2) tokens.push("AP2");
    if (tokens.length === 0) {
      tokens.push(
        agent.payment.pricingModel === "free"
          ? messages.report.freePricing
          : messages.report.enterprisePricing
      );
    }
    return tokens.join(" · ");
  }, [agent.payment, messages.report.enterprisePricing, messages.report.freePricing]);

  // 30-day trend SVG geometry (single-axis, clean Swiss precision)
  const chartData = useMemo(() => {
    const points =
      agent.history30d.length > 0
        ? agent.history30d
        : [{ date: agent.lastProbedAt.slice(0, 10), p95Ms: agent.p95Ms, uptimePct: agent.uptime30d }];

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
      const floor = rawMin >= 99.5 ? 99.4 : rawMin >= 98 ? Math.floor(rawMin - 0.5) : Math.max(90, Math.floor(rawMin - 1));
      yMin = Math.min(floor, 99.8);
    }

    const svgW = 520;
    const svgH = 216;
    const padStart = 54;
    const padEnd = 20;
    const padTop = 18;
    const padBottom = 34;
    const plotW = svgW - padStart - padEnd;
    const plotH = svgH - padTop - padBottom;

    const coords = points.map((pt, idx) => {
      const val = trendMetric === "latency" ? pt.p95Ms : pt.uptimePct;
      const ratioX = points.length === 1 ? 0.5 : idx / (points.length - 1);
      const ratioY = (val - yMin) / Math.max(0.0001, yMax - yMin);
      const x = padStart + ratioX * plotW;
      const y = padTop + plotH - Math.max(0, Math.min(1, ratioY)) * plotH;
      return {
        x,
        y,
        val,
        date: pt.date,
        p95Ms: pt.p95Ms,
        uptimePct: pt.uptimePct,
      };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? "M" : "L"} ${c.x.toFixed(1)} ${c.y.toFixed(1)}`)
      .join(" ");

    const areaPath =
      coords.length > 0
        ? `${linePath} L ${coords[coords.length - 1].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} L ${coords[0].x.toFixed(1)} ${(padTop + plotH).toFixed(1)} Z`
        : "";

    const ticks = [0, 1, 2, 3].map((step) => {
      const t = step / 3;
      const value = yMax - t * (yMax - yMin);
      const y = padTop + t * plotH;
      const label =
        trendMetric === "latency" ? `${Math.round(value)}ms` : `${value.toFixed(2)}%`;
      return { y, label };
    });

    return {
      svgW,
      svgH,
      padStart,
      padEnd,
      padTop,
      plotW,
      plotH,
      coords,
      linePath,
      areaPath,
      ticks,
      minVal: rawMin,
      maxVal: rawMax,
      latestVal: values[values.length - 1],
    };
  }, [agent.history30d, agent.lastProbedAt, agent.p95Ms, agent.uptime30d, trendMetric]);

  const pillars = useMemo(
    (): Array<{
      key: PillarKey;
      label: string;
      score: number;
      weightPct: number;
      contribution: number;
      evidence: string[];
      note: string;
    }> => {
      const latencyMin =
        agent.history30d.length > 0
          ? Math.min(...agent.history30d.map((h) => h.p95Ms))
          : agent.p95Ms;
      const latencyMax =
        agent.history30d.length > 0
          ? Math.max(...agent.history30d.map((h) => h.p95Ms))
          : agent.p95Ms;

      return [
        {
          key: "protocol",
          label: messages.report.kpiProtocol,
          score: agent.scores.protocol,
          weightPct: Math.round(RUBRIC_WEIGHTS.protocol * 100),
          contribution: Math.round(agent.scores.protocol * RUBRIC_WEIGHTS.protocol * 10) / 10,
          evidence: [
            `A2A v${agent.protocolVersion} · Transports: ${agent.transports.join(", ")}`,
            `Streaming SSE: ${agent.supportsStreaming ? "Supported" : "Not declared"} · Push Notifications: ${agent.supportsPush ? "Supported" : "Not declared"}`,
            `Canonical Agent Card: ${agent.cardUrl}`,
          ],
          note: agent.benchmarkNotes,
        },
        {
          key: "utility",
          label: messages.report.kpiUtility,
          score: agent.scores.utility,
          weightPct: Math.round(RUBRIC_WEIGHTS.utility * 100),
          contribution: Math.round(agent.scores.utility * RUBRIC_WEIGHTS.utility * 10) / 10,
          evidence: [
            `${agent.skills.length} structured A2A skill(s): ${agent.skills.map((s) => s.id).join(", ") || "None"}`,
            `Primary Domain: ${messages.categories[agent.category]} · Tags: ${agent.tags.slice(0, 5).join(", ")}`,
          ],
          note: agent.summary,
        },
        {
          key: "latency",
          label: messages.report.kpiLatency,
          score: agent.scores.latency,
          weightPct: Math.round(RUBRIC_WEIGHTS.latency * 100),
          contribution: Math.round(agent.scores.latency * RUBRIC_WEIGHTS.latency * 10) / 10,
          evidence: [
            `P50 ${agent.p50Ms}ms · P95 ${agent.p95Ms}ms · P99 ${agent.p99Ms}ms`,
            `30-day observed P95 range: ${latencyMin}ms – ${latencyMax}ms`,
          ],
          note: "Measured from Cloudflare global edge probes against the declared JSON-RPC 2.0 endpoint.",
        },
        {
          key: "reliability",
          label: messages.report.kpiUptime,
          score: agent.scores.reliability,
          weightPct: Math.round(RUBRIC_WEIGHTS.reliability * 100),
          contribution: Math.round(agent.scores.reliability * RUBRIC_WEIGHTS.reliability * 10) / 10,
          evidence: [
            `30d Uptime: ${agent.uptime30d.toFixed(2)}% · Verification Tier: ${agent.verificationTier}`,
            `Data Source: ${agent.dataSource.replace(/_/g, " ")} · Last Probed: ${formatUtcTimestamp(agent.lastProbedAt)}`,
          ],
          note: "Continuous non-destructive health checks tracking HTTP 2xx consistency and valid JSON-RPC responses.",
        },
        {
          key: "security",
          label: messages.report.kpiSecurity,
          score: agent.scores.security,
          weightPct: Math.round(RUBRIC_WEIGHTS.security * 100),
          contribution: Math.round(agent.scores.security * RUBRIC_WEIGHTS.security * 10) / 10,
          evidence: [
            `Auth Schemes: ${agent.authSchemes.length > 0 ? agent.authSchemes.join(", ") : "None declared"}`,
            `Authenticated Extended Card Isolation: ${agent.supportsExtendedCard ? "Enabled" : "Not enabled"}`,
            `HTTPS / TLS Endpoint: ${agent.endpointUrl.startsWith("https://") ? "Verified HTTPS" : "Unverified"}`,
          ],
          note: "Audits TLS posture, explicit securitySchemes declarations, and privileged extended card gating.",
        },
        {
          key: "payment",
          label: messages.report.kpiPayment,
          score: agent.scores.payment,
          weightPct: Math.round(RUBRIC_WEIGHTS.payment * 100),
          contribution: Math.round(agent.scores.payment * RUBRIC_WEIGHTS.payment * 10) / 10,
          evidence: [
            `x402 HTTP 402: ${agent.payment.supportsX402 ? "Supported" : "No"} · AP2 Spend Mandates: ${agent.payment.supportsAP2 ? "Supported" : "No"}`,
            `Settlement Rails: ${agent.payment.settlementRails.length > 0 ? agent.payment.settlementRails.join(", ") : "None"}`,
            `AP2 Budget Caps: ${agent.payment.mandateCapsSupported ? "Enforced" : "Not declared"} · Idempotent Refunds: ${agent.payment.refundIdempotent ? "Verified" : "Not declared"}`,
          ],
          note:
            agent.payment.pricePerTaskUsd !== null
              ? `Published transparent task unit price: $${agent.payment.pricePerTaskUsd} USD per task.`
              : `Pricing model: ${agent.payment.pricingModel}.`,
        },
      ];
    },
    [agent, messages.categories, messages.report]
  );

  const highlightedJson = useMemo(() => renderHighlightedJson(agent.sampleCard), [agent.sampleCard]);

  const activePoint =
    hoveredIndex !== null && chartData.coords[hoveredIndex]
      ? chartData.coords[hoveredIndex]
      : chartData.coords[chartData.coords.length - 1];

  return (
    <div className="space-y-12 sm:space-y-14">
      {/* Top Breadcrumb & Freshness */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <a
          href={leaderboardHref}
          className="inline-flex items-center gap-2 text-[14px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
        >
          <ArrowLeft className="w-4 h-4 rtl:rotate-180" />
          <span>{messages.report.backToLeaderboard}</span>
        </a>
        <div className="text-[13px] font-normal text-[var(--text-tertiary)] flex items-center gap-2">
          <span>{messages.report.lastProbed}</span>
          <span className="font-extralight text-[var(--border-strong)]">/</span>
          <span dir="ltr" className="num-tabular ltr-isolate">
            {formatUtcTimestamp(agent.lastProbedAt)}
          </span>
        </div>
      </div>

      {/* 1. Decision Header Card */}
      <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-7">
          {/* Start side */}
          <div className="min-w-0 flex-1 space-y-4">
            {/* Quiet Verification & Metadata Line (Zero Pill Soup) */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[13px]">
              <span className="inline-flex items-center gap-2">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    agent.verificationTier === "L2"
                      ? "bg-[var(--pass-dot)]"
                      : "bg-[var(--text-tertiary)]"
                  }`}
                />
                <span
                  className={
                    agent.verificationTier === "L2"
                      ? "font-medium text-[var(--text-secondary)]"
                      : "font-normal text-[var(--text-tertiary)]"
                  }
                >
                  {messages.tiers[agent.verificationTier]}
                </span>
              </span>
              <span className="font-extralight text-[var(--text-tertiary)]">/</span>
              <span className="font-normal text-[var(--text-secondary)]">
                {messages.categories[agent.category]}
              </span>
              <span className="font-extralight text-[var(--text-tertiary)]">/</span>
              <span dir="ltr" className="font-mono text-[12.5px] text-[var(--text-secondary)] ltr-isolate">
                A2A v{agent.protocolVersion}
              </span>
              <span className="font-extralight text-[var(--text-tertiary)]">/</span>
              <span dir="ltr" className="font-medium text-[var(--text-secondary)] ltr-isolate">
                {paymentSummaryTokens}
              </span>
            </div>

            {/* Agent Name & Provider */}
            <div className="space-y-1.5">
              <h1 className="text-[26px] sm:text-[28px] font-semibold tracking-[-0.025em] leading-[1.22] text-[var(--text-primary)]">
                {agent.name}
              </h1>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px]">
                <a
                  href={agent.providerUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <span>{agent.provider}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                </a>
                <span className="font-extralight text-[var(--text-tertiary)]">|</span>
                <span dir="ltr" className="text-[var(--text-tertiary)] font-normal ltr-isolate">
                  {agent.slug}
                </span>
              </div>
            </div>

            <p className="text-[15px] leading-[1.72] font-normal text-[var(--text-body)] max-w-2xl">
              {agent.summary}
            </p>

            {/* Copyable Monospace Agent Card URL (Zero Overlap) */}
            <div className="pt-1">
              <div className="inline-flex max-w-full items-center gap-3 ps-3.5 pe-2 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <span
                  dir="ltr"
                  className="text-[13px] font-mono text-[var(--text-secondary)] truncate ltr-isolate"
                  title={agent.cardUrl}
                >
                  {agent.cardUrl}
                </span>
                <button
                  type="button"
                  onClick={() => copyText("cardUrl", agent.cardUrl)}
                  className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12.5px] font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                >
                  {copiedKey === "cardUrl" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                      <span>{messages.table.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      <span>{messages.table.copyCard}</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          </div>

          {/* End side: Composite Score + Actions */}
          <div className="flex flex-col items-start lg:items-end justify-between gap-6 shrink-0 lg:min-w-[300px]">
            <div dir="ltr" className="flex items-baseline gap-3 ltr-isolate">
              <div className="flex items-baseline">
                <span className="text-[40px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                  {agent.compositeScore.toFixed(1)}
                </span>
                <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                  /100
                </span>
              </div>
              <span
                dir="ltr"
                className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[13px] font-semibold num-tabular ltr-isolate ${getGradeBadgeClasses(
                  agent.grade
                )}`}
              >
                {agent.grade}
              </span>
            </div>

            <div className="flex flex-wrap items-center lg:justify-end gap-2.5">
              <a
                href={compareHref}
                className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px]"
              >
                <GitCompareArrows className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>+ {messages.nav.compare}</span>
              </a>
              <a
                href={liveBenchmarkHref}
                className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px]"
              >
                <Activity className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>{extra.runLiveBenchmark}</span>
              </a>
              <button
                type="button"
                onClick={handleOpenApiDrawer}
                className="btn-brand inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-[13.5px] cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" />
                <span>Agent API / x402</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* 2. 5-Card Generous KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-5 gap-5">
        {/* Protocol */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiProtocol}
          </span>
          <div>
            <div dir="ltr" className="flex items-baseline ltr-isolate">
              <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                {agent.scores.protocol.toFixed(0)}
              </span>
              <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                /100
              </span>
            </div>
            <p dir="ltr" className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)] truncate ltr-isolate">
              {agent.transports.join(" · ")}
            </p>
          </div>
        </div>

        {/* Task Utility */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiUtility}
          </span>
          <div>
            <div dir="ltr" className="flex items-baseline ltr-isolate">
              <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                {agent.scores.utility.toFixed(0)}
              </span>
              <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                /100
              </span>
            </div>
            <p className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)]">
              <span dir="ltr" className="num-tabular ltr-isolate">
                {agent.skills.length}
              </span>{" "}
              {messages.report.skillsTitle}
            </p>
          </div>
        </div>

        {/* P95 Latency */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiLatency}
          </span>
          <div>
            <div dir="ltr" className="flex items-baseline ltr-isolate">
              <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                {agent.p95Ms}
              </span>
              <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)]">
                ms
              </span>
            </div>
            <p dir="ltr" className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)] num-tabular ltr-isolate">
              P50 {agent.p50Ms}ms · P99 {agent.p99Ms}ms
            </p>
          </div>
        </div>

        {/* 30d Uptime */}
        <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiUptime}
          </span>
          <div>
            <div dir="ltr" className="flex items-baseline ltr-isolate">
              <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                {agent.uptime30d.toFixed(2)}
              </span>
              <span className="ms-0.5 text-[14px] font-extralight text-[var(--text-tertiary)]">
                %
              </span>
            </div>
            <p className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)]">
              {messages.report.kpiSecurity}:{" "}
              <span dir="ltr" className="num-tabular ltr-isolate">
                {agent.scores.security}
                <span className="font-extralight">/100</span>
              </span>
            </p>
          </div>
        </div>

        {/* A2A Payment */}
        <div className="col-span-2 lg:col-span-1 p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-4">
          <span className="text-[13px] font-medium text-[var(--text-secondary)]">
            {messages.report.kpiPayment}
          </span>
          <div>
            {agent.payment.pricePerTaskUsd !== null ? (
              <div dir="ltr" className="flex items-baseline ltr-isolate">
                <span className="text-[32px] sm:text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                  ${agent.payment.pricePerTaskUsd}
                </span>
                <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)]">
                  /task
                </span>
              </div>
            ) : (
              <div className="flex items-baseline">
                <span className="text-[28px] sm:text-[32px] leading-none font-light tracking-[-0.02em] text-[var(--text-primary)]">
                  {agent.payment.pricingModel === "free"
                    ? messages.report.freePricing
                    : messages.report.enterprisePricing}
                </span>
              </div>
            )}
            <p dir="ltr" className="mt-2.5 text-[12.5px] font-normal text-[var(--text-tertiary)] ltr-isolate">
              {paymentSummaryTokens} ·{" "}
              <span className="num-tabular">
                {agent.scores.payment}
                <span className="font-extralight">/100</span>
              </span>
            </p>
          </div>
        </div>
      </section>

      {/* 2.4 Connectivity, Reliability & Weekly Audit Matrix */}
      <section
        aria-label={extra.matrixTitle}
        className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-6"
      >
        {/* Header Row */}
        <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {extra.matrixTitle}
              </h2>
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[12px] font-medium leading-none ${getConnectivityStatusStyle(auditMatrix.status).pill}`}
              >
                <span
                  aria-hidden="true"
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${getConnectivityStatusStyle(auditMatrix.status).dot}`}
                />
                <span>{getConnectivityStatusLabel(auditMatrix.status, extra)}</span>
              </span>
            </div>
            <p className="text-[13.5px] leading-[1.65] text-[var(--text-secondary)]">
              {extra.matrixSubtitle}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12px] font-normal text-[var(--text-secondary)]">
              <span
                aria-hidden="true"
                className="w-1.5 h-1.5 rounded-full bg-[var(--pass-dot)] shrink-0"
              />
              <span>{extra.scheduleBadge}</span>
            </span>
            <a
              href="/audits/weekly.md"
              target="_blank"
              rel="noopener noreferrer"
              className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12.5px]"
            >
              <span>{extra.weeklyAuditMd}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            </a>
          </div>
        </div>

        {/* 2-Column Telemetry Matrix: Connectivity & Reliability */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Group A: Endpoint Connectivity & Wire Negotiation */}
          <div className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-4">
            <h3 className="text-[12.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-secondary)]">
              {extra.connectivityGroup}
            </h3>

            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-4 text-start">
              {/* Card HTTP Status & TLS */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.cardHttpTls}
                </dt>
                <dd className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                  <span dir="ltr" className="font-mono num-tabular ltr-isolate">
                    HTTP {auditMatrix.cardHttpStatus}
                  </span>
                  <span className="inline-flex items-center gap-1 text-[11.5px] font-normal text-[var(--text-secondary)]">
                    <span
                      aria-hidden="true"
                      className={`w-1.5 h-1.5 rounded-full ${
                        auditMatrix.tlsValid ? "bg-[var(--pass-dot)]" : "bg-[var(--warn-fg)]"
                      }`}
                    />
                    <span>{auditMatrix.tlsValid ? extra.tlsValid : extra.tlsInvalid}</span>
                  </span>
                </dd>
              </div>

              {/* Redirect Hops */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.redirectHops}
                </dt>
                <dd className="text-[13.5px] font-medium text-[var(--text-primary)]">
                  <span dir="ltr" className="num-tabular ltr-isolate">
                    {auditMatrix.redirectHops}
                  </span>
                </dd>
              </div>

              {/* RPC Reachability */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.rpcReachability}
                </dt>
                <dd className="flex flex-wrap items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                  <span
                    aria-hidden="true"
                    className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                      auditMatrix.rpcReachable
                        ? "bg-[var(--pass-dot)]"
                        : "bg-[var(--text-tertiary)]"
                    }`}
                  />
                  <span>
                    {auditMatrix.rpcReachable ? extra.rpcReachable : extra.rpcNotExposed}
                  </span>
                  {auditMatrix.rpcHttpStatus > 0 && (
                    <span
                      dir="ltr"
                      className="font-mono text-[11.5px] font-normal text-[var(--text-tertiary)] num-tabular ltr-isolate"
                    >
                      ({auditMatrix.rpcHttpStatus})
                    </span>
                  )}
                </dd>
              </div>

              {/* Protocol Binding */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.protocolBinding}
                </dt>
                <dd>
                  <span
                    dir="ltr"
                    className="inline-block font-mono text-[12.5px] font-medium text-[var(--text-primary)] ltr-isolate"
                  >
                    {auditMatrix.protocolBinding}
                  </span>
                </dd>
              </div>

              {/* Negotiated A2A Version & Method */}
              <div className="space-y-1 sm:col-span-2">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.negotiatedProtocol}
                </dt>
                <dd className="text-[12.5px] font-mono text-[var(--text-primary)] truncate">
                  <span dir="ltr" className="ltr-isolate">
                    A2A v{auditMatrix.negotiatedProtocolVersion.replace(/^v/i, "")}
                    {auditMatrix.negotiatedMethod ? ` · ${auditMatrix.negotiatedMethod}` : " · —"}
                  </span>
                </dd>
              </div>

              {/* CORS Support */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.corsSupport}
                </dt>
                <dd className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)]">
                  {auditMatrix.corsState === "allowed" ? (
                    <>
                      <span
                        aria-hidden="true"
                        className="w-1.5 h-1.5 rounded-full bg-[var(--pass-dot)]"
                      />
                      <span>{extra.corsAllowed}</span>
                    </>
                  ) : auditMatrix.corsState === "restricted" ? (
                    <span className="font-normal text-[var(--text-secondary)]">
                      {extra.corsRestricted}
                    </span>
                  ) : (
                    <span className="font-normal text-[var(--text-tertiary)]">
                      {extra.corsPending}
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          </div>

          {/* Group B: Reliability, Stability & Schema Integrity */}
          <div className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-4">
            <h3 className="text-[12.5px] font-medium uppercase tracking-[0.04em] text-[var(--text-secondary)]">
              {extra.reliabilityGroup}
            </h3>

            <dl className="grid grid-cols-2 sm:grid-cols-3 gap-x-4 gap-y-4 text-start">
              {/* 30d / Rolling Reliability */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.rollingReliability}
                </dt>
                <dd className="flex items-baseline gap-1.5">
                  <span
                    dir="ltr"
                    className="text-[14px] font-semibold text-[var(--text-primary)] num-tabular ltr-isolate"
                  >
                    {auditMatrix.reliabilityPct.toFixed(2)}%
                  </span>
                  {auditMatrix.roundsPassed !== null && auditMatrix.roundsTotal !== null && (
                    <span
                      dir="ltr"
                      className="text-[11.5px] font-normal text-[var(--text-tertiary)] num-tabular ltr-isolate"
                    >
                      ({auditMatrix.roundsPassed}/{auditMatrix.roundsTotal})
                    </span>
                  )}
                </dd>
              </div>

              {/* Latency Jitter */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.jitterLabel}
                </dt>
                <dd>
                  <span
                    dir="ltr"
                    className="text-[13.5px] font-medium text-[var(--text-primary)] num-tabular ltr-isolate"
                  >
                    {auditMatrix.jitterMs} ms
                  </span>
                </dd>
              </div>

              {/* Cold-Start Penalty */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.coldStartPenalty}
                </dt>
                <dd>
                  <span
                    dir="ltr"
                    className="text-[13.5px] font-medium text-[var(--text-primary)] num-tabular ltr-isolate"
                  >
                    {auditMatrix.coldStartPenaltyMs !== null
                      ? auditMatrix.coldStartPenaltyMs > 0
                        ? `+${auditMatrix.coldStartPenaltyMs} ms`
                        : "0 ms"
                      : "—"}
                  </span>
                </dd>
              </div>

              {/* Weekly Audit Check Count */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.weeklyChecks}
                </dt>
                <dd className="flex flex-col gap-0.5">
                  <span
                    dir="ltr"
                    className="text-[13.5px] font-medium text-[var(--text-primary)] num-tabular ltr-isolate"
                  >
                    {auditMatrix.weeklyChecksCount}
                  </span>
                  <span
                    dir="ltr"
                    className="text-[11px] font-mono text-[var(--text-tertiary)] num-tabular ltr-isolate"
                  >
                    {formatUtcTimestamp(auditMatrix.lastCheckedAt)}
                  </span>
                </dd>
              </div>

              {/* Schema Drift Detection */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.schemaDriftLabel}
                </dt>
                <dd>
                  <span
                    className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md text-[12px] font-medium leading-none ${
                      auditMatrix.schemaDriftDetected
                        ? "bg-[var(--warn-bg)] text-[var(--warn-fg)]"
                        : "bg-[var(--pass-bg)] text-[var(--pass-fg)]"
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                        auditMatrix.schemaDriftDetected
                          ? "bg-[var(--warn-fg)]"
                          : "bg-[var(--pass-dot)]"
                      }`}
                    />
                    <span>
                      {auditMatrix.schemaDriftDetected
                        ? extra.schemaDriftDetected
                        : extra.schemaStable}
                    </span>
                  </span>
                </dd>
              </div>

              {/* SHA-256 Card Fingerprint */}
              <div className="space-y-1">
                <dt className="text-[11.5px] font-normal text-[var(--text-tertiary)]">
                  {extra.cardFingerprint}
                </dt>
                <dd className="flex items-center gap-1.5 min-w-0">
                  {auditMatrix.cardSha256 ? (
                    <>
                      <code
                        dir="ltr"
                        title={auditMatrix.cardSha256}
                        className="font-mono text-[12px] text-[var(--text-primary)] truncate ltr-isolate"
                      >
                        {formatTruncatedSha256(auditMatrix.cardSha256)}
                      </code>
                      <button
                        type="button"
                        onClick={() => copyText("cardSha256", auditMatrix.cardSha256)}
                        aria-label={extra.copyHash}
                        title={extra.copyHash}
                        className="shrink-0 p-1 rounded text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors cursor-pointer"
                      >
                        {copiedKey === "cardSha256" ? (
                          <Check className="w-3 h-3 text-[var(--pass-fg)]" />
                        ) : (
                          <Copy className="w-3 h-3" />
                        )}
                      </button>
                    </>
                  ) : (
                    <span className="text-[12px] font-normal text-[var(--text-tertiary)]">
                      {extra.fingerprintPending}
                    </span>
                  )}
                </dd>
              </div>
            </dl>
          </div>
        </div>

        {/* Two Crisp Callout Boxes: Human Decision Summary & AI Router Advice */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12.5px] font-semibold text-[var(--text-primary)]">
                {extra.humanDecisionTitle}
              </span>
              <span
                dir="ltr"
                className="font-mono text-[11px] font-normal text-[var(--text-tertiary)] ltr-isolate"
              >
                {auditMatrix.guidance.suitability}
              </span>
            </div>
            <p className="text-[13.5px] leading-[1.68] font-normal text-[var(--text-body)]">
              {auditMatrix.guidance.humanSummary}
            </p>
          </div>

          <div className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] border-s-[3px] border-s-[var(--brand-yellow)] space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-primary)]">
                <Terminal className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                <span>{extra.aiRouterAdviceTitle}</span>
              </span>
              <a
                href="/api/v1/audits/weekly"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
              >
                <span>{extra.weeklyAuditJson}</span>
                <ArrowUpRight className="w-3 h-3" />
              </a>
            </div>
            <p
              dir="ltr"
              className="ltr-isolate font-mono text-[12.5px] leading-[1.68] font-normal text-[var(--text-body)]"
            >
              {auditMatrix.guidance.aiRouterAdvice}
            </p>
          </div>
        </div>
      </section>

      {/* 2.5 Live Verified Benchmark Runs (D1 Telemetry) — shown when real D1 runs exist */}
      {liveRuns.length > 0 && (
        <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2.5">
                <span className="w-1.5 h-1.5 rounded-full bg-[var(--pass-dot)] shrink-0" />
                <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  {extra.liveRunsTitle}
                </h2>
                <span
                  dir="ltr"
                  className="text-[13px] font-light text-[var(--text-tertiary)] num-tabular ltr-isolate"
                >
                  ({liveRuns.length})
                </span>
              </div>
              <p className="text-[13px] text-[var(--text-secondary)]">
                {extra.liveRunsSubtitle}
              </p>
            </div>

            <a
              href={liveBenchmarkHref}
              className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13px]"
            >
              <Activity className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
              <span>{extra.runLiveBenchmark}</span>
            </a>
          </div>

          <div className="divide-y divide-[var(--border-hairline)]">
            {liveRuns.map((run) => (
              <div
                key={run.runId}
                className="min-h-[60px] py-3.5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <a
                      href={`/api/v1/benchmark/runs/${encodeURIComponent(run.runId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      dir="ltr"
                      className="font-mono text-[13px] font-medium text-[var(--text-primary)] hover:underline ltr-isolate"
                    >
                      {run.runId}
                    </a>
                    <span
                      dir="ltr"
                      className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12px] font-semibold num-tabular ltr-isolate ${getGradeBadgeClasses(
                        run.grade
                      )}`}
                    >
                      {run.grade}
                    </span>
                    <span
                      dir="ltr"
                      className="text-[14px] font-light text-[var(--text-primary)] num-tabular ltr-isolate"
                    >
                      {run.overallScore.toFixed(1)}
                      <span className="font-extralight text-[var(--text-tertiary)]">/100</span>
                    </span>
                    <span className="font-extralight text-[var(--border-strong)]">·</span>
                    <span
                      dir="ltr"
                      className="text-[12.5px] font-mono text-[var(--text-tertiary)] num-tabular ltr-isolate"
                    >
                      {formatUtcTimestamp(run.executedAt)}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[12.5px] text-[var(--text-secondary)]">
                    <span>
                      {extra.pillarPerformance}:{" "}
                      <strong dir="ltr" className="font-medium text-[var(--text-primary)] num-tabular ltr-isolate">
                        {Math.round(run.performanceScore)}
                        <span className="font-extralight text-[var(--text-tertiary)]">/100</span>
                      </strong>
                    </span>
                    <span>
                      {extra.pillarFunctionality}:{" "}
                      <strong dir="ltr" className="font-medium text-[var(--text-primary)] num-tabular ltr-isolate">
                        {Math.round(run.functionalityScore)}
                        <span className="font-extralight text-[var(--text-tertiary)]">/100</span>
                      </strong>
                    </span>
                    <span>
                      {extra.pillarUsage}:{" "}
                      <strong dir="ltr" className="font-medium text-[var(--text-primary)] num-tabular ltr-isolate">
                        {Math.round(run.usageScore)}
                        <span className="font-extralight text-[var(--text-tertiary)]">/100</span>
                      </strong>
                    </span>
                  </div>
                </div>

                <div className="shrink-0 flex flex-wrap items-center gap-3">
                  <div
                    dir="ltr"
                    className="flex items-center gap-2.5 text-[12.5px] font-mono text-[var(--text-secondary)] num-tabular ltr-isolate"
                  >
                    <span>
                      P50 <strong className="font-medium text-[var(--text-primary)]">{run.p50Ms}</strong>
                      <span className="font-extralight text-[var(--text-tertiary)]">ms</span>
                    </span>
                    <span className="font-extralight text-[var(--border-strong)]">/</span>
                    <span>
                      P95 <strong className="font-medium text-[var(--text-primary)]">{run.p95Ms}</strong>
                      <span className="font-extralight text-[var(--text-tertiary)]">ms</span>
                    </span>
                    {run.sseTtftMs !== null && (
                      <>
                        <span className="font-extralight text-[var(--border-strong)]">/</span>
                        <span>
                          SSE TTFT{" "}
                          <strong className="font-medium text-[var(--text-primary)]">
                            {run.sseTtftMs}
                          </strong>
                          <span className="font-extralight text-[var(--text-tertiary)]">ms</span>
                        </span>
                      </>
                    )}
                  </div>

                  <a
                    href={localizePath(
                      locale,
                      `/inspector?mode=benchmark&runId=${encodeURIComponent(run.runId)}`
                    )}
                    className="btn-subtle inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px]"
                  >
                    <span>{extra.openInLab}</span>
                  </a>

                  <a
                    href={`/api/v1/benchmark/runs/${encodeURIComponent(run.runId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-subtle inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[12px]"
                  >
                    <span>{extra.rawRunJson}</span>
                    <ArrowUpRight className="w-3 h-3 text-[var(--text-secondary)]" />
                  </a>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* 3. 2-Column Analytics Section: Single-Axis Trend + Expandable 6-Pillar Breakdown */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left Card: 30-Day Trend Chart (Single-Axis Segmented Toggle) */}
        <div className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {messages.report.trendTitle}
              </h2>
              {activePoint && (
                <p dir="ltr" className="mt-1 text-[13px] font-normal text-[var(--text-secondary)] num-tabular ltr-isolate">
                  {activePoint.date} ·{" "}
                  {trendMetric === "latency"
                    ? `${activePoint.p95Ms} ms`
                    : `${activePoint.uptimePct.toFixed(2)}%`}
                </p>
              )}
            </div>

            {/* Apple Segmented Control */}
            <div
              role="tablist"
              aria-label="Trend metric"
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
                className={`px-3 py-1.5 rounded-[7px] text-[12.5px] transition-all cursor-pointer ${
                  trendMetric === "latency"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                }`}
              >
                {messages.report.kpiLatency} (ms)
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={trendMetric === "uptime"}
                onClick={() => {
                  setTrendMetric("uptime");
                  setHoveredIndex(null);
                }}
                className={`px-3 py-1.5 rounded-[7px] text-[12.5px] transition-all cursor-pointer ${
                  trendMetric === "uptime"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                }`}
              >
                {messages.report.kpiUptime} (%)
              </button>
            </div>
          </div>

          {/* Responsive Single-Axis SVG Chart */}
          <div dir="ltr" className="w-full">
            <svg
              viewBox={`0 0 ${chartData.svgW} ${chartData.svgH}`}
              className="w-full h-auto overflow-visible"
              role="img"
              aria-label={
                trendMetric === "latency"
                  ? "30-day P95 latency trend chart"
                  : "30-day uptime percentage trend chart"
              }
            >
              {/* Horizontal Hairline Gridlines & Y-Axis Labels */}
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
                    x={chartData.padStart - 10}
                    y={tick.y + 4}
                    textAnchor="end"
                    fontSize={11}
                    fill="var(--text-tertiary)"
                    fontFamily="var(--font-mono)"
                  >
                    {tick.label}
                  </text>
                </g>
              ))}

              {/* Subtle Area Under Curve */}
              {chartData.areaPath && (
                <path
                  d={chartData.areaPath}
                  fill={trendMetric === "latency" ? "var(--text-primary)" : "var(--pass-dot)"}
                  fillOpacity={trendMetric === "latency" ? 0.045 : 0.08}
                />
              )}

              {/* Crisp 1.5px Trend Stroke */}
              {chartData.linePath && (
                <path
                  d={chartData.linePath}
                  fill="none"
                  stroke={trendMetric === "latency" ? "var(--text-primary)" : "var(--pass-dot)"}
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Interactive Data Points & X-Axis Dates */}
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
                      r={isActive ? 4 : 2.75}
                      fill={
                        isActive
                          ? trendMetric === "latency"
                            ? "var(--text-primary)"
                            : "var(--pass-dot)"
                          : "var(--bg-surface)"
                      }
                      stroke={trendMetric === "latency" ? "var(--text-primary)" : "var(--pass-dot)"}
                      strokeWidth={1.5}
                    />
                    <text
                      x={pt.x}
                      y={chartData.svgH - 8}
                      textAnchor="middle"
                      fontSize={11}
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

          {/* Chart Summary Strip */}
          <div className="pt-4 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-4 text-[13px]">
            <div className="flex items-center gap-5">
              <div>
                <span className="text-[var(--text-tertiary)] me-1.5">{extra.minLabel}</span>
                <span dir="ltr" className="font-medium text-[var(--text-primary)] num-tabular ltr-isolate">
                  {trendMetric === "latency"
                    ? `${chartData.minVal}ms`
                    : `${chartData.minVal.toFixed(2)}%`}
                </span>
              </div>
              <div>
                <span className="text-[var(--text-tertiary)] me-1.5">{extra.maxLabel}</span>
                <span dir="ltr" className="font-medium text-[var(--text-primary)] num-tabular ltr-isolate">
                  {trendMetric === "latency"
                    ? `${chartData.maxVal}ms`
                    : `${chartData.maxVal.toFixed(2)}%`}
                </span>
              </div>
            </div>
            <div className="text-[var(--text-tertiary)] font-normal">
              {extra.latestLabel}:{" "}
              <span dir="ltr" className="font-medium text-[var(--text-primary)] num-tabular ltr-isolate">
                {trendMetric === "latency"
                  ? `${chartData.latestVal}ms`
                  : `${chartData.latestVal.toFixed(2)}%`}
              </span>
            </div>
          </div>
        </div>

        {/* Right Card: Expandable 6-Pillar Breakdown */}
        <div className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col gap-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {messages.report.pillarsTitle}
            </h2>
            <span className="text-[12.5px] font-normal text-[var(--text-tertiary)]">
              {messages.hero.trustRubric}
            </span>
          </div>

          <div className="space-y-1.5">
            {pillars.map((pillar) => {
              const isSelected = expandedPillar === pillar.key;
              return (
                <div key={pillar.key} className="rounded-xl">
                  <button
                    type="button"
                    aria-expanded={isSelected}
                    onClick={() => setExpandedPillar(isSelected ? null : pillar.key)}
                    className={`w-full text-start px-3.5 py-3 rounded-xl transition-colors cursor-pointer ${
                      isSelected ? "bg-[var(--bg-subtle)]" : "hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                          {pillar.label}
                        </span>
                        <span dir="ltr" className="text-[12px] font-light text-[var(--text-tertiary)] num-tabular ltr-isolate">
                          ({pillar.weightPct}%)
                        </span>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span dir="ltr" className="text-[14.5px] font-medium text-[var(--text-primary)] num-tabular ltr-isolate">
                          {pillar.score.toFixed(0)}
                          <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)]">
                            /100
                          </span>
                        </span>
                        <ChevronDown
                          className={`w-4 h-4 text-[var(--text-tertiary)] transition-transform duration-150 ${
                            isSelected ? "rotate-180 text-[var(--text-primary)]" : ""
                          }`}
                        />
                      </div>
                    </div>

                    {/* Borderless 5px Hairline Track — Sleek Ink Fill (Meituan Yellow when selected!) */}
                    <div className="mt-2.5 h-[5px] w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          isSelected ? "bg-[var(--brand-yellow)]" : "bg-[var(--text-primary)]"
                        }`}
                        style={{ width: `${Math.max(0, Math.min(100, pillar.score))}%` }}
                      />
                    </div>
                  </button>

                  {/* Inline Expanded Audit Evidence Panel */}
                  {isSelected && (
                    <div className="mt-2 mb-2 px-4 py-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                        <span className="font-medium text-[var(--text-primary)]">
                          {extra.auditEvidence}
                        </span>
                        <span dir="ltr" className="font-normal text-[var(--text-secondary)] num-tabular ltr-isolate">
                          {pillar.weightPct}% → +{pillar.contribution.toFixed(1)} pts
                        </span>
                      </div>
                      <ul className="space-y-1.5 text-[13.5px] leading-[1.65] text-[var(--text-body)]">
                        {pillar.evidence.map((line, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-2 w-1 h-1 rounded-full bg-[var(--text-tertiary)] shrink-0" />
                            <span className="break-all">{line}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="pt-2 border-t border-[var(--border-hairline)] text-[13px] leading-[1.65] text-[var(--text-secondary)]">
                        {pillar.note}
                      </p>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 4. Skills & Quick Facts + Live SVG Badge Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Skills & Technical Facts (7 cols) */}
        <div className="lg:col-span-7 p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-6">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {messages.report.skillsTitle}
            </h2>
            <span dir="ltr" className="text-[13px] font-light text-[var(--text-tertiary)] num-tabular ltr-isolate">
              ({agent.skills.length})
            </span>
          </div>

          <div className="divide-y divide-[var(--border-hairline)]">
            {agent.skills.map((skill) => (
              <div key={skill.id} className="py-4 first:pt-0 last:pb-0 space-y-1.5">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                    {skill.name}
                  </h3>
                  <code
                    dir="ltr"
                    className="text-[12.5px] font-mono text-[var(--text-tertiary)] ltr-isolate"
                  >
                    {skill.id}
                  </code>
                </div>
                <p className="text-[14.5px] leading-[1.72] font-normal text-[var(--text-body)]">
                  {skill.description}
                </p>
                {skill.tags && skill.tags.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[12.5px] text-[var(--text-tertiary)]">
                    {skill.tags.map((tag) => (
                      <span key={tag} className="ltr-isolate">
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>

          {/* Technical Quick Facts */}
          <div className="pt-6 border-t border-[var(--border-hairline)] grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div className="space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
                {messages.report.endpointUrl}
              </span>
              <div className="flex items-center gap-2">
                <code
                  dir="ltr"
                  className="text-[13px] font-mono text-[var(--text-primary)] truncate ltr-isolate"
                  title={agent.endpointUrl}
                >
                  {agent.endpointUrl}
                </code>
                <button
                  type="button"
                  onClick={() => copyText("endpoint", agent.endpointUrl)}
                  className="shrink-0 p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
                  aria-label={messages.report.copyEndpoint}
                >
                  {copiedKey === "endpoint" ? (
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
                {messages.compare.rowAuth}
              </span>
              <p className="text-[14px] font-normal text-[var(--text-primary)]">
                {agent.authSchemes.length > 0 ? agent.authSchemes.join(" · ") : "None"}
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
                {messages.payments.railsLabel}
              </span>
              <p className="text-[14px] font-normal text-[var(--text-primary)] ltr-isolate">
                {agent.payment.settlementRails.length > 0
                  ? agent.payment.settlementRails.join(" · ")
                  : "—"}
              </p>
            </div>

            <div className="space-y-1.5">
              <span className="text-[12.5px] font-medium text-[var(--text-tertiary)]">
                {extra.protocolControls}
              </span>
              <p className="text-[13.5px] font-normal text-[var(--text-body)]">
                {agent.supportsStreaming ? "SSE Streaming" : "Sync HTTP"} ·{" "}
                {agent.supportsExtendedCard ? "Extended Card" : "Standard Card"} ·{" "}
                {agent.payment.refundIdempotent ? "Idempotent Refund" : "Standard Settlement"}
              </p>
            </div>
          </div>
        </div>

        {/* Live SVG Badge Card (5 cols) */}
        <div className="lg:col-span-5 p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-5">
          <div className="space-y-1.5">
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {messages.report.badgeTitle}
            </h2>
            <p className="text-[14px] leading-[1.7] font-normal text-[var(--text-secondary)]">
              {messages.report.badgeDesc}
            </p>
          </div>

          <div className="p-6 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-col items-center justify-center gap-3">
            {!badgeImgError ? (
              <img
                src={`/badge/${agent.slug}.svg`}
                alt={`A2ABench ${agent.name} ${agent.grade} ${agent.compositeScore.toFixed(1)}`}
                className="h-[24px] w-auto"
                onError={() => setBadgeImgError(true)}
              />
            ) : (
              <InlineFallbackBadge grade={agent.grade} score={agent.compositeScore} />
            )}
            <span className="text-[12px] font-mono text-[var(--text-tertiary)] ltr-isolate">
              /badge/{agent.slug}.svg
            </span>
          </div>

          {/* Copyable Markdown Snippet — Dedicated Header Row so Copy Button NEVER overlaps URL */}
          <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-[var(--border-hairline)]">
              <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                README Markdown
              </span>
              <button
                type="button"
                onClick={() => copyText("badgeMd", badgeMarkdown)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
              >
                {copiedKey === "badgeMd" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                    <span>{messages.cite.copiedBtn}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>{messages.cite.copyBtn}</span>
                  </>
                )}
              </button>
            </div>
            <pre
              dir="ltr"
              className="p-4 text-[12.5px] font-mono leading-[1.68] text-[var(--text-body)] overflow-x-auto"
            >
              <code>{badgeMarkdown}</code>
            </pre>
          </div>

          <div className="flex items-center gap-2 text-[12.5px] text-[var(--text-tertiary)]">
            <ShieldCheck className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
            <span>CC BY 4.0 · Source: A2ABench (https://a2abench.com)</span>
          </div>
        </div>
      </section>

      {/* 5. Raw agent-card.json Viewer */}
      <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Code2 className="w-4 h-4 text-[var(--text-secondary)]" />
            <h2 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
              {messages.report.rawCardTitle}
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <a
              href={`/agents/${agent.slug}.md`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px]"
            >
              <span>Compact .md</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            </a>
            <button
              type="button"
              onClick={() => copyText("rawJson", JSON.stringify(agent.sampleCard, null, 2))}
              className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[13px] cursor-pointer"
            >
              {copiedKey === "rawJson" ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                  <span>{messages.table.copied}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  <span>{extra.copyJson}</span>
                </>
              )}
            </button>
          </div>
        </div>

        <pre
          dir="ltr"
          className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13px] font-mono leading-[1.68] overflow-x-auto"
        >
          <code>{highlightedJson}</code>
        </pre>

        {/* Bottom quick link to explore peer comparison */}
        {peerSlugs.length > 0 && (
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3 text-[13.5px]">
            <span className="text-[var(--text-secondary)]">{messages.report.compareWith}</span>
            <a
              href={compareHref}
              className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] hover:underline"
            >
              <span>{messages.table.openCompare}</span>
              <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
            </a>
          </div>
        )}
      </section>
    </div>
  );
}
