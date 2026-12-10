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
      className="bg-[var(--bg-canvas)]"
    >
      <div className="mx-auto max-w-4xl px-4 pt-10 pb-8 text-center sm:px-6 sm:pt-12 sm:pb-9">
        {/* Clean Apple Display H1 */}
        <h1
          id="hero-heading"
          className="mx-auto max-w-2xl text-[28px] font-semibold leading-[1.24] tracking-[-0.026em] text-[var(--text-primary)] sm:text-[36px]"
        >
          {messages.hero.title}
        </h1>

        {/* Calm single-line subtitle */}
        <p className="mx-auto mt-3 max-w-xl text-[15px] font-light leading-[1.65] text-[var(--text-secondary)]">
          {messages.hero.subtitle}
        </p>

        {/* Single focused URL Inspector bar */}
        <form
          onSubmit={handleSubmit}
          className="mx-auto mt-6 max-w-xl"
          noValidate
        >
          <div className="flex flex-col items-stretch gap-2 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors focus-within:border-[var(--border-strong)] sm:flex-row sm:items-center">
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
                className="ltr-isolate w-full min-w-0 bg-transparent py-2 text-start font-mono text-[13px] font-normal text-[var(--text-primary)] placeholder:text-[var(--text-tertiary)] focus:outline-none"
              />
            </div>

            {/* Single Meituan Yellow CTA (#FFD100 + #111111 Semibold) */}
            <button
              type="submit"
              disabled={isNavigating}
              className="btn-brand inline-flex shrink-0 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-xl px-4 py-2 text-[13.5px] disabled:opacity-75"
            >
              <span>
                {isNavigating
                  ? messages.hero.inspecting
                  : messages.hero.inspectBtn}
              </span>
              <ArrowRight
                aria-hidden="true"
                className="h-3.5 w-3.5 shrink-0 rtl:rotate-180"
              />
            </button>
          </div>
        </form>

        {/* Quiet inline examples */}
        {sampleUrls.length > 0 && (
          <div className="mt-3 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 text-[12.5px]">
            <span className="font-normal text-[var(--text-tertiary)]">
              {messages.hero.trySample}:
            </span>
            {sampleUrls.map((sample, index) => (
              <span
                key={sample.url}
                className="inline-flex items-center gap-2"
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
      </div>
    </section>
  );
}

export default HeroInspector;
