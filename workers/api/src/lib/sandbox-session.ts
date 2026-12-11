import {
  createInitialSyntheticOrders,
  type PurchaseOrderRecord,
} from "../../../../packages/core/src/scenario-po";
import type { WorkerEnv } from "./store";

export type SandboxVariant = "compliant" | "unsafe_fast";

interface SandboxSessionRow {
  session_id: string;
  variant: string;
  orders_json: string;
  faults_json: string;
}

export interface SandboxSessionState {
  sessionId: string;
  variant: SandboxVariant;
  orders: PurchaseOrderRecord[];
  faults: Record<string, "timeout_after_commit" | "timeout_before_commit">;
}

// Shared in-memory fallback for local Vitest unit tests when env.DB is absent
const memorySessions = new Map<string, SandboxSessionState>();

export async function createSandboxSession(
  env: Partial<WorkerEnv> | undefined,
  variant: SandboxVariant
): Promise<SandboxSessionState> {
  const sessionId = `sess_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const state: SandboxSessionState = {
    sessionId,
    variant,
    orders: createInitialSyntheticOrders(),
    faults: {},
  };

  if (env?.DB) {
    try {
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

export async function loadSandboxSession(
  env: Partial<WorkerEnv> | undefined,
  sessionId: string
): Promise<SandboxSessionState | null> {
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
          faults: JSON.parse(row.faults_json || "{}") as SandboxSessionState["faults"],
        };
      }
    } catch {
      // Fallback to memory
    }
  }
  return memorySessions.get(sessionId) ?? null;
}

export async function saveSandboxSession(
  env: Partial<WorkerEnv> | undefined,
  state: SandboxSessionState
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
