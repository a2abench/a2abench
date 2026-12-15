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
import { paymentMessages } from "../i18n/payments";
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
  label: "trace" | "stress" | "dataset";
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
    latencyMs: number | null;
    paymentRequiredHeader: string | null;
    body: unknown;
  };
  step2: {
    status: number;
    latencyMs: number | null;
    receiptIdHeader: string | null;
    paymentResponseHeader: string | null;
    capRejected: boolean;
    body: unknown;
  };
  executedAt: string;
}

const ENDPOINTS: readonly EndpointSpec[] = [
  {
    path: "/api/v1/pro/deep-trace",
    method: "GET",
    priceUsd: 0.002,
    label: "trace",
  },
  {
    path: "/api/v1/pro/live-stress",
    method: "POST",
    priceUsd: 0.005,
    label: "stress",
  },
  {
    path: "/api/v1/datasets/training-corpus.jsonl",
    method: "GET",
    priceUsd: 0.02,
    label: "dataset",
  },
] as const;

const CAP_OPTIONS = [0.001, 0.05, 1] as const;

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
  const t = paymentMessages[locale];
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
      rejected.error = verification.reason || t.over;
      return {
        source: "local_simulator",
        endpoint,
        capUsd,
        mandatePayload,
        step1: {
          status: 402,
          latencyMs: null,
          paymentRequiredHeader: encodedReq,
          body: req402,
        },
        step2: {
          status: 402,
          latencyMs: null,
          receiptIdHeader: null,
          paymentResponseHeader: null,
          capRejected: true,
          body: rejected,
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
        latencyMs: null,
        paymentRequiredHeader: encodedReq,
        body: req402,
      },
      step2: {
        status: 200,
        latencyMs: null,
        receiptIdHeader: receipt.receipt_id,
        paymentResponseHeader: encodeHeaderBase64(receipt),
        capRejected: false,
        body: payload,
      },
      executedAt: new Date().toISOString(),
    };
  };

  const runHandshake = async () => {
    setTrace(null);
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
      const capRejected = res2.status === 402 && selectedCap < endpoint.priceUsd;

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
  const receipt = trace?.step2.receiptIdHeader;
  const accepted = trace && trace.step1.status === 402 && trace.step2.status === 200 && !!receipt;
  const prices = {
    free: t.free, x402_per_task: "x402", subscription: t.subscription,
    enterprise: t.enterprise, hybrid: t.hybrid,
  };

  function details(key: string, title: string, data: unknown, copy = data) {
    return <details className="min-w-0 rounded-xl border border-[var(--border-hairline)] p-4">
      <summary className="cursor-pointer text-sm font-medium">{title}</summary>
      <button type="button" className="bench-link my-3 text-sm cursor-pointer"
        onClick={() => void copyText(key, JSON.stringify(copy, null, 2))}>
        {copiedKey === key ? <Check size={14}/> : <Copy size={14}/>}
        {copiedKey === key ? messages.table.copied : t.copy}
      </button>
      <pre dir="ltr" className="overflow-auto max-h-72 text-xs leading-relaxed">
        <code>{renderHighlightedJson(data)}</code>
      </pre>
    </details>;
  }

  const headers = trace && {
    "PAYMENT-SIGNATURE": "x402-sandbox-demo",
    "X-AP2-Mandate": trace.mandatePayload,
    "X-A2ABench-Attribution-Ack": ATTRIBUTION_ACK_VALUE,
  };
  return (
    <div className="space-y-9 min-w-0">
      <section className="bench-panel space-y-6">
        <header className="space-y-2">
          <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight">{t.title}</h1>
          <p className="text-[15px] text-[var(--text-secondary)]">{t.intro}</p>
        </header>
        <fieldset className="space-y-2 min-w-0" disabled={running}>
          <legend className="font-medium text-sm">{t.service}</legend>
          <div className="flex flex-wrap gap-2">
            {ENDPOINTS.map(ep => <button type="button" key={ep.path}
              aria-pressed={ep.path === selectedEndpoint}
              onClick={() => { setSelectedEndpoint(ep.path); setTrace(null); }}
              className={`facet-chip cursor-pointer ${ep.path === selectedEndpoint ? "facet-chip-active" : ""}`}>
              {t[ep.label]} · <bdi dir="ltr">${ep.priceUsd}</bdi>
            </button>)}
          </div>
          <code className="block text-xs break-all text-[var(--text-secondary)]" dir="ltr">
            {activeEndpoint.method} {activeEndpoint.path}
          </code>
        </fieldset>
        <fieldset disabled={running} className="space-y-2 min-w-0">
          <legend className="font-medium text-sm">{t.cap}</legend>
          <div className="flex flex-wrap gap-2">
            {CAP_OPTIONS.map(cap => <button key={cap} type="button" dir="ltr" aria-pressed={selectedCap === cap}
              className={`facet-chip cursor-pointer ${selectedCap === cap ? "facet-chip-active" : ""}`}
              onClick={() => { setSelectedCap(cap); setTrace(null); }}>${cap}</button>)}
          </div>
        </fieldset>
        <div className="flex flex-wrap gap-4 justify-between items-center">
          <div aria-live="polite" className="flex gap-2 items-center text-sm">
            {willExceedCap ? <ShieldAlert size={17} className="shrink-0 text-[var(--warn-fg)]"/>
              : <ShieldCheck size={17} className="shrink-0 text-[var(--pass-fg)]"/>}
            {willExceedCap ? t.low : t.fits}
          </div>
          <button type="button" onClick={() => void runHandshake()} disabled={running}
            className="btn-brand min-h-11 px-5 rounded-xl text-sm inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60">
            {running ? <RefreshCw size={16} className="animate-spin" /> : <Play size={15}/>}
            {running ? t.running : t.action}
          </button>
        </div>

        {trace && <div className="space-y-3 border-t border-[var(--border-hairline)] pt-5">
          <div role="status" className="flex flex-wrap justify-between gap-2 text-sm">
            <strong className={accepted ? "text-[var(--pass-fg)]" : "text-[var(--warn-fg)]"}>
              {accepted ? t.success : trace.step2.capRejected ? t.over : t.failed}
              {accepted && <bdi dir="ltr" className="break-all"> · ${trace.endpoint.priceUsd} USDC · {receipt}</bdi>}
            </strong>
            <span>{trace.source === "live_worker" ? t.worker : t.local}</span>
          </div>
          <div className="text-xs flex flex-wrap gap-3 text-[var(--text-secondary)]">
            <bdi dir="ltr">HTTP {trace.step1.status} → HTTP {trace.step2.status}</bdi>
            <bdi dir="ltr">${trace.capUsd} {trace.capUsd < trace.endpoint.priceUsd ? "<" : "≥"} ${trace.endpoint.priceUsd}</bdi>
            {trace.source === "live_worker" && <bdi dir="ltr">{trace.step1.latencyMs} ms → {trace.step2.latencyMs} ms</bdi>}
          </div>
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {details("step1", "1. " + t.first,
              { "PAYMENT-REQUIRED": trace.step1.paymentRequiredHeader, body: trace.step1.body }, trace.step1.body)}
            {details("step2Headers", "2. " + t.second,
              { method: trace.endpoint.method, url: trace.endpoint.path, headers }, headers)}
            {details("step3", "3. " + t.third,
              { "PAYMENT-RESPONSE": trace.step2.paymentResponseHeader, body: trace.step2.body }, trace.step2.body)}
          </div>
        </div>}
      </section>
      <details className="bench-panel">
        <summary className="font-medium cursor-pointer">{t.prices}</summary>
        <div className="divide-y divide-[var(--border-hairline)] mt-3">
          {[
            { name: t.public, price: "$0", unit: t.perCall,
              paths: ["GET /index.md", "GET /llms.txt", "GET /api/v1/leaderboard.json", "POST /api/v1/inspect", "GET /api/v1/recommend"] },
            { name: "x402 + AP2", price: "$0.002 – $0.005", unit: t.perCall,
              paths: ["GET /api/v1/pro/deep-trace ($0.002)", "POST /api/v1/pro/live-stress ($0.005)", "PAYMENT-SIGNATURE + X-AP2-Mandate"] },
            { name: t.dataset + " · CC BY 4.0", price: "$0.02", unit: t.perExport,
              paths: ["GET /api/v1/datasets/training-corpus.jsonl", "X-A2ABench-Attribution-Ack"] },
          ].map(row => <div key={row.name} className="flex flex-wrap gap-3 justify-between py-4 text-sm">
            <div className="space-y-1">
              <strong>{row.name}</strong>
              <p><bdi dir="ltr">{row.price}</bdi> {row.unit}</p>
            </div>
            <ul className="text-xs leading-relaxed font-mono break-all text-[var(--text-secondary)]" dir="ltr">
              {row.paths.map(path => <li key={path}>{path}</li>)}
            </ul>
          </div>)}
        </div>
      </details>
      {/* 3. Ranked Table of x402 / AP2-Ready Agents (72px rows) */}
      <section className="space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
            {t.support}
          </h2>

          {/* Direct-Click Table Filter Chips (Zero Dropdowns) */}
          <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: "all", label: messages.bench.all, count: commerceCounts.all },
                { id: "both", label: "x402 + AP2", count: commerceCounts.both },
                { id: "x402", label: messages.filters.x402Only, count: commerceCounts.x402 },
                { id: "refund", label: t.refund, count: commerceCounts.refund },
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
                <th className="py-3.5 px-3 text-start">{t.rails}</th>
                <th className="py-3.5 px-3 text-start">{t.mandate}</th>
                <th className="py-3.5 px-3 text-start">{t.refund}</th>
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
                              {t.perTask}
                            </span>
                          </span>
                        ) : (
                          <span className="text-[13.5px] font-normal text-[var(--text-secondary)]">
                            {prices[agent.payment.pricingModel]}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-[13px] font-normal text-[var(--text-body)] ltr-isolate">
                        {agent.payment.settlementRails.length > 0
                          ? agent.payment.settlementRails.map(r => r === "AP2-Mandate" ? "AP2" : r).join(" · ")
                          : "—"}
                      </td>
                      <td className="px-3 py-3 text-[13px] whitespace-nowrap">
                        {agent.payment.supportsAP2 && agent.payment.mandateCapsSupported ? (
                          <span className="inline-flex items-center gap-1.5 text-[var(--pass-fg)] font-medium">
                            <Check className="w-3.5 h-3.5" />
                            <span>{t.declared}</span>
                          </span>
                        ) : (
                          <span className="text-[var(--text-tertiary)]">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-[13px] whitespace-nowrap">
                        {agent.payment.refundIdempotent ? (
                          <span className="inline-flex items-center gap-1.5 text-[var(--text-body)] font-normal">
                            <Check className="w-3.5 h-3.5 text-[var(--pass-fg)] opacity-75" />
                            <span>{t.declared}</span>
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
