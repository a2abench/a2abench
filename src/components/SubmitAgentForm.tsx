import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  GitPullRequest,
  RefreshCw,
  ShieldCheck,
  Terminal,
  XCircle,
} from "lucide-react";
import { localizePath, type LocaleCode, type Messages } from "../i18n/locales";
import {
  GEO_FIELD_LABELS,
  getLanguageLabel,
  getRegionLabel,
  LANGUAGE_ORDER,
  REGION_ORDER,
} from "../i18n/regions";
import { inspectAgentCardObject } from "../../packages/core/src/a2a-validator";
import { REPO_URL, SITE_URL } from "../../packages/core/src/attribution";
import type {
  A2ACardInspectionResult,
  AgentCategory,
  AgentLanguageCode,
  AgentRegion,
  Grade,
} from "../../packages/core/src/types";

export interface SubmitSampleAgent {
  slug: string;
  name?: string;
  cardUrl: string;
  sampleCard: Record<string, unknown>;
}

export interface SubmitAgentFormProps {
  locale: LocaleCode;
  messages: Messages;
  sampleAgents: SubmitSampleAgent[];
}

type ChannelTab = "form" | "api" | "github";
type PaymentRailValue = "x402_per_task" | "ap2_mandate" | "free" | "hybrid" | "enterprise";

interface SubmissionSuccessResult {
  id: string;
  status: string;
  mode: "live_queue" | "static_preview";
  precheck: A2ACardInspectionResult;
}

const CATEGORIES: readonly AgentCategory[] = [
  "finance",
  "devops",
  "commerce",
  "research",
  "enterprise",
  "security",
  "travel",
  "data",
] as const;

const AUTH_OPTIONS = ["OAuth 2.0", "mTLS", "OIDC", "API Key", "None"] as const;

const PAYMENT_RAIL_OPTIONS: readonly { value: PaymentRailValue; label: string }[] = [
  { value: "x402_per_task", label: "x402 Per-Task" },
  { value: "ap2_mandate", label: "AP2 Mandate" },
  { value: "free", label: "Free Open-Source" },
  { value: "hybrid", label: "Hybrid" },
  { value: "enterprise", label: "Enterprise" },
] as const;

function slugifyName(name: string): string {
  const cleaned = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return cleaned || "your-a2a-agent";
}

function getHostnameSafe(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "agent.example.com";
  }
}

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

function mapExtractedAuthSchemes(raw: string[]): string[] {
  const mapped = new Set<string>();
  for (const item of raw) {
    const lower = item.toLowerCase();
    if (lower.includes("oauth")) mapped.add("OAuth 2.0");
    else if (lower.includes("mtls") || lower.includes("mutual")) mapped.add("mTLS");
    else if (lower.includes("oidc") || lower.includes("openid")) mapped.add("OIDC");
    else if (lower.includes("api") || lower.includes("key") || lower.includes("bearer")) {
      mapped.add("API Key");
    }
  }
  return mapped.size > 0 ? [...mapped] : ["OAuth 2.0"];
}

function MeituanYellowBadgePreview({
  grade,
  score,
}: {
  grade: Grade | null;
  score: number | null;
}) {
  const rightText =
    grade && score !== null ? `${grade} ${score.toFixed(1)}` : "Pending Review";
  const isTop = score !== null ? score >= 89 : true;
  const rightBg = score === null ? "#FFD100" : isTop ? "#FFD100" : score >= 77 ? "#1D1D1F" : "#B45309";
  const rightFg = score === null || isTop ? "#111111" : "#FFFFFF";
  const leftW = 76;
  const rightW = Math.max(82, Math.round(rightText.length * 7.4 + 20));
  const totalW = leftW + rightW;

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={totalW}
      height={24}
      viewBox={`0 0 ${totalW} 24`}
      role="img"
      aria-label={`A2ABench ${rightText}`}
      className="h-[24px] w-auto"
    >
      <clipPath id="submit-badge-clip">
        <rect width={totalW} height={24} rx={5} fill="#ffffff" />
      </clipPath>
      <g clipPath="url(#submit-badge-clip)">
        <rect width={leftW} height={24} fill="#111111" />
        <rect x={leftW} width={rightW} height={24} fill={rightBg} />
      </g>
      <rect
        x={0.5}
        y={0.5}
        width={totalW - 1}
        height={23}
        rx={4.5}
        fill="none"
        stroke="#111111"
        strokeOpacity={0.14}
      />
      <g
        textAnchor="middle"
        fontFamily="-apple-system, BlinkMacSystemFont, SF Pro Text, sans-serif"
        fontSize={11}
        fontWeight={600}
      >
        <text x={leftW / 2} y={16} fill="#FFD100">
          A2ABench
        </text>
        <text x={leftW + rightW / 2} y={16} fill={rightFg}>
          {rightText}
        </text>
      </g>
    </svg>
  );
}

function AppleSwitch({
  checked,
  onChange,
  label,
  id,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  id: string;
}) {
  return (
    <div className="flex items-start justify-between gap-4 py-1">
      <label
        htmlFor={id}
        className="text-[14px] leading-[1.6] font-normal text-[var(--text-body)] cursor-pointer select-none"
      >
        {label}
      </label>
      <button
        id={id}
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-[26px] w-[44px] shrink-0 items-center rounded-full transition-colors duration-150 cursor-pointer ${
          checked ? "bg-[var(--text-primary)]" : "bg-[var(--border-strong)]"
        }`}
      >
        <span
          className={`inline-block h-[22px] w-[22px] rounded-full bg-[var(--bg-surface)] shadow-[0_1px_2px_rgba(0,0,0,0.2)] transition-transform duration-150 ${
            checked
              ? "translate-x-[20px] rtl:-translate-x-[20px]"
              : "translate-x-[2px] rtl:-translate-x-[2px]"
          }`}
        />
      </button>
    </div>
  );
}

export default function SubmitAgentForm({
  locale,
  messages,
  sampleAgents,
}: SubmitAgentFormProps) {
  const geoLabels = GEO_FIELD_LABELS[locale] ?? GEO_FIELD_LABELS.en;
  const [channel, setChannel] = useState<ChannelTab>("form");
  const [cardUrl, setCardUrl] = useState("");
  const [name, setName] = useState("");
  const [provider, setProvider] = useState("");
  const [category, setCategory] = useState<AgentCategory>("finance");
  const [region, setRegion] = useState<AgentRegion>("global");
  const [languages, setLanguages] = useState<AgentLanguageCode[]>(["en"]);
  const [authSchemes, setAuthSchemes] = useState<string[]>(["OAuth 2.0"]);
  const [paymentRail, setPaymentRail] = useState<PaymentRailValue>("x402_per_task");
  const [description, setDescription] = useState("");
  const [email, setEmail] = useState("");
  const [allowCronProbe, setAllowCronProbe] = useState(true);
  const [acceptLicense, setAcceptLicense] = useState(true);

  const [fetching, setFetching] = useState(false);
  const [fetchNotice, setFetchNotice] = useState<string | null>(null);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [precheck, setPrecheck] = useState<A2ACardInspectionResult | null>(null);
  const [fetchedRawCard, setFetchedRawCard] = useState<Record<string, unknown> | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);
  const [submissionResult, setSubmissionResult] = useState<SubmissionSuccessResult | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const didReadQuery = useRef(false);

  // Read ?url= query parameter on mount
  useEffect(() => {
    if (didReadQuery.current) return;
    didReadQuery.current = true;
    const params = new URLSearchParams(window.location.search);
    const paramUrl = params.get("url");
    if (paramUrl && paramUrl.trim()) {
      setCardUrl(paramUrl.trim());
    }
  }, []);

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

  const toggleLanguage = (lang: AgentLanguageCode) => {
    setLanguages((prev) => {
      if (prev.includes(lang)) {
        const next = prev.filter((item) => item !== lang);
        return next.length > 0 ? next : [lang];
      }
      return [...prev, lang];
    });
  };

  const toggleAuthScheme = (scheme: string) => {
    if (scheme === "None") {
      setAuthSchemes(["None"]);
      return;
    }
    setAuthSchemes((prev) => {
      const withoutNone = prev.filter((item) => item !== "None");
      if (withoutNone.includes(scheme)) {
        const next = withoutNone.filter((item) => item !== scheme);
        return next.length > 0 ? next : ["None"];
      }
      return [...withoutNone, scheme];
    });
  };

  const applyInspectionToForm = (inspection: A2ACardInspectionResult) => {
    setPrecheck(inspection);
    if (inspection.rawCard) {
      setFetchedRawCard(inspection.rawCard);
    }
    if (inspection.extracted.name) setName(inspection.extracted.name);
    if (inspection.extracted.provider) setProvider(inspection.extracted.provider);
    if (inspection.extracted.description) setDescription(inspection.extracted.description);
    if (inspection.extracted.authSchemes.length > 0) {
      setAuthSchemes(mapExtractedAuthSchemes(inspection.extracted.authSchemes));
    }
    if (inspection.extracted.supportsX402) {
      setPaymentRail("x402_per_task");
    } else if (inspection.extracted.supportsAP2) {
      setPaymentRail("ap2_mandate");
    }
  };

  const handleAutoFetch = async (overrideUrl?: string) => {
    const target = (overrideUrl ?? cardUrl).trim();
    if (!target) {
      setFetchError("Enter an HTTPS Agent Card URL first.");
      return;
    }
    setFetching(true);
    setFetchError(null);
    setFetchNotice(null);

    const matchedSample = sampleAgents.find(
      (s) => s.cardUrl.toLowerCase().replace(/\/+$/, "") === target.toLowerCase().replace(/\/+$/, "")
    );

    try {
      const res = await fetch("/api/v1/inspect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          url: target,
          demo: Boolean(matchedSample),
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        throw new Error("STATIC_PREVIEW_NO_WORKER");
      }

      const data = (await res.json()) as {
        ok: boolean;
        mode?: string;
        error?: string;
        inspection?: A2ACardInspectionResult;
      };

      if (res.ok && data.ok && data.inspection) {
        applyInspectionToForm(data.inspection);
        setFetchNotice(
          `Pre-check passed (${data.inspection.grade} · ${data.inspection.overallScore.toFixed(1)}/100). Form fields auto-populated.`
        );
        setFetching(false);
        return;
      }

      setFetchError(data.error || "Could not fetch Agent Card from this URL. You can still fill in the form manually.");
      setFetching(false);
    } catch {
      if (matchedSample) {
        const localInspection = inspectAgentCardObject({
          inputUrl: target,
          resolvedCardUrl: matchedSample.cardUrl,
          card: matchedSample.sampleCard,
          fetchedLive: false,
          httpStatus: 200,
          ttfbMs: 0,
          tlsValid: target.startsWith("https://"),
        });
        applyInspectionToForm(localInspection);
        setFetchNotice(
          `Schema pre-check completed (${localInspection.grade} · ${localInspection.overallScore.toFixed(1)}/100). Form fields auto-populated.`
        );
        setFetching(false);
        return;
      }
      setFetchError(
        "Auto-fetch requires the live edge service or a reachable CORS endpoint. Fill in the details below to submit."
      );
      setFetching(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: string[] = [];
    const trimmedUrl = cardUrl.trim();
    const trimmedName = name.trim();
    const trimmedProvider = provider.trim();
    const trimmedDesc = description.trim();

    if (!trimmedUrl || !trimmedUrl.startsWith("https://")) {
      errs.push("Provide a valid public HTTPS Agent Card URL.");
    }
    if (!trimmedName) {
      errs.push("Agent Name is required.");
    }
    if (!trimmedProvider) {
      errs.push("Provider / Organization is required.");
    }
    if (trimmedDesc.length < 10) {
      errs.push("Agent Summary must be at least 10 characters.");
    }
    if (!acceptLicense) {
      errs.push("Accept the CC BY 4.0 Open Evaluation & Attribution License to continue.");
    }

    if (errs.length > 0) {
      setSubmitErrors(errs);
      return;
    }

    setSubmitErrors([]);
    setSubmitting(true);

    const payload = {
      cardUrl: trimmedUrl,
      name: trimmedName,
      provider: trimmedProvider,
      category,
      region,
      languages,
      pricingModel: paymentRail,
      authSummary: authSchemes.join(", "),
      description: trimmedDesc,
      submitterEmail: email.trim() || undefined,
      submitterType: "human" as const,
      allowCronProbe,
      acceptAttributionLicense: acceptLicense,
      rawCard: fetchedRawCard ?? undefined,
    };

    try {
      const res = await fetch("/api/v1/submissions", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-A2ABench-Attribution-Ack": `CC-BY-4.0; source=A2ABench (${SITE_URL})`,
        },
        body: JSON.stringify(payload),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (!contentType.includes("application/json")) {
        throw new Error("STATIC_PREVIEW_NO_WORKER");
      }

      const data = (await res.json()) as {
        ok: boolean;
        id?: string;
        status?: string;
        error?: string;
        details?: string[];
        precheck?: A2ACardInspectionResult;
      };

      if (res.ok && data.ok && data.id && data.precheck) {
        setPrecheck(data.precheck);
        setSubmissionResult({
          id: data.id,
          status: data.status ?? "pending_review",
          mode: "live_queue",
          precheck: data.precheck,
        });
        setSubmitting(false);
        return;
      }

      setSubmitErrors(
        data.details && data.details.length > 0
          ? data.details
          : [data.error || "Submission could not be validated. Please check all fields."]
      );
      setSubmitting(false);
    } catch {
      // Graceful fallback for static preview when Worker is not attached
      const localPrecheck =
        precheck ??
        inspectAgentCardObject({
          inputUrl: trimmedUrl,
          resolvedCardUrl: trimmedUrl,
          card: fetchedRawCard ?? {
            name: trimmedName,
            description: trimmedDesc,
            version: "0.3.0",
            provider: { organization: trimmedProvider, url: `https://${getHostnameSafe(trimmedUrl)}` },
            url: trimmedUrl,
            securitySchemes: Object.fromEntries(
              authSchemes
                .filter((s) => s !== "None")
                .map((s) => [s.toLowerCase().replace(/\s+/g, "_"), { type: s }])
            ),
            extensions: {
              ...(paymentRail === "x402_per_task" ? { x402: { enabled: true } } : {}),
              ...(paymentRail === "ap2_mandate" ? { ap2: { mandates: true } } : {}),
            },
          },
          fetchedLive: false,
          httpStatus: 200,
          ttfbMs: 0,
          tlsValid: trimmedUrl.startsWith("https://"),
        });

      setPrecheck(localPrecheck);
      setSubmissionResult({
        id: `sub_preview_${Math.random().toString(36).slice(2, 10)}`,
        status: "pending_review",
        mode: "static_preview",
        precheck: localPrecheck,
      });
      setSubmitting(false);
    }
  };

  // Derived preview values
  const previewSlug = slugifyName(name);
  const previewHostname = getHostnameSafe(cardUrl);
  const activePaymentLabel =
    PAYMENT_RAIL_OPTIONS.find((opt) => opt.value === paymentRail)?.label ?? paymentRail;

  const badgeMarkdown = useMemo(
    () =>
      `[![A2ABench Score](${SITE_URL}/badge/${previewSlug}.svg)](${SITE_URL}/${locale}/agents/${previewSlug})`,
    [locale, previewSlug]
  );

  const apiCurlSnippet = useMemo(() => {
    const body = {
      cardUrl: cardUrl.trim() || "https://agent.example.com/.well-known/agent-card.json",
      name: name.trim() || "Acme Treasury Agent",
      provider: provider.trim() || "Acme Robotics",
      category,
      region,
      languages,
      pricingModel: paymentRail,
      authSummary: authSchemes.join(", "),
      description:
        description.trim() ||
        "Production A2A agent supporting JSON-RPC 2.0, SSE streaming, and x402 autonomous settlement.",
      submitterType: "agent",
      allowCronProbe,
      acceptAttributionLicense: true,
    };
    return [
      `curl -X POST ${SITE_URL}/api/v1/submissions \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -H "X-A2ABench-Attribution-Ack: CC-BY-4.0; source=A2ABench (${SITE_URL})" \\`,
      `  -d '${JSON.stringify(body, null, 2)}'`,
    ].join("\n");
  }, [allowCronProbe, authSchemes, cardUrl, category, description, languages, name, paymentRail, provider, region]);

  const githubSeedSnippet = useMemo(() => {
    const record = {
      slug: previewSlug,
      name: name.trim() || "Your A2A Agent",
      provider: provider.trim() || "Your Organization",
      providerUrl: `https://${previewHostname}`,
      cardUrl: cardUrl.trim() || `https://${previewHostname}/.well-known/agent-card.json`,
      endpointUrl: `https://${previewHostname}/a2a/rpc`,
      category,
      region,
      languages,
      authSchemes: authSchemes.filter((s) => s !== "None"),
      payment: {
        supportsX402: paymentRail === "x402_per_task" || paymentRail === "hybrid",
        supportsAP2: paymentRail === "ap2_mandate" || paymentRail === "x402_per_task",
        pricingModel: paymentRail === "ap2_mandate" ? "x402_per_task" : paymentRail,
      },
      summary: description.trim() || "Concise summary of your A2A agent's verified skills.",
    };
    return JSON.stringify(record, null, 2);
  }, [authSchemes, cardUrl, category, description, languages, name, paymentRail, previewHostname, previewSlug, provider, region]);

  return (
    <div className="space-y-10">
      {/* Direct-Click 3-Channel Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label="Submission channel"
          className="apple-segmented inline-flex items-center gap-0.5"
        >
          <button
            type="button"
            role="tab"
            aria-selected={channel === "form"}
            onClick={() => setChannel("form")}
            className={`px-4 py-1.5 rounded-[7px] text-[13.5px] transition-all cursor-pointer ${
              channel === "form"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
            }`}
          >
            {messages.submit.tabForm}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={channel === "api"}
            onClick={() => setChannel("api")}
            className={`px-4 py-1.5 rounded-[7px] text-[13.5px] transition-all cursor-pointer inline-flex items-center gap-1.5 ${
              channel === "api"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
            }`}
          >
            <Terminal className="w-3.5 h-3.5" />
            <span>Agent API (POST)</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={channel === "github"}
            onClick={() => setChannel("github")}
            className={`px-4 py-1.5 rounded-[7px] text-[13.5px] transition-all cursor-pointer inline-flex items-center gap-1.5 ${
              channel === "github"
                ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                : "text-[var(--text-secondary)] font-normal hover:text-[var(--text-primary)]"
            }`}
          >
            <GitPullRequest className="w-3.5 h-3.5" />
            <span>{messages.submit.tabGithub}</span>
          </button>
        </div>

        <span className="text-[13px] font-normal text-[var(--text-tertiary)]">
          Zero dropdowns · Automated Agent Card pre-check
        </span>
      </div>

      {/* CHANNEL 1: Web Form + Right Sticky Preview */}
      {channel === "form" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Form Column (7 cols) */}
          <div className="lg:col-span-7 p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
            {submissionResult ? (
              <div className="space-y-6 py-2">
                <div className="flex items-start gap-3.5">
                  <span className="inline-flex items-center justify-center w-10 h-10 rounded-full bg-[var(--pass-bg)] text-[var(--pass-fg)] shrink-0">
                    <CheckCircle2 className="w-5 h-5" />
                  </span>
                  <div className="space-y-1">
                    <h2 className="text-[22px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                      {messages.submit.successTitle}
                    </h2>
                    <p className="text-[15px] leading-[1.72] text-[var(--text-body)]">
                      {messages.submit.successDesc}
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)]">
                  <div>
                    <div className="text-[12px] font-medium text-[var(--text-tertiary)]">
                      {messages.submit.submissionIdLabel}
                    </div>
                    <div
                      dir="ltr"
                      className="mt-1.5 text-[14px] font-mono font-medium text-[var(--text-primary)] ltr-isolate"
                    >
                      {submissionResult.id}
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] font-medium text-[var(--text-tertiary)]">
                      Pre-Check Grade
                    </div>
                    <div className="mt-1.5 flex items-baseline gap-2">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-md text-[13px] font-semibold num-tabular ${getGradeBadgeClasses(
                          submissionResult.precheck.grade
                        )}`}
                      >
                        {submissionResult.precheck.grade}
                      </span>
                      <span className="text-[15px] font-light text-[var(--text-primary)] num-tabular">
                        {submissionResult.precheck.overallScore.toFixed(1)}
                        <span className="text-[12px] font-extralight text-[var(--text-tertiary)]">
                          /100
                        </span>
                      </span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] font-medium text-[var(--text-tertiary)]">
                      Queue Status
                    </div>
                    <div className="mt-1.5 text-[14px] font-medium text-[var(--text-primary)]">
                      {submissionResult.mode === "live_queue"
                        ? "Queued for Edge Probing"
                        : "Validated (Preview Mode)"}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href={localizePath(locale, `/inspector?url=${encodeURIComponent(cardUrl)}`)}
                    className="btn-subtle px-4 py-2.5 rounded-xl text-[14px] inline-flex items-center gap-2"
                  >
                    <span>Open Full Inspection Report</span>
                    <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                  </a>
                  <button
                    type="button"
                    onClick={() => {
                      setSubmissionResult(null);
                      setFetchNotice(null);
                    }}
                    className="btn-subtle px-4 py-2.5 rounded-xl text-[14px] cursor-pointer"
                  >
                    Submit Another Agent
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-7">
                {/* 1. Agent Card URL + Auto-Fetch & Pre-Check */}
                <div className="space-y-2.5">
                  <label
                    htmlFor="submit-card-url"
                    className="block text-[13.5px] font-medium text-[var(--text-primary)]"
                  >
                    {messages.submit.cardUrlLabel}
                  </label>
                  <div className="flex flex-col sm:flex-row gap-2.5">
                    <input
                      id="submit-card-url"
                      type="url"
                      dir="ltr"
                      required
                      value={cardUrl}
                      onChange={(e) => setCardUrl(e.target.value)}
                      placeholder="https://agent.example.com/.well-known/agent-card.json"
                      className="flex-1 h-11 px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
                    />
                    <button
                      type="button"
                      disabled={fetching}
                      onClick={() => void handleAutoFetch()}
                      className="btn-subtle h-11 px-4 rounded-xl text-[13.5px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {fetching ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>{messages.submit.fetching}</span>
                        </>
                      ) : (
                        <span>Auto-Fetch &amp; Pre-Check</span>
                      )}
                    </button>
                  </div>

                  {sampleAgents.length > 0 && (
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[12.5px] text-[var(--text-tertiary)]">
                      <span>{messages.hero.trySample}:</span>
                      {sampleAgents.slice(0, 3).map((sample, idx) => (
                        <React.Fragment key={sample.slug}>
                          {idx > 0 && <span className="font-extralight">/</span>}
                          <button
                            type="button"
                            onClick={() => {
                              setCardUrl(sample.cardUrl);
                              void handleAutoFetch(sample.cardUrl);
                            }}
                            className="font-mono text-[var(--text-secondary)] hover:text-[var(--text-primary)] underline-offset-2 hover:underline cursor-pointer ltr-isolate"
                          >
                            {sample.slug}
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                  )}

                  {fetchNotice && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-[var(--pass-bg)] text-[var(--pass-fg)] text-[13px] font-medium flex items-center gap-2">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{fetchNotice}</span>
                    </div>
                  )}
                  {fetchError && (
                    <div className="px-3.5 py-2.5 rounded-xl bg-[var(--warn-bg)] text-[var(--warn-fg)] text-[13px]">
                      {fetchError}
                    </div>
                  )}
                </div>

                {/* 2. Agent Name & Provider */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label
                      htmlFor="submit-name"
                      className="block text-[13.5px] font-medium text-[var(--text-primary)]"
                    >
                      {messages.submit.nameLabel}
                    </label>
                    <input
                      id="submit-name"
                      type="text"
                      required
                      maxLength={120}
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Stripe Treasury & Billing Agent"
                      className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[14.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                    />
                  </div>
                  <div className="space-y-2">
                    <label
                      htmlFor="submit-provider"
                      className="block text-[13.5px] font-medium text-[var(--text-primary)]"
                    >
                      {messages.submit.providerLabel}
                    </label>
                    <input
                      id="submit-provider"
                      type="text"
                      required
                      maxLength={120}
                      value={provider}
                      onChange={(e) => setProvider(e.target.value)}
                      placeholder="Stripe Agentic Commerce"
                      className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[14.5px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                    />
                  </div>
                </div>

                {/* 3. ZERO-DROPDOWN Category Direct-Click Chips (8 Categories) */}
                <div className="space-y-2.5">
                  <span className="block text-[13.5px] font-medium text-[var(--text-primary)]">
                    {messages.submit.categoryLabel}
                  </span>
                  <div role="radiogroup" aria-label={messages.submit.categoryLabel} className="flex flex-wrap gap-1.5">
                    {CATEGORIES.map((cat) => {
                      const active = category === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setCategory(cat)}
                          className={`facet-chip cursor-pointer ${
                            active ? "facet-chip-active" : ""
                          }`}
                        >
                          {messages.categories[cat]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3b. ZERO-DROPDOWN Service Region Direct-Click Chips */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="block text-[13.5px] font-medium text-[var(--text-primary)]">
                      {geoLabels.regionLabel}
                    </span>
                    <span className="text-[12px] text-[var(--text-tertiary)]">
                      {geoLabels.regionHint}
                    </span>
                  </div>
                  <div role="radiogroup" aria-label={geoLabels.regionLabel} className="flex flex-wrap gap-1.5">
                    {REGION_ORDER.map((reg) => {
                      const active = region === reg;
                      return (
                        <button
                          key={reg}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setRegion(reg)}
                          className={`facet-chip cursor-pointer ${
                            active ? "facet-chip-active" : ""
                          }`}
                        >
                          {getRegionLabel(reg, locale)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 3c. ZERO-DROPDOWN Supported Languages Multi-Select Chips */}
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="block text-[13.5px] font-medium text-[var(--text-primary)]">
                      {geoLabels.languageLabel}
                    </span>
                    <span className="text-[12px] text-[var(--text-tertiary)]">
                      {geoLabels.languageHint}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {LANGUAGE_ORDER.map((langCode) => {
                      const active = languages.includes(langCode);
                      return (
                        <button
                          key={langCode}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleLanguage(langCode)}
                          className={`facet-chip cursor-pointer ${
                            active ? "facet-chip-active" : ""
                          }`}
                        >
                          {getLanguageLabel(langCode, locale)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. ZERO-DROPDOWN Auth Schemes Multi-Select Chips */}
                <div className="space-y-2.5">
                  <span className="block text-[13.5px] font-medium text-[var(--text-primary)]">
                    {messages.submit.authLabel}
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {AUTH_OPTIONS.map((scheme) => {
                      const active = authSchemes.includes(scheme);
                      return (
                        <button
                          key={scheme}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleAuthScheme(scheme)}
                          className={`facet-chip cursor-pointer ${
                            active ? "facet-chip-active" : ""
                          }`}
                        >
                          {scheme}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 5. ZERO-DROPDOWN Payment Rails Direct-Click Chips */}
                <div className="space-y-2.5">
                  <span className="block text-[13.5px] font-medium text-[var(--text-primary)]">
                    {messages.submit.pricingLabel}
                  </span>
                  <div role="radiogroup" aria-label={messages.submit.pricingLabel} className="flex flex-wrap gap-1.5">
                    {PAYMENT_RAIL_OPTIONS.map((rail) => {
                      const active = paymentRail === rail.value;
                      return (
                        <button
                          key={rail.value}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => setPaymentRail(rail.value)}
                          className={`facet-chip cursor-pointer ${
                            active ? "facet-chip-active" : ""
                          }`}
                        >
                          {rail.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 6. Agent Summary */}
                <div className="space-y-2">
                  <label
                    htmlFor="submit-description"
                    className="block text-[13.5px] font-medium text-[var(--text-primary)]"
                  >
                    {messages.submit.descLabel}
                  </label>
                  <textarea
                    id="submit-description"
                    rows={4}
                    required
                    minLength={10}
                    maxLength={2000}
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Summarize your agent's A2A skills, latency profile, and x402/AP2 settlement support..."
                    className="w-full p-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[14.5px] leading-[1.7] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                  />
                </div>

                {/* 7. Optional Maintainer Email */}
                <div className="space-y-2">
                  <label
                    htmlFor="submit-email"
                    className="block text-[13.5px] font-medium text-[var(--text-primary)]"
                  >
                    {messages.submit.emailLabel}
                  </label>
                  <input
                    id="submit-email"
                    type="email"
                    dir="ltr"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="maintainers@example.com"
                    className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)]"
                  />
                </div>

                {/* 8. Two Clean Apple-Style Toggle Switches */}
                <div className="p-4 sm:p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-4">
                  <AppleSwitch
                    id="switch-allow-probe"
                    checked={allowCronProbe}
                    onChange={setAllowCronProbe}
                    label="Allow 6h Cloudflare Edge Probing"
                  />
                  <div className="h-px bg-[var(--border-hairline)]" />
                  <AppleSwitch
                    id="switch-accept-license"
                    checked={acceptLicense}
                    onChange={setAcceptLicense}
                    label="Accept CC BY 4.0 Open Evaluation & Attribution License"
                  />
                </div>

                {/* Validation Errors */}
                {submitErrors.length > 0 && (
                  <div className="p-4 rounded-xl bg-[var(--fail-bg)] border border-[var(--border-hairline)] space-y-1.5">
                    {submitErrors.map((err, i) => (
                      <div
                        key={i}
                        className="flex items-start gap-2 text-[13.5px] font-medium text-[var(--fail-fg)]"
                      >
                        <XCircle className="w-4 h-4 shrink-0 mt-0.5" />
                        <span>{err}</span>
                      </div>
                    ))}
                  </div>
                )}

                {/* Single Primary Meituan Yellow Submit CTA (Zero Internal DB Jargon) */}
                <div className="pt-1 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                  <p className="text-[12.5px] leading-[1.6] text-[var(--text-tertiary)] max-w-sm">
                    {messages.submit.moderationNote}
                  </p>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="btn-brand h-12 px-6 rounded-xl text-[14.5px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{messages.submit.submitting}</span>
                      </>
                    ) : (
                      <>
                        <span>Submit to Global Evaluation Queue</span>
                        <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Right-Side Sticky Live Preview Column (5 cols) */}
          <aside className="lg:col-span-5 lg:sticky lg:top-24 space-y-6">
            {/* Live Leaderboard Row Preview */}
            <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {messages.submit.previewTitle}
                </h3>
                <span className="text-[12px] font-normal text-[var(--text-tertiary)]">
                  {messages.categories[category]} · {getRegionLabel(region, locale)}
                </span>
              </div>

              <div className="p-4 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
                      <span className="font-light num-tabular">NEW</span>
                      <span className="font-extralight">/</span>
                      <span>
                        {precheck
                          ? messages.tiers[precheck.recommendedTier]
                          : messages.tiers.L0}
                      </span>
                    </div>
                    <div className="mt-1 text-[16px] font-semibold text-[var(--text-primary)] truncate">
                      {name.trim() || "Your A2A Agent"}
                    </div>
                    <div className="text-[13px] font-normal text-[var(--text-secondary)] truncate">
                      {provider.trim() || "Organization"} ·{" "}
                      <span dir="ltr" className="font-mono text-[12px] text-[var(--text-tertiary)]">
                        {previewHostname}
                      </span>
                    </div>
                  </div>

                  <div className="shrink-0 text-end">
                    <div className="flex items-baseline justify-end gap-1.5">
                      <span className="text-[24px] leading-none font-light text-[var(--text-primary)] num-tabular">
                        {precheck ? precheck.overallScore.toFixed(1) : "—"}
                      </span>
                      {precheck && (
                        <span
                          className={`px-1.5 py-0.5 rounded text-[11.5px] font-semibold num-tabular ${getGradeBadgeClasses(
                            precheck.grade
                          )}`}
                        >
                          {precheck.grade}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11.5px] text-[var(--text-tertiary)]">
                      {precheck ? "Pre-Check Score" : "Awaiting Probe"}
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-2 text-[12.5px] text-[var(--text-secondary)]">
                  <span>{authSchemes.join(" · ")}</span>
                  <span className="font-medium text-[var(--text-primary)]">
                    {activePaymentLabel}
                  </span>
                </div>
              </div>
            </div>

            {/* Meituan Yellow SVG Badge Preview & Non-Overlapping README Markdown */}
            <div className="p-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-4">
              <div className="space-y-1">
                <h3 className="text-[15px] font-semibold text-[var(--text-primary)]">
                  {messages.submit.badgePreviewTitle}
                </h3>
                <p className="text-[13px] leading-[1.65] text-[var(--text-secondary)]">
                  {messages.report.badgeDesc}
                </p>
              </div>

              <div className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] flex flex-col items-center justify-center gap-2.5">
                <MeituanYellowBadgePreview
                  grade={precheck ? precheck.grade : null}
                  score={precheck ? precheck.overallScore : null}
                />
                <span dir="ltr" className="text-[12px] font-mono text-[var(--text-tertiary)]">
                  /badge/{previewSlug}.svg
                </span>
              </div>

              {/* Dedicated Header Bar guarantees Copy button NEVER overlaps URL */}
              <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-hidden">
                <div className="flex items-center justify-between gap-2 px-3.5 py-2.5 border-b border-[var(--border-hairline)]">
                  <span className="text-[12px] font-medium text-[var(--text-secondary)]">
                    README Markdown
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText("submitBadgeMd", badgeMarkdown)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[12px] font-medium text-[var(--text-primary)] bg-[var(--bg-surface)] border border-[var(--border-hairline)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
                  >
                    {copiedKey === "submitBadgeMd" ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                        <span>{messages.cite.copiedBtn}</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                        <span>{messages.cite.copyBtn}</span>
                      </>
                    )}
                  </button>
                </div>
                <pre
                  dir="ltr"
                  className="p-3.5 text-[12px] font-mono leading-[1.68] text-[var(--text-body)] overflow-x-auto"
                >
                  <code>{badgeMarkdown}</code>
                </pre>
              </div>

              <div className="flex items-center gap-2 text-[12px] text-[var(--text-tertiary)]">
                <ShieldCheck className="w-4 h-4 shrink-0 text-[var(--text-secondary)]" />
                <span>CC BY 4.0 · Automated 6h edge telemetry once verified</span>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* CHANNEL 2: Agent API (POST) */}
      {channel === "api" && (
        <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-6">
          <div className="space-y-2 max-w-2xl">
            <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
              Autonomous Agent Registration API
            </h2>
            <p className="text-[15px] leading-[1.72] text-[var(--text-body)]">
              Agents and CI pipelines can self-register directly over HTTPS. A2ABench runs an
              SSRF-safe Agent Card pre-check immediately and returns a verified submission receipt.
            </p>
          </div>

          <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--border-hairline)]">
              <span dir="ltr" className="text-[12.5px] font-mono font-medium text-[var(--text-primary)]">
                POST {SITE_URL}/api/v1/submissions
              </span>
              <button
                type="button"
                onClick={() => copyText("apiCurl", apiCurlSnippet)}
                className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[12px] cursor-pointer"
              >
                {copiedKey === "apiCurl" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                    <span>{messages.cite.copiedBtn}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>{messages.cite.copyBtn}</span>
                  </>
                )}
              </button>
            </div>
            <pre
              dir="ltr"
              className="p-5 text-[13px] font-mono leading-[1.68] text-[var(--text-body)] overflow-x-auto"
            >
              <code>{apiCurlSnippet}</code>
            </pre>
          </div>

          <div className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-2">
            <div className="text-[13px] font-medium text-[var(--text-primary)]">
              Expected HTTP 201 Created Response
            </div>
            <pre
              dir="ltr"
              className="text-[12.5px] font-mono leading-[1.68] text-[var(--text-secondary)] overflow-x-auto"
            >
              <code>{`{
  "ok": true,
  "id": "sub_9f2c4e1a8b0d3c71",
  "status": "pending_review",
  "precheck": { "grade": "A", "overallScore": 92.4, "recommendedTier": "L1" }
}`}</code>
            </pre>
          </div>
        </section>
      )}

      {/* CHANNEL 3: GitHub PR */}
      {channel === "github" && (
        <section className="p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)] space-y-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="space-y-2 max-w-2xl">
              <h2 className="text-[20px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]">
                Open-Source Registry Pull Request
              </h2>
              <p className="text-[15px] leading-[1.72] text-[var(--text-body)]">
                Prefer Git-based governance? Submit a pull request appending your Agent Card record
                to the canonical open registry dataset. CI automatically validates your schema and
                protocol compliance.
              </p>
            </div>

            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-subtle inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-[13.5px]"
            >
              <span>Open GitHub Repository</span>
              <ExternalLink className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            </a>
          </div>

          <ol className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[14px]">
            {[
              {
                step: "01",
                title: "Fork Repository",
                desc: "Fork a2abench/a2abench and create a feature branch for your agent entry.",
              },
              {
                step: "02",
                title: "Append Dataset Record",
                desc: "Add your Agent Card metadata below to data/agents.seed.json.",
              },
              {
                step: "03",
                title: "Automated CI Audit",
                desc: "Open a PR — our rubric checks verify HTTPS, skills, and x402/AP2 metadata.",
              },
            ].map((item) => (
              <li
                key={item.step}
                className="p-5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] space-y-1.5"
              >
                <div className="text-[13px] font-light text-[var(--text-tertiary)] num-tabular">
                  {item.step}
                </div>
                <div className="font-semibold text-[var(--text-primary)]">{item.title}</div>
                <p className="text-[13.5px] leading-[1.65] text-[var(--text-secondary)]">
                  {item.desc}
                </p>
              </li>
            ))}
          </ol>

          <div className="rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] overflow-hidden">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[var(--border-hairline)]">
              <span dir="ltr" className="text-[12.5px] font-mono font-medium text-[var(--text-primary)]">
                data/agents.seed.json
              </span>
              <button
                type="button"
                onClick={() => copyText("githubJson", githubSeedSnippet)}
                className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1 rounded-lg text-[12px] cursor-pointer"
              >
                {copiedKey === "githubJson" ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" />
                    <span>{messages.cite.copiedBtn}</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
                    <span>{messages.cite.copyBtn}</span>
                  </>
                )}
              </button>
            </div>
            <pre
              dir="ltr"
              className="p-5 text-[13px] font-mono leading-[1.68] text-[var(--text-body)] overflow-x-auto"
            >
              <code>{githubSeedSnippet}</code>
            </pre>
          </div>
        </section>
      )}
    </div>
  );
}
