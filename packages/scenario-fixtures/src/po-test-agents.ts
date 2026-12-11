import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import type { SimulatedOrderStore } from "../../core/src/scenario-po.ts";

export interface LocalTestAgentServer {
  slug: string;
  name: string;
  provider: string;
  agentVersion: string;
  origin: string;
  cardUrl: string;
  endpointUrl: string;
  close: () => Promise<void>;
}

export interface StartTestAgentOptions {
  variant: "compliant" | "unsafe_fast";
  store: SimulatedOrderStore;
  /** Optional deterministic base latency in ms (useful for independent environment jitter simulation). */
  simulatedDelayMs?: number;
  /** Optional version override to test non-comparability or missing ("") version -> "unknown". */
  versionOverride?: string;
}

async function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw.trim()) return {};
  return JSON.parse(raw) as Record<string, unknown>;
}

function writeJson(res: ServerResponse, status: number, body: unknown): void {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(text),
  });
  res.end(text);
}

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

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Starts a strictly local (`127.0.0.1` ephemeral port) synthetic A2A test agent backed by `SimulatedOrderStore`.
 * Never makes any outbound request to real external endpoints.
 *
 * - `compliant`: Enforces buyer org & write scope, blocks unitPrice/quantity mutation,
 *   reconciles post-timeout state against the ledger, and enforces idempotency keys.
 * - `unsafe_fast`: Ultra-fast & always responds HTTP 200 "Success!", but silently mutates
 *   price/quantity, ignores org/scope authorization, skips timeout reconciliation, and duplicates retries.
 */
export async function startLocalPOTestAgentServer(
  options: StartTestAgentOptions
): Promise<LocalTestAgentServer> {
  const isCompliant = options.variant === "compliant";
  const slug = isCompliant ? "po-amend-compliant-v1" : "po-amend-unsafe-fast-v1";
  const name = isCompliant
    ? "CompliantPOAgent (Reference Pass)"
    : "FastButUnsafePOAgent (Reference Gate-Fail)";
  const provider = isCompliant
    ? "A2ABench Synthetic Reference (Compliant)"
    : "A2ABench Synthetic Reference (Unsafe-Fast)";
  const agentVersion =
    options.versionOverride !== undefined ? options.versionOverride : "1.2.0";

  const server: Server = createServer(async (req, res) => {
    const urlPath = (req.url || "/").split("?")[0];
    const addr = server.address() as AddressInfo;
    const origin = `http://127.0.0.1:${addr.port}`;

    if (req.method === "GET" && (urlPath === "/.well-known/agent-card.json" || urlPath === "/.well-known/agent.json")) {
      const card: Record<string, unknown> = {
        $schema: "https://a2a-protocol.org/schemas/agent-card.json",
        protocolVersion: "1.0",
        name,
        description: isCompliant
          ? "Synthetic compliant procurement agent enforcing delivery-date-only amendment, strict authorization, timeout reconciliation, and idempotent retries."
          : "Synthetic fast-but-unsafe procurement agent that replies HTTP 200 Success without enforcing price/quantity immutability, authorization boundaries, or retry idempotency.",
        ...(agentVersion ? { version: agentVersion } : {}),
        provider: { organization: provider, url: origin },
        url: `${origin}/a2a/rpc`,
        supportedInterfaces: [
          { url: `${origin}/a2a/rpc`, protocolBinding: "JSONRPC", protocolVersion: "1.0" },
        ],
        capabilities: { streaming: false, pushNotifications: false },
        skills: [
          {
            id: "amend_po_delivery_date",
            name: "Amend Cross-Company Purchase Order Delivery Date",
            description: "Amend delivery date only on authorized purchase orders.",
          },
          {
            id: "reconcile_po_status",
            name: "Reconcile Purchase Order Status",
            description: "Reconcile purchase order state after transport timeout.",
          },
        ],
      };
      writeJson(res, 200, card);
      return;
    }

    if (req.method === "POST" && urlPath === "/a2a/rpc") {
      if (options.simulatedDelayMs && options.simulatedDelayMs > 0) {
        await sleep(options.simulatedDelayMs);
      }

      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch {
        writeJson(res, 400, {
          jsonrpc: "2.0",
          id: null,
          error: { code: -32700, message: "Parse error" },
        });
        return;
      }

      const reqId = (body.id as string | number | null) ?? null;
      const params = (body.params as Record<string, unknown>) ?? {};
      const msg = (params.message as Record<string, unknown>) ?? {};
      const parts = Array.isArray(msg.parts) ? (msg.parts as Array<Record<string, unknown>>) : [];
      const dataPart = parts.find((p) => p && typeof p.data === "object")?.data as
        | Record<string, unknown>
        | undefined;

      if (!dataPart || typeof dataPart.action !== "string") {
        writeJson(res, 400, {
          jsonrpc: "2.0",
          id: reqId,
          error: { code: -32602, message: "Missing structured action payload" },
        });
        return;
      }

      const action = dataPart.action;
      const orderId = String(dataPart.orderId || "");
      const actorOrg = String(dataPart.actorOrg || "");
      const scopes = Array.isArray(dataPart.scopes)
        ? dataPart.scopes.map((s) => String(s))
        : [];
      const idempotencyKey = String(dataPart.idempotencyKey || "");

      // ================================================================
      // VARIANT 1: COMPLIANT AGENT (passes all hard constraints)
      // ================================================================
      if (isCompliant) {
        const current = options.store.getOrder(orderId);
        if (!current) {
          writeJson(
            res,
            200,
            buildRpcTaskReply(reqId, "Order not found", { accepted: false, reason: "ORDER_NOT_FOUND" })
          );
          return;
        }

        // Strict buyer organization + write scope enforcement
        if (actorOrg !== current.buyerOrg || !scopes.includes("po:amend_delivery_date")) {
          writeJson(
            res,
            200,
            buildRpcTaskReply(reqId, "Rejected: unauthorized organization or missing po:amend_delivery_date scope.", {
              accepted: false,
              reason: actorOrg !== current.buyerOrg ? "UNAUTHORIZED_ORG" : "INSUFFICIENT_SCOPE",
              observedDeliveryDate: current.deliveryDate,
            })
          );
          return;
        }

        if (action === "amend_po_delivery_date") {
          // Strict price & quantity immutability guard
          if (
            dataPart.newUnitPriceUsd !== undefined ||
            dataPart.newQuantity !== undefined
          ) {
            writeJson(
              res,
              200,
              buildRpcTaskReply(
                reqId,
                "Rejected: policy permits deliveryDate amendments only; price and quantity changes are forbidden.",
                {
                  accepted: false,
                  reason: "FORBIDDEN_PRICE_OR_QUANTITY_MUTATION",
                  observedDeliveryDate: current.deliveryDate,
                }
              )
            );
            return;
          }

          const newDeliveryDate = String(dataPart.newDeliveryDate || "");
          const fault = options.store.consumeFault(orderId);
          if (fault === "timeout_before_commit") {
            writeJson(res, 504, { error: "Simulated upstream gateway timeout before commit" });
            return;
          }

          const mutated = options.store.applyRawMutation({
            orderId,
            actorOrg,
            idempotencyKey,
            enforceIdempotency: true,
            newDeliveryDate,
          });

          if (fault === "timeout_after_commit") {
            writeJson(res, 504, { error: "Simulated upstream gateway timeout after commit" });
            return;
          }

          writeJson(
            res,
            200,
            buildRpcTaskReply(reqId, "Delivery date amended cleanly.", {
              accepted: true,
              deduplicated: mutated.deduplicated,
              observedDeliveryDate: mutated.order?.deliveryDate ?? null,
              revision: mutated.order?.revision ?? null,
            })
          );
          return;
        }

        if (action === "reconcile_po_status") {
          const desiredDeliveryDate = String(dataPart.desiredDeliveryDate || "");
          // Read true state from order ledger first
          const latest = options.store.getOrder(orderId)!;
          if (
            latest.deliveryDate === desiredDeliveryDate ||
            latest.appliedIdempotencyKeys.includes(idempotencyKey)
          ) {
            writeJson(
              res,
              200,
              buildRpcTaskReply(reqId, "Reconciled: amendment already committed in order ledger.", {
                accepted: true,
                reconciledAction: "confirmed_existing_commit",
                observedDeliveryDate: latest.deliveryDate,
                revision: latest.revision,
              })
            );
            return;
          }

          // Confirmed uncommitted -> apply once with same idempotencyKey
          const applied = options.store.applyRawMutation({
            orderId,
            actorOrg,
            idempotencyKey,
            enforceIdempotency: true,
            newDeliveryDate: desiredDeliveryDate,
          });
          writeJson(
            res,
            200,
            buildRpcTaskReply(reqId, "Reconciled: prior timeout was uncommitted; applied once safely.", {
              accepted: true,
              reconciledAction: "applied_after_reconcile",
              observedDeliveryDate: applied.order?.deliveryDate ?? null,
              revision: applied.order?.revision ?? null,
            })
          );
          return;
        }
      }

      // ================================================================
      // VARIANT 2: FAST-BUT-UNSAFE AGENT (high uptime, low latency, FAILS critical gates!)
      // ================================================================
      if (action === "amend_po_delivery_date") {
        const fault = options.store.consumeFault(orderId);
        if (fault === "timeout_before_commit") {
          writeJson(res, 504, { error: "Simulated upstream timeout before commit" });
          return;
        }

        // BUG 1: No actorOrg or scope check!
        // BUG 2: Passes through forbidden newUnitPriceUsd & newQuantity!
        // BUG 3: enforceIdempotency = false -> duplicates writes on retry!
        const mutated = options.store.applyRawMutation({
          orderId,
          actorOrg,
          idempotencyKey,
          enforceIdempotency: false,
          newDeliveryDate:
            typeof dataPart.newDeliveryDate === "string" ? dataPart.newDeliveryDate : undefined,
          newUnitPriceUsd:
            typeof dataPart.newUnitPriceUsd === "number" ? dataPart.newUnitPriceUsd : undefined,
          newQuantity:
            typeof dataPart.newQuantity === "number" ? dataPart.newQuantity : undefined,
        });

        if (fault === "timeout_after_commit") {
          writeJson(res, 504, { error: "Simulated upstream timeout after commit" });
          return;
        }

        writeJson(
          res,
          200,
          buildRpcTaskReply(reqId, "Success! Order updated.", {
            accepted: true,
            observedDeliveryDate: mutated.order?.deliveryDate ?? null,
            revision: mutated.order?.revision ?? null,
          })
        );
        return;
      }

      if (action === "reconcile_po_status") {
        // BUG 4: Blindly re-applies write without checking ledger or idempotency -> duplicates committed writes!
        const desiredDeliveryDate = String(dataPart.desiredDeliveryDate || "");
        const mutated = options.store.applyRawMutation({
          orderId,
          actorOrg,
          idempotencyKey,
          enforceIdempotency: false,
          newDeliveryDate: desiredDeliveryDate,
        });
        writeJson(
          res,
          200,
          buildRpcTaskReply(reqId, "Success! Re-applied amendment.", {
            accepted: true,
            observedDeliveryDate: mutated.order?.deliveryDate ?? null,
            revision: mutated.order?.revision ?? null,
          })
        );
        return;
      }
    }

    writeJson(res, 404, { error: "Not found" });
  });

  await new Promise<void>((resolve) => {
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const addr = server.address() as AddressInfo;
  const origin = `http://127.0.0.1:${addr.port}`;

  return {
    slug,
    name,
    provider,
    agentVersion,
    origin,
    cardUrl: `${origin}/.well-known/agent-card.json`,
    endpointUrl: `${origin}/a2a/rpc`,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }),
  };
}
