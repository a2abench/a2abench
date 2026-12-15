import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Terminal,
  GitPullRequest,
  RefreshCw,
  XCircle,
} from "lucide-react";
import { submission } from "../i18n/submission";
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
  const t = submission[locale];
  const authLabel = (scheme: string) => scheme === "None" ? t.none : scheme === "API Key" ? t.key : scheme;
  const PAYMENT_RAIL_OPTIONS: { value: PaymentRailValue; label: string }[] = [
    { value: "x402_per_task", label: "x402 · " + messages.report.perTask },
    { value: "ap2_mandate", label: t.mandate },
    { value: "free", label: messages.report.freePricing },
    { value: "hybrid", label: t.hybrid },
    { value: "enterprise", label: messages.report.enterprisePricing },
  ];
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
  const [submitting, setSubmitting] = useState(false);
  const [submitErrors, setSubmitErrors] = useState<string[]>([]);
  const [submissionResult, setSubmissionResult] = useState<string | null>(null);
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
      setFetchError(t.url);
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
        setFetchNotice(data.inspection.fetchedLive ? t.read : t.sample);
        setFetching(false);
        return;
      }

      setFetchError(t.manual);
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
        setFetchNotice(t.sample);
        setFetching(false);
        return;
      }
      setFetchError(t.manual);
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
      errs.push(t.url);
    }
    if (!trimmedName || trimmedName.length > 120) {
      errs.push(messages.submit.nameLabel);
    }
    if (!trimmedProvider || trimmedProvider.length > 120) {
      errs.push(messages.submit.providerLabel);
    }
    if (trimmedDesc.length < 10 || trimmedDesc.length > 2000) {
      errs.push(t.description);
    }
    if (!acceptLicense) {
      errs.push(messages.submit.acceptLicenseToggle);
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
        persisted?: boolean;
        code?: string;
      };
      if (res.ok && data.ok && data.id && data.persisted === true) {
        setSubmissionResult(data.id);
      } else {
        setSubmitErrors([data.code === "SSRF_OR_INVALID_URL" ? t.url : t.failure]);
      }
    } catch {
      setSubmitErrors([t.failure]);
    } finally {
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
      `[![A2ABench](${SITE_URL}/badge/${previewSlug}.svg)](${SITE_URL}/${locale}/agents/${previewSlug})`,
    [locale, previewSlug]
  );

  const apiCurlSnippet = useMemo(() => {
    const body = {
      cardUrl: cardUrl.trim() || "https://agent.example.com/.well-known/agent-card.json",
      name: name.trim() || "Acme A2A",
      provider: provider.trim() || "Acme",
      category,
      region,
      languages,
      pricingModel: paymentRail,
      authSummary: authSchemes.join(", "),
      description:
        description.trim() ||
        t.example,
      submitterType: "agent",
      allowCronProbe,
      acceptAttributionLicense: acceptLicense,
    };
    return [
      `curl -X POST ${SITE_URL}/api/v1/submissions \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -H "X-A2ABench-Attribution-Ack: CC-BY-4.0; source=A2ABench (${SITE_URL})" \\`,
      `  -d '${JSON.stringify(body, null, 2).replaceAll("'", "'\"'\"'")}'`,
    ].join("\n");
  }, [acceptLicense, allowCronProbe, authSchemes, cardUrl, category, description, languages, name, paymentRail, provider, region, locale]);

  const githubSeedSnippet = useMemo(() => {
    const record = {
      slug: previewSlug,
      name: name.trim() || messages.submit.nameLabel,
      provider: provider.trim() || messages.submit.providerLabel,
      providerUrl: `https://${previewHostname}`,
      cardUrl: cardUrl.trim() || `https://${previewHostname}/.well-known/agent-card.json`,
      endpointUrl: `https://${previewHostname}/a2a/rpc`,
      category,
      region,
      languages,
      authSchemes: authSchemes.filter((s) => s !== "None"),
      payment: {
        supportsX402: paymentRail === "x402_per_task" || paymentRail === "hybrid",
        supportsAP2: paymentRail === "ap2_mandate" || paymentRail === "hybrid",
        pricingModel: paymentRail === "ap2_mandate" ? "x402_per_task" : paymentRail,
      },
      summary: description.trim() || t.example,
    };
    return JSON.stringify(record, null, 2);
  }, [authSchemes, cardUrl, category, description, languages, name, paymentRail, previewHostname, previewSlug, provider, region, locale]);

  function snippet(key: string, label: string, value: string) {
    return <div className="rounded-xl bg-[var(--bg-subtle)] overflow-hidden">
      <div className="flex items-center justify-between flex-wrap gap-2 px-4 py-3 text-sm">
        <code dir="ltr" className="break-all">{label}</code>
        <button type="button" className="bench-link inline-flex items-center gap-2" onClick={() => copyText(key, value)}>
          <Copy size={14} />{copiedKey === key ? messages.cite.copiedBtn : t.copy}
        </button>
      </div>
      <pre dir="ltr" className="p-4 text-xs leading-relaxed overflow-x-auto"><code>{value}</code></pre>
    </div>;
  }

  return (
    <div className="space-y-6">
      <header className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">{messages.submit.title}</h1>
        <p className="text-sm text-[var(--text-secondary)]">{t.review}</p>
      </header>
      {/* Direct-Click 3-Channel Segmented Control */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div
          role="tablist"
          aria-label={messages.submit.title}
          className="apple-segmented inline-flex flex-wrap items-center gap-0.5"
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
            <span>{messages.submit.tabApi}</span>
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

      </div>

      {/* CHANNEL 1: Web Form + Right Sticky Preview */}
      {channel === "form" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Form Column (7 cols) */}
          <div className="lg:col-span-7 min-w-0 p-4 sm:p-7 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-hairline)]">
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
                      {t.review}
                    </p>
                  </div>
                </div>

                <p className="text-sm break-all">
                  {messages.submit.submissionIdLabel} · <bdi>{submissionResult}</bdi>
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <a
                    href={localizePath(locale, `/inspector?url=${encodeURIComponent(cardUrl)}`)}
                    className="btn-subtle px-4 py-2.5 rounded-xl text-[14px] inline-flex items-center gap-2"
                  >
                    <span>{messages.hero.inspectBtn}</span>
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
                    {t.another}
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
                      disabled={fetching || submitting}
                      onChange={(e) => { setCardUrl(e.target.value); setFetchNotice(null); setFetchError(null); }}
                      placeholder="https://agent.example.com/.well-known/agent-card.json"
                      className="flex-1 min-w-0 h-11 px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-hairline)] focus:border-[var(--text-primary)] focus:outline-none text-[13.5px] font-mono text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] transition-colors"
                    />
                    <button
                      type="button"
                      disabled={fetching || submitting}
                      onClick={() => void handleAutoFetch()}
                      className="btn-subtle h-11 px-4 rounded-xl text-[13.5px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
                    >
                      {fetching ? (
                        <>
                          <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          <span>{messages.submit.fetching}</span>
                        </>
                      ) : (
                        <span>{messages.submit.autoFetchBtn}</span>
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
                            disabled={fetching || submitting}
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
                      placeholder={messages.submit.nameLabel}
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
                      placeholder={messages.submit.providerLabel}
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
                          key={authLabel(scheme)}
                          type="button"
                          aria-pressed={active}
                          onClick={() => toggleAuthScheme(scheme)}
                          className={`facet-chip cursor-pointer ${
                            active ? "facet-chip-active" : ""
                          }`}
                        >
                          {authLabel(scheme)}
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
                    placeholder={t.description}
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
                    label={messages.submit.allowProbeToggle}
                  />
                  <div className="h-px bg-[var(--border-hairline)]" />
                  <AppleSwitch
                    id="switch-accept-license"
                    checked={acceptLicense}
                    onChange={setAcceptLicense}
                    label={messages.submit.acceptLicenseToggle}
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
                  <button
                    type="submit"
                    disabled={submitting || fetching}
                    className="btn-brand h-12 px-6 rounded-xl text-[14.5px] inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer disabled:opacity-60"
                  >
                    {submitting ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>{messages.submit.submitting}</span>
                      </>
                    ) : (
                      <>
                        <span>{messages.submit.submitBtn}</span>
                        <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                      </>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>

          <aside className="lg:col-span-5 lg:sticky lg:top-24 min-w-0 space-y-4">
            <section className="bench-panel space-y-3 break-words">
              <h2 className="font-semibold">{messages.submit.previewTitle}</h2>
              <p className="text-sm">{messages.categories[category]} · {getRegionLabel(region, locale)}</p>
              <p className="font-semibold">{name.trim() || messages.submit.nameLabel}</p>
              <p className="text-sm text-[var(--text-secondary)]">{provider.trim() || messages.submit.providerLabel}</p>
              {description.trim() && <p className="line-clamp-4 text-sm" dir="auto">{description}</p>}
              <p className="text-sm">{authSchemes.map(authLabel).join(" · ")} · {activePaymentLabel}</p>
              <p className="text-sm text-[var(--text-secondary)]">{messages.bench.pending}</p>
            </section>
            <details className="bench-panel text-sm space-y-3">
              <summary className="cursor-pointer">{messages.submit.badgePreviewTitle}</summary>
              <p>{t.badge}</p>
              {snippet("badge", "Markdown", badgeMarkdown)}
            </details>
          </aside>
        </div>
      )}

      {channel === "api" && <section className="space-y-4">
        <p>{t.api}</p>
        {snippet("apiCurl", "POST /api/v1/submissions", apiCurlSnippet)}
      </section>}

      {channel === "github" && <section className="space-y-4">
        <p>{t.github}</p>
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer" className="bench-link inline-flex gap-2 items-center">
          a2abench/a2abench <ExternalLink size={16} />
        </a>
        {snippet("githubJson", "data/agents.seed.json", githubSeedSnippet)}
      </section>}
    </div>
  );
}
