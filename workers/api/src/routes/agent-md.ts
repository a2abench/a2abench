import { Hono } from "hono";
import {
  SITE_URL,
  estimateTokens,
  renderCompactAgentMarkdown,
  renderCompactCompareMarkdown,
  renderCompactLeaderboardMarkdown,
} from "../../../../packages/core/src/attribution";
import type { A2AAgentRecord } from "../../../../packages/core/src/types";
import { catalogMarkdown, findCatalogEntry } from "../lib/catalog";
import { findAgentBySlug, getSiteUrl, loadAgents, SUPPORTED_LOCALES, type WorkerEnv } from "../lib/store";

export const agentMdRoutes = new Hono<{ Bindings: WorkerEnv }>();

export function createMarkdownResponse(markdown: string, status: number = 200): Response {
  return new Response(markdown, {
    status,
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "X-Token-Estimate": String(estimateTokens(markdown)),
      "X-View-Mode": "agent-compact",
      Vary: "Accept",
      "Cache-Control": status === 200 ? "public, max-age=120" : "no-store",
    },
  });
}

export function selectAgentsForCompare(
  agents: readonly A2AAgentRecord[],
  idsParam: string | null | undefined
): A2AAgentRecord[] {
  if (!idsParam || !idsParam.trim()) {
    return agents.slice(0, 3);
  }
  const requested = Array.from(
    new Set(
      idsParam
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    )
  ).slice(0, 5);

  const bySlug = new Map(agents.map((a) => [a.slug.toLowerCase(), a]));
  const selected = requested
    .map((slug) => bySlug.get(slug))
    .filter((a): a is A2AAgentRecord => Boolean(a));

  return selected.length > 0 ? selected : agents.slice(0, 3);
}

agentMdRoutes.get("/index.md", async (c) => {
  const agents = await loadAgents(c.env);
  const category = c.req.query("category")?.trim().toLowerCase();
  const region = c.req.query("region")?.trim().toLowerCase();
  const lang = (c.req.query("lang") || c.req.query("language"))?.trim().toLowerCase();
  const tier = c.req.query("tier")?.trim().toUpperCase();
  const x402Only = c.req.query("x402") === "true" || c.req.query("x402") === "1";
  const ap2Only = c.req.query("ap2") === "true" || c.req.query("ap2") === "1";

  const filtered = agents.filter((a) => {
    if (category && category !== "all" && a.category !== category) return false;
    if (region && region !== "all" && (a.region ?? "global").toLowerCase() !== region) return false;
    if (lang && lang !== "all") {
      const langs = (a.languages && a.languages.length > 0 ? a.languages : ["en"]).map((l) => l.toLowerCase());
      if (!langs.includes(lang)) return false;
    }
    if (tier && tier !== "ALL" && a.verificationTier !== tier) return false;
    if (x402Only && !a.payment.supportsX402) return false;
    if (ap2Only && !a.payment.supportsAP2) return false;
    return true;
  });

  const limitParam = Number(c.req.query("limit") || "0");
  const limited =
    Number.isFinite(limitParam) && limitParam > 0
      ? filtered.slice(0, Math.min(200, Math.floor(limitParam)))
      : filtered;

  const md = renderCompactLeaderboardMarkdown(limited);
  return createMarkdownResponse(md, 200);
});

agentMdRoutes.get("/agents/:slug", async (c, next) => {
  const rawParam = c.req.param("slug");
  if (!rawParam.endsWith(".md")) {
    return next();
  }
  const slug = rawParam.slice(0, -3).trim();
  const entry = findCatalogEntry("a2a", slug);
  if (entry) {
    const locale = SUPPORTED_LOCALES.find((lang) => lang === c.req.query("lang")) ?? "en";
    return createMarkdownResponse(catalogMarkdown(entry, getSiteUrl(c.env), locale));
  }
  const agent = await findAgentBySlug(c.env, slug);

  if (!agent) {
    const notFoundMd = [
      "---",
      `source: A2ABench (${SITE_URL})`,
      "license: CC-BY-4.0 (Mandatory attribution required)",
      "status: 404",
      "---",
      "",
      `# Agent Not Found: \`${slug}\``,
      "",
      `No indexed A2A agent matched slug \`${slug}\`. Browse the compact leaderboard at \`${SITE_URL}/index.md\`.`,
      "",
    ].join("\n");
    return createMarkdownResponse(notFoundMd, 404);
  }

  return createMarkdownResponse(renderCompactAgentMarkdown(agent), 200);
});

agentMdRoutes.get("/compare.md", async (c) => {
  const agents = await loadAgents(c.env);
  const selected = selectAgentsForCompare(agents, c.req.query("ids"));
  return createMarkdownResponse(renderCompactCompareMarkdown(selected), 200);
});
