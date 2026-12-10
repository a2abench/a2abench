import { describe, expect, it } from "vitest";
import { runLiveA2ABenchmark, type BenchmarkFetchFn } from "../packages/core/src/a2a-bench-runner";
import type { LiveBenchmarkResult } from "../packages/core/src/types";
import worker, { app } from "../workers/api/src/index";
import type { WorkerEnv } from "../workers/api/src/lib/store";

interface LiveMockDbState {
  agents: Array<Record<string, unknown>>;
  probeRuns: Array<Record<string, unknown>>;
  benchmarkRuns: Array<Record<string, unknown>>;
  a2aTasks: Map<string, Record<string, unknown>>;
}

function createLiveMockD1(state: LiveMockDbState): D1Database {
  const execute = (sql: string, params: unknown[]) => {
    const normalized = sql.replace(/\s+/g, " ").trim();

    if (normalized.startsWith("SELECT * FROM agents WHERE status = 'published'")) {
      return { results: state.agents.filter((a) => a.status === "published") };
    }

    if (normalized.startsWith("UPDATE agents SET p50_ms = ?")) {
      const [p50, p95, tier, lastProbedAt, slug] = params;
      const found = state.agents.find((a) => a.slug === slug);
      if (found) {
        found.p50_ms = p50;
        found.p95_ms = p95;
        if (tier === "L2") found.verification_tier = "L2";
        found.last_probed_at = lastProbedAt;
      }
      return { success: true };
    }

    if (normalized.startsWith("INSERT INTO probe_runs")) {
      state.probeRuns.push({
        agent_slug: params[0],
        card_url: params[1],
        http_status: params[2],
        ttfb_ms: params[3],
        protocol_score: params[4],
        payment_score: params[5],
        checks_json: params[6],
        tls_valid: params[7],
      });
      return { success: true };
    }

    if (normalized.startsWith("INSERT INTO benchmark_runs")) {
      const row = {
        run_id: params[0],
        agent_slug: params[1],
        target_url: params[2],
        resolved_card_url: params[3],
        rpc_endpoint_url: params[4],
        mode: params[5],
        prompt_used: params[6],
        overall_score: params[7],
        grade: params[8],
        score_protocol: params[9],
        score_functionality: params[10],
        score_performance: params[11],
        score_usage: params[12],
        score_security: params[13],
        score_payment: params[14],
        discovery_ttfb_ms: params[15],
        rpc_p50_ms: params[16],
        rpc_p95_ms: params[17],
        rpc_p99_ms: params[18],
        jitter_ms: params[19],
        sse_ttft_ms: params[20],
        success_rate_pct: params[21],
        functional_passed: params[22],
        streaming_passed: params[23],
        cors_supported: params[24],
        x402_detected: params[25],
        auth_challenge_valid: params[26],
        report_json: params[27],
        created_at: params[28],
      };
      const existingIdx = state.benchmarkRuns.findIndex((r) => r.run_id === row.run_id);
      if (existingIdx >= 0) {
        state.benchmarkRuns[existingIdx] = row;
      } else {
        state.benchmarkRuns.unshift(row);
      }
      return { success: true };
    }

    if (normalized.startsWith("SELECT * FROM benchmark_runs WHERE run_id = ?")) {
      const found = state.benchmarkRuns.find((r) => r.run_id === params[0]) ?? null;
      return { first: found };
    }

    if (
      normalized.startsWith("SELECT agent_slug, rpc_p50_ms, rpc_p95_ms") &&
      normalized.includes("FROM benchmark_runs")
    ) {
      const rows = state.benchmarkRuns
        .filter((r) => r.agent_slug !== null && Number(r.success_rate_pct) > 0)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
      return { results: rows.slice(0, 250) };
    }

    if (normalized.includes("FROM benchmark_runs WHERE agent_slug = ?")) {
      const [slug, limit] = params;
      const rows = state.benchmarkRuns
        .filter((r) => r.agent_slug === slug)
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .slice(0, Number(limit) || 20);
      return { results: rows };
    }

    if (normalized.includes("FROM benchmark_runs ORDER BY created_at DESC LIMIT ?")) {
      const [limit] = params;
      const rows = [...state.benchmarkRuns]
        .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
        .slice(0, Number(limit) || 20);
      return { results: rows };
    }

    if (normalized.startsWith("INSERT INTO a2a_tasks")) {
      const [task_id, context_id, method, stateVal, task_json] = params;
      state.a2aTasks.set(String(task_id), {
        task_id,
        context_id,
        method,
        state: stateVal,
        task_json,
      });
      return { success: true };
    }

    if (normalized.startsWith("SELECT task_id, state, task_json FROM a2a_tasks WHERE task_id = ?")) {
      const row = state.a2aTasks.get(String(params[0])) ?? null;
      return { first: row };
    }

    if (normalized.startsWith("UPDATE a2a_tasks SET state = 'canceled'")) {
      const [task_json, task_id] = params;
      const row = state.a2aTasks.get(String(task_id));
      if (row) {
        row.state = "canceled";
        row.task_json = task_json;
      }
      return { success: true };
    }

    return { results: [], success: true };
  };

  const makeStmt = (sql: string, bound: unknown[] = []) => ({
    bind: (...args: unknown[]) => makeStmt(sql, args),
    run: async () => {
      execute(sql, bound);
      return { success: true, meta: {} };
    },
    all: async () => {
      const res = execute(sql, bound);
      return { success: true, results: res.results ?? [], meta: {} };
    },
    first: async () => {
      const res = execute(sql, bound);
      return res.first ?? null;
    },
  });

  return {
    prepare: (sql: string) => makeStmt(sql),
  } as unknown as D1Database;
}

function createLiveTestEnv(withDb: boolean = true) {
  const dbState: LiveMockDbState = {
    agents: [],
    probeRuns: [],
    benchmarkRuns: [],
    a2aTasks: new Map(),
  };

  const ctx = {
    waitUntil: () => {},
    passThroughOnException: () => {},
    props: {},
  } as unknown as ExecutionContext;

  const env: WorkerEnv = {
    DB: withDb ? createLiveMockD1(dbState) : (undefined as unknown as D1Database),
    EMAIL: {
      send: async () => ({ messageId: "mock_msg_id" }),
    } as unknown as SendEmail,
    ASSETS: {
      fetch: async () => new Response("Not Found", { status: 404 }),
    } as unknown as Fetcher,
    SITE_URL: "https://a2abench.com",
    EMAIL_FROM: "noreply@a2abench.com",
    TURNSTILE_SITE_KEY: "0x4AAAAAAGpSceqG5D1ZwEU1",
    TURNSTILE_HOSTNAMES: "a2abench.com,www.a2abench.com",
    X402_MODE: "sandbox",
    X402_NETWORK: "eip155:8453",
    X402_ASSET: "USDC",
    X402_PAY_TO: "0x000000000000000000000000000000000000A2AB",
    X402_FACILITATOR_URL: "https://x402.org/facilitator",
  };

  const appFetcher: BenchmarkFetchFn = async (input, init) => {
    const req =
      input instanceof Request
        ? new Request(input, init)
        : new Request(typeof input === "string" ? input : input.toString(), init);
    return app.fetch(req, env, ctx);
  };

  return { env, dbState, ctx, appFetcher };
}

async function parseSseEvents(response: Response): Promise<Array<Record<string, unknown>>> {
  const text = await response.text();
  const events: Array<Record<string, unknown>> = [];
  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("data:")) continue;
    const payload = trimmed.slice(5).trim();
    if (!payload || payload === "[DONE]") continue;
    events.push(JSON.parse(payload) as Record<string, unknown>);
  }
  return events;
}

describe("A2A v1.0 Reference Server (Card, Wire Conformance, Stateful Tasks & SSE)", () => {
  it("exposes A2A v1.0 Agent Card with supportedInterfaces, streaming=true, and benchmark_agent skill", async () => {
    const { env, ctx } = createLiveTestEnv();

    for (const path of ["/.well-known/agent-card.json", "/.well-known/agent.json"]) {
      const res = await app.fetch(new Request(`https://a2abench.com${path}`), env, ctx);
      expect(res.status).toBe(200);
      const card = (await res.json()) as {
        protocolVersion: string;
        supportedInterfaces: Array<{ url: string; protocolBinding: string; protocolVersion: string }>;
        defaultInputModes: string[];
        defaultOutputModes: string[];
        capabilities: { streaming: boolean; pushNotifications: boolean; stateTransitionHistory: boolean };
        skills: Array<{ id: string }>;
      };

      expect(card.protocolVersion).toBe("1.0");
      expect(card.supportedInterfaces).toEqual(
        expect.arrayContaining([
          {
            url: "https://a2abench.com/a2a/rpc",
            protocolBinding: "JSONRPC",
            protocolVersion: "1.0",
          },
        ])
      );
      expect(card.defaultInputModes).toEqual(["text/plain", "application/json"]);
      expect(card.defaultOutputModes).toEqual(["text/plain", "application/json"]);
      expect(card.capabilities.streaming).toBe(true);
      expect(card.capabilities.pushNotifications).toBe(false);
      expect(card.capabilities.stateTransitionHistory).toBe(true);
      expect(card.skills.map((s) => s.id)).toContain("benchmark_agent");
    }
  });

  it("enforces JSON-RPC 2.0 error codes (-32601 unknown method, -32602 malformed params, -32001 unknown task)", async () => {
    const { env, ctx } = createLiveTestEnv();

    // Unknown method -> HTTP 200 with -32601
    const unknownMethodRes = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: "neg-1", method: "nonexistent/method", params: {} }),
      }),
      env,
      ctx
    );
    expect(unknownMethodRes.status).toBe(200);
    const unknownMethodJson = (await unknownMethodRes.json()) as { error: { code: number; message: string } };
    expect(unknownMethodJson.error.code).toBe(-32601);
    expect(unknownMethodJson.error.message).toContain("Method not found");

    // Malformed message/send params -> HTTP 200 with -32602
    const badParamsRes = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "neg-2",
          method: "message/send",
          params: { invalidFieldOnly: true },
        }),
      }),
      env,
      ctx
    );
    expect(badParamsRes.status).toBe(200);
    const badParamsJson = (await badParamsRes.json()) as { error: { code: number; message: string } };
    expect(badParamsJson.error.code).toBe(-32602);
    expect(badParamsJson.error.message).toContain("params.message.parts");

    // Unknown task ID on tasks/get -> HTTP 200 with -32001
    const missingGetRes = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "neg-3",
          method: "tasks/get",
          params: { id: "task_definitely_unknown_999" },
        }),
      }),
      env,
      ctx
    );
    expect(missingGetRes.status).toBe(200);
    expect(((await missingGetRes.json()) as { error: { code: number } }).error.code).toBe(-32001);

    // Unknown task ID on tasks/cancel -> HTTP 200 with -32001
    const missingCancelRes = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "neg-4",
          method: "tasks/cancel",
          params: { id: "task_definitely_unknown_999" },
        }),
      }),
      env,
      ctx
    );
    expect(missingCancelRes.status).toBe(200);
    expect(((await missingCancelRes.json()) as { error: { code: number } }).error.code).toBe(-32001);
  });

  it("persists tasks to D1 a2a_tasks for real tasks/get and tasks/cancel lifecycle", async () => {
    const { env, dbState, ctx } = createLiveTestEnv();

    // Create task via message/send
    const sendRes = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "life-1",
          method: "message/send",
          params: {
            message: {
              role: "user",
              parts: [{ kind: "text", text: "Recommend best finance x402 agents" }],
            },
          },
        }),
      }),
      env,
      ctx
    );
    expect(sendRes.status).toBe(200);
    const sendJson = (await sendRes.json()) as {
      result: { id: string; status: { state: string }; metadata: { skill: string } };
    };
    const taskId = sendJson.result.id;
    expect(taskId).toMatch(/^task_/);
    expect(sendJson.result.status.state).toBe("completed");
    expect(dbState.a2aTasks.has(taskId)).toBe(true);

    // Retrieve persisted task via tasks/get
    const getRes = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "life-2",
          method: "tasks/get",
          params: { id: taskId },
        }),
      }),
      env,
      ctx
    );
    const getJson = (await getRes.json()) as {
      result: { id: string; status: { state: string }; metadata: { skill: string } };
    };
    expect(getJson.result.id).toBe(taskId);
    expect(getJson.result.status.state).toBe("completed");
    expect(getJson.result.metadata.skill).toBe("recommend_agents");

    // Cancel task via tasks/cancel
    const cancelRes = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "life-3",
          method: "tasks/cancel",
          params: { id: taskId },
        }),
      }),
      env,
      ctx
    );
    const cancelJson = (await cancelRes.json()) as {
      result: { id: string; status: { state: string } };
    };
    expect(cancelJson.result.id).toBe(taskId);
    expect(cancelJson.result.status.state).toBe("canceled");
    expect(dbState.a2aTasks.get(taskId)?.state).toBe("canceled");

    // Subsequent tasks/get reflects canceled state
    const getAfterCancel = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "life-4",
          method: "tasks/get",
          params: { id: taskId },
        }),
      }),
      env,
      ctx
    );
    expect(
      ((await getAfterCancel.json()) as { result: { status: { state: string } } }).result.status.state
    ).toBe("canceled");
  });

  it("streams 3 real JSON-RPC 2.0 SSE events on message/stream and tasks/sendSubscribe", async () => {
    const { env, ctx } = createLiveTestEnv();

    for (const streamMethod of ["message/stream", "tasks/sendSubscribe"]) {
      const res = await app.fetch(
        new Request("https://a2abench.com/a2a/rpc", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify({
            jsonrpc: "2.0",
            id: `sse-${streamMethod}`,
            method: streamMethod,
            params: {
              message: {
                role: "user",
                parts: [{ kind: "text", text: "Recommend best finance x402 agents" }],
              },
            },
          }),
        }),
        env,
        ctx
      );

      expect(res.status).toBe(200);
      expect(res.headers.get("Content-Type")).toBe("text/event-stream; charset=utf-8");

      const events = await parseSseEvents(res);
      expect(events.length).toBe(3);

      const e1 = events[0].result as { type: string; status: { state: string } };
      const e2 = events[1].result as { type: string; artifact: { parts: unknown[] } };
      const e3 = events[2].result as { type: string; status: { state: string }; final: boolean };

      expect(e1.type).toBe("TaskStatusUpdateEvent");
      expect(e1.status.state).toBe("submitted");

      expect(e2.type).toBe("TaskArtifactUpdateEvent");
      expect(e2.artifact.parts.length).toBeGreaterThan(0);

      expect(e3.type).toBe("TaskStatusUpdateEvent");
      expect(e3.status.state).toBe("completed");
      expect(e3.final).toBe(true);
    }
  });

  it("supports a2abench/benchmark RPC method and skill='benchmark_agent' with SSRF protection", async () => {
    const { env, ctx } = createLiveTestEnv();

    // SSRF blocked via RPC
    const ssrfRes = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "bench-ssrf",
          method: "a2abench/benchmark",
          params: { url: "https://169.254.169.254/latest/meta-data" },
        }),
      }),
      env,
      ctx
    );
    expect(ssrfRes.status).toBe(200);
    expect(((await ssrfRes.json()) as { error: { code: number } }).error.code).toBe(-32602);

    // Live self-benchmark via message/send with skill: "benchmark_agent"
    const liveRes = await app.fetch(
      new Request("https://a2abench.com/a2a/rpc", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: "bench-live",
          method: "message/send",
          params: {
            skill: "benchmark_agent",
            url: "https://a2abench.com",
            rounds: 2,
          },
        }),
      }),
      env,
      ctx
    );
    expect(liveRes.status).toBe(200);
    const liveJson = (await liveRes.json()) as {
      result: {
        status: { state: string };
        metadata: { skill: string };
        artifacts: Array<{ parts: Array<{ data?: LiveBenchmarkResult }> }>;
      };
    };
    expect(liveJson.result.status.state).toBe("completed");
    expect(liveJson.result.metadata.skill).toBe("benchmark_agent");
    const benchData = liveJson.result.artifacts[0].parts[0].data!;
    expect(benchData.recommendedTier).toBe("L2");
    expect(benchData.functionality.streamingVerified).toBe(true);
  });
});

describe("End-to-End 6-Stage Live Benchmark Runner against app.fetch (https://a2abench.com)", () => {
  it("passes all 6 stages (Discovery, Wire, Functionality+Keywords, SSE, Performance, CORS/Security)", async () => {
    const { appFetcher } = createLiveTestEnv();

    const result = await runLiveA2ABenchmark({
      targetUrl: "https://a2abench.com",
      prompt: "Recommend best finance x402 agents",
      expectedKeywords: ["algovoi", "finance"],
      rounds: 4,
      testStreaming: true,
      allowLocalhost: false,
      mode: "edge_live",
      agentSlug: "a2abench-live-evaluator",
      fetcher: appFetcher,
    });

    expect(result.stages.length).toBe(6);
    for (const stage of result.stages) {
      expect(stage.status).toBe("pass");
    }

    // 1. Discovery
    expect(result.resolvedCardUrl).toBe("https://a2abench.com/.well-known/agent-card.json");
    expect(result.usage.protocolVersion).toBe("1.0");
    expect(result.usage.declaredSkillsCount).toBeGreaterThanOrEqual(6);

    // 2. Wire conformance
    expect(result.usage.jsonRpcValidEnvelope).toBe(true);
    expect(result.usage.negativeMethodErrorCode).toBe(-32601);
    expect(result.usage.negativeParamsErrorCode).toBe(-32602);

    // 3. Functional execution + stateful tasks/get + custom keyword assertions
    expect(result.functionality.taskExecuted).toBe(true);
    expect(result.functionality.tasksGetVerified).toBe(true);
    expect(result.functionality.nonEmptyOutput).toBe(true);
    expect(result.functionality.assertionsTotal).toBe(2);
    expect(result.functionality.assertionsPassed).toBe(2);

    // 4. Real SSE streaming
    expect(result.functionality.streamingDeclared).toBe(true);
    expect(result.functionality.streamingVerified).toBe(true);
    expect(result.performance.sseTtftMs).not.toBeNull();
    expect(result.performance.sseTtftMs!).toBeGreaterThan(0);
    expect(result.performance.sseEventCount).toBeGreaterThanOrEqual(3);

    // 5. Multi-round performance percentiles
    expect(result.performance.rounds).toBe(4);
    expect(result.performance.samplesMs.length).toBe(4);
    expect(result.performance.minMs).toBeGreaterThan(0);
    expect(result.performance.p50Ms).toBeGreaterThanOrEqual(result.performance.minMs);
    expect(result.performance.p95Ms).toBeGreaterThanOrEqual(result.performance.p50Ms);
    expect(result.performance.p99Ms).toBeGreaterThanOrEqual(result.performance.p95Ms);
    expect(result.performance.jitterMs).toBeGreaterThanOrEqual(0);
    expect(result.performance.successRatePct).toBe(100);

    // 6. CORS preflight & opaque execution hygiene
    expect(result.usage.corsPreflightSupported).toBe(true);
    expect(result.usage.corsAllowOrigin).toBe("*");
    expect(result.usage.opaqueExecutionClean).toBe(true);

    // Executive verdicts & L2 verification tier
    expect(result.recommendedTier).toBe("L2");
    expect(["A+", "A"]).toContain(result.grade);
    expect(result.overallScore).toBeGreaterThanOrEqual(90);
  });
});

describe("Live Benchmark HTTP API, SSRF Guards, D1 Persistence & Telemetry Feedback Loop", () => {
  it("rejects SSRF and non-HTTPS targets on POST /api/v1/benchmark/run with HTTP 400", async () => {
    const { env, ctx } = createLiveTestEnv();

    for (const blockedUrl of [
      "https://127.0.0.1/.well-known/agent-card.json",
      "https://169.254.169.254/latest/meta-data",
      "http://example.com/.well-known/agent-card.json",
    ]) {
      const res = await worker.fetch(
        new Request("https://a2abench.com/api/v1/benchmark/run", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: blockedUrl }),
        }),
        env,
        ctx
      );
      expect(res.status).toBe(400);
      const body = (await res.json()) as { ok: boolean; code: string };
      expect(body.ok).toBe(false);
      expect(body.code).toBe("SSRF_OR_INVALID_URL");
    }
  });

  it("executes self-benchmark via POST /api/v1/benchmark/run, persists to D1, retrieves via GET routes, and feeds telemetry into loadAgents", async () => {
    const { env, dbState, ctx } = createLiveTestEnv();

    const runRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/benchmark/run", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: "https://a2abench.com",
          prompt: "Recommend best finance x402 agents",
          expectedKeywords: ["algovoi", "finance"],
          rounds: 3,
          testStreaming: true,
          authHeader: "Bearer secret-ephemeral-token-never-persisted",
          saveToHistory: true,
        }),
      }),
      env,
      ctx
    );

    expect(runRes.status).toBe(200);
    const runJson = (await runRes.json()) as {
      ok: boolean;
      persisted: boolean;
      runUrl: string;
      result: LiveBenchmarkResult;
      _attribution: { source: string };
    };

    expect(runJson.ok).toBe(true);
    expect(runJson.persisted).toBe(true);
    expect(runJson.runUrl).toBe(`https://a2abench.com/api/v1/benchmark/runs/${runJson.result.runId}`);
    expect(runJson.result.agentSlug).toBe("a2abench-live-evaluator");
    expect(runJson.result.recommendedTier).toBe("L2");
    expect(runJson.result.functionality.streamingVerified).toBe(true);
    expect(runJson.result.functionality.assertionsPassed).toBe(2);
    expect(runJson._attribution.source).toBe("A2ABench");

    // Verify user credential header was NEVER persisted into D1
    expect(dbState.benchmarkRuns.length).toBe(1);
    expect(JSON.stringify(dbState.benchmarkRuns[0])).not.toContain("secret-ephemeral-token-never-persisted");
    expect(dbState.probeRuns.length).toBe(1);

    // Retrieve full persisted run via GET /api/v1/benchmark/runs/:runId
    const getRunRes = await worker.fetch(
      new Request(`https://a2abench.com/api/v1/benchmark/runs/${runJson.result.runId}`),
      env,
      ctx
    );
    expect(getRunRes.status).toBe(200);
    const getRunJson = (await getRunRes.json()) as {
      ok: boolean;
      runId: string;
      result: LiveBenchmarkResult;
      _attribution: { source: string };
    };
    expect(getRunJson.ok).toBe(true);
    expect(getRunJson.runId).toBe(runJson.result.runId);
    expect(getRunJson.result.overallScore).toBe(runJson.result.overallScore);
    expect(getRunJson._attribution.source).toBe("A2ABench");

    // Non-existent runId -> 404
    const notFoundRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/benchmark/runs/run_missing_0000"),
      env,
      ctx
    );
    expect(notFoundRes.status).toBe(404);

    // List recent runs filtered by slug
    const listRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/benchmark/runs?slug=a2abench-live-evaluator&limit=5"),
      env,
      ctx
    );
    expect(listRes.status).toBe(200);
    const listJson = (await listRes.json()) as {
      ok: boolean;
      count: number;
      runs: Array<{ runId: string; agentSlug: string; streamingPassed: boolean; functionalPassed: boolean }>;
    };
    expect(listJson.ok).toBe(true);
    expect(listJson.count).toBe(1);
    expect(listJson.runs[0].runId).toBe(runJson.result.runId);
    expect(listJson.runs[0].agentSlug).toBe("a2abench-live-evaluator");
    expect(listJson.runs[0].streamingPassed).toBe(true);
    expect(listJson.runs[0].functionalPassed).toBe(true);

    // Verify closed live telemetry loop in loadAgents -> GET /api/v1/agents/a2abench-live-evaluator.json
    // Inject a known latency run so we can assert exact overlay values deterministically
    const overlayTs = new Date(Date.now() + 60_000).toISOString();
    dbState.benchmarkRuns.unshift({
      ...dbState.benchmarkRuns[0],
      run_id: "run_telemetry_overlay",
      rpc_p50_ms: 27,
      rpc_p95_ms: 64,
      rpc_p99_ms: 89,
      success_rate_pct: 100,
      created_at: overlayTs,
    });

    const agentRes = await worker.fetch(
      new Request("https://a2abench.com/api/v1/agents/a2abench-live-evaluator.json"),
      env,
      ctx
    );
    expect(agentRes.status).toBe(200);
    const agentJson = (await agentRes.json()) as {
      agent: { p50Ms: number; p95Ms: number; p99Ms: number; lastProbedAt: string; dataSource: string };
    };
    expect(agentJson.agent.dataSource).toBe("automated_probe");
    expect(agentJson.agent.lastProbedAt).toBe(overlayTs);
    expect(agentJson.agent.p50Ms).not.toBe(42);
    expect(agentJson.agent.p95Ms).toBeGreaterThanOrEqual(agentJson.agent.p50Ms);
    expect(agentJson.agent.p99Ms).toBeGreaterThanOrEqual(agentJson.agent.p95Ms);
  });

  it("documents /api/v1/benchmark/run and /api/v1/benchmark/runs/{runId} in OpenAPI and llms.txt", async () => {
    const { env, ctx } = createLiveTestEnv();

    const openapiRes = await worker.fetch(new Request("https://a2abench.com/openapi.json"), env, ctx);
    expect(openapiRes.status).toBe(200);
    const spec = (await openapiRes.json()) as { paths: Record<string, unknown> };
    expect(spec.paths["/api/v1/benchmark/run"]).toBeDefined();
    expect(spec.paths["/api/v1/benchmark/runs"]).toBeDefined();
    expect(spec.paths["/api/v1/benchmark/runs/{runId}"]).toBeDefined();

    const llmsRes = await worker.fetch(new Request("https://a2abench.com/llms.txt"), env, ctx);
    const llmsText = await llmsRes.text();
    expect(llmsText).toContain("/api/v1/benchmark/run");
    expect(llmsText).toContain("/api/v1/benchmark/runs/{runId}");

    const llmsFullRes = await worker.fetch(new Request("https://a2abench.com/llms-full.txt"), env, ctx);
    const llmsFullText = await llmsFullRes.text();
    expect(llmsFullText).toContain("/api/v1/benchmark/run");
    expect(llmsFullText).toContain("/api/v1/benchmark/runs/{runId}");
  });
});

describe("Negative & Edge Remote Agent Behaviors (Mock Fetcher)", () => {
  const sampleValidCard = (origin: string) => ({
    $schema: "https://a2a-protocol.org/schemas/agent-card.json",
    protocolVersion: "1.0",
    name: "Test Remote Agent",
    description: "Synthetic remote A2A test agent for edge-case benchmark testing.",
    version: "1.0.0",
    provider: { organization: "Remote Test Lab", url: origin },
    url: `${origin}/a2a/rpc`,
    supportedInterfaces: [{ url: `${origin}/a2a/rpc`, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: { streaming: false },
    securitySchemes: { oauth2: { type: "oauth2" } },
    skills: [{ id: "echo", name: "Echo Skill", description: "Echoes a test prompt." }],
  });

  it("detects HTTP 402 x402 payment-gated agents cleanly", async () => {
    const origin = "https://paid-agent.example.com";
    const mockFetcher: BenchmarkFetchFn = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/.well-known/agent-card.json")) {
        return new Response(JSON.stringify(sampleValidCard(origin)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if ((init?.method || "GET") === "OPTIONS") {
        return new Response(null, { status: 204, headers: { "Access-Control-Allow-Origin": "*" } });
      }
      return new Response(JSON.stringify({ x402Version: 1, error: "Payment Required" }), {
        status: 402,
        headers: {
          "Content-Type": "application/json",
          "PAYMENT-REQUIRED": btoa(JSON.stringify({ x402Version: 1 })),
        },
      });
    };

    const result = await runLiveA2ABenchmark({
      targetUrl: origin,
      rounds: 2,
      fetcher: mockFetcher,
    });

    expect(result.usage.x402ChallengeDetected).toBe(true);
    expect(result.functionality.authOrPaymentGated).toBe(true);
    expect(result.functionality.taskExecuted).toBe(false);
    expect(result.recommendedTier).toBe("L1");
  });

  it("detects HTTP 401 auth-gated agents cleanly", async () => {
    const origin = "https://auth-agent.example.com";
    const mockFetcher: BenchmarkFetchFn = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/.well-known/agent-card.json")) {
        return new Response(JSON.stringify(sampleValidCard(origin)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if ((init?.method || "GET") === "OPTIONS") {
        return new Response(null, { status: 204 });
      }
      return new Response(JSON.stringify({ error: "Unauthorized: Bearer token required" }), {
        status: 401,
        headers: {
          "Content-Type": "application/json",
          "WWW-Authenticate": 'Bearer realm="a2a-api"',
        },
      });
    };

    const result = await runLiveA2ABenchmark({
      targetUrl: origin,
      rounds: 2,
      fetcher: mockFetcher,
    });

    expect(result.usage.authChallengeClean).toBe(true);
    expect(result.functionality.authOrPaymentGated).toBe(true);
    expect(result.recommendedTier).toBe("L1");
  });

  it("flags stack-trace leaking agents with opaqueExecutionClean === false", async () => {
    const origin = "https://leaky-agent.example.com";
    const mockFetcher: BenchmarkFetchFn = async (input, init) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.toString() : input.url;
      if (url.endsWith("/.well-known/agent-card.json")) {
        return new Response(JSON.stringify(sampleValidCard(origin)), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      if ((init?.method || "GET") === "OPTIONS") {
        return new Response(null, { status: 204 });
      }
      return new Response(
        JSON.stringify({
          jsonrpc: "2.0",
          id: "1",
          error: {
            code: -32603,
            message:
              'Traceback (most recent call last):\n  File "/srv/agent.py", line 42\n  at handleRpc (/srv/app.js:42:11)',
          },
        }),
        { status: 500, headers: { "Content-Type": "application/json" } }
      );
    };

    const result = await runLiveA2ABenchmark({
      targetUrl: origin,
      rounds: 1,
      fetcher: mockFetcher,
    });

    expect(result.usage.opaqueExecutionClean).toBe(false);
    const usageStage = result.stages.find((s) => s.id === "usage_security");
    expect(usageStage?.status).not.toBe("pass");
  });

  it("grades completely unreachable agents as F and L0", async () => {
    const failingFetcher: BenchmarkFetchFn = async () => {
      throw new Error("connect ECONNREFUSED 203.0.113.10:443");
    };

    const result = await runLiveA2ABenchmark({
      targetUrl: "https://unreachable-agent.example.com",
      rounds: 2,
      fetcher: failingFetcher,
    });

    expect(result.grade).toBe("F");
    expect(result.recommendedTier).toBe("L0");
    expect(result.overallScore).toBe(0);
    expect(result.cardInspection).toBeNull();
    expect(result.stages[0].status).toBe("fail");
  });
});
