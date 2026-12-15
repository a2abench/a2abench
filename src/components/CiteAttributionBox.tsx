import { useMemo, useState } from "react";
import { Check, ChevronDown, Copy } from "lucide-react";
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

const MORE_LABEL: Record<LocaleCode, { more: string; less: string }> = {
  en: { more: "Formats", less: "Hide" },
  de: { more: "Formate", less: "Ausblenden" },
  fr: { more: "Formats", less: "Masquer" },
  ja: { more: "引用形式", less: "閉じる" },
  ko: { more: "인용 형식", less: "접기" },
  zh: { more: "更多格式", less: "收起" },
  pt: { more: "Formatos", less: "Ocultar" },
  ar: { more: "صيغ الاقتباس", less: "إخفاء" },
};

export default function CiteAttributionBox({
  locale = DEFAULT_LOCALE,
  title,
  url,
  date = "2026-12-10",
  slug,
  messages,
}: CiteAttributionBoxProps) {
  const m = messages ?? getMessages(locale);
  const [expanded, setExpanded] = useState(false);
  const [activeTab, setActiveTab] = useState<CitationTab>("markdown");
  const [copied, setCopied] = useState(false);

  const citations = useMemo(
    () => buildHumanCitations({ title, url, date, slug: slug ?? "" }),
    [title, url, date, slug]
  );

  const tabs: ReadonlyArray<{ id: CitationTab; label: string; value: string }> = [
    { id: "markdown", label: m.cite.tabMarkdown, value: citations.markdown },
    { id: "bibtex", label: m.cite.tabBibtex, value: citations.bibtex },
    { id: "plain", label: m.cite.tabPlain, value: citations.plain },
    ...(slug && url.includes("/agents/") ? [{ id: "badge" as const, label: m.cite.tabBadge, value: citations.badgeMarkdown }] : []),
    { id: "aiHeader", label: m.cite.tabAiHeader, value: citations.aiHeader },
  ];

  const currentTab = tabs.find((t) => t.id === activeTab) ?? tabs[0];
  const toggleText = MORE_LABEL[locale] ?? MORE_LABEL.en;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(currentTab.value);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = currentTab.value;
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      document.execCommand("copy");
      document.body.removeChild(textarea);
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  return (
    <section
      aria-label={m.cite.title}
      className="border-t border-[var(--border-hairline)] pt-5 text-start"
    >
      {/* Calm single-line summary bar (zero heavy box noise by default) */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[13px] text-[var(--text-secondary)]">
          <span className="font-mono text-[11.5px] text-[var(--text-tertiary)] ltr-isolate">
            CC BY 4.0 · TDM=1
          </span>
          <span className="text-[var(--border-strong)]" aria-hidden="true">
            ·
          </span>
          <span>{m.cite.title}</span>
          <a
            href={localizePath(locale, "/license")}
            className="text-[var(--text-tertiary)] hover:text-[var(--text-primary)] underline-offset-4 hover:underline transition-colors"
          >
            {m.footer.licenseLink}
          </a>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12.5px] font-medium text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            {copied ? (
              <Check className="w-3.5 h-3.5 text-[var(--status-pass)]" aria-hidden="true" />
            ) : (
              <Copy className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
            )}
            <span>{copied ? m.cite.copiedBtn : m.cite.copyBtn}</span>
          </button>

          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[12.5px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer"
          >
            <span>{expanded ? toggleText.less : toggleText.more}</span>
            <ChevronDown
              className={`w-3.5 h-3.5 transition-transform duration-150 ${expanded ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>
        </div>
      </div>

      {/* Expandable Citation Details (only when requested) */}
      {expanded && (
        <div className="mt-4 pt-4 border-t border-[var(--border-hairline)] space-y-3">
          <p className="text-[13px] text-[var(--text-secondary)] leading-[1.65]">
            {m.cite.subtitle}
          </p>

          <div role="tablist" aria-label={m.cite.title} className="flex flex-wrap items-center gap-1.5">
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
                  className={`facet-chip cursor-pointer ${isSelected ? "facet-chip-active" : ""}`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <pre
            dir="ltr"
            className="ltr-isolate font-mono text-[12.5px] leading-[1.68] text-[var(--text-primary)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-xl p-3.5 overflow-x-auto whitespace-pre-wrap break-words"
          >
            <code>{currentTab.value}</code>
          </pre>

          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[var(--text-tertiary)]">
            <a
              href={`${SITE_URL}/.well-known/tdmrep.json`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono hover:text-[var(--text-primary)] transition-colors ltr-isolate"
            >
              /.well-known/tdmrep.json
            </a>
            <span>·</span>
            <a
              href={`${SITE_URL}/tdm-policy.json`}
              target="_blank"
              rel="noopener noreferrer"
              className="font-mono hover:text-[var(--text-primary)] transition-colors ltr-isolate"
            >
              /tdm-policy.json
            </a>
          </div>
        </div>
      )}
    </section>
  );
}
