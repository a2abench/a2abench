import { readFileSync } from "node:fs";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import { afterEach, describe, expect, it, vi } from "vitest";
import { catalogAdditions } from "../packages/core/src/catalog-additions";
import {
  summarizeWeekly, type WeeklyReport, type WeeklySample, type WeeklyTarget,
} from "../packages/core/src/weekly";
import worker from "../workers/api/src/index";
import { discover, publicTarget } from "../workers/api/src/lib/discovery";
import {
  WEEKLY_CRON, discoveryCatalog, discoverySlot, runWeeklyDiscovery,
} from "../workers/api/src/lib/weekly-discovery";
import { computeNextWeeklyAuditIso, loadAgents } from "../workers/api/src/lib/store";

// Exercise the actual migration and SQL (including JSON1 and CAS updates) offline.
function database() {
  const sql = new DatabaseSync(":memory:");
  for (const migration of ["0001_init", "0002_benchmark_runs", "0003_weekly_audits", "0007_weekly_discovery"]) {
    sql.exec(readFileSync(`db/migrations/${migration}.sql`, "utf8"));
  }
  function prepare(query: string, values: SQLInputValue[] = []) {
    const statement = sql.prepare(query);
    return {
      bind: (...v: SQLInputValue[]) => prepare(query, v),
      first: async () => statement.get(...values) ?? null,
      all: async () => ({ results: statement.all(...values) }),
      run: async () => ({ success: true, meta: statement.run(...values) }),
    };
  }
  const DB = {
    prepare, batch: (queries: D1PreparedStatement[]) => Promise.all(queries.map(q => q.run())),
  } as unknown as D1Database;
  return { sql, DB };
}

const start = "2026-12-14T02:00:00.000Z";
const monday = Date.parse(start);
const target: WeeklyTarget = { protocol: "a2a", slug: "demo", target: "https://example.com/card.json" };
const card = { version: "1", name: "Test", skills: [{ name: "Skill", id: "1" }], url: "https://example.com" };
const init = {
  jsonrpc: "2.0", id: "a2abench-discovery",
  result: { serverInfo: { name: "Demo" }, protocolVersion: "2025-06-18", capabilities: {} },
};
const request = (path: string, DB?: D1Database) => worker.fetch(
  new Request("https://a2abench.com" + path), { DB } as Env, {} as ExecutionContext
);
const sample = (round: number, status: WeeklySample["status"], elapsedMs: number): WeeklySample => ({
  round, status, elapsedMs, checkedAt: start, sha256: null, httpStatus: 200,
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); vi.restoreAllMocks(); });

describe("Weekly discovery", () => {
  it("exposes a reproducible score without filling missing, gated or failed checks", () => {
    const score = (...samples: WeeklySample[]) => summarizeWeekly(target, "2026-W51", start, samples);
    const fast = sample(1, "ok", 500);
    const slow = sample(2, "ok", 5000);
    const fail = sample(3, "timeout", 5000);
    expect(score(fast, slow, fail)).toMatchObject({
      passed: 2, attempts: 3, medianMs: 2750, score: 63.3, status: "partial",
    });
    expect(score(fast, slow, sample(3, "ok", 500))).toMatchObject({ score: 100, status: "ok" });
    expect(score(fast, slow)).toMatchObject({ score: null, status: "incomplete" });
    expect(score(fast, fast, fail)).toMatchObject({ score: null, status: "incomplete" });
    expect(score(fast, sample(2, "rate_limited", 1))).toMatchObject({ score: null, status: "rate_limited" });
    expect(score(sample(1, "invalid", 10), sample(2, "unavailable", 0), fail))
      .toMatchObject({ score: null, passed: 0, status: "timeout", medianMs: null });
    expect(summarizeWeekly({ ...target, target: null }, "2026-W51", start, []))
      .toMatchObject({ score: null, status: "no_endpoint", attempts: 0 });
  });

  it("never follows redirects or treats access gates, HTML and other RPC IDs as successes", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response("", { status: 302, headers: { location: "https://example.net" } }))
      .mockResolvedValueOnce(new Response("", { status: 401 }))
      .mockResolvedValueOnce(new Response("", { status: 402 }))
      .mockResolvedValueOnce(new Response("", { status: 429 }))
      .mockResolvedValueOnce(new Response("<html>ok</html>"))
      .mockResolvedValueOnce(Response.json({ ...init, id: "different" }))
      .mockResolvedValueOnce(new Response("x".repeat(262_145)))
      .mockRejectedValueOnce(new Error("offline"));
    vi.stubGlobal("fetch", fetchMock);
    for (const status of ["unavailable", "auth_required", "payment_required", "rate_limited",
      "invalid", "invalid", "invalid", "unavailable"]) {
      expect((await discover("mcp", "https://example.com/mcp", 1)).status).toBe(status);
    }
    expect(fetchMock).toHaveBeenCalledTimes(8);
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ redirect: "manual", cache: "no-store" });
    expect(publicTarget("https://example.com/mcp?token=value")).toBeNull();
    expect(publicTarget("http://example.com")).toBeNull();
    expect(publicTarget("https://a2abench.com/card.json")).toBeNull();
  });

  it("times out, and accepts an initialize event without waiting for an SSE stream to close", async () => {
    vi.useFakeTimers();
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(": ping\n\ndata: " + JSON.stringify(init) + "\n\n"));
      },
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(stream, {
      headers: { "Content-Type": "text/event-stream" },
    })).mockImplementationOnce((_url, { signal }) => new Promise((_resolve, reject) =>
      signal.addEventListener("abort", () => reject(new Error("aborted"))))));
    const mcp = await discover("mcp", "https://example.com/mcp", 1);
    expect(mcp.status).toBe("ok");
    expect(mcp.sha256).toMatch(/^[a-f0-9]{64}$/);
    const pending = discover("a2a", "https://example.com/card.json", 1);
    await vi.advanceTimersByTimeAsync(5000);
    expect(await pending).toMatchObject({ status: "timeout", httpStatus: null, elapsedMs: 5000 });
  });

  it("distinguishes an empty D1, missing binding and a failed query", async () => {
    const { DB, sql } = database();
    const empty = await request("/api/v1/weekly", DB);
    expect(empty.status).toBe(200);
    expect(await empty.json()).toMatchObject({ ok: true, persisted: false, latest: null, history: [] });
    expect((await request("/api/v1/weekly/2026-W01", DB)).status).toBe(404);
    expect((await request("/api/v1/weekly/item/other/foo", DB)).status).toBe(400);
    const missing = await request("/api/v1/weekly");
    expect(missing.status).toBe(503);
    expect(await missing.json()).toMatchObject({ ok: false, error: "storage_unconfigured" });
    sql.exec("DROP TABLE weekly_discovery");
    const broken = await request("/api/v1/weekly", DB);
    expect(broken.status).toBe(503);
    expect(await broken.json()).toMatchObject({ ok: false, error: "storage_error" });
    sql.close();
  });

  it("preserves reviewed slugs, even when D1 rows point elsewhere or are unscored", async () => {
    const { DB, sql } = database();
    const seed = (await loadAgents())[0];
    const listed = catalogAdditions.find(p => p.protocol === "a2a")!;
    const insert = sql.prepare(`
      INSERT INTO agents(slug, name, provider, provider_url, card_url, endpoint_url, category,
                         verification_tier, summary_en, last_probed_at)
      VALUES (?, 'Community', 'Example', 'https://example.com', ?, '', 'enterprise', 'L0', '', datetime('now'))
    `);
    insert.run(seed.slug, "https://example.com/replacement.json");
    insert.run(listed.slug, "https://example.com/other.json");
    insert.run("ordinary-submission", "https://example.com/ordinary.json");
    const roster = await discoveryCatalog(DB);
    const endpoint = (slug: string) => roster.find(t => t.protocol === "a2a" && t.slug === slug)?.target;
    expect(endpoint(seed.slug)).toBe(seed.cardUrl);
    expect(endpoint(listed.slug)).toBe(listed.cardUrl);
    expect(endpoint("ordinary-submission")).toBe("https://example.com/ordinary.json");
    const directory = await loadAgents({ DB }, { includeUnrated: true });
    expect(directory.find(a => a.slug === seed.slug)).toEqual(seed);
    expect(directory.some(a => a.slug === listed.slug)).toBe(false);
    expect(directory.find(a => a.slug === "ordinary-submission")?.dataSource).toBe("community_submission");
    sql.close();
  });

  it("isolates the published snapshot from custom runs and legacy weekly rows", async () => {
    const { DB, sql } = database();
    const seed = (await loadAgents())[0];
    sql.prepare(`
      INSERT INTO benchmark_runs(run_id, agent_slug, target_url, resolved_card_url, rpc_endpoint_url, prompt_used,
                                 rpc_p95_ms, success_rate_pct, report_json)
      VALUES ('trial', ?, '', '', '', 'custom prompt', 4950, 0, '{}')
    `).run(seed.slug);
    sql.exec(`
      INSERT INTO weekly_audits(audit_id, week_label, started_at, completed_at, next_scheduled_at)
      VALUES ('archive', '2026-W51', datetime('now'), datetime('now'), datetime('now'))
    `);
    sql.prepare(`
      INSERT INTO weekly_audit_items(audit_id, agent_slug, agent_name, provider, category, card_url, checked_at)
      VALUES ('archive', ?, 'Legacy', 'Example', 'data', 'https://example.com', '2099-12-31T00:00:00Z')
    `).run(seed.slug);
    expect((await loadAgents({ DB })).find(a => a.slug === seed.slug)).toEqual(seed);
    expect(await (await request("/api/v1/weekly", DB)).json()).toMatchObject({ latest: null });
    expect(await (await request("/api/v1/audits/weekly", DB)).json()).toMatchObject({ latest: { auditId: "archive" } });
    expect(await (await request("/api/v1/benchmark/runs?slug=" + seed.slug, DB)).json())
      .toMatchObject({ runs: [{ runId: "trial", successRatePct: 0 }] });
    sql.close();
  });

  it("covers the frozen catalog over three windows, preserves failures and ignores duplicate Cron deliveries", async () => {
    const { DB, sql } = database();
    const targets = await discoveryCatalog(DB);
    const remote = targets.filter(t => t.target);
    const restricted = remote[0];
    const invalid = remote[1];
    const fetchMock = vi.fn(async (url: string, options: RequestInit) => {
      if (url === restricted.target) return new Response(null, { status: 403 });
      if (url === invalid.target) return Response.json({ name: "Insufficient metadata" });
      return Response.json(options.method === "GET" ? card : init);
    });
    vi.stubGlobal("fetch", fetchMock);
    expect(JSON.parse(readFileSync("wrangler.jsonc", "utf8")).triggers.crons).toContain(WEEKLY_CRON);
    expect(discoverySlot(monday)).toEqual({ weekLabel: "2026-W51", round: 1, shard: 0 });
    expect(computeNextWeeklyAuditIso(new Date(monday))).toBe("2026-12-21T02:00:00.000Z");
    expect(() => discoverySlot(monday - 86_400_000)).toThrow();
    const scheduled = (slot: number) => worker.scheduled({
      cron: WEEKLY_CRON, scheduledTime: monday + slot * 120_000,
    } as ScheduledController, { DB } as Env, {} as ExecutionContext);
    vi.spyOn(console, "log").mockImplementation(() => {});
    await scheduled(0);
    const count = fetchMock.mock.calls.length;
    expect(count).toBeGreaterThan(0);
    await scheduled(0);
    expect(fetchMock).toHaveBeenCalledTimes(count);
    const first = await request("/api/v1/weekly", DB);
    expect(await first.json()).toMatchObject({ latest: { complete: false, scored: 0, completedAt: null } });
    for (let slot = 1; slot < 180; slot++) {
      const result = await runWeeklyDiscovery(DB, monday + slot * 120_000);
      expect(result.sampled).toBeLessThanOrEqual(36);
    }
    expect(fetchMock).toHaveBeenCalledTimes(remote.length * 3 - 2);
    for (const [, options] of fetchMock.mock.calls) {
      if (options.method === "POST") expect(JSON.parse(String(options.body)).method).toBe("initialize");
      else expect(options.method).toBe("GET");
    }
    const latest = (await (await request("/api/v1/weekly", DB)).json() as { latest: WeeklyReport }).latest;
    expect(latest).toMatchObject({
      expected: targets.length, recorded: targets.length, complete: true, scored: remote.length - 2,
    });
    expect(latest.items.find(t => t.slug === restricted.slug)).toMatchObject({
      score: null, status: "auth_required", attempts: 1,
    });
    expect(latest.items.find(t => t.slug === invalid.slug)).toMatchObject({
      score: null, status: "invalid", attempts: 3,
    });
    expect(latest.items.filter(t => t.status === "no_endpoint")).toHaveLength(targets.length - remote.length);
    const historyPath = `/api/v1/weekly/item/${remote[2].protocol}/${remote[2].slug}`;
    const history = await (await request(historyPath, DB)).json();
    expect(history).toMatchObject({ history: [{ attempts: 3, passed: 3, status: "ok", score: 100 }] });
    expect(await (await request("/weekly.md", DB)).text()).toContain("2026-W51");
    await runWeeklyDiscovery(DB, monday + 7 * 86_400_000);
    const previous = await request("/api/v1/weekly/2026-W51", DB);
    expect(await previous.json()).toMatchObject({ audit: latest });
    expect(await (await request("/api/v1/weekly?limit=1", DB)).json()).toMatchObject({
      history: [{ weekLabel: "2026-W52", complete: false }],
    });
    sql.close();
  });
});
