#!/usr/bin/env node
/**
 * A2ABench Open-Source CLI Runner (`pnpm run bench -- <url> [options]`)
 * Benchmarks ANY public, staging, or localhost A2A Agent across 6 real stages:
 * Performance (P50/P95/P99/SSE TTFT), Usage (JSON-RPC 2.0/CORS/Auth/x402), and Functionality (message/send + tasks/get).
 */
import { runLiveA2ABenchmark } from "../../core/src/a2a-bench-runner.ts";

function printHelp() {
  console.log(`
A2ABench Live CLI Evaluator v2.0 (https://a2abench.com)

Usage:
  pnpm run bench -- <agent-url> [options]

Options:
  --prompt <text>       Custom functional prompt sent via A2A message/send
  --expect <kw1,kw2>    Comma-separated keywords asserted in the agent's real response
  --rounds <n>          Number of timed performance rounds (1-50, default: 3)
  --timeout <ms>        Per-request timeout in ms (1000-30000, default: 15000)
  --stream              Force SSE streaming benchmark (message/stream)
  --auth <header>       In-memory Authorization header (e.g. "Bearer sk-...")
  --payment <token>     In-memory x402 PAYMENT-SIGNATURE token
  --min-score <n>       Exit code 2 if overall score < n (for CI quality gates)
  --json                Output full structured JSON report
  --help                Show this help

Examples:
  pnpm run bench -- https://a2abench.com --rounds 5 --stream
  pnpm run bench -- http://localhost:8001 --prompt "List available tools" --min-score 80
`);
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.includes("--help") || args.includes("-h")) {
    printHelp();
    process.exit(0);
  }

  let targetUrl = "";
  let prompt: string | undefined;
  let expectedKeywords: string[] = [];
  let rounds = 3;
  let timeoutMs: number | undefined;
  let testStreaming: boolean | undefined;
  let authHeader: string | undefined;
  let paymentHeader: string | undefined;
  let minScore: number | undefined;
  let jsonOut = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--prompt" && args[i + 1]) {
      prompt = args[++i];
    } else if (arg === "--expect" && args[i + 1]) {
      expectedKeywords = args[++i].split(",").map((s) => s.trim()).filter(Boolean);
    } else if (arg === "--rounds" && args[i + 1]) {
      rounds = Number(args[++i]) || 3;
    } else if (arg === "--timeout" && args[i + 1]) {
      timeoutMs = Number(args[++i]) || 15000;
    } else if (arg === "--stream") {
      testStreaming = true;
    } else if (arg === "--auth" && args[i + 1]) {
      authHeader = args[++i];
    } else if (arg === "--payment" && args[i + 1]) {
      paymentHeader = args[++i];
    } else if (arg === "--min-score" && args[i + 1]) {
      minScore = Number(args[++i]);
    } else if (arg === "--json") {
      jsonOut = true;
    } else if (!arg.startsWith("--") && !targetUrl) {
      targetUrl = arg;
    }
  }

  if (!targetUrl) {
    console.error("Error: missing target A2A Agent URL.");
    printHelp();
    process.exit(1);
  }

  const result = await runLiveA2ABenchmark({
    targetUrl,
    prompt,
    expectedKeywords,
    rounds,
    timeoutMs,
    testStreaming,
    authHeader,
    paymentHeader,
    allowLocalhost: true,
    mode: "cli_local",
  });

  if (jsonOut) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`\n══════════════════════════════════════════════════════════════════`);
    console.log(` A2ABench Live Evaluation Report · ${result.runId}`);
    console.log(`══════════════════════════════════════════════════════════════════`);
    console.log(` Target Agent : ${result.agentName} (${result.provider})`);
    console.log(` Card URL     : ${result.resolvedCardUrl}`);
    console.log(` RPC Endpoint : ${result.rpcEndpointUrl || "n/a"}`);
    console.log(` Verdict      : ${result.grade} (${result.overallScore}/100) · Recommended Tier: ${result.recommendedTier}`);
    console.log(` 3 Pillars    : Performance ${result.verdicts.performance} | Functionality ${result.verdicts.functionality} | Usage ${result.verdicts.usage}`);
    console.log(
      ` Latency      : Discovery ${result.performance.discoveryTtfbMs}ms | P50 ${result.performance.p50Ms}ms | P95 ${result.performance.p95Ms}ms | Jitter ${result.performance.jitterMs}ms | SSE TTFT ${result.performance.sseTtftMs ?? "n/a"}ms`
    );
    console.log(`──────────────────────────────────────────────────────────────────`);
    for (const s of result.stages) {
      const icon = s.status === "pass" ? "✓" : s.status === "warn" ? "!" : s.status === "skipped" ? "-" : "✗";
      console.log(` [${icon}] ${s.title.padEnd(44)} ${String(s.score).padStart(5)}/100  (${s.latencyMs}ms)`);
      console.log(`     ${s.summary}`);
    }
    if (result.functionality.outputPreview) {
      console.log(`──────────────────────────────────────────────────────────────────`);
      console.log(` Real Output Preview:\n   ${result.functionality.outputPreview}`);
    }
    console.log(`══════════════════════════════════════════════════════════════════\n`);
  }

  if (typeof minScore === "number" && Number.isFinite(minScore) && result.overallScore < minScore) {
    console.error(`CI Gate Failed: score ${result.overallScore} < --min-score ${minScore}`);
    process.exit(2);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
