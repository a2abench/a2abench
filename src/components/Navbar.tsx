import { useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  Globe,
  Menu,
  Moon,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import {
  LOCALES,
  getLocaleMeta,
  getMessages,
  localizePath,
  type LocaleCode,
  type Messages,
} from "../i18n/locales";

export interface NavbarProps {
  locale: LocaleCode;
  currentPath: string;
  activeNav?: string;
  messages?: Messages;
  apiSlug?: string;
}

type NavKey =
  | "leaderboard"
  | "inspector"
  | "compare"
  | "payments"
  | "methodology"
  | "submit";

function inferActiveNav(currentPath: string): NavKey | "" {
  const clean = currentPath.replace(/\/+$/, "");
  if (clean === "" || clean === "/" || clean.startsWith("/agents/")) {
    return "leaderboard";
  }
  if (clean.startsWith("/inspector")) return "inspector";
  if (clean.startsWith("/compare")) return "compare";
  if (clean.startsWith("/payments")) return "payments";
  if (clean.startsWith("/methodology") || clean.startsWith("/reports")) {
    return "methodology";
  }
  if (clean.startsWith("/submit")) return "submit";
  return "";
}

function getDisplayNativeName(code: LocaleCode, nativeName: string): string {
  return code === "zh" ? "中文" : nativeName;
}

export default function Navbar({
  locale,
  currentPath,
  activeNav,
  messages,
  apiSlug,
}: NavbarProps) {
  const m = messages ?? getMessages(locale);
  const currentMeta = getLocaleMeta(locale);
  const resolvedActive = activeNav ?? inferActiveNav(currentPath);

  const [langOpen, setLangOpen] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const langContainerRef = useRef<HTMLDivElement>(null);

  const localizedCurrent = localizePath(locale, currentPath);
  const agentViewHref = `/agent?from=${encodeURIComponent(localizedCurrent)}${
    apiSlug ? `&slug=${encodeURIComponent(apiSlug)}` : ""
  }`;

  // EXACT cognitive decision order per UX/UED audit:
  // Leaderboard -> Inspector -> Compare -> A2A Payments -> Methodology -> Submit
  const navItems: ReadonlyArray<{ key: NavKey; label: string; href: string }> = [
    { key: "leaderboard", label: m.nav.leaderboard, href: localizePath(locale, "") },
    { key: "inspector", label: m.nav.inspector, href: localizePath(locale, "/inspector") },
    { key: "compare", label: m.nav.compare, href: localizePath(locale, "/compare") },
    { key: "payments", label: m.nav.payments, href: localizePath(locale, "/payments") },
    { key: "methodology", label: m.nav.methodology, href: localizePath(locale, "/methodology") },
    { key: "submit", label: m.nav.submit, href: localizePath(locale, "/submit") },
  ];

  useEffect(() => {
    const handlePointerDown = (event: MouseEvent) => {
      if (
        langContainerRef.current &&
        !langContainerRef.current.contains(event.target as Node)
      ) {
        setLangOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setLangOpen(false);
        setMobileOpen(false);
      }
    };
    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  const handleToggleTheme = () => {
    const root = document.documentElement;
    const willBeDark = !root.classList.contains("dark");
    root.classList.toggle("dark", willBeDark);
    try {
      localStorage.setItem("a2abench-theme", willBeDark ? "dark" : "light");
    } catch {
      // Ignore storage failures in restricted contexts
    }
  };

  const handleOpenApiDrawer = () => {
    setMobileOpen(false);
    window.dispatchEvent(
      new CustomEvent("a2abench:open-api-drawer", {
        detail: {
          slug: apiSlug,
          endpoint: apiSlug ? `/agents/${apiSlug}.md` : "/a2a/rpc",
        },
      })
    );
  };

  return (
    <header className="sticky top-0 z-40 h-16 bg-[var(--bg-surface)]/85 backdrop-blur-xl border-b border-[var(--border-hairline)]">
      <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3">
        {/* Left: Brand Mark (#FFD100 square + Ink Black A) */}
        <a
          href={localizePath(locale, "")}
          className="inline-flex items-center gap-2.5 shrink-0 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--brand-yellow)] rounded-lg"
        >
          <span
            className="w-7 h-7 rounded-[7px] bg-[var(--brand-yellow)] text-[var(--on-brand)] inline-flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            <svg className="w-4 h-4" viewBox="0 0 24 24" fill="none">
              <path
                d="M10.75 4.25h2.5l5.5 15.5h-2.75l-1.3-3.8H9.3l-1.3 3.8H5.25l5.5-15.5Zm3.3 9.45L12 7.65 9.95 13.7h4.1Z"
                fill="currentColor"
              />
            </svg>
          </span>
          <span className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
            {m.meta.siteName}
          </span>
        </a>

        {/* Center: Primary Decision-Flow Navigation */}
        <nav
          aria-label="Primary"
          className="hidden lg:flex items-center gap-0.5 h-full"
        >
          {navItems.map((item) => {
            const isActive = resolvedActive === item.key;
            return (
              <a
                key={item.key}
                href={item.href}
                aria-current={isActive ? "page" : undefined}
                className={`relative h-full inline-flex items-center px-3 text-[13.5px] whitespace-nowrap transition-colors ${
                  isActive
                    ? "font-medium text-[var(--text-primary)]"
                    : "font-normal text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                }`}
              >
                <span>{item.label}</span>
                {isActive && (
                  <span
                    className="absolute inset-x-3 bottom-0 h-[2px] rounded-full bg-[var(--brand-yellow)]"
                    aria-hidden="true"
                  />
                )}
              </a>
            );
          })}
        </nav>

        {/* Right: Segmented View Control, API Trigger, 8-Lang Popover, Theme Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Apple Native Segmented Control (Strictly Neutral Gray — NOT yellow) */}
          <div
            role="group"
            aria-label={`${m.nav.humanView} / ${m.nav.agentView}`}
            className="hidden sm:inline-flex items-center apple-segmented"
          >
            <span
              aria-current="true"
              className="px-2.5 py-1 rounded-[7px] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[12.5px] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)] leading-none select-none"
            >
              {m.nav.humanView}
            </span>
            <a
              href={agentViewHref}
              className="px-2.5 py-1 rounded-[7px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[12.5px] font-normal leading-none transition-colors"
            >
              {m.nav.agentView}
            </a>
          </div>

          {/* Crisp API Slide-Over Drawer Button */}
          <button
            type="button"
            onClick={handleOpenApiDrawer}
            aria-label={m.nav.apiDocs}
            title={m.nav.apiDocs}
            className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12.5px] font-medium text-[var(--text-body)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            <Terminal className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
            <span className="font-mono text-[11.5px] ltr-isolate">API</span>
          </button>

          {/* 2x4 Direct-Click 8-Language Popover (Zero Scrolling) */}
          <div className="relative" ref={langContainerRef}>
            <button
              type="button"
              onClick={() => setLangOpen((prev) => !prev)}
              aria-expanded={langOpen}
              aria-haspopup="menu"
              aria-label={m.nav.languageLabel}
              className="inline-flex items-center gap-1 h-8 px-2.5 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[12px] font-medium text-[var(--text-body)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
            >
              <Globe className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              <span className="ltr-isolate">{currentMeta.shortLabel}</span>
              <ChevronDown
                className={`w-3 h-3 text-[var(--text-tertiary)] transition-transform duration-150 ${
                  langOpen ? "rotate-180" : ""
                }`}
                aria-hidden="true"
              />
            </button>

            {langOpen && (
              <div
                role="menu"
                aria-label={m.nav.languageLabel}
                className="absolute end-0 top-full mt-2 w-[276px] p-2 rounded-2xl bg-[var(--bg-elevated)] border border-[var(--border-hairline)] shadow-[0_12px_36px_rgba(0,0,0,0.08)] dark:shadow-[0_16px_44px_rgba(0,0,0,0.5)] z-50"
              >
                <div className="grid grid-cols-2 gap-1">
                  {LOCALES.map((loc) => {
                    const isCurrent = loc.code === locale;
                    return (
                      <a
                        key={loc.code}
                        role="menuitem"
                        href={localizePath(loc.code, currentPath)}
                        hrefLang={loc.htmlLang}
                        dir={loc.dir}
                        onClick={() => setLangOpen(false)}
                        className={`flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl text-[13px] transition-colors ${
                          isCurrent
                            ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium"
                            : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] font-normal"
                        }`}
                      >
                        <span className="truncate">
                          {getDisplayNativeName(loc.code, loc.nativeName)}
                        </span>
                        <span className="inline-flex items-center gap-1.5 shrink-0">
                          {isCurrent && (
                            <span
                              className="w-1.5 h-1.5 rounded-full bg-[var(--brand-yellow)]"
                              aria-hidden="true"
                            />
                          )}
                          <span className="text-[10.5px] font-light text-[var(--text-tertiary)] ltr-isolate">
                            {loc.shortLabel}
                          </span>
                        </span>
                      </a>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Light / Dark Theme Toggle (CSS-switched icons for zero hydration mismatch) */}
          <button
            type="button"
            onClick={handleToggleTheme}
            aria-label={m.nav.toggleTheme}
            title={m.nav.toggleTheme}
            className="inline-flex items-center justify-center w-8 h-8 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:border-[var(--border-strong)] transition-colors cursor-pointer"
          >
            <Moon className="w-4 h-4 dark:hidden" aria-hidden="true" />
            <Sun className="w-4 h-4 hidden dark:block" aria-hidden="true" />
          </button>

          {/* Mobile Menu Trigger (< lg) */}
          <button
            type="button"
            onClick={() => setMobileOpen((prev) => !prev)}
            aria-expanded={mobileOpen}
            aria-label={mobileOpen ? "Close navigation menu" : "Open navigation menu"}
            className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded-[9px] border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-primary)] cursor-pointer"
          >
            {mobileOpen ? (
              <X className="w-4 h-4" aria-hidden="true" />
            ) : (
              <Menu className="w-4 h-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Responsive Mobile Navigation Drawer (< lg) */}
      {mobileOpen && (
        <div className="lg:hidden border-b border-[var(--border-hairline)] bg-[var(--bg-surface)] shadow-xl">
          <div className="max-w-7xl mx-auto px-4 py-4 space-y-4 text-start">
            <nav aria-label="Mobile navigation" className="space-y-1">
              {navItems.map((item) => {
                const isActive = resolvedActive === item.key;
                return (
                  <a
                    key={item.key}
                    href={item.href}
                    aria-current={isActive ? "page" : undefined}
                    onClick={() => setMobileOpen(false)}
                    className={`flex items-center justify-between px-3 py-2.5 rounded-xl text-[14.5px] transition-colors ${
                      isActive
                        ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-medium border-s-[3px] border-[var(--brand-yellow)]"
                        : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)] font-normal"
                    }`}
                  >
                    <span>{item.label}</span>
                  </a>
                );
              })}

              <div className="pt-2 mt-2 border-t border-[var(--border-hairline)] flex items-center gap-2">
                <a
                  href={localizePath(locale, "/api-docs")}
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center px-3 py-2 rounded-xl text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  {m.nav.apiDocs}
                </a>
                <a
                  href={localizePath(locale, "/license")}
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center px-3 py-2 rounded-xl text-[13px] text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)] hover:text-[var(--text-primary)]"
                >
                  {m.nav.license}
                </a>
              </div>
            </nav>

            {/* Mobile View Mode & API Action */}
            <div className="pt-3 border-t border-[var(--border-hairline)] flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center apple-segmented">
                <span className="px-3 py-1.5 rounded-[7px] bg-[var(--bg-surface)] text-[var(--text-primary)] text-[12.5px] font-medium shadow-xs">
                  {m.nav.humanView}
                </span>
                <a
                  href={agentViewHref}
                  className="px-3 py-1.5 rounded-[7px] text-[var(--text-secondary)] hover:text-[var(--text-primary)] text-[12.5px] font-normal"
                >
                  {m.nav.agentView}
                </a>
              </div>

              <button
                type="button"
                onClick={handleOpenApiDrawer}
                className="btn-subtle inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-[12.5px] cursor-pointer"
              >
                <Terminal className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{m.nav.apiDocs}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
