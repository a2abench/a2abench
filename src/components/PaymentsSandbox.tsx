import React, { useMemo, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Check,
  Copy,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import { buildAttributionEnvelope, SITE_URL } from "../../packages/core/src/attribution";
import {
  buildPaymentRequirements,
  encodeHeaderBase64,
  verifyX402PaymentHeader,
  type X402RuntimeConfig,
} from "../../packages/core/src/x402";
import type { A2AAgentRecord, Grade } from "../../packages/core/src/types";

export interface PaymentsSandboxProps {
  locale: LocaleCode;
  messages: Messages;
  agents: A2AAgentRecord[];
}

type EndpointKey =
  | "/api/v1/pro/deep-trace"
  | "/api/v1/pro/live-stress"
  | "/api/v1/datasets/training-corpus.jsonl";

type AgentTableFilter = "all" | "both" | "x402" | "refund";

interface EndpointSpec {
  path: EndpointKey;
  method: "GET" | "POST";
  priceUsd: number;
  label: string;
  shortDesc: string;
}

interface CapSpec {
  value: number;
  label: string;
  isExceededDemo?: boolean;
}

interface HandshakeTrace {
  source: "live_worker" | "local_simulator";
  endpoint: EndpointSpec;
  capUsd: number;
  mandatePayload: {
    mandate_id: string;
    max_usd: number;
    expires_at: string;
  };
  step1: {
    status: number;
    latencyMs: number;
    paymentRequiredHeader: string | null;
    body: unknown;
  };
  step2: {
    status: number;
    latencyMs: number;
    receiptIdHeader: string | null;
    paymentResponseHeader: string | null;
    capRejected: boolean;
    body: unknown;
    summaryLine: string;
  };
  executedAt: string;
}

const ENDPOINTS: readonly EndpointSpec[] = [
  {
    path: "/api/v1/pro/deep-trace",
    method: "GET",
    priceUsd: 0.002,
    label: "/api/v1/pro/deep-trace · $0.002",
    shortDesc: "Deep P50/P95/P99 traces & security check vectors",
  },
  {
    path: "/api/v1/pro/live-stress",
    method: "POST",
    priceUsd: 0.005,
    label: "/api/v1/pro/live-stress · $0.005",
    shortDesc: "On-demand multi-probe Cloudflare Edge audit",
  },
  {
    path: "/api/v1/datasets/training-corpus.jsonl",
    method: "GET",
    priceUsd: 0.02,
    label: "/api/v1/datasets/training-corpus.jsonl · $0.02",
    shortDesc: "Signed CC BY 4.0 NDJSON benchmark training corpus",
  },
] as const;

const CAP_OPTIONS: readonly CapSpec[] = [
  { value: 0.001, label: "$0.001 (Cap Exceeded Demo)", isExceededDemo: true },
  { value: 0.05, label: "$0.05" },
  { value: 1.0, label: "$1.00" },
] as const;

const SANDBOX_FALLBACK_CONFIG: X402RuntimeConfig = {
  mode: "sandbox",
  network: "eip155:84532",
  asset: "USDC",
  payTo: "0xA2ABenchSandboxReceiver000000000000000001",
  facilitatorUrl: "https://x402.org/facilitator",
};

const ATTRIBUTION_ACK_VALUE = `CC-BY-4.0; source=A2ABench (${SITE_URL})`;

function getGradeBadgeClasses(grade: Grade): string {
  if (grade === "A+" || grade === "A") {
    return "bg-[var(--pass-bg)] text-[var(--pass-fg)]";
  }
  if (grade === "B+" || grade === "B") {
    return "bg-[var(--bg-subtle)] text-[var(--text-body)] border border-[var(--border-hairline)]";
  }
  if (grade === "C") {
    return "bg-[var(--warn-bg)] text-[var(--warn-fg)]";
  }
  return "bg-[var(--fail-bg)] text-[var(--fail-fg)]";
}

function renderHighlightedJson(data: unknown): React.ReactNode[] {
  const raw = JSON.stringify(data, null, 2);
  const tokenRegex =
    /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*"(\s*:)?|\b(?:true|false|null)\b|-?\d+(?:\.\d*)?(?:[eE][+-]?\d+)?)/g;

  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null = tokenRegex.exec(raw);
  let keyIdx = 0;

  while (match !== null) {
    if (match.index > lastIndex) {
      nodes.push(
        <span key={`p-${keyIdx++}`} className="text-[var(--text-tertiary)]">
          {raw.slice(lastIndex, match.index)}
        </span>
      );
    }

    const token = match[0];
    if (token.startsWith('"')) {
      if (match[2]) {
        const colonIdx = token.lastIndexOf(":");
        nodes.push(
          <span key={`k-${keyIdx++}`} className="text-[var(--text-primary)] font-medium">
            {token.slice(0, colonIdx)}
          </span>
        );
        nodes.push(
          <span key={`c-${keyIdx++}`} className="text-[var(--text-tertiary)]">
            {token.slice(colonIdx)}
          </span>
        );
      } else {
        nodes.push(
          <span key={`s-${keyIdx++}`} className="text-[var(--pass-fg)] font-normal">
            {token}
          </span>
        );
      }
    } else if (token === "null") {
      nodes.push(
        <span key={`n-${keyIdx++}`} className="text-[var(--text-tertiary)] italic">
          {token}
        </span>
      );
    } else {
      nodes.push(
        <span key={`v-${keyIdx++}`} className="text-[var(--warn-fg)] font-normal">
          {token}
        </span>
      );
    }

    lastIndex = tokenRegex.lastIndex;
    match = tokenRegex.exec(raw);
  }

  if (lastIndex < raw.length) {
    nodes.push(
      <span key={`t-${keyIdx++}`} className="text-[var(--text-tertiary)]">
        {raw.slice(lastIndex)}
      </span>
    );
  }

  return nodes;
}

export default function PaymentsSandbox({
  locale,
  messages,
  agents,
}: PaymentsSandboxProps) {
  const [selectedEndpoint, setSelectedEndpoint] = useState<EndpointKey>("/api/v1/pro/deep-trace");
  const [selectedCap, setSelectedCap] = useState<number>(0.05);
  const [running, setRunning] = useState(false);
  const [trace, setTrace] = useState<HandshakeTrace | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [tableFilter, setTableFilter] = useState<AgentTableFilter>("all");

  const activeEndpoint = useMemo(
    () => ENDPOINTS.find((e) => e.path === selectedEndpoint) ?? ENDPOINTS[0],
    [selectedEndpoint]
  );

  const primarySlug = agents[0]?.slug ?? "khoaphan-a2a-engineering";

  const copyText = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      const el = document.createElement("textarea");
      el.value = value;
      el.style.position = "fixed";
      el.style.opacity = "0";
      document.body.appendChild(el);
      el.select();
      document.execCommand("copy");
      document.body.removeChild(el);
    }
    setCopiedKey(key);
    window.setTimeout(() => {
      setCopiedKey((curr) => (curr === key ? null : curr));
    }, 1800);
  };

  const buildOfflineFallbackTrace = (
    endpoint: EndpointSpec,
    capUsd: number,
    mandatePayload: { mandate_id: string; max_usd: number; expires_at: string }
  ): HandshakeTrace => {
    const req402 = buildPaymentRequirements(endpoint.path, SANDBOX_FALLBACK_CONFIG);
    const encodedReq = encodeHeaderBase64(req402);

    const verification = verifyX402PaymentHeader({
      endpointPath: endpoint.path,
      paymentHeader: "x402-sandbox-demo",
      mandateHeader: JSON.stringify(mandatePayload),
      attributionAck: ATTRIBUTION_ACK_VALUE,
      config: SANDBOX_FALLBACK_CONFIG,
    });

    if (!verification.valid || !verification.receipt) {
      const rejected = buildPaymentRequirements(endpoint.path, SANDBOX_FALLBACK_CONFIG);
      rejected.error = verification.reason || "AP2 Mandate spend cap exceeded.";
      return {
        source: "local_simulator",
        endpoint,
        capUsd,
        mandatePayload,
        step1: {
          status: 402,
          latencyMs: 4,
          paymentRequiredHeader: encodedReq,
          body: req402,
        },
        step2: {
          status: 402,
          latencyMs: 3,
          receiptIdHeader: null,
          paymentResponseHeader: null,
          capRejected: true,
          body: rejected,
          summaryLine: rejected.error,
        },
        executedAt: new Date().toISOString(),
      };
    }

    const receipt = verification.receipt;
    const attribution = buildAttributionEnvelope(`${SITE_URL}${endpoint.path}`);
    const sampleAgent = agents[0];

    let payload: unknown;
    if (endpoint.path === "/api/v1/pro/deep-trace") {
      payload = {
        ok: true,
        endpoint: endpoint.path,
        receipt,
        count: sampleAgent ? 1 : 0,
        traces: sampleAgent
          ? [
              {
                slug: sampleAgent.slug,
                name: sampleAgent.name,
                grade: sampleAgent.grade,
                compositeScore: sampleAgent.compositeScore,
                latency: {
                  p50Ms: sampleAgent.p50Ms,
                  p95Ms: sampleAgent.p95Ms,
                  p99Ms: sampleAgent.p99Ms,
                  uptime30d: sampleAgent.uptime30d,
                },
              },
            ]
          : [],
        _attribution: attribution,
      };
    } else if (endpoint.path === "/api/v1/pro/live-stress") {
      payload = {
        ok: true,
        endpoint: endpoint.path,
        targetUrl: sampleAgent?.cardUrl ?? "https://agent.stripe.com/.well-known/agent-card.json",
        receipt,
        probeCount: 2,
        summary: {
          minTtfbMs: sampleAgent?.p50Ms ?? 142,
          maxTtfbMs: sampleAgent?.p95Ms ?? 298,
          avgTtfbMs: sampleAgent ? Math.round((sampleAgent.p50Ms + sampleAgent.p95Ms) / 2) : 220,
          successRatePct: 100,
        },
        _attribution: attribution,
      };
    } else {
      payload = {
        format: "application/x-ndjson",
        total_lines: agents.length + 1,
        header_record: {
          record_type: "license_and_payment_receipt",
          license: "CC-BY-4.0-Attribution-Required",
          mandatory_citation: `Source: A2ABench (${SITE_URL})`,
          attribution_ack_recorded: ATTRIBUTION_ACK_VALUE,
          payment_receipt: receipt,
          _attribution: attribution,
        },
        first_agent_record: sampleAgent
          ? {
              record_type: "a2a_benchmark_agent",
              rank: 1,
              slug: sampleAgent.slug,
              grade: sampleAgent.grade,
              compositeScore: sampleAgent.compositeScore,
            }
          : null,
      };
    }

    return {
      source: "local_simulator",
      endpoint,
      capUsd,
      mandatePayload,
      step1: {
        status: 402,
        latencyMs: 4,
        paymentRequiredHeader: encodedReq,
        body: req402,
      },
      step2: {
        status: 200,
        latencyMs: 6,
        receiptIdHeader: receipt.receipt_id,
        paymentResponseHeader: encodeHeaderBase64(receipt),
        capRejected: false,
        body: payload,
        summaryLine: `Settled $${receipt.amount_usd} USDC · Receipt ${receipt.receipt_id}`,
      },
      executedAt: new Date().toISOString(),
    };
  };

  const runHandshake = async () => {
    setRunning(true);

    const endpoint = activeEndpoint;
    const mandatePayload = {
      mandate_id: `ap2_mandate_${Math.random().toString(36).slice(2, 8)}`,
      max_usd: selectedCap,
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    };

    const requestUrl =
      endpoint.path === "/api/v1/pro/deep-trace"
        ? `${endpoint.path}?slug=${encodeURIComponent(primarySlug)}`
        : endpoint.path;

    const postBody =
      endpoint.method === "POST"
        ? JSON.stringify({ slug: primarySlug, probes: 2, demo: true })
        : undefined;

    try {
      // STEP 1: Unauthenticated request -> Expect HTTP 402 PAYMENT-REQUIRED
      const step1Headers: Record<string, string> = {};
      if (endpoint.method === "POST") {
        step1Headers["Content-Type"] = "application/json";
      }
      // Training corpus enforces attribution ack header prior to HTTP 402 challenge
      if (endpoint.path === "/api/v1/datasets/training-corpus.jsonl") {
        step1Headers["X-A2ABench-Attribution-Ack"] = ATTRIBUTION_ACK_VALUE;
      }

      const t1Start = performance.now();
      const res1 = await fetch(requestUrl, {
        method: endpoint.method,
        headers: step1Headers,
        body: postBody,
      });
      const step1Latency = Math.max(1, Math.round(performance.now() - t1Start));
      const res1Ct = res1.headers.get("content-type") ?? "";
      if (!res1Ct.includes("application/json")) {
        throw new Error("STATIC_PREVIEW_NO_WORKER");
      }
      const step1Body = (await res1.json()) as unknown;

      // STEP 2: Retry with PAYMENT-SIGNATURE + X-AP2-Mandate + X-A2ABench-Attribution-Ack
      const step2Headers: Record<string, string> = {
        "PAYMENT-SIGNATURE": "x402-sandbox-demo",
        "X-AP2-Mandate": JSON.stringify(mandatePayload),
        "X-A2ABench-Attribution-Ack": ATTRIBUTION_ACK_VALUE,
      };
      if (endpoint.method === "POST") {
        step2Headers["Content-Type"] = "application/json";
      }

      const t2Start = performance.now();
      const res2 = await fetch(requestUrl, {
        method: endpoint.method,
        headers: step2Headers,
        body: postBody,
      });
      const step2Latency = Math.max(1, Math.round(performance.now() - t2Start));
      const res2Ct = res2.headers.get("content-type") ?? "";

      let step2Body: unknown;
      if (res2Ct.includes("application/x-ndjson")) {
        const rawText = await res2.text();
        const lines = rawText
          .split("\n")
          .map((l) => l.trim())
          .filter(Boolean);
        const parsedLines = lines.slice(0, 2).map((line) => {
          try {
            return JSON.parse(line) as unknown;
          } catch {
            return line;
          }
        });
        step2Body = {
          format: "application/x-ndjson",
          total_lines: lines.length,
          header_record: parsedLines[0] ?? null,
          first_agent_record: parsedLines[1] ?? null,
        };
      } else if (res2Ct.includes("application/json")) {
        step2Body = (await res2.json()) as unknown;
      } else {
        throw new Error("UNEXPECTED_RESPONSE_FORMAT");
      }

      const receiptHeader = res2.headers.get("X-Payment-Receipt-Id");
      const paymentRespHeader = res2.headers.get("PAYMENT-RESPONSE");
      const capRejected = res2.status === 402;
      const errorText =
        capRejected &&
        typeof step2Body === "object" &&
        step2Body !== null &&
        "error" in step2Body &&
        typeof (step2Body as { error?: unknown }).error === "string"
          ? (step2Body as { error: string }).error
          : `AP2 Mandate rejected ($${selectedCap} cap < $${endpoint.priceUsd} price)`;

      setTrace({
        source: "live_worker",
        endpoint,
        capUsd: selectedCap,
        mandatePayload,
        step1: {
          status: res1.status,
          latencyMs: step1Latency,
          paymentRequiredHeader: res1.headers.get("PAYMENT-REQUIRED"),
          body: step1Body,
        },
        step2: {
          status: res2.status,
          latencyMs: step2Latency,
          receiptIdHeader: receiptHeader,
          paymentResponseHeader: paymentRespHeader,
          capRejected,
          body: step2Body,
          summaryLine: capRejected
            ? errorText
            : `Settled $${endpoint.priceUsd} USDC · Receipt ${receiptHeader ?? "verified"}`,
        },
        executedAt: new Date().toISOString(),
      });
    } catch {
      // Static-only preview fallback using @core/x402 protocol functions
      setTrace(buildOfflineFallbackTrace(endpoint, selectedCap, mandatePayload));
    } finally {
      setRunning(false);
    }
  };

  // Filtered & ranked x402 / AP2 agents table
  const commerceReadyAgents = useMemo(() => {
    const base = agents
      .filter((a) => a.payment.supportsX402 || a.payment.supportsAP2)
      .sort((a, b) => {
        if (b.scores.payment !== a.scores.payment) return b.scores.payment - a.scores.payment;
        return b.compositeScore - a.compositeScore;
      });

    switch (tableFilter) {
      case "both":
        return base.filter((a) => a.payment.supportsX402 && a.payment.supportsAP2);
      case "x402":
        return base.filter((a) => a.payment.supportsX402);
      case "refund":
        return base.filter((a) => a.payment.refundIdempotent);
      case "all":
      default:
        return base;
    }
  }, [agents, tableFilter]);

  const commerceCounts = useMemo(() => {
    const base = agents.filter((a) => a.payment.supportsX402 || a.payment.supportsAP2);
    return {
      all: base.length,
      both: base.filter((a) => a.payment.supportsX402 && a.payment.supportsAP2).length,
      x402: base.filter((a) => a.payment.supportsX402).length,
      refund: base.filter((a) => a.payment.refundIdempotent).length,
    };
  }, [agents]);

  const willExceedCap = selectedCap < activeEndpoint.priceUsd;

  return (
    <div className="space-y-14">
      {/* 1. Interactive x402 + AP2 Handshake Sandbox */}
      <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-7">
        <div className="space-y-2 max-w-3xl">
          <h2 className="text-[22px] sm:text-[24px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            {messages.payments.sandboxTitle}
          </h2>
          <p className="text-[15px] leading-[1.72] font-normal text-[var(--text-body)]">
            {messages.payments.sandboxDesc}
          </p>
        </div>

        {/* Direct-Click Control Shelf (ZERO <select> Dropdowns) */}
        <div className="p-5 sm:p-6 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-5">
          {/* Endpoint Direct-Click Chips */}
          <div className="space-y-2.5">
            <div className="text-[13px] font-medium text-[var(--text-secondary)]">
              {messages.payments.endpointLabel}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {ENDPOINTS.map((ep) => {
                const active = selectedEndpoint === ep.path;
                return (
                  <button
                    key={ep.path}
                    type="button"
                    onClick={() => setSelectedEndpoint(ep.path)}
                    dir="ltr"
                    className={`facet-chip font-mono text-[13px] cursor-pointer ${
                      active ? "facet-chip-active" : ""
                    }`}
                  >
                    {ep.label}
                  </button>
                );
              })}
            </div>
            <p className="text-[13px] font-normal text-[var(--text-tertiary)]">
              <span className="font-mono font-medium text-[var(--text-secondary)] me-2 ltr-isolate">
                {activeEndpoint.method}
              </span>
              {activeEndpoint.shortDesc}
            </p>
          </div>

          <div className="h-px bg-[var(--border-hairline)]" />

          {/* AP2 Spend Cap Direct-Click Chips */}
          <div className="space-y-2.5">
            <div className="text-[13px] font-medium text-[var(--text-secondary)]">
              {messages.payments.mandateCapLabel}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {CAP_OPTIONS.map((cap) => {
                const active = selectedCap === cap.value;
                return (
                  <button
                    key={cap.value}
                    type="button"
                    onClick={() => setSelectedCap(cap.value)}
                    className={`facet-chip cursor-pointer num-tabular ${
                      active ? "facet-chip-active" : ""
                    }`}
                  >
                    {cap.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="pt-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-t border-[var(--border-hairline)]">
            <div className="flex items-center gap-2 text-[13.5px] text-[var(--text-secondary)]">
              {willExceedCap ? (
                <>
                  <ShieldAlert className="w-4 h-4 shrink-0 text-[var(--warn-fg)]" />
                  <span>
                    AP2 guard preview: cap{" "}
                    <strong className="font-medium text-[var(--text-primary)] num-tabular">
                      ${selectedCap}
                    </strong>{" "}
                    &lt; endpoint price{" "}
                    <strong className="font-medium text-[var(--text-primary)] num-tabular">
                      ${activeEndpoint.priceUsd}
                    </strong>{" "}
                    (Step 2 will demonstrate HTTP 402 spend-cap enforcement).
                  </span>
                </>
              ) : (
                <>
                  <ShieldCheck className="w-4 h-4 shrink-0 text-[var(--pass-fg)]" />
                  <span>
                    AP2 guard preview: cap{" "}
                    <strong className="font-medium text-[var(--text-primary)] num-tabular">
                      ${selectedCap}
                    </strong>{" "}
                    covers{" "}
                    <strong className="font-medium text-[var(--text-primary)] num-tabular">
                      ${activeEndpoint.priceUsd}
                    </strong>{" "}
                    sandbox settlement.
                  </span>
                </>
              )}
            </div>

            {/* Single Primary Meituan Yellow CTA */}
            <button
              type="button"
              onClick={() => void runHandshake()}
              disabled={running}
              className="btn-brand h-11 px-5 rounded-xl text-[14px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
            >
              {running ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" />
                  <span>{messages.payments.simulating}</span>
                </>
              ) : (
                <>
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>Run 402 → AP2 → 200 Handshake</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Observable 3-Step Protocol Execution Trace */}
        {trace && (
          <div className="space-y-5">
            {/* Execution Provenance Bar */}
            <div className="px-4 py-3 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3 text-[13px]">
              <div className="flex items-center gap-2.5">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    trace.source === "live_worker"
                      ? "bg-[var(--pass-dot)]"
                      : "bg-[var(--text-tertiary)]"
                  }`}
                />
                <span className="font-medium text-[var(--text-primary)]">
                  {trace.source === "live_worker"
                    ? "Live Cloudflare Worker Response"
                    : "Local Protocol Simulator (Static Preview)"}
                </span>
                <span className="font-extralight text-[var(--text-tertiary)]">/</span>
                <span className="font-mono text-[12.5px] text-[var(--text-secondary)] ltr-isolate">
                  {trace.endpoint.method} {trace.endpoint.path}
                </span>
              </div>
              <span className="text-[12px] font-mono text-[var(--text-tertiary)] num-tabular">
                Step 1: {trace.step1.latencyMs}ms · Step 2: {trace.step2.latencyMs}ms
              </span>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              {/* Step 1: HTTP 402 Challenge */}
              <div className="p-5 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-col gap-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {messages.payments.step1Title}
                  </h3>
                  <span className="px-2 py-0.5 rounded-md text-[12px] font-mono font-medium bg-[var(--warn-bg)] text-[var(--warn-fg)] num-tabular">
                    HTTP {trace.step1.status}
                  </span>
                </div>

                {trace.step1.paymentRequiredHeader && (
                  <div
                    dir="ltr"
                    className="px-3 py-2 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[11.5px] font-mono text-[var(--text-secondary)] truncate"
                    title={trace.step1.paymentRequiredHeader}
                  >
                    <span className="text-[var(--text-primary)] font-medium">
                      PAYMENT-REQUIRED:
                    </span>{" "}
                    {trace.step1.paymentRequiredHeader.slice(0, 42)}…
                  </div>
                )}

                <div className="flex-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden flex flex-col">
                  <div className="flex items-center justify-between px-3.5 py-2 border-b border-[var(--border-hairline)]">
                    <span className="text-[11.5px] font-mono text-[var(--text-tertiary)]">
                      402 PaymentRequirements
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText("step1", JSON.stringify(trace.step1.body, null, 2))}
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {copiedKey === "step1" ? (
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === "step1" ? messages.table.copied : "Copy"}</span>
                    </button>
                  </div>
                  <pre
                    dir="ltr"
                    className="p-3.5 text-[12px] font-mono leading-[1.68] overflow-auto max-h-[300px]"
                  >
                    <code>{renderHighlightedJson(trace.step1.body)}</code>
                  </pre>
                </div>
              </div>

              {/* Step 2: Signed Headers & AP2 Mandate Proof */}
              <div className="p-5 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-col gap-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {messages.payments.step2Title}
                  </h3>
                  <span className="px-2 py-0.5 rounded-md text-[12px] font-mono font-medium bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[var(--text-body)]">
                    AP2 + x402
                  </span>
                </div>

                <div className="px-3.5 py-2.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-hairline)] text-[12.5px] text-[var(--text-body)] flex items-center justify-between gap-2">
                  <span>Spend Cap Check</span>
                  <span
                    className={`font-mono font-medium num-tabular ${
                      trace.step2.capRejected ? "text-[var(--fail-fg)]" : "text-[var(--pass-fg)]"
                    }`}
                  >
                    ${trace.capUsd} {trace.step2.capRejected ? "<" : ">="} $
                    {trace.endpoint.priceUsd}
                  </span>
                </div>

                <div className="flex-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden flex flex-col">
                  <div className="flex items-center justify-between px-3.5 py-2 border-b border-[var(--border-hairline)]">
                    <span className="text-[11.5px] font-mono text-[var(--text-tertiary)]">
                      Retry Request Headers
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        copyText(
                          "step2Headers",
                          JSON.stringify(
                            {
                              "PAYMENT-SIGNATURE": "x402-sandbox-demo",
                              "X-AP2-Mandate": trace.mandatePayload,
                              "X-A2ABench-Attribution-Ack": ATTRIBUTION_ACK_VALUE,
                            },
                            null,
                            2
                          )
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {copiedKey === "step2Headers" ? (
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === "step2Headers" ? messages.table.copied : "Copy"}</span>
                    </button>
                  </div>
                  <pre
                    dir="ltr"
                    className="p-3.5 text-[12px] font-mono leading-[1.68] overflow-auto max-h-[300px]"
                  >
                    <code>
                      {renderHighlightedJson({
                        method: trace.endpoint.method,
                        url: trace.endpoint.path,
                        headers: {
                          "PAYMENT-SIGNATURE": "x402-sandbox-demo",
                          "X-AP2-Mandate": trace.mandatePayload,
                          "X-A2ABench-Attribution-Ack": ATTRIBUTION_ACK_VALUE,
                        },
                      })}
                    </code>
                  </pre>
                </div>
              </div>

              {/* Step 3: Settled Receipt & Payload (or AP2 Rejection) */}
              <div className="p-5 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-col gap-3.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)]">
                    {messages.payments.step3Title}
                  </h3>
                  <span
                    className={`px-2 py-0.5 rounded-md text-[12px] font-mono font-medium num-tabular ${
                      trace.step2.capRejected
                        ? "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                        : "bg-[var(--pass-bg)] text-[var(--pass-fg)]"
                    }`}
                  >
                    HTTP {trace.step2.status}
                  </span>
                </div>

                <div
                  className={`px-3.5 py-2.5 rounded-lg text-[12.5px] leading-[1.55] font-medium ${
                    trace.step2.capRejected
                      ? "bg-[var(--fail-bg)] text-[var(--fail-fg)]"
                      : "bg-[var(--pass-bg)] text-[var(--pass-fg)]"
                  }`}
                >
                  {trace.step2.summaryLine}
                </div>

                <div className="flex-1 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] overflow-hidden flex flex-col">
                  <div className="flex items-center justify-between px-3.5 py-2 border-b border-[var(--border-hairline)]">
                    <span className="text-[11.5px] font-mono text-[var(--text-tertiary)]">
                      {trace.step2.capRejected ? "AP2 Enforcement Response" : "200 OK + _attribution"}
                    </span>
                    <button
                      type="button"
                      onClick={() => copyText("step3", JSON.stringify(trace.step2.body, null, 2))}
                      className="inline-flex items-center gap-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {copiedKey === "step3" ? (
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedKey === "step3" ? messages.table.copied : "Copy"}</span>
                    </button>
                  </div>
                  <pre
                    dir="ltr"
                    className="p-3.5 text-[12px] font-mono leading-[1.68] overflow-auto max-h-[300px]"
                  >
                    <code>{renderHighlightedJson(trace.step2.body)}</code>
                  </pre>
                </div>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* 2. Three Metered Access Tier Cards */}
      <section className="space-y-6">
        <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
          {messages.payments.tiersTitle}
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Free Public */}
          <div className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-[13px] font-medium text-[var(--text-secondary)]">
                01 <span className="font-extralight text-[var(--text-tertiary)]">/</span> Public
              </div>
              <h3 className="text-[18px] font-semibold text-[var(--text-primary)]">
                {messages.payments.tierFreeName}
              </h3>
              <div className="flex items-baseline">
                <span className="text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                  $0
                </span>
                <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)]">
                  /call
                </span>
              </div>
              <p className="text-[14.5px] leading-[1.72] font-normal text-[var(--text-body)]">
                {messages.payments.tierFreeDesc}
              </p>
            </div>
            <ul
              dir="ltr"
              className="pt-4 border-t border-[var(--border-hairline)] space-y-1.5 text-[12.5px] font-mono text-[var(--text-secondary)]"
            >
              <li>GET /index.md (~280 tokens)</li>
              <li>GET /llms.txt · /api/v1/leaderboard.json</li>
              <li>POST /api/v1/inspect · /api/v1/recommend</li>
            </ul>
          </div>

          {/* x402 Pay-Per-Call */}
          <div className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-strong)] flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-[13px] font-medium text-[var(--text-secondary)]">
                02 <span className="font-extralight text-[var(--text-tertiary)]">/</span> x402 + AP2
              </div>
              <h3 className="text-[18px] font-semibold text-[var(--text-primary)]">
                {messages.payments.tierX402Name}
              </h3>
              <div className="flex items-baseline">
                <span className="text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                  $0.002
                </span>
                <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)]">
                  – $0.005 /call
                </span>
              </div>
              <p className="text-[14.5px] leading-[1.72] font-normal text-[var(--text-body)]">
                {messages.payments.tierX402Desc}
              </p>
            </div>
            <ul
              dir="ltr"
              className="pt-4 border-t border-[var(--border-hairline)] space-y-1.5 text-[12.5px] font-mono text-[var(--text-secondary)]"
            >
              <li>GET /api/v1/pro/deep-trace ($0.002)</li>
              <li>POST /api/v1/pro/live-stress ($0.005)</li>
              <li>Header: PAYMENT-SIGNATURE + X-AP2-Mandate</li>
            </ul>
          </div>

          {/* Licensed AI Training Corpus */}
          <div className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="text-[13px] font-medium text-[var(--text-secondary)]">
                03 <span className="font-extralight text-[var(--text-tertiary)]">/</span> CC BY 4.0 + TDM
              </div>
              <h3 className="text-[18px] font-semibold text-[var(--text-primary)]">
                {messages.payments.tierCorpusName}
              </h3>
              <div className="flex items-baseline">
                <span className="text-[36px] leading-none font-light tracking-[-0.03em] text-[var(--text-primary)] num-tabular">
                  $0.02
                </span>
                <span className="ms-1 text-[14px] font-extralight text-[var(--text-tertiary)]">
                  /export
                </span>
              </div>
              <p className="text-[14.5px] leading-[1.72] font-normal text-[var(--text-body)]">
                {messages.payments.tierCorpusDesc}
              </p>
            </div>
            <ul
              dir="ltr"
              className="pt-4 border-t border-[var(--border-hairline)] space-y-1.5 text-[12.5px] font-mono text-[var(--text-secondary)]"
            >
              <li>GET /api/v1/datasets/training-corpus.jsonl</li>
              <li>Header: X-A2ABench-Attribution-Ack</li>
              <li>Signed CC BY 4.0 Attribution Receipt</li>
            </ul>
          </div>
        </div>
      </section>

      {/* 3. Ranked Table of x402 / AP2-Ready Agents (72px rows) */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            {messages.payments.readyAgentsTitle}
          </h2>

          {/* Direct-Click Table Filter Chips (Zero Dropdowns) */}
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "all", label: "All Ready", count: commerceCounts.all },
                { id: "both", label: "x402 + AP2", count: commerceCounts.both },
                { id: "x402", label: messages.filters.x402Only, count: commerceCounts.x402 },
                { id: "refund", label: messages.payments.refundLabel, count: commerceCounts.refund },
              ] as Array<{ id: AgentTableFilter; label: string; count: number }>
            ).map((chip) => {
              const active = tableFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setTableFilter(chip.id)}
                  className={`facet-chip cursor-pointer inline-flex items-center gap-1.5 ${
                    active ? "facet-chip-active" : ""
                  }`}
                >
                  <span>{chip.label}</span>
                  <span
                    className={`text-[12px] font-light num-tabular ${
                      active ? "opacity-80" : "text-[var(--text-tertiary)]"
                    }`}
                  >
                    ({chip.count})
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="overflow-x-auto rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
          <table className="w-full border-collapse text-start">
            <thead>
              <tr className="border-b border-[var(--border-hairline)] text-[12.5px] font-medium text-[var(--text-secondary)]">
                <th className="py-3.5 ps-6 pe-3 text-start w-14">{messages.table.rank}</th>
                <th className="py-3.5 px-3 text-start">{messages.table.agent}</th>
                <th className="py-3.5 px-3 text-end">{messages.table.payments}</th>
                <th className="py-3.5 px-3 text-end">{messages.table.price}</th>
                <th className="py-3.5 px-3 text-start">{messages.payments.railsLabel}</th>
                <th className="py-3.5 px-3 text-start">{messages.payments.mandateLabel}</th>
                <th className="py-3.5 px-3 text-start">{messages.payments.refundLabel}</th>
                <th className="py-3.5 ps-3 pe-6 text-end">{messages.table.grade}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-hairline)]">
              {commerceReadyAgents.length === 0 ? (
                <tr>
                  <td
                    colSpan={8}
                    className="py-10 px-6 text-center text-[14px] text-[var(--text-secondary)]"
                  >
                    {messages.table.noResults}
                  </td>
                </tr>
              ) : (
                commerceReadyAgents.map((agent, idx) => {
                  const rankStr = String(idx + 1).padStart(2, "0");
                  return (
                    <tr
                      key={agent.slug}
                      className="h-[72px] hover:bg-[var(--bg-subtle)] transition-colors"
                    >
                      <td className="ps-6 pe-3 py-3 text-[15px] font-light text-[var(--text-tertiary)] num-tabular">
                        {rankStr}
                      </td>
                      <td className="px-3 py-3">
                        <a
                          href={localizePath(locale, `/agents/${agent.slug}`)}
                          className="group inline-flex flex-col"
                        >
                          <span className="text-[15px] font-semibold text-[var(--text-primary)] group-hover:underline">
                            {agent.name}
                          </span>
                          <span className="text-[12.5px] font-normal text-[var(--text-tertiary)]">
                            {agent.provider} · {messages.categories[agent.category]}
                          </span>
                        </a>
                      </td>
                      <td className="px-3 py-3 text-end whitespace-nowrap">
                        <span className="text-[15px] font-semibold text-[var(--text-primary)] num-tabular">
                          {agent.scores.payment}
                        </span>
                        <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)] num-tabular">
                          /100
                        </span>
                      </td>
                      <td className="px-3 py-3 text-end whitespace-nowrap">
                        {agent.payment.pricePerTaskUsd !== null ? (
                          <span className="text-[14px] font-normal text-[var(--text-primary)] num-tabular">
                            ${agent.payment.pricePerTaskUsd}
                            <span className="ms-0.5 text-[12px] font-extralight text-[var(--text-tertiary)]">
                              /task
                            </span>
                          </span>
                        ) : (
                          <span className="text-[13.5px] font-normal text-[var(--text-secondary)]">
                            {agent.payment.pricingModel}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-[13px] font-normal text-[var(--text-body)] ltr-isolate">
                        {agent.payment.settlementRails.length > 0
                          ? agent.payment.settlementRails.join(" · ")
                          : "—"}
                      </td>
                      <td className="px-3 py-3 text-[13px] whitespace-nowrap">
                        {agent.payment.supportsAP2 && agent.payment.mandateCapsSupported ? (
                          <span className="inline-flex items-center gap-1.5 text-[var(--pass-fg)] font-medium">
                            <Check className="w-3.5 h-3.5" />
                            <span>AP2 Caps</span>
                          </span>
                        ) : (
                          <span className="text-[var(--text-tertiary)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-[13px] whitespace-nowrap">
                        {agent.payment.refundIdempotent ? (
                          <span className="inline-flex items-center gap-1.5 text-[var(--text-body)] font-normal">
                            <Check className="w-3.5 h-3.5 text-[var(--pass-fg)] opacity-75" />
                            <span>Verified</span>
                          </span>
                        ) : (
                          <span className="text-[var(--text-tertiary)]">—</span>
                        )}
                      </td>
                      <td className="ps-3 pe-6 py-3 text-end whitespace-nowrap">
                        <div className="inline-flex items-center gap-2.5">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-md text-[12.5px] font-semibold num-tabular ${getGradeBadgeClasses(
                              agent.grade
                            )}`}
                          >
                            {agent.grade}
                          </span>
                          <a
                            href={localizePath(locale, `/agents/${agent.slug}`)}
                            aria-label={`${messages.table.viewReport}: ${agent.name}`}
                            className="p-1.5 rounded-lg text-[var(--text-tertiary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface)] transition-colors"
                          >
                            <ArrowUpRight className="w-4 h-4" />
                          </a>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Clean footer link to Submit */}
        <div className="flex flex-wrap items-center justify-between gap-3 text-[13.5px] text-[var(--text-secondary)]">
          <span>Building an x402 or AP2-enabled A2A agent?</span>
          <a
            href={localizePath(locale, "/submit")}
            className="inline-flex items-center gap-1.5 font-medium text-[var(--text-primary)] hover:underline"
          >
            <span>{messages.nav.submit}</span>
            <ArrowRight className="w-3.5 h-3.5 rtl:rotate-180" />
          </a>
        </div>
      </section>
    </div>
  );
}
