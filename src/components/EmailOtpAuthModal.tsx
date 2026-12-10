import { useEffect, useRef, useState, type FormEvent } from "react";
import { CheckCircle2, Mail, ShieldCheck, X } from "lucide-react";
import type { LocaleCode } from "../i18n/locales";

export interface VerifiedAuthUser {
  id: string;
  emailMasked: string;
  emailDomain: string;
  trustLevel: string;
}

export interface EmailOtpAuthModalProps {
  open: boolean;
  locale: LocaleCode;
  turnstileSiteKey: string;
  pendingAgentName?: string | null;
  onClose: () => void;
  onAuthenticated: (user: VerifiedAuthUser) => void;
}

interface TurnstileApi {
  render: (
    container: HTMLElement,
    options: {
      sitekey: string;
      action: string;
      theme?: "light" | "dark" | "auto";
      callback?: (token: string) => void;
      "expired-callback"?: () => void;
      "error-callback"?: () => void;
    }
  ) => string;
  reset: (widgetId?: string) => void;
  remove?: (widgetId: string) => void;
}

interface AuthModalCopy {
  title: string;
  subtitle: string;
  pendingPrefix: string;
  emailLabel: string;
  emailPlaceholder: string;
  sendCodeBtn: string;
  sendingBtn: string;
  codeLabel: string;
  codeSentTo: string;
  verifyBtn: string;
  verifyingBtn: string;
  changeEmail: string;
  antiAbuseNote: string;
  turnstileRequired: string;
  errGeneric: string;
}

const DEFAULT_TURNSTILE_SITEKEY = "0x4AAAAAAGpSceqG5D1ZwEU1";

const MODAL_COPY: Record<LocaleCode, AuthModalCopy> = {
  en: {
    title: "Verify Email to Vote",
    subtitle: "One-time 6-digit code. No password.",
    pendingPrefix: "Upvoting",
    emailLabel: "Email address",
    emailPlaceholder: "you@company.com",
    sendCodeBtn: "Send Code",
    sendingBtn: "Sending...",
    codeLabel: "6-digit verification code",
    codeSentTo: "Code sent to",
    verifyBtn: "Verify & Continue",
    verifyingBtn: "Verifying...",
    changeEmail: "Use another email",
    antiAbuseNote:
      "Cloudflare Turnstile + real email required (no disposable domains). Community votes never alter technical Bench Scores.",
    turnstileRequired: "Please complete the human verification check first.",
    errGeneric: "Verification failed. Please try again.",
  },
  zh: {
    title: "邮箱验证后投票",
    subtitle: "6 位一次性验证码，免注册密码。",
    pendingPrefix: "即将推荐",
    emailLabel: "邮箱地址",
    emailPlaceholder: "you@company.com",
    sendCodeBtn: "发送验证码",
    sendingBtn: "发送中...",
    codeLabel: "6 位邮箱验证码",
    codeSentTo: "验证码已发送至",
    verifyBtn: "验证并继续",
    verifyingBtn: "验证中...",
    changeEmail: "更换邮箱",
    antiAbuseNote:
      "已开启 Cloudflare Turnstile 与一次性邮箱拦截。社区投票独立展示，绝不影响客观技术分。",
    turnstileRequired: "请先完成上方人机验证。",
    errGeneric: "验证失败，请稍后重试。",
  },
  de: {
    title: "E-Mail zum Abstimmen bestätigen",
    subtitle: "6-stelliger Einmalcode, kein Passwort.",
    pendingPrefix: "Stimme für",
    emailLabel: "E-Mail-Adresse",
    emailPlaceholder: "name@firma.de",
    sendCodeBtn: "Code senden",
    sendingBtn: "Wird gesendet...",
    codeLabel: "6-stelliger Code",
    codeSentTo: "Code gesendet an",
    verifyBtn: "Bestätigen",
    verifyingBtn: "Prüft...",
    changeEmail: "Andere E-Mail",
    antiAbuseNote:
      "Turnstile + echte E-Mail erforderlich. Community-Stimmen verändern den technischen Bench-Score nicht.",
    turnstileRequired: "Bitte bestätigen Sie zuerst die Sicherheitsprüfung.",
    errGeneric: "Verifizierung fehlgeschlagen.",
  },
  fr: {
    title: "Vérifier votre e-mail pour voter",
    subtitle: "Code unique à 6 chiffres, sans mot de passe.",
    pendingPrefix: "Vote pour",
    emailLabel: "Adresse e-mail",
    emailPlaceholder: "vous@entreprise.fr",
    sendCodeBtn: "Envoyer le code",
    sendingBtn: "Envoi...",
    codeLabel: "Code à 6 chiffres",
    codeSentTo: "Code envoyé à",
    verifyBtn: "Vérifier",
    verifyingBtn: "Vérification...",
    changeEmail: "Autre e-mail",
    antiAbuseNote:
      "Turnstile + e-mail réel requis. Les votes communautaires n'altèrent jamais le Bench Score technique.",
    turnstileRequired: "Veuillez compléter la vérification humaine.",
    errGeneric: "Échec de la vérification.",
  },
  ja: {
    title: "メール認証して投票",
    subtitle: "6桁のワンタイムコード（パスワード不要）",
    pendingPrefix: "投票対象",
    emailLabel: "メールアドレス",
    emailPlaceholder: "you@company.com",
    sendCodeBtn: "コードを送信",
    sendingBtn: "送信中...",
    codeLabel: "6桁の認証コード",
    codeSentTo: "送信先",
    verifyBtn: "認証して続行",
    verifyingBtn: "確認中...",
    changeEmail: "メールを変更",
    antiAbuseNote:
      "Turnstile と通常メール認証で不正投票を防止。コミュニティ投票は技術スコアに影響しません。",
    turnstileRequired: "先に認証チェックを完了してください。",
    errGeneric: "認証に失敗しました。",
  },
  ko: {
    title: "이메일 인증 후 투표",
    subtitle: "6자리 일회용 코드, 비밀번호 없음.",
    pendingPrefix: "추천 대상",
    emailLabel: "이메일 주소",
    emailPlaceholder: "you@company.com",
    sendCodeBtn: "인증 코드 발송",
    sendingBtn: "발송 중...",
    codeLabel: "6자리 인증 코드",
    codeSentTo: "발송 완료",
    verifyBtn: "확인 및 계속",
    verifyingBtn: "확인 중...",
    changeEmail: "다른 이메일 사용",
    antiAbuseNote:
      "Turnstile 및 실제 이메일 인증으로 어뷰징을 차단합니다. 커뮤니티 투표는 기술 점수와 완전히 분리됩니다.",
    turnstileRequired: "먼저 사람 확인을 완료해 주세요.",
    errGeneric: "인증에 실패했습니다.",
  },
  pt: {
    title: "Verifique seu e-mail para votar",
    subtitle: "Código único de 6 dígitos, sem senha.",
    pendingPrefix: "Votando em",
    emailLabel: "Endereço de e-mail",
    emailPlaceholder: "voce@empresa.com",
    sendCodeBtn: "Enviar código",
    sendingBtn: "Enviando...",
    codeLabel: "Código de 6 dígitos",
    codeSentTo: "Código enviado para",
    verifyBtn: "Verificar",
    verifyingBtn: "Verificando...",
    changeEmail: "Usar outro e-mail",
    antiAbuseNote:
      "Turnstile + e-mail real obrigatórios. Votos da comunidade não alteram a pontuação técnica.",
    turnstileRequired: "Complete a verificação humana primeiro.",
    errGeneric: "Falha na verificação.",
  },
  ar: {
    title: "تحقق من بريدك للتصويت",
    subtitle: "رمز مؤقت من 6 أرقام دون كلمة مرور.",
    pendingPrefix: "التصويت لـ",
    emailLabel: "البريد الإلكتروني",
    emailPlaceholder: "you@company.com",
    sendCodeBtn: "إرسال الرمز",
    sendingBtn: "جارٍ الإرسال...",
    codeLabel: "رمز التحقق (6 أرقام)",
    codeSentTo: "تم الإرسال إلى",
    verifyBtn: "تأكيد والمتابعة",
    verifyingBtn: "جارٍ التحقق...",
    changeEmail: "تغيير البريد",
    antiAbuseNote:
      "حماية Turnstile وبريد حقيقي مطلوبان. تصويت المجتمع منفصل تماماً عن الدرجة التقنية.",
    turnstileRequired: "يرجى إكمال التحقق البشري أولاً.",
    errGeneric: "تعذر إتمام التحقق.",
  },
};

export function EmailOtpAuthModal({
  open,
  locale,
  turnstileSiteKey,
  pendingAgentName,
  onClose,
  onAuthenticated,
}: EmailOtpAuthModalProps) {
  const copy = MODAL_COPY[locale] ?? MODAL_COPY.en;
  const effectiveSiteKey = (turnstileSiteKey || DEFAULT_TURNSTILE_SITEKEY).trim();

  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState<string>("");
  const [emailMasked, setEmailMasked] = useState<string>("");
  const [code, setCode] = useState<string>("");
  const [turnstileToken, setTurnstileToken] = useState<string>("");
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const turnstileContainerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | undefined>(undefined);

  // Reset modal transient error when reopened
  useEffect(() => {
    if (!open) {
      setErrorMsg(null);
      setTurnstileToken("");
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, onClose]);

  // Explicitly mount Cloudflare Turnstile widget on email step
  useEffect(() => {
    if (!open || step !== "email" || !effectiveSiteKey) return;
    const container = turnstileContainerRef.current;
    if (!container) return;

    let cancelled = false;
    const w = window as Window & { turnstile?: TurnstileApi };

    const mountWidget = () => {
      if (cancelled || !w.turnstile || !turnstileContainerRef.current) return;
      turnstileContainerRef.current.innerHTML = "";
      try {
        widgetIdRef.current = w.turnstile.render(turnstileContainerRef.current, {
          sitekey: effectiveSiteKey,
          action: "auth_otp",
          theme: "auto",
          callback: (token: string) => {
            if (!cancelled) {
              setTurnstileToken(token);
              setErrorMsg(null);
            }
          },
          "expired-callback": () => {
            if (!cancelled) setTurnstileToken("");
          },
          "error-callback": () => {
            if (!cancelled) setTurnstileToken("");
          },
        });
      } catch {
        // Non-fatal in headless / offline tests
      }
    };

    if (w.turnstile) {
      mountWidget();
    } else {
      let script = document.querySelector<HTMLScriptElement>(
        'script[src^="https://challenges.cloudflare.com/turnstile/v0/api.js"]'
      );
      if (!script) {
        script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
      script.addEventListener("load", mountWidget, { once: true });
    }

    return () => {
      cancelled = true;
      if (widgetIdRef.current && w.turnstile?.remove) {
        try {
          w.turnstile.remove(widgetIdRef.current);
        } catch {
          // ignore
        }
        widgetIdRef.current = undefined;
      }
    };
  }, [open, step, effectiveSiteKey]);

  if (!open) return null;

  const handleRequestOtp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    const trimmedEmail = email.trim();
    if (!trimmedEmail) return;

    if (effectiveSiteKey && !turnstileToken) {
      setErrorMsg(copy.turnstileRequired);
      return;
    }

    setSubmitting(true);
    const w = window as Window & { turnstile?: TurnstileApi };
    try {
      const res = await fetch("/api/v1/auth/otp/request", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: trimmedEmail,
          turnstileToken,
          locale,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        emailMasked?: string;
        error?: string;
      };
      if (!res.ok || !data.ok) {
        setErrorMsg(data.error || copy.errGeneric);
        return;
      }
      setEmailMasked(data.emailMasked || trimmedEmail);
      setCode("");
      setStep("code");
    } catch {
      setErrorMsg(copy.errGeneric);
    } finally {
      setSubmitting(false);
      setTurnstileToken("");
      if (widgetIdRef.current && w.turnstile) {
        try {
          w.turnstile.reset(widgetIdRef.current);
        } catch {
          // ignore
        }
      }
    }
  };

  const handleVerifyOtp = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMsg(null);
    const cleanCode = code.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleanCode)) {
      setErrorMsg(copy.errGeneric);
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/v1/auth/otp/verify", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: email.trim(),
          code: cleanCode,
        }),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        user?: VerifiedAuthUser;
        error?: string;
      };
      if (!res.ok || !data.ok || !data.user) {
        setErrorMsg(data.error || copy.errGeneric);
        return;
      }
      onAuthenticated(data.user);
      setStep("email");
      setCode("");
      onClose();
    } catch {
      setErrorMsg(copy.errGeneric);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="auth-otp-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-6 shadow-[0_24px_64px_rgba(0,0,0,0.18)]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2
              id="auth-otp-modal-title"
              className="text-[18px] font-semibold tracking-[-0.02em] text-[var(--text-primary)]"
            >
              {copy.title}
            </h2>
            <p className="mt-1 text-[13px] font-normal text-[var(--text-secondary)]">
              {copy.subtitle}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="cursor-pointer rounded-lg p-1.5 text-[var(--text-tertiary)] transition-colors hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {pendingAgentName && (
          <div className="mt-4 rounded-xl bg-[var(--bg-subtle)] px-3.5 py-2 text-[12.5px] text-[var(--text-secondary)]">
            <span>{copy.pendingPrefix}: </span>
            <span className="font-medium text-[var(--text-primary)]">{pendingAgentName}</span>
          </div>
        )}

        {step === "email" ? (
          <form onSubmit={handleRequestOtp} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="otp-email-input"
                className="block text-[12.5px] font-medium text-[var(--text-secondary)]"
              >
                {copy.emailLabel}
              </label>
              <div className="relative mt-1.5">
                <Mail
                  aria-hidden="true"
                  className="pointer-events-none absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--text-tertiary)]"
                />
                <input
                  id="otp-email-input"
                  type="email"
                  required
                  autoFocus
                  dir="ltr"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder={copy.emailPlaceholder}
                  className="ltr-isolate w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] py-2.5 ps-9 pe-3 text-[14px] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--border-strong)] focus:outline-none"
                />
              </div>
            </div>

            {/* Cloudflare Turnstile Managed Widget */}
            <div ref={turnstileContainerRef} className="min-h-[65px]" />

            {errorMsg && (
              <p role="alert" className="text-[12.5px] text-[var(--fail-fg)]">
                {errorMsg}
              </p>
            )}

            <button
              type="submit"
              disabled={submitting || !email.trim()}
              className="btn-brand w-full cursor-pointer rounded-xl py-2.5 text-[14px] disabled:cursor-not-allowed disabled:opacity-60"
            >
              {submitting ? copy.sendingBtn : copy.sendCodeBtn}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="mt-5 space-y-4">
            <div className="flex items-center gap-2 rounded-xl bg-[var(--pass-bg)] px-3.5 py-2.5 text-[12.5px] text-[var(--pass-fg)]">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              <span>
                {copy.codeSentTo}{" "}
                <strong dir="ltr" className="ltr-isolate font-semibold">
                  {emailMasked}
                </strong>
              </span>
            </div>

            <div>
              <label
                htmlFor="otp-code-input"
                className="block text-[12.5px] font-medium text-[var(--text-secondary)]"
              >
                {copy.codeLabel}
              </label>
              <input
                id="otp-code-input"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
                autoFocus
                dir="ltr"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
                placeholder="123456"
                className="ltr-isolate num-tabular mt-1.5 w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--bg-canvas)] px-4 py-3 text-center font-mono text-[22px] font-semibold tracking-[0.25em] text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:border-[var(--border-strong)] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <p role="alert" className="text-[12.5px] text-[var(--fail-fg)]">
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => {
                  setStep("email");
                  setErrorMsg(null);
                }}
                className="cursor-pointer text-[12.5px] text-[var(--text-secondary)] underline-offset-4 hover:text-[var(--text-primary)] hover:underline"
              >
                {copy.changeEmail}
              </button>

              <button
                type="submit"
                disabled={submitting || code.length !== 6}
                className="btn-brand cursor-pointer rounded-xl px-5 py-2.5 text-[14px] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting ? copy.verifyingBtn : copy.verifyBtn}
              </button>
            </div>
          </form>
        )}

        {/* Quiet Anti-Abuse Policy Footnote */}
        <p className="mt-5 flex items-start gap-2 border-t border-[var(--border-hairline)] pt-3.5 text-[11.5px] leading-[1.5] text-[var(--text-tertiary)]">
          <ShieldCheck aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
          <span>{copy.antiAbuseNote}</span>
        </p>
      </div>
    </div>
  );
}

export default EmailOtpAuthModal;
