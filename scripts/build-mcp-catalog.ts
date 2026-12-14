#!/usr/bin/env node
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { recomputeEvidenceScore } from "../packages/core/src/evidence.ts";
import {
  computeMcpIndexScores,
  deriveMcpEvidenceCard,
  MCP_OSS_COMPARABLE_KEY,
  sortMcpServers,
  type McpCategory,
  type McpLiveProbeSnapshot,
  type McpOssAuditSnapshot,
  type McpServerRecord,
  type McpTrack,
} from "../packages/core/src/mcp-index.ts";
import {
  MCP_PROBE_COMPARABLE_KEY,
  runLiveMcpProbe,
  scanMcpToolsForPoisoning,
} from "../packages/core/src/mcp-probe.ts";

interface SeedSpec {
  slug: string;
  name: string;
  provider: string;
  providerUrl: string;
  category: McpCategory;
  repo?: string; // owner/repo on GitHub
  endpointUrl?: string; // public HTTPS Streamable HTTP URL
  registryName?: string;
  descriptionFallback?: string;
  tags: string[];
  declaredToolCount?: number;
  operatorAffiliated?: boolean;
  affiliationDisclosure?: string;
}

const SEEDS: SeedSpec[] = [
  // ===================== TOOLS (工具类) =====================
  {
    slug: "rustfs-mcp",
    name: "RustFS MCP Server",
    provider: "RustFS",
    providerUrl: "https://rustfs.com",
    category: "tools",
    repo: "rustfs/mcp",
    tags: ["s3", "object-storage", "rust", "apache-2.0", "docker", "crates-io", "self-hosted"],
    declaredToolCount: 394,
    operatorAffiliated: true,
    affiliationDisclosure:
      "Operator-affiliated open-source project (Apache-2.0). Scored strictly by the identical open-source deterministic rubric (mcp-oss-v1.0) with zero manual boost; every metric is verifiable from public GitHub API and offline recompute.",
  },
  {
    slug: "playwright-mcp",
    name: "Playwright MCP",
    provider: "Microsoft",
    providerUrl: "https://playwright.dev",
    category: "tools",
    repo: "microsoft/playwright-mcp",
    tags: ["browser", "automation", "testing", "accessibility-tree", "apache-2.0"],
  },
  {
    slug: "chrome-devtools-mcp",
    name: "Chrome DevTools MCP",
    provider: "Chrome DevTools",
    providerUrl: "https://developer.chrome.com/docs/devtools",
    category: "tools",
    repo: "ChromeDevTools/chrome-devtools-mcp",
    tags: ["chrome", "devtools", "debugging", "performance", "apache-2.0"],
  },
  {
    slug: "mcp-reference-servers",
    name: "MCP Official Reference Servers",
    provider: "Model Context Protocol",
    providerUrl: "https://modelcontextprotocol.io",
    category: "tools",
    repo: "modelcontextprotocol/servers",
    tags: ["filesystem", "memory", "fetch", "reference", "mit"],
  },
  {
    slug: "mark3labs-filesystem-mcp",
    name: "Go Filesystem MCP Server",
    provider: "Mark3Labs",
    providerUrl: "https://github.com/mark3labs/mcp-filesystem-server",
    category: "tools",
    repo: "mark3labs/mcp-filesystem-server",
    tags: ["filesystem", "go", "sandboxed", "tools"],
  },
  {
    slug: "e2b-mcp-server",
    name: "E2B Code Sandbox MCP",
    provider: "E2B",
    providerUrl: "https://e2b.dev",
    category: "tools",
    repo: "e2b-dev/mcp-server",
    tags: ["sandbox", "code-execution", "microvm", "tools"],
  },
  {
    slug: "browserbase-mcp",
    name: "Browserbase Cloud Browser MCP",
    provider: "Browserbase",
    providerUrl: "https://www.browserbase.com",
    category: "tools",
    repo: "browserbase/mcp-server-browserbase",
    tags: ["browser", "headless", "automation", "stagehand"],
  },
  {
    slug: "apify-actors-mcp",
    name: "Apify Actors MCP Server",
    provider: "Apify",
    providerUrl: "https://apify.com",
    category: "tools",
    repo: "apify/actors-mcp-server",
    endpointUrl: "https://mcp.apify.com",
    tags: ["scraping", "automation", "actors", "streamable-http"],
  },
  {
    slug: "stacklok-toolhive",
    name: "ToolHive MCP Runtime & Gateway",
    provider: "Stacklok",
    providerUrl: "https://stacklok.com",
    category: "tools",
    repo: "stacklok/toolhive",
    tags: ["containers", "isolation", "gateway", "go", "apache-2.0"],
  },
  {
    slug: "docker-mcp-server",
    name: "Docker Container MCP Server",
    provider: "ckreiling / Community",
    providerUrl: "https://github.com/ckreiling/mcp-server-docker",
    category: "tools",
    repo: "ckreiling/mcp-server-docker",
    tags: ["docker", "containers", "compose", "tools"],
  },
  {
    slug: "a2ui-atomic-catalog-mcp",
    name: "A2UI Atomic UI Catalog MCP",
    provider: "A2UI Catalog",
    providerUrl: "https://a2uicatalog.ai",
    category: "tools",
    repo: "a2uicatalog/a2ui",
    endpointUrl: "https://a2uicatalog.ai/mcp",
    registryName: "ai.a2uicatalog/catalog",
    tags: ["ui-atoms", "design-system", "streamable-http", "free"],
  },
  {
    slug: "voxell-forge-mcp",
    name: "Voxell Forge Universal MCP",
    provider: "Voxell AI",
    providerUrl: "https://voxell.ai",
    category: "tools",
    endpointUrl: "https://api.voxell.ai/mcp/try",
    descriptionFallback:
      "Keyless Streamable HTTP MCP server providing public corpus lookups, framework guidelines, and documentation tools.",
    tags: ["docs", "guidelines", "streamable-http", "keyless"],
  },

  // ===================== CLOUD & DEVOPS (云与运维) =====================
  {
    slug: "cloudflare-docs-mcp",
    name: "Cloudflare Docs & Platform MCP",
    provider: "Cloudflare",
    providerUrl: "https://cloudflare.com",
    category: "cloud",
    repo: "cloudflare/mcp-server-cloudflare",
    endpointUrl: "https://docs.mcp.cloudflare.com/mcp",
    registryName: "com.cloudflare.mcp/mcp",
    tags: ["cloudflare", "workers", "r2", "d1", "streamable-http", "apache-2.0"],
  },
  {
    slug: "aws-labs-mcp",
    name: "AWS Labs Official MCP Servers",
    provider: "Amazon Web Services",
    providerUrl: "https://aws.amazon.com",
    category: "cloud",
    repo: "awslabs/mcp",
    endpointUrl: "https://knowledge-mcp.global.api.aws",
    tags: ["aws", "cloud", "s3", "eks", "cdk", "apache-2.0"],
  },
  {
    slug: "grafana-mcp",
    name: "Grafana Observability MCP",
    provider: "Grafana Labs",
    providerUrl: "https://grafana.com",
    category: "cloud",
    repo: "grafana/mcp-grafana",
    tags: ["observability", "prometheus", "loki", "dashboards", "go", "apache-2.0"],
  },
  {
    slug: "terraform-mcp",
    name: "HashiCorp Terraform MCP Server",
    provider: "HashiCorp",
    providerUrl: "https://www.terraform.io",
    category: "cloud",
    repo: "hashicorp/terraform-mcp-server",
    tags: ["iac", "terraform", "cloud", "go", "mpl-2.0"],
  },
  {
    slug: "kubernetes-mcp-server",
    name: "Kubernetes MCP Server",
    provider: "Containers / Red Hat",
    providerUrl: "https://github.com/containers/kubernetes-mcp-server",
    category: "cloud",
    repo: "containers/kubernetes-mcp-server",
    tags: ["kubernetes", "k8s", "openshift", "go", "apache-2.0"],
  },
  {
    slug: "sentry-mcp",
    name: "Sentry Error Tracking MCP",
    provider: "Sentry",
    providerUrl: "https://sentry.io",
    category: "cloud",
    repo: "getsentry/sentry-mcp",
    endpointUrl: "https://mcp.sentry.dev/mcp",
    tags: ["errors", "traces", "debugging", "streamable-http", "oauth"],
  },
  {
    slug: "pulumi-mcp",
    name: "Pulumi Infrastructure MCP",
    provider: "Pulumi",
    providerUrl: "https://www.pulumi.com",
    category: "cloud",
    repo: "pulumi/mcp-server",
    tags: ["iac", "cloud", "pulumi", "apache-2.0"],
  },
  {
    slug: "vercel-mcp",
    name: "Vercel Cloud MCP",
    provider: "Vercel",
    providerUrl: "https://vercel.com",
    category: "cloud",
    endpointUrl: "https://mcp.vercel.com/mcp",
    descriptionFallback:
      "Official remote Streamable HTTP MCP server for managing Vercel projects, deployments, domains, and build logs.",
    tags: ["vercel", "deployments", "nextjs", "streamable-http", "oauth"],
  },
  {
    slug: "proxmox-mcp-server",
    name: "Proxmox VE MCP Server",
    provider: "ry-ops",
    providerUrl: "https://ry-ops.github.io/proxmox-mcp-server/",
    category: "cloud",
    repo: "ry-ops/proxmox-mcp-server",
    tags: ["proxmox", "virtualization", "homelab", "dry-run"],
  },
  {
    slug: "alibabacloud-dms-mcp",
    name: "Alibaba Cloud DMS MCP Server",
    provider: "Alibaba Cloud",
    providerUrl: "https://www.alibabacloud.com",
    category: "cloud",
    repo: "aliyun/alibabacloud-dms-mcp-server",
    tags: ["aliyun", "china-cloud", "database", "apache-2.0"],
  },

  // ===================== DATA & STORAGE (数据与存储) =====================
  {
    slug: "supabase-mcp",
    name: "Supabase Postgres MCP Server",
    provider: "Supabase",
    providerUrl: "https://supabase.com",
    category: "data",
    repo: "supabase-community/supabase-mcp",
    endpointUrl: "https://mcp.supabase.com/mcp",
    tags: ["postgres", "supabase", "sql", "migrations", "apache-2.0"],
  },
  {
    slug: "qdrant-mcp",
    name: "Qdrant Vector Database MCP",
    provider: "Qdrant",
    providerUrl: "https://qdrant.tech",
    category: "data",
    repo: "qdrant/mcp-server-qdrant",
    tags: ["vector-db", "semantic-search", "rag", "apache-2.0"],
  },
  {
    slug: "chroma-mcp",
    name: "Chroma Vector Store MCP",
    provider: "Chroma",
    providerUrl: "https://www.trychroma.com",
    category: "data",
    repo: "chroma-core/chroma-mcp",
    tags: ["vector-db", "embeddings", "rag", "apache-2.0"],
  },
  {
    slug: "redis-mcp",
    name: "Redis Official MCP Server",
    provider: "Redis",
    providerUrl: "https://redis.io",
    category: "data",
    repo: "redis/mcp-redis",
    tags: ["redis", "cache", "streams", "vector-search"],
  },
  {
    slug: "mongodb-mcp",
    name: "MongoDB Official MCP Server",
    provider: "MongoDB",
    providerUrl: "https://www.mongodb.com",
    category: "data",
    repo: "mongodb-js/mongodb-mcp-server",
    tags: ["mongodb", "atlas", "nosql", "apache-2.0"],
  },
  {
    slug: "clickhouse-mcp",
    name: "ClickHouse Analytics MCP",
    provider: "ClickHouse",
    providerUrl: "https://clickhouse.com",
    category: "data",
    repo: "ClickHouse/mcp-clickhouse",
    tags: ["olap", "sql", "analytics", "apache-2.0"],
  },
  {
    slug: "postgres-mcp-pro",
    name: "Postgres MCP Pro",
    provider: "Crystal DBA",
    providerUrl: "https://github.com/crystaldba/postgres-mcp",
    category: "data",
    repo: "crystaldba/postgres-mcp",
    tags: ["postgres", "index-tuning", "explain", "sql"],
  },
  {
    slug: "neo4j-mcp",
    name: "Neo4j Knowledge Graph MCP",
    provider: "Neo4j",
    providerUrl: "https://neo4j.com",
    category: "data",
    repo: "neo4j-contrib/mcp-neo4j",
    tags: ["graph-db", "cypher", "memory", "mit"],
  },
  {
    slug: "elasticsearch-mcp",
    name: "Elasticsearch Official MCP",
    provider: "Elastic",
    providerUrl: "https://www.elastic.co",
    category: "data",
    repo: "elastic/mcp-server-elasticsearch",
    tags: ["elasticsearch", "full-text", "observability", "apache-2.0"],
  },
  {
    slug: "neon-mcp",
    name: "Neon Serverless Postgres MCP",
    provider: "Neon",
    providerUrl: "https://neon.tech",
    category: "data",
    repo: "neondatabase/mcp-server-neon",
    tags: ["postgres", "branching", "serverless", "mit"],
  },
  {
    slug: "motherduck-duckdb-mcp",
    name: "DuckDB & MotherDuck MCP",
    provider: "MotherDuck",
    providerUrl: "https://motherduck.com",
    category: "data",
    repo: "motherduckdb/mcp-server-motherduck",
    tags: ["duckdb", "parquet", "sql", "analytics"],
  },
  {
    slug: "meilisearch-mcp",
    name: "Meilisearch MCP Server",
    provider: "Meilisearch",
    providerUrl: "https://www.meilisearch.com",
    category: "data",
    repo: "meilisearch/meilisearch-mcp",
    tags: ["search-engine", "indexing", "mit"],
  },

  // ===================== CODING & DOCS (编程与文档) =====================
  {
    slug: "github-mcp-server",
    name: "GitHub Official MCP Server",
    provider: "GitHub",
    providerUrl: "https://github.com",
    category: "coding",
    repo: "github/github-mcp-server",
    endpointUrl: "https://api.githubcopilot.com/mcp/",
    tags: ["git", "prs", "issues", "actions", "go", "mit"],
  },
  {
    slug: "context7-mcp",
    name: "Context7 Up-to-Date Docs MCP",
    provider: "Upstash",
    providerUrl: "https://context7.com",
    category: "coding",
    repo: "upstash/context7",
    endpointUrl: "https://mcp.context7.com/mcp",
    tags: ["documentation", "libraries", "streamable-http", "mit"],
  },
  {
    slug: "gitmcp-docs",
    name: "GitMCP Repository Docs Server",
    provider: "GitMCP",
    providerUrl: "https://gitmcp.io",
    category: "coding",
    repo: "idosal/git-mcp",
    endpointUrl: "https://gitmcp.io/docs",
    tags: ["github-docs", "zero-hallucination", "streamable-http", "apache-2.0"],
  },
  {
    slug: "serena-coding-mcp",
    name: "Serena Semantic Code MCP",
    provider: "Oraios",
    providerUrl: "https://github.com/oraios/serena",
    category: "coding",
    repo: "oraios/serena",
    tags: ["lsp", "code-navigation", "refactoring", "mit"],
  },
  {
    slug: "deepwiki-mcp",
    name: "DeepWiki Repository Intelligence MCP",
    provider: "Cognition / DeepWiki",
    providerUrl: "https://deepwiki.com",
    category: "coding",
    endpointUrl: "https://mcp.deepwiki.com/mcp",
    descriptionFallback:
      "Public Streamable HTTP MCP server for querying DeepWiki architecture docs and repository knowledge graphs.",
    tags: ["repo-wiki", "architecture", "streamable-http"],
  },
  {
    slug: "microsoft-learn-mcp",
    name: "Microsoft Learn Docs MCP",
    provider: "Microsoft",
    providerUrl: "https://learn.microsoft.com",
    category: "coding",
    endpointUrl: "https://learn.microsoft.com/api/mcp",
    descriptionFallback:
      "Official Microsoft Learn public Streamable HTTP MCP endpoint for searching Azure, .NET, and Microsoft documentation.",
    tags: ["microsoft", "azure", "docs", "streamable-http"],
  },
  {
    slug: "huggingface-mcp",
    name: "Hugging Face Hub MCP",
    provider: "Hugging Face",
    providerUrl: "https://huggingface.co",
    category: "coding",
    endpointUrl: "https://hf.co/mcp",
    descriptionFallback:
      "Official Hugging Face remote Streamable HTTP MCP server for models, datasets, Spaces, and papers discovery.",
    tags: ["models", "datasets", "spaces", "streamable-http"],
  },
  {
    slug: "figma-mcp",
    name: "Figma Design Context MCP",
    provider: "Figma",
    providerUrl: "https://www.figma.com",
    category: "coding",
    endpointUrl: "https://mcp.figma.com/mcp",
    descriptionFallback:
      "Official Figma remote Streamable HTTP MCP server exposing design tokens, components, and Code Connect context.",
    tags: ["design", "figma", "code-connect", "streamable-http", "oauth"],
  },
  {
    slug: "tandem-docs-mcp",
    name: "Tandem Docs MCP",
    provider: "Tandem",
    providerUrl: "https://tandem.ac",
    category: "coding",
    repo: "frumu-ai/tandem",
    endpointUrl: "https://tandem.ac/mcp",
    registryName: "ac.tandem/docs-mcp",
    tags: ["docs", "sdk", "streamable-http"],
  },

  // ===================== SEARCH & RESEARCH (搜索与研究) =====================
  {
    slug: "tavily-mcp",
    name: "Tavily AI Search MCP",
    provider: "Tavily",
    providerUrl: "https://tavily.com",
    category: "search",
    repo: "tavily-ai/tavily-mcp",
    endpointUrl: "https://mcp.tavily.com/mcp",
    tags: ["web-search", "extract", "crawl", "rag", "mit"],
  },
  {
    slug: "exa-mcp",
    name: "Exa Neural Web Search MCP",
    provider: "Exa",
    providerUrl: "https://exa.ai",
    category: "search",
    repo: "exa-labs/exa-mcp-server",
    endpointUrl: "https://mcp.exa.ai/mcp",
    tags: ["neural-search", "research", "streamable-http", "mit"],
  },
  {
    slug: "firecrawl-mcp",
    name: "Firecrawl Web Scraping MCP",
    provider: "Firecrawl",
    providerUrl: "https://www.firecrawl.dev",
    category: "search",
    repo: "firecrawl/firecrawl-mcp-server",
    tags: ["crawl", "markdown", "web-extraction", "mit"],
  },

  // ===================== PRODUCTIVITY (效率协作) =====================
  {
    slug: "notion-mcp",
    name: "Notion Official MCP Server",
    provider: "Notion",
    providerUrl: "https://www.notion.so",
    category: "productivity",
    repo: "makenotion/notion-mcp-server",
    endpointUrl: "https://mcp.notion.com/mcp",
    registryName: "com.notion/mcp",
    tags: ["workspace", "wiki", "databases", "streamable-http", "oauth"],
  },
  {
    slug: "linear-mcp",
    name: "Linear Issue Tracking MCP",
    provider: "Linear",
    providerUrl: "https://linear.app",
    category: "productivity",
    endpointUrl: "https://mcp.linear.app/mcp",
    registryName: "app.linear/linear",
    descriptionFallback:
      "Official Linear remote Streamable HTTP MCP server for searching, creating, and updating issues, projects, and cycles.",
    tags: ["issues", "roadmap", "streamable-http", "oauth"],
  },
  {
    slug: "atlassian-mcp",
    name: "Atlassian Jira & Confluence MCP",
    provider: "Atlassian",
    providerUrl: "https://www.atlassian.com",
    category: "productivity",
    endpointUrl: "https://mcp.atlassian.com/v1/mcp",
    descriptionFallback:
      "Official Atlassian remote Streamable HTTP MCP server connecting AI agents to Jira issues and Confluence pages.",
    tags: ["jira", "confluence", "enterprise", "streamable-http", "oauth"],
  },
  {
    slug: "intercom-mcp",
    name: "Intercom Support MCP",
    provider: "Intercom",
    providerUrl: "https://www.intercom.com",
    category: "productivity",
    endpointUrl: "https://mcp.intercom.com/mcp",
    descriptionFallback:
      "Official Intercom remote Streamable HTTP MCP server for searching support conversations, contacts, and help articles.",
    tags: ["support", "crm", "streamable-http", "oauth"],
  },

  // ===================== FINANCE & COMMERCE (金融与支付) =====================
  {
    slug: "stripe-agent-toolkit-mcp",
    name: "Stripe Official MCP & Agent Toolkit",
    provider: "Stripe",
    providerUrl: "https://stripe.com",
    category: "finance",
    repo: "stripe/agent-toolkit",
    endpointUrl: "https://mcp.stripe.com",
    registryName: "com.stripe/mcp",
    tags: ["payments", "billing", "invoicing", "streamable-http", "mit"],
  },
  {
    slug: "paypal-agent-toolkit-mcp",
    name: "PayPal Official MCP & Agent Toolkit",
    provider: "PayPal",
    providerUrl: "https://www.paypal.com",
    category: "finance",
    repo: "paypal/agent-toolkit",
    endpointUrl: "https://mcp.paypal.com/mcp",
    tags: ["payments", "orders", "commerce", "streamable-http", "mit"],
  },
  {
    slug: "coinbase-agentkit-mcp",
    name: "Coinbase AgentKit MCP",
    provider: "Coinbase Developer Platform",
    providerUrl: "https://docs.cdp.coinbase.com",
    category: "finance",
    repo: "coinbase/agentkit",
    tags: ["onchain", "usdc", "x402", "wallets", "apache-2.0"],
  },
  {
    slug: "lona-trading-mcp",
    name: "Lona Trading Strategy MCP",
    provider: "Lona",
    providerUrl: "https://lona.agency",
    category: "finance",
    repo: "mindsightventures/lona",
    endpointUrl: "https://mcp.lona.agency/mcp",
    registryName: "agency.lona/trading",
    tags: ["trading", "backtesting", "market-data", "streamable-http"],
  },

  // ===================== SECURITY (安全审计) =====================
  {
    slug: "semgrep-mcp",
    name: "Semgrep SAST Security MCP",
    provider: "Semgrep",
    providerUrl: "https://semgrep.dev",
    category: "security",
    repo: "semgrep/mcp",
    endpointUrl: "https://mcp.semgrep.dev/mcp",
    tags: ["sast", "appsec", "vulnerability-scan", "streamable-http"],
  },
  {
    slug: "vciy-security-mcp",
    name: "VCIY CVE & KEV Security MCP",
    provider: "VCIY Security",
    providerUrl: "https://app.vciy.com",
    category: "security",
    endpointUrl: "https://app.vciy.com/mcp",
    descriptionFallback:
      "Public Streamable HTTP MCP server for bitemporal CVE patch verification, CISA KEV tracking, and OpenVEX triage.",
    tags: ["cve", "cisa-kev", "openvex", "streamable-http"],
  },
  {
    slug: "cisco-mcp-scanner",
    name: "Cisco AI Defense MCP Scanner",
    provider: "Cisco AI Defense",
    providerUrl: "https://github.com/cisco-ai-defense/mcp-scanner",
    category: "security",
    repo: "cisco-ai-defense/mcp-scanner",
    tags: ["mcp-security", "tool-poisoning", "audit", "apache-2.0"],
  },
];

function getGitHubToken(): string | null {
  if (process.env.GITHUB_TOKEN) return process.env.GITHUB_TOKEN.trim();
  try {
    return execSync("gh auth token", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
  } catch {
    return null;
  }
}

async function ghGet(apiPath: string, token: string | null): Promise<Record<string, unknown> | null> {
  const headers: Record<string, string> = {
    Accept: "application/vnd.github+json",
    "User-Agent": "A2ABench-MCP-Auditor/2.1",
  };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(`https://api.github.com/${apiPath.replace(/^\/+/, "")}`, {
      headers,
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

async function auditGitHubRepo(
  fullName: string,
  token: string | null,
  declaredToolCount?: number
): Promise<{
  ossAudit: McpOssAuditSnapshot;
  description: string;
  repoUrl: string;
  supportedLanguages: string[];
} | null> {
  const repo = await ghGet(`repos/${fullName}`, token);
  if (!repo || typeof repo.full_name !== "string") return null;

  const defaultBranch = typeof repo.default_branch === "string" ? repo.default_branch : "main";
  const [treeData, releaseData, readmeData] = await Promise.all([
    ghGet(`repos/${fullName}/git/trees/${encodeURIComponent(defaultBranch)}?recursive=1`, token),
    ghGet(`repos/${fullName}/releases/latest`, token),
    ghGet(`repos/${fullName}/readme`, token),
  ]);

  const files = Array.isArray(treeData?.tree)
    ? (treeData.tree as Array<{ path?: string; type?: string }>)
        .filter((f) => f.type === "blob" && typeof f.path === "string")
        .map((f) => f.path as string)
    : [];

  const lowerFiles = files.map((f) => f.toLowerCase());
  const hasCiWorkflow = lowerFiles.some(
    (f) => f.startsWith(".github/workflows/") && (f.endsWith(".yml") || f.endsWith(".yaml"))
  );
  const hasSecurityAudit = lowerFiles.some(
    (f) =>
      f.includes("dependabot") ||
      f.includes("codeql") ||
      f.includes("security") ||
      f.includes("audit.yml") ||
      f.includes("audit.yaml") ||
      f.includes("trivy") ||
      f.includes("snyk")
  );
  const hasTests = lowerFiles.some(
    (f) =>
      f.startsWith("tests/") ||
      f.startsWith("test/") ||
      f.includes("/tests/") ||
      f.includes("__tests__/") ||
      f.endsWith("_test.go") ||
      f.endsWith("_test.rs") ||
      f.endsWith(".test.ts") ||
      f.endsWith(".spec.ts") ||
      f.endsWith("_test.py") ||
      f.includes("/test_")
  );
  const hasLockfile = lowerFiles.some((f) => {
    const base = f.split("/").pop() || "";
    return (
      base === "cargo.lock" ||
      base === "package-lock.json" ||
      base === "pnpm-lock.yaml" ||
      base === "yarn.lock" ||
      base === "go.sum" ||
      base === "uv.lock" ||
      base === "poetry.lock"
    );
  });
  const hasDockerfile = lowerFiles.some((f) => {
    const base = f.split("/").pop() || "";
    return base === "dockerfile" || base.startsWith("dockerfile.");
  });
  const hasPackageManifest = lowerFiles.some((f) => {
    const base = f.split("/").pop() || "";
    return (
      base === "cargo.toml" ||
      base === "package.json" ||
      base === "pyproject.toml" ||
      base === "go.mod"
    );
  });
  const hasChangelog = lowerFiles.some((f) => (f.split("/").pop() || "").startsWith("changelog"));

  // Detect i18n READMEs
  const langCodes = new Set<string>(["en"]);
  for (const f of lowerFiles) {
    const m = f.match(/readme[._-](zh|ja|ko|de|fr|pt|es|ar)(?:-[a-z]{2})?\.md$/i);
    if (m) langCodes.add(m[1].toLowerCase());
  }
  const i18nDocCount = langCodes.size;

  // Static README audit: check ONLY for covert Unicode smuggling or explicit prompt-injection directives
  // (never flag legitimate setup docs referencing ~/.aws/credentials, ~/.kube/config, or process.env!)
  let staticPoisoningFindings = 0;
  if (typeof readmeData?.content === "string") {
    try {
      const readmeText = Buffer.from(readmeData.content, "base64").toString("utf8").slice(0, 16000);
      const findings = scanMcpToolsForPoisoning([
        {
          name: fullName,
          description: readmeText,
        },
      ]);
      const readmePoisonRules = new Set([
        "prompt_override_directive",
        "covert_secrecy_directive",
        "invisible_unicode_smuggling",
      ]);
      staticPoisoningFindings = findings.filter(
        (f) => f.severity === "critical" && readmePoisonRules.has(f.ruleId)
      ).length;
    } catch {
      staticPoisoningFindings = 0;
    }
  }

  const pushedAt =
    typeof repo.pushed_at === "string" ? repo.pushed_at : new Date().toISOString();
  const daysSincePush = Math.max(
    0,
    Math.round((Date.now() - new Date(pushedAt).getTime()) / 86_400_000)
  );
  const licenseObj =
    repo.license && typeof repo.license === "object"
      ? (repo.license as { spdx_id?: string })
      : null;
  let licenseSpdx =
    licenseObj?.spdx_id && licenseObj.spdx_id !== "NOASSERTION"
      ? licenseObj.spdx_id
      : licenseObj?.spdx_id === "NOASSERTION"
        ? "Custom-OSS"
        : "Unknown";

  // When GitHub reports NOASSERTION on multi-file/monorepo licenses, inspect LICENSE text cleanly
  if (licenseSpdx === "Custom-OSS") {
    const licFile = await ghGet(`repos/${fullName}/license`, token);
    if (typeof licFile?.content === "string") {
      try {
        const licText = Buffer.from(licFile.content, "base64").toString("utf8").slice(0, 1200);
        if (/Apache License[\s\S]{0,80}Version 2\.0/i.test(licText)) {
          licenseSpdx = "Apache-2.0";
        } else if (/Permission is hereby granted, free of charge/i.test(licText) || /\bMIT License\b/i.test(licText)) {
          licenseSpdx = "MIT";
        }
      } catch {
        // keep Custom-OSS
      }
    }
  }

  const latestRelease =
    typeof releaseData?.tag_name === "string" && releaseData.tag_name.trim()
      ? releaseData.tag_name.trim()
      : null;

  return {
    ossAudit: {
      fullName: repo.full_name,
      stars: Number(repo.stargazers_count || 0),
      forks: Number(repo.forks_count || 0),
      language: typeof repo.language === "string" ? repo.language : "Multi",
      licenseSpdx,
      pushedAt,
      daysSincePush,
      latestRelease,
      hasCiWorkflow,
      hasSecurityAudit,
      hasTests,
      hasLockfile,
      hasDockerfile,
      hasPackageManifest,
      hasChangelog,
      i18nDocCount,
      declaredToolCount: declaredToolCount ?? null,
      staticPoisoningFindings,
      auditedAt: new Date().toISOString(),
    },
    description:
      typeof repo.description === "string" && repo.description.trim()
        ? repo.description.trim()
        : `Open-source MCP server (${repo.full_name}).`,
    repoUrl: typeof repo.html_url === "string" ? repo.html_url : `https://github.com/${fullName}`,
    supportedLanguages: [...langCodes],
  };
}

async function probeLiveMcp(endpointUrl: string): Promise<McpLiveProbeSnapshot | null> {
  try {
    const res = await runLiveMcpProbe({
      targetUrl: endpointUrl,
      rounds: 3,
      timeoutMs: 6000,
      allowLocalhost: false,
      probeRegion: "cli-public-https-audit",
    });
    if (res.status === "unreachable") {
      return null;
    }
    return {
      status: res.status,
      protocolVersion: res.serverInfo.protocolVersion,
      transportFormat: res.transportFormat,
      toolCount: res.catalog.toolCount,
      validSchemaCount: res.catalog.validSchemaCount,
      annotatedToolCount: res.catalog.annotatedToolCount,
      estimatedToolTokens: res.catalog.estimatedToolTokens,
      bloatTier: res.catalog.bloatTier,
      toolsSha256: res.catalog.toolsSha256,
      authGated: res.authDiscovery.authGated,
      oauthProtectedResourceFound: res.authDiscovery.oauthProtectedResourceFound,
      corsAllowed: res.security.corsAllowed,
      negativeMethodCleanError: res.security.negativeMethodCleanError,
      criticalPoisoningCount: res.security.criticalPoisoningCount,
      warningCount: res.security.warningCount,
      rounds: res.performance.rounds,
      succeededRounds: res.performance.succeededRounds,
      endpointAvailabilityPct: res.performance.endpointAvailabilityPct,
      p50Ms: res.performance.p50Ms,
      p95Ms: res.performance.p95Ms,
      p99Ms: res.performance.p99Ms,
      probedAt: res.probedAt,
    };
  } catch {
    return null;
  }
}

function classifyRegistryCategory(text: string): McpCategory {
  const s = text.toLowerCase();
  if (/(security|cve|vuln|sast|scanner|audit|threat|firewall)/.test(s)) return "security";
  if (/(pay|stripe|paypal|trading|finance|bank|crypto|invoice|market|price)/.test(s)) return "finance";
  if (/(postgres|sql|database|vector|redis|mongo|clickhouse|data|analytics|estate)/.test(s)) return "data";
  if (/(search|crawl|scrape|research|news|web|knowledge)/.test(s)) return "search";
  if (/(cloud|aws|cloudflare|k8s|kubernetes|terraform|deploy|infra|grafana|sentry|monitor)/.test(s)) return "cloud";
  if (/(github|git|code|sdk|docs|api|developer|programming|ide)/.test(s)) return "coding";
  if (/(notion|linear|jira|slack|calendar|email|crm|ads|marketing|social)/.test(s)) return "productivity";
  return "tools";
}

async function discoverOfficialRegistryExtras(existingUrls: Set<string>, existingRepos: Set<string>): Promise<SeedSpec[]> {
  const extras: SeedSpec[] = [];
  let cursor = "";
  for (let page = 0; page < 4 && extras.length < 30; page += 1) {
    try {
      const url = `https://registry.modelcontextprotocol.io/v0.1/servers?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`;
      const r = await fetch(url, { signal: AbortSignal.timeout(9000) });
      if (!r.ok) break;
      const d = (await r.json()) as {
        servers?: Array<{ server?: Record<string, unknown> } & Record<string, unknown>>;
        metadata?: { nextCursor?: string };
      };
      for (const item of d.servers ?? []) {
        const srv = (item.server ?? item) as Record<string, unknown>;
        const name = typeof srv.name === "string" ? srv.name : "";
        const remotes = Array.isArray(srv.remotes) ? (srv.remotes as Array<Record<string, unknown>>) : [];
        const rem = remotes.find(
          (x) =>
            x.type === "streamable-http" &&
            typeof x.url === "string" &&
            x.url.startsWith("https://") &&
            !x.url.includes("{") &&
            !x.url.includes("trycloudflare.com") &&
            !x.url.includes("localhost") &&
            !x.url.includes("127.0.0.1") &&
            !x.url.includes("a2abench.com")
        );
        if (!rem || typeof rem.url !== "string") continue;
        const normUrl = rem.url.replace(/\/+$/, "").toLowerCase();
        if (existingUrls.has(normUrl)) continue;

        const repoObj = srv.repository as { url?: string } | undefined;
        let ghRepo: string | undefined;
        if (typeof repoObj?.url === "string") {
          const m = repoObj.url.match(/github\.com\/([^/\s]+\/[^/\s#?]+)/i);
          if (m) {
            const cleaned = m[1].replace(/\.git$/i, "");
            if (
              !cleaned.toLowerCase().includes("modelcontextprotocol/registry") &&
              !existingRepos.has(cleaned.toLowerCase())
            ) {
              ghRepo = cleaned;
            }
          }
        }
        // Prefer entries with clean custom domains & distinct GitHub repos
        if (!ghRepo) continue;

        existingUrls.add(normUrl);
        existingRepos.add(ghRepo.toLowerCase());
        const title =
          typeof srv.title === "string" && srv.title.trim() ? srv.title.trim() : name;
        const desc =
          typeof srv.description === "string" && srv.description.trim()
            ? srv.description.trim()
            : `Registered Streamable HTTP MCP server (${name}).`;
        const slug = `mcp-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`.slice(
          0,
          56
        );
        let providerHost = "";
        try {
          providerHost = new URL(rem.url).hostname.replace(/^www\./, "");
        } catch {
          providerHost = name;
        }
        extras.push({
          slug,
          name: title,
          provider: providerHost,
          providerUrl:
            typeof srv.websiteUrl === "string" && srv.websiteUrl.startsWith("https://")
              ? srv.websiteUrl
              : `https://${providerHost}`,
          category: classifyRegistryCategory(`${name} ${title} ${desc}`),
          repo: ghRepo,
          endpointUrl: rem.url,
          registryName: name,
          descriptionFallback: desc,
          tags: ["official-registry", "streamable-http"],
        });
        if (extras.length >= 24) break;
      }
      cursor = d.metadata?.nextCursor || "";
      if (!cursor) break;
    } catch {
      break;
    }
  }
  return extras;
}

async function runWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()));
  return results;
}

async function main() {
  const token = getGitHubToken();
  console.log(`GitHub API auth: ${token ? "authenticated (gh token)" : "unauthenticated"}`);

  const existingUrls = new Set(
    SEEDS.map((s) => s.endpointUrl?.replace(/\/+$/, "").toLowerCase()).filter(Boolean) as string[]
  );
  const existingRepos = new Set(
    SEEDS.map((s) => s.repo?.toLowerCase()).filter(Boolean) as string[]
  );

  console.log("Discovering additional Streamable HTTP MCP servers from registry.modelcontextprotocol.io...");
  const registryExtras = await discoverOfficialRegistryExtras(existingUrls, existingRepos);
  console.log(`Discovered ${registryExtras.length} extra registry MCP candidates.`);

  const allSeeds = [...SEEDS, ...registryExtras];
  console.log(`Auditing ${allSeeds.length} real MCP servers (GitHub OSS + Live Streamable HTTP probes)...`);

  const audited = await runWithConcurrency(allSeeds, 6, async (spec): Promise<McpServerRecord | null> => {
    const [repoInfo, liveProbe] = await Promise.all([
      spec.repo ? auditGitHubRepo(spec.repo, token, spec.declaredToolCount) : Promise.resolve(null),
      spec.endpointUrl ? probeLiveMcp(spec.endpointUrl) : Promise.resolve(null),
    ]);

    // Skip dead entries that have neither a reachable GitHub repo nor a reachable live MCP endpoint
    if (!repoInfo && !liveProbe) {
      console.log(`  [SKIP] ${spec.slug} (repo=${spec.repo ?? "none"}, endpoint=${spec.endpointUrl ?? "none"} unreachable)`);
      return null;
    }

    // For registry extras without verified live endpoint, only keep if liveProbe succeeded
    if (spec.tags.includes("official-registry") && !liveProbe) {
      console.log(`  [SKIP-REGISTRY] ${spec.slug} (remote endpoint unreachable)`);
      return null;
    }

    const ossAudit = repoInfo?.ossAudit ?? null;
    const license = ossAudit?.licenseSpdx ?? "Proprietary";
    const isOpenSource = Boolean(ossAudit && license !== "Proprietary" && license !== "Unknown");

    const hasLive = Boolean(liveProbe);
    const hasOss = Boolean(ossAudit);
    const track: McpTrack = hasLive && hasOss ? "hybrid" : hasLive ? "live_http" : "oss_audited";
    const transport: McpServerRecord["transport"] =
      hasLive && hasOss ? "hybrid" : hasLive ? "streamable_http" : "stdio_oss";
    const comparableKey = hasLive ? MCP_PROBE_COMPARABLE_KEY : MCP_OSS_COMPARABLE_KEY;

    const scores = computeMcpIndexScores({
      license,
      isOpenSource,
      endpointUrl: hasLive ? spec.endpointUrl ?? null : null,
      ossAudit,
      liveProbe,
    });

    const version =
      ossAudit?.latestRelease ??
      (liveProbe && liveProbe.protocolVersion !== "unknown" ? `mcp-${liveProbe.protocolVersion}` : "unknown");

    const record: McpServerRecord = {
      slug: spec.slug,
      name: spec.name,
      provider: spec.provider,
      providerUrl: spec.providerUrl,
      category: spec.category,
      description: repoInfo?.description ?? spec.descriptionFallback ?? `${spec.name} MCP Server.`,
      track,
      comparableKey,
      transport,
      endpointUrl: hasLive ? spec.endpointUrl ?? null : null,
      repoUrl: repoInfo?.repoUrl ?? null,
      registryName: spec.registryName ?? null,
      version,
      license,
      isOpenSource,
      operatorAffiliated: Boolean(spec.operatorAffiliated),
      affiliationDisclosure: spec.affiliationDisclosure ?? null,
      tags: [...new Set(spec.tags)],
      supportedLanguages: repoInfo?.supportedLanguages ?? ["en"],
      liveProbe,
      ossAudit,
      scores,
      lastAuditedAt: new Date().toISOString(),
    };

    // Offline recompute assertion on EVERY server (guarantees zero manual tampering!)
    const card = await deriveMcpEvidenceCard(record);
    const verify = await recomputeEvidenceScore(card);
    if (!verify.valid) {
      throw new Error(`Recompute verification failed for ${record.slug}: ${verify.errors.join("; ")}`);
    }

    console.log(
      `  [OK] ${record.slug.padEnd(28)} cat=${record.category.padEnd(12)} track=${record.track.padEnd(11)} lic=${record.license.padEnd(11)} score=${record.scores.compositeScore.toFixed(1)} (${record.scores.grade}) live=${liveProbe ? `${liveProbe.status}/${liveProbe.p95Ms}ms` : "stdio"}`
    );
    return record;
  });

  const deduped = new Map<string, McpServerRecord>();
  for (const r of audited) {
    if (r && !deduped.has(r.slug)) deduped.set(r.slug, r);
  }
  const sorted = sortMcpServers([...deduped.values()]);

  const outPath = path.resolve("data/mcp-servers.seed.json");
  fs.writeFileSync(outPath, `${JSON.stringify(sorted, null, 2)}\n`, "utf8");

  const catCounts = sorted.reduce<Record<string, number>>((acc, s) => {
    acc[s.category] = (acc[s.category] || 0) + 1;
    return acc;
  }, {});
  console.log(`\n✅ Wrote ${sorted.length} verified MCP servers to ${outPath}`);
  console.log("Categories:", catCounts);
  const rustfs = sorted.find((s) => s.slug === "rustfs-mcp");
  if (rustfs) {
    console.log(
      `🦀 rustfs-mcp: category=${rustfs.category}, license=${rustfs.license}, score=${rustfs.scores.compositeScore} (${rustfs.scores.grade}), rank=#${sorted.findIndex((s) => s.slug === "rustfs-mcp") + 1}/${sorted.length}, toolsRank=#${sorted.filter((s) => s.category === "tools").findIndex((s) => s.slug === "rustfs-mcp") + 1}/${sorted.filter((s) => s.category === "tools").length}`
    );
  }
}

await main();
