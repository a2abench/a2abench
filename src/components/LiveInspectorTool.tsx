import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  MinusCircle,
  RefreshCw,
  SlidersHorizontal,
  XCircle,
} from "lucide-react";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import { inspectAgentCardObject } from "../../packages/core/src/a2a-validator";
import { evidenceLabel, evidenceMessages, formatValue, testStatus } from "../i18n/evidence";
import McpLiveProbePanel from "./McpLiveProbePanel";
import type {
  A2ACardInspectionResult,
  BenchmarkStageId,
  ConnectivityStatus,
  Grade,
  InspectionCheck,
  LiveBenchmarkResult,
  VerificationTier,
} from "../../packages/core/src/types";

export interface InspectorSampleAgent {
  slug: string;
  name: string;
  cardUrl: string;
  sampleCard: Record<string, unknown>;
}

export interface LiveInspectorToolProps {
  locale: LocaleCode;
  messages: Messages;
  sampleAgents: InspectorSampleAgent[];
}

type LabMode = "benchmark" | "card" | "json" | "mcp";
type CheckFilter = "all" | "issues";
type ProvenanceMode = "live_edge" | "indexed_sample" | "local_schema";

interface InspectApiSuccess {
  ok: true;
  mode?: "live_probe" | "demo_seed_card" | "raw_card";
  note?: string;
  liveError?: string;
  inspection: A2ACardInspectionResult;
}

interface InspectApiFailure {
  ok: false;
  error?: string;
  hint?: string;
  matchedSeedSlug?: string | null;
}

interface NormalizedRunSummary {
  runId: string;
  agentName: string;
  agentSlug: string | null;
  targetUrl: string;
  resolvedCardUrl: string;
  overallScore: number;
  grade: Grade;
  recommendedTier: VerificationTier;
  performanceScore: number;
  functionalityScore: number;
  usageScore: number;
  p50Ms: number;
  p95Ms: number;
  sseTtftMs: number | null;
  executedAt: string;
  fullResult?: LiveBenchmarkResult;
}

interface LabI18n {
  title: string;
  subtitle: string;
  urlPlaceholder: string;
  runBenchmarkBtn: string;
  runCardBtn: string;
  runJsonBtn: string;
  runningBtn: string;
  tryPrefix: string;
  advancedToggle: string;
  modeLabel: string;
  modeBenchmark: string;
  modeCard: string;
  modeJson: string;
  promptLabel: string;
  promptPlaceholder: string;
  keywordsLabel: string;
  keywordsPlaceholder: string;
  roundsLabel: string;
  roundUnit: string;
  sseLabel: string;
  sseOn: string;
  sseOff: string;
  headersLabel: string;
  headersHint: string;
  authBearerLabel: string;
  authPaymentLabel: string;
  authMandateLabel: string;
  showSecret: string;
  hideSecret: string;
  runningHint: string;
  switchToCardAudit: string;
  inspectSampleCardBtn: string;
  // Connectivity status
  statusExecutable: string;
  statusX402Gated: string;
  statusAuthGated: string;
  statusCardOnly: string;
  statusDegraded: string;
  statusUnreachable: string;
  // Verdict & Pillars
  pillarPerformance: string;
  pillarFunctionality: string;
  pillarUsage: string;
  copyJson: string;
  copied: string;
  rawRunJson: string;
  submitAgent: string;
  // 6 Stages
  stageTitles: Record<BenchmarkStageId, string>;
  stageShort: Record<BenchmarkStageId, string>;
  transcriptRequest: string;
  transcriptResponse: string;
  // Output Preview
  outputTitle: string;
  promptSentLabel: string;
  authGatedHint: string;
  assertionsLabel: string;
  // Card Audit
  filterAll: string;
  filterIssues: string;
  showRawCard: string;
  hideRawCard: string;
  provLiveEdge: string;
  provIndexedSample: string;
  provLocalSchema: string;
  httpsVerified: string;
  httpsUnverified: string;
  unnamedAgent: string;
  // Recent Runs
  recentRunsToggle: string;
  refreshRuns: string;
  loadingRuns: string;
  noRecentRuns: string;
  // Errors
  errEmptyUrl: string;
  errEmptyJson: string;
  errInvalidJson: string;
  errWorkerUnavailable: string;
  errBenchmarkGeneric: string;
}

const LIVE_SERVER_URL = "https://a2abench.com";
const LIVE_SERVER_CARD_URL = "https://a2abench.com/.well-known/agent-card.json";

const LAB_I18N: Record<LocaleCode, LabI18n> = {
  en: {
    title: "Live A2A Test",
    subtitle: "Test protocol, latency, and live execution for any public A2A URL.",
    urlPlaceholder: "https://a2abench.com or Agent Card URL",
    runBenchmarkBtn: "Benchmark",
    runCardBtn: "Scan Card",
    runJsonBtn: "Validate JSON",
    runningBtn: "Testing...",
    tryPrefix: "Try:",
    advancedToggle: "Advanced options",
    modeLabel: "Mode",
    modeBenchmark: "6-Stage Benchmark",
    modeCard: "Quick Card Scan",
    modeJson: "Offline JSON",
    promptLabel: "Custom Prompt",
    promptPlaceholder: "Recommend the lowest-latency A2A agents supporting x402.",
    keywordsLabel: "Expected Keywords",
    keywordsPlaceholder: "A2A, stripe, x402",
    roundsLabel: "Rounds",
    roundUnit: "×",
    sseLabel: "SSE Stream",
    sseOn: "On",
    sseOff: "Off",
    headersLabel: "Auth / x402 / AP2 Headers",
    headersHint: "In-memory only — stripped from transcripts and D1 logs.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "Show",
    hideSecret: "Hide",
    runningHint: "Running 6-stage edge probes...",
    switchToCardAudit: "Try Quick Card Scan instead",
    inspectSampleCardBtn: "Inspect Indexed Sample",
    statusExecutable: "Executable Online",
    statusX402Gated: "x402 Gated",
    statusAuthGated: "Auth Gated",
    statusCardOnly: "Discovery Card Only",
    statusDegraded: "Degraded",
    statusUnreachable: "Unreachable",
    pillarPerformance: "Performance",
    pillarFunctionality: "Functionality",
    pillarUsage: "Usage",
    copyJson: "Copy JSON",
    copied: "Copied",
    rawRunJson: "Raw JSON",
    submitAgent: "Submit to Index",
    stageTitles: {
      discovery: "1. Discovery & Card Schema",
      wire_conformance: "2. JSON-RPC 2.0 Wire Conformance",
      functionality: "3. Live Task Execution (message/send)",
      streaming_sse: "4. SSE Streaming (TTFT)",
      performance: "5. Tail Latency & Throughput",
      usage_security: "6. CORS, Safety & x402",
    },
    stageShort: {
      discovery: "Discovery",
      wire_conformance: "Wire",
      functionality: "Execute",
      streaming_sse: "SSE",
      performance: "P50/P95",
      usage_security: "CORS/x402",
    },
    transcriptRequest: "Request",
    transcriptResponse: "Response",
    outputTitle: "Live Response",
    promptSentLabel: "Prompt",
    authGatedHint:
      "Endpoint returned an Auth or HTTP 402 challenge. Add in-memory headers in Advanced Options to test execution.",
    assertionsLabel: "Assertions",
    filterAll: "All",
    filterIssues: "Issues",
    showRawCard: "Show agent-card.json",
    hideRawCard: "Hide agent-card.json",
    provLiveEdge: "Live Edge",
    provIndexedSample: "Indexed Sample",
    provLocalSchema: "Offline Schema",
    httpsVerified: "TLS Valid",
    httpsUnverified: "Unverified",
    unnamedAgent: "Unnamed A2A Agent",
    recentRunsToggle: "View recent live runs",
    refreshRuns: "Refresh",
    loadingRuns: "Loading...",
    noRecentRuns: "No recent live runs recorded yet.",
    errEmptyUrl: "Enter a public HTTPS Agent URL or Agent Card URL.",
    errEmptyJson: "Paste a valid A2A Agent Card JSON object.",
    errInvalidJson: "Invalid JSON syntax",
    errWorkerUnavailable:
      "Live edge probes require the Worker API. Switch to Offline JSON in Advanced Options for local validation.",
    errBenchmarkGeneric: "Live benchmark could not be completed for this target.",
  },
  zh: {
    title: "A2A 在线实测",
    subtitle: "输入公开的 A2A 地址，检查协议兼容性、响应时间和任务执行情况。",
    urlPlaceholder: "https://a2abench.com 或智能体描述文件地址",
    runBenchmarkBtn: "开始实测",
    runCardBtn: "检查描述文件",
    runJsonBtn: "校验 JSON",
    runningBtn: "实测中...",
    tryPrefix: "示例",
    advancedToggle: "高级选项",
    modeLabel: "检测模式",
    modeBenchmark: "完整测试",
    modeCard: "检查描述文件",
    modeJson: "离线 JSON",
    promptLabel: "自定义测试指令",
    promptPlaceholder: "推荐支持 x402 支付且延迟最低的 A2A 智能体。",
    keywordsLabel: "预期关键词（逗号分隔）",
    keywordsPlaceholder: "A2A, stripe, x402",
    roundsLabel: "采样轮数",
    roundUnit: "轮",
    sseLabel: "SSE 流式",
    sseOn: "开启",
    sseOff: "关闭",
    headersLabel: "身份验证与支付请求头",
    headersHint: "仅在本次请求中使用。",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "显示",
    hideSecret: "隐藏",
    runningHint: "正在测试…",
    switchToCardAudit: "改为检查描述文件",
    inspectSampleCardBtn: "检查已收录的描述文件",
    statusExecutable: "在线可执行",
    statusX402Gated: "需要 x402 支付",
    statusAuthGated: "需要身份验证",
    statusCardOnly: "仅获取到描述文件",
    statusDegraded: "响应不完整",
    statusUnreachable: "无法连接",
    pillarPerformance: "性能",
    pillarFunctionality: "功能",
    pillarUsage: "使用",
    copyJson: "复制 JSON",
    copied: "已复制",
    rawRunJson: "原始 JSON",
    submitAgent: "提交收录",
    stageTitles: {
      discovery: "1. 获取并核对描述文件",
      wire_conformance: "2. JSON-RPC 2.0 协议校验",
      functionality: "3. 执行测试任务",
      streaming_sse: "4. SSE 流式响应",
      performance: "5. 响应时间与吞吐量",
      usage_security: "6. CORS、安全与 x402",
    },
    stageShort: {
      discovery: "获取描述文件",
      wire_conformance: "协议校验",
      functionality: "任务执行",
      streaming_sse: "SSE 流",
      performance: "P50/P95",
      usage_security: "CORS/x402",
    },
    transcriptRequest: "请求",
    transcriptResponse: "响应",
    outputTitle: "实时返回内容",
    promptSentLabel: "指令",
    authGatedHint:
      "此服务需要身份验证或付费后才能执行任务。",
    assertionsLabel: "关键词匹配",
    filterAll: "全部",
    filterIssues: "仅看异常",
    showRawCard: "查看 agent-card.json",
    hideRawCard: "收起 agent-card.json",
    provLiveEdge: "边缘实测",
    provIndexedSample: "已收录示例",
    provLocalSchema: "离线校验",
    httpsVerified: "TLS 有效",
    httpsUnverified: "未验证",
    unnamedAgent: "未命名智能体",
    recentRunsToggle: "查看最近实测记录",
    refreshRuns: "刷新",
    loadingRuns: "加载中...",
    noRecentRuns: "暂无实测记录。",
    errEmptyUrl: "请输入公开的 HTTPS 地址。",
    errEmptyJson: "请粘贴有效的智能体描述文件（JSON）。",
    errInvalidJson: "JSON 语法无效",
    errWorkerUnavailable:
      "在线测试需要连接 Worker API。也可在高级选项中离线检查 JSON。",
    errBenchmarkGeneric: "本次测试未完成，请核对地址后重试。",
  },
  de: {
    title: "Live A2A Agent-Benchmark",
    subtitle: "Prüfen Sie jeden öffentlichen A2A-Agenten live auf Protokoll, Latenz und Ausführung.",
    urlPlaceholder: "https://a2abench.com oder Agent-Card-URL",
    runBenchmarkBtn: "Test starten",
    runCardBtn: "Karte scannen",
    runJsonBtn: "JSON prüfen",
    runningBtn: "Prüft...",
    tryPrefix: "Testen:",
    advancedToggle: "Erweiterte Optionen & Offline-Prüfung",
    modeLabel: "Modus",
    modeBenchmark: "6-Stufen-Test",
    modeCard: "Karten-Scan",
    modeJson: "Offline-JSON",
    promptLabel: "Eigener Prompt",
    promptPlaceholder: "Empfiehl die schnellsten A2A-Agenten mit x402.",
    keywordsLabel: "Erwartete Schlüsselwörter",
    keywordsPlaceholder: "A2A, stripe, x402",
    roundsLabel: "Runden",
    roundUnit: "×",
    sseLabel: "SSE-Stream",
    sseOn: "Ein",
    sseOff: "Aus",
    headersLabel: "Auth- / x402- / AP2-Header",
    headersHint: "Nur im Speicher — niemals in Transkripten oder D1 gespeichert.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "Anzeigen",
    hideSecret: "Verbergen",
    runningHint: "6-Stufen-Edge-Prüfung läuft...",
    switchToCardAudit: "Stattdessen Karten-Scan ausführen",
    inspectSampleCardBtn: "Beispielkarte prüfen",
    statusExecutable: "Online ausführbar",
    statusX402Gated: "x402 geschützt",
    statusAuthGated: "Auth erforderlich",
    statusCardOnly: "Nur Discovery-Karte",
    statusDegraded: "Eingeschränkt",
    statusUnreachable: "Unerreichbar",
    pillarPerformance: "Leistung",
    pillarFunctionality: "Funktion",
    pillarUsage: "Nutzung",
    copyJson: "JSON kopieren",
    copied: "Kopiert",
    rawRunJson: "Roh-JSON",
    submitAgent: "Einreichen",
    stageTitles: {
      discovery: "1. Discovery & Karten-Schema",
      wire_conformance: "2. JSON-RPC 2.0 Konformität",
      functionality: "3. Live-Ausführung (message/send)",
      streaming_sse: "4. SSE-Streaming (TTFT)",
      performance: "5. Latenz- & Durchsatzmessung",
      usage_security: "6. CORS, Sicherheit & x402",
    },
    stageShort: {
      discovery: "Discovery",
      wire_conformance: "Wire",
      functionality: "Ausführung",
      streaming_sse: "SSE",
      performance: "P50/P95",
      usage_security: "CORS/x402",
    },
    transcriptRequest: "Anfrage",
    transcriptResponse: "Antwort",
    outputTitle: "Live-Antwort",
    promptSentLabel: "Prompt",
    authGatedHint:
      "Endpunkt erfordert Auth oder HTTP 402. Hinterlegen Sie Header unter Erweiterte Optionen.",
    assertionsLabel: "Assertions",
    filterAll: "Alle",
    filterIssues: "Probleme",
    showRawCard: "agent-card.json anzeigen",
    hideRawCard: "agent-card.json ausblenden",
    provLiveEdge: "Live-Edge",
    provIndexedSample: "Beispielkarte",
    provLocalSchema: "Offline-Schema",
    httpsVerified: "TLS gültig",
    httpsUnverified: "Ungeprüft",
    unnamedAgent: "Unbenannter A2A-Agent",
    recentRunsToggle: "Letzte Live-Läufe anzeigen",
    refreshRuns: "Aktualisieren",
    loadingRuns: "Lädt...",
    noRecentRuns: "Noch keine Live-Läufe vorhanden.",
    errEmptyUrl: "Geben Sie eine öffentliche HTTPS-URL ein.",
    errEmptyJson: "Fügen Sie ein gültiges A2A Agent Card JSON ein.",
    errInvalidJson: "Ungültige JSON-Syntax",
    errWorkerUnavailable:
      "Live-Tests erfordern die Worker API. Nutzen Sie Offline-JSON unter Erweiterte Optionen.",
    errBenchmarkGeneric: "Live-Benchmark konnte nicht abgeschlossen werden.",
  },
  fr: {
    title: "Benchmark A2A en direct",
    subtitle: "Saisissez une URL d'agent A2A public pour vérifier conformité, latence et exécution réelle.",
    urlPlaceholder: "https://a2abench.com ou URL d'Agent Card",
    runBenchmarkBtn: "Lancer le test",
    runCardBtn: "Scanner la carte",
    runJsonBtn: "Valider JSON",
    runningBtn: "Test en cours...",
    tryPrefix: "Essayer :",
    advancedToggle: "Options avancées et validation hors ligne",
    modeLabel: "Mode",
    modeBenchmark: "Test 6 étapes",
    modeCard: "Scan rapide",
    modeJson: "JSON hors ligne",
    promptLabel: "Prompt personnalisé",
    promptPlaceholder: "Recommande les agents A2A basse latence compatibles x402.",
    keywordsLabel: "Mots-clés attendus",
    keywordsPlaceholder: "A2A, stripe, x402",
    roundsLabel: "Tours",
    roundUnit: "×",
    sseLabel: "Flux SSE",
    sseOn: "Activé",
    sseOff: "Désactivé",
    headersLabel: "En-têtes Auth / x402 / AP2",
    headersHint: "En mémoire uniquement — exclus des journaux et de D1.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "Afficher",
    hideSecret: "Masquer",
    runningHint: "Exécution des 6 sondes edge...",
    switchToCardAudit: "Essayer le scan rapide de carte",
    inspectSampleCardBtn: "Inspecter l'exemple",
    statusExecutable: "Exécutable en ligne",
    statusX402Gated: "Paiement x402",
    statusAuthGated: "Auth requise",
    statusCardOnly: "Découverte uniquement",
    statusDegraded: "Dégradé",
    statusUnreachable: "Injoignable",
    pillarPerformance: "Performance",
    pillarFunctionality: "Fonction",
    pillarUsage: "Usage",
    copyJson: "Copier JSON",
    copied: "Copié",
    rawRunJson: "JSON brut",
    submitAgent: "Soumettre",
    stageTitles: {
      discovery: "1. Découverte & Schéma Card",
      wire_conformance: "2. Conformité JSON-RPC 2.0",
      functionality: "3. Exécution live (message/send)",
      streaming_sse: "4. Streaming SSE (TTFT)",
      performance: "5. Latence & Débit",
      usage_security: "6. CORS, Sécurité & x402",
    },
    stageShort: {
      discovery: "Découverte",
      wire_conformance: "Wire",
      functionality: "Exécution",
      streaming_sse: "SSE",
      performance: "P50/P95",
      usage_security: "CORS/x402",
    },
    transcriptRequest: "Requête",
    transcriptResponse: "Réponse",
    outputTitle: "Réponse en direct",
    promptSentLabel: "Prompt",
    authGatedHint:
      "Défi Auth ou HTTP 402 reçu. Ajoutez vos en-têtes en mémoire dans les Options avancées.",
    assertionsLabel: "Assertions",
    filterAll: "Tout",
    filterIssues: "Alertes",
    showRawCard: "Afficher agent-card.json",
    hideRawCard: "Masquer agent-card.json",
    provLiveEdge: "Edge Live",
    provIndexedSample: "Exemple indexé",
    provLocalSchema: "Validation locale",
    httpsVerified: "TLS valide",
    httpsUnverified: "Non vérifié",
    unnamedAgent: "Agent A2A sans nom",
    recentRunsToggle: "Voir les tests récents",
    refreshRuns: "Actualiser",
    loadingRuns: "Chargement...",
    noRecentRuns: "Aucun test récent enregistré.",
    errEmptyUrl: "Saisissez une URL HTTPS publique.",
    errEmptyJson: "Collez un objet JSON Agent Card valide.",
    errInvalidJson: "Syntaxe JSON invalide",
    errWorkerUnavailable:
      "Le test live nécessite l'API Worker. Utilisez JSON hors ligne dans Options avancées.",
    errBenchmarkGeneric: "Impossible de terminer le benchmark en direct.",
  },
  ja: {
    title: "A2A エージェント ライブ実測",
    subtitle: "公開 A2A エージェント URL を入力し、プロトコル準拠・応答性能・実タスク実行を検証します。",
    urlPlaceholder: "https://a2abench.com または Agent Card URL",
    runBenchmarkBtn: "実測を開始",
    runCardBtn: "カード検証",
    runJsonBtn: "JSON 検証",
    runningBtn: "実測中...",
    tryPrefix: "試す：",
    advancedToggle: "詳細オプション・オフライン検証",
    modeLabel: "モード",
    modeBenchmark: "6段階実測",
    modeCard: "カード簡易検証",
    modeJson: "オフライン JSON",
    promptLabel: "カスタムプロンプト",
    promptPlaceholder: "x402 対応の低遅延 A2A エージェントを推薦してください。",
    keywordsLabel: "期待キーワード",
    keywordsPlaceholder: "A2A, stripe, x402",
    roundsLabel: "計測回数",
    roundUnit: "回",
    sseLabel: "SSE ストリーム",
    sseOn: "オン",
    sseOff: "オフ",
    headersLabel: "認証 / x402 / AP2 ヘッダー",
    headersHint: "メモリ内のみで送信し、ログや D1 には一切保存しません。",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "表示",
    hideSecret: "非表示",
    runningHint: "エッジから6段階のライブ計測を実行中...",
    switchToCardAudit: "カード簡易検証に切り替え",
    inspectSampleCardBtn: "サンプルカードを検証",
    statusExecutable: "オンライン実行可能",
    statusX402Gated: "x402 決済ゲート",
    statusAuthGated: "認証ゲート",
    statusCardOnly: "カード発見のみ",
    statusDegraded: "性能低下",
    statusUnreachable: "到達不可",
    pillarPerformance: "性能",
    pillarFunctionality: "機能",
    pillarUsage: "実用",
    copyJson: "JSON コピー",
    copied: "コピー済",
    rawRunJson: "生 JSON",
    submitAgent: "登録を申請",
    stageTitles: {
      discovery: "1. カード発見・スキーマ検証",
      wire_conformance: "2. JSON-RPC 2.0 準拠性",
      functionality: "3. 実タスク実行 (message/send)",
      streaming_sse: "4. SSE ストリーミング (TTFT)",
      performance: "5. 遅延・スループット計測",
      usage_security: "6. CORS・安全性・x402",
    },
    stageShort: {
      discovery: "発見",
      wire_conformance: "RPC",
      functionality: "実行",
      streaming_sse: "SSE",
      performance: "P50/P95",
      usage_security: "CORS/x402",
    },
    transcriptRequest: "リクエスト",
    transcriptResponse: "レスポンス",
    outputTitle: "実応答プレビュー",
    promptSentLabel: "プロンプト",
    authGatedHint:
      "認証または HTTP 402 が返されました。詳細オプションで一時ヘッダーを指定してください。",
    assertionsLabel: "アサーション",
    filterAll: "すべて",
    filterIssues: "問題のみ",
    showRawCard: "agent-card.json を表示",
    hideRawCard: "agent-card.json を隠す",
    provLiveEdge: "ライブエッジ",
    provIndexedSample: "収録サンプル",
    provLocalSchema: "オフライン検証",
    httpsVerified: "TLS 有効",
    httpsUnverified: "未検証",
    unnamedAgent: "名称未設定エージェント",
    recentRunsToggle: "最近の実測履歴を表示",
    refreshRuns: "更新",
    loadingRuns: "読み込み中...",
    noRecentRuns: "実測履歴はまだありません。",
    errEmptyUrl: "公開 HTTPS URL を入力してください。",
    errEmptyJson: "有効な A2A Agent Card JSON を貼り付けてください。",
    errInvalidJson: "JSON 構文エラー",
    errWorkerUnavailable:
      "ライブ計測には Worker API が必要です。詳細オプションでオフライン JSON を選択できます。",
    errBenchmarkGeneric: "ライブ実測を完了できませんでした。",
  },
  ko: {
    title: "A2A 에이전트 실시간 측정",
    subtitle: "공개 A2A 에이전트 URL을 입력해 프로토콜 준수, 응답 지연, 실제 실행 결과를 검증하세요.",
    urlPlaceholder: "https://a2abench.com 또는 Agent Card URL",
    runBenchmarkBtn: "측정 시작",
    runCardBtn: "카드 스캔",
    runJsonBtn: "JSON 검증",
    runningBtn: "측정 중...",
    tryPrefix: "예시:",
    advancedToggle: "고급 옵션 및 오프라인 검증",
    modeLabel: "모드",
    modeBenchmark: "6단계 실측",
    modeCard: "빠른 카드 스캔",
    modeJson: "오프라인 JSON",
    promptLabel: "사용자 지정 프롬프트",
    promptPlaceholder: "x402 결제를 지원하는 최저 지연 A2A 에이전트를 추천해 주세요.",
    keywordsLabel: "기대 키워드",
    keywordsPlaceholder: "A2A, stripe, x402",
    roundsLabel: "라운드",
    roundUnit: "회",
    sseLabel: "SSE 스트림",
    sseOn: "켜짐",
    sseOff: "꺼짐",
    headersLabel: "인증 / x402 / AP2 헤더",
    headersHint: "메모리에서만 전달되며 로그와 D1에 저장되지 않습니다.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "표시",
    hideSecret: "숨김",
    runningHint: "엣지에서 6단계 실시간 프로브 실행 중...",
    switchToCardAudit: "빠른 카드 스캔으로 전환",
    inspectSampleCardBtn: "샘플 카드 검사",
    statusExecutable: "온라인 실행 가능",
    statusX402Gated: "x402 결제 필요",
    statusAuthGated: "인증 필요",
    statusCardOnly: "카드 탐색 전용",
    statusDegraded: "성능 저하",
    statusUnreachable: "연결 불가",
    pillarPerformance: "성능",
    pillarFunctionality: "기능",
    pillarUsage: "사용성",
    copyJson: "JSON 복사",
    copied: "복사됨",
    rawRunJson: "원본 JSON",
    submitAgent: "등록 제출",
    stageTitles: {
      discovery: "1. 탐색 및 카드 스키마",
      wire_conformance: "2. JSON-RPC 2.0 규격",
      functionality: "3. 실시간 작업 실행 (message/send)",
      streaming_sse: "4. SSE 스트리밍 (TTFT)",
      performance: "5. 지연 및 처리량 측정",
      usage_security: "6. CORS, 안전성 및 x402",
    },
    stageShort: {
      discovery: "탐색",
      wire_conformance: "RPC",
      functionality: "실행",
      streaming_sse: "SSE",
      performance: "P50/P95",
      usage_security: "CORS/x402",
    },
    transcriptRequest: "요청",
    transcriptResponse: "응답",
    outputTitle: "실시간 응답",
    promptSentLabel: "프롬프트",
    authGatedHint:
      "인증 또는 HTTP 402 응답이 반환되었습니다. 고급 옵션에서 메모리 헤더를 입력해 재측정하세요.",
    assertionsLabel: "어서션",
    filterAll: "전체",
    filterIssues: "문제만",
    showRawCard: "agent-card.json 보기",
    hideRawCard: "agent-card.json 숨기기",
    provLiveEdge: "실시간 엣지",
    provIndexedSample: "샘플 카드",
    provLocalSchema: "오프라인 검증",
    httpsVerified: "TLS 유효",
    httpsUnverified: "미검증",
    unnamedAgent: "이름 없는 A2A 에이전트",
    recentRunsToggle: "최근 실측 기록 보기",
    refreshRuns: "새로고침",
    loadingRuns: "불러오는 중...",
    noRecentRuns: "기록된 실측 내역이 없습니다.",
    errEmptyUrl: "공개 HTTPS URL을 입력하세요.",
    errEmptyJson: "유효한 A2A Agent Card JSON을 붙여넣으세요.",
    errInvalidJson: "잘못된 JSON 구문",
    errWorkerUnavailable:
      "실시간 측정에는 Worker API가 필요합니다. 고급 옵션에서 오프라인 JSON을 이용하세요.",
    errBenchmarkGeneric: "실시간 벤치마크를 완료할 수 없습니다.",
  },
  pt: {
    title: "Benchmark A2A ao Vivo",
    subtitle: "Informe qualquer URL pública de agente A2A para validar conformidade, latência e execução real.",
    urlPlaceholder: "https://a2abench.com ou URL do Agent Card",
    runBenchmarkBtn: "Iniciar Teste",
    runCardBtn: "Escanear Cartão",
    runJsonBtn: "Validar JSON",
    runningBtn: "Testando...",
    tryPrefix: "Testar:",
    advancedToggle: "Opções avançadas e validação offline",
    modeLabel: "Modo",
    modeBenchmark: "Teste 6 Etapas",
    modeCard: "Scan Rápido",
    modeJson: "JSON Offline",
    promptLabel: "Prompt Personalizado",
    promptPlaceholder: "Recomende agentes A2A de baixa latência com suporte a x402.",
    keywordsLabel: "Palavras-chave esperadas",
    keywordsPlaceholder: "A2A, stripe, x402",
    roundsLabel: "Rodadas",
    roundUnit: "×",
    sseLabel: "Fluxo SSE",
    sseOn: "Ativo",
    sseOff: "Inativo",
    headersLabel: "Cabeçalhos Auth / x402 / AP2",
    headersHint: "Apenas em memória — removidos de logs e do D1.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "Mostrar",
    hideSecret: "Ocultar",
    runningHint: "Executando sondagens em 6 etapas na borda...",
    switchToCardAudit: "Tentar Scan Rápido de Cartão",
    inspectSampleCardBtn: "Inspecionar Amostra",
    statusExecutable: "Executável Online",
    statusX402Gated: "Pagamento x402",
    statusAuthGated: "Requer Auth",
    statusCardOnly: "Somente Descoberta",
    statusDegraded: "Degradado",
    statusUnreachable: "Inacessível",
    pillarPerformance: "Desempenho",
    pillarFunctionality: "Função",
    pillarUsage: "Uso",
    copyJson: "Copiar JSON",
    copied: "Copiado",
    rawRunJson: "JSON Bruto",
    submitAgent: "Enviar ao Índice",
    stageTitles: {
      discovery: "1. Descoberta & Esquema Card",
      wire_conformance: "2. Conformidade JSON-RPC 2.0",
      functionality: "3. Execução ao Vivo (message/send)",
      streaming_sse: "4. Streaming SSE (TTFT)",
      performance: "5. Latência & Vazão",
      usage_security: "6. CORS, Segurança & x402",
    },
    stageShort: {
      discovery: "Descoberta",
      wire_conformance: "Wire",
      functionality: "Execução",
      streaming_sse: "SSE",
      performance: "P50/P95",
      usage_security: "CORS/x402",
    },
    transcriptRequest: "Requisição",
    transcriptResponse: "Resposta",
    outputTitle: "Resposta ao Vivo",
    promptSentLabel: "Prompt",
    authGatedHint:
      "O endpoint retornou desafio Auth ou HTTP 402. Informe os cabeçalhos em Opções Avançadas.",
    assertionsLabel: "Asserções",
    filterAll: "Todos",
    filterIssues: "Alertas",
    showRawCard: "Mostrar agent-card.json",
    hideRawCard: "Ocultar agent-card.json",
    provLiveEdge: "Edge ao Vivo",
    provIndexedSample: "Amostra Indexada",
    provLocalSchema: "Validação Local",
    httpsVerified: "TLS válido",
    httpsUnverified: "Não verificado",
    unnamedAgent: "Agente A2A sem nome",
    recentRunsToggle: "Ver execuções recentes",
    refreshRuns: "Atualizar",
    loadingRuns: "Carregando...",
    noRecentRuns: "Nenhuma execução recente registrada.",
    errEmptyUrl: "Informe uma URL HTTPS pública.",
    errEmptyJson: "Cole um objeto JSON Agent Card válido.",
    errInvalidJson: "Sintaxe JSON inválida",
    errWorkerUnavailable:
      "O teste ao vivo requer a API Worker. Use JSON Offline em Opções Avançadas.",
    errBenchmarkGeneric: "Não foi possível concluir o benchmark ao vivo.",
  },
  ar: {
    title: "القياس المباشر لوكلاء A2A",
    subtitle: "أدخل رابط أي وكيل A2A عام للتحقق من توافق البروتوكول وزمن الاستجابة والتنفيذ الفعلي.",
    urlPlaceholder: "https://a2abench.com أو رابط بطاقة الوكيل",
    runBenchmarkBtn: "بدء القياس",
    runCardBtn: "فحص البطاقة",
    runJsonBtn: "تحقق من JSON",
    runningBtn: "جارٍ الفحص...",
    tryPrefix: "جرّب:",
    advancedToggle: "خيارات متقدمة والتحقق دون اتصال",
    modeLabel: "الوضع",
    modeBenchmark: "قياس من 6 مراحل",
    modeCard: "فحص سريع للبطاقة",
    modeJson: "JSON دون اتصال",
    promptLabel: "أمر اختبار مخصص",
    promptPlaceholder: "رشّح أسرع وكلاء A2A الداعمين لمدفوعات x402.",
    keywordsLabel: "الكلمات المفتاحية المتوقعة",
    keywordsPlaceholder: "A2A, stripe, x402",
    roundsLabel: "الجولات",
    roundUnit: "×",
    sseLabel: "بث SSE",
    sseOn: "مفعّل",
    sseOff: "متوقف",
    headersLabel: "ترويسات Auth / x402 / AP2",
    headersHint: "في الذاكرة فقط — تُحذف تلقائياً من السجلات وقاعدة D1.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "إظهار",
    hideSecret: "إخفاء",
    runningHint: "جارٍ تنفيذ فحص الحافة من 6 مراحل...",
    switchToCardAudit: "تجربة فحص البطاقة السريع بدلاً من ذلك",
    inspectSampleCardBtn: "فحص العينة المفهرسة",
    statusExecutable: "قابل للتنفيذ مباشرة",
    statusX402Gated: "بوابة دفع x402",
    statusAuthGated: "يتطلب مصادقة",
    statusCardOnly: "بطاقة اكتشاف فقط",
    statusDegraded: "أداء متدهور",
    statusUnreachable: "غير قابل للوصول",
    pillarPerformance: "الأداء",
    pillarFunctionality: "الوظائف",
    pillarUsage: "الاستخدام",
    copyJson: "نسخ JSON",
    copied: "تم النسخ",
    rawRunJson: "JSON الخام",
    submitAgent: "إرسال للفهرس",
    stageTitles: {
      discovery: "1. الاكتشاف ومخطط البطاقة",
      wire_conformance: "2. مطابقة JSON-RPC 2.0",
      functionality: "3. التنفيذ المباشر (message/send)",
      streaming_sse: "4. البث الفوري SSE (TTFT)",
      performance: "5. زمن الاستجابة والإنتاجية",
      usage_security: "6. CORS والأمان وx402",
    },
    stageShort: {
      discovery: "الاكتشاف",
      wire_conformance: "البروتوكول",
      functionality: "التنفيذ",
      streaming_sse: "SSE",
      performance: "P50/P95",
      usage_security: "CORS/x402",
    },
    transcriptRequest: "الطلب",
    transcriptResponse: "الاستجابة",
    outputTitle: "الاستجابة المباشرة",
    promptSentLabel: "الأمر",
    authGatedHint:
      "أعادت نقطة النهاية تحدي مصادقة أو HTTP 402. أضف ترويسات الذاكرة من الخيارات المتقدمة.",
    assertionsLabel: "التأكيدات",
    filterAll: "الكل",
    filterIssues: "التنبيهات",
    showRawCard: "عرض agent-card.json",
    hideRawCard: "إخفاء agent-card.json",
    provLiveEdge: "حافة مباشرة",
    provIndexedSample: "عينة مفهرسة",
    provLocalSchema: "تحقق محلي",
    httpsVerified: "TLS صالح",
    httpsUnverified: "غير موثّق",
    unnamedAgent: "وكيل A2A بدون اسم",
    recentRunsToggle: "عرض أحدث القياسات المباشرة",
    refreshRuns: "تحديث",
    loadingRuns: "جارٍ التحميل...",
    noRecentRuns: "لا توجد قياسات مسجلة بعد.",
    errEmptyUrl: "أدخل رابط HTTPS عام للوكيل أو لبطاقة Agent Card.",
    errEmptyJson: "الصق كائن JSON صالحاً لبطاقة A2A Agent Card.",
    errInvalidJson: "صياغة JSON غير صالحة",
    errWorkerUnavailable:
      "يتطلب القياس المباشر واجهة Worker API. استخدم JSON دون اتصال من الخيارات المتقدمة.",
    errBenchmarkGeneric: "تعذر إكمال القياس المباشر لهذا الهدف.",
  },
};

const STAGE_ORDER: readonly BenchmarkStageId[] = [
  "discovery",
  "wire_conformance",
  "functionality",
  "streaming_sse",
  "performance",
  "usage_security",
] as const;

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

function getConnectivityDot(status: ConnectivityStatus): string {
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

function getConnectivityLabel(status: ConnectivityStatus, t: LabI18n): string {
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

function isLiveServerSample(agent: InspectorSampleAgent): boolean {
  return (
    agent.slug === "a2abench-live-evaluator" ||
    agent.cardUrl.toLowerCase().startsWith("https://a2abench.com/")
  );
}

function shortSampleLabel(agent: InspectorSampleAgent): string {
  if (isLiveServerSample(agent)) return "A2ABench";
  const lower = agent.slug.toLowerCase();
  if (lower.includes("amplitude")) return "Amplitude";
  if (lower.includes("mandateshield")) return "MandateShield";
  if (lower.includes("agentcard")) return "AgentCard.net";
  if (lower.includes("quicknode")) return "QuickNode";
  if (lower.includes("cogdepot")) return "cogDepot";
  if (lower.includes("cloudflare")) return "Cloudflare";
  return agent.name.split(" ").slice(0, 2).join(" ");
}

function normalizeGrade(raw: unknown): Grade {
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

function normalizeTier(raw: unknown): VerificationTier {
  if (raw === "L2" || raw === "L1" || raw === "L0") return raw;
  return "L0";
}

function isFullLiveBenchmarkResult(raw: unknown): raw is LiveBenchmarkResult {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
  const r = raw as Record<string, unknown>;
  return (
    typeof r.runId === "string" &&
    typeof r.overallScore === "number" &&
    Array.isArray(r.stages) &&
    typeof r.verdicts === "object" &&
    r.verdicts !== null &&
    typeof r.performance === "object" &&
    r.performance !== null &&
    typeof r.functionality === "object" &&
    r.functionality !== null &&
    typeof r.usage === "object" &&
    r.usage !== null
  );
}

function extractBenchmarkFromPayload(payload: unknown): LiveBenchmarkResult | null {
  if (!payload || typeof payload !== "object") return null;
  if (isFullLiveBenchmarkResult(payload)) return payload;
  const obj = payload as Record<string, unknown>;
  for (const key of ["result", "benchmark", "run", "data"]) {
    const candidate = obj[key];
    if (isFullLiveBenchmarkResult(candidate)) return candidate;
  }
  if (typeof obj.resultJson === "string" || typeof obj.result_json === "string") {
    try {
      const parsed = JSON.parse(String(obj.resultJson ?? obj.result_json)) as unknown;
      if (isFullLiveBenchmarkResult(parsed)) return parsed;
    } catch {
      // ignore invalid nested json
    }
  }
  return null;
}

function normalizeRunSummary(raw: unknown): NormalizedRunSummary | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;

  if (isFullLiveBenchmarkResult(r)) {
    return {
      runId: r.runId,
      agentName: r.agentName,
      agentSlug: r.agentSlug,
      targetUrl: r.targetUrl,
      resolvedCardUrl: r.resolvedCardUrl,
      overallScore: r.overallScore,
      grade: r.grade,
      recommendedTier: r.recommendedTier,
      performanceScore: r.verdicts.performance,
      functionalityScore: r.verdicts.functionality,
      usageScore: r.verdicts.usage,
      p50Ms: r.performance.p50Ms,
      p95Ms: r.performance.p95Ms,
      sseTtftMs: r.performance.sseTtftMs,
      executedAt: r.executedAt,
      fullResult: r,
    };
  }

  let parsedFull: LiveBenchmarkResult | undefined;
  if (typeof r.resultJson === "string" || typeof r.result_json === "string") {
    try {
      const candidate = JSON.parse(String(r.resultJson ?? r.result_json)) as unknown;
      if (isFullLiveBenchmarkResult(candidate)) {
        parsedFull = candidate;
      }
    } catch {
      // ignore
    }
  } else if (isFullLiveBenchmarkResult(r.result)) {
    parsedFull = r.result;
  }

  const runId =
    typeof r.runId === "string"
      ? r.runId
      : typeof r.run_id === "string"
        ? r.run_id
        : typeof r.id === "string"
          ? r.id
          : parsedFull?.runId;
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

  const targetUrl = String(r.targetUrl ?? r.target_url ?? parsedFull?.targetUrl ?? "");
  const resolvedCardUrl = String(
    r.resolvedCardUrl ?? r.resolved_card_url ?? parsedFull?.resolvedCardUrl ?? ""
  );
  const agentSlug =
    typeof r.agentSlug === "string"
      ? r.agentSlug
      : typeof r.agent_slug === "string"
        ? r.agent_slug
        : parsedFull?.agentSlug ?? null;

  let derivedHost = "";
  try {
    derivedHost = new URL(targetUrl || resolvedCardUrl).hostname;
  } catch {
    derivedHost = "";
  }

  const rawName = r.agentName ?? r.agent_name ?? parsedFull?.agentName;
  const agentName =
    typeof rawName === "string" && rawName.trim()
      ? rawName.trim()
      : agentSlug === "a2abench-live-evaluator" || derivedHost === "a2abench.com"
        ? "A2ABench Live Server"
        : agentSlug
          ? agentSlug
              .split("-")
              .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
              .join(" ")
          : derivedHost || "A2A Agent";

  return {
    runId,
    agentName,
    agentSlug,
    targetUrl,
    resolvedCardUrl,
    overallScore: toNum(r.overallScore ?? r.overall_score ?? parsedFull?.overallScore, 0),
    grade: normalizeGrade(r.grade ?? parsedFull?.grade),
    recommendedTier: normalizeTier(
      r.recommendedTier ?? r.recommended_tier ?? parsedFull?.recommendedTier
    ),
    performanceScore: toNum(
      verdicts?.performance ??
        scoresObj?.performance ??
        r.performanceScore ??
        r.score_performance ??
        r.performance_score ??
        parsedFull?.verdicts.performance,
      0
    ),
    functionalityScore: toNum(
      verdicts?.functionality ??
        scoresObj?.functionality ??
        r.functionalityScore ??
        r.score_functionality ??
        r.functionality_score ??
        parsedFull?.verdicts.functionality,
      0
    ),
    usageScore: toNum(
      verdicts?.usage ??
        scoresObj?.usage ??
        r.usageScore ??
        r.score_usage ??
        r.usage_score ??
        parsedFull?.verdicts.usage,
      0
    ),
    p50Ms: toNum(
      perf?.p50Ms ??
        r.rpcP50Ms ??
        r.rpc_p50_ms ??
        r.p50Ms ??
        r.p50_ms ??
        parsedFull?.performance.p50Ms,
      0
    ),
    p95Ms: toNum(
      perf?.p95Ms ??
        r.rpcP95Ms ??
        r.rpc_p95_ms ??
        r.p95Ms ??
        r.p95_ms ??
        parsedFull?.performance.p95Ms,
      0
    ),
    sseTtftMs: toNullableNum(
      perf?.sseTtftMs ?? r.sseTtftMs ?? r.sse_ttft_ms ?? parsedFull?.performance.sseTtftMs
    ),
    executedAt: String(
      r.executedAt ?? r.executed_at ?? r.createdAt ?? r.created_at ?? parsedFull?.executedAt ?? ""
    ),
    fullResult: parsedFull,
  };
}

function formatUtcCompact(iso: string): string {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace("T", " ");
  return `${d.toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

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

export default function LiveInspectorTool({
  locale,
  messages,
  sampleAgents,
}: LiveInspectorToolProps) {
  const t = LAB_I18N[locale];
  const labels = evidenceMessages[locale];

  // Core inputs & mode (default: benchmark)
  const [mode, setMode] = useState<LabMode>("benchmark");
  const [mcpInitialUrl, setMcpInitialUrl] = useState<string>("");
  const [urlInput, setUrlInput] = useState("");
  const [jsonInput, setJsonInput] = useState("");
  const [promptInput, setPromptInput] = useState("");
  const [keywordsInput, setKeywordsInput] = useState("");
  const [rounds, setRounds] = useState<1 | 3 | 5>(3);
  const [testStreaming, setTestStreaming] = useState(true);

  // Single unified Advanced Options drawer (CLOSED by default)
  const [advancedOpen, setAdvancedOpen] = useState(false);

  // In-memory headers (never logged or persisted)
  const [authHeader, setAuthHeader] = useState("");
  const [paymentHeader, setPaymentHeader] = useState("");
  const [mandateHeader, setMandateHeader] = useState("");
  const [revealSecrets, setRevealSecrets] = useState(false);

  // Loading & errors
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [errorHint, setErrorHint] = useState<string | null>(null);
  const [fallbackSample, setFallbackSample] = useState<InspectorSampleAgent | null>(null);

  // Results
  const [benchmarkResult, setBenchmarkResult] = useState<LiveBenchmarkResult | null>(null);
  const [cardResult, setCardResult] = useState<A2ACardInspectionResult | null>(null);
  const [provenance, setProvenance] = useState<ProvenanceMode | null>(null);

  // Result view controls (ALL stages collapsed by default!)
  const [expandedStages, setExpandedStages] = useState<Record<string, boolean>>({});
  const [checkFilter, setCheckFilter] = useState<CheckFilter>("all");
  const [rawCardOpen, setRawCardOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Recent D1 runs (COLLAPSED by default!)
  const [recentRunsOpen, setRecentRunsOpen] = useState(false);
  const [recentRuns, setRecentRuns] = useState<NormalizedRunSummary[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [loadingRunId, setLoadingRunId] = useState<string | null>(null);

  const didAutoRun = useRef(false);

  // Curated 5 clickable example targets: A2ABench, Amplitude, MandateShield, AgentCard.net, QuickNode
  const quickTargets = useMemo(() => {
    const liveServer =
      sampleAgents.find((a) => isLiveServerSample(a)) ?? {
        slug: "a2abench-live-evaluator",
        name: "A2ABench Live Server",
        cardUrl: LIVE_SERVER_CARD_URL,
        sampleCard: {
          name: "A2ABench Evaluation & Trust Index Agent",
          url: `${LIVE_SERVER_URL}/a2a/rpc`,
          version: "1.0.0",
          capabilities: { streaming: true },
        },
      };

    const preferredOrder = ["amplitude", "mandateshield", "agentcard", "quicknode"];
    const rest: InspectorSampleAgent[] = [];
    for (const token of preferredOrder) {
      const found = sampleAgents.find(
        (a) =>
          !isLiveServerSample(a) &&
          (a.slug.toLowerCase().includes(token) || a.name.toLowerCase().includes(token)) &&
          !rest.some((p) => p.slug === a.slug)
      );
      if (found) rest.push(found);
    }
    for (const a of sampleAgents) {
      if (rest.length >= 4) break;
      if (!isLiveServerSample(a) && !rest.some((p) => p.slug === a.slug)) {
        rest.push(a);
      }
    }
    return [liveServer, ...rest];
  }, [sampleAgents]);

  const findMatchingSample = useCallback(
    (targetUrl: string): InspectorSampleAgent | undefined => {
      const normalized = targetUrl.trim().toLowerCase().replace(/\/+$/, "");
      if (!normalized) return undefined;
      const withProto = /^https?:\/\//i.test(normalized) ? normalized : `https://${normalized}`;
      return quickTargets.find((a) => {
        const cardNorm = a.cardUrl.toLowerCase().replace(/\/+$/, "");
        if (cardNorm === withProto) return true;
        try {
          return new URL(a.cardUrl).hostname === new URL(withProto).hostname;
        } catch {
          return false;
        }
      });
    },
    [quickTargets]
  );

  const fetchRecentRuns = useCallback(async () => {
    setRunsLoading(true);
    try {
      const res = await fetch("/api/v1/benchmark/runs?limit=6", {
        headers: { Accept: "application/json" },
      });
      const contentType = res.headers.get("content-type") ?? "";
      if (!res.ok || !contentType.includes("application/json")) {
        setRunsLoading(false);
        return;
      }
      const data = (await res.json()) as unknown;
      let rawList: unknown[] = [];
      if (Array.isArray(data)) {
        rawList = data;
      } else if (data && typeof data === "object") {
        const obj = data as Record<string, unknown>;
        if (Array.isArray(obj.runs)) rawList = obj.runs;
        else if (Array.isArray(obj.results)) rawList = obj.results;
        else if (Array.isArray(obj.items)) rawList = obj.items;
      }
      const normalized = rawList
        .map(normalizeRunSummary)
        .filter((item): item is NormalizedRunSummary => item !== null);
      setRecentRuns(normalized);
    } catch {
      // Static preview or offline — gracefully leave empty
    } finally {
      setRunsLoading(false);
    }
  }, []);

  const applyLoadedBenchmark = useCallback((resObj: LiveBenchmarkResult) => {
    setBenchmarkResult(resObj);
    // All 6 stages collapsed by default — click any row to inspect details & transcripts
    setExpandedStages({});
  }, []);

  const runLiveBenchmark = useCallback(
    async (
      targetUrl: string,
      overrides?: {
        prompt?: string;
        keywords?: string;
        rounds?: 1 | 3 | 5;
        testStreaming?: boolean;
      }
    ) => {
      const trimmed = targetUrl.trim();
      if (!trimmed) {
        setErrorMsg(t.errEmptyUrl);
        return;
      }

      setLoading(true);
      setBenchmarkResult(null);
      setCardResult(null);
      setErrorMsg(null);
      setErrorHint(null);
      setFallbackSample(null);

      const matched = findMatchingSample(trimmed);
      const effectivePrompt = (overrides?.prompt ?? promptInput).trim();
      const effectiveKeywordsRaw = (overrides?.keywords ?? keywordsInput).trim();
      const expectedKeywords = effectiveKeywordsRaw
        ? effectiveKeywordsRaw
            .split(",")
            .map((k) => k.trim())
            .filter(Boolean)
        : [];
      const effectiveRounds = overrides?.rounds ?? rounds;
      const effectiveStreaming = overrides?.testStreaming ?? testStreaming;

      try {
        const payload: Record<string, unknown> = {
          url: trimmed,
          rounds: effectiveRounds,
          testStreaming: effectiveStreaming,
        };
        if (effectivePrompt) payload.prompt = effectivePrompt;
        if (expectedKeywords.length > 0) payload.expectedKeywords = expectedKeywords;
        if (authHeader.trim()) payload.authHeader = authHeader.trim();
        if (paymentHeader.trim()) payload.paymentHeader = paymentHeader.trim();
        if (mandateHeader.trim()) payload.mandateHeader = mandateHeader.trim();

        const res = await fetch("/api/v1/benchmark/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload),
        });

        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("application/json")) {
          throw new Error("STATIC_PREVIEW_NO_WORKER");
        }

        const data = (await res.json()) as Record<string, unknown>;
        const extracted = extractBenchmarkFromPayload(data);

        if (res.ok && extracted) {
          applyLoadedBenchmark(extracted);
          setLoading(false);
          void fetchRecentRuns();
          return;
        }

        setErrorMsg(t.errBenchmarkGeneric);
        setErrorHint([data.error, data.hint].filter((value) => typeof value === "string").join(" ") || null);
        if (matched) setFallbackSample(matched);
        setLoading(false);
      } catch {
        setErrorMsg(t.errBenchmarkGeneric);
        setErrorHint(t.errWorkerUnavailable);
        if (matched) setFallbackSample(matched);
        setLoading(false);
      }
    },
    [
      applyLoadedBenchmark,
      authHeader,
      fetchRecentRuns,
      findMatchingSample,
      keywordsInput,
      mandateHeader,
      paymentHeader,
      promptInput,
      rounds,
      t.errBenchmarkGeneric,
      t.errEmptyUrl,
      t.errWorkerUnavailable,
      testStreaming,
    ]
  );

  const runUrlInspection = useCallback(
    async (targetUrl: string, allowSampleFallback: boolean) => {
      const trimmed = targetUrl.trim();
      if (!trimmed) {
        setErrorMsg(t.errEmptyUrl);
        return;
      }

      setLoading(true);
      setBenchmarkResult(null);
      setCardResult(null);
      setErrorMsg(null);
      setErrorHint(null);
      setFallbackSample(null);

      const matched = findMatchingSample(trimmed);

      try {
        const res = await fetch("/api/v1/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            url: trimmed,
            demo: allowSampleFallback,
          }),
        });

        const contentType = res.headers.get("content-type") ?? "";
        if (!contentType.includes("application/json")) {
          throw new Error("STATIC_PREVIEW_NO_WORKER");
        }

        const data = (await res.json()) as InspectApiSuccess | InspectApiFailure;

        if (res.ok && data.ok && data.inspection) {
          setCardResult(data.inspection);
          setCheckFilter("all");
          setRawCardOpen(false);
          if (data.mode === "live_probe") setProvenance("live_edge");
          else if (data.mode === "demo_seed_card") setProvenance("indexed_sample");
          else setProvenance("local_schema");
          setLoading(false);
          return;
        }

        const failure = data as InspectApiFailure;
        setErrorMsg(messages.inspector.errorGeneric);
        setErrorHint([failure.error, failure.hint].filter(Boolean).join(" ") || null);
        if (matched) setFallbackSample(matched);
        setLoading(false);
      } catch {
        if (matched) {
          const localAudit = inspectAgentCardObject({
            inputUrl: trimmed,
            resolvedCardUrl: matched.cardUrl,
            card: matched.sampleCard,
            fetchedLive: false,
            httpStatus: 200,
            ttfbMs: 0,
            tlsValid: trimmed.startsWith("https://"),
          });
          setCardResult(localAudit);
          setCheckFilter("all");
          setRawCardOpen(false);
          setProvenance("local_schema");
          setLoading(false);
          return;
        }

        setErrorMsg(messages.inspector.errorGeneric);
        setErrorHint(t.errWorkerUnavailable);
        setLoading(false);
      }
    },
    [findMatchingSample, messages.inspector.errorGeneric, t.errEmptyUrl, t.errWorkerUnavailable]
  );

  const runJsonInspection = useCallback(
    async (rawText: string, sourceUrl?: string) => {
      const trimmed = rawText.trim();
      if (!trimmed) {
        setErrorMsg(t.errEmptyJson);
        return;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch (err) {
        setErrorMsg(t.errInvalidJson);
        setErrorHint(err instanceof Error ? err.message : null);
        return;
      }

      setLoading(true);
      setBenchmarkResult(null);
      setCardResult(null);
      setErrorMsg(null);
      setErrorHint(null);
      setFallbackSample(null);

      // Offline JSON stays in the browser. No HTTP response or TLS result is implied.
      const resolved = sourceUrl || "inline://agent-card.json";
      const localAudit = inspectAgentCardObject({
        inputUrl: resolved,
        resolvedCardUrl: resolved,
        card: parsed,
        fetchedLive: false,
        httpStatus: 0,
        ttfbMs: 0,
        tlsValid: false,
      });
      setCardResult(localAudit);
      setCheckFilter("all");
      setRawCardOpen(false);
      setProvenance("local_schema");
      setLoading(false);
    },
    [t.errEmptyJson, t.errInvalidJson]
  );

  const loadHistoricalRun = useCallback(
    async (summary: NormalizedRunSummary) => {
      setErrorMsg(null);
      setErrorHint(null);
      setMode("benchmark");
      if (summary.targetUrl) {
        setUrlInput(summary.targetUrl);
      } else if (summary.resolvedCardUrl) {
        setUrlInput(summary.resolvedCardUrl);
      }

      if (summary.fullResult) {
        applyLoadedBenchmark(summary.fullResult);
        return;
      }

      setLoadingRunId(summary.runId);
      try {
        const res = await fetch(
          `/api/v1/benchmark/runs/${encodeURIComponent(summary.runId)}`,
          { headers: { Accept: "application/json" } }
        );
        const contentType = res.headers.get("content-type") ?? "";
        if (res.ok && contentType.includes("application/json")) {
          const data = (await res.json()) as unknown;
          const extracted = extractBenchmarkFromPayload(data);
          if (extracted) {
            applyLoadedBenchmark(extracted);
            setLoadingRunId(null);
            return;
          }
        }
        setErrorMsg(t.errBenchmarkGeneric);
      } catch {
        setErrorMsg(t.errBenchmarkGeneric);
      } finally {
        setLoadingRunId(null);
      }
    },
    [applyLoadedBenchmark, t.errBenchmarkGeneric]
  );

  // Mount: fetch recent D1 runs + handle ?url=, ?mode=benchmark|card|json, ?runId=
  useEffect(() => {
    void fetchRecentRuns();

    if (didAutoRun.current) return;
    didAutoRun.current = true;

    const params = new URLSearchParams(window.location.search);
    const paramMode = (params.get("mode") || "").trim().toLowerCase();
    const paramUrl = (params.get("url") || "").trim();
    const paramRunId = (params.get("runId") || "").trim();

    let initialMode: LabMode = "benchmark";
    if (paramMode === "card") initialMode = "card";
    else if (paramMode === "json") initialMode = "json";
    else if (paramMode === "mcp") initialMode = "mcp";
    else if (paramMode === "benchmark") initialMode = "benchmark";

    setMode(initialMode);
    if (initialMode === "mcp" && paramUrl) {
      setMcpInitialUrl(paramUrl);
    }

    if (paramRunId) {
      setLoadingRunId(paramRunId);
      void (async () => {
        try {
          const res = await fetch(
            `/api/v1/benchmark/runs/${encodeURIComponent(paramRunId)}`,
            { headers: { Accept: "application/json" } }
          );
          const ct = res.headers.get("content-type") ?? "";
          if (res.ok && ct.includes("application/json")) {
            const payload = (await res.json()) as unknown;
            const extracted = extractBenchmarkFromPayload(payload);
            if (extracted) {
              setUrlInput(extracted.targetUrl || extracted.resolvedCardUrl);
              applyLoadedBenchmark(extracted);
            }
          }
        } catch {
          // ignore
        } finally {
          setLoadingRunId(null);
        }
      })();
      return;
    }

    if (paramUrl && initialMode !== "mcp") {
      setUrlInput(paramUrl);
      if (initialMode === "card") {
        const isKnownSample = Boolean(findMatchingSample(paramUrl));
        void runUrlInspection(paramUrl, isKnownSample);
      } else if (initialMode === "benchmark") {
        void runLiveBenchmark(paramUrl);
      }
    }
  }, [
    applyLoadedBenchmark,
    fetchRecentRuns,
    findMatchingSample,
    runLiveBenchmark,
    runUrlInspection,
  ]);

  const changeMode = (next: LabMode) => {
    if (next === mode) return;
    const url = new URL(window.location.href);
    url.searchParams.set("mode", next);
    url.searchParams.delete("runId");
    url.searchParams.delete("url");
    window.history.replaceState(window.history.state, "", url);
    setMode(next);
    setMcpInitialUrl("");
    setErrorMsg(null);
    setErrorHint(null);
    setCardResult(null);
    setBenchmarkResult(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === "benchmark") {
      void runLiveBenchmark(urlInput || LIVE_SERVER_URL);
    } else if (mode === "card") {
      const isKnownSample = Boolean(findMatchingSample(urlInput));
      void runUrlInspection(urlInput, isKnownSample);
    } else {
      void runJsonInspection(jsonInput);
    }
  };

  const handleSampleClick = (sample: InspectorSampleAgent) => {
    if (mode === "benchmark") {
      const target = isLiveServerSample(sample) ? LIVE_SERVER_URL : sample.cardUrl;
      setUrlInput(target);
      void runLiveBenchmark(target);
    } else if (mode === "card") {
      setUrlInput(sample.cardUrl);
      void runUrlInspection(sample.cardUrl, true);
    } else {
      const formatted = JSON.stringify(sample.sampleCard, null, 2);
      setJsonInput(formatted);
      void runJsonInspection(formatted, sample.cardUrl);
    }
  };

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement("textarea");
      el.value = value;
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

  const benchmarkConnectivityStatus: ConnectivityStatus = useMemo(() => {
    if (!benchmarkResult) return "card_only_discovery";
    if (benchmarkResult.connectivity?.status) return benchmarkResult.connectivity.status;
    if (benchmarkResult.functionality.taskExecuted) return "online_executable";
    if (benchmarkResult.usage.x402ChallengeDetected) return "online_x402_gated";
    if (benchmarkResult.functionality.authOrPaymentGated) return "online_auth_gated";
    return "card_only_discovery";
  }, [benchmarkResult]);

  const checkCounts = useMemo(() => {
    const checks = cardResult?.checks.filter((check) => cardResult.fetchedLive || check.id !== "tls-transport") ?? [];
    return {
      all: checks.length,
      issues: checks.filter((c) => c.status !== "pass").length,
      passed: checks.filter((c) => c.status === "pass").length,
    };
  }, [cardResult]);

  const filteredChecks = useMemo((): InspectionCheck[] => {
    const checks = cardResult?.checks.filter((check) => cardResult.fetchedLive || check.id !== "tls-transport") ?? [];
    return checkFilter === "issues" ? checks.filter((c) => c.status !== "pass") : checks;
  }, [cardResult, checkFilter]);

  const highlightedCard = useMemo(
    () => (cardResult?.rawCard ? renderHighlightedJson(cardResult.rawCard) : null),
    [cardResult]
  );

  const hasCustomOptions =
    mode !== "benchmark" ||
    promptInput.trim().length > 0 ||
    keywordsInput.trim().length > 0 ||
    rounds !== 3 ||
    !testStreaming ||
    authHeader.trim().length > 0 ||
    paymentHeader.trim().length > 0 ||
    mandateHeader.trim().length > 0;

  const benchmarkSubmitHref =
    benchmarkResult && benchmarkResult.resolvedCardUrl
      ? localizePath(locale, `/submit?url=${encodeURIComponent(benchmarkResult.resolvedCardUrl)}`)
      : localizePath(locale, "/submit");

  const cardSubmitHref =
    cardResult &&
    cardResult.resolvedCardUrl &&
    !cardResult.resolvedCardUrl.startsWith("inline://")
      ? localizePath(locale, `/submit?url=${encodeURIComponent(cardResult.resolvedCardUrl)}`)
      : localizePath(locale, "/submit");

  const hasOutputPreview = Boolean(benchmarkResult?.functionality.outputPreview.trim());
  const hasAssertions = Boolean(
    benchmarkResult && benchmarkResult.functionality.assertionDetails.length > 0
  );

  return (
    <div className="space-y-12">
      {/* =====================================================================
       * 1. GOOGLE-SEARCH-LEVEL CALM UPFRONT FOCUS
       * ===================================================================== */}
      <section className="max-w-3xl mx-auto space-y-6 pt-2 sm:pt-6">
        {/* Clean Concise Heading + 1-Line Subtitle (ZERO eyebrow pill) */}
        <header className="text-center space-y-2.5">
          <h1 className="text-[28px] sm:text-[36px] font-semibold tracking-[-0.028em] leading-[1.18] text-[var(--text-primary)]">
            {mode === "mcp" ? labels.mcpTitle : t.title}
          </h1>
          <p className="text-[15px] leading-[1.68] text-[var(--text-secondary)]">
            {mode === "mcp" ? labels.mcpIntro : t.subtitle}
          </p>
          {/* Calm Top-Level Protocol Switcher: A2A 1.0 vs MCP Streamable HTTP */}
          <div className="pt-2 flex justify-center">
            <div
              role="tablist"
              aria-label={labels.protocol}
              className="apple-segmented inline-flex items-center gap-0.5"
            >
              <button
                type="button"
                role="tab"
                disabled={loading}
                aria-selected={mode !== "mcp"}
                onClick={() => {
                  if (mode === "mcp") changeMode("benchmark");
                }}
                className={`px-4 py-1.5 rounded-[7px] text-[13px] transition-all cursor-pointer ${
                  mode !== "mcp"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                }`}
              >
                A2A
              </button>
              <button
                type="button"
                role="tab"
                disabled={loading}
                aria-selected={mode === "mcp"}
                onClick={() => changeMode("mcp")}
                className={`px-4 py-1.5 rounded-[7px] text-[13px] transition-all cursor-pointer ${
                  mode === "mcp"
                    ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                    : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                }`}
              >
                MCP
              </button>
            </div>
          </div>
        </header>

        {/* Primary Input Form: ONE Centered URL Bar + ONE Meituan Yellow CTA (A2A modes) */}
        {mode !== "mcp" && (
        <form onSubmit={handleSubmit} className="space-y-4">
          {mode !== "json" ? (
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 p-1.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] focus-within:border-[var(--text-primary)] transition-colors">
              <input
                type="url"
                dir="ltr"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={t.urlPlaceholder}
                aria-label={t.title}
                className="flex-1 min-w-0 h-11 px-3.5 bg-transparent border-0 focus:outline-none text-[14px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
              />
              <button
                type="submit"
                disabled={loading}
                className="btn-brand h-11 px-6 rounded-xl text-[14px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
              >
                {loading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{t.runningBtn}</span>
                  </>
                ) : (
                  <>
                    <span>{mode === "card" ? t.runCardBtn : t.runBenchmarkBtn}</span>
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                dir="ltr"
                rows={8}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder={messages.inspector.jsonPlaceholder}
                aria-label={t.modeJson}
                className="w-full p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] focus:border-[var(--text-primary)] focus:outline-none text-[13px] font-mono leading-[1.68] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
              />
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={loading}
                  className="btn-brand h-11 px-6 rounded-xl text-[14px] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {loading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>{t.runningBtn}</span>
                    </>
                  ) : (
                    <>
                      <span>{t.runJsonBtn}</span>
                      <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* 1 Quiet Single Text Line of Clickable Examples (ZERO Pill Boxes!) */}
          {quickTargets.length > 0 && !(mode === "benchmark" && (authHeader || paymentHeader || mandateHeader)) && (
            <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[13px] text-[var(--text-tertiary)]">
              <span>{t.tryPrefix}</span>
              {quickTargets.map((sample, idx) => (
                <React.Fragment key={sample.slug}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => handleSampleClick(sample)}
                    className="text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline underline-offset-4 transition-colors cursor-pointer"
                  >
                    {shortSampleLabel(sample)}
                  </button>
                </React.Fragment>
              ))}
            </div>
          )}

          {/* ONE Quiet Collapsible Toggle: Advanced Options & Offline Validation (CLOSED by default) */}
          <div className="flex justify-center pt-1">
            <button
              type="button"
              aria-expanded={advancedOpen}
              onClick={() => setAdvancedOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t.advancedToggle}</span>
              {hasCustomOptions && (
                <span
                  aria-hidden="true"
                  className="w-1.5 h-1.5 rounded-full bg-[#D4A800] dark:bg-[var(--brand-yellow)]"
                />
              )}
              <ChevronDown
                className={`w-3.5 h-3.5 transition-transform duration-150 ${
                  advancedOpen ? "rotate-180" : ""
                }`}
              />
            </button>
          </div>

          {/* Collapsed Power-User Drawer */}
          {advancedOpen && (
            <div className="p-5 sm:p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-5 text-start">
              {/* Mode Switcher (Apple Segmented Control, direct-click tabs) */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {t.modeLabel}
                </span>
                <div
                  role="tablist"
                  aria-label={t.modeLabel}
                  className="apple-segmented inline-flex flex-wrap items-center gap-0.5"
                >
                  {(
                    [
                      { id: "benchmark", label: t.modeBenchmark },
                      { id: "card", label: t.modeCard },
                      { id: "json", label: t.modeJson },
                    ] as Array<{ id: LabMode; label: string }>
                  ).map((item) => {
                    const active = mode === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        role="tab"
                        disabled={loading}
                        aria-selected={active}
                        onClick={() => changeMode(item.id)}
                        className={`px-3 py-1.5 rounded-[7px] text-[12.5px] transition-all cursor-pointer ${
                          active
                            ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                            : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {mode === "benchmark" && (
                <>
                  {/* Custom Prompt & Expected Keywords */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-4 border-t border-[var(--border-hairline)]">
                    <div className="space-y-1.5">
                      <label
                        htmlFor="lab-prompt"
                        className="block text-[12.5px] font-medium text-[var(--text-secondary)]"
                      >
                        {t.promptLabel}
                      </label>
                      <input
                        id="lab-prompt"
                        type="text"
                        value={promptInput}
                        onChange={(e) => setPromptInput(e.target.value)}
                        placeholder={t.promptPlaceholder}
                        className="w-full h-10 px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                      />
                    </div>
                    <div className="space-y-1.5">
                      <label
                        htmlFor="lab-keywords"
                        className="block text-[12.5px] font-medium text-[var(--text-secondary)]"
                      >
                        {t.keywordsLabel}
                      </label>
                      <input
                        id="lab-keywords"
                        type="text"
                        dir="ltr"
                        value={keywordsInput}
                        onChange={(e) => setKeywordsInput(e.target.value)}
                        placeholder={t.keywordsPlaceholder}
                        className="w-full h-10 px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                      />
                    </div>
                  </div>

                  {/* Rounds (1/3/5) + SSE Toggle */}
                  <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[var(--border-hairline)]">
                    <div className="flex items-center gap-2">
                      <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                        {t.roundsLabel}
                      </span>
                      <div className="apple-segmented inline-flex items-center gap-0.5">
                        {([1, 3, 5] as const).map((r) => (
                          <button
                            key={r}
                            type="button"
                            aria-pressed={rounds === r}
                            onClick={() => setRounds(r)}
                            className={`px-3 py-1 rounded-[7px] text-[12.5px] transition-all cursor-pointer ${
                              rounds === r
                                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                                : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                            }`}
                          >
                            <span dir="ltr" className="num-tabular">
                              {r}
                              {t.roundUnit}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                        {t.sseLabel}
                      </span>
                      <div className="apple-segmented inline-flex items-center gap-0.5">
                        <button
                          type="button"
                          aria-pressed={testStreaming}
                          onClick={() => setTestStreaming(true)}
                          className={`px-3 py-1 rounded-[7px] text-[12.5px] transition-all cursor-pointer ${
                            testStreaming
                              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                              : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {t.sseOn}
                        </button>
                        <button
                          type="button"
                          aria-pressed={!testStreaming}
                          onClick={() => setTestStreaming(false)}
                          className={`px-3 py-1 rounded-[7px] text-[12.5px] transition-all cursor-pointer ${
                            !testStreaming
                              ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                              : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                          }`}
                        >
                          {t.sseOff}
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* In-Memory Auth / x402 / AP2 Headers */}
                  <div className="space-y-3 pt-4 border-t border-[var(--border-hairline)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                          {t.headersLabel}
                        </div>
                        <p className="text-[12px] text-[var(--text-tertiary)]">{t.headersHint}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRevealSecrets((v) => !v)}
                        className="inline-flex items-center gap-1 text-[12px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                      >
                        {revealSecrets ? (
                          <>
                            <EyeOff className="w-3.5 h-3.5" />
                            <span>{t.hideSecret}</span>
                          </>
                        ) : (
                          <>
                            <Eye className="w-3.5 h-3.5" />
                            <span>{t.showSecret}</span>
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <input
                        type={revealSecrets ? "text" : "password"}
                        dir="ltr"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={t.authBearerLabel}
                        value={authHeader}
                        onChange={(e) => setAuthHeader(e.target.value)}
                        placeholder="Authorization: Bearer ..."
                        className="h-9 px-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[12px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                      />
                      <input
                        type={revealSecrets ? "text" : "password"}
                        dir="ltr"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={t.authPaymentLabel}
                        value={paymentHeader}
                        onChange={(e) => setPaymentHeader(e.target.value)}
                        placeholder="PAYMENT-SIGNATURE: x402_..."
                        className="h-9 px-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[12px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                      />
                      <input
                        type={revealSecrets ? "text" : "password"}
                        dir="ltr"
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={t.authMandateLabel}
                        value={mandateHeader}
                        onChange={(e) => setMandateHeader(e.target.value)}
                        placeholder="X-AP2-Mandate: ap2_..."
                        className="h-9 px-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[12px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Quiet SSRF Guard Note */}
              <p className="pt-3 border-t border-[var(--border-hairline)] text-[12px] text-[var(--text-tertiary)]">
                {messages.inspector.ssrfNote}
              </p>
            </div>
          )}
        </form>
        )}

        {/* Quiet Live Loading Indicator */}
        {loading && mode === "benchmark" && (
          <div className="py-4 border-y border-[var(--border-hairline)] space-y-2.5 text-center">
            <div className="inline-flex items-center gap-2 text-[13.5px] text-[var(--text-secondary)]">
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              <span>{t.runningHint}</span>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[12px] text-[var(--text-tertiary)]">
              {STAGE_ORDER.map((sid, idx) => (
                <span key={sid} className="inline-flex items-center gap-1">
                  <span dir="ltr" className="font-mono num-tabular opacity-60">
                    {idx + 1}.
                  </span>
                  <span>{t.stageShort[sid]}</span>
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Calm Error Strip */}
        {mode !== "mcp" && errorMsg && (
          <div className="p-4 rounded-xl bg-[var(--fail-bg)] border border-[var(--border-hairline)] space-y-2">
            <div className="flex items-start gap-2.5 text-[13.5px] font-medium text-[var(--fail-fg)]">
              <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            {errorHint && (
              <details className="ps-6.5 text-[13px] text-[var(--text-secondary)]">
                <summary className="cursor-pointer">{labels.original}</summary>
                <p dir="auto" className="break-words">{errorHint}</p>
              </details>
            )}
            {(fallbackSample || (mode === "benchmark" && urlInput.trim())) && (
              <div className="ps-6.5 pt-1 flex flex-wrap items-center gap-2">
                {fallbackSample ? (
                  <button
                    type="button"
                    onClick={() => {
                      changeMode("card");
                      setUrlInput(fallbackSample.cardUrl);
                      void runUrlInspection(fallbackSample.cardUrl, true);
                    }}
                    className="btn-subtle px-3 py-1 rounded-lg text-[12.5px] cursor-pointer"
                  >
                    {t.inspectSampleCardBtn} ({shortSampleLabel(fallbackSample)})
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      changeMode("card");
                      void runUrlInspection(urlInput, false);
                    }}
                    className="btn-subtle px-3 py-1 rounded-lg text-[12.5px] cursor-pointer"
                  >
                    {t.switchToCardAudit}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* =====================================================================
       * 1B. LIVE MCP STREAMABLE HTTP PROBE PANEL
       * ===================================================================== */}
      {mode === "mcp" && <McpLiveProbePanel locale={locale} initialUrl={mcpInitialUrl} />}

      {/* =====================================================================
       * 2. LIVE 6-STAGE BENCHMARK RESULTS
       * ===================================================================== */}
      {mode === "benchmark" && benchmarkResult && (
        <section className="max-w-4xl mx-auto space-y-8">
          {/* Unified Calm Executive Verdict Strip (NO 4 heavy separate cards!) */}
          <div className="space-y-5">
            {/* Agent Identity + Connectivity Dot + Quiet Actions */}
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h2 className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    {benchmarkResult.agentName || t.unnamedAgent}
                  </h2>
                  <span className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-secondary)]">
                    <span
                      aria-hidden="true"
                      className={`w-2 h-2 rounded-full shrink-0 ${getConnectivityDot(
                        benchmarkConnectivityStatus
                      )}`}
                    />
                    <span>{getConnectivityLabel(benchmarkConnectivityStatus, t)}</span>
                  </span>
                </div>
                <div
                  dir="ltr"
                  className="text-[12.5px] font-mono text-[var(--text-tertiary)] truncate ltr-isolate"
                >
                  {benchmarkResult.resolvedCardUrl}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 text-[13px] shrink-0">
                <button
                  type="button"
                  onClick={() => copyText("benchJson", JSON.stringify(benchmarkResult, null, 2))}
                  className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
                >
                  {copiedKey === "benchJson" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                      <span>{t.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{t.copyJson}</span>
                    </>
                  )}
                </button>
                <a
                  href={`/api/v1/benchmark/runs/${encodeURIComponent(benchmarkResult.runId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-0.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors"
                >
                  <span>{t.rawRunJson}</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </a>
                <a
                  href={benchmarkSubmitHref}
                  className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] hover:underline underline-offset-4"
                >
                  <span>{t.submitAgent}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </a>
              </div>
            </div>

            {/* Unified Hairline Verdict Row: Big Grade & Score + Latencies + 3 Pillar Scores */}
            <div className="border-y border-[var(--border-hairline)] py-5 flex flex-col md:flex-row md:items-center justify-between gap-6">
              {/* Left: Score + Grade + Latency Inline */}
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
                <div dir="ltr" className="flex items-baseline gap-2.5 ltr-isolate">
                  <span className="text-[38px] sm:text-[42px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.overallScore.toFixed(1)}
                  </span>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[13px] font-semibold num-tabular ${getGradeBadgeClasses(
                      benchmarkResult.grade
                    )}`}
                  >
                    {benchmarkResult.grade}
                  </span>
                </div>

                <div
                  dir="ltr"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-mono text-[var(--text-secondary)] num-tabular ltr-isolate"
                >
                  <span>
                    P50 <strong className="font-medium text-[var(--text-primary)]">{benchmarkResult.performance.p50Ms}ms</strong>
                  </span>
                  <span className="text-[var(--text-tertiary)]">·</span>
                  <span>
                    P95 <strong className="font-medium text-[var(--text-primary)]">{benchmarkResult.performance.p95Ms}ms</strong>
                  </span>
                  {benchmarkResult.performance.sseTtftMs !== null && (
                    <>
                      <span className="text-[var(--text-tertiary)]">·</span>
                      <span>
                        SSE TTFT{" "}
                        <strong className="font-medium text-[var(--text-primary)]">
                          {benchmarkResult.performance.sseTtftMs}ms
                        </strong>
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Right: 3 Pillar Scores Inline */}
              <div className="flex items-center gap-7 sm:gap-9 shrink-0">
                {[
                  { label: t.pillarPerformance, score: benchmarkResult.verdicts.performance },
                  { label: t.pillarFunctionality, score: benchmarkResult.verdicts.functionality },
                  { label: t.pillarUsage, score: benchmarkResult.verdicts.usage },
                ].map((pillar) => (
                  <div key={pillar.label} className="space-y-1">
                    <div className="text-[12px] text-[var(--text-tertiary)]">{pillar.label}</div>
                    <div
                      dir="ltr"
                      className="text-[20px] leading-none font-light text-[var(--text-primary)] num-tabular ltr-isolate"
                    >
                      {Math.round(pillar.score)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Clean 6-Stage Checklist (Compact Single Rows, Collapsed by Default) */}
          <div className="divide-y divide-[var(--border-hairline)] border-b border-[var(--border-hairline)]">
            {benchmarkResult.stages.map((stage) => {
              const isPass = stage.status === "pass";
              const isWarn = stage.status === "warn";
              const isFail = stage.status === "fail";
              const isOpen = Boolean(expandedStages[stage.id]);
              const stageTranscripts = benchmarkResult.transcripts.filter(
                (tr) => tr.stage === stage.id
              );

              return (
                <div key={stage.id}>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    onClick={() =>
                      setExpandedStages((prev) => ({ ...prev, [stage.id]: !prev[stage.id] }))
                    }
                    className="w-full py-3.5 flex items-center justify-between gap-4 text-start cursor-pointer hover:bg-[var(--bg-subtle)]/50 transition-colors px-2 -mx-2 rounded-lg"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="shrink-0">
                        {isPass ? (
                          <Check className="w-4 h-4 text-[var(--pass-fg)]" />
                        ) : isWarn ? (
                          <AlertTriangle className="w-4 h-4 text-[var(--warn-fg)]" />
                        ) : isFail ? (
                          <XCircle className="w-4 h-4 text-[var(--fail-fg)]" />
                        ) : (
                          <MinusCircle className="w-4 h-4 text-[var(--text-tertiary)]" />
                        )}
                      </span>
                      <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                        {t.stageTitles[stage.id] || stage.title}
                      </span>
                      <span className="text-[var(--text-tertiary)] hidden sm:inline">·</span>
                      <span
                        dir="ltr"
                        className="text-[12.5px] font-mono text-[var(--text-tertiary)] num-tabular hidden sm:inline shrink-0 ltr-isolate"
                      >
                        {stage.latencyMs}ms
                      </span>
                      <span className="text-[var(--text-tertiary)] hidden sm:inline">·</span>
                      <span
                        dir="ltr"
                        className="text-[12.5px] font-mono text-[var(--text-secondary)] num-tabular hidden sm:inline shrink-0 ltr-isolate"
                      >
                        {stage.score.toFixed(0)}/100
                      </span>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <span
                        dir="ltr"
                        className="text-[12px] font-mono text-[var(--text-secondary)] num-tabular sm:hidden ltr-isolate"
                      >
                        {stage.score.toFixed(0)}/100
                      </span>
                      <ChevronDown
                        className={`w-4 h-4 text-[var(--text-tertiary)] transition-transform duration-150 ${
                          isOpen ? "rotate-180 text-[var(--text-primary)]" : ""
                        }`}
                      />
                    </div>
                  </button>

                  {/* Expanded Details & Matching Wire Transcripts */}
                  {isOpen && (
                    <div className="pb-4 ps-7 pe-2 space-y-3">
                      <p className="text-[13px]">
                        {testStatus(labels, stage.status)} · {labels.latency} <bdi>{formatValue(locale, stage.latencyMs, " ms")}</bdi>
                      </p>
                      <details className="text-[13px] space-y-2">
                        <summary className="cursor-pointer">{labels.original}</summary>
                      {stage.summary && (
                        <p
                          className={`text-[13px] leading-[1.6] ${
                            isWarn
                              ? "text-[var(--warn-fg)]"
                              : isFail
                                ? "text-[var(--fail-fg)]"
                                : "text-[var(--text-secondary)]"
                          }`}
                        >
                          {stage.summary}
                        </p>
                      )}

                      {stage.details.length > 0 && (
                        <ul className="space-y-1 text-[12.5px] font-mono leading-[1.65] text-[var(--text-body)]">
                          {stage.details.map((line, i) => (
                            <li key={i} className="flex items-start gap-2">
                              <span className="mt-2 w-1 h-1 rounded-full bg-[var(--text-tertiary)] shrink-0" />
                              <span dir="ltr" className="break-all ltr-isolate">
                                {line}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {stageTranscripts.length > 0 && (
                        <div className="space-y-2.5 pt-1">
                          {stageTranscripts.map((tr, idx) => (
                            <div
                              key={`${tr.stage}-${idx}`}
                              className="p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-2"
                            >
                              <div
                                dir="ltr"
                                className="flex flex-wrap items-center justify-between gap-2 text-[12px] font-mono ltr-isolate"
                              >
                                <span className="text-[var(--text-primary)] font-medium truncate">
                                  {tr.method} {tr.rpcMethod ? `${tr.rpcMethod} · ` : ""}
                                  <span className="font-normal text-[var(--text-tertiary)]">
                                    {tr.url}
                                  </span>
                                </span>
                                <span className="shrink-0 text-[var(--text-secondary)] num-tabular">
                                  HTTP {tr.httpStatus || "ERR"} · {tr.latencyMs}ms
                                </span>
                              </div>
                              {tr.requestPreview && (
                                <pre
                                  dir="ltr"
                                  className="p-2.5 rounded-lg bg-[var(--bg-surface)] text-[11.5px] font-mono leading-[1.6] text-[var(--text-secondary)] whitespace-pre-wrap break-all overflow-x-auto max-h-[120px]"
                                >
                                  <code>
                                    {t.transcriptRequest}: {tr.requestPreview}
                                  </code>
                                </pre>
                              )}
                              <pre
                                dir="ltr"
                                className="p-2.5 rounded-lg bg-[var(--bg-surface)] text-[11.5px] font-mono leading-[1.6] text-[var(--text-body)] whitespace-pre-wrap break-all overflow-x-auto max-h-[140px]"
                              >
                                <code>
                                  {t.transcriptResponse}: {tr.error || tr.responsePreview || "—"}
                                </code>
                              </pre>
                            </div>
                          ))}
                        </div>
                      )}
                      </details>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Real Output Preview (ONLY when non-empty, or compact gated notice / assertions) */}
          {hasOutputPreview ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="text-[13px] font-medium text-[var(--text-tertiary)]">
                  {t.outputTitle}
                </h3>
                {benchmarkResult.promptUsed && (
                  <span className="text-[12.5px] text-[var(--text-tertiary)] truncate max-w-xl">
                    {t.promptSentLabel}: {benchmarkResult.promptUsed}
                  </span>
                )}
              </div>
              <pre
                dir="ltr"
                className="p-4 sm:p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13px] font-mono leading-[1.68] text-[var(--text-primary)] whitespace-pre-wrap break-words overflow-x-auto max-h-[260px]"
              >
                <code>{benchmarkResult.functionality.outputPreview}</code>
              </pre>
            </div>
          ) : (
            benchmarkResult.functionality.authOrPaymentGated && (
              <p className="text-[13px] text-[var(--text-secondary)] ps-3.5 py-2 border-s-2 border-s-[var(--brand-yellow)]">
                {t.authGatedHint}
              </p>
            )
          )}

          {/* Compact Assertion Rows (ONLY when assertions were configured) */}
          {hasAssertions && (
            <div className="space-y-2">
              <div className="text-[13px] font-medium text-[var(--text-tertiary)]">
                {t.assertionsLabel}{" "}
                <span dir="ltr" className="font-mono num-tabular">
                  ({benchmarkResult.functionality.assertionsPassed}/
                  {benchmarkResult.functionality.assertionsTotal})
                </span>
              </div>
              <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                {benchmarkResult.functionality.assertionDetails.map((item, idx) => (
                  <div
                    key={`${item.rule}-${idx}`}
                    className="py-2.5 flex items-center justify-between gap-4 text-[13px]"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      {item.passed ? (
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)] shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-[var(--fail-fg)] shrink-0" />
                      )}
                      <code dir="ltr" className="font-mono text-[var(--text-primary)] ltr-isolate">
                        {item.rule}
                      </code>
                    </div>
                    <span className="text-[12px] text-[var(--text-tertiary)] truncate">
                      {item.passed ? labels.pass : labels.failed}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
       * 3. CARD / OFFLINE JSON AUDIT RESULTS
       * ===================================================================== */}
      {(mode === "card" || mode === "json") && cardResult && (
        <section className="max-w-4xl mx-auto space-y-8">
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <h2 className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                    {cardResult.extracted.name || t.unnamedAgent}
                  </h2>
                  {provenance && (
                    <span className="text-[12.5px] text-[var(--text-tertiary)]">
                      {provenance === "live_edge"
                        ? t.provLiveEdge
                        : provenance === "indexed_sample"
                          ? t.provIndexedSample
                          : t.provLocalSchema}
                    </span>
                  )}
                </div>
                <div
                  dir="ltr"
                  className="text-[12.5px] font-mono text-[var(--text-tertiary)] truncate ltr-isolate"
                >
                  {cardResult.resolvedCardUrl}
                </div>
              </div>

              <div className="flex items-center gap-3 text-[13px] shrink-0">
                <button
                  type="button"
                  onClick={() => copyText("cardReport", JSON.stringify(cardResult, null, 2))}
                  className="inline-flex items-center gap-1 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  {copiedKey === "cardReport" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                      <span>{t.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      <span>{t.copyJson}</span>
                    </>
                  )}
                </button>
                <a
                  href={cardSubmitHref}
                  className="inline-flex items-center gap-1 font-medium text-[var(--text-primary)] hover:underline underline-offset-4"
                >
                  <span>{t.submitAgent}</span>
                  <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
                </a>
              </div>
            </div>

            {/* Unified Hairline Verdict Strip */}
            <div className="border-y border-[var(--border-hairline)] py-5 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2">
                {cardResult.fetchedLive && <div dir="ltr" className="flex items-baseline gap-2.5 ltr-isolate">
                  <span className="text-[38px] sm:text-[42px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                    {cardResult.overallScore.toFixed(1)}
                  </span>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md text-[13px] font-semibold num-tabular ${getGradeBadgeClasses(
                      cardResult.grade
                    )}`}
                  >
                    {cardResult.grade}
                  </span>
                </div>}

                <div
                  dir="ltr"
                  className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] font-mono text-[var(--text-secondary)] num-tabular ltr-isolate"
                >
                  {cardResult.fetchedLive && (
                    <>
                      <span>HTTP {cardResult.httpStatus || "—"}</span>
                      <span>TTFB {cardResult.ttfbMs}ms</span>
                      <span>{cardResult.tlsValid ? t.httpsVerified : t.httpsUnverified}</span>
                    </>
                  )}
                  <span>
                    {checkCounts.passed}/{checkCounts.all}
                  </span>
                </div>
              </div>

              <div className="flex items-center gap-7 sm:gap-9 shrink-0">
                {[
                  { label: messages.table.protocol, score: cardResult.protocolScore },
                  ...(cardResult.fetchedLive ? [{ label: messages.table.security, score: cardResult.securityScore }] : []),
                  { label: messages.table.payments, score: cardResult.paymentScore },
                ].map((item) => (
                  <div key={item.label} className="space-y-1">
                    <div className="text-[12px] text-[var(--text-tertiary)]">{item.label}</div>
                    <div
                      dir="ltr"
                      className="text-[20px] leading-none font-light text-[var(--text-primary)] num-tabular ltr-isolate"
                    >
                      {Math.round(item.score)}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Compact Checklist */}
          <div className="space-y-3">
            {checkCounts.issues > 0 && (
              <div className="flex items-center gap-4 text-[13px]">
                <button
                  type="button"
                  onClick={() => setCheckFilter("all")}
                  className={`cursor-pointer transition-colors ${
                    checkFilter === "all"
                      ? "font-medium text-[var(--text-primary)]"
                      : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t.filterAll} ({checkCounts.all})
                </button>
                <button
                  type="button"
                  onClick={() => setCheckFilter("issues")}
                  className={`cursor-pointer transition-colors ${
                    checkFilter === "issues"
                      ? "font-medium text-[var(--text-primary)]"
                      : "text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                  }`}
                >
                  {t.filterIssues} ({checkCounts.issues})
                </button>
              </div>
            )}

            <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
              {filteredChecks.map((check) => {
                const isPass = check.status === "pass";
                const isWarn = check.status === "warn";
                return (
                  <div key={check.id} className="py-3 flex items-start justify-between gap-4">
                    <div className="flex items-start gap-3 min-w-0">
                      <span className="mt-0.5 shrink-0">
                        {isPass ? (
                          <Check className="w-4 h-4 text-[var(--pass-fg)]" />
                        ) : isWarn ? (
                          <AlertTriangle className="w-4 h-4 text-[var(--warn-fg)]" />
                        ) : (
                          <XCircle className="w-4 h-4 text-[var(--fail-fg)]" />
                        )}
                      </span>
                      <div className="min-w-0 space-y-0.5">
                        <div className="text-[14px] font-normal text-[var(--text-primary)]">
                          {evidenceLabel(labels, check.id)}
                        </div>
                        <p
                          className={`text-[12.5px] leading-[1.55] break-words ${
                            isPass
                              ? "text-[var(--text-tertiary)]"
                              : isWarn
                                ? "text-[var(--warn-fg)]"
                                : "text-[var(--fail-fg)]"
                          }`}
                        >
                          {testStatus(labels, check.status)}
                        </p>
                        <details className="text-xs text-[var(--text-tertiary)]">
                          <summary className="cursor-pointer">{labels.original}</summary>
                          <p className="break-words" dir="auto">{check.detail}</p>
                        </details>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Collapsible Raw Card Payload */}
          {highlightedCard && cardResult.rawCard && (
            <div className="space-y-3">
              <button
                type="button"
                aria-expanded={rawCardOpen}
                onClick={() => setRawCardOpen((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
              >
                <span>{rawCardOpen ? t.hideRawCard : t.showRawCard}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform duration-150 ${
                    rawCardOpen ? "rotate-180" : ""
                  }`}
                />
              </button>

              {rawCardOpen && (
                <pre
                  dir="ltr"
                  className="p-4 sm:p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[12.5px] font-mono leading-[1.68] overflow-x-auto max-h-[380px]"
                >
                  <code>{highlightedCard}</code>
                </pre>
              )}
            </div>
          )}
        </section>
      )}

      {/* =====================================================================
       * 4. RECENT D1 RUNS (Collapsed by Default Behind a Quiet Toggle)
       * ===================================================================== */}
      {mode !== "mcp" && <section className="max-w-4xl mx-auto pt-2">
        <div className="flex items-center justify-center">
          <button
            type="button"
            aria-expanded={recentRunsOpen}
            onClick={() => setRecentRunsOpen((v) => !v)}
            className="inline-flex items-center gap-1.5 text-[13px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
          >
            <span>{t.recentRunsToggle}</span>
            {recentRuns.length > 0 && (
              <span dir="ltr" className="font-mono text-[12px] num-tabular ltr-isolate">
                ({recentRuns.length})
              </span>
            )}
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${
                recentRunsOpen ? "rotate-180" : ""
              }`}
            />
          </button>
        </div>

        {recentRunsOpen && (
          <div className="mt-5 space-y-3">
            <div className="flex justify-end">
              <button
                type="button"
                disabled={runsLoading}
                onClick={() => void fetchRecentRuns()}
                className="inline-flex items-center gap-1.5 text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3 h-3 ${runsLoading ? "animate-spin" : ""}`} />
                <span>{t.refreshRuns}</span>
              </button>
            </div>

            {runsLoading && recentRuns.length === 0 ? (
              <div className="py-6 text-center text-[13px] text-[var(--text-tertiary)]">
                {t.loadingRuns}
              </div>
            ) : recentRuns.length === 0 ? (
              <div className="py-6 text-center text-[13px] text-[var(--text-tertiary)] border-y border-[var(--border-hairline)]">
                {t.noRecentRuns}
              </div>
            ) : (
              <div className="divide-y divide-[var(--border-hairline)] border-y border-[var(--border-hairline)]">
                {recentRuns.map((run) => {
                  const isViewing = mode === "benchmark" && benchmarkResult?.runId === run.runId;
                  const isLoadingThis = loadingRunId === run.runId;

                  return (
                    <div
                      key={run.runId}
                      className={`py-3 px-2 -mx-2 rounded-lg flex flex-wrap items-center justify-between gap-3 transition-colors ${
                        isViewing ? "bg-[var(--bg-subtle)]" : "hover:bg-[var(--bg-subtle)]/50"
                      }`}
                    >
                      <button
                        type="button"
                        disabled={isLoadingThis}
                        onClick={() => void loadHistoricalRun(run)}
                        className="min-w-0 flex-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-start cursor-pointer"
                      >
                        <span className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                          {run.agentName}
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
                          className="text-[13px] font-light text-[var(--text-primary)] num-tabular ltr-isolate"
                        >
                          {run.overallScore.toFixed(1)}
                        </span>
                        <span
                          dir="ltr"
                          className="text-[12px] font-mono text-[var(--text-tertiary)] num-tabular ltr-isolate"
                        >
                          P50 {run.p50Ms}ms · P95 {run.p95Ms}ms
                        </span>
                      </button>

                      <div className="flex items-center gap-3 shrink-0">
                        <span
                          dir="ltr"
                          className="text-[12px] font-mono text-[var(--text-tertiary)] num-tabular hidden sm:inline ltr-isolate"
                        >
                          {isLoadingThis ? "..." : formatUtcCompact(run.executedAt)}
                        </span>
                        <a
                          href={`/api/v1/benchmark/runs/${encodeURIComponent(run.runId)}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={t.rawRunJson}
                          className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors"
                        >
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </a>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </section>}
    </div>
  );
}
