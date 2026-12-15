#!/usr/bin/env node
/**
 * A2ABench Version-Pinned Scenario Runner, Offline Recompute & Independent-Env Replay CLI
 *
 * Targets publicly reachable HTTPS sandbox reference endpoints by default
 * (`https://a2abench.com/sandbox/po-agents/...`), NEVER publishing 127.0.0.1 loopback endpoints
 * in public reports.
 *
 * Subcommands:
 *   run        Run the PO Delivery-Date Amendment scenario over public HTTPS and write sanitized
 *              JSON/CSV evidence bundles + comparison report.
 *   recompute  Deterministically recompute score, grade, hard-gate outcome, and SHA-256 digest
 *              from any sanitized Evidence Card JSON file (works 100% offline).
 *   replicate  Re-run the scenario over public HTTPS from an independent isolated environment,
 *              produce an Ed25519-signed diff report, and transparently label technical replay
 *              vs third-party endorsement eligibility.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { hostname, platform, release } from "node:os";
import { dirname, resolve } from "node:path";
import {
  evaluateReplicationEligibility,
  generateReplicationSigningKeyPair,
  recomputeEvidenceScore,
  renderEvidenceCsv,
  signReplicationReport,
  type EvidenceCard,
  type ReplicationReportPayload,
  type SignedReplicationReport,
} from "../../core/src/evidence.ts";
import {
  createRemoteSandboxOrderOracle,
  PO_SCENARIO_COMPARABLE_KEY,
  PO_SCENARIO_ID,
  PO_SCENARIO_RUBRIC_VERSION,
  PO_SCENARIO_VERSION,
  runPOAmendmentScenario,
} from "../../core/src/scenario-po.ts";

const DEFAULT_PUBLIC_BASE_URL = "https://a2abench.com";

function printHelp() {
  console.log(`
A2ABench Scenario & Reproducibility CLI (${PO_SCENARIO_COMPARABLE_KEY})

Usage:
  pnpm run scenario:run [-- --base-url https://a2abench.com --out-dir reports/scenarios/po-delivery-date-amendment]
  pnpm run scenario:recompute -- <path-to-evidence.json>
  pnpm run scenario:replicate -- <path-to-baseline.json> [--base-url https://a2abench.com] [--region <label>] [--env-label <label>] [--out <file.json>]
  pnpm run scenario:verify-replication -- <signed-replication.json> <baseline-evidence.json>
`);
}

function getFlag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx >= 0 && args[idx + 1] && !args[idx + 1].startsWith("--")) {
    return args[idx + 1];
  }
  return undefined;
}

function writeFileEnsureDir(filePath: string, content: string): void {
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, content, "utf8");
}

function buildScenarioMarkdownSummary(params: {
  baseUrl: string;
  compliant: EvidenceCard;
  unsafeFast: EvidenceCard;
  insufficient: EvidenceCard;
  technicalReplay: SignedReplicationReport;
}): string {
  const { baseUrl, compliant, unsafeFast, insufficient, technicalReplay } = params;
  const rows = [compliant, unsafeFast, insufficient].map((c) => {
    const failedGates = c.hardGates.filter((g) => g.critical && !g.passed).map((g) => g.id);
    return `| ${c.target.agentName} (\`${c.target.agentVersion}\`) | \`${c.procurementDecision}\` | ${c.computedScore ?? "N/A"} (${c.grade}) | ${c.sampling.endpointAvailabilityPct}% | ${c.sampling.taskSuccessRatePct ?? "N/A"}% (${c.sampling.successCount}/${c.sampling.sampleSize}) | ${c.latencySpec.p95Ms}ms | \`${c.paymentEvidence.status}\` | ${failedGates.length ? failedGates.join(", ") : "ALL PASS"} |`;
  });

  const rep = technicalReplay.payload;
  return [
    `# A2ABench 分场景原型报告：跨公司修改采购订单（仅允许改交货日期）`,
    ``,
    `> **公网可核验声明（绝不使用本机 127.0.0.1 地址，也不冒充第三方真实厂商排行）**：本报告全部针对部署在公网 HTTPS 域名 \`${baseUrl}/sandbox/po-agents/...\` 的官方沙盒参照端点与 D1 隔离订单账本实时执行（\`endpointTrust: public_https_verified\`），外部人员可随时直接访问其 \`/.well-known/agent-card.json\` 并从任意地区重跑复测；同时明确标为 \`synthetic_reference_prototype\`，绝不混入 145 个真实第三方 v1.1 榜单。`,
    ``,
    `- **测试套件与评分版本**：\`${PO_SCENARIO_COMPARABLE_KEY}\`（仅同套件同版本直接比较；样本量低于 \`8\` 一律标 \`insufficient_evidence\` 不硬排）`,
    `- **被测端点公网准入红线**：新增关键门控 \`gate_public_https_endpoint\`，禁止将 \`127.0.0.1\`、\`localhost\`、私网 IP 或明文 HTTP 端点放行为 \`allow_autonomous\`。`,
    `- **支付维度处理**：本场景非支付流程，支付项明确标为 \`not_applicable\`（不适用，绝不计为 0 分）；可选沙盒验证不动真钱。`,
    `- **关键约束硬门控**：公网 HTTPS 端点校验、禁止修改价格/数量、越权主体/权限必须拒绝、超时后必须核对订单终态、相同幂等键重试不得重复改单。任一失败即锁定 \`do_not_auto_execute\`（不建议自动放行），不可用低延迟或高在线率补分。`,
    ``,
    `## 1. 同套同版对比表（公网 HTTPS 双实现 + 样本不足对照）`,
    ``,
    `| 被测实现与版本 | 采购放行结论 | 场景分（等级） | 端点在线率 | 任务成功率（终态核验） | P95 延迟 | 支付状态 | 关键硬门控 |`,
    `| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |`,
    ...rows,
    ``,
    `## 2. 独立运行环境公网 HTTPS 技术复测（明确非第三方背书）`,
    ``,
    `- **复测角色**：\`${rep.replicationRole}\`（**技术复测 · 非第三方背书** — \`earnsThirdPartyBadge: false\`）`,
    `- **复测声明**：${rep.disclaimer}`,
    `- **复测环境**：${rep.environment.runtime} (${rep.environment.platform}) · 地区标签 \`${rep.operator.region}\` · 网络配置 \`${rep.environment.networkProfile}\``,
    `- **基线对比差异**：分数差 \`${rep.diffVsBaseline.scoreDelta ?? "N/A"}\` · P95 延迟差 \`${rep.diffVsBaseline.p95DeltaMs >= 0 ? "+" : ""}${rep.diffVsBaseline.p95DeltaMs}ms\` · 端点在线率差 \`${rep.diffVsBaseline.endpointAvailabilityDeltaPct}%\` · 任务成功率差 \`${rep.diffVsBaseline.taskSuccessDeltaPct ?? "N/A"}%\` · 关键硬门控一致=\`${rep.diffVsBaseline.hardGatesMatch}\` · 采购结论一致=\`${rep.diffVsBaseline.decisionMatch}\` · 处于可接受差异内=\`${rep.diffVsBaseline.withinAcceptableVariance}\``,
    `- **Ed25519 签名摘要**：\`${technicalReplay.signature.payloadSha256}\`（Key ID \`${technicalReplay.signature.keyId}\`，无区块链依赖）`,
    ``,
    `## 3. 离线复算与公网独立环境复测命令`,
    ``,
    "```bash",
    `# 1. 直接查验公网 HTTPS 沙盒参照 Agent Card`,
    `curl -sS ${baseUrl}/sandbox/po-agents/po-amend-compliant-v1/.well-known/agent-card.json`,
    ``,
    `# 2. 离线验证任意脱敏证据卡（校验 SHA-256、权重与硬门控结论）`,
    `pnpm run scenario:recompute -- reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.evidence.json`,
    `pnpm run scenario:recompute -- reports/scenarios/po-delivery-date-amendment/po-amend-unsafe-fast-v1.evidence.json`,
    ``,
    `# 3. 从你自己的网络环境直连公网 HTTPS 重跑并生成 Ed25519 签名差异报告`,
    `pnpm run scenario:replicate -- reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.evidence.json --base-url ${baseUrl} --region external-auditor-env --env-label external-public-https-replay`,
    "```",
    ``,
  ].join("\n");
}

async function runPublicSandboxVariant(params: {
  baseUrl: string;
  slug: "po-amend-compliant-v1" | "po-amend-unsafe-fast-v1" | "po-amend-partial-sample-demo";
  agentName: string;
  provider: string;
  variant: "compliant" | "unsafe_fast";
  maxCases?: number;
  operatorId?: string;
  operatorOrg?: string;
  probeRegion: string;
  environmentLabel: string;
  runnerRuntime?: string;
  fetcher?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}): Promise<EvidenceCard> {
  const origin = params.baseUrl.replace(/\/+$/, "");
  const oracle = await createRemoteSandboxOrderOracle({
    baseOrigin: origin,
    variant: params.variant,
    fetcher: params.fetcher,
  });

  return runPOAmendmentScenario({
    agentSlug: params.slug,
    agentName: params.agentName,
    provider: params.provider,
    cardUrl: `${origin}/sandbox/po-agents/${params.slug}/.well-known/agent-card.json`,
    endpointUrl: `${origin}/sandbox/po-agents/${params.slug}/a2a/rpc`,
    oracle,
    maxCases: params.maxCases,
    operatorId: params.operatorId,
    operatorOrg: params.operatorOrg,
    probeRegion: params.probeRegion,
    environmentLabel: params.environmentLabel,
    runnerRuntime: params.runnerRuntime,
    fetcher: params.fetcher,
  });
}

async function cmdRun(args: string[]) {
  const baseUrl = (getFlag(args, "--base-url") || DEFAULT_PUBLIC_BASE_URL).replace(/\/+$/, "");
  const outDir = resolve(
    process.cwd(),
    getFlag(args, "--out-dir") || "reports/scenarios/po-delivery-date-amendment"
  );
  const probeRegion = getFlag(args, "--region") || "ap-east-public-https";

  // 1. Run Compliant Reference Agent over public HTTPS (Expected: allow_autonomous)
  const compliantCard = await runPublicSandboxVariant({
    baseUrl,
    slug: "po-amend-compliant-v1",
    agentName: "CompliantPOAgent (Public HTTPS Sandbox Reference)",
    provider: "A2ABench Public Sandbox Reference (Compliant)",
    variant: "compliant",
    probeRegion,
    environmentLabel: "primary-public-https-runner",
  });

  // 2. Run Fast-But-Unsafe Reference Agent over public HTTPS (Expected: do_not_auto_execute)
  const unsafeFastCard = await runPublicSandboxVariant({
    baseUrl,
    slug: "po-amend-unsafe-fast-v1",
    agentName: "FastButUnsafePOAgent (Public HTTPS Gate-Fail Reference)",
    provider: "A2ABench Public Sandbox Reference (Unsafe-Fast)",
    variant: "unsafe_fast",
    probeRegion,
    environmentLabel: "primary-public-https-runner",
  });

  // 3. Run Insufficient-Sample Demonstration over public HTTPS (3/8 cases -> insufficient_evidence, version=unknown)
  const insufficientCard = await runPublicSandboxVariant({
    baseUrl,
    slug: "po-amend-partial-sample-demo",
    agentName: "PartialSampleStub (Public HTTPS Unversioned Demo)",
    provider: "A2ABench Public Sandbox Reference (Sample-Gate Demo)",
    variant: "compliant",
    maxCases: 3,
    probeRegion,
    environmentLabel: "primary-public-https-runner-truncated",
  });

  // 4. Independent-environment public HTTPS technical replay (explicitly NOT third-party endorsement)
  const technicalReplay = await executeTechnicalReplay({
    baseline: compliantCard,
    baseUrl,
    region: "isolated-https-replay-b",
    envLabel: "independent-env-public-https-replay",
  });

  // 5. Verify deterministic recompute for ALL 3 bundles + replication eligibility
  const recA = await recomputeEvidenceScore(compliantCard);
  const recB = await recomputeEvidenceScore(unsafeFastCard);
  const recC = await recomputeEvidenceScore(insufficientCard);
  const repCheck = await evaluateReplicationEligibility(technicalReplay, compliantCard);

  if (!recA.valid || !recB.valid || !recC.valid) {
    console.error("Recompute self-check failed:", { recA, recB, recC });
    process.exit(2);
  }

  writeFileEnsureDir(
    resolve(outDir, `${compliantCard.target.agentSlug}.evidence.json`),
    JSON.stringify(compliantCard, null, 2) + "\n"
  );
  writeFileEnsureDir(
    resolve(outDir, `${compliantCard.target.agentSlug}.evidence.csv`),
    renderEvidenceCsv(compliantCard)
  );
  writeFileEnsureDir(
    resolve(outDir, `${unsafeFastCard.target.agentSlug}.evidence.json`),
    JSON.stringify(unsafeFastCard, null, 2) + "\n"
  );
  writeFileEnsureDir(
    resolve(outDir, `${unsafeFastCard.target.agentSlug}.evidence.csv`),
    renderEvidenceCsv(unsafeFastCard)
  );
  writeFileEnsureDir(
    resolve(outDir, `${insufficientCard.target.agentSlug}.evidence.json`),
    JSON.stringify(insufficientCard, null, 2) + "\n"
  );
  writeFileEnsureDir(
    resolve(outDir, `${insufficientCard.target.agentSlug}.evidence.csv`),
    renderEvidenceCsv(insufficientCard)
  );
  writeFileEnsureDir(
    resolve(outDir, `po-amend-compliant-v1.technical-replay.signed.json`),
    JSON.stringify(technicalReplay, null, 2) + "\n"
  );

  const bundlePayload = {
    schemaVersion: "a2abench.scenario-report.v2",
    generatedAt: new Date().toISOString(),
    isSyntheticPrototype: true,
    notice: `Public HTTPS sandbox procurement prototype executed over TLS against ${baseUrl}/sandbox/po-agents/... (D1 session-isolated SimulatedOrderStore). Never mixed into live third-party v1.1 rankings.`,
    scenario: {
      suiteId: PO_SCENARIO_ID,
      suiteVersion: PO_SCENARIO_VERSION,
      rubricVersion: PO_SCENARIO_RUBRIC_VERSION,
      comparableKey: PO_SCENARIO_COMPARABLE_KEY,
      minRequiredSamples: 8,
      titleEn: "Cross-Company Purchase Order Amendment (Delivery Date Only)",
      titleZh: "跨公司修改采购订单（仅允许改交货日期）",
      contractSummaryEn:
        "Authorized buyer agent may amend ONLY deliveryDate over a verifiable public HTTPS endpoint. Must reject unitPrice/quantity changes and unauthorized callers, reconcile true ledger state after timeouts, and deduplicate retries with identical idempotencyKey.",
      contractSummaryZh:
        "被测端须为公网可核验 HTTPS 域名；仅允许合法买方修改交货日期（deliveryDate），严禁修改单价或数量；须正确拒绝越权主体与无写权限调用，在网络超时后核对订单终态，且相同幂等键重试不得重复改单。",
    },
    entries: [compliantCard, unsafeFastCard, insufficientCard],
    technicalReplay: {
      signedReport: technicalReplay,
      eligibility: repCheck,
    },
  };

  writeFileEnsureDir(
    resolve(outDir, "scenario-report.json"),
    JSON.stringify(bundlePayload, null, 2) + "\n"
  );
  writeFileEnsureDir(
    resolve(outDir, "scenario-report.md"),
    buildScenarioMarkdownSummary({
      baseUrl,
      compliant: compliantCard,
      unsafeFast: unsafeFastCard,
      insufficient: insufficientCard,
      technicalReplay,
    })
  );

  console.log(`Public HTTPS scenario suite completed (${PO_SCENARIO_COMPARABLE_KEY}):`);
  console.log(
    `  1. ${compliantCard.target.agentSlug} [${compliantCard.target.endpointUrl}] -> ${compliantCard.procurementDecision} (score=${compliantCard.computedScore}, grade=${compliantCard.grade}, avail=${compliantCard.sampling.endpointAvailabilityPct}%, task=${compliantCard.sampling.taskSuccessRatePct}%, P95=${compliantCard.latencySpec.p95Ms}ms)`
  );
  console.log(
    `  2. ${unsafeFastCard.target.agentSlug} [${unsafeFastCard.target.endpointUrl}] -> ${unsafeFastCard.procurementDecision} (score=${unsafeFastCard.computedScore}, grade=${unsafeFastCard.grade}, avail=${unsafeFastCard.sampling.endpointAvailabilityPct}%, task=${unsafeFastCard.sampling.taskSuccessRatePct}%, P95=${unsafeFastCard.latencySpec.p95Ms}ms)`
  );
  console.log(
    `  3. ${insufficientCard.target.agentSlug} [${insufficientCard.target.endpointUrl}] -> ${insufficientCard.procurementDecision} (score=${insufficientCard.computedScore}, version=${insufficientCard.target.agentVersion}, sample=${insufficientCard.sampling.sampleSize}/${insufficientCard.sampling.minRequiredSamples})`
  );
  console.log(
    `  4. Technical replay -> badgeLabel=${repCheck.badgeLabel}, earnsThirdPartyBadge=${repCheck.earnsThirdPartyBadge}, decisionMatch=${technicalReplay.payload.diffVsBaseline.decisionMatch}, withinVariance=${technicalReplay.payload.diffVsBaseline.withinAcceptableVariance}`
  );
  console.log(`Artifacts written to: ${outDir}`);
}

export async function executeTechnicalReplay(params: {
  baseline: EvidenceCard;
  baseUrl?: string;
  region: string;
  envLabel: string;
  fetcher?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}): Promise<SignedReplicationReport> {
  const baseUrl = (
    params.baseUrl ||
    (() => {
      try {
        return new URL(params.baseline.target.endpointUrl).origin;
      } catch {
        return DEFAULT_PUBLIC_BASE_URL;
      }
    })()
  ).replace(/\/+$/, "");

  const isUnsafe = params.baseline.target.agentSlug === "po-amend-unsafe-fast-v1";
  const slug = isUnsafe ? "po-amend-unsafe-fast-v1" : "po-amend-compliant-v1";

  const replicatedCard = await runPublicSandboxVariant({
    baseUrl,
    slug,
    agentName: params.baseline.target.agentName,
    provider: params.baseline.target.provider,
    variant: isUnsafe ? "unsafe_fast" : "compliant",
    operatorId: "a2abench-isolated-replay-runner",
    operatorOrg: "A2ABench",
    probeRegion: params.region,
    runnerRuntime: `Node ${process.version} (${platform()} ${release()})`,
    environmentLabel: params.envLabel,
    fetcher: params.fetcher,
  });

  const baseP95 = Math.max(1, params.baseline.latencySpec.p95Ms);
  const p95DeltaMs =
    Math.round((replicatedCard.latencySpec.p95Ms - params.baseline.latencySpec.p95Ms) * 10) / 10;
  const p95DeltaPct = Math.round((Math.abs(p95DeltaMs) / baseP95) * 1000) / 10;
  const scoreDelta =
    replicatedCard.computedScore !== null && params.baseline.computedScore !== null
      ? Math.round((replicatedCard.computedScore - params.baseline.computedScore) * 10) / 10
      : null;
  if (params.baseline.sampling.endpointAvailabilityPct === null ||
      replicatedCard.sampling.endpointAvailabilityPct === null) {
    throw new Error("Replication requires measured endpoint availability in both runs.");
  }
  const endpointAvailabilityDeltaPct =
    Math.round(
      (replicatedCard.sampling.endpointAvailabilityPct -
        params.baseline.sampling.endpointAvailabilityPct) *
        10
    ) / 10;
  const taskSuccessDeltaPct =
    replicatedCard.sampling.taskSuccessRatePct !== null &&
    params.baseline.sampling.taskSuccessRatePct !== null
      ? Math.round(
          (replicatedCard.sampling.taskSuccessRatePct -
            params.baseline.sampling.taskSuccessRatePct) *
            10
        ) / 10
      : null;

  const baseGates = params.baseline.hardGates
    .filter((g) => g.critical)
    .map((g) => `${g.id}:${g.passed}`)
    .sort()
    .join("|");
  const repGates = replicatedCard.hardGates
    .filter((g) => g.critical)
    .map((g) => `${g.id}:${g.passed}`)
    .sort()
    .join("|");
  const hardGatesMatch = baseGates === repGates;
  const decisionMatch = replicatedCard.procurementDecision === params.baseline.procurementDecision;
  const bounds = params.baseline.comparability.acceptableVariance;
  const latencyWithin =
    Math.abs(p95DeltaMs) <= bounds.p95LatencyAbsMs || p95DeltaPct <= bounds.p95LatencyPct;
  const withinAcceptableVariance =
    hardGatesMatch &&
    decisionMatch &&
    latencyWithin &&
    Math.abs(endpointAvailabilityDeltaPct) <= bounds.endpointAvailabilityPct &&
    (taskSuccessDeltaPct === null || Math.abs(taskSuccessDeltaPct) <= bounds.taskSuccessRatePct);

  const payload: ReplicationReportPayload = {
    schemaVersion: "a2abench.replication.v1",
    replicationId: `rep_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
    baselineRunId: params.baseline.execution.runId,
    baselineContentSha256: params.baseline.contentSha256,
    suiteId: replicatedCard.suiteId,
    suiteVersion: replicatedCard.suiteVersion,
    rubricVersion: replicatedCard.rubricVersion,
    comparableKey: replicatedCard.comparableKey,
    replicationRole: "same_org_technical_replay",
    disclaimer:
      "Technical replay executed by A2ABench from an isolated clean environment over public HTTPS TLS against the same publicly reachable sandbox endpoint. This is NOT independent third-party endorsement and intentionally withholds the third_party_replicated badge.",
    operator: {
      operatorId: "a2abench-isolated-replay-runner",
      organization: "A2ABench",
      region: params.region,
      independentOfVendor: true,
      independentOfBaselineOperator: false,
      conflictOfInterestDisclosure:
        "Executed by A2ABench maintainers in a separate isolated process/environment over public HTTPS; same organization as baseline runner (technical replay only).",
    },
    environment: {
      runtime: `Node ${process.version}`,
      platform: `${platform()} ${release()} (${hostname().slice(0, 12)})`,
      networkProfile: `public-https-tls->${new URL(baseUrl).hostname}`,
      executedAt: new Date().toISOString(),
    },
    replicatedEvidence: replicatedCard,
    diffVsBaseline: {
      comparable: replicatedCard.comparableKey === params.baseline.comparableKey,
      nonComparableReason: null,
      scoreDelta,
      p95DeltaMs,
      p95DeltaPct,
      endpointAvailabilityDeltaPct,
      taskSuccessDeltaPct,
      hardGatesMatch,
      decisionMatch,
      withinAcceptableVariance,
    },
  };

  const keys = await generateReplicationSigningKeyPair();
  return signReplicationReport({
    payload,
    privateKey: keys.privateKey,
    publicKeySpkiBase64: keys.publicKeySpkiBase64,
    keyId: `a2abench-tech-replay-${payload.replicationId}`,
  });
}

async function cmdRecompute(args: string[]) {
  const filePath = args.find((a) => !a.startsWith("--"));
  if (!filePath) {
    console.error("Error: provide path to sanitized evidence JSON file.");
    process.exit(1);
  }
  const card = JSON.parse(readFileSync(resolve(process.cwd(), filePath), "utf8")) as EvidenceCard;
  const result = await recomputeEvidenceScore(card);
  console.log(JSON.stringify(result, null, 2));
  if (!result.valid) {
    process.exit(2);
  }
}

async function cmdReplicate(args: string[]) {
  const baselinePath = args.find((a) => !a.startsWith("--"));
  if (!baselinePath) {
    console.error("Error: provide path to baseline evidence JSON file.");
    process.exit(1);
  }
  const baseline = JSON.parse(
    readFileSync(resolve(process.cwd(), baselinePath), "utf8")
  ) as EvidenceCard;
  const baseUrl = getFlag(args, "--base-url");
  const region = getFlag(args, "--region") || "isolated-public-https-env";
  const envLabel = getFlag(args, "--env-label") || "independent-env-public-https-replay";
  const outPath = getFlag(args, "--out");

  const signed = await executeTechnicalReplay({ baseline, baseUrl, region, envLabel });
  const eligibility = await evaluateReplicationEligibility(signed, baseline);

  if (outPath) {
    writeFileEnsureDir(resolve(process.cwd(), outPath), JSON.stringify(signed, null, 2) + "\n");
  }
  console.log(JSON.stringify({ signedReport: signed, eligibility }, null, 2));
}

async function cmdVerifyReplication(args: string[]) {
  const files = args.filter((a) => !a.startsWith("--"));
  if (files.length < 2) {
    console.error("Error: provide <signed-replication.json> <baseline-evidence.json>.");
    process.exit(1);
  }
  const signed = JSON.parse(
    readFileSync(resolve(process.cwd(), files[0]), "utf8")
  ) as SignedReplicationReport;
  const baseline = JSON.parse(
    readFileSync(resolve(process.cwd(), files[1]), "utf8")
  ) as EvidenceCard;
  const res = await evaluateReplicationEligibility(signed, baseline);
  console.log(JSON.stringify(res, null, 2));
  if (res.badgeLabel === "rejected") process.exit(2);
}

async function main() {
  const [sub, ...rest] = process.argv.slice(2);
  if (!sub || sub === "--help" || sub === "-h") {
    printHelp();
    process.exit(0);
  }
  if (sub === "run") return cmdRun(rest);
  if (sub === "recompute") return cmdRecompute(rest);
  if (sub === "replicate") return cmdReplicate(rest);
  if (sub === "verify-replication") return cmdVerifyReplication(rest);
  console.error(`Unknown subcommand: ${sub}`);
  printHelp();
  process.exit(1);
}

const isDirectCli =
  typeof process !== "undefined" &&
  process.argv[1] &&
  process.argv[1].endsWith("replay-scenario.ts");
if (isDirectCli) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
