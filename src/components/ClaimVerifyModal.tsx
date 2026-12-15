import { useEffect, useState, type FormEvent } from "react";
import {
  BadgeCheck,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import { claimMessages, claimError } from "../i18n/claims";
import type { LocaleCode } from "../i18n/locales";
import type { VerifiedAuthUser } from "./EmailOtpAuthModal";

export interface OwnershipSnapshot {
  claimed: boolean;
  claimMethod?: string;
  verifiedAt?: string;
  orgVerified: boolean;
  legalEntityName?: string;
  jurisdiction?: string;
}

interface ClaimStartPayload {
  id: string;
  slug: string;
  status: string;
  method: string;
  challengeToken: string;
  recordValue: string;
  dnsRecordName: string;
  wellKnownUrl: string;
  agentCardUrl: string;
}

interface OrgVerificationSummary {
  id: string;
  legalEntityName: string;
  jurisdiction: string;
  registrationId: string;
  officialWebsite: string;
  legalNoticeUrl: string;
  status: string;
  reviewerNote?: string;
}

export interface ClaimVerifyModalProps {
  open: boolean;
  locale: LocaleCode;
  agentSlug: string;
  agentName: string;
  agentCardUrl: string;
  authUser: VerifiedAuthUser | null;
  onClose: () => void;
  onRequireAuth: () => void;
  onOwnershipUpdated: (ownership: OwnershipSnapshot) => void;
  onReprobed?: () => void;
}

export function ClaimVerifyModal({
  open,
  locale,
  agentSlug,
  agentName,
  agentCardUrl,
  authUser,
  onClose,
  onRequireAuth,
  onOwnershipUpdated,
  onReprobed,
}: ClaimVerifyModalProps) {
  const copy = claimMessages[locale];

  const [tab, setTab] = useState<"claim" | "org">("claim");
  const [method, setMethod] = useState<"domain_email" | "dns_txt" | "well_known_txt" | "agent_card_ext">("domain_email");
  const [loading, setLoading] = useState<boolean>(false);
  const [claimData, setClaimData] = useState<ClaimStartPayload | null>(null);
  const [domainInfo, setDomainInfo] = useState<{ host: string; registrableDomain: string; isSharedPaaS: boolean } | null>(null);
  const [emailMatches, setEmailMatches] = useState<boolean>(false);
  const [orgApp, setOrgApp] = useState<OrgVerificationSummary | null>(null);

  const [busy, setBusy] = useState<boolean>(false);
  const [reprobing, setReprobing] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Org verification form state
  const [entityName, setEntityName] = useState<string>("");
  const [jurisdiction, setJurisdiction] = useState<string>("");
  const [regId, setRegId] = useState<string>("");
  const [officialWebsite, setOfficialWebsite] = useState<string>("");
  const [legalUrl, setLegalUrl] = useState<string>("");

  useEffect(() => {
    if (!open) return;
    if (!authUser) {
      onRequireAuth();
      return;
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);

    let cancelled = false;
    setLoading(true);
    setClaimData(null);
    setDomainInfo(null);
    setEmailMatches(false);
    setErrorMsg(null);
    setStatusMsg(null);

    void (async () => {
      try {
        const [startRes, ownRes] = await Promise.all([
          fetch(`/api/v1/agents/${encodeURIComponent(agentSlug)}/claim/start`, {
            method: "POST",
            credentials: "same-origin",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          }),
          fetch(`/api/v1/agents/${encodeURIComponent(agentSlug)}/ownership`, {
            credentials: "same-origin",
            headers: { Accept: "application/json" },
          }),
        ]);

        if (cancelled) return;
        if (startRes.status === 401) {
          onRequireAuth();
          return;
        }

        if (startRes.ok) {
          const data = (await startRes.json()) as {
            ok?: boolean;
            claim?: ClaimStartPayload;
            domainInfo?: { host: string; registrableDomain: string; isSharedPaaS: boolean };
            emailDomainMatches?: boolean;
          };
          if (!data.ok || !data.claim) setErrorMsg(copy.errGeneric);
          if (data.ok && data.claim) {
            setClaimData(data.claim);
            if (data.domainInfo) {
              setDomainInfo(data.domainInfo);
              if (!officialWebsite) {
                setOfficialWebsite(`https://${data.domainInfo.registrableDomain || data.domainInfo.host}`);
              }
            }
            const matches = Boolean(data.emailDomainMatches);
            setEmailMatches(matches);
            if (matches) setMethod("domain_email");
            else if (data.domainInfo?.isSharedPaaS) setMethod("well_known_txt");
            else setMethod("dns_txt");
          }
        } else {
          setErrorMsg(copy.errGeneric);
        }

        if (ownRes.ok) {
          const ownData = (await ownRes.json()) as {
            ok?: boolean;
            ownership?: OwnershipSnapshot;
            viewer?: { orgVerification?: OrgVerificationSummary | null };
          };
          if (ownData.ok && ownData.ownership) {
            onOwnershipUpdated(ownData.ownership);
          }
          if (ownData.viewer?.orgVerification) {
            const ov = ownData.viewer.orgVerification;
            setOrgApp(ov);
            setEntityName(ov.legalEntityName);
            setJurisdiction(ov.jurisdiction);
            setRegId(ov.registrationId);
            setOfficialWebsite(ov.officialWebsite);
            setLegalUrl(ov.legalNoticeUrl);
          }
        }
      } catch {
        if (!cancelled) setErrorMsg(copy.errGeneric);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, authUser, agentSlug]);

  if (!open || !authUser) return null;

  const isClaimVerified = claimData?.status === "verified";

  const copyVal = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      setErrorMsg(copy.errCopy);
      return;
    }
    setErrorMsg(null);
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((c) => (c === key ? null : c)), 1500);
  };

  const handleVerifyClaim = async () => {
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/v1/agents/${encodeURIComponent(agentSlug)}/claim/verify`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ method }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        verified?: boolean;
        code?: string;
        claim?: { id: string; method: string; status: string; verifiedAt: string };
      };
      if (!res.ok || !data.ok || !data.verified) {
        if (res.status === 401) onRequireAuth();
        else setErrorMsg(claimError(copy, data.code));
        return;
      }
      setClaimData((prev) =>
        prev
          ? { ...prev, status: "verified", method: data.claim?.method || method }
          : prev
      );
      onOwnershipUpdated({
        claimed: true,
        claimMethod: data.claim?.method || method,
        verifiedAt: data.claim?.verifiedAt,
        orgVerified: orgApp?.status === "verified",
        legalEntityName: orgApp?.status === "verified" ? orgApp.legalEntityName : undefined,
        jurisdiction: orgApp?.status === "verified" ? orgApp.jurisdiction : undefined,
      });
    } catch {
      setErrorMsg(copy.errGeneric);
    } finally {
      setBusy(false);
    }
  };

  const handleOwnerReprobe = async () => {
    setReprobing(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/v1/agents/${encodeURIComponent(agentSlug)}/claim/reprobe`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      const data = (await res.json()) as {
        ok?: boolean;
        overallScore?: number;
        grade?: string;
        p95Ms?: number;
        code?: string;
      };
      if (!res.ok || !data.ok) {
        if (res.status === 401) onRequireAuth();
        else setErrorMsg(claimError(copy, data.code));
        return;
      }
      const measured = [
        data.overallScore?.toLocaleString(locale, { maximumFractionDigits: 1 }),
        data.grade,
        data.p95Ms && data.p95Ms > 0 ? `P95 ${data.p95Ms.toLocaleString(locale)} ms` : undefined,
      ].filter(Boolean).join(" · ");
      setStatusMsg([copy.reprobeDone, measured].filter(Boolean).join(" · "));
      onReprobed?.();
    } catch {
      setErrorMsg(copy.errGeneric);
    } finally {
      setReprobing(false);
    }
  };

  const handleSubmitOrg = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch(`/api/v1/agents/${encodeURIComponent(agentSlug)}/org-verify`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          legalEntityName: entityName.trim(),
          jurisdiction: jurisdiction.trim().toUpperCase(),
          registrationId: regId.trim(),
          officialWebsite: officialWebsite.trim(),
          legalNoticeUrl: legalUrl.trim(),
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        verification?: OrgVerificationSummary;
        code?: string;
      };
      if (!res.ok || !data.ok || !data.verification) {
        if (res.status === 401) onRequireAuth();
        else setErrorMsg(claimError(copy, data.code, true));
        return;
      }
      setOrgApp(data.verification);
    } catch {
      setErrorMsg(copy.errGeneric);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="claim-verify-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="[overflow-wrap:anywhere] max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.18)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="claim-verify-modal-title"
              className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
            >
              {copy.title}
            </h2>
            <p className="mt-0.5 text-[13px] text-[var(--text-secondary)]">
              {agentName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.close}
            className="cursor-pointer rounded-lg p-1.5 text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Signed-in identity whisper */}
        <p className="mt-3 text-[12px] text-[var(--text-tertiary)]">
          {copy.signedInAs} ·{" "}
          <span dir="ltr" className="ltr-isolate font-medium text-[var(--text-secondary)]">
            {authUser.emailMasked}
          </span>
        </p>

        {/* 2 Clean Tabs */}
        <div className="mt-4 flex items-center gap-6 border-b border-[var(--border-hairline)]">
          <button
            type="button"
            aria-pressed={tab === "claim"}
            onClick={() => {
              setTab("claim");
              setErrorMsg(null);
            }}
            className={`cursor-pointer border-b-2 pb-2.5 text-[13.5px] transition-colors ${
              tab === "claim"
                ? "border-[var(--text-primary)] font-medium text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {copy.tabClaim}
          </button>
          <button
            type="button"
            aria-pressed={tab === "org"}
            onClick={() => {
              setTab("org");
              setStatusMsg(null);
              setErrorMsg(null);
            }}
            className={`cursor-pointer border-b-2 pb-2.5 text-[13.5px] transition-colors ${
              tab === "org"
                ? "border-[var(--text-primary)] font-medium text-[var(--text-primary)]"
                : "border-transparent text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
            }`}
          >
            {copy.tabOrg}
          </button>
        </div>

        {loading ? (
          <div role="status" className="py-10 text-center text-[13px] text-[var(--text-tertiary)]">{copy.verifyingBtn}</div>
        ) : tab === "claim" ? (
          <div className="mt-5 space-y-4">
            {isClaimVerified ? (
              <div className="space-y-4">
                <div className="flex items-center gap-2 rounded-xl bg-[var(--pass-bg)] px-4 py-3 text-[13px] font-medium text-[var(--pass-fg)]">
                  <BadgeCheck className="h-4 w-4 shrink-0" />
                  <span>{copy.claimedBanner}</span>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={reprobing}
                    onClick={() => void handleOwnerReprobe()}
                    className="btn-brand inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-[13.5px] disabled:opacity-60"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${reprobing ? "animate-spin" : ""}`} />
                    <span>{reprobing ? copy.reprobingBtn : copy.reprobeBtn}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => { setTab("org"); setStatusMsg(null); setErrorMsg(null); }}
                    className="btn-subtle inline-flex cursor-pointer items-center gap-1.5 rounded-xl px-4 py-2 text-[13.5px]"
                  >
                    <Building2 className="h-3.5 w-3.5" />
                    <span>{copy.tabOrg}</span>
                  </button>
                </div>
              </div>
            ) : (
              <>
                {/* Method Selector Pills */}
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: "domain_email", label: copy.methodEmail },
                      { id: "dns_txt", label: copy.methodDns },
                      { id: "well_known_txt", label: copy.methodFile },
                      { id: "agent_card_ext", label: copy.methodCard },
                    ] as const
                  ).map((item) => {
                    const active = method === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => {
                          setMethod(item.id);
                          setErrorMsg(null);
                        }}
                        className={`cursor-pointer rounded-full px-3 py-1.5 text-[12.5px] transition-colors ${
                          active
                            ? "bg-[var(--text-primary)] font-medium text-[var(--bg-surface)]"
                            : "bg-[var(--bg-subtle)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                        }`}
                      >
                        {item.label}
                      </button>
                    );
                  })}
                </div>

                {/* Method Details */}
                {method === "domain_email" && (
                  <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[13px] leading-[1.6] text-[var(--text-secondary)]">
                    {domainInfo?.isSharedPaaS ? (
                      <p>{copy.paasEmailNote}</p>
                    ) : emailMatches ? (
                      <p className="flex items-start gap-2 text-[var(--pass-fg)]">
                        <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>{copy.emailMatchOk}</span>
                      </p>
                    ) : (
                      <p>
                        {copy.emailMatchNeed}{" "}
                        {domainInfo?.registrableDomain && (
                          <code dir="ltr" className="ltr-isolate font-mono text-[12px] text-[var(--text-primary)]">
                            @{domainInfo.registrableDomain}
                          </code>
                        )}
                      </p>
                    )}
                  </div>
                )}

                {method === "dns_txt" && claimData && (
                  <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[12.5px]">
                    <p className="text-[var(--text-secondary)]">{copy.dnsStep}</p>
                    <div className="space-y-1.5 font-mono text-[12px]" dir="ltr">
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                        <span className="break-all text-[var(--text-primary)]">{claimData.dnsRecordName}</span>
                        <button
                          type="button"
                          aria-label={copiedKey === "dnsName" ? copy.copied : copy.copy}
                          onClick={() => void copyVal("dnsName", claimData.dnsRecordName)}
                          className="shrink-0 cursor-pointer text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          {copiedKey === "dnsName" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                        <span className="break-all text-[var(--text-primary)]">{claimData.recordValue}</span>
                        <button
                          type="button"
                          aria-label={copiedKey === "dnsVal" ? copy.copied : copy.copy}
                          onClick={() => void copyVal("dnsVal", claimData.recordValue)}
                          className="shrink-0 cursor-pointer text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          {copiedKey === "dnsVal" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {method === "well_known_txt" && claimData && (
                  <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[12.5px]">
                    <p className="text-[var(--text-secondary)]">{copy.fileStep}</p>
                    <div className="space-y-1.5 font-mono text-[12px]" dir="ltr">
                      <div className="break-all rounded-lg bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-secondary)]">
                        {claimData.wellKnownUrl}
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                        <span className="break-all text-[var(--text-primary)]">{claimData.recordValue}</span>
                        <button
                          type="button"
                          aria-label={copiedKey === "wkVal" ? copy.copied : copy.copy}
                          onClick={() => void copyVal("wkVal", claimData.recordValue)}
                          className="shrink-0 cursor-pointer text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          {copiedKey === "wkVal" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {method === "agent_card_ext" && claimData && (
                  <div className="space-y-2.5 rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[12.5px]">
                    <p className="text-[var(--text-secondary)]">{copy.cardStep}</p>
                    <pre dir="ltr" className="overflow-x-auto rounded-lg bg-[var(--bg-surface)] p-3 font-mono text-[11.5px] text-[var(--text-primary)]">
{`"extensions": {
  "a2abenchVerification": "${claimData.recordValue}"
}`}
                    </pre>
                    <p dir="ltr" className="truncate font-mono text-[11px] text-[var(--text-tertiary)]">
                      {agentCardUrl}
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  disabled={busy || !claimData || (method === "domain_email" && (!emailMatches || Boolean(domainInfo?.isSharedPaaS)))}
                  onClick={() => void handleVerifyClaim()}
                  className="btn-brand w-full cursor-pointer rounded-xl py-2.5 text-[14px] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {busy ? copy.verifyingBtn : copy.verifyNowBtn}
                </button>
              </>
            )}
          </div>
        ) : (
          <div className="mt-5 space-y-4">
            {!isClaimVerified ? (
              <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] p-4 text-[13px] text-[var(--text-secondary)]">
                {copy.orgLockedNote}
              </div>
            ) : orgApp?.status === "verified" ? (
              <div className="flex items-center gap-2 rounded-xl bg-[var(--pass-bg)] px-4 py-3 text-[13px] font-medium text-[var(--pass-fg)]">
                <BadgeCheck className="h-4 w-4 shrink-0" />
                <span>
                  {copy.orgVerifiedBanner} · <bdi>{orgApp.legalEntityName}</bdi> ({orgApp.jurisdiction})
                </span>
              </div>
            ) : (
              <form onSubmit={handleSubmitOrg} className="space-y-3.5">
                {orgApp?.status === "pending_review" && (
                  <div className="rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2.5 text-[12.5px] text-[var(--text-secondary)]">
                    {copy.orgPendingBanner} ({orgApp.legalEntityName})
                  </div>
                )}
                {orgApp?.status === "rejected" && (
                  <div className="rounded-xl bg-[var(--fail-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--fail-fg)]">
                    {copy.orgRejectedBanner} <bdi>{orgApp.reviewerNote}</bdi>
                  </div>
                )}

                <div>
                  <label htmlFor="claim-orgEntityLabel" className="block text-[12px] font-medium text-[var(--text-secondary)]">
                    {copy.orgEntityLabel}
                  </label>
                  <input id="claim-orgEntityLabel"
                    type="text"
                    required
                    value={entityName}
                    onChange={(e) => setEntityName(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13.5px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="claim-orgJurisdictionLabel" className="block text-[12px] font-medium text-[var(--text-secondary)]">
                      {copy.orgJurisdictionLabel}
                    </label>
                    <input id="claim-orgJurisdictionLabel"
                      type="text"
                      required
                      dir="ltr"
                      maxLength={8}
                      value={jurisdiction}
                      onChange={(e) => setJurisdiction(e.target.value.toUpperCase())}
                      placeholder="CN / US / GB / SG / DE"
                      className="ltr-isolate mt-1 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13.5px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label htmlFor="claim-orgRegLabel" className="block text-[12px] font-medium text-[var(--text-secondary)]">
                      {copy.orgRegLabel}
                    </label>
                    <input id="claim-orgRegLabel"
                      type="text"
                      dir="ltr"
                      value={regId}
                      onChange={(e) => setRegId(e.target.value)}
                      className="ltr-isolate mt-1 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13.5px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="claim-orgWebLabel" className="block text-[12px] font-medium text-[var(--text-secondary)]">
                    {copy.orgWebLabel}
                  </label>
                  <input id="claim-orgWebLabel"
                    type="url"
                    required
                    dir="ltr"
                    value={officialWebsite}
                    onChange={(e) => setOfficialWebsite(e.target.value)}
                    placeholder="https://example.com"
                    className="ltr-isolate mt-1 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[13px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>

                <div>
                  <label htmlFor="claim-orgLegalLabel" className="block text-[12px] font-medium text-[var(--text-secondary)]">
                    {copy.orgLegalLabel}
                  </label>
                  <input id="claim-orgLegalLabel"
                    type="url"
                    dir="ltr"
                    value={legalUrl}
                    onChange={(e) => setLegalUrl(e.target.value)}
                    placeholder="https://example.com/legal"
                    className="ltr-isolate mt-1 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 font-mono text-[13px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>

                <button
                  type="submit"
                  disabled={busy}
                  className="btn-brand w-full cursor-pointer rounded-xl py-2.5 text-[14px] disabled:opacity-60"
                >
                  {busy ? copy.orgSubmittingBtn : copy.orgSubmitBtn}
                </button>
              </form>
            )}
          </div>
        )}

        {statusMsg && (
          <p role="status" className="mt-4 text-[12.5px] font-medium text-[var(--pass-fg)]">{statusMsg}</p>
        )}
        {errorMsg && (
          <p role="alert" className="mt-4 text-[12.5px] text-[var(--fail-fg)]">
            {errorMsg}
          </p>
        )}

        <p className="mt-5 flex items-start gap-2 border-t border-[var(--border-hairline)] pt-3.5 text-[11.5px] leading-[1.5] text-[var(--text-tertiary)]">
          <ShieldCheck aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{copy.orgPrivacyNote}</span>
        </p>
      </div>
    </div>
  );
}

export default ClaimVerifyModal;
