import { useEffect, useState, type FormEvent } from "react";
import {
  BadgeCheck,
  Building2,
  Check,
  CheckCircle2,
  Copy,
  Globe,
  Mail,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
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

interface ClaimCopy {
  title: string;
  subtitle: string;
  tabClaim: string;
  tabOrg: string;
  signedInAs: string;
  methodEmail: string;
  methodDns: string;
  methodFile: string;
  methodCard: string;
  emailMatchOk: string;
  emailMatchNeed: string;
  paasEmailNote: string;
  dnsStep: string;
  fileStep: string;
  cardStep: string;
  verifyNowBtn: string;
  verifyingBtn: string;
  copied: string;
  copy: string;
  claimedBanner: string;
  reprobeBtn: string;
  reprobingBtn: string;
  reprobeDone: string;
  orgLockedNote: string;
  orgEntityLabel: string;
  orgEntityPlaceholder: string;
  orgJurisdictionLabel: string;
  orgJurisdictionPlaceholder: string;
  orgRegLabel: string;
  orgRegPlaceholder: string;
  orgWebLabel: string;
  orgLegalLabel: string;
  orgSubmitBtn: string;
  orgSubmittingBtn: string;
  orgPrivacyNote: string;
  orgPendingBanner: string;
  orgVerifiedBanner: string;
  orgRejectedBanner: string;
  errGeneric: string;
}

function getClaimCopy(locale: LocaleCode): ClaimCopy {
  if (locale === "zh") {
    return {
      title: "认领与主体认证",
      subtitle: "验证域名所有权，可触发即时重测并申请官方实名主体徽章。",
      tabClaim: "1. 认领应用",
      tabOrg: "2. 主体实名",
      signedInAs: "当前已验证邮箱",
      methodEmail: "同域名邮箱",
      methodDns: "DNS TXT",
      methodFile: ".well-known 文件",
      methodCard: "Agent Card 字段",
      emailMatchOk: "您的已验证邮箱域名与该 Agent 主域一致，可直接一键认领。",
      emailMatchNeed: "需使用与该 Agent 同域名的企业邮箱登录，或改用下方 DNS / 文件验签。",
      paasEmailNote: "共享托管子域名不支持邮箱认领，请使用 .well-known 文件或 Agent Card 字段验签。",
      dnsStep: "在域名 DNS 添加一条 TXT 记录：",
      fileStep: "在该路径发布纯文本文件：",
      cardStep: "在 Agent Card JSON 的 extensions 字段中添加：",
      verifyNowBtn: "立即自动验签",
      verifyingBtn: "验签中...",
      copied: "已复制",
      copy: "复制",
      claimedBanner: "已完成所有权认领",
      reprobeBtn: "所有者即时重测",
      reprobingBtn: "边缘实测中...",
      reprobeDone: "已完成最新边缘实测并更新数据。",
      orgLockedNote: "请先完成第 1 步「认领应用」，即可提交公开企业主体实名认证。",
      orgEntityLabel: "法定主体 / 企业全称",
      orgEntityPlaceholder: "例如：AlgoVoi Ltd. / 星图智能科技有限公司",
      orgJurisdictionLabel: "注册国家/地区代码",
      orgJurisdictionPlaceholder: "CN / US / GB / SG / DE",
      orgRegLabel: "公开注册号 / DUNS / 统一社会信用代码（选填）",
      orgRegPlaceholder: "选填，加速人工复核",
      orgWebLabel: "官网 HTTPS 地址（须与认领域名一致）",
      orgLegalLabel: "法务 / 关于我们页面（选填，同域名 HTTPS）",
      orgSubmitBtn: "提交实名主体认证",
      orgSubmittingBtn: "提交核验中...",
      orgPrivacyNote: "仅核验公开企业主体与域名所有权，绝不收集或存储个人身份证/护照原件。",
      orgPendingBanner: "实名主体申请已提交，正在审核中。",
      orgVerifiedBanner: "已通过官方实名主体认证",
      orgRejectedBanner: "上次申请未通过，可修改后重新提交。",
      errGeneric: "操作失败，请检查后重试。",
    };
  }
  return {
    title: "Claim & Verify Publisher",
    subtitle: "Prove domain ownership to unlock owner re-benchmarks and Verified Org status.",
    tabClaim: "1. Claim Ownership",
    tabOrg: "2. Org Verification",
    signedInAs: "Verified email",
    methodEmail: "Domain Email",
    methodDns: "DNS TXT",
    methodFile: ".well-known File",
    methodCard: "Agent Card Field",
    emailMatchOk: "Your verified email matches this agent's domain — ready for 1-click claim.",
    emailMatchNeed: "Sign in with a matching domain email, or verify via DNS TXT / .well-known below.",
    paasEmailNote: "Shared PaaS subdomains cannot use email claim. Verify via .well-known file or Agent Card.",
    dnsStep: "Add this DNS TXT record:",
    fileStep: "Publish this exact line at:",
    cardStep: "Add inside Agent Card JSON under extensions:",
    verifyNowBtn: "Verify Ownership Now",
    verifyingBtn: "Verifying...",
    copied: "Copied",
    copy: "Copy",
    claimedBanner: "Ownership verified",
    reprobeBtn: "Run Owner Re-benchmark",
    reprobingBtn: "Probing from Edge...",
    reprobeDone: "Fresh Cloudflare Edge benchmark completed and saved.",
    orgLockedNote: "Complete Step 1 (Claim Ownership) first to submit organization verification.",
    orgEntityLabel: "Legal Organization / Publisher Name",
    orgEntityPlaceholder: "e.g. AlgoVoi Ltd.",
    orgJurisdictionLabel: "Jurisdiction (ISO Code)",
    orgJurisdictionPlaceholder: "US / GB / DE / SG / CN",
    orgRegLabel: "Public Registry ID / DUNS (optional)",
    orgRegPlaceholder: "Optional — speeds up review",
    orgWebLabel: "Official HTTPS Website (must match claimed domain)",
    orgLegalLabel: "Legal / Imprint Page URL (optional, same HTTPS domain)",
    orgSubmitBtn: "Submit Org Verification",
    orgSubmittingBtn: "Submitting...",
    orgPrivacyNote: "Verifies public legal entity & domain ownership only. Zero personal ID or passport documents collected.",
    orgPendingBanner: "Organization verification submitted and pending review.",
    orgVerifiedBanner: "Verified Organization Publisher",
    orgRejectedBanner: "Previous application was not approved. You may update and resubmit.",
    errGeneric: "Verification failed. Please check and try again.",
  };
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
  const copy = getClaimCopy(locale);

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
      // ignore
    }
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
        detail?: string;
        error?: string;
        claim?: { id: string; method: string; status: string; verifiedAt: string };
      };
      if (!res.ok || !data.ok || !data.verified) {
        setErrorMsg(data.error || copy.errGeneric);
        return;
      }
      setClaimData((prev) =>
        prev
          ? { ...prev, status: "verified", method: data.claim?.method || method }
          : prev
      );
      setStatusMsg(data.detail || copy.claimedBanner);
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
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || copy.errGeneric);
        return;
      }
      setStatusMsg(
        `${copy.reprobeDone} (${data.overallScore?.toFixed(1)} ${data.grade} · P95 ${data.p95Ms}ms)`
      );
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
        error?: string;
      };
      if (!res.ok || !data.ok || !data.verification) {
        setErrorMsg(data.error || copy.errGeneric);
        return;
      }
      setOrgApp(data.verification);
      setStatusMsg(copy.orgPendingBanner);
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
        className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.18)]"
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
            aria-label="Close"
            className="cursor-pointer rounded-lg p-1.5 text-[var(--text-tertiary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Signed-in identity whisper */}
        <p className="mt-3 text-[12px] text-[var(--text-tertiary)]">
          {copy.signedInAs}:{" "}
          <span dir="ltr" className="ltr-isolate font-medium text-[var(--text-secondary)]">
            {authUser.emailMasked}
          </span>
        </p>

        {/* 2 Clean Tabs */}
        <div className="mt-4 flex items-center gap-6 border-b border-[var(--border-hairline)]">
          <button
            type="button"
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
            onClick={() => {
              setTab("org");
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
          <div className="py-10 text-center text-[13px] text-[var(--text-tertiary)]">...</div>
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
                    onClick={() => setTab("org")}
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
                      { id: "domain_email", label: copy.methodEmail, icon: Mail },
                      { id: "dns_txt", label: copy.methodDns, icon: Globe },
                      { id: "well_known_txt", label: copy.methodFile, icon: ShieldCheck },
                      { id: "agent_card_ext", label: copy.methodCard, icon: BadgeCheck },
                    ] as const
                  ).map((item) => {
                    const active = method === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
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
                        <span className="truncate text-[var(--text-primary)]">{claimData.dnsRecordName}</span>
                        <button
                          type="button"
                          onClick={() => void copyVal("dnsName", claimData.dnsRecordName)}
                          className="shrink-0 cursor-pointer text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                        >
                          {copiedKey === "dnsName" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                        <span className="truncate text-[var(--text-primary)]">{claimData.recordValue}</span>
                        <button
                          type="button"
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
                      <div className="truncate rounded-lg bg-[var(--bg-surface)] px-3 py-2 text-[var(--text-secondary)]">
                        {claimData.wellKnownUrl}
                      </div>
                      <div className="flex items-center justify-between gap-2 rounded-lg bg-[var(--bg-surface)] px-3 py-2">
                        <span className="truncate text-[var(--text-primary)]">{claimData.recordValue}</span>
                        <button
                          type="button"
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
                  disabled={busy || (method === "domain_email" && (!emailMatches || Boolean(domainInfo?.isSharedPaaS)))}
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
                  {copy.orgVerifiedBanner}: {orgApp.legalEntityName} ({orgApp.jurisdiction})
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
                    {copy.orgRejectedBanner} {orgApp.reviewerNote}
                  </div>
                )}

                <div>
                  <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                    {copy.orgEntityLabel}
                  </label>
                  <input
                    type="text"
                    required
                    value={entityName}
                    onChange={(e) => setEntityName(e.target.value)}
                    placeholder={copy.orgEntityPlaceholder}
                    className="mt-1 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13.5px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                      {copy.orgJurisdictionLabel}
                    </label>
                    <input
                      type="text"
                      required
                      dir="ltr"
                      maxLength={8}
                      value={jurisdiction}
                      onChange={(e) => setJurisdiction(e.target.value.toUpperCase())}
                      placeholder={copy.orgJurisdictionPlaceholder}
                      className="ltr-isolate mt-1 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13.5px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                      {copy.orgRegLabel}
                    </label>
                    <input
                      type="text"
                      dir="ltr"
                      value={regId}
                      onChange={(e) => setRegId(e.target.value)}
                      placeholder={copy.orgRegPlaceholder}
                      className="ltr-isolate mt-1 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-3 py-2 text-[13.5px] text-[var(--text-primary)] focus:border-[var(--border-strong)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                    {copy.orgWebLabel}
                  </label>
                  <input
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
                  <label className="block text-[12px] font-medium text-[var(--text-secondary)]">
                    {copy.orgLegalLabel}
                  </label>
                  <input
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
          <p className="mt-4 text-[12.5px] font-medium text-[var(--pass-fg)]">{statusMsg}</p>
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
