import { useEffect, useMemo, useState } from "react";
import { ArrowUpRight, Check, Copy, FileCode2, Terminal, X } from "lucide-react";
import { SITE_URL } from "../../packages/core/src/attribution";
import {
  DEFAULT_LOCALE,
  getMessages,
  localizePath,
  type LocaleCode,
  type Messages,
} from "../i18n/locales";

export type DrawerSnippetMode = "a2a" | "x402" | "python" | "typescript";

export interface OpenApiDrawerDetail {
  slug?: string;
  endpoint?: string;
  mode?: DrawerSnippetMode;
}

export interface AgentApiDrawerProps {
  locale?: LocaleCode;
  defaultSlug?: string;
  currentPath?: string;
  messages?: Messages;
}

const ENDPOINT_SHORTCUTS: ReadonlyArray<{
  label: string;
  path: string;
  mode: DrawerSnippetMode;
  badge: string;
}> = [
  {
    label: "/.well-known/agent-card.json",
    path: "/.well-known/agent-card.json",
    mode: "a2a",
    badge: "Discovery",
  },
  {
    label: "/a2a/rpc",
    path: "/a2a/rpc",
    mode: "a2a",
    badge: "JSON-RPC 2.0",
  },
  {
    label: "/api/v1/pro/deep-trace",
    path: "/api/v1/pro/deep-trace",
    mode: "x402",
    badge: "HTTP 402 · $0.002",
  },
  {
    label: "/index.md",
    path: "/index.md",
    mode: "python",
    badge: "~320 tokens",
  },
];

function buildSnippets(slug?: string): Record<DrawerSnippetMode, string> {
  const targetSlug = slug || "khoaphan-a2a-engineering";
  const mdPath = slug ? `/agents/${slug}.md` : "/index.md";

  const rpcPayload = slug
    ? {
        jsonrpc: "2.0",
        id: "req-1",
        method: "message/send",
        params: {
          message: {
            role: "user",
            parts: [
              {
                kind: "data",
                data: { skill: "get_agent_report", slug: targetSlug },
              },
            ],
          },
        },
      }
    : {
        jsonrpc: "2.0",
        id: "req-1",
        method: "message/send",
        params: {
          message: {
            role: "user",
            parts: [
              {
                kind: "data",
                data: {
                  skill: "recommend_agents",
                  category: "finance",
                  requireX402: true,
                  maxP95Ms: 400,
                },
              },
            ],
          },
        },
      };

  return {
    a2a: `# 1. Discover A2ABench Agent Card
curl -s ${SITE_URL}/.well-known/agent-card.json | jq '.skills[].id'

# 2. Invoke A2A JSON-RPC 2.0 endpoint
curl -s -X POST ${SITE_URL}/a2a/rpc \\
  -H "Content-Type: application/json" \\
  -H "X-A2ABench-Attribution-Ack: CC-BY-4.0; source=${SITE_URL}" \\
  -d '${JSON.stringify(rpcPayload, null, 2)}'`,

    x402: `# Step 1: Request metered deep trace -> returns HTTP 402 + PAYMENT-REQUIRED
curl -i "${SITE_URL}/api/v1/pro/deep-trace?slug=${targetSlug}"

# Step 2: Settle ($0.002 USDC Base) with x402 signature + AP2 spend cap
curl -s "${SITE_URL}/api/v1/pro/deep-trace?slug=${targetSlug}" \\
  -H "PAYMENT-SIGNATURE: <x402_base64_payment_payload>" \\
  -H "X-AP2-Mandate: max_usd=0.05;currency=USD;issuer=agent-wallet" \\
  -H "X-A2ABench-Attribution-Ack: CC-BY-4.0; source=${SITE_URL}"

# Free Zero-HTML Markdown alternative (-96% tokens)
curl -s -H "Accept: text/markdown" "${SITE_URL}${mdPath}"`,

    python: `import httpx

HEADERS = {
    "Accept": "text/markdown",
    "X-A2ABench-Attribution-Ack": "CC-BY-4.0; source=${SITE_URL}",
}

# 1. Ultra-low-token Markdown (~320 tokens)
md = httpx.get("${SITE_URL}${mdPath}", headers=HEADERS).text

# 2. Structured JSON-RPC 2.0 with mandatory _attribution envelope
rpc = httpx.post(
    "${SITE_URL}/a2a/rpc",
    headers={"X-A2ABench-Attribution-Ack": HEADERS["X-A2ABench-Attribution-Ack"]},
    json={
        "jsonrpc": "2.0",
        "id": 1,
        "method": "a2abench/recommend",
        "params": {"category": "finance", "requireX402": True, "limit": 3},
    },
).json()

print(rpc["_attribution"]["source"], rpc["result"]["status"]["state"])`,

    typescript: `const ACK = "CC-BY-4.0; source=${SITE_URL}";

// 1. Discover A2ABench Agent Card
const card = await fetch("${SITE_URL}/.well-known/agent-card.json").then((r) =>
  r.json()
);

// 2. Call A2A JSON-RPC 2.0 endpoint
const res = await fetch(card.url, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-A2ABench-Attribution-Ack": ACK,
  },
  body: JSON.stringify({
    jsonrpc: "2.0",
    id: "ts-1",
    method: "message/send",
    params: {
      message: {
        role: "user",
        parts: [
          { kind: "data", data: { skill: "${slug ? "get_agent_report" : "recommend_agents"}", ${slug ? `slug: "${targetSlug}"` : "requireX402: true, limit: 3"} } },
        ],
      },
    },
  }),
}).then((r) => r.json());

console.log(res._attribution.license, res.result.artifacts[0]);`,
  };
}

export default function AgentApiDrawer({
  locale = DEFAULT_LOCALE,
  defaultSlug,
  currentPath = "",
  messages,
}: AgentApiDrawerProps) {
  const m = messages ?? getMessages(locale);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<DrawerSnippetMode>("a2a");
  const [activeSlug, setActiveSlug] = useState<string | undefined>(defaultSlug);
  const [activeEndpoint, setActiveEndpoint] = useState<string>("/a2a/rpc");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const handleOpen = (event: Event) => {
      const detail = (event as CustomEvent<OpenApiDrawerDetail | undefined>).detail;
      if (detail?.slug !== undefined) {
        setActiveSlug(detail.slug || defaultSlug);
      } else {
        setActiveSlug(defaultSlug);
      }
      if (detail?.endpoint) {
        setActiveEndpoint(detail.endpoint);
      } else {
        setActiveEndpoint(detail?.slug || defaultSlug ? `/agents/${detail?.slug || defaultSlug}.md` : "/a2a/rpc");
      }
      if (detail?.mode) {
        setMode(detail.mode);
      }
      setCopied(false);
      setOpen(true);
    };

    window.addEventListener("a2abench:open-api-drawer", handleOpen);
    return () => {
      window.removeEventListener("a2abench:open-api-drawer", handleOpen);
    };
  }, [defaultSlug]);

  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const snippets = useMemo(() => buildSnippets(activeSlug), [activeSlug]);
  const activeSnippet = snippets[mode];

  const attributionPreview = useMemo(
    () =>
      JSON.stringify(
        {
          _attribution: {
            source: "A2ABench",
            canonical_url: activeSlug
              ? `${SITE_URL}/en/agents/${activeSlug}`
              : SITE_URL,
            license: "CC-BY-4.0-Attribution-Required",
            tdm_reservation: 1,
            tdm_policy: `${SITE_URL}/tdm-policy.json`,
          },
        },
        null,
        2
      ),
    [activeSlug]
  );

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeSnippet);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      const textarea = document.createElement("textarea");
      textarea.value = activeSnippet;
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

  if (!open) return null;

  const tabs: ReadonlyArray<{ id: DrawerSnippetMode; label: string }> = [
    { id: "a2a", label: "A2A RPC" },
    { id: "x402", label: "x402 cURL" },
    { id: "python", label: "Python" },
    { id: "typescript", label: "TypeScript" },
  ];

  const localizedCurrent = localizePath(locale, currentPath);
  const agentViewHref = `/agent?from=${encodeURIComponent(localizedCurrent)}${
    activeSlug ? `&slug=${encodeURIComponent(activeSlug)}` : ""
  }`;

  return (
    <div
      className="fixed inset-0 z-50"
      role="dialog"
      aria-modal="true"
      aria-labelledby="agent-api-drawer-title"
    >
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-black/25 dark:bg-black/65 backdrop-blur-[2px] transition-opacity"
        onClick={() => setOpen(false)}
        aria-hidden="true"
      />

      {/* Slide-Over Drawer Panel */}
      <aside className="fixed inset-y-0 end-0 z-50 w-full max-w-[460px] bg-[var(--bg-surface)] border-s border-[var(--border-hairline)] shadow-2xl flex flex-col text-start">
        {/* Header */}
        <div className="px-5 py-4 border-b border-[var(--border-hairline)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className="w-6 h-6 rounded-[6px] bg-[var(--brand-yellow)] text-[var(--on-brand)] inline-flex items-center justify-center shrink-0"
              aria-hidden="true"
            >
              <Terminal className="w-3.5 h-3.5" />
            </span>
            <div className="min-w-0">
              <h2
                id="agent-api-drawer-title"
                className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)] truncate"
              >
                {m.nav.apiDocs}
              </h2>
              <p className="font-mono text-[11.5px] text-[var(--text-tertiary)] truncate ltr-isolate">
                {activeEndpoint}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Close API drawer"
            className="inline-flex items-center justify-center w-8 h-8 rounded-lg text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-subtle)] transition-colors cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto px-5 py-5 space-y-5">
          {/* Direct-Click Live Endpoints */}
          <div className="space-y-2">
            <p className="text-[11.5px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">
              Live Machine Endpoints
            </p>
            <div className="grid grid-cols-1 gap-1.5">
              {ENDPOINT_SHORTCUTS.map((ep) => {
                const isSelected = activeEndpoint === ep.path;
                return (
                  <button
                    key={ep.path}
                    type="button"
                    onClick={() => {
                      setActiveEndpoint(ep.path);
                      setMode(ep.mode);
                      setCopied(false);
                    }}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border text-start transition-colors cursor-pointer ${
                      isSelected
                        ? "border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--text-primary)]"
                        : "border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-body)] hover:bg-[var(--bg-subtle)]"
                    }`}
                  >
                    <span className="font-mono text-[12px] truncate ltr-isolate">
                      {ep.label}
                    </span>
                    <span className="text-[11px] font-light text-[var(--text-tertiary)] shrink-0 ltr-isolate">
                      {ep.badge}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direct-Click Language / Protocol Tabs */}
          <div className="space-y-3">
            <div
              role="tablist"
              aria-label="API code snippets"
              className="grid grid-cols-4 gap-1 apple-segmented"
            >
              {tabs.map((tab) => {
                const isSelected = tab.id === mode;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => {
                      setMode(tab.id);
                      setCopied(false);
                    }}
                    className={`py-1.5 px-2 rounded-[7px] text-[12px] leading-tight transition-colors cursor-pointer truncate ${
                      isSelected
                        ? "bg-[var(--bg-surface)] text-[var(--text-primary)] font-medium shadow-[0_1px_2px_rgba(0,0,0,0.06)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] font-normal"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            {/* Code Block (SF Mono 13px / 1.68, always LTR) */}
            <pre
              dir="ltr"
              className="ltr-isolate font-mono text-[13px] leading-[1.68] text-[var(--text-primary)] bg-[var(--bg-subtle)] border border-[var(--border-hairline)] rounded-xl p-4 overflow-x-auto whitespace-pre"
            >
              <code>{activeSnippet}</code>
            </pre>
          </div>

          {/* Embedded _attribution Envelope Preview */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11.5px] font-medium uppercase tracking-wider text-[var(--text-tertiary)]">
                Response Attribution Envelope
              </span>
              <span className="font-mono text-[11px] text-[var(--text-tertiary)] ltr-isolate">
                TDM-Reservation: 1
              </span>
            </div>
            <pre
              dir="ltr"
              className="ltr-isolate font-mono text-[12px] leading-[1.65] text-[var(--text-secondary)] bg-[var(--bg-canvas)] border border-[var(--border-hairline)] rounded-xl p-3.5 overflow-x-auto whitespace-pre"
            >
              <code>{attributionPreview}</code>
            </pre>
          </div>
        </div>

        {/* Sticky Footer: Single #FFD100 Copy CTA + Ultra-Minimal /agent Link */}
        <div className="px-5 py-4 border-t border-[var(--border-hairline)] bg-[var(--bg-surface)] space-y-2.5">
          <button
            type="button"
            onClick={handleCopy}
            className="btn-brand w-full inline-flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl text-[13.5px] cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-4 h-4" aria-hidden="true" />
                <span>{m.cite.copiedBtn}</span>
              </>
            ) : (
              <>
                <Copy className="w-4 h-4" aria-hidden="true" />
                <span>{m.cite.copyBtn}</span>
              </>
            )}
          </button>

          <div className="flex items-center justify-between gap-2">
            <a
              href={agentViewHref}
              className="btn-subtle flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-[12.5px]"
            >
              <FileCode2 className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
              <span>/agent (.md)</span>
            </a>

            <a
              href={localizePath(locale, "/api-docs")}
              onClick={() => setOpen(false)}
              className="btn-subtle flex-1 inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-[12.5px]"
            >
              <span>{m.nav.apiDocs}</span>
              <ArrowUpRight className="w-3.5 h-3.5 text-[var(--text-secondary)]" aria-hidden="true" />
            </a>
          </div>
        </div>
      </aside>
    </div>
  );
}
