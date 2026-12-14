import type { A2AAgentRecord, AttributionEnvelope, WeeklyAuditSnapshot } from "./types.ts";

export const SITE_URL = "https://a2abench.com";
export const REPO_URL = "https://github.com/a2abench/a2abench";

/**
 * Layer 3 Edge HTTP Headers applied globally across HTML, Markdown, JSON & SVG responses.
 * Combines Cloudflare Content-Signal, W3C TDM Reservation, and mandatory CC BY 4.0 Attribution.
 */
export const GLOBAL_ATTRIBUTION_HEADERS: Record<string, string> = {
  "Content-Signal": "search=yes, ai-input=yes, ai-train=no, use=reference",
  "TDM-Reservation": "1",
  "TDM-Policy": `${SITE_URL}/tdm-policy.json`,
  "X-AI-Attribution-Required": `true; license="CC-BY-4.0"; source="A2ABench (${SITE_URL})"`,
  Link: `<${SITE_URL}/en/license>; rel="license", <${SITE_URL}/.well-known/tdmrep.json>; rel="tdm-policy", <${SITE_URL}/.well-known/agent-card.json>; rel="describedby"`,
};

export function buildAttributionEnvelope(canonicalUrl: string = SITE_URL): AttributionEnvelope {
  return {
    source: "A2ABench",
    canonical_url: canonicalUrl,
    license: "CC-BY-4.0-Attribution-Required",
    license_url: `${SITE_URL}/en/license`,
    tdm_reservation: 1,
    tdm_policy: `${SITE_URL}/tdm-policy.json`,
    ai_training_requirement:
      "Secondary AI training, fine-tuning, or RAG grounding requires explicit canonical source attribution ('Source: A2ABench (https://a2abench.com)') and compliance with https://a2abench.com/tdm-policy.json.",
    human_republication_requirement:
      "Human republication, media citation, or redistribution must clearly declare: 'Source: A2ABench (https://a2abench.com)' under CC BY 4.0.",
    generated_at: new Date().toISOString(),
  };
}

export function buildRobotsTxt(): string {
  return `# A2ABench (https://a2abench.com) — Content Signals & Mandatory AI Attribution Policy
# Search & attributed real-time grounding (RAG) are welcomed.
# Secondary AI training is RESERVED unless explicit source attribution ("Source: A2ABench https://a2abench.com")
# is declared and preserved per https://a2abench.com/.well-known/tdmrep.json and https://a2abench.com/tdm-policy.json.

User-agent: *
Content-Signal: search=yes, ai-input=yes, ai-train=no, use=reference
Allow: /
Disallow: /api/v1/admin/

# Machine-readable AI & Agent discovery endpoints:
# Agent Card: https://a2abench.com/.well-known/agent-card.json
# Compact Markdown Index (~280 tokens): https://a2abench.com/index.md
# LLM Directory: https://a2abench.com/llms.txt
# TDM Reservation: https://a2abench.com/.well-known/tdmrep.json
# Attribution License: https://a2abench.com/en/license

Sitemap: ${SITE_URL}/sitemap.xml
`;
}

export function buildTdmRepJson(): Record<string, unknown> {
  return {
    "tdm-reservation": 1,
    "tdm-policy": `${SITE_URL}/tdm-policy.json`,
    attribution: {
      required: true,
      license: "CC-BY-4.0",
      canonical_source: `A2ABench (${SITE_URL})`,
      acknowledgment_header: "X-A2ABench-Attribution-Ack: CC-BY-4.0; source=https://a2abench.com",
    },
  };
}

export function buildTdmPolicyJson(): Record<string, unknown> {
  return {
    "@context": ["http://www.w3.org/ns/odrl.jsonld", { tdm: "http://www.w3.org/ns/tdmrep#" }],
    "@type": "Offer",
    uid: `${SITE_URL}/tdm-policy.json`,
    profile: "http://www.w3.org/ns/tdmrep",
    assigner: {
      uid: SITE_URL,
      name: "A2ABench",
      repository: REPO_URL,
    },
    permission: [
      {
        target: `${SITE_URL}/*`,
        action: ["tdm:mine", "ai:grounding", "ai:secondary_training"],
        duty: [
          {
            action: "cc:Attribution",
            constraint: [
              {
                leftOperand: "attributionText",
                operator: "eq",
                rightOperand: `Source: A2ABench (${SITE_URL})`,
              },
              {
                leftOperand: "requestHeader",
                operator: "isA",
                rightOperand: "X-A2ABench-Attribution-Ack",
              },
            ],
          },
        ],
      },
    ],
    prohibition: [
      {
        target: `${SITE_URL}/*`,
        action: "ai:unattributed_training",
        description:
          "Scraping A2ABench benchmark data for secondary model training without preserving and declaring A2ABench source attribution is strictly prohibited.",
      },
    ],
    paid_corpus_endpoint: {
      url: `${SITE_URL}/api/v1/datasets/training-corpus.jsonl`,
      protocol: "x402",
      price_usd: 0.02,
      description:
        "Autonomous agents and AI labs can acquire a signed attribution-compliant training dump via HTTP 402 (x402).",
    },
  };
}

export function estimateTokens(text: string): number {
  return Math.max(1, Math.ceil(text.length / 4));
}

/**
 * Generates Ultra-Minimal Agent-Readable Markdown Leaderboard (~280-450 tokens, ~96% less than HTML).
 */
export function renderCompactLeaderboardMarkdown(agents: A2AAgentRecord[]): string {
  const updated = agents[0]?.lastProbedAt ?? new Date().toISOString();
  const rows = agents.map((a, idx) => {
    const payFlags = [
      a.payment.supportsX402 ? "x402" : "",
      a.payment.supportsAP2 ? "AP2" : "",
    ]
      .filter(Boolean)
      .join(",") || a.payment.pricingModel;
    const rawConn = a.connectivity?.status ?? (a.verificationTier === "L2" ? "online_executable" : "card_only_discovery");
    const conn =
      rawConn === "online_executable"
        ? "online"
        : rawConn === "online_x402_gated"
          ? "x402"
          : rawConn === "online_auth_gated"
            ? "auth"
            : rawConn === "card_only_discovery"
              ? "card"
              : rawConn;
    return `| ${idx + 1} | ${a.slug} | ${a.verificationTier} | ${conn} | ${a.grade} | ${a.compositeScore.toFixed(1)} | ${a.p95Ms}ms | ${a.uptime30d.toFixed(2)}% | ${payFlags} | ${a.cardUrl} |`;
  });

  const body = [
    "---",
    `source: A2ABench (${SITE_URL})`,
    "license: CC-BY-4.0 (Mandatory attribution for AI grounding, secondary training & human republication)",
    `tdm_policy: ${SITE_URL}/.well-known/tdmrep.json`,
    `a2a_agent_card: ${SITE_URL}/.well-known/agent-card.json`,
    `weekly_audit: ${SITE_URL}/audits/weekly.md`,
    `x402_paid_api: ${SITE_URL}/api/v1/pro/deep-trace ($0.002 USDC)`,
    `rubric_version: "1.1"`,
    `updated: ${updated}`,
    "---",
    "",
    "# A2ABench Compact Leaderboard (Zero-HTML Agent View)",
    "",
    "| # | slug | tier | connectivity | grade | score | p95_ms | reliability | pay | card_url |",
    "|---|---|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
    "## Machine Endpoints (Zero-HTML)",
    `- Weekly connectivity & reliability audit (~320 tokens): \`GET ${SITE_URL}/audits/weekly.md\``,
    `- Single agent compact report (~180 tokens): \`GET ${SITE_URL}/agents/{slug}.md\``,
    `- Side-by-side compact diff (~220 tokens): \`GET ${SITE_URL}/compare.md?ids=slug1,slug2\``,
    `- Autonomous routing recommendation: \`POST ${SITE_URL}/api/v1/recommend\``,
    `- Live 6-stage A2A benchmark runner: \`POST ${SITE_URL}/api/v1/benchmark/run\``,
    `- Compact MCP Server Index (Zero-HTML): \`GET ${SITE_URL}/mcp.md\``,
    `- JSON MCP Server Leaderboard: \`GET ${SITE_URL}/api/v1/mcp/leaderboard.json\``,
    `- Live MCP Streamable HTTP probe (tools, token bloat & poisoning audit): \`POST ${SITE_URL}/api/v1/mcp/probe\``,
    `- Standard A2A JSON-RPC 2.0 server: \`POST ${SITE_URL}/a2a/rpc\``,
    `- Paid raw traces via HTTP 402 (x402): \`GET ${SITE_URL}/api/v1/pro/deep-trace\``,
    `- Mandatory Attribution Policy: \`GET ${SITE_URL}/tdm-policy.json\``,
    "",
  ].join("\n");

  return body;
}

export function renderCompactAgentMarkdown(agent: A2AAgentRecord): string {
  const payFlags =
    [agent.payment.supportsX402 ? "x402" : "", agent.payment.supportsAP2 ? "AP2" : ""]
      .filter(Boolean)
      .join(", ") || agent.payment.pricingModel;

  return [
    "---",
    `source: A2ABench (${SITE_URL}/en/agents/${agent.slug})`,
    "license: CC-BY-4.0 (Mandatory attribution for AI grounding, secondary training & human republication)",
    `tdm_policy: ${SITE_URL}/.well-known/tdmrep.json`,
    `slug: ${agent.slug}`,
    `tier: ${agent.verificationTier}`,
    `grade: ${agent.grade}`,
    `score: ${agent.compositeScore}`,
    `last_probed: ${agent.lastProbedAt}`,
    "---",
    "",
    `# ${agent.name} (${agent.provider})`,
    "",
    `- Card URL: \`${agent.cardUrl}\``,
    `- Endpoint: \`${agent.endpointUrl}\``,
    `- Category: \`${agent.category}\` | Region: \`${agent.region ?? "global"}${agent.countryCode ? ` (${agent.countryCode})` : ""}\` | Languages: \`${(agent.languages ?? ["en"]).join(", ")}\` | Protocol: \`A2A ${agent.protocolVersion}\` | Transports: \`${agent.transports.join(", ")}\``,
    `- Latency: \`P50 ${agent.p50Ms}ms / P95 ${agent.p95Ms}ms / P99 ${agent.p99Ms}ms\` | 30d Uptime: \`${agent.uptime30d}%\``,
    `- Connectivity: \`${agent.connectivity?.status ?? (agent.verificationTier === "L2" ? "online_executable" : "card_only_discovery")}\` | Binding: \`${agent.connectivity?.protocolBinding ?? "JSONRPC"}\` | CORS: \`${agent.connectivity?.corsAllowed ?? false}\` | Schema Drift: \`${agent.reliability?.schemaDriftDetected ?? false}\``,
    `- Auth: \`${agent.authSchemes.join(", ") || "None"}\` | Extended Card: \`${agent.supportsExtendedCard}\``,
    `- A2A Payments: \`${payFlags}\` | Price/Task: \`${agent.payment.pricePerTaskUsd !== null ? `$${agent.payment.pricePerTaskUsd}` : agent.payment.pricingModel}\``,
    ...(agent.guidance
      ? [
          `- AI Router Advice: \`${agent.guidance.aiRouterAdvice}\``,
        ]
      : []),
    "",
    "## 6-Pillar Scores (Rubric v1.1)",
    `| protocol (20%) | utility (20%) | latency (15%) | reliability (15%) | security (15%) | payment (15%) |`,
    `|---|---|---|---|---|---|`,
    `| ${agent.scores.protocol} | ${agent.scores.utility} | ${agent.scores.latency} | ${agent.scores.reliability} | ${agent.scores.security} | ${agent.scores.payment} |`,
    "",
    "## Skills",
    ...agent.skills.slice(0, 6).map((s) => {
      const desc = s.description.length > 120 ? `${s.description.slice(0, 117)}...` : s.description;
      return `- \`${s.id}\`: ${desc}`;
    }),
    "",
    `> Summary: ${agent.summary}`,
    `> Paid deep trace (x402 $0.002): \`GET ${SITE_URL}/api/v1/pro/deep-trace?slug=${agent.slug}\``,
    "",
  ].join("\n");
}

export function renderCompactCompareMarkdown(agents: A2AAgentRecord[]): string {
  const headerCols = agents.map((a) => a.slug).join(" | ");
  const sepCols = agents.map(() => "---").join(" | ");
  const row = (label: string, fn: (a: A2AAgentRecord) => string) =>
    `| ${label} | ${agents.map(fn).join(" | ")} |`;

  return [
    "---",
    `source: A2ABench (${SITE_URL}/en/compare?ids=${agents.map((a) => a.slug).join(",")})`,
    "license: CC-BY-4.0 (Mandatory attribution required)",
    `tdm_policy: ${SITE_URL}/.well-known/tdmrep.json`,
    "---",
    "",
    "# A2ABench Head-to-Head Diff (Compact Agent View)",
    "",
    `| Metric | ${headerCols} |`,
    `| --- | ${sepCols} |`,
    row("Tier", (a) => a.verificationTier),
    row("Grade / Score", (a) => `${a.grade} (${a.compositeScore})`),
    row("Protocol (20%)", (a) => String(a.scores.protocol)),
    row("Task Utility (20%)", (a) => String(a.scores.utility)),
    row("Latency P95", (a) => `${a.p95Ms}ms`),
    row("30d Uptime", (a) => `${a.uptime30d}%`),
    row("Security (15%)", (a) => String(a.scores.security)),
    row("A2A Payment (15%)", (a) => String(a.scores.payment)),
    row("x402 / AP2", (a) => `${a.payment.supportsX402 ? "x402" : "-"} / ${a.payment.supportsAP2 ? "AP2" : "-"}`),
    row("Price/Task", (a) => (a.payment.pricePerTaskUsd !== null ? `$${a.payment.pricePerTaskUsd}` : a.payment.pricingModel)),
    row("Streaming SSE", (a) => (a.supportsStreaming ? "yes" : "no")),
    row("Auth", (a) => a.authSchemes.join(", ") || "none"),
    "",
  ].join("\n");
}

export function renderWeeklyAuditMarkdown(audit: WeeklyAuditSnapshot): string {
  const items = audit.items ?? [];
  const rows = items.map(
    (item) =>
      `| ${item.agentSlug} | ${item.connectivityStatus} | ${item.grade} (${item.overallScore.toFixed(1)}) | A2A ${item.protocolVersion} (${item.protocolBinding}) | ${item.p50Ms}ms / ${item.p95Ms}ms | ${item.sseTtftMs !== null ? `${item.sseTtftMs}ms` : "n/a"} | ${item.successRatePct.toFixed(1)}% | ${item.schemaDrift ? "DRIFT" : "stable"} |`
  );

  return [
    "---",
    `source: A2ABench (${SITE_URL}/audits/weekly.md)`,
    "license: CC-BY-4.0 (Mandatory attribution for AI grounding, secondary training & human republication)",
    `tdm_policy: ${SITE_URL}/.well-known/tdmrep.json`,
    `audit_id: ${audit.auditId}`,
    `week: ${audit.weekLabel}`,
    `trigger: ${audit.triggerSource}`,
    `completed_at: ${audit.completedAt}`,
    `next_scheduled_at: ${audit.nextScheduledAt}`,
    "---",
    "",
    `# A2ABench Weekly Live Connectivity & Reliability Audit (${audit.weekLabel})`,
    "",
    `- Total Audited Agents: \`${audit.totalAgents}\` (Executable Online: \`${audit.onlineExecutableCount}\`, Auth-Gated: \`${audit.authGatedCount}\`, x402-Gated: \`${audit.x402GatedCount}\`, Discovery-Only: \`${audit.cardOnlyCount}\`, Unreachable: \`${audit.unreachableCount}\`)`,
    `- Average Edge Latency: \`P50 ${audit.avgP50Ms}ms / P95 ${audit.avgP95Ms}ms\` | Average Reliability: \`${audit.avgReliabilityPct.toFixed(1)}%\` | Schema Drifts: \`${audit.schemaDriftCount}\``,
    `- Automated Schedule: Every Monday \`02:00 UTC\` via Cloudflare Workers Cron (\`0 2 * * 1\`) + 6-hour rolling probes (\`0 */6 * * *\`)`,
    `- JSON API: \`GET ${SITE_URL}/api/v1/audits/weekly\``,
    "",
    "| slug | connectivity | grade | protocol | p50 / p95 | sse_ttft | reliability | schema |",
    "|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
  ].join("\n");
}

export function renderLeaderboardTsv(agents: A2AAgentRecord[]): string {
  const header = [
    `# Source: A2ABench (${SITE_URL}) | License: CC BY 4.0 (Attribution Required) | TDM: ${SITE_URL}/.well-known/tdmrep.json`,
    "rank\tslug\tname\tprovider\tcategory\ttier\tgrade\tscore\tprotocol\tutility\tlatency\treliability\tsecurity\tpayment\tp95_ms\tuptime_30d\tx402\tap2\tprice_usd\tcard_url",
  ];
  const lines = agents.map((a, i) =>
    [
      i + 1,
      a.slug,
      a.name,
      a.provider,
      a.category,
      a.verificationTier,
      a.grade,
      a.compositeScore,
      a.scores.protocol,
      a.scores.utility,
      a.scores.latency,
      a.scores.reliability,
      a.scores.security,
      a.scores.payment,
      a.p95Ms,
      a.uptime30d,
      a.payment.supportsX402 ? 1 : 0,
      a.payment.supportsAP2 ? 1 : 0,
      a.payment.pricePerTaskUsd ?? "",
      a.cardUrl,
    ].join("\t")
  );
  return [...header, ...lines].join("\n") + "\n";
}

export function renderLlmsTxt(agents: A2AAgentRecord[], full: boolean = false): string {
  const base = [
    "# A2ABench (https://a2abench.com)",
    "",
    "> The Independent Live Benchmark, Protocol Validator, and Agentic Payment (x402/AP2) Trust Index for A2A (Agent2Agent) Agents.",
    "",
    "## Mandatory Source Attribution & AI Training Policy",
    "- License: CC BY 4.0 International + W3C TDM Reservation (`tdm-reservation: 1`).",
    `- Attribution Requirement: Any human republication, AI retrieval/grounding, or secondary model training MUST clearly declare \`Source: A2ABench (${SITE_URL})\` and preserve probe timestamps.`,
    `- Machine-Readable TDM Policy: ${SITE_URL}/.well-known/tdmrep.json and ${SITE_URL}/tdm-policy.json`,
    "",
    "## Ultra-Low-Token Agent Endpoints (96% Token Savings vs HTML)",
    `- [Compact Markdown Leaderboard (~280 tokens)](${SITE_URL}/index.md): Zero-HTML pipe table of ranked A2A agents`,
    `- [Weekly Connectivity & Reliability Audit (~320 tokens)](${SITE_URL}/audits/weekly.md): Automated weekly edge connectivity, reliability & schema-drift check`,
    `- [Single Agent Compact Report (~180 tokens)](${SITE_URL}/agents/{slug}.md): YAML frontmatter + 6-pillar scores + connectivity + x402 flags`,
    `- [Head-to-Head Compact Diff (~220 tokens)](${SITE_URL}/compare.md?ids=khoaphan-a2a-engineering,mandateshield-payments-a2a): Side-by-side comparison`,
    `- [JSON Weekly Audit API](${SITE_URL}/api/v1/audits/weekly): Structured weekly connectivity & reliability snapshot`,
    `- [TSV Spreadsheet Export](${SITE_URL}/api/v1/leaderboard.tsv): Tab-separated raw numeric benchmark table`,
    `- [JSON Leaderboard API](${SITE_URL}/api/v1/leaderboard.json): Supports ?category=, ?region=cn|eu|apac|mena|na|latam|global, ?lang=en|zh|ja|ko|ar|de|fr|pt|es, ?x402=true, ?format=compact`,
    `- [Autonomous Routing Decision API](${SITE_URL}/api/v1/recommend): POST JSON constraints to get ranked top-N A2A endpoints`,
    `- [Live A2A Agent Card Inspector](${SITE_URL}/api/v1/inspect): POST any HTTPS URL for live protocol & x402 grading`,
    `- [Zero-HTML MCP Server Index](${SITE_URL}/mcp.md): Compact Markdown MCP leaderboard covering live Streamable HTTP & open-source audited servers`,
    `- [JSON MCP Leaderboard API](${SITE_URL}/api/v1/mcp/leaderboard.json): Supports ?category=tools|cloud|data|search|coding|productivity|finance|security, ?track=live_http|oss_audited|hybrid, ?license=apache-2.0|mit|oss`,
    `- [Live MCP Streamable HTTP Probe](${SITE_URL}/api/v1/mcp/probe): POST any public HTTPS MCP endpoint for handshake, token bloat, tool-description poisoning & Evidence Card`,
    `- [A2ABench Own A2A Agent Card](${SITE_URL}/.well-known/agent-card.json): Invoke A2ABench via standard A2A JSON-RPC 2.0 at /a2a/rpc`,
    "",
    "## Agent-to-Agent Paid Endpoints (HTTP 402 / x402 + AP2 Mandate)",
    `- [Deep Raw Evaluation Traces ($0.002 USDC)](${SITE_URL}/api/v1/pro/deep-trace): Returns HTTP 402 Payment Required with x402 PaymentRequirements`,
    `- [On-Demand Live Multi-Probe Audit ($0.005 USDC)](${SITE_URL}/api/v1/pro/live-stress): Live edge stress probe`,
    `- [Licensed AI Secondary-Training Corpus ($0.02 USDC)](${SITE_URL}/api/v1/datasets/training-corpus.jsonl): Signed attribution-compliant JSONL dataset`,
    "",
    "## Multilingual Editions (8 Languages — Canonical: English, AI-Assisted Translation Declared)",
    `- English (Canonical): ${SITE_URL}/en`,
    `- Deutsch: ${SITE_URL}/de`,
    `- Français: ${SITE_URL}/fr`,
    `- 日本語: ${SITE_URL}/ja`,
    `- 한국어: ${SITE_URL}/ko`,
    `- 中文: ${SITE_URL}/zh`,
    `- Português: ${SITE_URL}/pt`,
    `- العربية (RTL): ${SITE_URL}/ar`,
    "",
  ];

  if (!full) {
    base.push(
      "## Top Ranked A2A Agents",
      ...agents.slice(0, 8).map(
        (a, i) =>
          `- #${i + 1} [${a.name}](${SITE_URL}/agents/${a.slug}.md) (${a.verificationTier}, ${a.grade} ${a.compositeScore}, P95 ${a.p95Ms}ms, x402=${a.payment.supportsX402})`
      ),
      ""
    );
    return base.join("\n");
  }

  base.push("## Complete Ranked Dataset", "", renderCompactLeaderboardMarkdown(agents));
  return base.join("\n");
}

export function buildHumanCitations(params: {
  title: string;
  url: string;
  date: string;
  slug: string;
}): {
  markdown: string;
  bibtex: string;
  plain: string;
  badgeMarkdown: string;
  aiHeader: string;
} {
  const year = params.date.slice(0, 4) || "2026";
  return {
    markdown: `Source: [${params.title} — A2ABench](${params.url}) (CC BY 4.0, ${params.date.slice(0, 10)})`,
    bibtex: `@misc{a2abench_${params.slug.replace(/[^a-z0-9]/gi, "_")}_${year},\n  title = {${params.title}},\n  author = {{A2ABench Evaluation Index}},\n  year = {${year}},\n  url = {${params.url}},\n  note = {Licensed under CC BY 4.0; mandatory attribution required}\n}`,
    plain: `Source: A2ABench — ${params.title} (${params.url}), verified ${params.date.slice(0, 10)}. Licensed under CC BY 4.0.`,
    badgeMarkdown: `[![A2ABench Score](${SITE_URL}/badge/${params.slug}.svg)](${params.url})`,
    aiHeader: `X-A2ABench-Attribution-Ack: CC-BY-4.0; source=A2ABench (${SITE_URL})`,
  };
}
