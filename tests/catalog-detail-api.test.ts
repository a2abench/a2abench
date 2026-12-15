import { describe, expect, it } from "vitest";
import { catalogAdditions } from "../packages/core/src/catalog-additions";
import servers from "../data/mcp-servers.seed.json";
import worker from "../workers/api/src/index";
import { SUPPORTED_LOCALES, type WorkerEnv } from "../workers/api/src/lib/store";

const site = "https://a2abench.com";
const env = {
  SITE_URL: site,
  ASSETS: { fetch: async () => new Response("static HTML") },
} as unknown as WorkerEnv;
const ctx = { waitUntil() {}, passThroughOnException() {} } as unknown as ExecutionContext;
const get = (path: string, accept = "application/json") =>
  worker.fetch(new Request(site + path, { headers: { Accept: accept } }), env, ctx);
const markdown = (path: string) => get(path, "text/markdown");

describe("Catalog detail routes", () => {
  it.each(catalogAdditions)("keeps $slug ratings separate from benchmark data", async (entry) => {
    const a2a = entry.protocol === "a2a";
    const api = a2a ? `/api/v1/agents/${entry.slug}.json` : `/api/v1/mcp/servers/${entry.slug}`;
    const response = await get(api);
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    expect(body[a2a ? "agent" : "server"]).toMatchObject({
      ...entry, scoreStatus: "unrated", grade: null, compositeScore: null,
      reviewScope: "product", reviewIncludedInScore: false, scores: null,
      p95Ms: null, lastProbedAt: null,
    });
    expect(body).not.toHaveProperty("badgeUrl");
    expect(body).toHaveProperty("_attribution");
    expect(body.weeklyUrl).toBe(`${site}/api/v1/weekly/item/${entry.protocol}/${entry.slug}`);
    if (a2a) {
      const text = await (await get(`/agents/${entry.slug}.md`)).text();
      expect(text).toContain(entry.description.en);
      expect(text).toContain(entry.reviewUrl);
      expect(text).toContain("score_status: unrated");
    } else {
      expect(body.evidence).toBeNull();
    }
  });

  it.each(SUPPORTED_LOCALES)("negotiates %s for both protocols while keeping HTML available", async (lang) => {
    for (const protocol of ["a2a", "mcp"] as const) {
      const entry = catalogAdditions.find((e) => e.protocol === protocol)!;
      const path = `/${lang}/${protocol === "a2a" ? "agents" : "mcp"}/${entry.slug}`;
      expect(await (await get(path, "text/html")).text()).toBe("static HTML");
      const response = await markdown(path);
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toContain("text/markdown");
      const text = await response.text();
      expect(text).toContain(entry.description[lang]);
      expect(text).toContain(entry.reviewUrl);
      expect(text).toContain(entry.sourceUrl);
      expect(text).toContain(entry.reviewedProduct);
      expect(text).toContain(`/api/v1/weekly/item/${protocol}/${entry.slug}`);
      expect(text).toContain("composite_score: null");
      if (protocol === "a2a") expect(await (await get(`/agents/${entry.slug}.md?lang=${lang}`)).text()).toBe(text);
    }
  });

  it("returns MCP snapshots, MCP index and missing-item responses without an A2A fallback", async () => {
    const server = servers.find((s) => !s.liveProbe)!;
    const path = `/zh/mcp/${server.slug}`;
    const text = await (await markdown(path)).text();
    expect(text).toContain(server.name);
    expect(text).toContain("历史评分");
    expect(text).toContain(server.comparableKey);
    expect(text).not.toContain("P95");
    expect((await markdown("/zh/mcp/no-such-server")).status).toBe(404);
    for (const index of ["/?tab=mcp", "/zh?tab=mcp", "/zh/mcp"]) {
      expect(await (await markdown(index)).text()).toContain("MCP Server Index");
    }
    const response = await get(`/api/v1/mcp/servers/${server.slug}`);
    expect(await response.json()).toMatchObject({ ok: true, server, evidence: { dataClassification: "catalog_snapshot" } });
  });

  it("does not include review-only entries in scored lists or across protocol boundaries", async () => {
    const a2a = catalogAdditions.find((entry) => entry.protocol === "a2a")!;
    const mcp = catalogAdditions.find((entry) => entry.protocol === "mcp")!;
    expect((await markdown(`/en/mcp/${a2a.slug}`)).status).toBe(404);
    expect((await markdown(`/en/agents/${mcp.slug}`)).status).toBe(404);
    expect((await get(`/api/v1/mcp/servers/${a2a.slug}`)).status).toBe(404);
    expect((await get(`/api/v1/agents/${mcp.slug}.json`)).status).toBe(404);
    expect(await (await get("/api/v1/leaderboard.json?format=compact")).text()).not.toContain(a2a.slug);
    expect(await (await get("/api/v1/mcp/leaderboard.json?format=compact")).text()).not.toContain(mcp.slug);
  });
});
