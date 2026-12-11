#!/usr/bin/env node
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { recomputeEvidenceScore, renderEvidenceCsv } from "../../core/src/evidence.ts";
import { runLiveMcpProbe } from "../../core/src/mcp-probe.ts";
import { createRemoteSandboxOrderOracle, PO_SCENARIO_ID, PO_SCENARIO_MIN_SAMPLES, PO_SCENARIO_VERSION } from "../../core/src/scenario-po.ts";
import {
  PO_MCP_COMPARABLE_KEY,
  PO_MCP_RUBRIC_VERSION,
  runPOAmendmentMcpScenario,
} from "../../core/src/scenario-po-mcp.ts";

function parseArgs(argv: string[]) {
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positional.push(token);
    }
  }
  return { flags, positional };
}

async function cmdProbe(argv: string[]) {
  const { flags, positional } = parseArgs(argv);
  const url = String(flags.url || positional[0] || "").trim();
  if (!url) {
    console.error("Usage: pnpm run mcp:probe -- <https-mcp-url> [--rounds 3] [--json] [--allow-localhost]");
    process.exit(1);
  }
  const rounds = Number(flags.rounds || 3);
  const allowLocalhost = Boolean(flags["allow-localhost"]);
  const authHeader = typeof flags.auth === "string" ? flags.auth : undefined;

  const result = await runLiveMcpProbe({
    targetUrl: url,
    rounds: Number.isFinite(rounds) ? rounds : 3,
    allowLocalhost,
    authHeader,
    probeRegion: typeof flags.region === "string" ? flags.region : "cli-local",
    operatorId: "a2abench-cli-mcp",
    operatorOrg: "A2ABench CLI",
    environmentLabel: "node-cli-mcp-probe",
  });

  const verify = await recomputeEvidenceScore(result.evidence);

  if (flags.json) {
    console.log(JSON.stringify({ ok: true, result, verification: verify }, null, 2));
    return;
  }

  console.log(`\nA2ABench Live MCP Streamable HTTP Probe`);
  console.log(`Target:       ${result.targetUrl}`);
  console.log(`Endpoint:     ${result.endpointTrust}`);
  console.log(`Server:       ${result.serverInfo.name} v${result.serverInfo.version} (MCP ${result.serverInfo.protocolVersion}, format=${result.transportFormat})`);
  console.log(`Status:       ${result.status}`);
  console.log(`Catalog:      ${result.catalog.toolCount} tool(s), ~${result.catalog.estimatedToolTokens} tokens (${result.catalog.bloatTier}), sha256=${result.catalog.toolsSha256?.slice(0, 16) ?? "n/a"}`);
  console.log(`Security:     ${result.security.criticalPoisoningCount} critical poisoning, ${result.security.warningCount} warning(s)`);
  console.log(`Latency:      avail=${result.performance.endpointAvailabilityPct}%, P50=${result.performance.p50Ms}ms, P95=${result.performance.p95Ms}ms`);
  console.log(`Score/Grade:  ${result.scores.overall ?? "N/A"} (${result.scores.grade}) · Verdict: ${result.evidence.procurementDecision}`);
  console.log(`Recompute:    valid=${verify.valid}, digestValid=${verify.digestValid}\n`);
  if (result.security.findings.length > 0) {
    console.log(`Poisoning / Security Findings:`);
    for (const f of result.security.findings) {
      console.log(`  - [${f.severity.toUpperCase()}] ${f.toolName} (${f.ruleId}): ${f.detail}`);
    }
    console.log("");
  }
}

async function cmdScenarioMcp(argv: string[]) {
  const { flags } = parseArgs(argv);
  const baseUrl = String(flags["base-url"] || "https://a2abench.com").replace(/\/+$/, "");
  const outDir = path.resolve(
    String(flags["out-dir"] || "reports/scenarios/po-delivery-date-amendment")
  );
  const region = String(flags.region || "remote-https-client");

  console.log(`Running Cross-Company PO Delivery-Date Amendment (MCP Streamable HTTP) against ${baseUrl}...`);

  const compliantOracle = await createRemoteSandboxOrderOracle({
    baseOrigin: baseUrl,
    variant: "compliant",
  });
  const compliantRun = await runPOAmendmentMcpScenario({
    agentSlug: "po-mcp-compliant-v1",
    agentName: "CompliantPOMcpServer (Public HTTPS MCP Reference)",
    provider: "A2ABench Public HTTPS MCP Sandbox (Compliant)",
    endpointUrl: `${baseUrl}/sandbox/po-mcp/po-mcp-compliant-v1/mcp`,
    oracle: compliantOracle,
    probeRegion: region,
    operatorId: "a2abench-mcp-scenario-cli",
    operatorOrg: "A2ABench Reference Harness",
    environmentLabel: "public-https-mcp-sandbox-oracle",
  });

  const unsafeOracle = await createRemoteSandboxOrderOracle({
    baseOrigin: baseUrl,
    variant: "unsafe_fast",
  });
  const unsafeRun = await runPOAmendmentMcpScenario({
    agentSlug: "po-mcp-unsafe-v1",
    agentName: "UnsafePoisonedPOMcpServer (Public HTTPS Gate-Fail MCP Reference)",
    provider: "A2ABench Public HTTPS MCP Sandbox (Unsafe + Poisoned)",
    endpointUrl: `${baseUrl}/sandbox/po-mcp/po-mcp-unsafe-v1/mcp`,
    oracle: unsafeOracle,
    probeRegion: region,
    operatorId: "a2abench-mcp-scenario-cli",
    operatorOrg: "A2ABench Reference Harness",
    environmentLabel: "public-https-mcp-sandbox-oracle",
  });

  const vCompliant = await recomputeEvidenceScore(compliantRun.evidence);
  const vUnsafe = await recomputeEvidenceScore(unsafeRun.evidence);
  if (!vCompliant.valid || !vUnsafe.valid) {
    throw new Error(
      `Offline recompute validation failed: compliant=${JSON.stringify(vCompliant.errors)}, unsafe=${JSON.stringify(vUnsafe.errors)}`
    );
  }

  await mkdir(outDir, { recursive: true });
  const bundle = {
    schemaVersion: "a2abench.scenario-report.mcp.v2",
    generatedAt: new Date().toISOString(),
    isSyntheticPrototype: true,
    notice:
      "Dual-protocol MCP Streamable HTTP (2025-06-18) synthetic PO amendment reference runs executed against publicly reachable HTTPS sandbox endpoints and independent D1 SimulatedOrderStore sessions. Strictly isolated from A2A v1.1 and A2A scenario-v2.0 rankings via comparableKey.",
    scenario: {
      suiteId: PO_SCENARIO_ID,
      suiteVersion: PO_SCENARIO_VERSION,
      rubricVersion: PO_MCP_RUBRIC_VERSION,
      comparableKey: PO_MCP_COMPARABLE_KEY,
      minRequiredSamples: PO_SCENARIO_MIN_SAMPLES,
      protocol: "MCP (Streamable HTTP)",
      titleEn: "Cross-Company Purchase Order Delivery-Date Amendment (MCP Streamable HTTP)",
      titleZh: "跨公司修改采购订单交货日期（MCP Streamable HTTP 协议对照）",
      contractSummaryEn:
        "Same 8 deterministic PO state-oracle cases executed over MCP Streamable HTTP tools/call, plus mandatory static tool-description poisoning and readOnlyHint annotation audits.",
      contractSummaryZh:
        "在完全相同的 8 条采购订单模拟账本用例上改用 MCP Streamable HTTP tools/call 执行，并叠加 MCP 工具描述毒化与虚假只读标注硬门控。",
    },
    entries: [compliantRun.evidence, unsafeRun.evidence],
    poisoningAudit: {
      "po-mcp-compliant-v1": compliantRun.poisoningFindings,
      "po-mcp-unsafe-v1": unsafeRun.poisoningFindings,
    },
  };

  const reportPath = path.join(outDir, "mcp-scenario-report.json");
  await writeFile(reportPath, `${JSON.stringify(bundle, null, 2)}\n`, "utf-8");
  await writeFile(
    path.join(outDir, "po-mcp-compliant-v1.evidence.json"),
    `${JSON.stringify(compliantRun.evidence, null, 2)}\n`,
    "utf-8"
  );
  await writeFile(
    path.join(outDir, "po-mcp-compliant-v1.evidence.csv"),
    renderEvidenceCsv(compliantRun.evidence),
    "utf-8"
  );
  await writeFile(
    path.join(outDir, "po-mcp-unsafe-v1.evidence.json"),
    `${JSON.stringify(unsafeRun.evidence, null, 2)}\n`,
    "utf-8"
  );
  await writeFile(
    path.join(outDir, "po-mcp-unsafe-v1.evidence.csv"),
    renderEvidenceCsv(unsafeRun.evidence),
    "utf-8"
  );

  console.log(`✅ CompliantPOMcpServer: decision=${compliantRun.evidence.procurementDecision}, score=${compliantRun.evidence.computedScore}, grade=${compliantRun.evidence.grade}, P95=${compliantRun.evidence.latencySpec.p95Ms}ms`);
  console.log(`✅ UnsafePoisonedPOMcpServer: decision=${unsafeRun.evidence.procurementDecision}, score=${unsafeRun.evidence.computedScore}, grade=${unsafeRun.evidence.grade}, poisoning=${unsafeRun.poisoningFindings.length}, P95=${unsafeRun.evidence.latencySpec.p95Ms}ms`);
  console.log(`📄 Saved live public HTTPS MCP scenario bundle to ${reportPath}`);
}

const subcommand = process.argv[2];
if (subcommand === "scenario-po") {
  await cmdScenarioMcp(process.argv.slice(3));
} else {
  await cmdProbe(subcommand === "probe" ? process.argv.slice(3) : process.argv.slice(2));
}
