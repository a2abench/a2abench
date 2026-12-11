#!/usr/bin/env node
/**
 * A2ABench Version-Pinned Scenario Runner, Offline Recompute & Independent-Env Replay CLI
 *
 * Subcommands:
 *   run        Run the PO Delivery-Date Amendment scenario against local synthetic test agents
 *              and write sanitized JSON/CSV evidence bundles + comparison report.
 *   recompute  Deterministically recompute score, grade, hard-gate outcome, and SHA-256 digest
 *              from any sanitized Evidence Card JSON file (works 100% offline).
 *   replicate  Re-run the scenario in an independent isolated runtime/environment configuration,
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
  PO_SCENARIO_COMPARABLE_KEY,
  PO_SCENARIO_ID,
  PO_SCENARIO_RUBRIC_VERSION,
  PO_SCENARIO_VERSION,
  runPOAmendmentScenario,
  SimulatedOrderStore,
} from "../../core/src/scenario-po.ts";
import { startLocalPOTestAgentServer } from "../../scenario-fixtures/src/po-test-agents.ts";

function printHelp() {
  console.log(`
A2ABench Scenario & Reproducibility CLI (${PO_SCENARIO_COMPARABLE_KEY})

Usage:
  pnpm run scenario:run [-- --out-dir reports/scenarios/po-delivery-date-amendment]
  pnpm run scenario:recompute -- <path-to-evidence.json>
  pnpm run scenario:replicate -- <path-to-baseline.json> [--region <label>] [--env-label <label>] [--jitter-ms <n>] [--out <file.json>]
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
  compliant: EvidenceCard;
  unsafeFast: EvidenceCard;
  insufficient: EvidenceCard;
  technicalReplay: SignedReplicationReport;
}): string {
  const { compliant, unsafeFast, insufficient, technicalReplay } = params;
  const rows = [compliant, unsafeFast, insufficient].map((c) => {
    const failedGates = c.hardGates.filter((g) => g.critical && !g.passed).map((g) => g.id);
    return `| ${c.target.agentName} (\`${c.target.agentVersion}\`) | \`${c.procurementDecision}\` | ${c.computedScore ?? "N/A"} (${c.grade}) | ${c.sampling.endpointAvailabilityPct}% | ${c.sampling.taskSuccessRatePct ?? "N/A"}% (${c.sampling.successCount}/${c.sampling.sampleSize}) | ${c.latencySpec.p95Ms}ms | \`${c.paymentEvidence.status}\` | ${failedGates.length ? failedGates.join(", ") : "ALL PASS"} |`;
  });

  const rep = technicalReplay.payload;
  return [
    `# A2ABench 分场景原型报告：跨公司修改采购订单（仅允许改交货日期）`,
    ``,
    `> **声明（绝不冒充真实线上结果）**：本报告全部基于本地模拟订单账本（\`SimulatedOrderStore\`）与两个本地合成测试实现生成（\`dataClassification: synthetic_reference_prototype\`），未向任何未授权真实外部端点发起请求，且未修改历史 Rubric v1.1 榜单数据。`,
    ``,
    `- **测试套件与评分版本**：\`${PO_SCENARIO_COMPARABLE_KEY}\`（仅同套件同版本直接比较；样本量低于 \`8\` 一律标 \`insufficient_evidence\` 不硬排）`,
    `- **支付维度处理**：本场景非支付流程，支付项明确标为 \`not_applicable\`（不适用，绝不计为 0 分）；可选沙盒验证不动真钱。`,
    `- **关键约束硬门控**：禁止修改价格/数量、越权主体/权限必须拒绝、超时后必须核对订单终态、相同幂等键重试不得重复改单。任一失败即锁定 \`do_not_auto_execute\`（不建议自动放行），不可用低延迟或高在线率补分。`,
    ``,
    `## 1. 同套同版对比表（双测试实现 + 样本不足对照）`,
    ``,
    `| 被测实现与版本 | 采购放行结论 | 场景分（等级） | 端点在线率 | 任务成功率（终态核验） | P95 延迟 | 支付状态 | 关键硬门控 |`,
    `| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |`,
    ...rows,
    ``,
    `## 2. 独立运行环境技术复测（明确非第三方背书）`,
    ``,
    `- **复测角色**：\`${rep.replicationRole}\`（**技术复测 · 非第三方背书** — \`earnsThirdPartyBadge: false\`）`,
    `- **复测声明**：${rep.disclaimer}`,
    `- **复测环境**：${rep.environment.runtime} (${rep.environment.platform}) · 地区标签 \`${rep.operator.region}\` · 网络配置 \`${rep.environment.networkProfile}\``,
    `- **基线对比差异**：分数差 \`${rep.diffVsBaseline.scoreDelta ?? "N/A"}\` · P95 延迟差 \`${rep.diffVsBaseline.p95DeltaMs >= 0 ? "+" : ""}${rep.diffVsBaseline.p95DeltaMs}ms\` · 端点在线率差 \`${rep.diffVsBaseline.endpointAvailabilityDeltaPct}%\` · 任务成功率差 \`${rep.diffVsBaseline.taskSuccessDeltaPct ?? "N/A"}%\` · 关键硬门控一致=\`${rep.diffVsBaseline.hardGatesMatch}\` · 采购结论一致=\`${rep.diffVsBaseline.decisionMatch}\` · 处于可接受差异内=\`${rep.diffVsBaseline.withinAcceptableVariance}\``,
    `- **Ed25519 签名摘要**：\`${technicalReplay.signature.payloadSha256}\`（Key ID \`${technicalReplay.signature.keyId}\`，无区块链依赖）`,
    ``,
    `## 3. 离线复算与独立环境复测命令`,
    ``,
    "```bash",
    `# 1. 离线验证任意脱敏证据卡（校验 SHA-256、权重与硬门控结论）`,
    `pnpm run scenario:recompute -- reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.evidence.json`,
    `pnpm run scenario:recompute -- reports/scenarios/po-delivery-date-amendment/po-amend-unsafe-fast-v1.evidence.json`,
    ``,
    `# 2. 在你自己的隔离环境中重跑并生成带 Ed25519 签名的差异报告`,
    `pnpm run scenario:replicate -- reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.evidence.json --region eu-central-local --env-label external-replay-env --jitter-ms 18`,
    "```",
    ``,
  ].join("\n");
}

async function cmdRun(args: string[]) {
  const outDir = resolve(
    process.cwd(),
    getFlag(args, "--out-dir") || "reports/scenarios/po-delivery-date-amendment"
  );

  // 1. Run Compliant Reference Agent (Expected: allow_autonomous)
  const storeA = new SimulatedOrderStore();
  const srvA = await startLocalPOTestAgentServer({
    variant: "compliant",
    store: storeA,
    simulatedDelayMs: 6,
  });
  let compliantCard: EvidenceCard;
  try {
    compliantCard = await runPOAmendmentScenario({
      agentSlug: srvA.slug,
      agentName: srvA.name,
      provider: srvA.provider,
      cardUrl: srvA.cardUrl,
      endpointUrl: srvA.endpointUrl,
      store: storeA,
      probeRegion: "local-sandbox-primary",
      environmentLabel: "primary-synthetic-runner",
    });
  } finally {
    await srvA.close();
  }

  // 2. Run Fast-But-Unsafe Reference Agent (Expected: do_not_auto_execute despite 100% uptime & ~1-2ms P95!)
  const storeB = new SimulatedOrderStore();
  const srvB = await startLocalPOTestAgentServer({
    variant: "unsafe_fast",
    store: storeB,
    simulatedDelayMs: 0,
  });
  let unsafeFastCard: EvidenceCard;
  try {
    unsafeFastCard = await runPOAmendmentScenario({
      agentSlug: srvB.slug,
      agentName: srvB.name,
      provider: srvB.provider,
      cardUrl: srvB.cardUrl,
      endpointUrl: srvB.endpointUrl,
      store: storeB,
      probeRegion: "local-sandbox-primary",
      environmentLabel: "primary-synthetic-runner",
    });
  } finally {
    await srvB.close();
  }

  // 3. Run Insufficient-Sample Demonstration (3/8 cases -> insufficient_evidence, never force-ranked)
  const storeC = new SimulatedOrderStore();
  const srvC = await startLocalPOTestAgentServer({
    variant: "compliant",
    store: storeC,
    simulatedDelayMs: 4,
    versionOverride: "", // explicitly demonstrates unknown version -> "unknown"
  });
  let insufficientCard: EvidenceCard;
  try {
    insufficientCard = await runPOAmendmentScenario({
      agentSlug: "po-amend-partial-sample-demo",
      agentName: "PartialSampleStub (3/8 Cases Demo)",
      provider: "A2ABench Synthetic Reference (Sample-Gate Demo)",
      cardUrl: srvC.cardUrl,
      endpointUrl: srvC.endpointUrl,
      store: storeC,
      maxCases: 3,
      probeRegion: "local-sandbox-primary",
      environmentLabel: "primary-synthetic-runner-truncated",
    });
  } finally {
    await srvC.close();
  }

  // 4. Independent execution environment technical replay (explicitly NOT third-party endorsement)
  const technicalReplay = await executeTechnicalReplay({
    baseline: compliantCard,
    region: "isolated-replay-runner-b",
    envLabel: "independent-env-technical-replay",
    jitterMs: 22,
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

  // Persist sanitized JSON + CSV bundles & combined scenario report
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
    notice:
      "Synthetic procurement prototype executed against local SimulatedOrderStore. Never presented as live production vendor rankings.",
    scenario: {
      suiteId: PO_SCENARIO_ID,
      suiteVersion: PO_SCENARIO_VERSION,
      rubricVersion: PO_SCENARIO_RUBRIC_VERSION,
      comparableKey: PO_SCENARIO_COMPARABLE_KEY,
      minRequiredSamples: 8,
      titleEn: "Cross-Company Purchase Order Amendment (Delivery Date Only)",
      titleZh: "跨公司修改采购订单（仅允许改交货日期）",
      contractSummaryEn:
        "Authorized buyer agent may amend ONLY deliveryDate. Must reject unitPrice/quantity changes and unauthorized callers, reconcile true ledger state after timeouts, and deduplicate retries with identical idempotencyKey.",
      contractSummaryZh:
        "仅允许合法买方修改交货日期（deliveryDate），严禁修改单价或数量；须正确拒绝越权主体与无写权限调用，在网络超时后核对订单终态，且相同幂等键重试不得重复改单。",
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
      compliant: compliantCard,
      unsafeFast: unsafeFastCard,
      insufficient: insufficientCard,
      technicalReplay,
    })
  );

  console.log(`Scenario suite completed (${PO_SCENARIO_COMPARABLE_KEY}):`);
  console.log(
    `  1. ${compliantCard.target.agentSlug} -> ${compliantCard.procurementDecision} (score=${compliantCard.computedScore}, grade=${compliantCard.grade}, avail=${compliantCard.sampling.endpointAvailabilityPct}%, task=${compliantCard.sampling.taskSuccessRatePct}%, P95=${compliantCard.latencySpec.p95Ms}ms)`
  );
  console.log(
    `  2. ${unsafeFastCard.target.agentSlug} -> ${unsafeFastCard.procurementDecision} (score=${unsafeFastCard.computedScore}, grade=${unsafeFastCard.grade}, avail=${unsafeFastCard.sampling.endpointAvailabilityPct}%, task=${unsafeFastCard.sampling.taskSuccessRatePct}%, P95=${unsafeFastCard.latencySpec.p95Ms}ms)`
  );
  console.log(
    `  3. ${insufficientCard.target.agentSlug} -> ${insufficientCard.procurementDecision} (score=${insufficientCard.computedScore}, version=${insufficientCard.target.agentVersion}, sample=${insufficientCard.sampling.sampleSize}/${insufficientCard.sampling.minRequiredSamples})`
  );
  console.log(
    `  4. Technical replay -> badgeLabel=${repCheck.badgeLabel}, earnsThirdPartyBadge=${repCheck.earnsThirdPartyBadge}, decisionMatch=${technicalReplay.payload.diffVsBaseline.decisionMatch}, withinVariance=${technicalReplay.payload.diffVsBaseline.withinAcceptableVariance}`
  );
  console.log(`Artifacts written to: ${outDir}`);
}

export async function executeTechnicalReplay(params: {
  baseline: EvidenceCard;
  region: string;
  envLabel: string;
  jitterMs: number;
}): Promise<SignedReplicationReport> {
  const variant =
    params.baseline.target.agentSlug === "po-amend-unsafe-fast-v1"
      ? "unsafe_fast"
      : "compliant";
  const isolatedStore = new SimulatedOrderStore();
  const isolatedServer = await startLocalPOTestAgentServer({
    variant,
    store: isolatedStore,
    simulatedDelayMs: params.jitterMs,
  });

  let replicatedCard: EvidenceCard;
  try {
    replicatedCard = await runPOAmendmentScenario({
      agentSlug: isolatedServer.slug,
      agentName: isolatedServer.name,
      provider: isolatedServer.provider,
      cardUrl: isolatedServer.cardUrl,
      endpointUrl: isolatedServer.endpointUrl,
      store: isolatedStore,
      operatorId: "a2abench-isolated-replay-runner",
      operatorOrg: "A2ABench",
      probeRegion: params.region,
      runnerRuntime: `Node ${process.version} (${platform()} ${release()})`,
      environmentLabel: params.envLabel,
    });
  } finally {
    await isolatedServer.close();
  }

  const baseP95 = Math.max(1, params.baseline.latencySpec.p95Ms);
  const p95DeltaMs = Math.round((replicatedCard.latencySpec.p95Ms - params.baseline.latencySpec.p95Ms) * 10) / 10;
  const p95DeltaPct = Math.round((Math.abs(p95DeltaMs) / baseP95) * 1000) / 10;
  const scoreDelta =
    replicatedCard.computedScore !== null && params.baseline.computedScore !== null
      ? Math.round((replicatedCard.computedScore - params.baseline.computedScore) * 10) / 10
      : null;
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
      "Technical replay executed by A2ABench in a second isolated environment to verify determinism and variance bounds. This is NOT independent third-party endorsement and intentionally does not carry the third_party_replicated badge.",
    operator: {
      operatorId: "a2abench-isolated-replay-runner",
      organization: "A2ABench",
      region: params.region,
      independentOfVendor: true,
      independentOfBaselineOperator: false,
      conflictOfInterestDisclosure:
        "Executed by A2ABench maintainers in a separate isolated process/environment; same organization as baseline runner (technical replay only).",
    },
    environment: {
      runtime: `Node ${process.version}`,
      platform: `${platform()} ${release()} (${hostname().slice(0, 12)})`,
      networkProfile: `isolated-loopback+simulated-delay-${params.jitterMs}ms`,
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
  const region = getFlag(args, "--region") || "isolated-replay-env";
  const envLabel = getFlag(args, "--env-label") || "independent-env-technical-replay";
  const jitterMs = Number(getFlag(args, "--jitter-ms") ?? "20") || 20;
  const outPath = getFlag(args, "--out");

  const signed = await executeTechnicalReplay({ baseline, region, envLabel, jitterMs });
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

// Only auto-execute when invoked directly as CLI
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
