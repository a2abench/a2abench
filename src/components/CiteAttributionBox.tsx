import { useMemo, useState } from "react";
import { Check, Copy, Quote } from "lucide-react";
import { SITE_URL, buildHumanCitations } from "../../packages/core/src/attribution";
import {
  DEFAULT_LOCALE,
  getMessages,
  localizePath,
  type LocaleCode,
  type Messages,
} from "../i18n/locales";

export interface CiteAttributionBoxProps {
  locale?: LocaleCode;
  title: string;
  url: string;
  date?: string;
  slug?: string;
  messages?: Messages;
}

type CitationTab = "markdown" | "bibtex" | "plain" | "badge" | "aiHeader";

export default function CiteAttributionBox({
  locale = DEFAULT_LOCALE,
  title,
  url,
  date = "2026-12-07",
  slug = "leaderboard",
  messages,
}: CiteAttributionBoxProps) {
  const m = messages ?? getMessages(locale);
  const [activeTab, setActiveTab] = useState<CitationTab>("markdown");
  const [copied, setCopied] = useState(false);

  const citations = useMemo(
    () => buildHumanCitations({ title, url, date, slug }),
    [title, url, date, slug]
  );

  const tabs: ReadonlyArray<{ id: CitationTab; label: string; value: string }> = [
    { id: "markdown", label: m.cite.tabMarkdown, value: citations.markdown },
    { id: "bibtex", label: m.cite.tabBibtex, value: citations.bibtex },
    { id: "plain", label: m.cite.tabPlain, value: citations.plain },
    { id: "badge", label: m.cite.tabBadge, value: citations.badgeMarkdown },
    { id: "aiHeader", label: m.cite.tabAiHeader, value: citations.aiHeader },
  ];

  const currentTab = tabs.find((t) => t.id === activeTab) ?? tabs[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentTab.value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard fallback for non-secure contexts
      const textarea = document.createElement("textarea");
      textarea.value = currentTab.value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <section
      aria-label={m.cite.title}
      className="p-6 rounded-2xl border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-start"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Quote
              className="w-4 h-4 text-[var(--text-tertiary)] shrink-0"
              aria-hidden="true"
            />
            <h3 className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
              {m.cite.title}
            </h3>
          </div>
          <p className="text-[13.5px] font-normal text-[var(--text-secondary)] leading-[1.65]">
            {m.cite.subtitle}
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 self-start px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] border border-[var(--border-hairline)] text-[11.5px] font-mono text-[var(--text-secondary)] shrink-0 ltr-isolate">
          CC BY 4.0
          <span className="font-extralight text-[var(--text-tertiary)]" aria-hidden="true">
            ·
          </span>
          TDM=1
        </span>
      </div>

      {/* Direct-Click Tabs (Zero Dropdowns) */}
      <div
        role="tablist"
        aria-label={m.cite.title}
        className="mt-5 flex flex-wrap items-center gap-1.5"
      >
        {tabs.map((tab) => {
          const isSelected = tab.id === activeTab;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => {
                setActiveTab(tab.id);
                setCopied(false);
              }}
              className={`facet-chip cursor-pointer ${
                isSelected ? "facet-chip-active" : ""
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Copyable Monospace Output (Always LTR for code/headers) */}
      <div className="mt-4 relative">
        <pre
          dir="ltr"
          className="ltr-isolate font-mono text-[13px] leading-[1.68] text-[var(--text-primary)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-xl p-4 overflow-x-auto whitespace-pre-wrap break-words"
        >
          <code>{currentTab.value}</code>
        </pre>
      </div>

      {/* Footer Metadata & One-Click Copy */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-[var(--text-secondary)]">
          <a
            href={localizePath(locale, "/license")}
            className="hover:text-[var(--text-primary)] underline decoration-[var(--border-strong)] underline-offset-4 transition-colors"
          >
            {m.footer.licenseLink}
          </a>
          {activeTab === "badge" && (
            <>
              <span className="font-extralight text-[var(--text-tertiary)]" aria-hidden="true">
                /
              </span>
              <a
                href={`${SITE_URL}/badge/${slug}.svg`}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono text-[12px] text-[var(--text-tertiary)] hover:text-[var(--text-primary)] transition-colors ltr-isolate"
              >
                /badge/{slug}.svg
              </a>
            </>
          )}
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="btn-subtle inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-[13px] cursor-pointer"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[var(--pass-fg)]" aria-hidden="true" />
              <span className="text-[var(--pass-fg)]">{m.cite.copiedBtn}</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              <span>{m.cite.copyBtn}</span>
            </>
          )}
        </button>
      </div>
    </section>
  );
}
