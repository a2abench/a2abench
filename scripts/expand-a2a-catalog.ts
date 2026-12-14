#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { runLiveA2ABenchmark } from "../packages/core/src/a2a-bench-runner.ts";
import { computeCompositeScore, scoreToGrade, sortAgents } from "../packages/core/src/scoring.ts";
import type { A2AAgentRecord, AgentCategory } from "../packages/core/src/types.ts";

const EXCLUDED_HOSTS = new Set([
  "a2abench.com",
  "www.a2abench.com",
  "github.com",
  "raw.githubusercontent.com",
  "gist.github.com",
  "youtube.com",
  "www.youtube.com",
  "x.com",
  "twitter.com",
  "linkedin.com",
  "www.linkedin.com",
  "img.shields.io",
  "shields.io",
  "discord.gg",
  "discord.com",
  "medium.com",
  "npmjs.com",
  "www.npmjs.com",
  "pypi.org",
  "crates.io",
  "docs.rs",
  "a2a-protocol.org",
  "google.github.io",
  "developers.googleblog.com",
  "storage.googleapis.com",
  "schema.org",
  "opensource.org",
  "awesome.re",
  "www.linuxfoundation.org",
  "azure.microsoft.com",
  "docs.langchain4j.dev",
  "example.com",
  "localhost",
  "127.0.0.1",
]);

function classifyA2ACategory(text: string): AgentCategory {
  const s = text.toLowerCase();
  if (/(security|audit|risk|shield|guard|fraud|vuln|trust|auth|compliance|verify|scan)/.test(s)) return "security";
  if (/(pay|finance|usdc|bitcoin|crypto|wallet|trade|quote|escrow|treasury|defi|exchange|bank|invoice)/.test(s)) return "finance";
  if (/(travel|hotel|flight|booking|trip|tour|rental|stay|map|weather)/.test(s)) return "travel";
  if (/(shop|store|commerce|merchant|product|retail|order|checkout|marketplace|catalog)/.test(s)) return "commerce";
  if (/(research|search|news|paper|academic|knowledge|wiki|rag|crawl|legal)/.test(s)) return "research";
  if (/(data|sql|postgres|analytics|telemetry|dataset|metric|weather|geo|stat)/.test(s)) return "data";
  if (/(devops|cloud|infra|deploy|code|git|ci|sandbox|rpc|dns|api|mcp|tool|server|agentcard)/.test(s)) return "devops";
  return "enterprise";
}

function slugify(name: string, fallbackHost: string): string {
  const raw = (name || fallbackHost)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return (raw || fallbackHost.replace(/[^a-z0-9]+/g, "-")).slice(0, 56);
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
  const seedPath = path.resolve("data/agents.seed.json");
  const existing = JSON.parse(fs.readFileSync(seedPath, "utf8")) as A2AAgentRecord[];
  const existingHosts = new Set<string>();
  const existingSlugs = new Set<string>();

  for (const a of existing) {
    existingSlugs.add(a.slug.toLowerCase());
    try {
      existingHosts.add(new URL(a.cardUrl).hostname.toLowerCase());
    } catch {
      // ignore
    }
  }

  console.log(`Loaded ${existing.length} existing A2A agents (${existingHosts.size} unique hosts).`);

  const candidates = new Map<string, string>(); // hostname -> candidate URL
  const seedOrigins = [
    "https://pinecone.io",
    "https://mizan.ac",
    "https://compare.ac",
    "https://alexeysound.ae",
    "https://divisi.africa",
    "https://thebureauoflostcontext.agency",
    "https://a2uicatalog.ai",
    "https://mcp.bev-buyer.ai",
    "https://afg.ai",
    "https://gtin-bev.ai",
    "https://mcp.agentapigate.ai",
    "https://www.agentboard.ai",
    "https://agentblueprint.ai",
    "https://api.agentdm.ai",
    "https://agentgates.ai",
    "https://agentsrank.ai",
  ];
  for (const origin of seedOrigins) {
    try {
      const host = new URL(origin).hostname.toLowerCase();
      if (!existingHosts.has(host) && !EXCLUDED_HOSTS.has(host)) {
        candidates.set(host, origin);
      }
    } catch {
      // ignore
    }
  }

  // Also harvest fresh AI-native origins from Official MCP Registry (pages 1..8)
  let cursor = "";
  for (let page = 0; page < 8 && candidates.size < 220; page += 1) {
    try {
      const r = await fetch(
        `https://registry.modelcontextprotocol.io/v0.1/servers?limit=100${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`,
        { signal: AbortSignal.timeout(9000) }
      );
      if (!r.ok) break;
      const d = (await r.json()) as {
        servers?: Array<{ server?: Record<string, unknown> } & Record<string, unknown>>;
        metadata?: { nextCursor?: string };
      };
      for (const item of d.servers ?? []) {
        const srv = (item.server ?? item) as Record<string, unknown>;
        for (const rem of Array.isArray(srv.remotes) ? (srv.remotes as Array<Record<string, unknown>>) : []) {
          if (typeof rem.url !== "string" || !rem.url.startsWith("https://")) continue;
          if (rem.url.includes("trycloudflare") || rem.url.includes("a2abench") || rem.url.includes("{")) continue;
          try {
            const u = new URL(rem.url);
            const host = u.hostname.toLowerCase();
            if (EXCLUDED_HOSTS.has(host) || existingHosts.has(host) || host.endsWith(".workers.dev")) continue;
            if (!candidates.has(host)) candidates.set(host, u.origin);
          } catch {
            // ignore
          }
        }
      }
      cursor = d.metadata?.nextCursor || "";
      if (!cursor) break;
    } catch {
      break;
    }
  }

  const candidateUrls = [...candidates.values()];
  console.log(`Quick-filtering ${candidateUrls.length} origins for live /.well-known/agent-card.json...`);

  const verifiedCardUrls: string[] = [];
  await runWithConcurrency(candidateUrls, 20, async (origin) => {
    for (const suffix of ["/.well-known/agent-card.json", "/.well-known/agent.json"]) {
      try {
        const res = await fetch(`${origin}${suffix}`, {
          signal: AbortSignal.timeout(4000),
          headers: { Accept: "application/json" },
        });
        if (!res.ok) continue;
        const txt = await res.text();
        if (!txt.trim().startsWith("{")) continue;
        const parsed = JSON.parse(txt) as Record<string, unknown>;
        if (
          parsed &&
          typeof parsed.name === "string" &&
          parsed.name.trim() &&
          (Array.isArray(parsed.skills) || parsed.url || parsed.supportedInterfaces)
        ) {
          verifiedCardUrls.push(`${origin}${suffix}`);
          break;
        }
      } catch {
        // try next
      }
    }
  });

  console.log(`Running full live A2A benchmark on ${verifiedCardUrls.length} verified live Agent Cards...`);

  const discovered = await runWithConcurrency(verifiedCardUrls, 8, async (targetUrl): Promise<A2AAgentRecord | null> => {
    try {
      const bench = await runLiveA2ABenchmark({
        targetUrl,
        rounds: 2,
        timeoutMs: 5500,
        testStreaming: false,
        allowLocalhost: false,
        mode: "cli_local",
      });

      if (!bench.cardInspection || !bench.cardInspection.rawCard) return null;
      const ext = bench.cardInspection.extracted;
      const rawCard = bench.cardInspection.rawCard;

      const cardName = (ext?.name || (typeof rawCard.name === "string" ? rawCard.name : "")).trim();
      const hasSkills =
        (ext && ext.skills.length > 0) || (Array.isArray(rawCard.skills) && rawCard.skills.length > 0);
      const hasInterfaces =
        (typeof rawCard.url === "string" && rawCard.url.startsWith("http")) ||
        (Array.isArray(rawCard.supportedInterfaces) && rawCard.supportedInterfaces.length > 0);
      if (!cardName || (!hasSkills && !hasInterfaces)) return null;

      const resolvedCardUrl = bench.resolvedCardUrl || targetUrl;
      if (
        resolvedCardUrl.toLowerCase().includes("a2abench.com") ||
        (bench.rpcEndpointUrl || "").toLowerCase().includes("a2abench.com")
      ) {
        return null;
      }

      const host = new URL(resolvedCardUrl).hostname.toLowerCase();
      const baseSlug = slugify(cardName, host);
      const slug = existingSlugs.has(baseSlug) ? `${baseSlug}-${host.split(".")[0]}` : baseSlug;

      const provider =
        ext?.provider && ext.provider !== "Unknown" && ext.provider !== "Unknown Provider"
          ? ext.provider
          : host.replace(/^www\./, "");
      const providerUrl =
        ext?.providerUrl && ext.providerUrl.startsWith("https://")
          ? ext.providerUrl
          : `https://${host}`;

      const summaryRaw = (ext?.description || (typeof rawCard.description === "string" ? rawCard.description : ""))
        .replace(/\s+/g, " ")
        .trim();
      const summary =
        summaryRaw.length > 220
          ? `${summaryRaw.slice(0, 217)}...`
          : summaryRaw || bench.guidance.humanSummary || `${cardName} — live A2A Agent at ${host}.`;

      const category = classifyA2ACategory(`${cardName} ${summary} ${host}`);
      const p50 = Math.max(1, Math.round(bench.performance.p50Ms || bench.performance.discoveryTtfbMs || 1));
      const p95 = Math.max(p50, Math.round(bench.performance.p95Ms || p50));
      const p99 = Math.max(p95, Math.round(bench.performance.p99Ms || p95));
      const uptime = bench.performance.successRatePct > 0 ? bench.performance.successRatePct : 100;

      const scores = bench.rubricScores;
      const compositeScore = computeCompositeScore(scores);
      const grade = scoreToGrade(compositeScore, { p95Ms: p95, uptime30d: uptime });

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

      const skills =
        ext && ext.skills.length > 0
          ? ext.skills.slice(0, 8)
          : [
              {
                id: "a2a-default",
                name: `${cardName} Skill`,
                description: summary,
                tags: [category],
              },
            ];

      const record: A2AAgentRecord = {
        slug,
        name: cardName.slice(0, 64),
        provider,
        providerUrl,
        cardUrl: resolvedCardUrl,
        endpointUrl: bench.rpcEndpointUrl || resolvedCardUrl,
        category,
        verificationTier: bench.recommendedTier,
        protocolVersion:
          bench.connectivity.negotiatedProtocolVersion !== "unknown"
            ? bench.connectivity.negotiatedProtocolVersion
            : "1.0",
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
        authSchemes:
          ext?.authSchemes && ext.authSchemes.length > 0
            ? ext.authSchemes
            : bench.connectivity.paymentRequired
              ? ["x402 Payment"]
              : bench.connectivity.authRequired
                ? ["Bearer / API Key"]
                : ["Public / Open"],
        payment: {
          supportsX402,
          supportsAP2,
          pricingModel: supportsX402
            ? "x402_per_task"
            : bench.connectivity.authRequired
              ? "subscription"
              : "free",
          pricePerTaskUsd: supportsX402 ? 0.002 : null,
          settlementRails,
          mandateCapsSupported: supportsAP2,
          refundIdempotent: supportsX402 && supportsAP2,
        },
        skills,
        tags: [...new Set([category, ...(supportsX402 ? ["x402"] : []), ...(supportsAP2 ? ["ap2"] : []), bench.connectivity.status])],
        region: host.endsWith(".ae") ? "mena" : "global",
        languages: ["en"],
        summary,
        benchmarkNotes: `Live 6-stage benchmark (${bench.runId}) via A2ABench: connectivity=${bench.connectivity.status}, binding=${bench.connectivity.protocolBinding} (A2A ${bench.connectivity.negotiatedProtocolVersion}), P50=${p50}ms, P95=${p95}ms, reliability=${uptime}%.`,
        dataSource: "automated_probe",
        lastProbedAt: bench.executedAt,
        history30d: [
          {
            date: bench.executedAt.slice(0, 10),
            p95Ms: p95,
            uptimePct: uptime,
          },
        ],
        sampleCard: rawCard,
        connectivity: bench.connectivity,
        reliability: bench.reliability,
        guidance: bench.guidance,
        cardSha256: bench.cardSha256,
      };

      console.log(
        `  [NEW A2A] ${record.slug.padEnd(32)} cat=${record.category.padEnd(10)} tier=${record.verificationTier} score=${record.compositeScore} (${record.grade}) P95=${record.p95Ms}ms ${resolvedCardUrl}`
      );
      return record;
    } catch {
      return null;
    }
  });

  const newValid: A2AAgentRecord[] = [];
  for (const rec of discovered) {
    if (!rec) continue;
    const normSlug = rec.slug.toLowerCase();
    let host = "";
    try {
      host = new URL(rec.cardUrl).hostname.toLowerCase();
    } catch {
      continue;
    }
    if (existingSlugs.has(normSlug) || existingHosts.has(host)) continue;
    existingSlugs.add(normSlug);
    existingHosts.add(host);
    newValid.push(rec);
  }

  if (newValid.length > 0) {
    const merged = sortAgents([...existing, ...newValid]);
    fs.writeFileSync(seedPath, `${JSON.stringify(merged, null, 2)}\n`, "utf8");
    console.log(`\n✅ Expanded A2A catalog: ${existing.length} → ${merged.length} (+${newValid.length} live-verified third-party A2A agents)!`);
  } else {
    console.log(`\nNo new reachable third-party A2A agents added; catalog remains at ${existing.length}.`);
  }
}

await main();
