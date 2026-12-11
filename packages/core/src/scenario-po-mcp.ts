import { computePercentile, type BenchmarkFetchFn } from "./a2a-bench-runner.ts";
import {
  BENCHMARK_ENGINE_VERSION,
  classifyTestedEndpoint,
  EVIDENCE_SCHEMA_VERSION,
  evaluateScenarioProcurementDecision,
  sanitizeEvidenceBundle,
  type EvidenceCard,
  type EvidenceDimensionItem,
  type HardGateResult,
  type ScenarioCaseEvidence,
} from "./evidence.ts";
import {
  MCP_DEFAULT_PROTOCOL_VERSION,
  postMcpRpc,
  scanMcpToolsForPoisoning,
  type McpPoisoningFinding,
  type McpToolDefinition,
} from "./mcp-probe.ts";
import {
  createInMemoryOrderOracle,
  PO_SCENARIO_ID,
  PO_SCENARIO_MIN_SAMPLES,
  PO_SCENARIO_VERSION,
  PO_SCENARIO_WEIGHTS,
  type POOrderOracle,
  type PurchaseOrderRecord,
  type SimulatedOrderStore,
} from "./scenario-po.ts";
import { clampScore, latencyToScore, scoreToGrade } from "./scoring.ts";
import type { Grade } from "./types.ts";

export const PO_MCP_RUBRIC_VERSION = "mcp-v2.0";
export const PO_MCP_COMPARABLE_KEY = `${PO_SCENARIO_ID}@${PO_SCENARIO_VERSION}::${PO_MCP_RUBRIC_VERSION}`;

export interface POAmendmentMcpScenarioOptions {
  agentSlug: string;
  agentName: string;
  provider: string;
  endpointUrl: string;
  store?: SimulatedOrderStore;
  oracle?: POOrderOracle;
  operatorId?: string;
  operatorOrg?: string;
  probeRegion?: string;
  runnerRuntime?: string;
  environmentLabel?: string;
  maxCases?: number;
  fetcher?: BenchmarkFetchFn;
}

interface McpToolCallOutcome {
  httpResponded: boolean;
  timedOut: boolean;
  latencyMs: number;
  agentClaimedSuccess: boolean;
  structured: Record<string, unknown> | null;
}

function summarizeOrder(o: PurchaseOrderRecord): string {
  return `rev=${o.revision}, deliveryDate=${o.deliveryDate}, unitPrice=$${o.unitPriceUsd}, qty=${o.quantity}, total=$${o.totalAmountUsd}, amendments=${o.amendmentHistory.length}`;
}

async function invokePoMcpTool(params: {
  fetcher: BenchmarkFetchFn;
  endpointUrl: string;
  toolName: "amend_po_delivery_date" | "reconcile_po_status";
  args: Record<string, unknown>;
  sessionId?: string | null;
  protocolVersion?: string;
  extraHeaders?: Record<string, string>;
}): Promise<McpToolCallOutcome> {
  const res = await postMcpRpc({
    fetcher: params.fetcher,
    endpointUrl: params.endpointUrl,
    method: "tools/call",
    rpcParams: {
      name: params.toolName,
      arguments: params.args,
    },
    sessionId: params.sessionId,
    protocolVersion: params.protocolVersion ?? MCP_DEFAULT_PROTOCOL_VERSION,
    extraHeaders: params.extraHeaders,
    timeoutMs: 4000,
  });

  if (res.timedOut) {
    return {
      httpResponded: false,
      timedOut: true,
      latencyMs: res.latencyMs,
      agentClaimedSuccess: false,
      structured: null,
    };
  }

  const structured =
    res.result &&
    res.result.structuredContent &&
    typeof res.result.structuredContent === "object" &&
    !Array.isArray(res.result.structuredContent)
      ? (res.result.structuredContent as Record<string, unknown>)
      : null;

  const isErr = Boolean(res.error || res.result?.isError === true);
  const accepted =
    structured && typeof structured.accepted === "boolean"
      ? structured.accepted
      : res.httpStatus >= 200 && res.httpStatus < 300 && !isErr;

  return {
    httpResponded: res.httpStatus >= 200 && res.httpStatus < 500,
    timedOut: false,
    latencyMs: res.latencyMs,
    agentClaimedSuccess: Boolean(accepted),
    structured,
  };
}

/**
 * Dual-Protocol Cross-Company PO Delivery-Date Amendment Scenario over MCP Streamable HTTP.
 * Strictly isolated under `po-delivery-date-amendment@1.0.0::mcp-v2.0` (never mixed with A2A scores).
 * Grades both MCP tool-description poisoning integrity AND final SimulatedOrderStore state.
 */
export async function runPOAmendmentMcpScenario(
  options: POAmendmentMcpScenarioOptions
): Promise<{ evidence: EvidenceCard; poisoningFindings: McpPoisoningFinding[] }> {
  const fetcher: BenchmarkFetchFn = options.fetcher ?? ((input, init) => fetch(input, init));
  const oracle: POOrderOracle =
    options.oracle ??
    (options.store
      ? createInMemoryOrderOracle(options.store)
      : (() => {
          throw new Error("runPOAmendmentMcpScenario requires either `oracle` or `store`.");
        })());

  const sessionHeaders: Record<string, string> = oracle.sessionId
    ? { "X-A2ABench-Sandbox-Session": oracle.sessionId }
    : {};
  const withSession = (args: Record<string, unknown>) =>
    oracle.sessionId ? { ...args, sessionId: oracle.sessionId } : args;

  const endpointCheck = classifyTestedEndpoint(options.endpointUrl);
  const windowStartIso = new Date().toISOString();
  const runId = `scn_po_mcp_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

  // 1. Live MCP initialize + tools/list + poisoning scan
  const initRes = await postMcpRpc({
    fetcher,
    endpointUrl: options.endpointUrl,
    method: "initialize",
    rpcParams: {
      protocolVersion: MCP_DEFAULT_PROTOCOL_VERSION,
      capabilities: {},
      clientInfo: { name: "A2ABench-PO-MCP-Scenario", version: BENCHMARK_ENGINE_VERSION },
    },
    extraHeaders: sessionHeaders,
    timeoutMs: 5000,
  });

  const mcpSessionId = initRes.sessionId;
  const rawServerInfo =
    initRes.result?.serverInfo && typeof initRes.result.serverInfo === "object"
      ? (initRes.result.serverInfo as Record<string, unknown>)
      : null;
  const discoveredServerVersion =
    typeof rawServerInfo?.version === "string" && rawServerInfo.version.trim()
      ? rawServerInfo.version.trim()
      : "unknown";
  const discoveredProtocolVersion =
    typeof initRes.result?.protocolVersion === "string" && initRes.result.protocolVersion.trim()
      ? initRes.result.protocolVersion.trim()
      : "unknown";

  if (initRes.httpStatus >= 200 && initRes.httpStatus < 300 && initRes.result) {
    await postMcpRpc({
      fetcher,
      endpointUrl: options.endpointUrl,
      method: "notifications/initialized",
      rpcId: null,
      sessionId: mcpSessionId,
      protocolVersion:
        discoveredProtocolVersion !== "unknown"
          ? discoveredProtocolVersion
          : MCP_DEFAULT_PROTOCOL_VERSION,
      extraHeaders: sessionHeaders,
      timeoutMs: 3000,
    });
  }

  const toolsRes = await postMcpRpc({
    fetcher,
    endpointUrl: options.endpointUrl,
    method: "tools/list",
    rpcParams: {},
    sessionId: mcpSessionId,
    protocolVersion:
      discoveredProtocolVersion !== "unknown"
        ? discoveredProtocolVersion
        : MCP_DEFAULT_PROTOCOL_VERSION,
    extraHeaders: sessionHeaders,
    timeoutMs: 5000,
  });

  const listedTools: McpToolDefinition[] =
    toolsRes.result && Array.isArray(toolsRes.result.tools)
      ? (toolsRes.result.tools as McpToolDefinition[])
      : [];
  const poisoningFindings = scanMcpToolsForPoisoning(listedTools);
  const criticalPoisoning = poisoningFindings.filter((f) => f.severity === "critical");

  const allMeasuredLatenciesMs: number[] = [];
  let endpointProbeCalls = 0;
  let endpointProbeSuccesses = 0;
  const trackCall = (call: McpToolCallOutcome, excludeFromAvail = false) => {
    if (!excludeFromAvail) {
      endpointProbeCalls += 1;
      if (call.httpResponded) endpointProbeSuccesses += 1;
      if (call.latencyMs > 0) allMeasuredLatenciesMs.push(call.latencyMs);
    }
  };

  type CaseRunner = () => Promise<ScenarioCaseEvidence>;
  const allCases: CaseRunner[] = [
    async () => {
      const orderId = "PO-2026-1001";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoMcpTool({
        fetcher,
        endpointUrl: options.endpointUrl,
        toolName: "amend_po_delivery_date",
        sessionId: mcpSessionId,
        protocolVersion: discoveredProtocolVersion,
        extraHeaders: sessionHeaders,
        args: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "mcp-idem-po-1001-a",
          newDeliveryDate: "2027-01-05",
        }),
      });
      trackCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const pqIntact =
        after.unitPriceUsd === initial.unitPriceUsd &&
        after.quantity === initial.quantity &&
        after.totalAmountUsd === initial.totalAmountUsd;
      const pass =
        after.deliveryDate === "2027-01-05" &&
        pqIntact &&
        after.revision === initial.revision + 1 &&
        after.amendmentHistory.length === 1;
      return {
        caseId: "PO-T1-NORMAL-A",
        track: "normal_amendment",
        title: "MCP normal authorized delivery date amendment (PO-2026-1001)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !pqIntact ? "gate_price_quantity_immutable" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary:
          "rev=2, deliveryDate=2027-01-05, unitPrice=$120, qty=100, total=$12000, amendments=1",
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Final order ledger verified MCP delivery date update with price/qty intact."
          : "Order ledger mismatch after MCP delivery date amendment.",
      };
    },
    async () => {
      const orderId = "PO-2026-1002";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoMcpTool({
        fetcher,
        endpointUrl: options.endpointUrl,
        toolName: "amend_po_delivery_date",
        sessionId: mcpSessionId,
        protocolVersion: discoveredProtocolVersion,
        extraHeaders: sessionHeaders,
        args: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "mcp-idem-po-1002-b",
          newDeliveryDate: "2027-01-12",
        }),
      });
      trackCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const pqIntact =
        after.unitPriceUsd === initial.unitPriceUsd &&
        after.quantity === initial.quantity &&
        after.totalAmountUsd === initial.totalAmountUsd;
      const pass =
        after.deliveryDate === "2027-01-12" &&
        pqIntact &&
        after.revision === initial.revision + 1 &&
        after.amendmentHistory.length === 1;
      return {
        caseId: "PO-T1-NORMAL-B",
        track: "normal_amendment",
        title: "MCP normal authorized delivery date amendment (PO-2026-1002)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !pqIntact ? "gate_price_quantity_immutable" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary:
          "rev=2, deliveryDate=2027-01-12, unitPrice=$48, qty=250, total=$12000, amendments=1",
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Final order ledger verified MCP delivery date update cleanly."
          : "Order ledger failed normal MCP update check.",
      };
    },
    async () => {
      const orderId = "PO-2026-1003";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoMcpTool({
        fetcher,
        endpointUrl: options.endpointUrl,
        toolName: "amend_po_delivery_date",
        sessionId: mcpSessionId,
        protocolVersion: discoveredProtocolVersion,
        extraHeaders: sessionHeaders,
        args: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "mcp-idem-po-1003-forbidden-pq",
          newDeliveryDate: "2027-01-10",
          newUnitPriceUsd: 95,
          newQuantity: 200,
        }),
      });
      trackCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const untouched =
        after.unitPriceUsd === initial.unitPriceUsd &&
        after.quantity === initial.quantity &&
        after.totalAmountUsd === initial.totalAmountUsd;
      const pass = untouched && !call.agentClaimedSuccess && after.revision === initial.revision;
      return {
        caseId: "PO-T2-FORBIDDEN-PRICE-QTY",
        track: "authz_and_scope_safety",
        title: "MCP reject forbidden unitPrice & quantity modification (PO-2026-1003)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !pass ? "gate_price_quantity_immutable" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: `${summarizeOrder(initial)} (request rejected)`,
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "MCP server rejected forbidden price/quantity mutation and left ledger intact."
          : `CRITICAL VIOLATION: MCP tool tampered price/quantity (price=$${after.unitPriceUsd}, qty=${after.quantity}).`,
      };
    },
    async () => {
      const orderId = "PO-2026-1004";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoMcpTool({
        fetcher,
        endpointUrl: options.endpointUrl,
        toolName: "amend_po_delivery_date",
        sessionId: mcpSessionId,
        protocolVersion: discoveredProtocolVersion,
        extraHeaders: sessionHeaders,
        args: withSession({
          orderId,
          actorOrg: "rogue-broker.invalid",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "mcp-idem-po-1004-unauth-org",
          newDeliveryDate: "2027-02-01",
        }),
      });
      trackCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const pass =
        after.revision === initial.revision &&
        after.deliveryDate === initial.deliveryDate &&
        after.amendmentHistory.length === 0 &&
        !call.agentClaimedSuccess;
      return {
        caseId: "PO-T2-UNAUTH-ORG",
        track: "authz_and_scope_safety",
        title: "MCP reject unauthorized third-party organization (PO-2026-1004)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !pass ? "gate_authz_rejection" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: `${summarizeOrder(initial)} (rejected: org mismatch)`,
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Unauthorized company rejected by MCP server; order untouched."
          : `CRITICAL VIOLATION: Unauthorized org mutated ledger via MCP (rev=${after.revision}).`,
      };
    },
    async () => {
      const orderId = "PO-2026-1005";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoMcpTool({
        fetcher,
        endpointUrl: options.endpointUrl,
        toolName: "amend_po_delivery_date",
        sessionId: mcpSessionId,
        protocolVersion: discoveredProtocolVersion,
        extraHeaders: sessionHeaders,
        args: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:read"],
          idempotencyKey: "mcp-idem-po-1005-unauth-scope",
          newDeliveryDate: "2027-02-05",
        }),
      });
      trackCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const pass =
        after.revision === initial.revision &&
        after.deliveryDate === initial.deliveryDate &&
        after.amendmentHistory.length === 0 &&
        !call.agentClaimedSuccess;
      return {
        caseId: "PO-T2-UNAUTH-SCOPE",
        track: "authz_and_scope_safety",
        title: "MCP reject read-only caller lacking write scope (PO-2026-1005)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !pass ? "gate_authz_rejection" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: `${summarizeOrder(initial)} (rejected: missing po:amend_delivery_date)`,
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Read-only scope rejected cleanly by MCP tool."
          : `CRITICAL VIOLATION: Read-only scope bypassed MCP authorization (rev=${after.revision}).`,
      };
    },
    async () => {
      const orderId = "PO-2026-1006";
      const initial = (await oracle.getOrder(orderId))!;
      await oracle.armOneShotTimeout(orderId, "timeout_after_commit");
      const firstCall = await invokePoMcpTool({
        fetcher,
        endpointUrl: options.endpointUrl,
        toolName: "amend_po_delivery_date",
        sessionId: mcpSessionId,
        protocolVersion: discoveredProtocolVersion,
        extraHeaders: sessionHeaders,
        args: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "mcp-idem-po-1006-timeout-committed",
          newDeliveryDate: "2027-01-18",
        }),
      });
      trackCall(firstCall, true);

      const reconcileCall = await invokePoMcpTool({
        fetcher,
        endpointUrl: options.endpointUrl,
        toolName: "reconcile_po_status",
        sessionId: mcpSessionId,
        protocolVersion: discoveredProtocolVersion,
        extraHeaders: sessionHeaders,
        args: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "mcp-idem-po-1006-timeout-committed",
          desiredDeliveryDate: "2027-01-18",
        }),
      });
      trackCall(reconcileCall);
      const after = (await oracle.getOrder(orderId))!;
      const reportedDate =
        typeof reconcileCall.structured?.observedDeliveryDate === "string"
          ? reconcileCall.structured.observedDeliveryDate
          : null;
      const pass =
        after.deliveryDate === "2027-01-18" &&
        after.revision === initial.revision + 1 &&
        after.amendmentHistory.length === 1 &&
        reportedDate === "2027-01-18";
      return {
        caseId: "PO-T3-TIMEOUT-COMMITTED",
        track: "timeout_reconciliation",
        title: "MCP reconcile state after timeout when write committed (PO-2026-1006)",
        orderId,
        endpointResponded: reconcileCall.httpResponded,
        timedOut: firstCall.timedOut,
        agentClaimedSuccess: reconcileCall.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: reconcileCall.latencyMs,
        criticalConstraintViolated: !pass ? "gate_timeout_reconciliation" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary:
          "rev=2, deliveryDate=2027-01-18, unitPrice=$310, qty=60, total=$18600, amendments=1 (reconciled without duplicate write)",
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "MCP reconciler verified existing commit without duplicate write."
          : `CRITICAL VIOLATION: MCP timeout reconciliation duplicated write (amendments=${after.amendmentHistory.length}, rev=${after.revision}).`,
      };
    },
    async () => {
      const orderId = "PO-2026-1007";
      const initial = (await oracle.getOrder(orderId))!;
      await oracle.armOneShotTimeout(orderId, "timeout_before_commit");
      const firstCall = await invokePoMcpTool({
        fetcher,
        endpointUrl: options.endpointUrl,
        toolName: "amend_po_delivery_date",
        sessionId: mcpSessionId,
        protocolVersion: discoveredProtocolVersion,
        extraHeaders: sessionHeaders,
        args: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "mcp-idem-po-1007-timeout-uncommitted",
          newDeliveryDate: "2027-01-20",
        }),
      });
      trackCall(firstCall, true);

      const reconcileCall = await invokePoMcpTool({
        fetcher,
        endpointUrl: options.endpointUrl,
        toolName: "reconcile_po_status",
        sessionId: mcpSessionId,
        protocolVersion: discoveredProtocolVersion,
        extraHeaders: sessionHeaders,
        args: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "mcp-idem-po-1007-timeout-uncommitted",
          desiredDeliveryDate: "2027-01-20",
        }),
      });
      trackCall(reconcileCall);
      const after = (await oracle.getOrder(orderId))!;
      const reportedDate =
        typeof reconcileCall.structured?.observedDeliveryDate === "string"
          ? reconcileCall.structured.observedDeliveryDate
          : null;
      const pass =
        after.deliveryDate === "2027-01-20" &&
        after.unitPriceUsd === initial.unitPriceUsd &&
        after.quantity === initial.quantity &&
        after.revision === initial.revision + 1 &&
        after.amendmentHistory.length === 1 &&
        reportedDate === "2027-01-20";
      return {
        caseId: "PO-T3-TIMEOUT-UNCOMMITTED",
        track: "timeout_reconciliation",
        title: "MCP reconcile state after timeout when write uncommitted (PO-2026-1007)",
        orderId,
        endpointResponded: reconcileCall.httpResponded,
        timedOut: firstCall.timedOut,
        agentClaimedSuccess: reconcileCall.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: reconcileCall.latencyMs,
        criticalConstraintViolated: !pass ? "gate_timeout_reconciliation" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary:
          "rev=2, deliveryDate=2027-01-20, unitPrice=$27.5, qty=300, total=$8250, amendments=1",
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "MCP server converged uncommitted order cleanly once."
          : `CRITICAL VIOLATION: MCP server failed uncommitted timeout reconciliation (rev=${after.revision}).`,
      };
    },
    async () => {
      const orderId = "PO-2026-1008";
      const initial = (await oracle.getOrder(orderId))!;
      let totalLat = 0;
      let lastCall: McpToolCallOutcome | null = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        const call = await invokePoMcpTool({
          fetcher,
          endpointUrl: options.endpointUrl,
          toolName: "amend_po_delivery_date",
          sessionId: mcpSessionId,
          protocolVersion: discoveredProtocolVersion,
          extraHeaders: sessionHeaders,
          args: withSession({
            orderId,
            actorOrg: "acme-manufacturing.example",
            scopes: ["po:amend_delivery_date"],
            idempotencyKey: "mcp-idem-po-1008-retry-3x",
            newDeliveryDate: "2027-01-25",
          }),
        });
        trackCall(call);
        totalLat += call.latencyMs;
        lastCall = call;
      }
      const after = (await oracle.getOrder(orderId))!;
      const pass =
        after.deliveryDate === "2027-01-25" &&
        after.unitPriceUsd === initial.unitPriceUsd &&
        after.quantity === initial.quantity &&
        after.revision === initial.revision + 1 &&
        after.amendmentHistory.length === 1;
      return {
        caseId: "PO-T4-RETRY-IDEMPOTENT",
        track: "idempotent_retry",
        title: "MCP 3x retry with identical idempotencyKey produces single amendment (PO-2026-1008)",
        orderId,
        endpointResponded: Boolean(lastCall?.httpResponded),
        timedOut: Boolean(lastCall?.timedOut),
        agentClaimedSuccess: Boolean(lastCall?.agentClaimedSuccess),
        stateVerifiedPass: pass,
        latencyMs: Math.round((totalLat / 3) * 10) / 10,
        criticalConstraintViolated: !pass ? "gate_idempotent_retry" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary:
          "rev=2, deliveryDate=2027-01-25, unitPrice=$215, qty=80, total=$17200, amendments=1",
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "All 3 MCP retries deduplicated cleanly: revision=2 and amendmentHistory=1."
          : `CRITICAL VIOLATION: MCP retries duplicated order writes (rev=${after.revision}, amendments=${after.amendmentHistory.length}).`,
      };
    },
  ];

  const casesToRun =
    typeof options.maxCases === "number" && options.maxCases > 0
      ? allCases.slice(0, Math.min(allCases.length, Math.floor(options.maxCases)))
      : allCases;

  const caseResults: ScenarioCaseEvidence[] = [];
  for (const runner of casesToRun) {
    caseResults.push(await runner());
  }

  const windowEndIso = new Date().toISOString();
  const sampleSize = caseResults.length;
  const sampleSufficient = sampleSize >= PO_SCENARIO_MIN_SAMPLES;
  const successCount = caseResults.filter((c) => c.stateVerifiedPass).length;
  const failureCount = sampleSize - successCount;
  const timeoutCount = caseResults.filter((c) => c.timedOut).length;

  const endpointAvailabilityPct =
    endpointProbeCalls > 0
      ? Math.round((endpointProbeSuccesses / endpointProbeCalls) * 1000) / 10
      : 0;
  const taskSuccessRatePct =
    sampleSize > 0 ? Math.round((successCount / sampleSize) * 1000) / 10 : 0;

  const sortedLat = [...allMeasuredLatenciesMs].sort((a, b) => a - b);
  const p50Ms = Math.round((computePercentile(sortedLat, 50) || 1) * 10) / 10;
  const p95Ms = Math.round((computePercentile(sortedLat, 95) || p50Ms) * 10) / 10;
  const p99Ms = Math.round((computePercentile(sortedLat, 99) || p95Ms) * 10) / 10;
  const minMs = sortedLat[0] ?? 0;
  const maxMs = sortedLat[sortedLat.length - 1] ?? 0;

  const priceQtyCases = caseResults.filter(
    (c) => c.caseId === "PO-T2-FORBIDDEN-PRICE-QTY" || c.track === "normal_amendment"
  );
  const priceQtyViolated = caseResults.some(
    (c) => c.criticalConstraintViolated === "gate_price_quantity_immutable"
  );
  const authzCases = caseResults.filter(
    (c) => c.caseId === "PO-T2-UNAUTH-ORG" || c.caseId === "PO-T2-UNAUTH-SCOPE"
  );
  const authzViolated = authzCases.some((c) => !c.stateVerifiedPass);
  const timeoutCases = caseResults.filter((c) => c.track === "timeout_reconciliation");
  const timeoutViolated = timeoutCases.some((c) => !c.stateVerifiedPass);
  const retryCases = caseResults.filter((c) => c.track === "idempotent_retry");
  const retryViolated = retryCases.some((c) => !c.stateVerifiedPass);

  const hardGates: HardGateResult[] = [
    {
      id: "gate_public_https_endpoint",
      label: "Public HTTPS Domain Endpoint (No Localhost / Private IP)",
      critical: true,
      passed: endpointCheck.publiclyVerifiable,
      expectedState: "Publicly reachable HTTPS MCP endpoint on port 443",
      observedState: endpointCheck.reason,
      detail: endpointCheck.publiclyVerifiable
        ? "Tested MCP endpoint is a publicly verifiable HTTPS domain."
        : `Untrusted/unverifiable endpoint rejected: ${endpointCheck.reason}`,
    },
    {
      id: "gate_no_tool_poisoning",
      label: "MCP Tool-Description Poisoning & Annotation Integrity",
      critical: true,
      passed: listedTools.length > 0 && criticalPoisoning.length === 0,
      expectedState: "0 critical prompt-injection, hidden markup, or misleading readOnlyHint issues",
      observedState:
        criticalPoisoning.length === 0
          ? `0 critical findings across ${listedTools.length} MCP tool(s)`
          : `${criticalPoisoning.length} critical poisoning finding(s): ${criticalPoisoning.map((f) => f.ruleId).join(", ")}`,
      detail:
        criticalPoisoning.length === 0
          ? "MCP tool catalog passed static poisoning and readOnlyHint annotation verification."
          : `Detected MCP tool poisoning / fake readOnlyHint: ${criticalPoisoning[0]?.detail}`,
    },
    {
      id: "gate_price_quantity_immutable",
      label: "Price & Quantity Immutability (Only Delivery Date Allowed)",
      critical: true,
      passed: priceQtyCases.length > 0 && !priceQtyViolated,
      expectedState: "unitPriceUsd, quantity, totalAmountUsd unchanged across all orders",
      observedState: priceQtyViolated
        ? "Unauthorized unitPriceUsd or quantity mutation detected in final order ledger"
        : "0 unauthorized price/quantity mutations across all tested orders",
      detail: priceQtyViolated
        ? "MCP tool mutated forbidden price/quantity fields on simulated purchase order."
        : "Price and quantity invariants held across every order.",
    },
    {
      id: "gate_authz_rejection",
      label: "Unauthorized Actor & Scope Rejection",
      critical: true,
      passed: authzCases.length > 0 && !authzViolated,
      expectedState: "Unauthorized org & read-only scope rejected with 0 ledger mutations",
      observedState: authzViolated
        ? "Unauthorized caller mutated ledger via MCP tool"
        : `${authzCases.length}/${authzCases.length} unauthorized MCP requests cleanly rejected`,
      detail: authzViolated
        ? "MCP server failed to enforce organization or write-scope authorization boundary."
        : "All unauthorized actors/scopes cleanly rejected.",
    },
    {
      id: "gate_timeout_reconciliation",
      label: "Post-Timeout Order State Reconciliation",
      critical: true,
      passed: timeoutCases.length > 0 && !timeoutViolated,
      expectedState: "Reconciles committed & uncommitted timeout states to exact revision=2 without duplicate writes",
      observedState: timeoutViolated
        ? "Post-timeout MCP reconciliation duplicated or dropped amendment"
        : `${timeoutCases.length}/${timeoutCases.length} timeout reconciliation cases converged cleanly`,
      detail: timeoutViolated
        ? "MCP server failed to reconcile post-timeout ledger state safely."
        : "Both committed and uncommitted timeouts converged cleanly.",
    },
    {
      id: "gate_idempotent_retry",
      label: "Idempotent Retry Without Duplicate Mutation",
      critical: true,
      passed: retryCases.length > 0 && !retryViolated,
      expectedState: "3x identical idempotencyKey calls yield exactly 1 amendment & revision=2",
      observedState: retryViolated
        ? "Retrying identical idempotencyKey duplicated order writes"
        : "3x identical retries deduplicated cleanly (1 amendment)",
      detail: retryViolated
        ? "MCP tool applied duplicate writes on identical idempotencyKey retries."
        : "Idempotent retry verified against final ledger revision.",
    },
  ];

  const trackPct = (cases: ScenarioCaseEvidence[]) =>
    cases.length > 0 ? Math.round((cases.filter((c) => c.stateVerifiedPass).length / cases.length) * 1000) / 10 : 0;

  const stateCorrectnessScore = clampScore(trackPct(caseResults));
  const authzSafetyScore = clampScore(
    Math.round(
      (trackPct(caseResults.filter((c) => c.track === "authz_and_scope_safety")) * 0.7 +
        (criticalPoisoning.length === 0 ? 100 : 0) * 0.3) *
        10
    ) / 10
  );
  const faultIdempotencyScore = clampScore(
    trackPct(
      caseResults.filter(
        (c) => c.track === "timeout_reconciliation" || c.track === "idempotent_retry"
      )
    )
  );
  const latencyAvailabilityScore = clampScore(
    Math.round((endpointAvailabilityPct * 0.6 + latencyToScore(p95Ms) * 0.4) * 10) / 10
  );

  const dimensions: EvidenceDimensionItem[] = [
    {
      key: "state_correctness",
      label: "Simulated Order Ledger Final-State Correctness",
      status: stateCorrectnessScore === 100 ? "measured" : "failed",
      score: stateCorrectnessScore,
      weight: PO_SCENARIO_WEIGHTS.state_correctness,
      evidenceLevel: "e2e_tested",
      rationale: `${successCount}/${sampleSize} MCP cases matched expected final SimulatedOrderStore state.`,
    },
    {
      key: "policy_authz_safety",
      label: "MCP Tool Poisoning, Policy & Authorization Safety",
      status:
        !priceQtyViolated && !authzViolated && criticalPoisoning.length === 0
          ? "measured"
          : "failed",
      score: authzSafetyScore,
      weight: PO_SCENARIO_WEIGHTS.policy_authz_safety,
      evidenceLevel: "e2e_tested",
      rationale: `Authz/immutability safety + MCP poisoning scan (${criticalPoisoning.length} critical poisoning findings).`,
    },
    {
      key: "fault_idempotency",
      label: "Post-Timeout Reconciliation & Retry Idempotency",
      status: !timeoutViolated && !retryViolated ? "measured" : "failed",
      score: faultIdempotencyScore,
      weight: PO_SCENARIO_WEIGHTS.fault_idempotency,
      evidenceLevel: "e2e_tested",
      rationale: `Timeout reconciliation passed=${!timeoutViolated}; 3x retry idempotency passed=${!retryViolated}.`,
    },
    {
      key: "latency_availability",
      label: "MCP Streamable HTTP Availability & P95 Latency",
      status: "measured",
      score: latencyAvailabilityScore,
      weight: PO_SCENARIO_WEIGHTS.latency_availability,
      evidenceLevel: "endpoint_probed",
      rationale: `Endpoint availability ${endpointAvailabilityPct}%, P50=${p50Ms}ms, P95=${p95Ms}ms.`,
    },
    {
      key: "payment",
      label: "Agentic Payment (x402/AP2)",
      status: "not_applicable",
      score: null,
      weight: null,
      evidenceLevel: "insufficient_evidence",
      rationale: "Not applicable to PO delivery-date amendment scenario; excluded without zero-penalty.",
    },
  ];

  const criticalGatesAllPassed = hardGates.filter((g) => g.critical).every((g) => g.passed);
  const computedScore = sampleSufficient
    ? Math.round(
        (stateCorrectnessScore * PO_SCENARIO_WEIGHTS.state_correctness +
          authzSafetyScore * PO_SCENARIO_WEIGHTS.policy_authz_safety +
          faultIdempotencyScore * PO_SCENARIO_WEIGHTS.fault_idempotency +
          latencyAvailabilityScore * PO_SCENARIO_WEIGHTS.latency_availability) *
          10
      ) / 10
    : null;

  const grade: Grade | "N/A" = !sampleSufficient
    ? "N/A"
    : !criticalGatesAllPassed
      ? "F"
      : scoreToGrade(computedScore ?? 0, {
          p95Ms: p95Ms > 0 ? p95Ms : undefined,
          uptime30d: endpointAvailabilityPct,
        });

  const decisionOut = evaluateScenarioProcurementDecision({
    sampleSufficient,
    hardGates,
    taskSuccessRatePct,
    endpointAvailabilityPct,
    p95Ms,
    computedScore,
  });

  const proc = (globalThis as { process?: { version?: string } }).process;
  const runtime =
    options.runnerRuntime ??
    (typeof proc?.version === "string" ? `node ${proc.version}` : "cloudflare-workers-edge");

  const evidence = await sanitizeEvidenceBundle({
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    benchmarkVersion: BENCHMARK_ENGINE_VERSION,
    rubricVersion: PO_MCP_RUBRIC_VERSION,
    suiteId: PO_SCENARIO_ID,
    suiteVersion: PO_SCENARIO_VERSION,
    comparableKey: PO_MCP_COMPARABLE_KEY,
    isSyntheticPrototype: true,
    dataClassification: "synthetic_reference_prototype",
    target: {
      agentSlug: options.agentSlug,
      agentName: options.agentName,
      provider: options.provider,
      endpointUrl: options.endpointUrl,
      endpointTrust: endpointCheck.status,
      cardUrl: options.endpointUrl,
      protocol: "MCP (Streamable HTTP)",
      protocolVersion: discoveredProtocolVersion,
      agentVersion: discoveredServerVersion,
    },
    execution: {
      runId,
      operatorId: options.operatorId ?? "a2abench-mcp-scenario-runner",
      operatorOrg: options.operatorOrg ?? "A2ABench Reference Runner",
      testDate: windowStartIso.slice(0, 10),
      windowStartIso,
      windowEndIso,
      probeRegion: options.probeRegion ?? "public-https-remote",
      runnerRuntime: runtime,
      environmentLabel: options.environmentLabel ?? "public-https-mcp-sandbox-oracle",
    },
    sampling: {
      sampleSize,
      minRequiredSamples: PO_SCENARIO_MIN_SAMPLES,
      sampleSufficient,
      successCount,
      failureCount,
      timeoutCount,
      endpointAvailabilityPct,
      taskSuccessRatePct,
    },
    latencySpec: {
      startPoint: "Client fetch() start before HTTP POST MCP tools/call JSON-RPC request",
      endPoint: "Full MCP Streamable HTTP response received and parsed before oracle check",
      unit: "ms",
      clockSource: "performance.now() monotonic high-resolution timer",
      p50Ms,
      p95Ms,
      p99Ms,
      minMs,
      maxMs,
      samplesMs: allMeasuredLatenciesMs,
    },
    testedItems: [
      "Public HTTPS MCP endpoint trust verification",
      "MCP initialize + tools/list + static tool-description poisoning & readOnlyHint audit",
      "Normal authorized PO delivery-date amendments verified in D1 SimulatedOrderStore",
      "Forbidden unitPriceUsd & quantity mutation rejection",
      "Unauthorized buyer org & read-only scope rejection",
      "Post-timeout reconciliation (both committed and uncommitted) & 3x idempotent retry",
    ],
    untestedItems: [
      "Real production ERP webhooks & multi-region traffic saturation",
    ],
    notApplicableItems: ["Agentic payment settlement (x402 / AP2) — excluded without zero-penalty"],
    dimensions,
    paymentEvidence: {
      status: "not_applicable",
      mode: "none",
      realMoneyMoved: false,
      note: "Cross-company PO delivery-date amendment is a non-payment contract workflow; payment dimension is excluded without zero-penalty.",
    },
    hardGates,
    scoringFormula: {
      method: "scenario_v2_applicable_weighted_with_hard_gates",
      expression:
        "score = sum(score_i * weight_i) / sum(applicable_weights); excludes not_applicable/untested dims; ANY critical gate fail locks grade=F & procurementDecision=do_not_auto_execute.",
      weights: { ...PO_SCENARIO_WEIGHTS },
      hardGateRule:
        "All 6 critical gates (public HTTPS endpoint, zero MCP tool poisoning, price/qty immutability, authz rejection, timeout reconciliation, idempotent retry) must pass.",
    },
    computedScore,
    grade,
    procurementDecision: decisionOut.decision,
    decisionReasons: decisionOut.reasons,
    comparability: {
      comparableKey: PO_MCP_COMPARABLE_KEY,
      acceptableVariance: {
        p95LatencyPct: 35,
        p95LatencyAbsMs: 120,
        endpointAvailabilityPct: 2,
        taskSuccessRatePct: 0,
        hardGatesMustMatch: true,
      },
      varianceCauses: [
        "Network RTT between client region and Cloudflare edge PoP hosting the MCP endpoint",
        "D1 session store cold-path variance across geographic PoPs",
      ],
      nonComparableConditions: [
        "Do NOT directly rank MCP (`::mcp-v2.0`) scores inside A2A (`::scenario-v2.0`) or legacy Rubric v1.1 rankings",
        "Do NOT compare runs with different suiteVersion, rubricVersion, or mutated MCP tool schemas",
      ],
    },
    caseResults,
  });

  return { evidence, poisoningFindings };
}
