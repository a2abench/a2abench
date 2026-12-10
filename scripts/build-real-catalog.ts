import fs from "node:fs";
import path from "node:path";
import { runLiveA2ABenchmark } from "../packages/core/src/a2a-bench-runner.ts";
import { computeCompositeScore, scoreToGrade, sortAgents } from "../packages/core/src/scoring.ts";
import type {
  A2AAgentRecord,
  AgentCategory,
  LiveBenchmarkResult,
  WeeklyAuditAgentEntry,
  WeeklyAuditSnapshot,
} from "../packages/core/src/types.ts";

interface TargetSpec {
  slug: string;
  category: AgentCategory;
  cardUrl: string;
  fallbackName: string;
  fallbackProvider: string;
  fallbackProviderUrl: string;
  tags: string[];
  pricingModel?: "free" | "x402_per_task" | "subscription" | "hybrid" | "enterprise";
  pricePerTaskUsd?: number | null;
}

const TARGETS: TargetSpec[] = [
  // 1. Iconic Tech, Cloud, AI, Data & Enterprise Brands with LIVE /.well-known/agent-card.json
  {
    slug: "a2abench-live-evaluator",
    category: "devops",
    cardUrl: "https://a2abench.com/.well-known/agent-card.json",
    fallbackName: "A2ABench Live Evaluator & Router Agent",
    fallbackProvider: "A2ABench Open Benchmark",
    fallbackProviderUrl: "https://a2abench.com",
    tags: ["a2a-v1", "benchmark", "routing", "sse", "x402", "ap2", "cloudflare-workers"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.002,
  },
  {
    slug: "amplitude-discovery-a2a",
    category: "data",
    cardUrl: "https://amplitude.com/.well-known/agent-card.json",
    fallbackName: "Amplitude Resource Discovery Agent",
    fallbackProvider: "Amplitude",
    fallbackProviderUrl: "https://amplitude.com",
    tags: ["analytics", "product-data", "enterprise", "a2a-v0.3", "json-rpc"],
    pricingModel: "free",
    pricePerTaskUsd: null,
  },
  {
    slug: "quicknode-blockchain-a2a",
    category: "finance",
    cardUrl: "https://www.quicknode.com/.well-known/agent-card.json",
    fallbackName: "Quicknode Blockchain Agent",
    fallbackProvider: "Quicknode",
    fallbackProviderUrl: "https://www.quicknode.com",
    tags: ["blockchain", "rpc", "web3", "x402", "streaming", "multi-chain"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.001,
  },
  {
    slug: "pydantic-logfire-a2a",
    category: "devops",
    cardUrl: "https://pydantic.dev/.well-known/agent-card.json",
    fallbackName: "Pydantic Logfire & Sandbox Agent",
    fallbackProvider: "Pydantic",
    fallbackProviderUrl: "https://pydantic.dev",
    tags: ["observability", "logfire", "python", "sandbox", "streaming", "oauth2"],
    pricingModel: "subscription",
    pricePerTaskUsd: null,
  },
  {
    slug: "monday-work-os-a2a",
    category: "enterprise",
    cardUrl: "https://monday.com/.well-known/agent-card.json",
    fallbackName: "monday.com Enterprise Agent",
    fallbackProvider: "monday.com",
    fallbackProviderUrl: "https://monday.com",
    tags: ["work-os", "project-management", "enterprise", "oauth2", "mcp-bridge"],
    pricingModel: "enterprise",
    pricePerTaskUsd: null,
  },
  {
    slug: "tavily-search-a2a",
    category: "research",
    cardUrl: "https://www.tavily.com/.well-known/agent-card.json",
    fallbackName: "Tavily AI Search & Research Agent",
    fallbackProvider: "Tavily",
    fallbackProviderUrl: "https://www.tavily.com",
    tags: ["web-search", "deep-research", "crawl", "rag", "a2a-v1"],
    pricingModel: "subscription",
    pricePerTaskUsd: null,
  },
  {
    slug: "fly-io-machines-a2a",
    category: "devops",
    cardUrl: "https://fly.io/.well-known/agent-card.json",
    fallbackName: "Fly.io Machines & Sprites Agent",
    fallbackProvider: "Fly.io",
    fallbackProviderUrl: "https://fly.io",
    tags: ["cloud-infra", "microvms", "containers", "edge-compute", "devops"],
    pricingModel: "hybrid",
    pricePerTaskUsd: null,
  },
  {
    slug: "cloudflare-site-agent",
    category: "devops",
    cardUrl: "https://www.cloudflare.com/.well-known/agent.json",
    fallbackName: "Cloudflare Site Agent",
    fallbackProvider: "Cloudflare",
    fallbackProviderUrl: "https://www.cloudflare.com",
    tags: ["edge", "cdn", "markdown", "agent-discovery", "site-context"],
    pricingModel: "free",
    pricePerTaskUsd: null,
  },
  {
    slug: "attio-crm-a2a",
    category: "enterprise",
    cardUrl: "https://attio.com/.well-known/agent-card.json",
    fallbackName: "Attio CRM Agent",
    fallbackProvider: "Attio",
    fallbackProviderUrl: "https://attio.com",
    tags: ["crm", "sales", "enterprise", "a2a-v1", "cors"],
    pricingModel: "enterprise",
    pricePerTaskUsd: null,
  },
  {
    slug: "xata-postgres-a2a",
    category: "data",
    cardUrl: "https://xata.io/.well-known/agent-card.json",
    fallbackName: "Xata Serverless Postgres Agent",
    fallbackProvider: "Xata",
    fallbackProviderUrl: "https://xata.io",
    tags: ["postgres", "database", "sql", "branching", "data"],
    pricingModel: "subscription",
    pricePerTaskUsd: null,
  },

  // 2. Flagship A2A Protocol Infrastructure, Registries & Toolkits
  {
    slug: "global-a2a-registry",
    category: "enterprise",
    cardUrl: "https://www.a2a-registry.org/.well-known/agent-card.json",
    fallbackName: "Global A2A Registry",
    fallbackProvider: "Global A2A Registry",
    fallbackProviderUrl: "https://www.a2a-registry.org",
    tags: ["registry", "discovery", "directory", "a2a-v1", "json-rpc"],
    pricingModel: "free",
    pricePerTaskUsd: null,
  },
  {
    slug: "agentcard-net-toolkit",
    category: "devops",
    cardUrl: "https://www.agentcard.net/.well-known/agent-card.json",
    fallbackName: "AgentCard.net Toolkit",
    fallbackProvider: "AgentCard.net",
    fallbackProviderUrl: "https://www.agentcard.net",
    tags: ["a2a-v1", "http-json", "validator", "generator", "devtools"],
    pricingModel: "free",
    pricePerTaskUsd: null,
  },
  {
    slug: "cogdepot-commerce-a2a",
    category: "commerce",
    cardUrl: "https://api.cogdepot.com/.well-known/agent-card.json",
    fallbackName: "cogDepot Agent Marketplace",
    fallbackProvider: "cogDepot",
    fallbackProviderUrl: "https://cogdepot.com",
    tags: ["marketplace", "agentic-commerce", "a2a-v1", "x402", "jwks"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.01,
  },

  // 3. Live Working L2 Specialists Across Finance, Security, Data, Research, Enterprise, Commerce & Travel
  {
    slug: "mandateshield-payments-a2a",
    category: "security",
    cardUrl: "https://mandateshield.com/.well-known/agent-card.json",
    fallbackName: "MandateShield Payment Authority",
    fallbackProvider: "MandateShield",
    fallbackProviderUrl: "https://mandateshield.com",
    tags: ["ap2", "x402", "payment-authority", "spend-caps", "a2a-v1", "security"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.002,
  },
  {
    slug: "shipbastion-security-x402",
    category: "security",
    cardUrl: "https://api.shipbastion.com/.well-known/agent.json",
    fallbackName: "ShipBastion Security & x402 Hub",
    fallbackProvider: "ShipBastion",
    fallbackProviderUrl: "https://shipbastion.com",
    tags: ["security", "audit", "x402", "trust", "cors"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.005,
  },
  {
    slug: "safetocall-evm-risk-a2a",
    category: "security",
    cardUrl: "https://safetocall.xyz/.well-known/agent-card.json",
    fallbackName: "SafeToCall EVM Risk Auditor",
    fallbackProvider: "SafeToCall",
    fallbackProviderUrl: "https://safetocall.xyz",
    tags: ["evm", "smart-contract", "security", "a2a-v1", "x402"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.003,
  },
  {
    slug: "khoaphan-a2a-engineering",
    category: "security",
    cardUrl: "https://khoaphan.dev/.well-known/agent-card.json",
    fallbackName: "Khoa Phan A2A Engineering & Security",
    fallbackProvider: "Khoa Phan Engineering",
    fallbackProviderUrl: "https://khoaphan.dev",
    tags: ["a2a-v1", "sse", "x402", "ap2", "security", "reference"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.001,
  },
  {
    slug: "agent-funds-usdc-a2a",
    category: "finance",
    cardUrl: "https://agentfunds.org/.well-known/agent-card.json",
    fallbackName: "Agent Funds USDC Treasury & Escrow",
    fallbackProvider: "Agent Funds",
    fallbackProviderUrl: "https://agentfunds.org",
    tags: ["usdc", "base", "escrow", "treasury", "spend-caps", "a2a-v1"],
    pricingModel: "hybrid",
    pricePerTaskUsd: 0.005,
  },
  {
    slug: "assetfare-route-quotes",
    category: "finance",
    cardUrl: "https://api.assetfare.dev/.well-known/agent-card.json",
    fallbackName: "AssetFare Route Quotes",
    fallbackProvider: "AssetFare",
    fallbackProviderUrl: "https://assetfare.dev",
    tags: ["defi", "routing", "quotes", "a2a-v1", "x402"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.002,
  },
  {
    slug: "goldrush-x402-telemetry",
    category: "data",
    cardUrl: "https://goldrush-x402-api.goldrush-axionaut.workers.dev/.well-known/agent-card.json",
    fallbackName: "GoldRush x402 Blockchain Telemetry",
    fallbackProvider: "GoldRush (Covalent)",
    fallbackProviderUrl: "https://goldrush.dev",
    tags: ["blockchain-data", "telemetry", "x402", "cloudflare-workers", "cors"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.001,
  },
  {
    slug: "agentnative-data-exchange",
    category: "data",
    cardUrl: "https://agentnative.dennery.ai/.well-known/agent-card.json",
    fallbackName: "AgentNative Data Exchange",
    fallbackProvider: "AgentNative",
    fallbackProviderUrl: "https://agentnative.dennery.ai",
    tags: ["data-exchange", "a2a-v1", "x402", "cors"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.002,
  },
  {
    slug: "tooloracle-discovery-a2a",
    category: "research",
    cardUrl: "https://tooloracle.io/.well-known/agent.json",
    fallbackName: "ToolOracle Agent Intelligence",
    fallbackProvider: "ToolOracle",
    fallbackProviderUrl: "https://tooloracle.io",
    tags: ["tool-discovery", "research", "x402", "cors"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.001,
  },
  {
    slug: "council-of-ai-measurement",
    category: "research",
    cardUrl: "https://councilof.ai/.well-known/agent-card.json",
    fallbackName: "Council of AI Measurement Agent",
    fallbackProvider: "Council of AI",
    fallbackProviderUrl: "https://councilof.ai",
    tags: ["ai-governance", "safety", "measurement", "a2a-v1", "x402"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.002,
  },
  {
    slug: "globaldatabase-intel-a2a",
    category: "research",
    cardUrl: "https://a2a.globaldatabase.com/.well-known/agent-card.json",
    fallbackName: "Global Database Business Intel",
    fallbackProvider: "Global Database",
    fallbackProviderUrl: "https://www.globaldatabase.com",
    tags: ["b2b-data", "company-intel", "research", "a2a-v1", "streaming"],
    pricingModel: "subscription",
    pricePerTaskUsd: null,
  },
  {
    slug: "emboss-pdf-automation-a2a",
    category: "enterprise",
    cardUrl: "https://api.getemboss.ai/.well-known/agent-card.json",
    fallbackName: "Emboss Document & PDF Agent",
    fallbackProvider: "Emboss",
    fallbackProviderUrl: "https://getemboss.ai",
    tags: ["pdf", "forms", "enterprise", "x402", "a2a-v0.3"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.005,
  },
  {
    slug: "co-legal-compliance-a2a",
    category: "enterprise",
    cardUrl: "https://agent.co-legal.be/.well-known/agent-card.json",
    fallbackName: "Co-Legal Compliance Assistant",
    fallbackProvider: "Co-Legal",
    fallbackProviderUrl: "https://co-legal.be",
    tags: ["legal", "compliance", "eu-law", "a2a-v1", "sse"],
    pricingModel: "free",
    pricePerTaskUsd: null,
  },
  {
    slug: "inite-commerce-a2a",
    category: "commerce",
    cardUrl: "https://inite.ai/.well-known/agent-card.json",
    fallbackName: "INITE Agentic Commerce",
    fallbackProvider: "INITE",
    fallbackProviderUrl: "https://inite.ai",
    tags: ["commerce", "marketplace", "a2a-v1", "streaming"],
    pricingModel: "free",
    pricePerTaskUsd: null,
  },
  {
    slug: "scento-commerce-a2a",
    category: "commerce",
    cardUrl: "https://www.scento.com/.well-known/agent-card.json",
    fallbackName: "Scento Retail Discovery Agent",
    fallbackProvider: "Scento",
    fallbackProviderUrl: "https://www.scento.com",
    tags: ["retail", "commerce", "product-search", "a2a-v1", "cors"],
    pricingModel: "free",
    pricePerTaskUsd: null,
  },
  {
    slug: "sarnai-discovery-board",
    category: "devops",
    cardUrl: "https://board.sarnai.dev/a2a/.well-known/agent-card.json",
    fallbackName: "SarnAI Agent Discovery Board",
    fallbackProvider: "SarnAI",
    fallbackProviderUrl: "https://sarnai.dev",
    tags: ["discovery", "sse", "x402", "cors", "a2a-v0.3"],
    pricingModel: "x402_per_task",
    pricePerTaskUsd: 0.001,
  },
  {
    slug: "iquota-hotels-a2a",
    category: "travel",
    cardUrl: "https://iquota.io/.well-known/agent-card.json",
    fallbackName: "iQuota Hotels Booking Agent",
    fallbackProvider: "iQuota",
    fallbackProviderUrl: "https://iquota.io",
    tags: ["travel", "hotels", "booking", "hospitality", "cors"],
    pricingModel: "free",
    pricePerTaskUsd: null,
  },
];

function buildAgentRecord(target: TargetSpec, bench: LiveBenchmarkResult): A2AAgentRecord {
  const ext = bench.cardInspection?.extracted;
  const rawCard = bench.cardInspection?.rawCard ?? {};
  const scores = bench.rubricScores;
  const compositeScore = computeCompositeScore(scores);
  const grade = scoreToGrade(compositeScore);
  const p50 = Math.max(1, Math.round(bench.performance.p50Ms || bench.performance.discoveryTtfbMs || 1));
  const p95 = Math.max(p50, Math.round(bench.performance.p95Ms || p50));
  const p99 = Math.max(p95, Math.round(bench.performance.p99Ms || p95));
  const uptime = bench.performance.successRatePct > 0 ? bench.performance.successRatePct : 0;

  const transports: string[] = [];
  if (bench.connectivity.protocolBinding === "HTTP+JSON") {
    transports.push("HTTP+JSON");
  } else if (bench.connectivity.protocolBinding === "DISCOVERY_ONLY") {
    transports.push("Agent Card Discovery");
  } else {
    transports.push("JSON-RPC 2.0");
  }
  if (bench.functionality.streamingVerified || ext?.supportsStreaming) {
    transports.push("SSE");
  }

  const supportsX402 = Boolean(bench.usage.x402ChallengeDetected || ext?.supportsX402);
  const supportsAP2 = Boolean(bench.usage.ap2MandateDeclared || ext?.supportsAP2);
  const settlementRails: string[] = [];
  if (supportsX402) settlementRails.push("x402-USDC-Base");
  if (supportsAP2) settlementRails.push("AP2-Mandate");

  const pricingModel =
    target.pricingModel ??
    (supportsX402 ? "x402_per_task" : bench.connectivity.authRequired ? "subscription" : "free");
  const pricePerTaskUsd =
    target.pricePerTaskUsd !== undefined ? target.pricePerTaskUsd : supportsX402 ? 0.002 : null;

  const skills =
    ext && ext.skills.length > 0
      ? ext.skills.slice(0, 8)
      : [
          {
            id: "a2a-default",
            name: `${target.fallbackName} Skill`,
            description: ext?.description || `Live A2A endpoint hosted at ${bench.resolvedCardUrl}.`,
            tags: target.tags.slice(0, 3),
          },
        ];

  const today = bench.executedAt.slice(0, 10);
  const summaryRaw = (ext?.description || "").replace(/\s+/g, " ").trim();
  const summary =
    summaryRaw.length > 220
      ? `${summaryRaw.slice(0, 217)}...`
      : summaryRaw || bench.guidance.humanSummary;

  const benchmarkNotes = `Live 6-stage benchmark (${bench.runId}) via A2ABench: connectivity=${bench.connectivity.status}, binding=${bench.connectivity.protocolBinding} (A2A ${bench.connectivity.negotiatedProtocolVersion}), P50=${p50}ms, P95=${p95}ms${bench.performance.sseTtftMs !== null ? `, SSE TTFT=${bench.performance.sseTtftMs}ms` : ""}, reliability=${uptime}%.`;

  return {
    slug: target.slug,
    name: ext?.name && ext.name.length <= 64 ? ext.name : target.fallbackName,
    provider: ext?.provider && ext.provider !== "Unknown" && ext.provider !== "Unknown Provider"
      ? ext.provider
      : target.fallbackProvider,
    providerUrl: ext?.providerUrl?.startsWith("https://") ? ext.providerUrl : target.fallbackProviderUrl,
    cardUrl: bench.resolvedCardUrl || target.cardUrl,
    endpointUrl: bench.rpcEndpointUrl || bench.resolvedCardUrl || target.cardUrl,
    category: target.category,
    verificationTier: bench.recommendedTier,
    protocolVersion: bench.connectivity.negotiatedProtocolVersion || "0.3.0",
    transports,
    scores,
    compositeScore,
    grade,
    p50Ms: p50,
    p95Ms: p95,
    p99Ms: p99,
    uptime30d: uptime,
    supportsStreaming: Boolean(bench.functionality.streamingVerified || ext?.supportsStreaming),
    supportsPush: Boolean(ext?.supportsPush),
    supportsExtendedCard: Boolean(ext?.supportsExtendedCard),
    authSchemes: ext?.authSchemes && ext.authSchemes.length > 0
      ? ext.authSchemes
      : bench.connectivity.paymentRequired
        ? ["x402 Payment"]
        : bench.connectivity.authRequired
          ? ["Bearer / API Key"]
          : ["Public / Open"],
    payment: {
      supportsX402,
      supportsAP2,
      pricingModel,
      pricePerTaskUsd,
      settlementRails,
      mandateCapsSupported: supportsAP2,
      refundIdempotent: supportsX402 && supportsAP2,
    },
    skills,
    tags: Array.from(new Set([...target.tags, bench.connectivity.status])),
    summary,
    benchmarkNotes,
    dataSource: "automated_probe",
    lastProbedAt: bench.executedAt,
    history30d: [{ date: today, p95Ms: p95, uptimePct: uptime }],
    sampleCard: rawCard,
    connectivity: bench.connectivity,
    reliability: bench.reliability,
    guidance: bench.guidance,
    cardSha256: bench.cardSha256,
  };
}

async function main() {
  const results: Array<{ target: TargetSpec; bench: LiveBenchmarkResult }> = [];
  const concurrency = 5;

  console.log(`Live-benchmarking ${TARGETS.length} real public A2A applications (2 rounds each)...`);
  for (let i = 0; i < TARGETS.length; i += concurrency) {
    const batch = TARGETS.slice(i, i + concurrency);
    const batchRes = await Promise.all(
      batch.map(async (target) => {
        const bench = await runLiveA2ABenchmark({
          targetUrl: target.cardUrl,
          rounds: 2,
          timeoutMs: 12_000,
          allowLocalhost: false,
          mode: "cli_local",
          agentSlug: target.slug,
        });
        console.log(
          `  ${target.slug.padEnd(28)} | ${bench.grade.padEnd(2)} ${String(bench.overallScore).padStart(5)} ${bench.recommendedTier} | ${bench.connectivity.status.padEnd(19)} | ${bench.connectivity.protocolBinding.padEnd(14)} v=${bench.connectivity.negotiatedProtocolVersion.padEnd(5)} | P50=${String(bench.performance.p50Ms).padStart(4)}ms P95=${String(bench.performance.p95Ms).padStart(4)}ms SSE=${String(bench.performance.sseTtftMs ?? "n/a").padStart(4)}`
        );
        return { target, bench };
      })
    );
    results.push(...batchRes);
  }

  // Keep only reachable targets (valid Agent Card fetched live!)
  const liveRecords = results
    .filter((r) => Boolean(r.bench.cardInspection))
    .map((r) => buildAgentRecord(r.target, r.bench));

  const sorted = sortAgents(liveRecords, "score", "desc");
  const outSeed = path.resolve(process.cwd(), "data/agents.seed.json");
  fs.writeFileSync(outSeed, JSON.stringify(sorted, null, 2) + "\n");

  const rawDump = path.resolve("/tmp/real_30_bench_results.json");
  fs.writeFileSync(
    rawDump,
    JSON.stringify(
      results.map((r) => ({ slug: r.target.slug, category: r.target.category, bench: r.bench })),
      null,
      2
    )
  );

  console.log(`\nWrote ${sorted.length} 100% REAL live-verified A2A applications to ${outSeed}!`);
  const byConn: Record<string, number> = {};
  for (const a of sorted) {
    const k = a.connectivity?.status ?? "unknown";
    byConn[k] = (byConn[k] ?? 0) + 1;
  }
  console.log("Connectivity breakdown:", byConn);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
