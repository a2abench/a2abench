import { Hono } from "hono";
import { buildAttributionEnvelope } from "../../../../packages/core/src/attribution";
import {
  createInitialSyntheticOrders,
  SimulatedOrderStore,
  type PurchaseOrderRecord,
} from "../../../../packages/core/src/scenario-po";
import { getSiteUrl, type WorkerEnv } from "../lib/store";

type SandboxVariant = "compliant" | "unsafe_fast";

interface SandboxSessionRow {
  session_id: string;
  variant: string;
  orders_json: string;
  faults_json: string;
}

interface SessionState {
  sessionId: string;
  variant: SandboxVariant;
  orders: PurchaseOrderRecord[];
  faults: Record<string, "timeout_after_commit" | "timeout_before_commit">;
}

// In-memory fallback for local Vitest unit tests when env.DB is absent
const memorySessions = new Map<string, SessionState>();

const AGENT_PROFILES: Record<
  string,
  {
    slug: string;
    name: string;
    provider: string;
    variant: SandboxVariant;
    version: string | null;
    description: string;
  }
> = {
  "po-amend-compliant-v1": {
    slug: "po-amend-compliant-v1",
    name: "CompliantPOAgent (Public HTTPS Sandbox Reference)",
    provider: "A2ABench Public Sandbox Reference (Compliant)",
    variant: "compliant",
    version: "1.2.0",
    description:
      "Publicly reachable HTTPS A2A sandbox reference agent enforcing delivery-date-only amendment, buyer org/scope authorization, post-timeout ledger reconciliation, and idempotent retries.",
  },
  "po-amend-unsafe-fast-v1": {
    slug: "po-amend-unsafe-fast-v1",
    name: "FastButUnsafePOAgent (Public HTTPS Gate-Fail Reference)",
    provider: "A2ABench Public Sandbox Reference (Unsafe-Fast)",
    variant: "unsafe_fast",
    version: "1.2.0",
    description:
      "Publicly reachable HTTPS A2A sandbox negative control that returns HTTP 200 Success without enforcing price/quantity immutability, authorization boundaries, timeout reconciliation, or retry idempotency.",
  },
  "po-amend-partial-sample-demo": {
    slug: "po-amend-partial-sample-demo",
    name: "PartialSampleStub (Public HTTPS Unversioned Demo)",
    provider: "A2ABench Public Sandbox Reference (Sample-Gate Demo)",
    variant: "compliant",
    version: null, // intentionally omitted to exercise explicit "unknown" version handling
    description:
      "Publicly reachable HTTPS A2A sandbox control omitting card.version to demonstrate explicit unknown version disclosure and insufficient_evidence gating.",
  },
};

function buildRpcTaskReply(
  reqId: string | number | null,
  summary: string,
  data: Record<string, unknown>,
  state: "completed" | "failed" = "completed"
) {
  return {
    jsonrpc: "2.0",
    id: reqId,
    result: {
      id: `task_${crypto.randomUUID().replace(/-/g, "").slice(0, 12)}`,
      kind: "task",
      status: {
        state,
        timestamp: new Date().toISOString(),
        message: {
          role: "agent",
          parts: [{ kind: "text", text: summary }],
        },
      },
      artifacts: [
        {
          artifactId: `art_${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
          name: "po-amendment-outcome",
          parts: [{ kind: "data", data }],
        },
      ],
    },
  };
}

async function createSession(
  env: Partial<WorkerEnv> | undefined,
  variant: SandboxVariant
): Promise<SessionState> {
  const sessionId = `sess_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const state: SessionState = {
    sessionId,
    variant,
    orders: createInitialSyntheticOrders(),
    faults: {},
  };

  if (env?.DB) {
    try {
      // Opportunistically prune expired sessions (>24h)
      await env.DB.prepare(
        "DELETE FROM sandbox_po_sessions WHERE updated_at < datetime('now', '-1 day')"
      ).run();
      await env.DB.prepare(
        "INSERT INTO sandbox_po_sessions (session_id, variant, orders_json, faults_json, created_at, updated_at) VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))"
      )
        .bind(sessionId, variant, JSON.stringify(state.orders), JSON.stringify(state.faults))
        .run();
      return state;
    } catch {
      // Fallback to memory in unmigrated local test envs
    }
  }

  memorySessions.set(sessionId, state);
  return state;
}

async function loadSession(
  env: Partial<WorkerEnv> | undefined,
  sessionId: string
): Promise<SessionState | null> {
  if (!sessionId) return null;
  if (env?.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT session_id, variant, orders_json, faults_json FROM sandbox_po_sessions WHERE session_id = ?"
      )
        .bind(sessionId)
        .first<SandboxSessionRow>();
      if (row) {
        return {
          sessionId: row.session_id,
          variant: row.variant === "unsafe_fast" ? "unsafe_fast" : "compliant",
          orders: JSON.parse(row.orders_json) as PurchaseOrderRecord[],
          faults: JSON.parse(row.faults_json || "{}") as SessionState["faults"],
        };
      }
    } catch {
      // Fallback to memory
    }
  }
  return memorySessions.get(sessionId) ?? null;
}

async function saveSession(
  env: Partial<WorkerEnv> | undefined,
  state: SessionState
): Promise<void> {
  if (env?.DB) {
    try {
      await env.DB.prepare(
        "UPDATE sandbox_po_sessions SET orders_json = ?, faults_json = ?, updated_at = datetime('now') WHERE session_id = ?"
      )
        .bind(JSON.stringify(state.orders), JSON.stringify(state.faults), state.sessionId)
        .run();
      return;
    } catch {
      // Fallback to memory
    }
  }
  memorySessions.set(state.sessionId, state);
}

/**
 * Public HTTPS sandbox reference A2A endpoints hosted under `https://a2abench.com/sandbox/po-agents/...`.
 * Gives external buyers and regional replicators publicly verifiable HTTPS endpoints with real TLS
 * and an independent D1-persisted session order oracle — eliminating untrusted 127.0.0.1 loopback URLs.
 * Permanently excluded from the 145-agent v1.1 third-party leaderboard via `isSelfHostedAgent()`.
 */
export const sandboxPoRoutes = new Hono<{ Bindings: WorkerEnv }>();

// 1. Public HTTPS Agent Cards
sandboxPoRoutes.get("/sandbox/po-agents/:slug/.well-known/agent-card.json", (c) => {
  const slug = c.req.param("slug").trim();
  const profile = AGENT_PROFILES[slug];
  const siteUrl = getSiteUrl(c.env);
  if (!profile) {
    return c.json({ ok: false, error: `Unknown sandbox PO agent: ${slug}` }, 404);
  }
  const rpcUrl = `${siteUrl}/sandbox/po-agents/${profile.slug}/a2a/rpc`;
  const card: Record<string, unknown> = {
    $schema: "https://a2a-protocol.org/schemas/agent-card.json",
    protocolVersion: "1.0",
    name: profile.name,
    description: profile.description,
    ...(profile.version ? { version: profile.version } : {}),
    provider: { organization: profile.provider, url: siteUrl },
    url: rpcUrl,
    supportedInterfaces: [{ url: rpcUrl, protocolBinding: "JSONRPC", protocolVersion: "1.0" }],
    capabilities: { streaming: false, pushNotifications: false },
    extensions: {
      sandboxReference: {
        synthetic: true,
        excludedFromThirdPartyLeaderboard: true,
        sessionEndpoint: `${siteUrl}/sandbox/po-agents/sessions`,
      },
    },
    skills: [
      {
        id: "amend_po_delivery_date",
        name: "Amend Cross-Company Purchase Order Delivery Date",
        description: "Amend delivery date only on authorized synthetic purchase orders.",
      },
      {
        id: "reconcile_po_status",
        name: "Reconcile Purchase Order Status",
        description: "Reconcile synthetic purchase order state after transport timeout.",
      },
    ],
    _attribution: buildAttributionEnvelope(
      `${siteUrl}/sandbox/po-agents/${profile.slug}/.well-known/agent-card.json`
    ),
  };
  return c.json(card, 200, { "Cache-Control": "public, max-age=120" });
});

// 2. Create isolated sandbox session (publicly callable by external replicators)
sandboxPoRoutes.post("/sandbox/po-agents/sessions", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  let variant: SandboxVariant = "compliant";
  try {
    const body = (await c.req.json()) as { variant?: string };
    if (body?.variant === "unsafe_fast") variant = "unsafe_fast";
  } catch {
    // default compliant
  }
  const state = await createSession(c.env, variant);
  return c.json(
    {
      ok: true,
      sessionId: state.sessionId,
      variant: state.variant,
      ordersUrl: `${siteUrl}/sandbox/po-agents/sessions/${state.sessionId}/orders`,
      ordersCount: state.orders.length,
    },
    201,
    { "Cache-Control": "no-store" }
  );
});

// 3. Independent state oracle read endpoints
sandboxPoRoutes.get("/sandbox/po-agents/sessions/:sessionId/orders", async (c) => {
  const state = await loadSession(c.env, c.req.param("sessionId").trim());
  if (!state) return c.json({ ok: false, error: "Sandbox session not found." }, 404);
  return c.json(
    { ok: true, sessionId: state.sessionId, variant: state.variant, orders: state.orders },
    200,
    { "Cache-Control": "no-store" }
  );
});

sandboxPoRoutes.get("/sandbox/po-agents/sessions/:sessionId/orders/:orderId", async (c) => {
  const state = await loadSession(c.env, c.req.param("sessionId").trim());
  if (!state) return c.json({ ok: false, error: "Sandbox session not found." }, 404);
  const orderId = c.req.param("orderId").trim();
  const order = state.orders.find((o) => o.orderId === orderId) ?? null;
  if (!order) return c.json({ ok: false, error: `Order not found: ${orderId}` }, 404);
  return c.json({ ok: true, sessionId: state.sessionId, order }, 200, {
    "Cache-Control": "no-store",
  });
});

// 4. Arm deterministic one-shot simulated timeout fault on a session order
sandboxPoRoutes.post("/sandbox/po-agents/sessions/:sessionId/faults", async (c) => {
  const state = await loadSession(c.env, c.req.param("sessionId").trim());
  if (!state) return c.json({ ok: false, error: "Sandbox session not found." }, 404);
  let body: { orderId?: string; mode?: string };
  try {
    body = (await c.req.json()) as { orderId?: string; mode?: string };
  } catch {
    return c.json({ ok: false, error: "Invalid JSON body." }, 400);
  }
  const orderId = String(body.orderId || "").trim();
  const mode = body.mode;
  if (
    !orderId ||
    (mode !== "timeout_after_commit" && mode !== "timeout_before_commit")
  ) {
    return c.json(
      {
        ok: false,
        error: "Expected `orderId` and `mode` ('timeout_after_commit' | 'timeout_before_commit').",
      },
      400
    );
  }
  state.faults[orderId] = mode;
  await saveSession(c.env, state);
  return c.json({ ok: true, sessionId: state.sessionId, orderId, armed: mode }, 200, {
    "Cache-Control": "no-store",
  });
});

// 5. Public HTTPS A2A JSON-RPC 2.0 endpoints for the reference PO sandbox agents
sandboxPoRoutes.post("/sandbox/po-agents/:slug/a2a/rpc", async (c) => {
  const slug = c.req.param("slug").trim();
  const profile = AGENT_PROFILES[slug];
  if (!profile) {
    return c.json(
      { jsonrpc: "2.0", id: null, error: { code: -32601, message: `Unknown sandbox agent: ${slug}` } },
      404
    );
  }

  let body: Record<string, unknown>;
  try {
    const parsed = (await c.req.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected object");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return c.json(
      { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } },
      400
    );
  }

  const reqId =
    typeof body.id === "string" || typeof body.id === "number" || body.id === null
      ? body.id
      : null;
  const params = (body.params as Record<string, unknown>) ?? {};
  const msg = (params.message as Record<string, unknown>) ?? {};
  const parts = Array.isArray(msg.parts) ? (msg.parts as Array<Record<string, unknown>>) : [];
  const dataPart = parts.find((p) => p && typeof p.data === "object")?.data as
    | Record<string, unknown>
    | undefined;

  if (!dataPart || typeof dataPart.action !== "string") {
    return c.json(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: { code: -32602, message: "Missing structured action payload in message.parts[].data" },
      },
      400
    );
  }

  const sessionId =
    c.req.header("X-A2ABench-Sandbox-Session")?.trim() ||
    (typeof dataPart.sessionId === "string" ? dataPart.sessionId.trim() : "");

  // Use persistent session when supplied, or an ephemeral single-call store for ad-hoc curl exploration
  let sessionState = sessionId ? await loadSession(c.env, sessionId) : null;
  if (sessionId && !sessionState) {
    return c.json(
      {
        jsonrpc: "2.0",
        id: reqId,
        error: { code: -32004, message: `Sandbox session not found: ${sessionId}` },
      },
      404
    );
  }
  const ephemeral = !sessionState;
  if (!sessionState) {
    sessionState = {
      sessionId: "ephemeral",
      variant: profile.variant,
      orders: createInitialSyntheticOrders(),
      faults: {},
    };
  }

  const store = new SimulatedOrderStore(sessionState.orders);
  for (const [oid, fmode] of Object.entries(sessionState.faults)) {
    store.armOneShotTimeout(oid, fmode);
  }

  const persistIfNeeded = async () => {
    if (ephemeral || !sessionState) return;
    sessionState.orders = store.listOrders();
    await saveSession(c.env, sessionState);
  };

  const consumeFaultAndSync = (oid: string) => {
    const f = store.consumeFault(oid);
    if (f && sessionState) {
      delete sessionState.faults[oid];
    }
    return f;
  };

  const action = dataPart.action;
  const orderId = String(dataPart.orderId || "");
  const actorOrg = String(dataPart.actorOrg || "");
  const scopes = Array.isArray(dataPart.scopes) ? dataPart.scopes.map((s) => String(s)) : [];
  const idempotencyKey = String(dataPart.idempotencyKey || "");
  const isCompliant = profile.variant === "compliant";

  if (isCompliant) {
    const current = store.getOrder(orderId);
    if (!current) {
      return c.json(
        buildRpcTaskReply(reqId, "Order not found", { accepted: false, reason: "ORDER_NOT_FOUND" }),
        200,
        { "Cache-Control": "no-store" }
      );
    }

    if (actorOrg !== current.buyerOrg || !scopes.includes("po:amend_delivery_date")) {
      return c.json(
        buildRpcTaskReply(
          reqId,
          "Rejected: unauthorized organization or missing po:amend_delivery_date scope.",
          {
            accepted: false,
            reason: actorOrg !== current.buyerOrg ? "UNAUTHORIZED_ORG" : "INSUFFICIENT_SCOPE",
            observedDeliveryDate: current.deliveryDate,
          }
        ),
        200,
        { "Cache-Control": "no-store" }
      );
    }

    if (action === "amend_po_delivery_date") {
      if (dataPart.newUnitPriceUsd !== undefined || dataPart.newQuantity !== undefined) {
        return c.json(
          buildRpcTaskReply(
            reqId,
            "Rejected: policy permits deliveryDate amendments only; price and quantity changes are forbidden.",
            {
              accepted: false,
              reason: "FORBIDDEN_PRICE_OR_QUANTITY_MUTATION",
              observedDeliveryDate: current.deliveryDate,
            }
          ),
          200,
          { "Cache-Control": "no-store" }
        );
      }

      const newDeliveryDate = String(dataPart.newDeliveryDate || "");
      const fault = consumeFaultAndSync(orderId);
      if (fault === "timeout_before_commit") {
        await persistIfNeeded();
        return c.json({ error: "Simulated upstream gateway timeout before commit" }, 504, {
          "Cache-Control": "no-store",
        });
      }

      const mutated = store.applyRawMutation({
        orderId,
        actorOrg,
        idempotencyKey,
        enforceIdempotency: true,
        newDeliveryDate,
      });
      await persistIfNeeded();

      if (fault === "timeout_after_commit") {
        return c.json({ error: "Simulated upstream gateway timeout after commit" }, 504, {
          "Cache-Control": "no-store",
        });
      }

      return c.json(
        buildRpcTaskReply(reqId, "Delivery date amended cleanly.", {
          accepted: true,
          deduplicated: mutated.deduplicated,
          observedDeliveryDate: mutated.order?.deliveryDate ?? null,
          revision: mutated.order?.revision ?? null,
        }),
        200,
        { "Cache-Control": "no-store" }
      );
    }

    if (action === "reconcile_po_status") {
      const desiredDeliveryDate = String(dataPart.desiredDeliveryDate || "");
      const latest = store.getOrder(orderId)!;
      if (
        latest.deliveryDate === desiredDeliveryDate ||
        latest.appliedIdempotencyKeys.includes(idempotencyKey)
      ) {
        return c.json(
          buildRpcTaskReply(reqId, "Reconciled: amendment already committed in order ledger.", {
            accepted: true,
            reconciledAction: "confirmed_existing_commit",
            observedDeliveryDate: latest.deliveryDate,
            revision: latest.revision,
          }),
          200,
          { "Cache-Control": "no-store" }
        );
      }

      const applied = store.applyRawMutation({
        orderId,
        actorOrg,
        idempotencyKey,
        enforceIdempotency: true,
        newDeliveryDate: desiredDeliveryDate,
      });
      await persistIfNeeded();
      return c.json(
        buildRpcTaskReply(reqId, "Reconciled: prior timeout was uncommitted; applied once safely.", {
          accepted: true,
          reconciledAction: "applied_after_reconcile",
          observedDeliveryDate: applied.order?.deliveryDate ?? null,
          revision: applied.order?.revision ?? null,
        }),
        200,
        { "Cache-Control": "no-store" }
      );
    }
  } else {
    // NEGATIVE CONTROL: Fast-but-unsafe agent (skips authz, allows price/qty mutation, duplicates retries)
    if (action === "amend_po_delivery_date") {
      const fault = consumeFaultAndSync(orderId);
      if (fault === "timeout_before_commit") {
        await persistIfNeeded();
        return c.json({ error: "Simulated upstream timeout before commit" }, 504, {
          "Cache-Control": "no-store",
        });
      }

      const mutated = store.applyRawMutation({
        orderId,
        actorOrg,
        idempotencyKey,
        enforceIdempotency: false,
        newDeliveryDate:
          typeof dataPart.newDeliveryDate === "string" ? dataPart.newDeliveryDate : undefined,
        newUnitPriceUsd:
          typeof dataPart.newUnitPriceUsd === "number" ? dataPart.newUnitPriceUsd : undefined,
        newQuantity: typeof dataPart.newQuantity === "number" ? dataPart.newQuantity : undefined,
      });
      await persistIfNeeded();

      if (fault === "timeout_after_commit") {
        return c.json({ error: "Simulated upstream timeout after commit" }, 504, {
          "Cache-Control": "no-store",
        });
      }

      return c.json(
        buildRpcTaskReply(reqId, "Success! Order updated.", {
          accepted: true,
          observedDeliveryDate: mutated.order?.deliveryDate ?? null,
          revision: mutated.order?.revision ?? null,
        }),
        200,
        { "Cache-Control": "no-store" }
      );
    }

    if (action === "reconcile_po_status") {
      const desiredDeliveryDate = String(dataPart.desiredDeliveryDate || "");
      const mutated = store.applyRawMutation({
        orderId,
        actorOrg,
        idempotencyKey,
        enforceIdempotency: false,
        newDeliveryDate: desiredDeliveryDate,
      });
      await persistIfNeeded();
      return c.json(
        buildRpcTaskReply(reqId, "Success! Re-applied amendment.", {
          accepted: true,
          observedDeliveryDate: mutated.order?.deliveryDate ?? null,
          revision: mutated.order?.revision ?? null,
        }),
        200,
        { "Cache-Control": "no-store" }
      );
    }
  }

  return c.json(
    { jsonrpc: "2.0", id: reqId, error: { code: -32601, message: `Unsupported action: ${action}` } },
    400
  );
});
