import { useRef, useState } from "react";
import type { FormEvent } from "react";
import { ArrowRight, Globe } from "lucide-react";
import type { LocaleCode, Messages } from "../i18n/locales";
import { localizePath } from "../i18n/locales";

export interface HeroInspectorSampleUrl {
  label: string;
  url: string;
}

export interface HeroInspectorStats {
  totalAgents: number;
  l2Count: number;
  x402Count: number;
}

export interface HeroInspectorProps {
  locale: LocaleCode;
  messages: Messages;
  stats: HeroInspectorStats;
  sampleUrls: HeroInspectorSampleUrl[];
}

function normalizeInspectorUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

export function HeroInspector({
  locale,
  messages,
  stats,
  sampleUrls,
}: HeroInspectorProps) {
  const [urlInput, setUrlInput] = useState<string>("");
  const [isNavigating, setIsNavigating] = useState<boolean>(false);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const launchInspector = (targetUrl: string): void => {
    const normalized = normalizeInspectorUrl(targetUrl);
    if (!normalized) {
      inputRef.current?.focus();
      return;
    }
    setIsNavigating(true);
    const inspectorPath = localizePath(locale, "/inspector");
    const destination = `${inspectorPath}?url=${encodeURIComponent(normalized)}`;
    if (typeof window !== "undefined") {
      window.location.assign(destination);
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    launchInspector(urlInput);
  };

  const handleSampleClick = (sampleUrl: string): void => {
    setUrlInput(sampleUrl);
    launchInspector(sampleUrl);
  };

  return (
    <section
      aria-labelledby="hero-heading"
      className="relative overflow-hidden border-b border-[var(--border-hairline)] bg-[var(--bg-canvas)]"
    >
      {/* Subtle architectural grid backdrop — Hero only */}
      <div
        aria-hidden="true"
        className="hero-grid-bg pointer-events-none absolute inset-0"
      />

      <div className="relative mx-auto max-w-4xl px-4 py-14 text-center sm:px-6 sm:py-20">
        {/* Quiet editorial eyebrow — zero pill box */}
        <p className="text-[13px] font-medium tracking-[0.01em] text-[var(--text-secondary)]">
          {messages.hero.eyebrow}
        </p>

        {/* Apple 5-Step Display H1 (Semibold 600, 1.22 line-height, -0.028em tracking) */}
        <h1
          id="hero-heading"
          className="mx-auto mt-3.5 max-w-3xl text-[36px] font-semibold leading-[1.22] tracking-[-0.028em] text-[var(--text-primary)] sm:text-[44px]"
        >
          {messages.hero.title}
        </h1>

        {/* Light 300 subtitle with generous 1.65 line-height */}
        <p className="mx-auto mt-4 max-w-2xl text-[17px] font-light leading-[1.65] text-[var(--text-secondary)]">
          {messages.hero.subtitle}
        </p>

        {/* Centered single-row URL Inspector input card — generous 32px gap */}
        <form
          onSubmit={handleSubmit}
          className="mx-auto mt-8 max-w-2xl"
          noValidate
        >
          <div className="flex flex-col items-stretch gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-2 shadow-[0_1px_3px_rgba(0,0,0,0.03)] transition-colors focus-within:border-[var(--border-strong)] sm:flex-row sm:items-center">
            <div className="flex min-w-0 flex-1 items-center gap-2.5 ps-3 pe-2">
              <Globe
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-[var(--text-tertiary)]"
              />
              <input
                ref={inputRef}
                type="url"
                name="cardUrl"
                dir="ltr"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                placeholder={messages.hero.inputPlaceholder}
                aria-label={messages.hero.inputPlaceholder}
                autoComplete="off"
                spellCheck={false}
                className="ltr-isolate w-full min-w-0 bg-transparent py-2.5 text-start font-mono text-[13.5px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
              />
            </div>

            {/* Primary Meituan Yellow CTA (#FFD100 + #111111 Semibold) */}
            <button
              type="submit"
              disabled={isNavigating}
              className="btn-brand inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-5 py-2.5 text-[14px] disabled:opacity-75"
            >
              <span>
                {isNavigating
                  ? messages.hero.inspecting
                  : messages.hero.inspectBtn}
              </span>
              <ArrowRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 rtl:rotate-180"
              />
            </button>
          </div>
        </form>

        {/* Quiet text sample links — zero pill soup */}
        {sampleUrls.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 text-[13px]">
            <span className="font-normal text-[var(--text-tertiary)]">
              {messages.hero.trySample}:
            </span>
            {sampleUrls.map((sample, index) => (
              <span
                key={sample.url}
                className="inline-flex items-center gap-2.5"
              >
                {index > 0 && (
                  <span
                    aria-hidden="true"
                    className="font-extralight text-[var(--text-tertiary)]"
                  >
                    ·
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => handleSampleClick(sample.url)}
                  className="cursor-pointer font-normal text-[var(--text-secondary)] underline-offset-4 transition-colors hover:text-[var(--text-primary)] hover:underline"
                >
                  {sample.label}
                </button>
              </span>
            ))}
          </div>
        )}

        {/* Editorial trust strip + 3 ultralight/light-numeral grayscale stats */}
        <div className="mx-auto mt-10 max-w-2xl border-t border-[var(--border-hairline)] pt-8">
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[13px] font-normal text-[var(--text-tertiary)]">
            <span>{messages.hero.trustRubric}</span>
            <span
              aria-hidden="true"
              className="font-extralight text-[var(--border-strong)]"
            >
              ·
            </span>
            <span>{messages.hero.trustPayments}</span>
            <span
              aria-hidden="true"
              className="font-extralight text-[var(--border-strong)]"
            >
              ·
            </span>
            <span>{messages.hero.trustAttribution}</span>
          </div>

          <dl className="mx-auto mt-7 grid max-w-lg grid-cols-3 gap-4 sm:gap-8">
            <div className="flex flex-col items-center">
              <dt className="order-2 mt-1.5 text-[12.5px] font-normal text-[var(--text-tertiary)]">
                {messages.hero.statAgents}
              </dt>
              <dd className="order-1 num-tabular text-[28px] font-light leading-none tracking-[-0.02em] text-[var(--text-primary)] sm:text-[32px]">
                {stats.totalAgents}
              </dd>
            </div>

            <div className="flex flex-col items-center border-s border-e border-[var(--border-hairline)] px-2">
              <dt className="order-2 mt-1.5 text-[12.5px] font-normal text-[var(--text-tertiary)]">
                {messages.tiers.L2}
              </dt>
              <dd className="order-1 num-tabular text-[28px] font-light leading-none tracking-[-0.02em] text-[var(--text-primary)] sm:text-[32px]">
                {stats.l2Count}
              </dd>
            </div>

            <div className="flex flex-col items-center">
              <dt className="order-2 mt-1.5 text-[12.5px] font-normal text-[var(--text-tertiary)]">
                {messages.hero.statX402}
              </dt>
              <dd className="order-1 num-tabular text-[28px] font-light leading-none tracking-[-0.02em] text-[var(--text-primary)] sm:text-[32px]">
                {stats.x402Count}
              </dd>
            </div>
          </dl>
        </div>
      </div>
    </section>
  );
}

export default HeroInspector;
