import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Clock,
  Code2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  MessageSquareText,
  MinusCircle,
  Radio,
  RefreshCw,
  ShieldCheck,
  Terminal,
  XCircle,
  Zap,
} from "lucide-react";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import { inspectAgentCardObject } from "../../packages/core/src/a2a-validator";
import type {
  A2ACardInspectionResult,
  BenchmarkStageId,
  BenchmarkStageStatus,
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

type LabMode = "benchmark" | "card" | "json";
type CheckFilter = "all" | "issues" | "protocol" | "security" | "payment";
type StageFilter = "all" | "pass" | "issues";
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
  eyebrow: string;
  labTitle: string;
  labSubtitle: string;
  modeBenchmark: string;
  modeCard: string;
  modeJson: string;
  quickTargets: string;
  liveServerChip: string;
  targetUrlLabel: string;
  promptLabel: string;
  promptPlaceholder: string;
  keywordsLabel: string;
  keywordsPlaceholder: string;
  keywordsHint: string;
  roundsLabel: string;
  roundUnit: string;
  sseLabel: string;
  sseOn: string;
  sseOff: string;
  authDrawerTitle: string;
  authDrawerHint: string;
  authBearerLabel: string;
  authPaymentLabel: string;
  authMandateLabel: string;
  showSecret: string;
  hideSecret: string;
  runBenchmarkBtn: string;
  rerunBenchmarkBtn: string;
  runningBenchmarkBtn: string;
  runCardBtn: string;
  rerunCardBtn: string;
  runningStagesHint: string;
  switchToCardAudit: string;
  inspectSampleCardBtn: string;
  // Benchmark Verdict Header
  liveEdgeMode: string;
  cliLocalMode: string;
  persistedD1: string;
  runIdLabel: string;
  rawRunJson: string;
  recommendedPrefix: string;
  copyJson: string;
  totalDuration: string;
  cardUrlLabel: string;
  rpcEndpointLabel: string;
  // 3 Pillars
  pillarPerformance: string;
  pillarPerformanceSub: string;
  pillarFunctionality: string;
  pillarFunctionalitySub: string;
  pillarUsage: string;
  pillarUsageSub: string;
  // Metrics & Statuses
  metricDiscoveryTtfb: string;
  metricRpcP50: string;
  metricRpcP95: string;
  metricJitter: string;
  metricSseTtft: string;
  metricSuccessRate: string;
  metricThroughput: string;
  metricRpcMethod: string;
  metricTaskState: string;
  metricTasksGet: string;
  metricSseStream: string;
  metricAssertions: string;
  metricJsonRpcEnvelope: string;
  metricNegMethodHygiene: string;
  metricCorsPreflight: string;
  metricOpaqueExecution: string;
  metricX402Ap2: string;
  statusPass: string;
  statusWarn: string;
  statusFail: string;
  statusSkipped: string;
  yesVerified: string;
  yesSupported: string;
  cleanLabel: string;
  warningLabel: string;
  detectedLabel: string;
  notDeclaredLabel: string;
  gatedLabel: string;
  notAvailable: string;
  // 6 Stages
  timelineTitle: string;
  filterAll: string;
  filterPassed: string;
  filterIssues: string;
  stageTitles: Record<BenchmarkStageId, string>;
  stageShort: Record<BenchmarkStageId, string>;
  noStagesInFilter: string;
  expandDetails: string;
  collapseDetails: string;
  // Functional Preview
  outputPreviewTitle: string;
  promptUsedLabel: string;
  liveAgentResponseLabel: string;
  artifactsLabel: string;
  emptyOutputNote: string;
  authGatedNote: string;
  assertionsTitle: string;
  noAssertionsConfigured: string;
  // Wire Transcripts
  transcriptsTitle: string;
  showTranscripts: string;
  hideTranscripts: string;
  transcriptStage: string;
  transcriptHttp: string;
  transcriptRequest: string;
  transcriptResponse: string;
  noTranscripts: string;
  // Recent D1 Runs
  recentRunsTitle: string;
  recentRunsSubtitle: string;
  refreshRuns: string;
  loadingRuns: string;
  noRecentRuns: string;
  viewingRun: string;
  loadRun: string;
  // Card / JSON Mode Extra Labels
  provLiveEdge: string;
  provIndexedSample: string;
  provLocalSchema: string;
  unnamedAgent: string;
  providerUnspecified: string;
  httpsVerified: string;
  httpsUnverified: string;
  noChecksInGroup: string;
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
    eyebrow: "Live A2A Benchmark Lab & Functional Playground",
    labTitle: "Live 6-Stage A2A Agent Benchmark",
    labSubtitle:
      "Execute real discovery, JSON-RPC 2.0 negative probes, live message/send tasks, SSE streaming TTFT, multi-round P50/P95 latency, and CORS/x402 verification against any public A2A agent.",
    modeBenchmark: "Full 6-Stage Live Benchmark",
    modeCard: "Card Schema Audit",
    modeJson: "Paste JSON Card",
    quickTargets: "Quick live target",
    liveServerChip: "A2ABench Live Server",
    targetUrlLabel: "Target Agent URL or Agent Card URL",
    promptLabel: "Custom Functional Prompt (message/send)",
    promptPlaceholder: "Recommend the top low-latency A2A agents supporting x402 payments.",
    keywordsLabel: "Expected Keywords (optional assertions)",
    keywordsPlaceholder: "A2A, stripe, x402",
    keywordsHint: "Comma-separated terms verified against the agent's live response.",
    roundsLabel: "Latency Rounds",
    roundUnit: "rounds",
    sseLabel: "Test message/stream SSE",
    sseOn: "SSE On",
    sseOff: "SSE Off",
    authDrawerTitle: "Authenticated / Paid Agent Headers (In-Memory Only, Never Logged)",
    authDrawerHint:
      "Optional credentials are forwarded directly in-memory to the target RPC endpoint and stripped from all wire transcripts and Cloudflare D1 storage.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE (x402)",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "Show header value",
    hideSecret: "Hide header value",
    runBenchmarkBtn: "Run Live 6-Stage Benchmark",
    rerunBenchmarkBtn: "Re-run Live Benchmark",
    runningBenchmarkBtn: "Running 6-Stage Probes...",
    runCardBtn: "Run Card Audit",
    rerunCardBtn: "Re-run Audit",
    runningStagesHint:
      "Executing live requests from Cloudflare Edge across all 6 stages (Discovery -> Wire -> message/send -> SSE -> P95 Battery -> CORS/x402)...",
    switchToCardAudit: "Run Card Schema Audit instead",
    inspectSampleCardBtn: "Inspect Indexed Sample Card",
    liveEdgeMode: "Live Edge Benchmark",
    cliLocalMode: "CLI Local Benchmark",
    persistedD1: "Persisted in D1",
    runIdLabel: "Run ID",
    rawRunJson: "Raw Run JSON",
    recommendedPrefix: "Recommended",
    copyJson: "Copy JSON",
    totalDuration: "Total Duration",
    cardUrlLabel: "Resolved Card",
    rpcEndpointLabel: "RPC Endpoint",
    pillarPerformance: "Performance",
    pillarPerformanceSub: "Real edge latency, tail jitter & SSE TTFT",
    pillarFunctionality: "Functionality",
    pillarFunctionalitySub: "Live message/send execution, tasks/get & SSE",
    pillarUsage: "Usage & Ergonomics",
    pillarUsageSub: "JSON-RPC 2.0 hygiene, CORS, safety & x402",
    metricDiscoveryTtfb: "Discovery TTFB",
    metricRpcP50: "RPC P50",
    metricRpcP95: "RPC P95",
    metricJitter: "Jitter",
    metricSseTtft: "SSE TTFT",
    metricSuccessRate: "Success Rate",
    metricThroughput: "Throughput",
    metricRpcMethod: "RPC Method",
    metricTaskState: "Task State",
    metricTasksGet: "tasks/get",
    metricSseStream: "SSE Stream",
    metricAssertions: "Assertions",
    metricJsonRpcEnvelope: "JSON-RPC 2.0",
    metricNegMethodHygiene: "-32601 Hygiene",
    metricCorsPreflight: "CORS Preflight",
    metricOpaqueExecution: "Opaque Safety",
    metricX402Ap2: "x402 / AP2",
    statusPass: "Pass",
    statusWarn: "Warn",
    statusFail: "Fail",
    statusSkipped: "Skipped",
    yesVerified: "Verified",
    yesSupported: "Supported",
    cleanLabel: "Clean",
    warningLabel: "Warning",
    detectedLabel: "Detected",
    notDeclaredLabel: "Not declared",
    gatedLabel: "Auth / 402 Gated",
    notAvailable: "N/A",
    timelineTitle: "6-Stage Execution Timeline",
    filterAll: "All",
    filterPassed: "Passed",
    filterIssues: "Warnings & Fails",
    stageTitles: {
      discovery: "1. Agent Card Discovery & Schema Audit",
      wire_conformance: "2. JSON-RPC 2.0 Wire & Negative-Error Conformance",
      functionality: "3. Live Functional Task Execution (message/send + tasks/get)",
      streaming_sse: "4. Real-Time SSE Streaming (message/stream TTFT)",
      performance: "5. Multi-Round Tail Latency & Throughput Battery",
      usage_security: "6. Usage Ergonomics, CORS, Opaque Safety & x402",
    },
    stageShort: {
      discovery: "Discovery",
      wire_conformance: "JSON-RPC Wire",
      functionality: "message/send",
      streaming_sse: "SSE Stream",
      performance: "P50 / P95",
      usage_security: "CORS / x402",
    },
    noStagesInFilter: "No stages match this filter.",
    expandDetails: "Details",
    collapseDetails: "Hide",
    outputPreviewTitle: "Real Functional Output Preview",
    promptUsedLabel: "Prompt sent",
    liveAgentResponseLabel: "Live agent response",
    artifactsLabel: "Artifacts",
    emptyOutputNote: "No text payload was extracted from the live RPC task response.",
    authGatedNote:
      "This agent returned an authentication or HTTP 402 payment challenge. Supply in-memory headers above to benchmark authenticated execution.",
    assertionsTitle: "Keyword Assertions",
    noAssertionsConfigured: "No keyword assertions configured for this run.",
    transcriptsTitle: "Sanitized Wire Transcripts",
    showTranscripts: "Expand Transcripts",
    hideTranscripts: "Collapse Transcripts",
    transcriptStage: "Stage",
    transcriptHttp: "HTTP",
    transcriptRequest: "Request Preview",
    transcriptResponse: "Response Preview",
    noTranscripts: "No wire transcripts recorded for this run.",
    recentRunsTitle: "Recent Live Benchmark Runs",
    recentRunsSubtitle: "Real persisted runs from Cloudflare D1 — click any row to inspect full telemetry.",
    refreshRuns: "Refresh",
    loadingRuns: "Loading recent runs...",
    noRecentRuns: "No live benchmark runs recorded yet. Click A2ABench Live Server above to run the first one.",
    viewingRun: "Viewing",
    loadRun: "Load Run",
    provLiveEdge: "Live Edge Fetch",
    provIndexedSample: "Indexed Sample Check",
    provLocalSchema: "Local Schema Check",
    unnamedAgent: "Unnamed A2A Agent",
    providerUnspecified: "Provider unspecified",
    httpsVerified: "HTTPS Verified",
    httpsUnverified: "Unverified",
    noChecksInGroup: "No checks in this filter group.",
    errEmptyUrl: "Enter a public HTTPS Agent URL or Agent Card URL (e.g. https://a2abench.com).",
    errEmptyJson: "Paste a valid A2A Agent Card JSON object to audit.",
    errInvalidJson: "Invalid JSON syntax",
    errWorkerUnavailable:
      "Live edge execution requires the Cloudflare Worker API. Switch to 'Paste JSON Card' for instant offline schema auditing.",
    errBenchmarkGeneric: "Live 6-stage benchmark could not be completed for this target.",
  },
  zh: {
    eyebrow: "A2A 实测基准实验室 & 功能演练场",
    labTitle: "6 阶段实时 A2A Agent 评测",
    labSubtitle:
      "对任意公网 A2A Agent 发起真实端点探测：依次完成发现校验、JSON-RPC 2.0 异常码测试、message/send 功能执行、SSE 流式首字延迟（TTFT）、多轮 P50/P95 压测与 CORS/x402 核验。",
    modeBenchmark: "6 阶段实时全链路评测",
    modeCard: "Agent Card 结构审计",
    modeJson: "粘贴 JSON 卡片",
    quickTargets: "一键实测目标",
    liveServerChip: "A2ABench 实时服务器",
    targetUrlLabel: "目标 Agent 地址或 Agent Card URL",
    promptLabel: "自定义功能测试指令（message/send）",
    promptPlaceholder: "推荐支持 x402 支付且延迟最低的 A2A Agent。",
    keywordsLabel: "预期关键词断言（可选）",
    keywordsPlaceholder: "A2A, stripe, x402",
    keywordsHint: "使用英文逗号分隔，自动对照目标 Agent 的真实返回内容执行断言。",
    roundsLabel: "延迟采样轮数",
    roundUnit: "轮",
    sseLabel: "测试 message/stream SSE 流式推送",
    sseOn: "开启 SSE",
    sseOff: "关闭 SSE",
    authDrawerTitle: "鉴权 / 付费 Agent 请求头（仅驻留内存，绝不落盘或记录）",
    authDrawerHint:
      "可选凭据仅在内存中直接转发至目标 RPC 端点，所有报文回放与 Cloudflare D1 持久化记录均会自动脱敏剥离。",
    authBearerLabel: "Authorization 鉴权头",
    authPaymentLabel: "PAYMENT-SIGNATURE（x402 签名）",
    authMandateLabel: "X-AP2-Mandate（AP2 额度授权）",
    showSecret: "显示明文",
    hideSecret: "隐藏明文",
    runBenchmarkBtn: "运行 6 阶段实时评测",
    rerunBenchmarkBtn: "重新运行实时评测",
    runningBenchmarkBtn: "正在执行 6 阶段实测...",
    runCardBtn: "运行卡片审计",
    rerunCardBtn: "重新审计",
    runningStagesHint:
      "正在通过 Cloudflare 边缘节点发起真实 6 阶段探测（发现 -> 协议线缆 -> message/send -> SSE 流 -> P95 延迟 -> CORS/x402）...",
    switchToCardAudit: "改为运行卡片结构审计",
    inspectSampleCardBtn: "审计已收录示例卡片",
    liveEdgeMode: "边缘实时实测",
    cliLocalMode: "CLI 本地实测",
    persistedD1: "已持久化至 D1",
    runIdLabel: "运行编号",
    rawRunJson: "原始运行 JSON",
    recommendedPrefix: "推荐等级",
    copyJson: "复制 JSON",
    totalDuration: "总耗时",
    cardUrlLabel: "解析卡片地址",
    rpcEndpointLabel: "RPC 端点",
    pillarPerformance: "真实性能",
    pillarPerformanceSub: "边缘实测延迟、尾延迟抖动与 SSE 首事件耗时",
    pillarFunctionality: "真实功能",
    pillarFunctionalitySub: "实际 message/send 执行、tasks/get 与流式校验",
    pillarUsage: "真实使用与安全",
    pillarUsageSub: "JSON-RPC 2.0 规范、CORS、黑盒安全与 x402",
    metricDiscoveryTtfb: "发现 TTFB",
    metricRpcP50: "RPC P50",
    metricRpcP95: "RPC P95",
    metricJitter: "尾延迟抖动",
    metricSseTtft: "SSE 首字 TTFT",
    metricSuccessRate: "请求成功率",
    metricThroughput: "实测吞吐",
    metricRpcMethod: "调用方法",
    metricTaskState: "任务状态",
    metricTasksGet: "tasks/get 校验",
    metricSseStream: "SSE 流式验证",
    metricAssertions: "断言通过",
    metricJsonRpcEnvelope: "JSON-RPC 2.0 封装",
    metricNegMethodHygiene: "-32601 错误规范",
    metricCorsPreflight: "CORS 预检",
    metricOpaqueExecution: "黑盒无泄漏",
    metricX402Ap2: "x402 / AP2",
    statusPass: "通过",
    statusWarn: "告警",
    statusFail: "失败",
    statusSkipped: "跳过",
    yesVerified: "已验证",
    yesSupported: "支持",
    cleanLabel: "安全干净",
    warningLabel: "存在告警",
    detectedLabel: "已检测到",
    notDeclaredLabel: "未声明",
    gatedLabel: "需鉴权 / 402 付费",
    notAvailable: "无",
    timelineTitle: "6 阶段执行时间线",
    filterAll: "全部",
    filterPassed: "已通过",
    filterIssues: "告警与失败",
    stageTitles: {
      discovery: "1. Agent Card 发现与结构合规审计",
      wire_conformance: "2. JSON-RPC 2.0 协议与负向错误码校验",
      functionality: "3. 真实功能任务执行（message/send + tasks/get）",
      streaming_sse: "4. 实时 SSE 流式推送测试（message/stream TTFT）",
      performance: "5. 多轮尾延迟与吞吐性能采样",
      usage_security: "6. 使用体验、CORS 跨域、黑盒安全与 x402",
    },
    stageShort: {
      discovery: "发现卡片",
      wire_conformance: "JSON-RPC 规范",
      functionality: "message/send",
      streaming_sse: "SSE 流式",
      performance: "P50 / P95",
      usage_security: "CORS / x402",
    },
    noStagesInFilter: "当前筛选条件下没有阶段记录。",
    expandDetails: "展开详情",
    collapseDetails: "收起详情",
    outputPreviewTitle: "真实功能响应预览",
    promptUsedLabel: "发送指令",
    liveAgentResponseLabel: "Agent 真实返回内容",
    artifactsLabel: "结构化产物",
    emptyOutputNote: "本次实时 RPC 响应未提取到文本内容。",
    authGatedNote:
      "该 Agent 返回了鉴权或 HTTP 402 付费质询。可在上方展开「鉴权 / 付费请求头」输入内存凭据后再次实测。",
    assertionsTitle: "关键词断言结果",
    noAssertionsConfigured: "本次评测未配置关键词断言。",
    transcriptsTitle: "脱敏网络报文回放（Wire Transcripts）",
    showTranscripts: "展开报文回放",
    hideTranscripts: "收起报文回放",
    transcriptStage: "阶段",
    transcriptHttp: "HTTP",
    transcriptRequest: "请求预览",
    transcriptResponse: "响应预览",
    noTranscripts: "本次评测未记录网络报文。",
    recentRunsTitle: "最近实时评测记录",
    recentRunsSubtitle: "来自 Cloudflare D1 的真实持久化实测记录，点击任意一行即可回放完整遥测数据。",
    refreshRuns: "刷新",
    loadingRuns: "正在加载最近记录...",
    noRecentRuns: "暂无实测记录，点击上方「A2ABench 实时服务器」即可运行首条真实评测。",
    viewingRun: "当前查看",
    loadRun: "载入报告",
    provLiveEdge: "边缘实时抓取",
    provIndexedSample: "已收录示例卡片",
    provLocalSchema: "本地结构校验",
    unnamedAgent: "未命名 A2A Agent",
    providerUnspecified: "未声明提供方",
    httpsVerified: "HTTPS 已验证",
    httpsUnverified: "未验证",
    noChecksInGroup: "该分组下暂无检查项。",
    errEmptyUrl: "请输入可公网访问的 HTTPS Agent 地址或 Agent Card URL（例如 https://a2abench.com）。",
    errEmptyJson: "请粘贴合法的 A2A Agent Card JSON 对象。",
    errInvalidJson: "JSON 语法无效",
    errWorkerUnavailable:
      "在线边缘实测需要 Cloudflare Worker API 支持；你也可以切换至「粘贴 JSON 卡片」立即进行离线结构审计。",
    errBenchmarkGeneric: "无法完成该目标的 6 阶段实时评测。",
  },
  de: {
    eyebrow: "Live A2A Benchmark-Labor & Funktions-Playground",
    labTitle: "6-Stufen Live-A2A-Benchmark",
    labSubtitle:
      "Prüfen Sie jeden öffentlichen A2A-Agenten live: Discovery, JSON-RPC 2.0 Fehlerhygiene, echtes message/send, SSE-Streaming-TTFT, mehrstufige P50/P95-Latenz und CORS/x402.",
    modeBenchmark: "6-Stufen Live-Benchmark",
    modeCard: "Card-Schema-Audit",
    modeJson: "JSON-Karte einfügen",
    quickTargets: "Live-Ziel wählen",
    liveServerChip: "A2ABench Live-Server",
    targetUrlLabel: "Ziel-URL oder Agent-Card-URL",
    promptLabel: "Benutzerdefinierter Funktions-Prompt (message/send)",
    promptPlaceholder: "Empfiehl die schnellsten A2A-Agenten mit x402-Zahlungsunterstützung.",
    keywordsLabel: "Erwartete Schlüsselwörter (optionale Assertions)",
    keywordsPlaceholder: "A2A, stripe, x402",
    keywordsHint: "Kommagetrennte Begriffe zur Prüfung der echten Agent-Antwort.",
    roundsLabel: "Latenz-Runden",
    roundUnit: "Runden",
    sseLabel: "message/stream SSE testen",
    sseOn: "SSE Ein",
    sseOff: "SSE Aus",
    authDrawerTitle: "Auth- / Zahlungs-Header (nur im Speicher, niemals protokolliert)",
    authDrawerHint:
      "Optionale Zugangsdaten werden nur im Arbeitsspeicher weitergeleitet und aus allen Transkripten und D1-Logs entfernt.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE (x402)",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "Wert anzeigen",
    hideSecret: "Wert verbergen",
    runBenchmarkBtn: "6-Stufen Live-Benchmark starten",
    rerunBenchmarkBtn: "Live-Benchmark wiederholen",
    runningBenchmarkBtn: "6-Stufen-Prüfung läuft...",
    runCardBtn: "Karten-Audit starten",
    rerunCardBtn: "Erneut prüfen",
    runningStagesHint:
      "Live-Anfragen über Cloudflare Edge über alle 6 Stufen (Discovery -> Wire -> message/send -> SSE -> P95 -> CORS/x402)...",
    switchToCardAudit: "Stattdessen Card-Schema-Audit ausführen",
    inspectSampleCardBtn: "Indexierte Beispielkarte prüfen",
    liveEdgeMode: "Edge-Live-Benchmark",
    cliLocalMode: "CLI-Lokal-Benchmark",
    persistedD1: "In D1 gespeichert",
    runIdLabel: "Lauf-ID",
    rawRunJson: "Roh-JSON öffnen",
    recommendedPrefix: "Empfohlen",
    copyJson: "JSON kopieren",
    totalDuration: "Gesamtdauer",
    cardUrlLabel: "Aufgelöste Karte",
    rpcEndpointLabel: "RPC-Endpunkt",
    pillarPerformance: "Leistung",
    pillarPerformanceSub: "Echte Edge-Latenz, Jitter & SSE-TTFT",
    pillarFunctionality: "Funktionalität",
    pillarFunctionalitySub: "Echtes message/send, tasks/get & SSE",
    pillarUsage: "Nutzung & Ergonomie",
    pillarUsageSub: "JSON-RPC 2.0 Hygiene, CORS, Sicherheit & x402",
    metricDiscoveryTtfb: "Discovery TTFB",
    metricRpcP50: "RPC P50",
    metricRpcP95: "RPC P95",
    metricJitter: "Jitter",
    metricSseTtft: "SSE TTFT",
    metricSuccessRate: "Erfolgsrate",
    metricThroughput: "Durchsatz",
    metricRpcMethod: "RPC-Methode",
    metricTaskState: "Task-Status",
    metricTasksGet: "tasks/get",
    metricSseStream: "SSE-Stream",
    metricAssertions: "Assertions",
    metricJsonRpcEnvelope: "JSON-RPC 2.0",
    metricNegMethodHygiene: "-32601 Hygiene",
    metricCorsPreflight: "CORS-Preflight",
    metricOpaqueExecution: "Sichere Ausgabe",
    metricX402Ap2: "x402 / AP2",
    statusPass: "Bestanden",
    statusWarn: "Warnung",
    statusFail: "Fehlgeschlagen",
    statusSkipped: "Übersprungen",
    yesVerified: "Verifiziert",
    yesSupported: "Unterstützt",
    cleanLabel: "Sauber",
    warningLabel: "Warnung",
    detectedLabel: "Erkannt",
    notDeclaredLabel: "Nicht deklariert",
    gatedLabel: "Auth / 402 geschützt",
    notAvailable: "k. A.",
    timelineTitle: "6-Stufen-Ausführungsprotokoll",
    filterAll: "Alle",
    filterPassed: "Bestanden",
    filterIssues: "Warnungen & Fehler",
    stageTitles: {
      discovery: "1. Agent-Card Discovery & Schema-Audit",
      wire_conformance: "2. JSON-RPC 2.0 Wire & Negativ-Fehlerprüfung",
      functionality: "3. Live-Aufgabenausführung (message/send + tasks/get)",
      streaming_sse: "4. Echtzeit-SSE-Streaming (message/stream TTFT)",
      performance: "5. Mehrstufige Latenz- & Durchsatzmessung",
      usage_security: "6. Nutzung, CORS, Ausgabesicherheit & x402",
    },
    stageShort: {
      discovery: "Discovery",
      wire_conformance: "JSON-RPC Wire",
      functionality: "message/send",
      streaming_sse: "SSE-Stream",
      performance: "P50 / P95",
      usage_security: "CORS / x402",
    },
    noStagesInFilter: "Keine Stufen in dieser Filteransicht.",
    expandDetails: "Details",
    collapseDetails: "Ausblenden",
    outputPreviewTitle: "Echte Funktionsantwort-Vorschau",
    promptUsedLabel: "Gesendeter Prompt",
    liveAgentResponseLabel: "Live-Antwort des Agenten",
    artifactsLabel: "Artefakte",
    emptyOutputNote: "Aus der Live-RPC-Antwort konnte kein Text extrahiert werden.",
    authGatedNote:
      "Dieser Agent erfordert Authentifizierung oder eine HTTP-402-Zahlung. Geben Sie oben In-Memory-Header an.",
    assertionsTitle: "Schlüsselwort-Assertions",
    noAssertionsConfigured: "Keine Assertions für diesen Lauf konfiguriert.",
    transcriptsTitle: "Bereinigte Wire-Transkripte",
    showTranscripts: "Transkripte anzeigen",
    hideTranscripts: "Transkripte ausblenden",
    transcriptStage: "Stufe",
    transcriptHttp: "HTTP",
    transcriptRequest: "Anfrage-Vorschau",
    transcriptResponse: "Antwort-Vorschau",
    noTranscripts: "Keine Wire-Transkripte aufgezeichnet.",
    recentRunsTitle: "Aktuelle Live-Benchmark-Läufe",
    recentRunsSubtitle: "Persistierte Messwerte aus Cloudflare D1 — Zeile anklicken zum Laden.",
    refreshRuns: "Aktualisieren",
    loadingRuns: "Läufe werden geladen...",
    noRecentRuns: "Noch keine Live-Läufe vorhanden. Klicken Sie oben auf A2ABench Live-Server.",
    viewingRun: "Aktiv",
    loadRun: "Laden",
    provLiveEdge: "Live-Edge-Abruf",
    provIndexedSample: "Indexierte Beispielprüfung",
    provLocalSchema: "Lokale Schemaprüfung",
    unnamedAgent: "Unbenannter A2A-Agent",
    providerUnspecified: "Anbieter nicht angegeben",
    httpsVerified: "HTTPS verifiziert",
    httpsUnverified: "Nicht verifiziert",
    noChecksInGroup: "Keine Prüfungen in dieser Filtergruppe.",
    errEmptyUrl: "Geben Sie eine öffentliche HTTPS-URL ein (z. B. https://a2abench.com).",
    errEmptyJson: "Fügen Sie ein gültiges A2A Agent Card JSON-Objekt ein.",
    errInvalidJson: "Ungültige JSON-Syntax",
    errWorkerUnavailable:
      "Live-Edge-Benchmarks erfordern die Cloudflare Worker API. Wechseln Sie für Offline-Tests zu 'JSON-Karte einfügen'.",
    errBenchmarkGeneric: "Der 6-Stufen-Live-Benchmark konnte nicht abgeschlossen werden.",
  },
  fr: {
    eyebrow: "Laboratoire Benchmark A2A Live & Terrain Fonctionnel",
    labTitle: "Benchmark Live A2A en 6 étapes",
    labSubtitle:
      "Testez en direct tout agent A2A public : découverte, erreurs JSON-RPC 2.0, exécution réelle message/send, TTFT streaming SSE, latence P50/P95 multi-tours et CORS/x402.",
    modeBenchmark: "Benchmark Live 6 étapes",
    modeCard: "Audit de schéma Card",
    modeJson: "Coller la carte JSON",
    quickTargets: "Cible live rapide",
    liveServerChip: "Serveur Live A2ABench",
    targetUrlLabel: "URL de l'agent cible ou de l'Agent Card",
    promptLabel: "Prompt fonctionnel personnalisé (message/send)",
    promptPlaceholder: "Recommande les meilleurs agents A2A basse latence compatibles x402.",
    keywordsLabel: "Mots-clés attendus (assertions optionnelles)",
    keywordsPlaceholder: "A2A, stripe, x402",
    keywordsHint: "Termes séparés par des virgules vérifiés sur la réponse live de l'agent.",
    roundsLabel: "Tours de latence",
    roundUnit: "tours",
    sseLabel: "Tester le flux SSE message/stream",
    sseOn: "SSE Activé",
    sseOff: "SSE Désactivé",
    authDrawerTitle: "En-têtes Auth / Paiement (en mémoire uniquement, jamais journalisés)",
    authDrawerHint:
      "Les identifiants optionnels sont transmis en mémoire vers le point RPC cible et exclus des transcriptions et de Cloudflare D1.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE (x402)",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "Afficher",
    hideSecret: "Masquer",
    runBenchmarkBtn: "Lancer le benchmark live 6 étapes",
    rerunBenchmarkBtn: "Relancer le benchmark",
    runningBenchmarkBtn: "Exécution des 6 étapes...",
    runCardBtn: "Auditer la carte",
    rerunCardBtn: "Relancer l'audit",
    runningStagesHint:
      "Requêtes réelles depuis Cloudflare Edge sur les 6 étapes (Découverte -> Wire -> message/send -> SSE -> P95 -> CORS/x402)...",
    switchToCardAudit: "Exécuter l'audit de schéma à la place",
    inspectSampleCardBtn: "Auditer la carte d'exemple indexée",
    liveEdgeMode: "Benchmark Edge Live",
    cliLocalMode: "Benchmark CLI Local",
    persistedD1: "Persisté dans D1",
    runIdLabel: "ID d'exécution",
    rawRunJson: "JSON brut",
    recommendedPrefix: "Recommandé",
    copyJson: "Copier JSON",
    totalDuration: "Durée totale",
    cardUrlLabel: "Carte résolue",
    rpcEndpointLabel: "Point RPC",
    pillarPerformance: "Performance",
    pillarPerformanceSub: "Latence edge réelle, gigue et TTFT SSE",
    pillarFunctionality: "Fonctionnalité",
    pillarFunctionalitySub: "Exécution message/send, tasks/get et SSE",
    pillarUsage: "Usage & Ergonomie",
    pillarUsageSub: "Conformité JSON-RPC 2.0, CORS, sécurité et x402",
    metricDiscoveryTtfb: "TTFB Découverte",
    metricRpcP50: "RPC P50",
    metricRpcP95: "RPC P95",
    metricJitter: "Gigue",
    metricSseTtft: "TTFT SSE",
    metricSuccessRate: "Taux de succès",
    metricThroughput: "Débit",
    metricRpcMethod: "Méthode RPC",
    metricTaskState: "État de tâche",
    metricTasksGet: "tasks/get",
    metricSseStream: "Flux SSE",
    metricAssertions: "Assertions",
    metricJsonRpcEnvelope: "JSON-RPC 2.0",
    metricNegMethodHygiene: "Hygiène -32601",
    metricCorsPreflight: "Pré-vol CORS",
    metricOpaqueExecution: "Sortie sécurisée",
    metricX402Ap2: "x402 / AP2",
    statusPass: "Réussi",
    statusWarn: "Alerte",
    statusFail: "Échec",
    statusSkipped: "Ignoré",
    yesVerified: "Vérifié",
    yesSupported: "Supporté",
    cleanLabel: "Propre",
    warningLabel: "Alerte",
    detectedLabel: "Détecté",
    notDeclaredLabel: "Non déclaré",
    gatedLabel: "Protégé Auth / 402",
    notAvailable: "N/D",
    timelineTitle: "Chronologie des 6 étapes",
    filterAll: "Tout",
    filterPassed: "Réussis",
    filterIssues: "Alertes & Échecs",
    stageTitles: {
      discovery: "1. Découverte Agent Card & Audit de schéma",
      wire_conformance: "2. Conformité JSON-RPC 2.0 & erreurs négatives",
      functionality: "3. Exécution fonctionnelle live (message/send + tasks/get)",
      streaming_sse: "4. Streaming SSE temps réel (TTFT message/stream)",
      performance: "5. Batterie latence de queue & débit multi-tours",
      usage_security: "6. Ergonomie, CORS, sécurité opaque & x402",
    },
    stageShort: {
      discovery: "Découverte",
      wire_conformance: "JSON-RPC Wire",
      functionality: "message/send",
      streaming_sse: "Flux SSE",
      performance: "P50 / P95",
      usage_security: "CORS / x402",
    },
    noStagesInFilter: "Aucune étape ne correspond à ce filtre.",
    expandDetails: "Détails",
    collapseDetails: "Masquer",
    outputPreviewTitle: "Aperçu de la réponse fonctionnelle live",
    promptUsedLabel: "Prompt envoyé",
    liveAgentResponseLabel: "Réponse réelle de l'agent",
    artifactsLabel: "Artefacts",
    emptyOutputNote: "Aucun contenu texte n'a été extrait de la réponse RPC.",
    authGatedNote:
      "Cet agent a renvoyé un défi d'authentification ou HTTP 402. Ajoutez vos en-têtes en mémoire ci-dessus.",
    assertionsTitle: "Assertions de mots-clés",
    noAssertionsConfigured: "Aucune assertion configurée pour ce test.",
    transcriptsTitle: "Transcriptions réseau assainies",
    showTranscripts: "Déplier les transcriptions",
    hideTranscripts: "Replier les transcriptions",
    transcriptStage: "Étape",
    transcriptHttp: "HTTP",
    transcriptRequest: "Aperçu requête",
    transcriptResponse: "Aperçu réponse",
    noTranscripts: "Aucune transcription enregistrée.",
    recentRunsTitle: "Exécutions live récentes",
    recentRunsSubtitle: "Mesures persistées dans Cloudflare D1 — cliquez une ligne pour inspecter.",
    refreshRuns: "Actualiser",
    loadingRuns: "Chargement des exécutions...",
    noRecentRuns: "Aucune exécution enregistrée. Cliquez sur Serveur Live A2ABench ci-dessus.",
    viewingRun: "En cours",
    loadRun: "Charger",
    provLiveEdge: "Requête Edge Live",
    provIndexedSample: "Carte d'exemple indexée",
    provLocalSchema: "Validation locale",
    unnamedAgent: "Agent A2A sans nom",
    providerUnspecified: "Fournisseur non précisé",
    httpsVerified: "HTTPS vérifié",
    httpsUnverified: "Non vérifié",
    noChecksInGroup: "Aucune vérification dans ce groupe.",
    errEmptyUrl: "Saisissez une URL HTTPS publique (ex. https://a2abench.com).",
    errEmptyJson: "Collez un objet JSON Agent Card A2A valide.",
    errInvalidJson: "Syntaxe JSON invalide",
    errWorkerUnavailable:
      "Le benchmark edge nécessite l'API Cloudflare Worker. Utilisez « Coller la carte JSON » pour un audit local.",
    errBenchmarkGeneric: "Impossible de terminer le benchmark live en 6 étapes.",
  },
  ja: {
    eyebrow: "ライブ A2A ベンチマークラボ & 機能プレイグラウンド",
    labTitle: "6段階ライブ A2A エージェント評価",
    labSubtitle:
      "公開 A2A エージェントに対し、カード発見・JSON-RPC 2.0 異常系検証・実タスク message/send・SSE ストリーミング TTFT・複数回 P50/P95 計測・CORS/x402 をリアルタイム実測します。",
    modeBenchmark: "6段階ライブベンチマーク",
    modeCard: "カードスキーマ監査",
    modeJson: "JSONカードを貼付",
    quickTargets: "クイック実測対象",
    liveServerChip: "A2ABench ライブサーバー",
    targetUrlLabel: "対象エージェント URL または Agent Card URL",
    promptLabel: "カスタム機能プロンプト（message/send）",
    promptPlaceholder: "x402 決済に対応した低遅延 A2A エージェントを推薦してください。",
    keywordsLabel: "期待キーワード（任意アサーション）",
    keywordsPlaceholder: "A2A, stripe, x402",
    keywordsHint: "カンマ区切りで指定し、エージェントの実応答と自動照合します。",
    roundsLabel: "計測ラウンド数",
    roundUnit: "回",
    sseLabel: "message/stream SSE を検証",
    sseOn: "SSE オン",
    sseOff: "SSE オフ",
    authDrawerTitle: "認証 / 課金ヘッダー（メモリ内のみ・ログ非保存）",
    authDrawerHint:
      "入力したヘッダーはメモリ内のみで対象 RPC へ送信され、通信ログや Cloudflare D1 には一切保存されません。",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE (x402)",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "表示",
    hideSecret: "非表示",
    runBenchmarkBtn: "6段階ライブ評価を実行",
    rerunBenchmarkBtn: "ライブ評価を再実行",
    runningBenchmarkBtn: "6段階プローブ実行中...",
    runCardBtn: "カード監査を実行",
    rerunCardBtn: "再監査",
    runningStagesHint:
      "Cloudflare エッジから全6段階の実通信を実行中（発見 -> Wire -> message/send -> SSE -> P95 -> CORS/x402）...",
    switchToCardAudit: "代わりにカードスキーマ監査を実行",
    inspectSampleCardBtn: "収録サンプルカードを監査",
    liveEdgeMode: "エッジライブ実測",
    cliLocalMode: "CLI ローカル実測",
    persistedD1: "D1 永続化済",
    runIdLabel: "実行 ID",
    rawRunJson: "生 JSON を開く",
    recommendedPrefix: "推奨ティア",
    copyJson: "JSON コピー",
    totalDuration: "合計所要時間",
    cardUrlLabel: "解決カード URL",
    rpcEndpointLabel: "RPC エンドポイント",
    pillarPerformance: "性能（Performance）",
    pillarPerformanceSub: "実測レイテンシ・ジッター・SSE TTFT",
    pillarFunctionality: "機能（Functionality）",
    pillarFunctionalitySub: "実 message/send 実行・tasks/get・SSE",
    pillarUsage: "実用・安全性（Usage）",
    pillarUsageSub: "JSON-RPC 2.0 準拠・CORS・安全性・x402",
    metricDiscoveryTtfb: "発見 TTFB",
    metricRpcP50: "RPC P50",
    metricRpcP95: "RPC P95",
    metricJitter: "ジッター",
    metricSseTtft: "SSE TTFT",
    metricSuccessRate: "成功率",
    metricThroughput: "スループット",
    metricRpcMethod: "RPC メソッド",
    metricTaskState: "タスク状態",
    metricTasksGet: "tasks/get",
    metricSseStream: "SSE ストリーム",
    metricAssertions: "アサーション",
    metricJsonRpcEnvelope: "JSON-RPC 2.0",
    metricNegMethodHygiene: "-32601 準拠",
    metricCorsPreflight: "CORS プリフライト",
    metricOpaqueExecution: "機密非漏洩",
    metricX402Ap2: "x402 / AP2",
    statusPass: "合格",
    statusWarn: "警告",
    statusFail: "失敗",
    statusSkipped: "スキップ",
    yesVerified: "検証済",
    yesSupported: "対応",
    cleanLabel: "安全",
    warningLabel: "警告あり",
    detectedLabel: "検出済",
    notDeclaredLabel: "未宣言",
    gatedLabel: "認証 / 402 保護",
    notAvailable: "対象外",
    timelineTitle: "6段階実行タイムライン",
    filterAll: "すべて",
    filterPassed: "合格",
    filterIssues: "警告・失敗",
    stageTitles: {
      discovery: "1. Agent Card 発見 & スキーマ監査",
      wire_conformance: "2. JSON-RPC 2.0 ワイヤー & 異常系準拠確認",
      functionality: "3. 実タスク機能実行（message/send + tasks/get）",
      streaming_sse: "4. リアルタイム SSE ストリーミング（message/stream TTFT）",
      performance: "5. 複数回テールレイテンシ & スループット測定",
      usage_security: "6. 実用性・CORS・出力安全性・x402",
    },
    stageShort: {
      discovery: "カード発見",
      wire_conformance: "JSON-RPC",
      functionality: "message/send",
      streaming_sse: "SSE ストリーム",
      performance: "P50 / P95",
      usage_security: "CORS / x402",
    },
    noStagesInFilter: "該当するステージはありません。",
    expandDetails: "詳細",
    collapseDetails: "閉じる",
    outputPreviewTitle: "実機能レスポンスプレビュー",
    promptUsedLabel: "送信プロンプト",
    liveAgentResponseLabel: "エージェント実応答",
    artifactsLabel: "アーティファクト",
    emptyOutputNote: "ライブ RPC 応答からテキスト出力を抽出できませんでした。",
    authGatedNote:
      "認証または HTTP 402 課金チャレンジが返されました。上部の認証ヘッダー欄に一時認証情報を入力して再評価できます。",
    assertionsTitle: "キーワードアサーション",
    noAssertionsConfigured: "この実行ではキーワードアサーションが未設定です。",
    transcriptsTitle: "サニタイズ済ワイヤートランスクリプト",
    showTranscripts: "通信ログを展開",
    hideTranscripts: "通信ログを折りたたむ",
    transcriptStage: "ステージ",
    transcriptHttp: "HTTP",
    transcriptRequest: "リクエスト概要",
    transcriptResponse: "レスポンス概要",
    noTranscripts: "記録された通信ログはありません。",
    recentRunsTitle: "最近のライブ評価履歴",
    recentRunsSubtitle: "Cloudflare D1 に保存された実測履歴。行をクリックすると詳細を読み込みます。",
    refreshRuns: "更新",
    loadingRuns: "履歴を読み込み中...",
    noRecentRuns: "履歴がまだありません。上の A2ABench ライブサーバーをクリックして最初の実測を実行できます。",
    viewingRun: "表示中",
    loadRun: "読み込む",
    provLiveEdge: "ライブエッジ取得",
    provIndexedSample: "収録サンプル検証",
    provLocalSchema: "ローカル検証",
    unnamedAgent: "名称未設定 A2A エージェント",
    providerUnspecified: "提供元未指定",
    httpsVerified: "HTTPS 検証済",
    httpsUnverified: "未検証",
    noChecksInGroup: "このグループに該当する項目はありません。",
    errEmptyUrl: "公開 HTTPS URL を入力してください（例: https://a2abench.com）。",
    errEmptyJson: "有効な A2A Agent Card JSON を貼り付けてください。",
    errInvalidJson: "JSON 構文エラー",
    errWorkerUnavailable:
      "ライブ評価には Cloudflare Worker API が必要です。「JSONカードを貼付」でオフライン検証できます。",
    errBenchmarkGeneric: "この対象に対する6段階ライブ評価を完了できませんでした。",
  },
  ko: {
    eyebrow: "라이브 A2A 벤치마크 랩 & 기능 플레이그라운드",
    labTitle: "6단계 실시간 A2A 에이전트 벤치마크",
    labSubtitle:
      "공개 A2A 에이전트를 실시간으로 검증합니다: 카드 탐색, JSON-RPC 2.0 오류 검증, 실제 message/send 실행, SSE 스트리밍 TTFT, 다회차 P50/P95 지연 및 CORS/x402.",
    modeBenchmark: "6단계 라이브 벤치마크",
    modeCard: "카드 스키마 감사",
    modeJson: "JSON 카드 붙여넣기",
    quickTargets: "빠른 라이브 대상",
    liveServerChip: "A2ABench 라이브 서버",
    targetUrlLabel: "대상 에이전트 URL 또는 Agent Card URL",
    promptLabel: "사용자 지정 기능 프롬프트 (message/send)",
    promptPlaceholder: "x402 결제를 지원하는 최저 지연 A2A 에이전트를 추천해 주세요.",
    keywordsLabel: "기대 키워드 (선택적 어서션)",
    keywordsPlaceholder: "A2A, stripe, x402",
    keywordsHint: "쉼표로 구분된 키워드를 에이전트의 실제 응답과 대조 검증합니다.",
    roundsLabel: "지연 측정 라운드",
    roundUnit: "회",
    sseLabel: "message/stream SSE 테스트",
    sseOn: "SSE 켜짐",
    sseOff: "SSE 꺼짐",
    authDrawerTitle: "인증 / 유료 에이전트 헤더 (메모리 전용, 절대 기록 안 됨)",
    authDrawerHint:
      "선택적 자격 증명은 메모리 내에서만 대상 RPC로 전달되며 모든 트랜스크립트와 Cloudflare D1에서 제거됩니다.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE (x402)",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "표시",
    hideSecret: "숨기기",
    runBenchmarkBtn: "6단계 라이브 벤치마크 실행",
    rerunBenchmarkBtn: "라이브 벤치마크 재실행",
    runningBenchmarkBtn: "6단계 프로브 실행 중...",
    runCardBtn: "카드 감사 실행",
    rerunCardBtn: "다시 감사",
    runningStagesHint:
      "Cloudflare Edge에서 6단계 실측 프로브 실행 중 (탐색 -> Wire -> message/send -> SSE -> P95 -> CORS/x402)...",
    switchToCardAudit: "대신 카드 스키마 감사 실행",
    inspectSampleCardBtn: "인덱싱된 샘플 카드 감사",
    liveEdgeMode: "엣지 라이브 실측",
    cliLocalMode: "CLI 로컬 실측",
    persistedD1: "D1 저장됨",
    runIdLabel: "실행 ID",
    rawRunJson: "원본 JSON 보기",
    recommendedPrefix: "권장 등급",
    copyJson: "JSON 복사",
    totalDuration: "총 소요 시간",
    cardUrlLabel: "확인된 카드",
    rpcEndpointLabel: "RPC 엔드포인트",
    pillarPerformance: "성능 (Performance)",
    pillarPerformanceSub: "실측 엣지 지연, 지터 및 SSE TTFT",
    pillarFunctionality: "기능 (Functionality)",
    pillarFunctionalitySub: "실제 message/send, tasks/get 및 SSE",
    pillarUsage: "사용성 & 보안 (Usage)",
    pillarUsageSub: "JSON-RPC 2.0 규격, CORS, 안전성 및 x402",
    metricDiscoveryTtfb: "탐색 TTFB",
    metricRpcP50: "RPC P50",
    metricRpcP95: "RPC P95",
    metricJitter: "지터",
    metricSseTtft: "SSE TTFT",
    metricSuccessRate: "성공률",
    metricThroughput: "처리량",
    metricRpcMethod: "RPC 메서드",
    metricTaskState: "작업 상태",
    metricTasksGet: "tasks/get",
    metricSseStream: "SSE 스트림",
    metricAssertions: "어서션",
    metricJsonRpcEnvelope: "JSON-RPC 2.0",
    metricNegMethodHygiene: "-32601 오류 규격",
    metricCorsPreflight: "CORS 프리플라이트",
    metricOpaqueExecution: "출력 안전성",
    metricX402Ap2: "x402 / AP2",
    statusPass: "통과",
    statusWarn: "경고",
    statusFail: "실패",
    statusSkipped: "건너뜀",
    yesVerified: "검증됨",
    yesSupported: "지원됨",
    cleanLabel: "안전",
    warningLabel: "경고",
    detectedLabel: "감지됨",
    notDeclaredLabel: "미선언",
    gatedLabel: "인증 / 402 필요",
    notAvailable: "없음",
    timelineTitle: "6단계 실행 타임라인",
    filterAll: "전체",
    filterPassed: "통과",
    filterIssues: "경고 및 실패",
    stageTitles: {
      discovery: "1. Agent Card 탐색 및 스키마 감사",
      wire_conformance: "2. JSON-RPC 2.0 와이어 및 오류 규격 검증",
      functionality: "3. 실시간 기능 작업 실행 (message/send + tasks/get)",
      streaming_sse: "4. 실시간 SSE 스트리밍 (message/stream TTFT)",
      performance: "5. 다회차 테일 지연 및 처리량 측정",
      usage_security: "6. 사용성, CORS, 출력 안전성 및 x402",
    },
    stageShort: {
      discovery: "카드 탐색",
      wire_conformance: "JSON-RPC",
      functionality: "message/send",
      streaming_sse: "SSE 스트림",
      performance: "P50 / P95",
      usage_security: "CORS / x402",
    },
    noStagesInFilter: "이 필터에 해당하는 단계가 없습니다.",
    expandDetails: "세부 정보",
    collapseDetails: "접기",
    outputPreviewTitle: "실제 기능 응답 미리보기",
    promptUsedLabel: "전송된 프롬프트",
    liveAgentResponseLabel: "에이전트 실시간 응답",
    artifactsLabel: "아티팩트",
    emptyOutputNote: "실시간 RPC 응답에서 텍스트 출력을 추출하지 못했습니다.",
    authGatedNote:
      "이 에이전트는 인증 또는 HTTP 402 결제 챌린지를 반환했습니다. 상단에서 메모리 전용 헤더를 입력하세요.",
    assertionsTitle: "키워드 어서션",
    noAssertionsConfigured: "이 실행에 설정된 키워드 어서션이 없습니다.",
    transcriptsTitle: "정제된 와이어 트랜스크립트",
    showTranscripts: "트랜스크립트 펼치기",
    hideTranscripts: "트랜스크립트 접기",
    transcriptStage: "단계",
    transcriptHttp: "HTTP",
    transcriptRequest: "요청 미리보기",
    transcriptResponse: "응답 미리보기",
    noTranscripts: "기록된 트랜스크립트가 없습니다.",
    recentRunsTitle: "최근 라이브 벤치마크 기록",
    recentRunsSubtitle: "Cloudflare D1에 저장된 실측 기록 — 행을 클릭해 불러오세요.",
    refreshRuns: "새로고침",
    loadingRuns: "최근 기록 불러오는 중...",
    noRecentRuns: "기록된 라이브 실행이 없습니다. 위의 A2ABench 라이브 서버를 클릭해 시작하세요.",
    viewingRun: "보는 중",
    loadRun: "불러오기",
    provLiveEdge: "라이브 엣지 조회",
    provIndexedSample: "인덱싱 샘플 검증",
    provLocalSchema: "로컬 스키마 검증",
    unnamedAgent: "이름 없는 A2A 에이전트",
    providerUnspecified: "제공자 미지정",
    httpsVerified: "HTTPS 검증됨",
    httpsUnverified: "미검증",
    noChecksInGroup: "이 필터 그룹에 항목이 없습니다.",
    errEmptyUrl: "공개 HTTPS URL을 입력하세요 (예: https://a2abench.com).",
    errEmptyJson: "유효한 A2A Agent Card JSON 객체를 붙여넣으세요.",
    errInvalidJson: "잘못된 JSON 구문",
    errWorkerUnavailable:
      "라이브 엣지 벤치마크에는 Cloudflare Worker API가 필요합니다. 오프라인 감사는 'JSON 카드 붙여넣기'를 사용하세요.",
    errBenchmarkGeneric: "이 대상의 6단계 라이브 벤치마크를 완료할 수 없습니다.",
  },
  pt: {
    eyebrow: "Laboratório de Benchmark A2A ao Vivo & Playground Funcional",
    labTitle: "Benchmark A2A ao Vivo em 6 Etapas",
    labSubtitle:
      "Teste qualquer agente A2A público ao vivo: descoberta, erros JSON-RPC 2.0, execução real message/send, TTFT de streaming SSE, latência P50/P95 em múltiplas rodadas e CORS/x402.",
    modeBenchmark: "Benchmark ao Vivo 6 Etapas",
    modeCard: "Auditoria de Esquema Card",
    modeJson: "Colar Cartão JSON",
    quickTargets: "Alvo rápido ao vivo",
    liveServerChip: "Servidor Ao Vivo A2ABench",
    targetUrlLabel: "URL do Agente ou do Agent Card",
    promptLabel: "Prompt Funcional Personalizado (message/send)",
    promptPlaceholder: "Recomende os melhores agentes A2A de baixa latência com suporte a x402.",
    keywordsLabel: "Palavras-chave esperadas (asserções opcionais)",
    keywordsPlaceholder: "A2A, stripe, x402",
    keywordsHint: "Termos separados por vírgula validados na resposta real do agente.",
    roundsLabel: "Rodadas de Latência",
    roundUnit: "rodadas",
    sseLabel: "Testar SSE message/stream",
    sseOn: "SSE Ativo",
    sseOff: "SSE Inativo",
    authDrawerTitle: "Cabeçalhos Auth / Pagos (Apenas em Memória, Nunca Registrados)",
    authDrawerHint:
      "Credenciais opcionais são encaminhadas apenas em memória ao endpoint RPC e removidas das transcrições e do Cloudflare D1.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE (x402)",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "Mostrar valor",
    hideSecret: "Ocultar valor",
    runBenchmarkBtn: "Executar Benchmark ao Vivo 6 Etapas",
    rerunBenchmarkBtn: "Reexecutar Benchmark",
    runningBenchmarkBtn: "Executando 6 Etapas...",
    runCardBtn: "Executar Auditoria",
    rerunCardBtn: "Reauditar",
    runningStagesHint:
      "Executando sondagens reais via Cloudflare Edge nas 6 etapas (Descoberta -> Wire -> message/send -> SSE -> P95 -> CORS/x402)...",
    switchToCardAudit: "Executar Auditoria de Esquema em vez disso",
    inspectSampleCardBtn: "Inspecionar Cartão de Amostra Indexado",
    liveEdgeMode: "Benchmark Edge ao Vivo",
    cliLocalMode: "Benchmark CLI Local",
    persistedD1: "Salvo no D1",
    runIdLabel: "ID da Execução",
    rawRunJson: "JSON Bruto",
    recommendedPrefix: "Recomendado",
    copyJson: "Copiar JSON",
    totalDuration: "Duração Total",
    cardUrlLabel: "Cartão Resolvido",
    rpcEndpointLabel: "Endpoint RPC",
    pillarPerformance: "Desempenho",
    pillarPerformanceSub: "Latência edge real, jitter e TTFT SSE",
    pillarFunctionality: "Funcionalidade",
    pillarFunctionalitySub: "Execução message/send, tasks/get e SSE",
    pillarUsage: "Uso & Ergonomia",
    pillarUsageSub: "Higiene JSON-RPC 2.0, CORS, segurança e x402",
    metricDiscoveryTtfb: "TTFB Descoberta",
    metricRpcP50: "RPC P50",
    metricRpcP95: "RPC P95",
    metricJitter: "Jitter",
    metricSseTtft: "SSE TTFT",
    metricSuccessRate: "Taxa de Sucesso",
    metricThroughput: "Vazão",
    metricRpcMethod: "Método RPC",
    metricTaskState: "Estado da Tarefa",
    metricTasksGet: "tasks/get",
    metricSseStream: "Fluxo SSE",
    metricAssertions: "Asserções",
    metricJsonRpcEnvelope: "JSON-RPC 2.0",
    metricNegMethodHygiene: "Higiene -32601",
    metricCorsPreflight: "Preflight CORS",
    metricOpaqueExecution: "Execução Segura",
    metricX402Ap2: "x402 / AP2",
    statusPass: "Aprovado",
    statusWarn: "Alerta",
    statusFail: "Falha",
    statusSkipped: "Ignorado",
    yesVerified: "Verificado",
    yesSupported: "Suportado",
    cleanLabel: "Limpo",
    warningLabel: "Alerta",
    detectedLabel: "Detectado",
    notDeclaredLabel: "Não declarado",
    gatedLabel: "Restrito Auth / 402",
    notAvailable: "N/D",
    timelineTitle: "Linha do Tempo das 6 Etapas",
    filterAll: "Todos",
    filterPassed: "Aprovados",
    filterIssues: "Alertas e Falhas",
    stageTitles: {
      discovery: "1. Descoberta do Agent Card e Auditoria de Esquema",
      wire_conformance: "2. Conformidade JSON-RPC 2.0 e Erros Negativos",
      functionality: "3. Execução Funcional ao Vivo (message/send + tasks/get)",
      streaming_sse: "4. Streaming SSE em Tempo Real (TTFT message/stream)",
      performance: "5. Bateria de Latência de Cauda e Vazão",
      usage_security: "6. Ergonomia, CORS, Segurança Opaca e x402",
    },
    stageShort: {
      discovery: "Descoberta",
      wire_conformance: "JSON-RPC Wire",
      functionality: "message/send",
      streaming_sse: "Fluxo SSE",
      performance: "P50 / P95",
      usage_security: "CORS / x402",
    },
    noStagesInFilter: "Nenhuma etapa corresponde a este filtro.",
    expandDetails: "Detalhes",
    collapseDetails: "Ocultar",
    outputPreviewTitle: "Prévia da Resposta Funcional Real",
    promptUsedLabel: "Prompt enviado",
    liveAgentResponseLabel: "Resposta real do agente",
    artifactsLabel: "Artefatos",
    emptyOutputNote: "Nenhum texto foi extraído da resposta RPC ao vivo.",
    authGatedNote:
      "Este agente retornou um desafio de autenticação ou HTTP 402. Informe os cabeçalhos em memória acima.",
    assertionsTitle: "Asserções de Palavras-chave",
    noAssertionsConfigured: "Nenhuma asserção configurada para esta execução.",
    transcriptsTitle: "Transcrições de Rede Sanitizadas",
    showTranscripts: "Expandir Transcrições",
    hideTranscripts: "Recolher Transcrições",
    transcriptStage: "Etapa",
    transcriptHttp: "HTTP",
    transcriptRequest: "Prévia da Requisição",
    transcriptResponse: "Prévia da Resposta",
    noTranscripts: "Nenhuma transcrição registrada.",
    recentRunsTitle: "Execuções ao Vivo Recentes",
    recentRunsSubtitle: "Telemetria persistida no Cloudflare D1 — clique em uma linha para carregar.",
    refreshRuns: "Atualizar",
    loadingRuns: "Carregando execuções recentes...",
    noRecentRuns: "Nenhuma execução registrada ainda. Clique em Servidor Ao Vivo A2ABench acima.",
    viewingRun: "Visualizando",
    loadRun: "Carregar",
    provLiveEdge: "Coleta Edge ao Vivo",
    provIndexedSample: "Amostra Indexada",
    provLocalSchema: "Validação Local",
    unnamedAgent: "Agente A2A sem nome",
    providerUnspecified: "Provedor não especificado",
    httpsVerified: "HTTPS Verificado",
    httpsUnverified: "Não verificado",
    noChecksInGroup: "Nenhuma verificação neste grupo.",
    errEmptyUrl: "Informe uma URL HTTPS pública (ex.: https://a2abench.com).",
    errEmptyJson: "Cole um objeto JSON de Agent Card A2A válido.",
    errInvalidJson: "Sintaxe JSON inválida",
    errWorkerUnavailable:
      "O benchmark edge requer a API Cloudflare Worker. Use 'Colar Cartão JSON' para auditoria offline.",
    errBenchmarkGeneric: "Não foi possível concluir o benchmark ao vivo em 6 etapas.",
  },
  ar: {
    eyebrow: "مختبر قياس A2A المباشر وبيئة الاختبار الوظيفي",
    labTitle: "اختبار قياس A2A المباشر من 6 مراحل",
    labSubtitle:
      "اختبر أي وكيل A2A عام مباشرةً: الاكتشاف، أخطاء JSON-RPC 2.0، التنفيذ الفعلي عبر message/send، زمن أول حدث SSE TTFT، قياس P50/P95 متعدد الجولات وفحص CORS/x402.",
    modeBenchmark: "قياس مباشر من 6 مراحل",
    modeCard: "تدقيق مخطط البطاقة",
    modeJson: "لصق بطاقة JSON",
    quickTargets: "هدف مباشر سريع",
    liveServerChip: "خادم A2ABench المباشر",
    targetUrlLabel: "رابط الوكيل المستهدف أو رابط Agent Card",
    promptLabel: "أمر اختبار وظيفي مخصص (message/send)",
    promptPlaceholder: "رشّح أفضل وكلاء A2A منخفضي زمن الاستجابة الداعمين لمدفوعات x402.",
    keywordsLabel: "الكلمات المفتاحية المتوقعة (تأكيدات اختيارية)",
    keywordsPlaceholder: "A2A, stripe, x402",
    keywordsHint: "كلمات مفصولة بفواصل يُتحقق من وجودها في الاستجابة الفعلية للوكيل.",
    roundsLabel: "جولات قياس الزمن",
    roundUnit: "جولات",
    sseLabel: "اختبار بث message/stream SSE",
    sseOn: "SSE مفعّل",
    sseOff: "SSE متوقف",
    authDrawerTitle: "ترويسات المصادقة / الدفع (في الذاكرة فقط، لا تُسجّل أبداً)",
    authDrawerHint:
      "تُمرر بيانات الاعتماد الاختيارية في الذاكرة فقط إلى نقطة RPC المستهدفة وتُحذف تماماً من السجلات وقاعدة Cloudflare D1.",
    authBearerLabel: "Authorization",
    authPaymentLabel: "PAYMENT-SIGNATURE (x402)",
    authMandateLabel: "X-AP2-Mandate",
    showSecret: "إظهار القيمة",
    hideSecret: "إخفاء القيمة",
    runBenchmarkBtn: "تشغيل القياس المباشر (6 مراحل)",
    rerunBenchmarkBtn: "إعادة تشغيل القياس المباشر",
    runningBenchmarkBtn: "جارٍ تنفيذ المراحل الست...",
    runCardBtn: "تشغيل تدقيق البطاقة",
    rerunCardBtn: "إعادة التدقيق",
    runningStagesHint:
      "جارٍ تنفيذ طلبات فعلية عبر Cloudflare Edge للمراحل الست (الاكتشاف ← البروتوكول ← message/send ← SSE ← P95 ← CORS/x402)...",
    switchToCardAudit: "تشغيل تدقيق مخطط البطاقة بدلاً من ذلك",
    inspectSampleCardBtn: "فحص بطاقة العينة المفهرسة",
    liveEdgeMode: "قياس مباشر عبر الحافة",
    cliLocalMode: "قياس محلي عبر CLI",
    persistedD1: "محفوظ في D1",
    runIdLabel: "معرّف التشغيل",
    rawRunJson: "عرض JSON الخام",
    recommendedPrefix: "الموصى به",
    copyJson: "نسخ JSON",
    totalDuration: "المدة الإجمالية",
    cardUrlLabel: "البطاقة المحلولة",
    rpcEndpointLabel: "نقطة RPC",
    pillarPerformance: "الأداء الفعلي",
    pillarPerformanceSub: "زمن استجابة الحافة والتذبذب وSSE TTFT",
    pillarFunctionality: "الوظائف الفعلية",
    pillarFunctionalitySub: "تنفيذ message/send وtasks/get وبث SSE",
    pillarUsage: "الاستخدام والأمان",
    pillarUsageSub: "معايير JSON-RPC 2.0 وCORS والأمان وx402",
    metricDiscoveryTtfb: "زمن الاكتشاف TTFB",
    metricRpcP50: "RPC P50",
    metricRpcP95: "RPC P95",
    metricJitter: "التذبذب",
    metricSseTtft: "SSE TTFT",
    metricSuccessRate: "نسبة النجاح",
    metricThroughput: "معدل الإنتاجية",
    metricRpcMethod: "طريقة RPC",
    metricTaskState: "حالة المهمة",
    metricTasksGet: "tasks/get",
    metricSseStream: "بث SSE",
    metricAssertions: "التأكيدات",
    metricJsonRpcEnvelope: "غلاف JSON-RPC 2.0",
    metricNegMethodHygiene: "خطأ -32601",
    metricCorsPreflight: "فحص CORS",
    metricOpaqueExecution: "سلامة التنفيذ",
    metricX402Ap2: "x402 / AP2",
    statusPass: "ناجح",
    statusWarn: "تنبيه",
    statusFail: "فشل",
    statusSkipped: "تم التخطي",
    yesVerified: "تم التحقق",
    yesSupported: "مدعوم",
    cleanLabel: "سليم",
    warningLabel: "تنبيه",
    detectedLabel: "مكتشف",
    notDeclaredLabel: "غير معلن",
    gatedLabel: "يتطلب مصادقة / 402",
    notAvailable: "غير متاح",
    timelineTitle: "الجدول الزمني لتنفيذ المراحل الست",
    filterAll: "الكل",
    filterPassed: "الناجحة",
    filterIssues: "التنبيهات والإخفاقات",
    stageTitles: {
      discovery: "1. اكتشاف Agent Card وتدقيق المخطط",
      wire_conformance: "2. مطابقة JSON-RPC 2.0 وأخطاء الإدخال السلبي",
      functionality: "3. التنفيذ الوظيفي المباشر (message/send + tasks/get)",
      streaming_sse: "4. البث الفوري عبر SSE (زمن message/stream TTFT)",
      performance: "5. قياس زمن الاستجابة متعدد الجولات والإنتاجية",
      usage_security: "6. سهولة الاستخدام وCORS وسلامة التنفيذ وx402",
    },
    stageShort: {
      discovery: "الاكتشاف",
      wire_conformance: "بروتوكول RPC",
      functionality: "message/send",
      streaming_sse: "بث SSE",
      performance: "P50 / P95",
      usage_security: "CORS / x402",
    },
    noStagesInFilter: "لا توجد مراحل تطابق هذا التصفية.",
    expandDetails: "التفاصيل",
    collapseDetails: "إخفاء",
    outputPreviewTitle: "معاينة الاستجابة الوظيفية الفعلية",
    promptUsedLabel: "الأمر المرسل",
    liveAgentResponseLabel: "استجابة الوكيل المباشرة",
    artifactsLabel: "المخرجات المهيكلة",
    emptyOutputNote: "لم يُستخرج نص من استجابة RPC المباشرة.",
    authGatedNote:
      "أعاد هذا الوكيل تحدي مصادقة أو دفع HTTP 402. أدخل ترويسات الذاكرة المؤقتة أعلاه لإعادة القياس.",
    assertionsTitle: "تأكيدات الكلمات المفتاحية",
    noAssertionsConfigured: "لم تُضبط كلمات مفتاحية للتأكيد في هذا التشغيل.",
    transcriptsTitle: "سجلات الاتصال المنقّحة (Wire Transcripts)",
    showTranscripts: "توسيع السجلات",
    hideTranscripts: "طي السجلات",
    transcriptStage: "المرحلة",
    transcriptHttp: "HTTP",
    transcriptRequest: "معاينة الطلب",
    transcriptResponse: "معاينة الاستجابة",
    noTranscripts: "لا توجد سجلات اتصال مسجلة لهذا التشغيل.",
    recentRunsTitle: "أحدث عمليات القياس المباشرة",
    recentRunsSubtitle: "قياسات فعلية محفوظة في Cloudflare D1 — انقر أي صف لتحميل التقرير الكامل.",
    refreshRuns: "تحديث",
    loadingRuns: "جارٍ تحميل أحدث التشغيلات...",
    noRecentRuns: "لا توجد تشغيلات مسجلة بعد. انقر على خادم A2ABench المباشر أعلاه لتشغيل أول قياس.",
    viewingRun: "قيد العرض",
    loadRun: "تحميل التشغيل",
    provLiveEdge: "جلب مباشر عبر الحافة",
    provIndexedSample: "فحص عينة مفهرسة",
    provLocalSchema: "تحقق محلي للمخطط",
    unnamedAgent: "وكيل A2A بدون اسم",
    providerUnspecified: "المزوّد غير محدد",
    httpsVerified: "HTTPS موثّق",
    httpsUnverified: "غير موثّق",
    noChecksInGroup: "لا توجد فحوصات في هذه المجموعة.",
    errEmptyUrl: "أدخل رابط HTTPS عام للوكيل أو لبطاقة Agent Card (مثل https://a2abench.com).",
    errEmptyJson: "الصق كائن JSON صالحاً لبطاقة A2A Agent Card.",
    errInvalidJson: "صياغة JSON غير صالحة",
    errWorkerUnavailable:
      "يتطلب القياس المباشر عبر الحافة واجهة Cloudflare Worker API. استخدم «لصق بطاقة JSON» للتدقيق المحلي الفوري.",
    errBenchmarkGeneric: "تعذر إكمال القياس المباشر من 6 مراحل لهذا الهدف.",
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

function isLiveServerSample(agent: InspectorSampleAgent): boolean {
  return (
    agent.slug === "a2abench-live-evaluator" ||
    agent.cardUrl.toLowerCase().startsWith("https://a2abench.com/")
  );
}

function shortSampleLabel(agent: InspectorSampleAgent, t: LabI18n): string {
  if (isLiveServerSample(agent)) return t.liveServerChip;
  const lower = agent.slug.toLowerCase();
  if (lower.includes("amplitude")) return "Amplitude";
  if (lower.includes("mandateshield")) return "MandateShield";
  if (lower.includes("agentcard")) return "AgentCard.net";
  if (lower.includes("quicknode")) return "QuickNode x402";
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
      perf?.p50Ms ?? r.rpcP50Ms ?? r.rpc_p50_ms ?? r.p50Ms ?? r.p50_ms ?? parsedFull?.performance.p50Ms,
      0
    ),
    p95Ms: toNum(
      perf?.p95Ms ?? r.rpcP95Ms ?? r.rpc_p95_ms ?? r.p95Ms ?? r.p95_ms ?? parsedFull?.performance.p95Ms,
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
  if (Number.isNaN(d.getTime())) return iso.slice(0, 19).replace("T", " ");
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
  const t = LAB_I18N[locale] ?? LAB_I18N.en;

  // Mode & inputs
  const [mode, setMode] = useState<LabMode>("benchmark");
  const [urlInput, setUrlInput] = useState("");
  const [jsonInput, setJsonInput] = useState("");
  const [promptInput, setPromptInput] = useState("");
  const [keywordsInput, setKeywordsInput] = useState("");
  const [rounds, setRounds] = useState<1 | 3 | 5>(3);
  const [testStreaming, setTestStreaming] = useState(true);

  // Collapsible in-memory headers drawer (never logged, never stored in URL/localStorage)
  const [authDrawerOpen, setAuthDrawerOpen] = useState(false);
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
  const [benchmarkPersisted, setBenchmarkPersisted] = useState<boolean>(false);
  const [cardResult, setCardResult] = useState<A2ACardInspectionResult | null>(null);
  const [provenance, setProvenance] = useState<ProvenanceMode | null>(null);
  const [provenanceNote, setProvenanceNote] = useState<string | null>(null);

  // Result view controls
  const [stageFilter, setStageFilter] = useState<StageFilter>("all");
  const [expandedStages, setExpandedStages] = useState<Record<string, boolean>>({});
  const [transcriptsExpanded, setTranscriptsExpanded] = useState(false);
  const [checkFilter, setCheckFilter] = useState<CheckFilter>("all");
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Recent D1 runs
  const [recentRuns, setRecentRuns] = useState<NormalizedRunSummary[]>([]);
  const [runsLoading, setRunsLoading] = useState(false);
  const [loadingRunId, setLoadingRunId] = useState<string | null>(null);

  const didAutoRun = useRef(false);

  // Ensure A2ABench Live Server is ALWAYS first, followed by curated indexed samples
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

  const applyLoadedBenchmark = useCallback((resObj: LiveBenchmarkResult, persisted: boolean) => {
    setBenchmarkResult(resObj);
    setBenchmarkPersisted(persisted);
    setStageFilter("all");
    // Auto-expand any non-pass stages so warnings/failures are immediately clear
    const initialExpanded: Record<string, boolean> = {};
    for (const st of resObj.stages) {
      if (st.status === "warn" || st.status === "fail") {
        initialExpanded[st.id] = true;
      }
    }
    setExpandedStages(initialExpanded);
    setTranscriptsExpanded(false);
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
          applyLoadedBenchmark(extracted, data.persisted !== false);
          setLoading(false);
          void fetchRecentRuns();
          return;
        }

        const errText =
          typeof data.error === "string" && data.error.trim()
            ? data.error
            : t.errBenchmarkGeneric;
        const hintText = typeof data.hint === "string" && data.hint.trim() ? data.hint : null;
        setErrorMsg(errText);
        setErrorHint(hintText);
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
          if (data.mode === "live_probe") {
            setProvenance("live_edge");
            setProvenanceNote("Cloudflare Workers Edge");
          } else if (data.mode === "demo_seed_card") {
            setProvenance("indexed_sample");
            setProvenanceNote(data.note || t.provIndexedSample);
          } else {
            setProvenance("local_schema");
            setProvenanceNote(t.provLocalSchema);
          }
          setLoading(false);
          return;
        }

        const failure = data as InspectApiFailure;
        setErrorMsg(failure.error || messages.inspector.errorGeneric);
        setErrorHint(failure.hint || null);
        if (matched) {
          setFallbackSample(matched);
        }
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
          setProvenance("local_schema");
          setProvenanceNote(t.provLocalSchema);
          setLoading(false);
          return;
        }

        setErrorMsg(messages.inspector.errorGeneric);
        setErrorHint(t.errWorkerUnavailable);
        setLoading(false);
      }
    },
    [
      findMatchingSample,
      messages.inspector.errorGeneric,
      t.errEmptyUrl,
      t.errWorkerUnavailable,
      t.provIndexedSample,
      t.provLocalSchema,
    ]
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
        setErrorMsg(
          `${t.errInvalidJson}: ${err instanceof Error ? err.message : ""}`.trim()
        );
        setErrorHint(null);
        return;
      }

      setLoading(true);
      setErrorMsg(null);
      setErrorHint(null);
      setFallbackSample(null);

      try {
        const res = await fetch("/api/v1/inspect", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            rawCard: parsed,
            url: sourceUrl || undefined,
          }),
        });
        const contentType = res.headers.get("content-type") ?? "";
        if (res.ok && contentType.includes("application/json")) {
          const data = (await res.json()) as InspectApiSuccess;
          if (data.ok && data.inspection) {
            setCardResult(data.inspection);
            setCheckFilter("all");
            setProvenance("local_schema");
            setProvenanceNote(t.provLocalSchema);
            setLoading(false);
            return;
          }
        }
        throw new Error("FALLBACK_LOCAL");
      } catch {
        const resolved = sourceUrl || "inline://agent-card.json";
        const localAudit = inspectAgentCardObject({
          inputUrl: resolved,
          resolvedCardUrl: resolved,
          card: parsed,
          fetchedLive: false,
          httpStatus: 200,
          ttfbMs: 0,
          tlsValid: resolved.startsWith("https://") || resolved.startsWith("inline://"),
        });
        setCardResult(localAudit);
        setCheckFilter("all");
        setProvenance("local_schema");
        setProvenanceNote(t.provLocalSchema);
        setLoading(false);
      }
    },
    [t.errEmptyJson, t.errInvalidJson, t.provLocalSchema]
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
        applyLoadedBenchmark(summary.fullResult, true);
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
            applyLoadedBenchmark(extracted, true);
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
    else if (paramMode === "benchmark") initialMode = "benchmark";

    setMode(initialMode);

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
              applyLoadedBenchmark(extracted, true);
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

    if (paramUrl) {
      setUrlInput(paramUrl);
      if (initialMode === "card") {
        const isKnownSample = Boolean(findMatchingSample(paramUrl));
        void runUrlInspection(paramUrl, isKnownSample);
      } else if (initialMode === "benchmark") {
        void runLiveBenchmark(paramUrl);
      }
    }
  }, [applyLoadedBenchmark, fetchRecentRuns, findMatchingSample, runLiveBenchmark, runUrlInspection]);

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

  // Stage counts & filtering for LiveBenchmarkResult
  const stageCounts = useMemo(() => {
    const stages = benchmarkResult?.stages ?? [];
    return {
      all: stages.length,
      pass: stages.filter((s) => s.status === "pass").length,
      issues: stages.filter((s) => s.status === "warn" || s.status === "fail").length,
    };
  }, [benchmarkResult]);

  const filteredStages = useMemo(() => {
    const stages = benchmarkResult?.stages ?? [];
    if (stageFilter === "pass") return stages.filter((s) => s.status === "pass");
    if (stageFilter === "issues") {
      return stages.filter((s) => s.status === "warn" || s.status === "fail");
    }
    return stages;
  }, [benchmarkResult, stageFilter]);

  // Card checklist filtering & counts
  const checkCounts = useMemo(() => {
    const checks = cardResult?.checks ?? [];
    return {
      all: checks.length,
      issues: checks.filter((c) => c.status !== "pass").length,
      protocol: checks.filter((c) => c.group === "protocol" || c.group === "transport").length,
      security: checks.filter((c) => c.group === "security").length,
      payment: checks.filter((c) => c.group === "payment").length,
      passed: checks.filter((c) => c.status === "pass").length,
    };
  }, [cardResult]);

  const filteredChecks = useMemo((): InspectionCheck[] => {
    const checks = cardResult?.checks ?? [];
    switch (checkFilter) {
      case "issues":
        return checks.filter((c) => c.status !== "pass");
      case "protocol":
        return checks.filter((c) => c.group === "protocol" || c.group === "transport");
      case "security":
        return checks.filter((c) => c.group === "security");
      case "payment":
        return checks.filter((c) => c.group === "payment");
      case "all":
      default:
        return checks;
    }
  }, [cardResult, checkFilter]);

  const highlightedCard = useMemo(
    () => (cardResult?.rawCard ? renderHighlightedJson(cardResult.rawCard) : null),
    [cardResult]
  );

  // Single-Yellow Handoff Rule:
  // Before results in the active mode -> Primary Run button uses .btn-brand (#FFD100).
  // Once results render -> Run button demotes cleanly to .btn-subtle, while ONLY Submit uses .btn-brand!
  const hasActiveResults = mode === "benchmark" ? benchmarkResult !== null : cardResult !== null;

  const benchmarkSubmitHref =
    benchmarkResult && benchmarkResult.resolvedCardUrl
      ? localizePath(
          locale,
          `/submit?url=${encodeURIComponent(benchmarkResult.resolvedCardUrl)}`
        )
      : localizePath(locale, "/submit");

  const cardSubmitHref =
    cardResult &&
    cardResult.resolvedCardUrl &&
    !cardResult.resolvedCardUrl.startsWith("inline://")
      ? localizePath(locale, `/submit?url=${encodeURIComponent(cardResult.resolvedCardUrl)}`)
      : localizePath(locale, "/submit");

  const configuredAuthCount =
    (authHeader.trim() ? 1 : 0) +
    (paymentHeader.trim() ? 1 : 0) +
    (mandateHeader.trim() ? 1 : 0);

  const stageStatusLabel = (status: BenchmarkStageStatus): string => {
    switch (status) {
      case "pass":
        return t.statusPass;
      case "warn":
        return t.statusWarn;
      case "fail":
        return t.statusFail;
      case "skipped":
      default:
        return t.statusSkipped;
    }
  };

  return (
    <div className="space-y-10 sm:space-y-12">
      {/* Editorial Apple Page Header */}
      <header className="space-y-3 max-w-3xl">
        <div className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-secondary)]">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--pass-dot)] shrink-0" />
          <span>{t.eyebrow}</span>
        </div>
        <h1 className="text-[30px] sm:text-[36px] font-semibold tracking-[-0.028em] leading-[1.18] text-[var(--text-primary)]">
          {mode === "benchmark" ? t.labTitle : messages.inspector.title}
        </h1>
        <p className="text-[15.5px] font-light leading-[1.72] text-[var(--text-secondary)]">
          {mode === "benchmark" ? t.labSubtitle : messages.inspector.subtitle}
        </p>
      </header>

      {/* Input & Direct-Click Mode Panel */}
      <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-6">
        {/* Top Control Strip: 3-Mode Apple Segmented Control + Quick Live Target Chips */}
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div
              role="tablist"
              aria-label={t.eyebrow}
              className="apple-segmented inline-flex flex-wrap items-center gap-0.5"
            >
              {(
                [
                  { id: "benchmark", label: t.modeBenchmark },
                  { id: "card", label: t.modeCard },
                  { id: "json", label: t.modeJson },
                ] as Array<{ id: LabMode; label: string }>
              ).map((tab) => {
                const active = mode === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => {
                      setMode(tab.id);
                      setErrorMsg(null);
                      setErrorHint(null);
                    }}
                    className={`px-3.5 sm:px-4 py-1.5 rounded-[7px] text-[13.5px] transition-all cursor-pointer ${
                      active
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                        : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Quick Live Target Chips (A2ABench Live Server ALWAYS first!) */}
          {quickTargets.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--border-hairline)]">
              <span className="text-[12.5px] font-normal text-[var(--text-tertiary)] me-1.5 py-1">
                {mode === "benchmark" ? t.quickTargets : messages.hero.trySample}:
              </span>
              {quickTargets.map((sample) => {
                const isLive = isLiveServerSample(sample);
                const normalizedInput = urlInput.trim().toLowerCase().replace(/\/+$/, "");
                const isSelected =
                  mode !== "json" &&
                  (normalizedInput === sample.cardUrl.toLowerCase().replace(/\/+$/, "") ||
                    (isLive && normalizedInput === LIVE_SERVER_URL));
                return (
                  <button
                    key={sample.slug}
                    type="button"
                    onClick={() => handleSampleClick(sample)}
                    className={`facet-chip cursor-pointer inline-flex items-center gap-1.5 ${
                      isSelected
                        ? "facet-chip-active"
                        : isLive
                          ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium"
                          : ""
                    }`}
                  >
                    {isLive && (
                      <Zap
                        className={`w-3.5 h-3.5 shrink-0 ${
                          isSelected ? "text-[var(--brand-yellow)]" : "text-[var(--text-primary)]"
                        }`}
                      />
                    )}
                    <span>{shortSampleLabel(sample, t)}</span>
                    {isLive && (
                      <span
                        dir="ltr"
                        className={`text-[11.5px] font-mono font-normal hidden sm:inline ltr-isolate ${
                          isSelected ? "opacity-75" : "text-[var(--text-tertiary)]"
                        }`}
                      >
                        a2abench.com
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Form Area */}
        <form onSubmit={handleSubmit} className="space-y-5">
          {mode === "benchmark" ? (
            <div className="space-y-5">
              {/* Row 1: Target URL + Single-Yellow Primary CTA */}
              <div className="space-y-1.5">
                <label
                  htmlFor="benchmark-target-url"
                  className="block text-[13px] font-medium text-[var(--text-secondary)]"
                >
                  {t.targetUrlLabel}
                </label>
                <div className="flex flex-col sm:flex-row gap-3">
                  <input
                    id="benchmark-target-url"
                    type="url"
                    dir="ltr"
                    value={urlInput}
                    onChange={(e) => setUrlInput(e.target.value)}
                    placeholder={LIVE_SERVER_URL}
                    className="flex-1 h-12 px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
                  />
                  <button
                    type="submit"
                    disabled={loading}
                    className={`${
                      hasActiveResults ? "btn-subtle" : "btn-brand"
                    } h-12 px-5 rounded-xl text-[14px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60`}
                  >
                    {loading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{t.runningBenchmarkBtn}</span>
                      </>
                    ) : hasActiveResults ? (
                      <>
                        <RefreshCw className="w-4 h-4 text-[var(--text-secondary)]" />
                        <span>{t.rerunBenchmarkBtn}</span>
                      </>
                    ) : (
                      <>
                        <span>{t.runBenchmarkBtn}</span>
                        <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Row 2: Custom Functional Prompt + Expected Keywords */}
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                <div className="lg:col-span-7 space-y-1.5">
                  <label
                    htmlFor="benchmark-prompt"
                    className="block text-[13px] font-medium text-[var(--text-secondary)]"
                  >
                    {t.promptLabel}
                  </label>
                  <input
                    id="benchmark-prompt"
                    type="text"
                    value={promptInput}
                    onChange={(e) => setPromptInput(e.target.value)}
                    placeholder={t.promptPlaceholder}
                    className="w-full h-11 px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
                  />
                </div>
                <div className="lg:col-span-5 space-y-1.5">
                  <label
                    htmlFor="benchmark-keywords"
                    className="block text-[13px] font-medium text-[var(--text-secondary)]"
                  >
                    {t.keywordsLabel}
                  </label>
                  <input
                    id="benchmark-keywords"
                    type="text"
                    dir="ltr"
                    value={keywordsInput}
                    onChange={(e) => setKeywordsInput(e.target.value)}
                    placeholder={t.keywordsPlaceholder}
                    className="w-full h-11 px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
                  />
                  <p className="text-[12px] text-[var(--text-tertiary)]">{t.keywordsHint}</p>
                </div>
              </div>

              {/* Row 3: Direct-Click Rounds Chips + Direct-Click SSE Toggle (ZERO Dropdowns) */}
              <div className="flex flex-wrap items-center justify-between gap-4 pt-2 border-t border-[var(--border-hairline)]">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[13px] font-medium text-[var(--text-secondary)] me-1">
                    {t.roundsLabel}:
                  </span>
                  {([1, 3, 5] as const).map((r) => {
                    const active = rounds === r;
                    return (
                      <button
                        key={r}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setRounds(r)}
                        className={`facet-chip cursor-pointer inline-flex items-center gap-1 ${
                          active ? "facet-chip-active" : ""
                        }`}
                      >
                        <span dir="ltr" className="num-tabular">
                          {r}
                        </span>
                        <span className="text-[12px] font-light opacity-80">{t.roundUnit}</span>
                      </button>
                    );
                  })}
                </div>

                {/* Direct-Click SSE Toggle */}
                <div className="flex flex-wrap items-center gap-3">
                  <span className="text-[13px] font-medium text-[var(--text-secondary)] inline-flex items-center gap-1.5">
                    <Radio className="w-3.5 h-3.5 text-[var(--text-tertiary)]" />
                    <span>{t.sseLabel}</span>
                  </span>
                  <div
                    role="group"
                    aria-label={t.sseLabel}
                    className="apple-segmented inline-flex items-center gap-0.5"
                  >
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

              {/* Row 4: Collapsible Authenticated / Paid Agent Headers Drawer */}
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-subtle)] overflow-hidden">
                <button
                  type="button"
                  aria-expanded={authDrawerOpen}
                  onClick={() => setAuthDrawerOpen((v) => !v)}
                  className="w-full px-4 py-3 flex items-center justify-between gap-3 text-start cursor-pointer hover:bg-[var(--bg-surface)]/50 transition-colors"
                >
                  <span className="inline-flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)]">
                    <KeyRound className="w-3.5 h-3.5 text-[var(--text-secondary)] shrink-0" />
                    <span>{t.authDrawerTitle}</span>
                    {configuredAuthCount > 0 && (
                      <span
                        dir="ltr"
                        className="text-[12px] font-light text-[var(--text-secondary)] num-tabular"
                      >
                        ({configuredAuthCount})
                      </span>
                    )}
                  </span>
                  <ChevronDown
                    className={`w-4 h-4 text-[var(--text-tertiary)] shrink-0 transition-transform duration-150 ${
                      authDrawerOpen ? "rotate-180 text-[var(--text-primary)]" : ""
                    }`}
                  />
                </button>

                {authDrawerOpen && (
                  <div className="px-4 pb-4 pt-3 border-t border-[var(--border-hairline)] space-y-4 bg-[var(--bg-surface)]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[12.5px] leading-[1.6] text-[var(--text-secondary)]">
                        {t.authDrawerHint}
                      </p>
                      <button
                        type="button"
                        onClick={() => setRevealSecrets((v) => !v)}
                        className="inline-flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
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
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
                      <div className="space-y-1">
                        <label
                          htmlFor="auth-header-input"
                          className="block text-[12px] font-medium text-[var(--text-secondary)]"
                        >
                          {t.authBearerLabel}
                        </label>
                        <input
                          id="auth-header-input"
                          type={revealSecrets ? "text" : "password"}
                          dir="ltr"
                          autoComplete="off"
                          spellCheck={false}
                          value={authHeader}
                          onChange={(e) => setAuthHeader(e.target.value)}
                          placeholder="Bearer sk-..."
                          className="w-full h-10 px-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[12.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="payment-header-input"
                          className="block text-[12px] font-medium text-[var(--text-secondary)]"
                        >
                          {t.authPaymentLabel}
                        </label>
                        <input
                          id="payment-header-input"
                          type={revealSecrets ? "text" : "password"}
                          dir="ltr"
                          autoComplete="off"
                          spellCheck={false}
                          value={paymentHeader}
                          onChange={(e) => setPaymentHeader(e.target.value)}
                          placeholder="x402_sig_..."
                          className="w-full h-10 px-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[12.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label
                          htmlFor="mandate-header-input"
                          className="block text-[12px] font-medium text-[var(--text-secondary)]"
                        >
                          {t.authMandateLabel}
                        </label>
                        <input
                          id="mandate-header-input"
                          type={revealSecrets ? "text" : "password"}
                          dir="ltr"
                          autoComplete="off"
                          spellCheck={false}
                          value={mandateHeader}
                          onChange={(e) => setMandateHeader(e.target.value)}
                          placeholder="ap2_mandate_..."
                          className="w-full h-10 px-3 rounded-lg bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[12.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : mode === "card" ? (
            <div className="flex flex-col sm:flex-row gap-3">
              <input
                type="url"
                dir="ltr"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={messages.inspector.urlPlaceholder}
                aria-label={t.modeCard}
                className="flex-1 h-12 px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
              />
              <button
                type="submit"
                disabled={loading}
                className={`${
                  hasActiveResults ? "btn-subtle" : "btn-brand"
                } h-12 px-5 rounded-xl text-[14px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60`}
              >
                {loading ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" />
                    <span>{messages.inspector.running}</span>
                  </>
                ) : hasActiveResults ? (
                  <>
                    <RefreshCw className="w-4 h-4 text-[var(--text-secondary)]" />
                    <span>{t.rerunCardBtn}</span>
                  </>
                ) : (
                  <>
                    <span>{t.runCardBtn}</span>
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                  </>
                )}
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              <textarea
                dir="ltr"
                rows={9}
                value={jsonInput}
                onChange={(e) => setJsonInput(e.target.value)}
                placeholder={messages.inspector.jsonPlaceholder}
                aria-label={t.modeJson}
                className="w-full p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13px] font-mono leading-[1.68] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
              />
              <div className="flex flex-wrap items-center justify-end gap-3">
                <button
                  type="submit"
                  disabled={loading}
                  className={`${
                    hasActiveResults ? "btn-subtle" : "btn-brand"
                  } h-11 px-5 rounded-xl text-[14px] inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60`}
                >
                  {loading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" />
                      <span>{messages.inspector.running}</span>
                    </>
                  ) : hasActiveResults ? (
                    <>
                      <RefreshCw className="w-4 h-4 text-[var(--text-secondary)]" />
                      <span>{t.rerunCardBtn}</span>
                    </>
                  ) : (
                    <>
                      <span>{t.runCardBtn}</span>
                      <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* SSRF Guard Notice */}
          <div className="flex items-start gap-2 text-[13px] font-normal text-[var(--text-tertiary)]">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[var(--text-secondary)]" />
            <span>{messages.inspector.ssrfNote}</span>
          </div>
        </form>

        {/* Live 6-Stage Execution Progress Bar while running */}
        {loading && mode === "benchmark" && (
          <div className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-3.5">
            <div className="flex items-center gap-2.5 text-[13.5px] font-medium text-[var(--text-primary)]">
              <RefreshCw className="w-4 h-4 animate-spin text-[var(--text-secondary)] shrink-0" />
              <span>{t.runningStagesHint}</span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
              {STAGE_ORDER.map((sid, idx) => (
                <div
                  key={sid}
                  className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex items-center gap-2 text-[12px] text-[var(--text-secondary)]"
                >
                  <span dir="ltr" className="font-mono font-light text-[var(--text-tertiary)] num-tabular">
                    0{idx + 1}
                  </span>
                  <span className="truncate">{t.stageShort[sid]}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Honest Error Display */}
        {errorMsg && (
          <div className="p-4 rounded-xl bg-[var(--fail-bg)] border border-[var(--border-hairline)] space-y-2.5">
            <div className="flex items-start gap-2.5 text-[14px] font-medium text-[var(--fail-fg)]">
              <XCircle className="w-4 h-4 shrink-0 mt-1" />
              <span>{errorMsg}</span>
            </div>
            {errorHint && (
              <p className="ps-6.5 text-[13.5px] leading-[1.65] text-[var(--text-body)]">
                {errorHint}
              </p>
            )}
            <div className="ps-6.5 pt-1 flex flex-wrap items-center gap-2">
              {fallbackSample && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("card");
                    setUrlInput(fallbackSample.cardUrl);
                    void runUrlInspection(fallbackSample.cardUrl, true);
                  }}
                  className="btn-subtle px-3.5 py-1.5 rounded-lg text-[13px] cursor-pointer"
                >
                  {t.inspectSampleCardBtn} ({shortSampleLabel(fallbackSample, t)})
                </button>
              )}
              {mode === "benchmark" && urlInput.trim() && !fallbackSample && (
                <button
                  type="button"
                  onClick={() => {
                    setMode("card");
                    void runUrlInspection(urlInput, false);
                  }}
                  className="btn-subtle px-3.5 py-1.5 rounded-lg text-[13px] cursor-pointer"
                >
                  {t.switchToCardAudit}
                </button>
              )}
            </div>
          </div>
        )}
      </section>

      {/* =====================================================================
       * LIVE 6-STAGE BENCHMARK RESULTS VIEW (benchmark mode)
       * ===================================================================== */}
      {mode === "benchmark" && benchmarkResult && (
        <div className="space-y-8">
          {/* 1. Top Verdict Card + Single-Yellow Handoff CTA */}
          <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-7">
            {/* Metadata & Run ID Strip */}
            <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border-hairline)] text-[12.5px]">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                <span className="inline-flex items-center gap-2">
                  <span className="w-1.5 h-1.5 rounded-full bg-[var(--pass-dot)] shrink-0" />
                  <span className="font-medium text-[var(--text-primary)]">
                    {benchmarkResult.mode === "cli_local" ? t.cliLocalMode : t.liveEdgeMode}
                  </span>
                </span>
                <span className="font-extralight text-[var(--text-tertiary)]">/</span>
                <a
                  href={`/api/v1/benchmark/runs/${encodeURIComponent(benchmarkResult.runId)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="ltr"
                  className="inline-flex items-center gap-1 font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors ltr-isolate"
                >
                  <span>{benchmarkResult.runId}</span>
                  <ArrowUpRight className="w-3 h-3" />
                </a>
                {benchmarkPersisted && (
                  <>
                    <span className="font-extralight text-[var(--text-tertiary)]">/</span>
                    <span className="text-[var(--text-secondary)]">{t.persistedD1}</span>
                  </>
                )}
              </div>

              <div className="flex items-center gap-3 text-[var(--text-tertiary)]">
                <span dir="ltr" className="num-tabular">
                  {t.totalDuration}: {benchmarkResult.totalDurationMs}
                  <span className="ms-0.5 font-extralight">ms</span>
                </span>
                <span className="font-extralight">|</span>
                <span dir="ltr" className="font-mono num-tabular">
                  {formatUtcCompact(benchmarkResult.executedAt)}
                </span>
              </div>
            </div>

            {/* Agent Title + Giant Score + Single #FFD100 CTA */}
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
              <div className="min-w-0 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-secondary)]">
                  <span className="font-medium text-[var(--text-primary)]">
                    {t.recommendedPrefix}: {messages.tiers[benchmarkResult.recommendedTier]}
                  </span>
                  <span className="font-extralight text-[var(--text-tertiary)]">/</span>
                  <span dir="ltr" className="font-mono text-[12.5px] ltr-isolate">
                    A2A v{benchmarkResult.usage.protocolVersion || "0.3.0"}
                  </span>
                  <span className="font-extralight text-[var(--text-tertiary)]">/</span>
                  <span dir="ltr" className="num-tabular">
                    {benchmarkResult.usage.declaredSkillsCount} {messages.report.skillsTitle}
                  </span>
                </div>

                <h2 className="text-[24px] sm:text-[26px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  {benchmarkResult.agentName || t.unnamedAgent}
                </h2>

                <p className="text-[14px] text-[var(--text-secondary)]">
                  {benchmarkResult.provider || t.providerUnspecified}
                </p>

                <div className="pt-1 space-y-1 text-[12.5px]">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-[var(--text-tertiary)] shrink-0">{t.cardUrlLabel}:</span>
                    <code
                      dir="ltr"
                      className="font-mono text-[var(--text-secondary)] break-all ltr-isolate"
                    >
                      {benchmarkResult.resolvedCardUrl}
                    </code>
                  </div>
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="text-[var(--text-tertiary)] shrink-0">
                      {t.rpcEndpointLabel}:
                    </span>
                    <code
                      dir="ltr"
                      className="font-mono text-[var(--text-secondary)] break-all ltr-isolate"
                    >
                      {benchmarkResult.rpcEndpointUrl}
                    </code>
                  </div>
                </div>
              </div>

              <div className="flex flex-col items-start lg:items-end gap-4 shrink-0">
                <div dir="ltr" className="flex items-baseline gap-3 ltr-isolate">
                  <div className="flex items-baseline">
                    <span className="text-[40px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                      {benchmarkResult.overallScore.toFixed(1)}
                    </span>
                    <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                      /100
                    </span>
                  </div>
                  <span
                    dir="ltr"
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[13px] font-semibold num-tabular ${getGradeBadgeClasses(
                      benchmarkResult.grade
                    )}`}
                  >
                    {benchmarkResult.grade}
                  </span>
                </div>

                {/* Actions — ONLY Submit to Leaderboard uses .btn-brand (#FFD100) */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() =>
                      copyText("benchJson", JSON.stringify(benchmarkResult, null, 2))
                    }
                    className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px] cursor-pointer"
                  >
                    {copiedKey === "benchJson" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                        <span>{messages.table.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        <span>{t.copyJson}</span>
                      </>
                    )}
                  </button>
                  <a
                    href={`/api/v1/benchmark/runs/${encodeURIComponent(benchmarkResult.runId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px]"
                  >
                    <span>{t.rawRunJson}</span>
                    <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                  </a>
                  <a
                    href={benchmarkSubmitHref}
                    className="btn-brand inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13.5px]"
                  >
                    <span>{messages.inspector.submitToIndex}</span>
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                  </a>
                </div>
              </div>
            </div>

            {/* 6-Stage Real Telemetry Bar (6 compact numeric tiles) */}
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3.5 pt-2">
              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.metricDiscoveryTtfb}
                </div>
                <div dir="ltr" className="mt-2 flex items-baseline ltr-isolate">
                  <span className="text-[24px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.discoveryTtfbMs}
                  </span>
                  <span className="ms-1 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                    ms
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.metricRpcP50}
                </div>
                <div dir="ltr" className="mt-2 flex items-baseline ltr-isolate">
                  <span className="text-[24px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.p50Ms}
                  </span>
                  <span className="ms-1 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                    ms
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.metricRpcP95}
                </div>
                <div dir="ltr" className="mt-2 flex items-baseline ltr-isolate">
                  <span className="text-[24px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.p95Ms}
                  </span>
                  <span className="ms-1 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                    ms
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.metricJitter}
                </div>
                <div dir="ltr" className="mt-2 flex items-baseline ltr-isolate">
                  <span className="text-[24px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.jitterMs}
                  </span>
                  <span className="ms-1 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                    ms
                  </span>
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.metricSseTtft}
                </div>
                <div dir="ltr" className="mt-2 flex items-baseline ltr-isolate">
                  <span className="text-[24px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.sseTtftMs !== null
                      ? benchmarkResult.performance.sseTtftMs
                      : "—"}
                  </span>
                  {benchmarkResult.performance.sseTtftMs !== null && (
                    <span className="ms-1 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                      ms
                    </span>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12px] font-medium text-[var(--text-secondary)]">
                  {t.metricSuccessRate}
                </div>
                <div dir="ltr" className="mt-2 flex items-baseline ltr-isolate">
                  <span className="text-[24px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.successRatePct.toFixed(1)}
                  </span>
                  <span className="ms-0.5 text-[12.5px] font-extralight text-[var(--text-tertiary)]">
                    %
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 2. 3-Pillar Executive Verdicts Row (Performance / Functionality / Usage) */}
          <section className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {/* Pillar 1: Performance */}
            <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      {t.pillarPerformance}
                    </h3>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-tertiary)]">
                      {t.pillarPerformanceSub}
                    </p>
                  </div>
                  <div dir="ltr" className="flex items-baseline shrink-0 ltr-isolate">
                    <span className="text-[32px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                      {benchmarkResult.verdicts.performance.toFixed(0)}
                    </span>
                    <span className="ms-0.5 text-[13px] font-extralight text-[var(--text-tertiary)] num-tabular">
                      /100
                    </span>
                  </div>
                </div>
                <div className="h-[5px] w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--text-primary)] transition-all duration-300"
                    style={{
                      width: `${Math.max(0, Math.min(100, benchmarkResult.verdicts.performance))}%`,
                    }}
                  />
                </div>
              </div>

              <dl className="divide-y divide-[var(--border-hairline)] text-[13px]">
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">P50 / P95 / P99</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.p50Ms}
                    <span className="font-extralight text-[var(--text-tertiary)]">ms</span> /{" "}
                    {benchmarkResult.performance.p95Ms}
                    <span className="font-extralight text-[var(--text-tertiary)]">ms</span> /{" "}
                    {benchmarkResult.performance.p99Ms}
                    <span className="font-extralight text-[var(--text-tertiary)]">ms</span>
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricJitter}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.jitterMs}
                    <span className="ms-0.5 font-extralight text-[var(--text-tertiary)]">ms</span>
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricSseTtft}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.sseTtftMs !== null ? (
                      <>
                        {benchmarkResult.performance.sseTtftMs}
                        <span className="ms-0.5 font-extralight text-[var(--text-tertiary)]">
                          ms
                        </span>
                      </>
                    ) : (
                      <span className="text-[var(--text-tertiary)]">{t.notAvailable}</span>
                    )}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricSuccessRate}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.successRatePct.toFixed(1)}
                    <span className="font-extralight text-[var(--text-tertiary)]">%</span>
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricThroughput}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.performance.throughputRps.toFixed(2)}
                    <span className="ms-1 font-extralight text-[var(--text-tertiary)]">req/s</span>
                  </dd>
                </div>
              </dl>
            </div>

            {/* Pillar 2: Functionality */}
            <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      {t.pillarFunctionality}
                    </h3>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-tertiary)]">
                      {t.pillarFunctionalitySub}
                    </p>
                  </div>
                  <div dir="ltr" className="flex items-baseline shrink-0 ltr-isolate">
                    <span className="text-[32px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                      {benchmarkResult.verdicts.functionality.toFixed(0)}
                    </span>
                    <span className="ms-0.5 text-[13px] font-extralight text-[var(--text-tertiary)] num-tabular">
                      /100
                    </span>
                  </div>
                </div>
                <div className="h-[5px] w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--text-primary)] transition-all duration-300"
                    style={{
                      width: `${Math.max(
                        0,
                        Math.min(100, benchmarkResult.verdicts.functionality)
                      )}%`,
                    }}
                  />
                </div>
              </div>

              <dl className="divide-y divide-[var(--border-hairline)] text-[13px]">
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricRpcMethod}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] ltr-isolate">
                    {benchmarkResult.functionality.rpcMethodUsed || t.notAvailable}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricTaskState}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] ltr-isolate">
                    {benchmarkResult.functionality.authOrPaymentGated
                      ? t.gatedLabel
                      : benchmarkResult.functionality.taskState || t.notAvailable}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricTasksGet}</dt>
                  <dd
                    className={
                      benchmarkResult.functionality.tasksGetVerified
                        ? "font-medium text-[var(--pass-fg)]"
                        : "text-[var(--text-tertiary)]"
                    }
                  >
                    {benchmarkResult.functionality.tasksGetVerified
                      ? t.yesVerified
                      : t.notAvailable}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricSseStream}</dt>
                  <dd
                    className={
                      benchmarkResult.functionality.streamingVerified
                        ? "font-medium text-[var(--pass-fg)]"
                        : "text-[var(--text-tertiary)]"
                    }
                  >
                    {benchmarkResult.functionality.streamingVerified
                      ? `${t.yesVerified} (${benchmarkResult.performance.sseEventCount})`
                      : benchmarkResult.functionality.streamingDeclared
                        ? t.warningLabel
                        : t.notDeclaredLabel}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricAssertions}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.functionality.assertionsTotal > 0 ? (
                      <>
                        {benchmarkResult.functionality.assertionsPassed}
                        <span className="font-extralight text-[var(--text-tertiary)]">
                          /{benchmarkResult.functionality.assertionsTotal}
                        </span>
                      </>
                    ) : (
                      <span className="text-[var(--text-tertiary)]">—</span>
                    )}
                  </dd>
                </div>
              </dl>
            </div>

            {/* Pillar 3: Usage & Ergonomics */}
            <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-5">
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                      {t.pillarUsage}
                    </h3>
                    <p className="mt-0.5 text-[12.5px] text-[var(--text-tertiary)]">
                      {t.pillarUsageSub}
                    </p>
                  </div>
                  <div dir="ltr" className="flex items-baseline shrink-0 ltr-isolate">
                    <span className="text-[32px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                      {benchmarkResult.verdicts.usage.toFixed(0)}
                    </span>
                    <span className="ms-0.5 text-[13px] font-extralight text-[var(--text-tertiary)] num-tabular">
                      /100
                    </span>
                  </div>
                </div>
                <div className="h-[5px] w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-[var(--text-primary)] transition-all duration-300"
                    style={{
                      width: `${Math.max(0, Math.min(100, benchmarkResult.verdicts.usage))}%`,
                    }}
                  />
                </div>
              </div>

              <dl className="divide-y divide-[var(--border-hairline)] text-[13px]">
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricJsonRpcEnvelope}</dt>
                  <dd
                    className={
                      benchmarkResult.usage.jsonRpcValidEnvelope
                        ? "font-medium text-[var(--pass-fg)]"
                        : "text-[var(--warn-fg)]"
                    }
                  >
                    {benchmarkResult.usage.jsonRpcValidEnvelope ? t.yesVerified : t.warningLabel}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricNegMethodHygiene}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] num-tabular">
                    {benchmarkResult.usage.negativeMethodErrorCode !== null
                      ? benchmarkResult.usage.negativeMethodErrorCode
                      : "—"}
                    {benchmarkResult.usage.negativeParamsErrorCode !== null
                      ? ` / ${benchmarkResult.usage.negativeParamsErrorCode}`
                      : ""}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricCorsPreflight}</dt>
                  <dd
                    className={
                      benchmarkResult.usage.corsPreflightSupported
                        ? "font-medium text-[var(--pass-fg)]"
                        : "text-[var(--text-tertiary)]"
                    }
                  >
                    {benchmarkResult.usage.corsPreflightSupported
                      ? t.yesSupported
                      : t.notDeclaredLabel}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricOpaqueExecution}</dt>
                  <dd
                    className={
                      benchmarkResult.usage.opaqueExecutionClean
                        ? "font-medium text-[var(--pass-fg)]"
                        : "font-medium text-[var(--fail-fg)]"
                    }
                  >
                    {benchmarkResult.usage.opaqueExecutionClean ? t.cleanLabel : t.warningLabel}
                  </dd>
                </div>
                <div className="py-2 flex items-center justify-between gap-2">
                  <dt className="text-[var(--text-secondary)]">{t.metricX402Ap2}</dt>
                  <dd dir="ltr" className="font-mono text-[var(--text-primary)] ltr-isolate">
                    {benchmarkResult.usage.x402ChallengeDetected ||
                    benchmarkResult.usage.ap2MandateDeclared
                      ? [
                          benchmarkResult.usage.x402ChallengeDetected ? "x402" : "",
                          benchmarkResult.usage.ap2MandateDeclared ? "AP2" : "",
                        ]
                          .filter(Boolean)
                          .join(" · ")
                      : t.notDeclaredLabel}
                  </dd>
                </div>
              </dl>
            </div>
          </section>

          {/* 3. 6-Stage Execution Timeline (56px rows + expandable details) */}
          <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div className="flex items-center gap-2.5">
                <Activity className="w-4 h-4 text-[var(--text-secondary)]" />
                <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  {t.timelineTitle}
                </h3>
              </div>

              {/* Direct-Click Stage Filter Chips */}
              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "all", label: t.filterAll, count: stageCounts.all },
                    { id: "pass", label: t.filterPassed, count: stageCounts.pass },
                    { id: "issues", label: t.filterIssues, count: stageCounts.issues },
                  ] as Array<{ id: StageFilter; label: string; count: number }>
                ).map((chip) => {
                  const active = stageFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setStageFilter(chip.id)}
                      className={`facet-chip cursor-pointer inline-flex items-center gap-1.5 ${
                        active ? "facet-chip-active" : ""
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span
                        dir="ltr"
                        className={`text-[12px] font-light num-tabular ${
                          active ? "opacity-80" : "text-[var(--text-tertiary)]"
                        }`}
                      >
                        ({chip.count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="divide-y divide-[var(--border-hairline)]">
              {filteredStages.length === 0 ? (
                <div className="py-8 text-center text-[14px] text-[var(--text-secondary)]">
                  {t.noStagesInFilter}
                </div>
              ) : (
                filteredStages.map((stage) => {
                  const isPass = stage.status === "pass";
                  const isWarn = stage.status === "warn";
                  const isFail = stage.status === "fail";
                  const isOpen = Boolean(expandedStages[stage.id]);
                  const localizedTitle = t.stageTitles[stage.id] || stage.title;

                  return (
                    <div key={stage.id} className="py-3.5">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        onClick={() =>
                          setExpandedStages((prev) => ({ ...prev, [stage.id]: !prev[stage.id] }))
                        }
                        className="w-full min-h-[56px] flex items-start sm:items-center justify-between gap-4 text-start cursor-pointer group"
                      >
                        <div className="flex items-start gap-3.5 min-w-0 flex-1">
                          <div className="mt-0.5 shrink-0">
                            {isPass ? (
                              <Check className="w-4 h-4 text-[var(--text-secondary)] opacity-65" />
                            ) : isWarn ? (
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--warn-bg)] text-[var(--warn-fg)]">
                                <AlertTriangle className="w-3.5 h-3.5" />
                              </span>
                            ) : isFail ? (
                              <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--fail-bg)] text-[var(--fail-fg)]">
                                <XCircle className="w-3.5 h-3.5" />
                              </span>
                            ) : (
                              <MinusCircle className="w-4 h-4 text-[var(--text-tertiary)]" />
                            )}
                          </div>
                          <div className="min-w-0 space-y-0.5">
                            <div
                              className={`text-[14.5px] leading-[1.45] ${
                                isPass
                                  ? "font-normal text-[var(--text-primary)]"
                                  : isWarn || isFail
                                    ? "font-medium text-[var(--text-primary)]"
                                    : "font-normal text-[var(--text-secondary)]"
                              }`}
                            >
                              {localizedTitle}
                            </div>
                            <p
                              className={`text-[13px] leading-[1.6] break-words ${
                                isWarn
                                  ? "text-[var(--warn-fg)]"
                                  : isFail
                                    ? "text-[var(--fail-fg)]"
                                    : "text-[var(--text-tertiary)]"
                              }`}
                            >
                              {stage.summary}
                            </p>
                          </div>
                        </div>

                        <div className="shrink-0 flex items-center gap-3 text-[12.5px]">
                          <span
                            dir="ltr"
                            className="font-mono text-[var(--text-tertiary)] num-tabular hidden sm:inline"
                          >
                            {stage.latencyMs}
                            <span className="font-extralight ms-0.5">ms</span>
                          </span>
                          <span
                            dir="ltr"
                            className="font-medium text-[var(--text-primary)] num-tabular"
                          >
                            {stage.score.toFixed(0)}
                            <span className="font-extralight text-[var(--text-tertiary)]">
                              /100
                            </span>
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-md text-[11.5px] font-medium ${
                              isPass
                                ? "text-[var(--text-tertiary)] font-normal"
                                : isWarn
                                  ? "bg-[var(--warn-bg)] text-[var(--warn-fg)]"
                                  : isFail
                                    ? "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                                    : "bg-[var(--bg-subtle)] text-[var(--text-tertiary)]"
                            }`}
                          >
                            {stageStatusLabel(stage.status)}
                          </span>
                          <ChevronDown
                            className={`w-4 h-4 text-[var(--text-tertiary)] transition-transform duration-150 ${
                              isOpen ? "rotate-180 text-[var(--text-primary)]" : ""
                            }`}
                          />
                        </div>
                      </button>

                      {isOpen && stage.details.length > 0 && (
                        <div className="mt-2.5 ms-7.5 p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-1.5">
                          <ul className="space-y-1.5 text-[13px] font-mono leading-[1.68] text-[var(--text-body)]">
                            {stage.details.map((line, i) => (
                              <li key={i} className="flex items-start gap-2">
                                <span className="mt-2.5 w-1 h-1 rounded-full bg-[var(--text-tertiary)] shrink-0" />
                                <span dir="ltr" className="break-all ltr-isolate">
                                  {line}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* 4. Real Functional Output Preview Card + Keyword Assertions */}
          <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <MessageSquareText className="w-4 h-4 text-[var(--text-secondary)]" />
                <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  {t.outputPreviewTitle}
                </h3>
              </div>
              <div
                dir="ltr"
                className="flex flex-wrap items-center gap-3 text-[12.5px] font-mono text-[var(--text-tertiary)] ltr-isolate"
              >
                {benchmarkResult.functionality.taskId && (
                  <span>task: {benchmarkResult.functionality.taskId}</span>
                )}
                <span>
                  {t.artifactsLabel}: {benchmarkResult.functionality.structuredArtifactsCount}
                </span>
              </div>
            </div>

            {/* Prompt sent */}
            <div className="px-4 py-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-1">
              <div className="text-[12px] font-medium text-[var(--text-tertiary)]">
                {t.promptUsedLabel}
              </div>
              <p className="text-[14px] leading-[1.65] text-[var(--text-primary)]">
                {benchmarkResult.promptUsed}
              </p>
            </div>

            {/* Live Agent Output */}
            <div className="space-y-2">
              <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                {t.liveAgentResponseLabel}
              </div>
              {benchmarkResult.functionality.outputPreview ? (
                <pre
                  dir="ltr"
                  className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13px] font-mono leading-[1.68] text-[var(--text-primary)] whitespace-pre-wrap break-words overflow-x-auto max-h-[340px]"
                >
                  <code>{benchmarkResult.functionality.outputPreview}</code>
                </pre>
              ) : (
                <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13.5px] leading-[1.68] text-[var(--text-secondary)]">
                  {benchmarkResult.functionality.authOrPaymentGated
                    ? t.authGatedNote
                    : t.emptyOutputNote}
                </div>
              )}
            </div>

            {/* Assertion Pass/Fail Rows */}
            <div className="pt-2 border-t border-[var(--border-hairline)] space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h4 className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  {t.assertionsTitle}
                </h4>
                {benchmarkResult.functionality.assertionsTotal > 0 && (
                  <span dir="ltr" className="text-[12.5px] font-mono text-[var(--text-secondary)] num-tabular">
                    {benchmarkResult.functionality.assertionsPassed}/
                    {benchmarkResult.functionality.assertionsTotal}
                  </span>
                )}
              </div>

              {benchmarkResult.functionality.assertionDetails.length === 0 ? (
                <p className="text-[13px] text-[var(--text-tertiary)]">
                  {t.noAssertionsConfigured}
                </p>
              ) : (
                <div className="divide-y divide-[var(--border-hairline)] rounded-xl border border-[var(--border-hairline)] overflow-hidden">
                  {benchmarkResult.functionality.assertionDetails.map((item, idx) => (
                    <div
                      key={`${item.rule}-${idx}`}
                      className="px-4 py-3 flex items-center justify-between gap-4 bg-[var(--bg-surface)] text-[13px]"
                    >
                      <div className="flex items-start gap-2.5 min-w-0">
                        {item.passed ? (
                          <Check className="w-4 h-4 text-[var(--pass-fg)] shrink-0 mt-0.5" />
                        ) : (
                          <XCircle className="w-4 h-4 text-[var(--fail-fg)] shrink-0 mt-0.5" />
                        )}
                        <div className="min-w-0">
                          <code
                            dir="ltr"
                            className="font-mono font-medium text-[var(--text-primary)] ltr-isolate"
                          >
                            {item.rule}
                          </code>
                          <p className="text-[12.5px] text-[var(--text-secondary)] break-words">
                            {item.detail}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-md text-[11.5px] font-medium ${
                          item.passed
                            ? "bg-[var(--pass-bg)] text-[var(--pass-fg)]"
                            : "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                        }`}
                      >
                        {item.passed ? t.statusPass : t.statusFail}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* 5. Sanitized Wire Transcripts (Collapsible / Expandable) */}
          <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Terminal className="w-4 h-4 text-[var(--text-secondary)]" />
                <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                  {t.transcriptsTitle}
                </h3>
                <span dir="ltr" className="text-[13px] font-light text-[var(--text-tertiary)] num-tabular">
                  ({benchmarkResult.transcripts.length})
                </span>
              </div>

              <button
                type="button"
                aria-expanded={transcriptsExpanded}
                onClick={() => setTranscriptsExpanded((v) => !v)}
                className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-[13px] cursor-pointer"
              >
                <span>{transcriptsExpanded ? t.hideTranscripts : t.showTranscripts}</span>
                <ChevronDown
                  className={`w-3.5 h-3.5 text-[var(--text-secondary)] transition-transform duration-150 ${
                    transcriptsExpanded ? "rotate-180" : ""
                  }`}
                />
              </button>
            </div>

            {transcriptsExpanded && (
              <div className="space-y-3 pt-2">
                {benchmarkResult.transcripts.length === 0 ? (
                  <p className="text-[13.5px] text-[var(--text-tertiary)]">{t.noTranscripts}</p>
                ) : (
                  benchmarkResult.transcripts.map((tr, idx) => (
                    <div
                      key={`${tr.stage}-${idx}`}
                      className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[12.5px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            dir="ltr"
                            className="px-2 py-0.5 rounded bg-[var(--bg-surface)] border border-[var(--border-hairline)] font-mono font-medium text-[var(--text-primary)] ltr-isolate"
                          >
                            {tr.method}
                          </span>
                          <span className="font-medium text-[var(--text-secondary)]">
                            {t.stageShort[tr.stage] || tr.stage}
                          </span>
                          {tr.rpcMethod && (
                            <code
                              dir="ltr"
                              className="font-mono text-[var(--text-primary)] ltr-isolate"
                            >
                              {tr.rpcMethod}
                            </code>
                          )}
                        </div>

                        <div dir="ltr" className="flex items-center gap-3 font-mono num-tabular">
                          <span
                            className={
                              tr.ok
                                ? "text-[var(--pass-fg)] font-medium"
                                : "text-[var(--warn-fg)] font-medium"
                            }
                          >
                            HTTP {tr.httpStatus || "ERR"}
                          </span>
                          <span className="text-[var(--text-tertiary)]">
                            {tr.latencyMs}
                            <span className="font-extralight ms-0.5">ms</span>
                          </span>
                        </div>
                      </div>

                      <div
                        dir="ltr"
                        className="text-[12px] font-mono text-[var(--text-tertiary)] break-all ltr-isolate"
                      >
                        {tr.url}
                      </div>

                      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                        {tr.requestPreview && (
                          <div className="space-y-1">
                            <div className="text-[11.5px] font-medium text-[var(--text-tertiary)]">
                              {t.transcriptRequest}
                            </div>
                            <pre
                              dir="ltr"
                              className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[12.5px] font-mono leading-[1.68] text-[var(--text-body)] whitespace-pre-wrap break-all overflow-x-auto max-h-[160px]"
                            >
                              <code>{tr.requestPreview}</code>
                            </pre>
                          </div>
                        )}
                        <div className={tr.requestPreview ? "space-y-1" : "lg:col-span-2 space-y-1"}>
                          <div className="text-[11.5px] font-medium text-[var(--text-tertiary)]">
                            {t.transcriptResponse}
                          </div>
                          <pre
                            dir="ltr"
                            className="p-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[12.5px] font-mono leading-[1.68] text-[var(--text-body)] whitespace-pre-wrap break-all overflow-x-auto max-h-[160px]"
                          >
                            <code>{tr.error || tr.responsePreview || "—"}</code>
                          </pre>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* =====================================================================
       * CARD / JSON AUDIT RESULTS VIEW (card & json modes)
       * ===================================================================== */}
      {mode !== "benchmark" && cardResult && (
        <div className="space-y-8">
          {/* Transparent Provenance Strip */}
          {provenanceNote && (
            <div className="px-5 py-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-[13px]">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    provenance === "live_edge"
                      ? "bg-[var(--pass-dot)]"
                      : "bg-[var(--text-tertiary)]"
                  }`}
                />
                <span className="font-medium text-[var(--text-primary)]">
                  {provenance === "live_edge"
                    ? t.provLiveEdge
                    : provenance === "indexed_sample"
                      ? t.provIndexedSample
                      : t.provLocalSchema}
                </span>
                <span className="font-extralight text-[var(--text-tertiary)]">/</span>
                <span className="text-[var(--text-secondary)]">{provenanceNote}</span>
              </div>
              <span dir="ltr" className="text-[12px] font-mono text-[var(--text-tertiary)] num-tabular">
                {formatUtcCompact(cardResult.probedAt)}
              </span>
            </div>
          )}

          {/* Score Summary + Single-Yellow Handoff Card */}
          <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-7">
            <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-6">
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-[var(--text-secondary)]">
                  <span className="font-medium">{messages.inspector.scoreSummary}</span>
                  <span className="font-extralight text-[var(--text-tertiary)]">/</span>
                  <span>
                    {t.recommendedPrefix}: {messages.tiers[cardResult.recommendedTier]}
                  </span>
                </div>
                <h2 className="text-[24px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                  {cardResult.extracted.name || t.unnamedAgent}
                </h2>
                <p className="text-[14px] text-[var(--text-secondary)]">
                  {cardResult.extracted.provider || t.providerUnspecified}
                  {cardResult.extracted.version ? (
                    <span dir="ltr" className="ltr-isolate">
                      {" "}
                      · v{cardResult.extracted.version}
                    </span>
                  ) : (
                    ""
                  )}
                </p>
                <p
                  dir="ltr"
                  className="text-[13px] font-mono text-[var(--text-tertiary)] break-all ltr-isolate"
                >
                  {cardResult.resolvedCardUrl}
                </p>
              </div>

              <div className="flex flex-col items-start lg:items-end gap-4 shrink-0">
                <div dir="ltr" className="flex items-baseline gap-3 ltr-isolate">
                  <div className="flex items-baseline">
                    <span className="text-[40px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                      {cardResult.overallScore.toFixed(1)}
                    </span>
                    <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                      /100
                    </span>
                  </div>
                  <span
                    dir="ltr"
                    className={`inline-flex items-center px-2.5 py-0.5 rounded-md text-[13px] font-semibold num-tabular ${getGradeBadgeClasses(
                      cardResult.grade
                    )}`}
                  >
                    {cardResult.grade}
                  </span>
                </div>

                {/* Single-Yellow Handoff Primary CTA */}
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => copyText("reportJson", JSON.stringify(cardResult, null, 2))}
                    className="btn-subtle inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-[13.5px] cursor-pointer"
                  >
                    {copiedKey === "reportJson" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                        <span>{messages.table.copied}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        <span>{t.copyJson}</span>
                      </>
                    )}
                  </button>
                  <a
                    href={cardSubmitHref}
                    className="btn-brand inline-flex items-center gap-2 px-4 py-2 rounded-xl text-[13.5px]"
                  >
                    <span>{messages.inspector.submitToIndex}</span>
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                  </a>
                </div>
              </div>
            </div>

            {/* 4 Telemetry Tiles */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {messages.inspector.httpStatus}
                </div>
                <div
                  dir="ltr"
                  className="mt-2 text-[26px] leading-none font-light text-[var(--text-primary)] num-tabular"
                >
                  {cardResult.httpStatus || "—"}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {messages.inspector.ttfb}
                </div>
                <div dir="ltr" className="mt-2 flex items-baseline ltr-isolate">
                  <span className="text-[26px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {cardResult.fetchedLive ? cardResult.ttfbMs : "—"}
                  </span>
                  {cardResult.fetchedLive && (
                    <span className="ms-1 text-[13px] font-extralight text-[var(--text-tertiary)]">
                      ms
                    </span>
                  )}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {messages.inspector.tls}
                </div>
                <div className="mt-2 text-[20px] leading-tight font-light text-[var(--text-primary)]">
                  {cardResult.tlsValid ? t.httpsVerified : t.httpsUnverified}
                </div>
              </div>
              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                <div className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                  {messages.inspector.passedChecks}
                </div>
                <div dir="ltr" className="mt-2 flex items-baseline ltr-isolate">
                  <span className="text-[26px] leading-none font-light text-[var(--text-primary)] num-tabular">
                    {checkCounts.passed}
                  </span>
                  <span className="ms-0.5 text-[14px] font-extralight text-[var(--text-tertiary)] num-tabular">
                    /{checkCounts.all}
                  </span>
                </div>
              </div>
            </div>

            {/* 3-Pillar Mini Bars */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 pt-2">
              {[
                { label: messages.report.kpiProtocol, score: cardResult.protocolScore },
                { label: messages.report.kpiSecurity, score: cardResult.securityScore },
                { label: messages.report.kpiPayment, score: cardResult.paymentScore },
              ].map((item) => (
                <div key={item.label} className="space-y-2">
                  <div className="flex items-baseline justify-between text-[13.5px]">
                    <span className="font-medium text-[var(--text-primary)]">{item.label}</span>
                    <span dir="ltr" className="font-medium text-[var(--text-primary)] num-tabular">
                      {item.score.toFixed(0)}
                      <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)]">
                        /100
                      </span>
                    </span>
                  </div>
                  <div className="h-[5px] w-full rounded-full bg-[var(--border-hairline)] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[var(--text-primary)] transition-all duration-300"
                      style={{ width: `${Math.max(0, Math.min(100, item.score))}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Detailed Verification Checklist */}
          <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {messages.inspector.auditChecklist}
              </h3>

              <div className="flex flex-wrap items-center gap-1">
                {(
                  [
                    { id: "all", label: t.filterAll, count: checkCounts.all },
                    { id: "issues", label: t.filterIssues, count: checkCounts.issues },
                    { id: "protocol", label: messages.table.protocol, count: checkCounts.protocol },
                    { id: "security", label: messages.table.security, count: checkCounts.security },
                    { id: "payment", label: messages.table.payments, count: checkCounts.payment },
                  ] as Array<{ id: CheckFilter; label: string; count: number }>
                ).map((chip) => {
                  const active = checkFilter === chip.id;
                  return (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setCheckFilter(chip.id)}
                      className={`facet-chip cursor-pointer inline-flex items-center gap-1.5 ${
                        active ? "facet-chip-active" : ""
                      }`}
                    >
                      <span>{chip.label}</span>
                      <span
                        dir="ltr"
                        className={`text-[12px] font-light num-tabular ${
                          active ? "opacity-80" : "text-[var(--text-tertiary)]"
                        }`}
                      >
                        ({chip.count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="divide-y divide-[var(--border-hairline)]">
              {filteredChecks.length === 0 ? (
                <div className="py-8 text-center text-[14px] text-[var(--text-secondary)]">
                  {t.noChecksInGroup}
                </div>
              ) : (
                filteredChecks.map((check) => {
                  const isPass = check.status === "pass";
                  const isWarn = check.status === "warn";
                  return (
                    <div
                      key={check.id}
                      className="min-h-[56px] py-3.5 flex items-start justify-between gap-4"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <div className="mt-0.5 shrink-0">
                          {isPass ? (
                            <Check className="w-4 h-4 text-[var(--pass-fg)] opacity-55" />
                          ) : isWarn ? (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--warn-bg)] text-[var(--warn-fg)]">
                              <AlertTriangle className="w-3.5 h-3.5" />
                            </span>
                          ) : (
                            <span className="inline-flex items-center justify-center w-6 h-6 rounded-full bg-[var(--fail-bg)] text-[var(--fail-fg)]">
                              <XCircle className="w-3.5 h-3.5" />
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 space-y-0.5">
                          <div
                            className={`text-[14.5px] leading-[1.45] ${
                              isPass
                                ? "font-normal text-[var(--text-body)]"
                                : "font-medium text-[var(--text-primary)]"
                            }`}
                          >
                            {check.label}
                          </div>
                          <p
                            className={`text-[13px] leading-[1.6] break-words ${
                              isPass
                                ? "text-[var(--text-tertiary)]"
                                : isWarn
                                  ? "text-[var(--warn-fg)]"
                                  : "text-[var(--fail-fg)]"
                            }`}
                          >
                            {check.detail}
                          </p>
                        </div>
                      </div>

                      <div className="shrink-0 flex items-center gap-3 text-[12px]">
                        <span className="capitalize text-[var(--text-tertiary)] font-normal hidden sm:inline">
                          {check.group}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-md font-medium ${
                            isPass
                              ? "text-[var(--text-tertiary)] font-normal"
                              : isWarn
                                ? "bg-[var(--warn-bg)] text-[var(--warn-fg)]"
                                : "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                          }`}
                        >
                          {isPass ? t.statusPass : isWarn ? t.statusWarn : t.statusFail}
                        </span>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Inspected Raw Card Payload */}
          {highlightedCard && cardResult.rawCard && (
            <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Code2 className="w-4 h-4 text-[var(--text-secondary)]" />
                  <h3 className="text-[16px] font-semibold text-[var(--text-primary)]">
                    {messages.inspector.fetchedCard}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyText("rawCard", JSON.stringify(cardResult.rawCard, null, 2))
                  }
                  className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12.5px] cursor-pointer"
                >
                  {copiedKey === "rawCard" ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                      <span>{messages.table.copied}</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                      <span>{t.copyJson}</span>
                    </>
                  )}
                </button>
              </div>
              <pre
                dir="ltr"
                className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13px] font-mono leading-[1.68] overflow-x-auto max-h-[420px]"
              >
                <code>{highlightedCard}</code>
              </pre>
            </section>
          )}
        </div>
      )}

      {/* =====================================================================
       * RECENT LIVE BENCHMARK RUNS (Cloudflare D1 Persisted Telemetry)
       * ===================================================================== */}
      <section className="p-6 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[var(--text-secondary)]" />
              <h3 className="text-[17px] font-semibold tracking-[-0.015em] text-[var(--text-primary)]">
                {t.recentRunsTitle}
              </h3>
              {recentRuns.length > 0 && (
                <span dir="ltr" className="text-[13px] font-light text-[var(--text-tertiary)] num-tabular">
                  ({recentRuns.length})
                </span>
              )}
            </div>
            <p className="text-[13px] text-[var(--text-secondary)]">{t.recentRunsSubtitle}</p>
          </div>

          <button
            type="button"
            disabled={runsLoading}
            onClick={() => void fetchRecentRuns()}
            className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12.5px] cursor-pointer disabled:opacity-60"
          >
            <RefreshCw className={`w-3.5 h-3.5 text-[var(--text-secondary)] ${runsLoading ? "animate-spin" : ""}`} />
            <span>{t.refreshRuns}</span>
          </button>
        </div>

        {runsLoading && recentRuns.length === 0 ? (
          <div className="py-6 text-center text-[13.5px] text-[var(--text-tertiary)]">
            {t.loadingRuns}
          </div>
        ) : recentRuns.length === 0 ? (
          <div className="py-6 px-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[13.5px] text-[var(--text-secondary)]">
            {t.noRecentRuns}
          </div>
        ) : (
          <div className="divide-y divide-[var(--border-hairline)]">
            {recentRuns.map((run) => {
              const isViewing =
                mode === "benchmark" && benchmarkResult?.runId === run.runId;
              const isLoadingThis = loadingRunId === run.runId;

              return (
                <div
                  key={run.runId}
                  className={`min-h-[60px] py-3.5 px-3 -mx-3 rounded-xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors ${
                    isViewing ? "bg-[var(--bg-subtle)]" : "hover:bg-[var(--bg-subtle)]/60"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void loadHistoricalRun(run)}
                    className="min-w-0 flex-1 text-start cursor-pointer space-y-1"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14.5px] font-semibold text-[var(--text-primary)] truncate">
                        {run.agentName}
                      </span>
                      <span
                        dir="ltr"
                        className={`px-2 py-0.5 rounded-md text-[11.5px] font-semibold num-tabular ${getGradeBadgeClasses(
                          run.grade
                        )}`}
                      >
                        {run.grade}
                      </span>
                      <span
                        dir="ltr"
                        className="text-[13px] font-light text-[var(--text-primary)] num-tabular"
                      >
                        {run.overallScore.toFixed(1)}
                        <span className="font-extralight text-[var(--text-tertiary)]">/100</span>
                      </span>
                    </div>
                    <div
                      dir="ltr"
                      className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] font-mono text-[var(--text-tertiary)] ltr-isolate"
                    >
                      <span>{run.runId}</span>
                      <span>·</span>
                      <span>{formatUtcCompact(run.executedAt)}</span>
                      <span>·</span>
                      <span>
                        P50 {run.p50Ms}ms / P95 {run.p95Ms}ms
                      </span>
                      {run.sseTtftMs !== null && (
                        <>
                          <span>·</span>
                          <span>SSE {run.sseTtftMs}ms</span>
                        </>
                      )}
                    </div>
                  </button>

                  <div className="shrink-0 flex items-center gap-2.5">
                    <div
                      dir="ltr"
                      className="hidden lg:flex items-center gap-2.5 text-[12px] font-mono text-[var(--text-secondary)] num-tabular me-1"
                    >
                      <span>
                        P <strong className="font-medium text-[var(--text-primary)]">{Math.round(run.performanceScore)}</strong>
                      </span>
                      <span className="font-extralight text-[var(--border-strong)]">/</span>
                      <span>
                        F <strong className="font-medium text-[var(--text-primary)]">{Math.round(run.functionalityScore)}</strong>
                      </span>
                      <span className="font-extralight text-[var(--border-strong)]">/</span>
                      <span>
                        U <strong className="font-medium text-[var(--text-primary)]">{Math.round(run.usageScore)}</strong>
                      </span>
                    </div>

                    <button
                      type="button"
                      disabled={isLoadingThis}
                      onClick={() => void loadHistoricalRun(run)}
                      className={`px-3 py-1.5 rounded-lg text-[12.5px] font-medium cursor-pointer transition-colors ${
                        isViewing
                          ? "bg-[var(--text-primary)] text-[var(--bg-surface)]"
                          : "btn-subtle"
                      }`}
                    >
                      {isLoadingThis
                        ? "..."
                        : isViewing
                          ? t.viewingRun
                          : t.loadRun}
                    </button>

                    <a
                      href={`/api/v1/benchmark/runs/${encodeURIComponent(run.runId)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t.rawRunJson}
                      className="p-1.5 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
                    >
                      <ArrowUpRight className="w-3.5 h-3.5" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
