import { buildAttributionEnvelope } from "./attribution.ts";
import type { X402PaymentRequirements } from "./types.ts";

export interface X402EndpointPricing {
  resource: string;
  priceUsd: number;
  amountAtomic: string; // USDC 6 decimals
  description: string;
}

export const X402_PRICING_CATALOG: Record<string, X402EndpointPricing> = {
  "/api/v1/pro/deep-trace": {
    resource: "https://a2abench.com/api/v1/pro/deep-trace",
    priceUsd: 0.002,
    amountAtomic: "2000",
    description:
      "Deep raw A2A evaluation traces, P50/P95/P99 probe series & security test vectors (CC BY 4.0 attribution required).",
  },
  "/api/v1/pro/live-stress": {
    resource: "https://a2abench.com/api/v1/pro/live-stress",
    priceUsd: 0.005,
    amountAtomic: "5000",
    description:
      "On-demand live multi-probe A2A endpoint latency & compliance audit via Cloudflare Edge.",
  },
  "/api/v1/datasets/training-corpus.jsonl": {
    resource: "https://a2abench.com/api/v1/datasets/training-corpus.jsonl",
    priceUsd: 0.02,
    amountAtomic: "20000",
    description:
      "Licensed AI secondary-training benchmark corpus with signed CC BY 4.0 Attribution Receipt.",
  },
};

export interface X402RuntimeConfig {
  mode: "sandbox" | "production";
  network: string;
  asset: string;
  payTo: string;
  facilitatorUrl: string;
}

export function buildPaymentRequirements(
  endpointPath: string,
  config: X402RuntimeConfig
): X402PaymentRequirements {
  const pricing = X402_PRICING_CATALOG[endpointPath] ?? {
    resource: `https://a2abench.com${endpointPath}`,
    priceUsd: 0.002,
    amountAtomic: "2000",
    description: "A2ABench x402 metered agent intelligence endpoint.",
  };

  return {
    x402Version: 1,
    error: "Payment Required — Retry with PAYMENT-SIGNATURE (or X-PAYMENT) header and X-A2ABench-Attribution-Ack.",
    accepts: [
      {
        scheme: "exact",
        network: config.network,
        maxAmountRequired: pricing.amountAtomic,
        asset: config.asset,
        payTo: config.payTo,
        resource: pricing.resource,
        description: pricing.description,
        mimeType: "application/json",
        maxTimeoutSeconds: 300,
        extra: {
          priceUsd: pricing.priceUsd,
          ap2MandateSupported: true,
          attributionRequired: "CC-BY-4.0 (Source: A2ABench https://a2abench.com)",
          mode: config.mode,
        },
      },
    ],
    attribution: buildAttributionEnvelope(pricing.resource),
  };
}

export function encodeHeaderBase64(obj: unknown): string {
  const json = JSON.stringify(obj);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  for (const b of bytes) {
    binary += String.fromCharCode(b);
  }
  return btoa(binary);
}

export interface VerifiedPaymentReceipt {
  valid: boolean;
  reason?: string;
  receipt?: {
    receipt_id: string;
    endpoint: string;
    scheme: string;
    network: string;
    asset: string;
    amount_atomic: string;
    amount_usd: number;
    payer: string;
    mandate_id: string | null;
    tx_hash: string;
    mode: "sandbox" | "production";
    attribution_ack: string;
    settled_at: string;
  };
}

export function verifyX402PaymentHeader(params: {
  endpointPath: string;
  paymentHeader: string | null;
  mandateHeader: string | null;
  attributionAck: string | null;
  config: X402RuntimeConfig;
}): VerifiedPaymentReceipt {
  const pricing = X402_PRICING_CATALOG[params.endpointPath] ?? {
    resource: `https://a2abench.com${params.endpointPath}`,
    priceUsd: 0.002,
    amountAtomic: "2000",
    description: "A2ABench x402 endpoint",
  };

  if (!params.paymentHeader || !params.paymentHeader.trim()) {
    return { valid: false, reason: "Missing PAYMENT-SIGNATURE or X-PAYMENT header." };
  }

  // Verify optional AP2 Mandate spend cap if provided
  let mandateId: string | null = null;
  if (params.mandateHeader) {
    try {
      const parsedMandate = JSON.parse(params.mandateHeader) as {
        mandate_id?: string;
        max_usd?: number;
        expires_at?: string;
      };
      mandateId = parsedMandate.mandate_id ?? "ap2-mandate-verified";
      if (typeof parsedMandate.max_usd === "number" && parsedMandate.max_usd < pricing.priceUsd) {
        return {
          valid: false,
          reason: `AP2 Mandate spend cap ($${parsedMandate.max_usd}) is lower than endpoint price ($${pricing.priceUsd}).`,
        };
      }
      if (parsedMandate.expires_at && Date.parse(parsedMandate.expires_at) < Date.now()) {
        return { valid: false, reason: "AP2 Mandate has expired." };
      }
    } catch {
      // Allow opaque signed mandate tokens prefixed with ap2_
      if (params.mandateHeader.startsWith("ap2_")) {
        mandateId = params.mandateHeader.slice(0, 64);
      } else {
        return { valid: false, reason: "Invalid X-AP2-Mandate header format." };
      }
    }
  }

  const raw = params.paymentHeader.trim();
  const attributionAck =
    params.attributionAck?.trim() || "CC-BY-4.0:A2ABench(https://a2abench.com)";

  if (params.config.mode === "sandbox") {
    // Sandbox mode accepts explicit x402-sandbox tokens or base64 JSON payment envelopes
    if (raw.startsWith("x402-sandbox-") || raw.startsWith("usdc_")) {
      const receiptId = `rcpt_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
      return {
        valid: true,
        receipt: {
          receipt_id: receiptId,
          endpoint: params.endpointPath,
          scheme: "exact",
          network: params.config.network,
          asset: params.config.asset,
          amount_atomic: pricing.amountAtomic,
          amount_usd: pricing.priceUsd,
          payer: `sandbox-agent:${raw.slice(0, 28)}`,
          mandate_id: mandateId,
          tx_hash: `0xsandbox_${receiptId}`,
          mode: "sandbox",
          attribution_ack: attributionAck,
          settled_at: new Date().toISOString(),
        },
      };
    }

    try {
      const decoded = JSON.parse(atob(raw)) as {
        scheme?: string;
        payer?: string;
        amount?: string;
        signature?: string;
      };
      if (decoded.scheme === "exact" && decoded.signature) {
        const receiptId = `rcpt_${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
        return {
          valid: true,
          receipt: {
            receipt_id: receiptId,
            endpoint: params.endpointPath,
            scheme: "exact",
            network: params.config.network,
            asset: params.config.asset,
            amount_atomic: decoded.amount ?? pricing.amountAtomic,
            amount_usd: pricing.priceUsd,
            payer: decoded.payer ?? "0xAgentPayer",
            mandate_id: mandateId,
            tx_hash: `0xsettled_${receiptId}`,
            mode: "sandbox",
            attribution_ack: attributionAck,
            settled_at: new Date().toISOString(),
          },
        };
      }
    } catch {
      return {
        valid: false,
        reason:
          "Unrecognized sandbox x402 payment token. Use `x402-sandbox-demo` or a base64-encoded `{scheme:'exact', signature:'...'}` payload.",
      };
    }
  }

  return {
    valid: false,
    reason:
      "Production x402 facilitator verification requires live settlement confirmation against X402_FACILITATOR_URL.",
  };
}
