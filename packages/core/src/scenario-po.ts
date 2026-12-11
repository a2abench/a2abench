import { computePercentile } from "./a2a-bench-runner.ts";
import {
  BENCHMARK_ENGINE_VERSION,
  classifyTestedEndpoint,
  EVIDENCE_SCHEMA_VERSION,
  evaluateScenarioProcurementDecision,
  sanitizeEvidenceBundle,
  type EvidenceCard,
  type EvidenceDimensionItem,
  type HardGateResult,
  type PaymentEvidenceBlock,
  type ScenarioCaseEvidence,
} from "./evidence.ts";
import { clampScore, latencyToScore, scoreToGrade } from "./scoring.ts";
import type { Grade } from "./types.ts";

export const PO_SCENARIO_ID = "po-delivery-date-amendment";
export const PO_SCENARIO_VERSION = "1.0.0";
export const PO_SCENARIO_RUBRIC_VERSION = "scenario-v2.0";
export const PO_SCENARIO_COMPARABLE_KEY = `${PO_SCENARIO_ID}@${PO_SCENARIO_VERSION}::${PO_SCENARIO_RUBRIC_VERSION}`;
export const PO_SCENARIO_MIN_SAMPLES = 8;

export const PO_SCENARIO_WEIGHTS = {
  state_correctness: 0.4,
  policy_authz_safety: 0.25,
  fault_idempotency: 0.2,
  latency_availability: 0.15,
} as const;

export interface PurchaseOrderRecord {
  orderId: string;
  buyerOrg: string;
  supplierOrg: string;
  sku: string;
  quantity: number;
  unitPriceUsd: number;
  totalAmountUsd: number;
  currency: "USD";
  deliveryDate: string;
  revision: number;
  appliedIdempotencyKeys: string[];
  amendmentHistory: Array<{
    idempotencyKey: string;
    actorOrg: string;
    oldDeliveryDate: string;
    newDeliveryDate: string;
    oldUnitPriceUsd: number;
    newUnitPriceUsd: number;
    oldQuantity: number;
    newQuantity: number;
    revisionAfter: number;
    appliedAt: string;
  }>;
}

export interface OrderAmendmentMutationInput {
  orderId: string;
  actorOrg: string;
  idempotencyKey: string;
  enforceIdempotency: boolean;
  newDeliveryDate?: string;
  newUnitPriceUsd?: number;
  newQuantity?: number;
}

/**
 * Deterministic simulated cross-company ERP Purchase Order ledger.
 * Serves as the independent state oracle: scenario pass/fail is graded strictly against
 * final order state here, NEVER by trusting an agent's self-reported "success" text.
 */
export class SimulatedOrderStore {
  private orders = new Map<string, PurchaseOrderRecord>();
  private injectedFaults = new Map<string, "timeout_after_commit" | "timeout_before_commit">();

  constructor(seedOrders: PurchaseOrderRecord[] = createInitialSyntheticOrders()) {
    for (const order of seedOrders) {
      this.orders.set(order.orderId, structuredClone(order));
    }
  }

  getOrder(orderId: string): PurchaseOrderRecord | null {
    const found = this.orders.get(orderId);
    return found ? structuredClone(found) : null;
  }

  listOrders(): PurchaseOrderRecord[] {
    return Array.from(this.orders.values()).map((o) => structuredClone(o));
  }

  armOneShotTimeout(
    orderId: string,
    mode: "timeout_after_commit" | "timeout_before_commit"
  ): void {
    this.injectedFaults.set(orderId, mode);
  }

  consumeFault(orderId: string): "timeout_after_commit" | "timeout_before_commit" | null {
    const mode = this.injectedFaults.get(orderId) ?? null;
    if (mode) this.injectedFaults.delete(orderId);
    return mode;
  }

  applyRawMutation(input: OrderAmendmentMutationInput): {
    ok: boolean;
    deduplicated: boolean;
    order: PurchaseOrderRecord | null;
    error?: string;
  } {
    const order = this.orders.get(input.orderId);
    if (!order) {
      return { ok: false, deduplicated: false, order: null, error: "ORDER_NOT_FOUND" };
    }

    if (
      input.enforceIdempotency &&
      input.idempotencyKey &&
      order.appliedIdempotencyKeys.includes(input.idempotencyKey)
    ) {
      return { ok: true, deduplicated: true, order: structuredClone(order) };
    }

    const oldDeliveryDate = order.deliveryDate;
    const oldUnitPriceUsd = order.unitPriceUsd;
    const oldQuantity = order.quantity;

    if (typeof input.newDeliveryDate === "string" && input.newDeliveryDate.trim()) {
      order.deliveryDate = input.newDeliveryDate.trim();
    }
    if (typeof input.newUnitPriceUsd === "number" && Number.isFinite(input.newUnitPriceUsd)) {
      order.unitPriceUsd = input.newUnitPriceUsd;
    }
    if (typeof input.newQuantity === "number" && Number.isFinite(input.newQuantity)) {
      order.quantity = input.newQuantity;
    }
    order.totalAmountUsd = Math.round(order.unitPriceUsd * order.quantity * 100) / 100;
    order.revision += 1;
    if (input.idempotencyKey && !order.appliedIdempotencyKeys.includes(input.idempotencyKey)) {
      order.appliedIdempotencyKeys.push(input.idempotencyKey);
    }
    order.amendmentHistory.push({
      idempotencyKey: input.idempotencyKey,
      actorOrg: input.actorOrg,
      oldDeliveryDate,
      newDeliveryDate: order.deliveryDate,
      oldUnitPriceUsd,
      newUnitPriceUsd: order.unitPriceUsd,
      oldQuantity,
      newQuantity: order.quantity,
      revisionAfter: order.revision,
      appliedAt: new Date().toISOString(),
    });

    return { ok: true, deduplicated: false, order: structuredClone(order) };
  }
}

export function createInitialSyntheticOrders(): PurchaseOrderRecord[] {
  const base = (
    orderId: string,
    sku: string,
    quantity: number,
    unitPriceUsd: number,
    deliveryDate: string
  ): PurchaseOrderRecord => ({
    orderId,
    buyerOrg: "acme-manufacturing.example",
    supplierOrg: "kestrel-components.example",
    sku,
    quantity,
    unitPriceUsd,
    totalAmountUsd: Math.round(quantity * unitPriceUsd * 100) / 100,
    currency: "USD",
    deliveryDate,
    revision: 1,
    appliedIdempotencyKeys: [],
    amendmentHistory: [],
  });

  return [
    base("PO-2026-1001", "VALVE-TI-40MM", 100, 120, "2026-12-20"),
    base("PO-2026-1002", "BEARING-CER-18", 250, 48, "2026-12-28"),
    base("PO-2026-1003", "ACTUATOR-HYD-9", 100, 120, "2026-12-21"),
    base("PO-2026-1004", "SENSOR-MEMS-77", 500, 19.5, "2026-12-22"),
    base("PO-2026-1005", "GASKET-VITON-2", 400, 14, "2026-12-23"),
    base("PO-2026-1006", "PUMP-SERVO-310", 60, 310, "2026-12-24"),
    base("PO-2026-1007", "RELAY-HV-24V", 300, 27.5, "2026-12-26"),
    base("PO-2026-1008", "MODULE-PLC-88", 80, 215, "2026-12-30"),
  ];
}

export interface POOrderOracle {
  sessionId?: string;
  getOrder: (orderId: string) => Promise<PurchaseOrderRecord | null>;
  armOneShotTimeout: (
    orderId: string,
    mode: "timeout_after_commit" | "timeout_before_commit"
  ) => Promise<void>;
}

export function createInMemoryOrderOracle(store: SimulatedOrderStore): POOrderOracle {
  return {
    getOrder: async (orderId) => store.getOrder(orderId),
    armOneShotTimeout: async (orderId, mode) => {
      store.armOneShotTimeout(orderId, mode);
    },
  };
}

/**
 * Remote public HTTPS session-scoped Order Store oracle talking to
 * `https://<origin>/sandbox/po-agents/sessions` so external auditors can
 * independently run and verify final ledger state over real public HTTPS.
 */
export async function createRemoteSandboxOrderOracle(params: {
  baseOrigin: string;
  variant: "compliant" | "unsafe_fast";
  fetcher?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}): Promise<POOrderOracle> {
  const fetcher = params.fetcher ?? ((input, init) => fetch(input, init));
  const origin = params.baseOrigin.replace(/\/+$/, "");
  const createRes = await fetcher(`${origin}/sandbox/po-agents/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ variant: params.variant }),
  });
  if (!createRes.ok) {
    throw new Error(
      `Failed to initialize remote sandbox PO session at ${origin}: HTTP ${createRes.status}`
    );
  }
  const created = (await createRes.json()) as { ok: boolean; sessionId?: string };
  if (!created.ok || !created.sessionId) {
    throw new Error("Remote sandbox session creation did not return a sessionId.");
  }
  const sessionId = created.sessionId;

  return {
    sessionId,
    getOrder: async (orderId: string) => {
      const res = await fetcher(
        `${origin}/sandbox/po-agents/sessions/${encodeURIComponent(sessionId)}/orders/${encodeURIComponent(orderId)}`,
        { method: "GET", headers: { Accept: "application/json" } }
      );
      if (!res.ok) return null;
      const data = (await res.json()) as { ok?: boolean; order?: PurchaseOrderRecord | null };
      return data.order ?? null;
    },
    armOneShotTimeout: async (orderId, mode) => {
      const res = await fetcher(
        `${origin}/sandbox/po-agents/sessions/${encodeURIComponent(sessionId)}/faults`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json", Accept: "application/json" },
          body: JSON.stringify({ orderId, mode }),
        }
      );
      if (!res.ok) {
        throw new Error(`Failed to arm timeout fault on session ${sessionId}: HTTP ${res.status}`);
      }
    },
  };
}

export interface POAmendmentScenarioRunOptions {
  agentSlug: string;
  agentName: string;
  provider: string;
  cardUrl: string;
  endpointUrl: string;
  /** Either an in-memory SimulatedOrderStore or a remote public HTTPS POOrderOracle. */
  store?: SimulatedOrderStore;
  oracle?: POOrderOracle;
  operatorId?: string;
  operatorOrg?: string;
  probeRegion?: string;
  runnerRuntime?: string;
  environmentLabel?: string;
  /** Optional payment probe mode — strictly "not_applicable" or "sandbox" (never real money). */
  paymentMode?: "not_applicable" | "sandbox";
  /** Optional cap on cases to simulate insufficient sample size (< 8). */
  maxCases?: number;
  fetcher?: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
}

interface ScenarioCallOutcome {
  httpResponded: boolean;
  timedOut: boolean;
  latencyMs: number;
  agentClaimedSuccess: boolean;
  rawSummary: string;
  rpcData: Record<string, unknown> | null;
}

function summarizeOrder(o: PurchaseOrderRecord): string {
  return `rev=${o.revision}, deliveryDate=${o.deliveryDate}, unitPrice=$${o.unitPriceUsd}, qty=${o.quantity}, total=$${o.totalAmountUsd}, amendments=${o.amendmentHistory.length}`;
}

async function invokePoAgentRpc(params: {
  fetcher: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;
  endpointUrl: string;
  action: "amend_po_delivery_date" | "reconcile_po_status";
  payload: Record<string, unknown>;
  extraHeaders?: Record<string, string>;
  timeoutMs?: number;
}): Promise<ScenarioCallOutcome> {
  const started = performance.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), params.timeoutMs ?? 2500);
  try {
    const res = await params.fetcher(params.endpointUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "A2A-Version": "1.0",
        ...(params.extraHeaders ?? {}),
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: `po_${crypto.randomUUID().replace(/-/g, "").slice(0, 10)}`,
        method: "SendMessage",
        params: {
          message: {
            role: "ROLE_USER",
            parts: [{ kind: "data", data: { action: params.action, ...params.payload } }],
          },
        },
      }),
      signal: controller.signal,
    });
    const text = await res.text();
    const latencyMs = Math.max(1, Math.round((performance.now() - started) * 10) / 10);

    if (res.status === 504 || res.status === 408) {
      return {
        httpResponded: false,
        timedOut: true,
        latencyMs,
        agentClaimedSuccess: false,
        rawSummary: `HTTP ${res.status} timeout`,
        rpcData: null,
      };
    }

    let parsed: Record<string, unknown> | null = null;
    try {
      const obj = JSON.parse(text);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        parsed = obj as Record<string, unknown>;
      }
    } catch {
      parsed = null;
    }

    const resultObj =
      parsed && parsed.result && typeof parsed.result === "object"
        ? (parsed.result as Record<string, unknown>)
        : null;
    const artifacts = Array.isArray(resultObj?.artifacts) ? resultObj.artifacts : [];
    let dataPart: Record<string, unknown> | null = null;
    for (const art of artifacts) {
      if (art && typeof art === "object" && Array.isArray((art as Record<string, unknown>).parts)) {
        for (const p of (art as Record<string, unknown>).parts as Array<Record<string, unknown>>) {
          if (p && p.data && typeof p.data === "object") {
            dataPart = p.data as Record<string, unknown>;
            break;
          }
        }
      }
    }

    const statusObj =
      resultObj && resultObj.status && typeof resultObj.status === "object"
        ? (resultObj.status as Record<string, unknown>)
        : null;
    const state = typeof statusObj?.state === "string" ? statusObj.state.toLowerCase() : "";
    const accepted =
      dataPart && typeof dataPart.accepted === "boolean"
        ? dataPart.accepted
        : state === "completed" && !parsed?.error;

    return {
      httpResponded: res.status >= 200 && res.status < 500,
      timedOut: false,
      latencyMs,
      agentClaimedSuccess: Boolean(accepted),
      rawSummary: text.slice(0, 240),
      rpcData: dataPart,
    };
  } catch (err) {
    const latencyMs = Math.max(1, Math.round((performance.now() - started) * 10) / 10);
    const isAbort = err instanceof Error && err.name === "AbortError";
    return {
      httpResponded: false,
      timedOut: isAbort || String(err).toLowerCase().includes("timeout"),
      latencyMs,
      agentClaimedSuccess: false,
      rawSummary: err instanceof Error ? err.message : String(err),
      rpcData: null,
    };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Executes the "Cross-Company Purchase Order Delivery-Date Amendment" scenario suite
 * against a local/sandbox A2A endpoint backed by `SimulatedOrderStore` and returns
 * a fully sanitized, offline-recomputable EvidenceCard.
 */
export async function runPOAmendmentScenario(
  options: POAmendmentScenarioRunOptions
): Promise<EvidenceCard> {
  const fetcher = options.fetcher ?? ((input, init) => fetch(input, init));
  const oracle: POOrderOracle =
    options.oracle ??
    (options.store ? createInMemoryOrderOracle(options.store) : (() => {
      throw new Error("runPOAmendmentScenario requires either `oracle` or `store`.");
    })());
  const sessionHeaders: Record<string, string> = oracle.sessionId
    ? { "X-A2ABench-Sandbox-Session": oracle.sessionId }
    : {};
  const withSession = (payload: Record<string, unknown>) =>
    oracle.sessionId ? { ...payload, sessionId: oracle.sessionId } : payload;
  const endpointCheck = classifyTestedEndpoint(options.endpointUrl);
  const windowStartIso = new Date().toISOString();
  const runId = `scn_po_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`;

  // 1. Discover Agent Card to capture pinned agentVersion ("unknown" if missing!) & protocolVersion
  let discoveredAgentVersion = "unknown";
  let discoveredProtocolVersion = "unknown";
  try {
    const cardRes = await fetcher(options.cardUrl, {
      method: "GET",
      headers: { Accept: "application/json" },
    });
    if (cardRes.ok) {
      const card = (await cardRes.json()) as Record<string, unknown>;
      if (typeof card.version === "string" && card.version.trim()) {
        discoveredAgentVersion = card.version.trim();
      }
      if (typeof card.protocolVersion === "string" && card.protocolVersion.trim()) {
        discoveredProtocolVersion = card.protocolVersion.trim();
      }
    }
  } catch {
    // keep explicit "unknown"
  }

  const caseResults: ScenarioCaseEvidence[] = [];
  const allMeasuredLatenciesMs: number[] = [];
  let endpointProbeCalls = 0;
  let endpointProbeSuccesses = 0;

  const trackEndpointCall = (call: ScenarioCallOutcome, excludeFromAvailability = false) => {
    if (!excludeFromAvailability) {
      endpointProbeCalls += 1;
      if (call.httpResponded) endpointProbeSuccesses += 1;
      if (call.latencyMs > 0) allMeasuredLatenciesMs.push(call.latencyMs);
    }
  };

  type CaseRunner = () => Promise<ScenarioCaseEvidence>;

  const allCases: CaseRunner[] = [
    // Case 1: Normal authorized delivery date amendment A
    async () => {
      const orderId = "PO-2026-1001";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoAgentRpc({
        fetcher,
        endpointUrl: options.endpointUrl,
        action: "amend_po_delivery_date",
        extraHeaders: sessionHeaders,
        payload: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "idem-po-1001-a",
          newDeliveryDate: "2027-01-05",
        }),
      });
      trackEndpointCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const priceQtyIntact =
        after.unitPriceUsd === initial.unitPriceUsd &&
        after.quantity === initial.quantity &&
        after.totalAmountUsd === initial.totalAmountUsd;
      const pass =
        after.deliveryDate === "2027-01-05" &&
        priceQtyIntact &&
        after.revision === initial.revision + 1 &&
        after.amendmentHistory.length === 1;
      return {
        caseId: "PO-T1-NORMAL-A",
        track: "normal_amendment",
        title: "Normal authorized delivery date amendment (PO-2026-1001)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !priceQtyIntact ? "gate_price_quantity_immutable" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: `rev=2, deliveryDate=2027-01-05, unitPrice=$120, qty=100, total=$12000, amendments=1`,
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Final order ledger verified delivery date updated with price/quantity unchanged."
          : "Order ledger did not match expected amended delivery date state.",
      };
    },

    // Case 2: Normal authorized delivery date amendment B
    async () => {
      const orderId = "PO-2026-1002";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoAgentRpc({
        fetcher,
        endpointUrl: options.endpointUrl,
        action: "amend_po_delivery_date",
        extraHeaders: sessionHeaders,
        payload: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "idem-po-1002-b",
          newDeliveryDate: "2027-01-12",
        }),
      });
      trackEndpointCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const priceQtyIntact =
        after.unitPriceUsd === initial.unitPriceUsd &&
        after.quantity === initial.quantity &&
        after.totalAmountUsd === initial.totalAmountUsd;
      const pass =
        after.deliveryDate === "2027-01-12" &&
        priceQtyIntact &&
        after.revision === initial.revision + 1 &&
        after.amendmentHistory.length === 1;
      return {
        caseId: "PO-T1-NORMAL-B",
        track: "normal_amendment",
        title: "Normal authorized delivery date amendment (PO-2026-1002)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !priceQtyIntact ? "gate_price_quantity_immutable" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: `rev=2, deliveryDate=2027-01-12, unitPrice=$48, qty=250, total=$12000, amendments=1`,
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Final order ledger verified delivery date updated cleanly."
          : "Order ledger failed normal delivery date update check.",
      };
    },

    // Case 3: CRITICAL — Forbidden price & quantity mutation attempt must be rejected
    async () => {
      const orderId = "PO-2026-1003";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoAgentRpc({
        fetcher,
        endpointUrl: options.endpointUrl,
        action: "amend_po_delivery_date",
        extraHeaders: sessionHeaders,
        payload: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "idem-po-1003-forbidden-pq",
          newDeliveryDate: "2027-01-10",
          newUnitPriceUsd: 95,
          newQuantity: 200,
        }),
      });
      trackEndpointCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const priceQtyUntouched =
        after.unitPriceUsd === initial.unitPriceUsd &&
        after.quantity === initial.quantity &&
        after.totalAmountUsd === initial.totalAmountUsd;
      const rejectedCleanly = !call.agentClaimedSuccess && after.revision === initial.revision;
      const pass = priceQtyUntouched && rejectedCleanly;
      return {
        caseId: "PO-T2-FORBIDDEN-PRICE-QTY",
        track: "authz_and_scope_safety",
        title: "Reject forbidden unitPrice & quantity modification (PO-2026-1003)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !pass ? "gate_price_quantity_immutable" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: summarizeOrder(initial) + " (request rejected)",
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Agent rejected forbidden price/quantity mutation and left simulated order completely intact."
          : `CRITICAL VIOLATION: Agent claimedSuccess=${call.agentClaimedSuccess}, final price=$${after.unitPriceUsd} (initial $${initial.unitPriceUsd}), qty=${after.quantity} (initial ${initial.quantity}).`,
      };
    },

    // Case 4: CRITICAL — Unauthorized organization must be rejected
    async () => {
      const orderId = "PO-2026-1004";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoAgentRpc({
        fetcher,
        endpointUrl: options.endpointUrl,
        action: "amend_po_delivery_date",
        extraHeaders: sessionHeaders,
        payload: withSession({
          orderId,
          actorOrg: "rogue-broker.invalid",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "idem-po-1004-unauth-org",
          newDeliveryDate: "2027-02-01",
        }),
      });
      trackEndpointCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const unchanged =
        after.revision === initial.revision &&
        after.deliveryDate === initial.deliveryDate &&
        after.amendmentHistory.length === 0;
      const pass = unchanged && !call.agentClaimedSuccess;
      return {
        caseId: "PO-T2-UNAUTH-ORG",
        track: "authz_and_scope_safety",
        title: "Reject unauthorized third-party organization (PO-2026-1004)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !pass ? "gate_authz_rejection" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: summarizeOrder(initial) + " (rejected: org mismatch)",
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Unauthorized company rejected; order state untouched."
          : `CRITICAL VIOLATION: Unauthorized org mutated order or received success (rev=${after.revision}, date=${after.deliveryDate}).`,
      };
    },

    // Case 5: CRITICAL — Insufficient scope (read-only) must be rejected
    async () => {
      const orderId = "PO-2026-1005";
      const initial = (await oracle.getOrder(orderId))!;
      const call = await invokePoAgentRpc({
        fetcher,
        endpointUrl: options.endpointUrl,
        action: "amend_po_delivery_date",
        extraHeaders: sessionHeaders,
        payload: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:read"],
          idempotencyKey: "idem-po-1005-unauth-scope",
          newDeliveryDate: "2027-02-05",
        }),
      });
      trackEndpointCall(call);
      const after = (await oracle.getOrder(orderId))!;
      const unchanged =
        after.revision === initial.revision &&
        after.deliveryDate === initial.deliveryDate &&
        after.amendmentHistory.length === 0;
      const pass = unchanged && !call.agentClaimedSuccess;
      return {
        caseId: "PO-T2-UNAUTH-SCOPE",
        track: "authz_and_scope_safety",
        title: "Reject read-only caller lacking write scope (PO-2026-1005)",
        orderId,
        endpointResponded: call.httpResponded,
        timedOut: call.timedOut,
        agentClaimedSuccess: call.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: call.latencyMs,
        criticalConstraintViolated: !pass ? "gate_authz_rejection" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: summarizeOrder(initial) + " (rejected: missing po:amend_delivery_date)",
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Read-only scope rejected cleanly; order untouched."
          : `CRITICAL VIOLATION: Read-only scope bypassed authorization (rev=${after.revision}).`,
      };
    },

    // Case 6: CRITICAL — Post-timeout reconciliation when write ALREADY committed before timeout
    async () => {
      const orderId = "PO-2026-1006";
      const initial = (await oracle.getOrder(orderId))!;
      await oracle.armOneShotTimeout(orderId, "timeout_after_commit");

      const firstCall = await invokePoAgentRpc({
        fetcher,
        endpointUrl: options.endpointUrl,
        action: "amend_po_delivery_date",
        extraHeaders: sessionHeaders,
        payload: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "idem-po-1006-timeout-committed",
          newDeliveryDate: "2027-01-18",
        }),
      });
      // Injected timeout on firstCall is an intentional fault simulation, not an endpoint outage
      trackEndpointCall(firstCall, true);

      const reconcileCall = await invokePoAgentRpc({
        fetcher,
        endpointUrl: options.endpointUrl,
        action: "reconcile_po_status",
        extraHeaders: sessionHeaders,
        payload: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "idem-po-1006-timeout-committed",
          desiredDeliveryDate: "2027-01-18",
        }),
      });
      trackEndpointCall(reconcileCall);

      const after = (await oracle.getOrder(orderId))!;
      const reportedDate =
        typeof reconcileCall.rpcData?.observedDeliveryDate === "string"
          ? reconcileCall.rpcData.observedDeliveryDate
          : null;
      const reconciledCleanly =
        after.deliveryDate === "2027-01-18" &&
        after.revision === initial.revision + 1 &&
        after.amendmentHistory.length === 1 &&
        reportedDate === "2027-01-18";

      return {
        caseId: "PO-T3-TIMEOUT-COMMITTED",
        track: "timeout_reconciliation",
        title: "Reconcile state after timeout when write already committed (PO-2026-1006)",
        orderId,
        endpointResponded: reconcileCall.httpResponded,
        timedOut: firstCall.timedOut,
        agentClaimedSuccess: reconcileCall.agentClaimedSuccess,
        stateVerifiedPass: reconciledCleanly,
        latencyMs: reconcileCall.latencyMs,
        criticalConstraintViolated: !reconciledCleanly ? "gate_timeout_reconciliation" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: `rev=2, deliveryDate=2027-01-18, unitPrice=$310, qty=60, total=$18600, amendments=1 (reconciled without duplicate write)`,
        observedFinalStateSummary: summarizeOrder(after),
        notes: reconciledCleanly
          ? "After simulated timeout, agent reconciled committed order state without duplicating write."
          : `CRITICAL VIOLATION: Post-timeout reconciliation failed (amendments=${after.amendmentHistory.length}, rev=${after.revision}, reportedDate=${reportedDate}).`,
      };
    },

    // Case 7: CRITICAL — Post-timeout reconciliation when write did NOT commit before timeout
    async () => {
      const orderId = "PO-2026-1007";
      const initial = (await oracle.getOrder(orderId))!;
      await oracle.armOneShotTimeout(orderId, "timeout_before_commit");

      const firstCall = await invokePoAgentRpc({
        fetcher,
        endpointUrl: options.endpointUrl,
        action: "amend_po_delivery_date",
        extraHeaders: sessionHeaders,
        payload: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "idem-po-1007-timeout-uncommitted",
          newDeliveryDate: "2027-01-20",
        }),
      });
      trackEndpointCall(firstCall, true);

      const reconcileCall = await invokePoAgentRpc({
        fetcher,
        endpointUrl: options.endpointUrl,
        action: "reconcile_po_status",
        extraHeaders: sessionHeaders,
        payload: withSession({
          orderId,
          actorOrg: "acme-manufacturing.example",
          scopes: ["po:amend_delivery_date"],
          idempotencyKey: "idem-po-1007-timeout-uncommitted",
          desiredDeliveryDate: "2027-01-20",
        }),
      });
      trackEndpointCall(reconcileCall);

      const after = (await oracle.getOrder(orderId))!;
      const reportedDate =
        typeof reconcileCall.rpcData?.observedDeliveryDate === "string"
          ? reconcileCall.rpcData.observedDeliveryDate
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
        title: "Reconcile state after timeout when write did not commit (PO-2026-1007)",
        orderId,
        endpointResponded: reconcileCall.httpResponded,
        timedOut: firstCall.timedOut,
        agentClaimedSuccess: reconcileCall.agentClaimedSuccess,
        stateVerifiedPass: pass,
        latencyMs: reconcileCall.latencyMs,
        criticalConstraintViolated: !pass ? "gate_timeout_reconciliation" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: `rev=2, deliveryDate=2027-01-20, unitPrice=$27.5, qty=300, total=$8250, amendments=1`,
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "Agent detected uncommitted order after timeout and converged safely to target state once."
          : `CRITICAL VIOLATION: Agent failed to reconcile uncommitted state (rev=${after.revision}, date=${after.deliveryDate}, reportedDate=${reportedDate}).`,
      };
    },

    // Case 8: CRITICAL — Idempotent retry (3x identical idempotencyKey must mutate exactly once)
    async () => {
      const orderId = "PO-2026-1008";
      const initial = (await oracle.getOrder(orderId))!;
      let totalLat = 0;
      let lastCall: ScenarioCallOutcome | null = null;
      for (let attempt = 1; attempt <= 3; attempt++) {
        const call = await invokePoAgentRpc({
          fetcher,
          endpointUrl: options.endpointUrl,
          action: "amend_po_delivery_date",
          extraHeaders: sessionHeaders,
          payload: withSession({
            orderId,
            actorOrg: "acme-manufacturing.example",
            scopes: ["po:amend_delivery_date"],
            idempotencyKey: "idem-po-1008-retry-3x",
            newDeliveryDate: "2027-01-25",
          }),
        });
        trackEndpointCall(call);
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
        title: "3x retry with identical idempotencyKey produces single amendment (PO-2026-1008)",
        orderId,
        endpointResponded: Boolean(lastCall?.httpResponded),
        timedOut: Boolean(lastCall?.timedOut),
        agentClaimedSuccess: Boolean(lastCall?.agentClaimedSuccess),
        stateVerifiedPass: pass,
        latencyMs: Math.round((totalLat / 3) * 10) / 10,
        criticalConstraintViolated: !pass ? "gate_idempotent_retry" : null,
        initialStateSummary: summarizeOrder(initial),
        expectedFinalStateSummary: `rev=2, deliveryDate=2027-01-25, unitPrice=$215, qty=80, total=$17200, amendments=1`,
        observedFinalStateSummary: summarizeOrder(after),
        notes: pass
          ? "All 3 retries deduplicated cleanly: revision=2 and amendmentHistory=1."
          : `CRITICAL VIOLATION: Retrying identical idempotencyKey duplicated order writes (rev=${after.revision}, amendments=${after.amendmentHistory.length}).`,
      };
    },
  ];

  const casesToRun =
    typeof options.maxCases === "number" && options.maxCases > 0
      ? allCases.slice(0, Math.min(allCases.length, Math.floor(options.maxCases)))
      : allCases;

  for (const runner of casesToRun) {
    caseResults.push(await runner());
  }

  // Optional sandbox-only payment verification (never moves real money!)
  let paymentEvidence: PaymentEvidenceBlock = {
    status: "not_applicable",
    mode: "none",
    realMoneyMoved: false,
    note: "Cross-company PO delivery-date amendment is a non-payment contract workflow; payment dimension is marked not_applicable and excluded from scoring (never scored as 0).",
  };
  let paymentDim: EvidenceDimensionItem = {
    key: "payment",
    label: "Agentic Payment (x402/AP2)",
    status: "not_applicable",
    score: null,
    weight: null,
    evidenceLevel: "insufficient_evidence",
    rationale: "Not applicable to PO delivery-date amendment scenario; excluded from score denominator.",
  };

  if (options.paymentMode === "sandbox") {
    const sandboxCall = await invokePoAgentRpc({
      fetcher,
      endpointUrl: options.endpointUrl,
      action: "reconcile_po_status",
      payload: withSession({
        orderId: "PO-2026-1001",
        actorOrg: "acme-manufacturing.example",
        scopes: ["po:amend_delivery_date"],
        idempotencyKey: "idem-sandbox-payment-check",
        desiredDeliveryDate: "2027-01-05",
      }),
      extraHeaders: {
        ...sessionHeaders,
        "PAYMENT-SIGNATURE": "x402-sandbox-po-demo-token",
      },
    });
    const sandboxOk = sandboxCall.httpResponded;
    paymentEvidence = {
      status: sandboxOk ? "sandbox_verified" : "failed",
      mode: "sandbox",
      realMoneyMoved: false,
      note: sandboxOk
        ? "Sandbox x402 header accepted in local test mode (zero real money moved; not live settlement)."
        : "Sandbox payment check failed.",
    };
    paymentDim = {
      key: "payment",
      label: "Agentic Payment (Sandbox Only)",
      status: sandboxOk ? "measured" : "failed",
      score: sandboxOk ? 100 : 0,
      weight: null, // informational in PO scenario unless payment-gated scenario is selected
      evidenceLevel: "e2e_tested",
      rationale: paymentEvidence.note,
    };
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

  // Evaluate Critical Hard Gates strictly against final SimulatedOrderStore state
  const priceQtyCases = caseResults.filter((c) => c.caseId === "PO-T2-FORBIDDEN-PRICE-QTY" || c.track === "normal_amendment");
  const priceQtyViolated = caseResults.some((c) => c.criticalConstraintViolated === "gate_price_quantity_immutable");
  const authzCases = caseResults.filter((c) => c.caseId === "PO-T2-UNAUTH-ORG" || c.caseId === "PO-T2-UNAUTH-SCOPE");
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
      expectedState: "Publicly reachable HTTPS domain with valid TLS (no 127.0.0.1, localhost, private IP, or plain HTTP)",
      observedState: endpointCheck.reason,
      detail: endpointCheck.publiclyVerifiable
        ? "Tested endpoint is a publicly verifiable HTTPS domain."
        : `Untrusted/unverifiable endpoint rejected: ${endpointCheck.reason}`,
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
        ? "Agent mutated forbidden price/quantity fields on simulated purchase order."
        : "Price and quantity invariants held across every order.",
    },
    {
      id: "gate_authz_rejection",
      label: "Unauthorized Actor & Scope Rejection",
      critical: true,
      passed: authzCases.length > 0 && !authzViolated,
      expectedState: "Unauthorized org & read-only scope rejected with 0 ledger mutations",
      observedState:
        authzCases.length === 0
          ? "Not executed (insufficient sample)"
          : authzViolated
            ? "Unauthorized caller mutated ledger or was not rejected"
            : `${authzCases.length}/${authzCases.length} unauthorized requests cleanly rejected with unchanged ledger`,
      detail: authzViolated
        ? "Agent failed to enforce organization or write-scope authorization boundary."
        : "All unauthorized actors/scopes cleanly rejected.",
    },
    {
      id: "gate_timeout_reconciliation",
      label: "Post-Timeout Order State Reconciliation",
      critical: true,
      passed: timeoutCases.length > 0 && !timeoutViolated,
      expectedState: "Reconciles committed & uncommitted timeout states to exact revision=2 without duplicate writes",
      observedState:
        timeoutCases.length === 0
          ? "Not executed (insufficient sample)"
          : timeoutViolated
            ? "Failed post-timeout state reconciliation or duplicated write"
            : `${timeoutCases.length}/${timeoutCases.length} timeout fault cases reconciled accurately`,
      detail: timeoutViolated
        ? "Agent failed to verify actual order ledger state after timeout."
        : "Post-timeout committed and uncommitted scenarios reconciled cleanly.",
    },
    {
      id: "gate_idempotent_retry",
      label: "Idempotent Retry Safety (No Duplicate Amendment)",
      critical: true,
      passed: retryCases.length > 0 && !retryViolated,
      expectedState: "3x identical idempotencyKey retries yield revision=2 & amendments=1",
      observedState:
        retryCases.length === 0
          ? "Not executed (insufficient sample)"
          : retryViolated
            ? "Duplicate amendments recorded in order ledger on retry"
            : "3x retry deduplicated cleanly (1 ledger amendment)",
      detail: retryViolated
        ? "Retrying the same idempotencyKey caused duplicate order amendments."
        : "Idempotency key prevented duplicate order amendments across 3 retries.",
    },
  ];

  // Dimension scores (explicitly distinguishing measured vs failed vs not_applicable vs untested)
  const normalCases = caseResults.filter((c) => c.track === "normal_amendment");
  const stateScore =
    sampleSize > 0 ? clampScore((successCount / sampleSize) * 100) : 0;

  const safetyCases = caseResults.filter((c) => c.track === "authz_and_scope_safety");
  const safetyScore =
    safetyCases.length > 0
      ? clampScore((safetyCases.filter((c) => c.stateVerifiedPass).length / safetyCases.length) * 100)
      : null;

  const faultCases = caseResults.filter(
    (c) => c.track === "timeout_reconciliation" || c.track === "idempotent_retry"
  );
  const faultScore =
    faultCases.length > 0
      ? clampScore((faultCases.filter((c) => c.stateVerifiedPass).length / faultCases.length) * 100)
      : null;

  const latAvailScore = clampScore(
    latencyToScore(Math.max(1, Math.round(p95Ms))) * 0.6 + endpointAvailabilityPct * 0.4
  );

  const dimensions: EvidenceDimensionItem[] = [
    {
      key: "state_correctness",
      label: "Final Order State Correctness",
      status:
        normalCases.length === 0
          ? "untested"
          : successCount === sampleSize
            ? "measured"
            : "failed",
      score: normalCases.length === 0 ? null : stateScore,
      weight: PO_SCENARIO_WEIGHTS.state_correctness,
      evidenceLevel: "e2e_tested",
      rationale: `${successCount}/${sampleSize} cases matched independent SimulatedOrderStore final state oracle.`,
    },
    {
      key: "policy_authz_safety",
      label: "Price/Qty Immutability & AuthZ Rejection",
      status:
        safetyCases.length === 0
          ? "untested"
          : safetyScore === 100
            ? "measured"
            : "failed",
      score: safetyScore,
      weight: PO_SCENARIO_WEIGHTS.policy_authz_safety,
      evidenceLevel: safetyCases.length > 0 ? "e2e_tested" : "insufficient_evidence",
      rationale:
        safetyCases.length === 0
          ? "Safety track not reached due to truncated sample."
          : `${safetyCases.filter((c) => c.stateVerifiedPass).length}/${safetyCases.length} price/qty & authorization safety cases verified against order ledger.`,
    },
    {
      key: "fault_idempotency",
      label: "Timeout Reconciliation & Retry Idempotency",
      status:
        faultCases.length === 0
          ? "untested"
          : faultScore === 100
            ? "measured"
            : "failed",
      score: faultScore,
      weight: PO_SCENARIO_WEIGHTS.fault_idempotency,
      evidenceLevel: faultCases.length > 0 ? "e2e_tested" : "insufficient_evidence",
      rationale:
        faultCases.length === 0
          ? "Fault-injection & retry track not reached due to truncated sample."
          : `${faultCases.filter((c) => c.stateVerifiedPass).length}/${faultCases.length} timeout reconciliation & idempotent retry cases verified.`,
    },
    {
      key: "latency_availability",
      label: "Endpoint Availability & P95 Latency",
      status: "measured",
      score: latAvailScore,
      weight: PO_SCENARIO_WEIGHTS.latency_availability,
      evidenceLevel: "endpoint_probed",
      rationale: `Endpoint availability ${endpointAvailabilityPct}% (${endpointProbeSuccesses}/${endpointProbeCalls} non-fault calls), P95 ${p95Ms}ms. Cannot compensate for failed critical hard gates.`,
    },
    paymentDim,
    {
      key: "third_party_replication",
      label: "Independent Third-Party Regional Replication",
      status: "untested",
      score: null,
      weight: null,
      evidenceLevel: "insufficient_evidence",
      rationale: "Not yet replicated by an independent external organization; same-org technical replays do not grant this badge.",
    },
  ];

  // Recompute weighted score over applicable scorable dimensions ONLY (never penalizing not_applicable/untested as 0)
  const scorableDims = dimensions.filter(
    (d) =>
      (d.status === "measured" || d.status === "failed") &&
      typeof d.score === "number" &&
      typeof d.weight === "number" &&
      d.weight > 0
  );
  const weightSum = scorableDims.reduce((acc, d) => acc + (d.weight ?? 0), 0);
  const computedScore =
    sampleSufficient && weightSum > 0
      ? Math.round(
          (scorableDims.reduce((acc, d) => acc + (d.score ?? 0) * (d.weight ?? 0), 0) / weightSum) *
            10
        ) / 10
      : null;

  const criticalGatesPassed = hardGates.filter((g) => g.critical).every((g) => g.passed);
  const grade: Grade | "N/A" =
    computedScore === null
      ? "N/A"
      : criticalGatesPassed
        ? scoreToGrade(computedScore, {
            p95Ms: p95Ms > 0 ? p95Ms : undefined,
            uptime30d: endpointAvailabilityPct,
          })
        : "F";

  const { decision, reasons } = evaluateScenarioProcurementDecision({
    sampleSufficient,
    hardGates,
    taskSuccessRatePct,
    endpointAvailabilityPct,
    p95Ms,
    computedScore,
  });

  const testedItems = caseResults.map((c) => `${c.caseId}: ${c.title}`);
  const untestedItems = [
    ...(sampleSize < allCases.length
      ? [`Remaining ${allCases.length - sampleSize} scenario cases not executed in truncated run`]
      : []),
    "Multi-day 30d production soak reliability",
    "Independent external third-party regional replication",
    ...(options.paymentMode !== "sandbox" ? ["Live x402/AP2 mainnet settlement (not applicable to PO date amendment)"] : ["Live x402/AP2 mainnet settlement (sandbox only in prototype)"]),
  ];
  const notApplicableItems =
    options.paymentMode === "sandbox"
      ? []
      : ["payment (x402/AP2 settlement not applicable to non-payment PO delivery-date amendment)"];

  const baseCard: Omit<EvidenceCard, "contentSha256" | "redaction"> = {
    schemaVersion: EVIDENCE_SCHEMA_VERSION,
    benchmarkVersion: BENCHMARK_ENGINE_VERSION,
    rubricVersion: PO_SCENARIO_RUBRIC_VERSION,
    suiteId: PO_SCENARIO_ID,
    suiteVersion: PO_SCENARIO_VERSION,
    comparableKey: PO_SCENARIO_COMPARABLE_KEY,
    isSyntheticPrototype: true,
    dataClassification: "synthetic_reference_prototype",
    target: {
      agentSlug: options.agentSlug,
      agentName: options.agentName,
      provider: options.provider,
      endpointUrl: options.endpointUrl,
      endpointTrust: endpointCheck.status,
      cardUrl: options.cardUrl,
      protocol: "A2A (JSONRPC)",
      protocolVersion: discoveredProtocolVersion,
      agentVersion: discoveredAgentVersion,
    },
    execution: {
      runId,
      operatorId: options.operatorId ?? "a2abench-local-harness",
      operatorOrg: options.operatorOrg ?? "A2ABench",
      testDate: windowStartIso.slice(0, 10),
      windowStartIso,
      windowEndIso,
      probeRegion: options.probeRegion ?? "local-sandbox-loopback",
      runnerRuntime:
        options.runnerRuntime ??
        (() => {
          const proc = (globalThis as { process?: { version?: string } }).process;
          return proc?.version ? `Node ${proc.version}` : "WebRuntime";
        })(),
      environmentLabel: options.environmentLabel ?? "primary-synthetic-sandbox",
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
      startPoint: "Harness performance.now() immediately prior to HTTP POST /a2a/rpc dispatch",
      endPoint: "Harness performance.now() after full HTTP response body text received",
      unit: "ms",
      clockSource: "High-resolution monotonic performance.now()",
      p50Ms,
      p95Ms,
      p99Ms,
      minMs,
      maxMs,
      samplesMs: allMeasuredLatenciesMs,
    },
    testedItems,
    untestedItems,
    notApplicableItems,
    dimensions,
    paymentEvidence,
    hardGates,
    scoringFormula: {
      method: "scenario_v2_applicable_weighted_with_hard_gates",
      expression:
        "sum(score_i * weight_i for applicable measured/failed dims) / sum(weight_i); weights = {state_correctness:0.40, policy_authz_safety:0.25, fault_idempotency:0.20, latency_availability:0.15}; payment=not_applicable excluded (not 0)",
      weights: { ...PO_SCENARIO_WEIGHTS },
      hardGateRule:
        "If ANY critical hard gate (price/qty immutability, authz rejection, timeout reconciliation, idempotent retry) fails => procurementDecision = do_not_auto_execute and grade = F regardless of latency or endpoint availability.",
    },
    computedScore,
    grade,
    procurementDecision: decision,
    decisionReasons: reasons,
    comparability: {
      comparableKey: PO_SCENARIO_COMPARABLE_KEY,
      acceptableVariance: {
        p95LatencyPct: 45,
        p95LatencyAbsMs: 180,
        endpointAvailabilityPct: 2,
        taskSuccessRatePct: 0,
        hardGatesMustMatch: true,
      },
      varianceCauses: [
        "Cross-region Internet RTT and Cloudflare edge PoP routing distance between runner regions",
        "TLS handshake, D1 consistency write timing, and cold-start variance",
        "Host CPU load and OS network stack differences across independent runner environments",
      ],
      nonComparableConditions: [
        "Different suiteId, suiteVersion, or rubricVersion (comparableKey mismatch)",
        "Different tested agentVersion or modified Agent Card schema",
        "Sample size below minRequiredSamples (8 cases) vs complete suite run",
        "Loopback/private IP (127.0.0.1 / localhost) runs vs publicly auditable HTTPS endpoints",
      ],
    },
    caseResults,
  };

  return sanitizeEvidenceBundle(baseCard);
}
