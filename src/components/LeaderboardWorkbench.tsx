import { useEffect, useState } from "react";
import { ChevronUp } from "lucide-react";
import EmailOtpAuthModal, { type VerifiedAuthUser } from "./EmailOtpAuthModal";
import type { LocaleCode, Messages } from "../i18n/locales";
import type { A2AAgentRecord } from "../../packages/core/src/types";
import { isSelfHostedAgent } from "../../packages/core/src/scoring";
import Catalog from "./Catalog";

export interface LeaderboardWorkbenchProps {
  locale: LocaleCode;
  messages: Messages;
  agents: A2AAgentRecord[];
}

export function LeaderboardWorkbench({ locale, messages, agents }: LeaderboardWorkbenchProps) {
  const [liveAgents, setLiveAgents] = useState(agents);
  const [authUser, setAuthUser] = useState<VerifiedAuthUser | null>(null);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string>("");
  const [voteCounts, setVoteCounts] = useState<Record<string, number>>({});
  const [userVotes, setUserVotes] = useState<Set<string>>(new Set());
  const [votingSlug, setVotingSlug] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState<boolean>(false);
  const [pendingVoteTarget, setPendingVoteTarget] = useState<{ slug: string; name: string } | null>(null);

  // Quiet client-side live hydration from Cloudflare Worker + D1 APIs
  useEffect(() => {
    let cancelled = false;

    const hydrateLive = async (): Promise<void> => {
      const [leaderboardResult, authResult, votesResult] = await Promise.allSettled([
        fetch("/api/v1/leaderboard.json", {
          headers: { Accept: "application/json" },
        }),
        fetch("/api/v1/auth/me", {
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        }),
        fetch("/api/v1/votes/summary", {
          credentials: "same-origin",
          headers: { Accept: "application/json" },
        }),
      ]);

      if (cancelled) return;

      if (leaderboardResult.status === "fulfilled") {
        try {
          const res = leaderboardResult.value;
          const ct = res.headers.get("content-type") ?? "";
          if (res.ok && ct.includes("application/json")) {
            const payload = (await res.json()) as { agents?: unknown };
            if (Array.isArray(payload.agents) && payload.agents.length > 0) {
              const validAgents = payload.agents.filter(
                (item): item is A2AAgentRecord =>
                  Boolean(
                    item &&
                      typeof item === "object" &&
                      typeof (item as A2AAgentRecord).slug === "string" &&
                      (item as A2AAgentRecord).scores &&
                      (item as A2AAgentRecord).payment
                  )
              );
              if (!cancelled && validAgents.length > 0) {
                setLiveAgents(validAgents.filter(a => !isSelfHostedAgent(a)));
              }
            }
          }
        } catch {
          // Fallback gracefully to SSR agents prop
        }
      }

      if (authResult.status === "fulfilled") {
        try {
          const res = authResult.value;
          if (res.ok && (res.headers.get("content-type") ?? "").includes("application/json")) {
            const payload = (await res.json()) as {
              authenticated?: boolean;
              user?: VerifiedAuthUser | null;
              turnstileSiteKey?: string;
            };
            if (!cancelled) {
              if (payload.authenticated && payload.user) {
                setAuthUser(payload.user);
              }
              if (payload.turnstileSiteKey) {
                setTurnstileSiteKey(payload.turnstileSiteKey);
              }
            }
          }
        } catch {
          // ignore
        }
      }

      if (votesResult.status === "fulfilled") {
        try {
          const res = votesResult.value;
          if (res.ok && (res.headers.get("content-type") ?? "").includes("application/json")) {
            const payload = (await res.json()) as {
              ok?: boolean;
              counts?: Record<string, number>;
              userVotes?: string[];
            };
            if (!cancelled && payload.ok) {
              if (payload.counts) setVoteCounts(payload.counts);
              if (Array.isArray(payload.userVotes)) {
                setUserVotes(new Set(payload.userVotes));
              }
            }
          }
        } catch {
          // ignore
        }
      }
    };

    void hydrateLive();
    return () => {
      cancelled = true;
    };
  }, []);

  const submitVoteToggle = async (slug: string, name: string, assumeAuthed = false): Promise<void> => {
    if (!assumeAuthed && !authUser) {
      setPendingVoteTarget({ slug, name });
      setAuthModalOpen(true);
      return;
    }
    if (votingSlug === slug) return;
    setVotingSlug(slug);
    try {
      const res = await fetch(`/api/v1/agents/${encodeURIComponent(slug)}/vote`, {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (res.status === 401) {
        setAuthUser(null);
        setPendingVoteTarget({ slug, name });
        setAuthModalOpen(true);
        return;
      }
      const data = (await res.json()) as {
        ok?: boolean;
        voted?: boolean;
        verifiedVotes?: number;
      };
      if (res.ok && data.ok) {
        if (typeof data.verifiedVotes === "number") {
          setVoteCounts((prev) => ({ ...prev, [slug]: data.verifiedVotes! }));
        }
        setUserVotes((prev) => {
          const next = new Set(prev);
          if (data.voted) next.add(slug);
          else next.delete(slug);
          return next;
        });
      }
    } catch {
      // non-fatal
    } finally {
      setVotingSlug(null);
    }
  };

  const handleLogout = async (): Promise<void> => {
    try {
      await fetch("/api/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
      });
    } catch {
      // ignore
    }
    setAuthUser(null);
    setUserVotes(new Set());
  };

  const b = messages.bench;
  return <>
    <Catalog locale={locale} protocol="a2a" projects={liveAgents}
      account={authUser && <button className="bench-link" onClick={handleLogout}>{b.signOut}</button>}
      vote={agent => <button type="button" className="btn-subtle rounded-lg px-2.5 py-1 inline-flex items-center gap-1 cursor-pointer"
        disabled={votingSlug === agent.slug} aria-pressed={userVotes.has(agent.slug)}
        title={b.votesTooltip} onClick={() => void submitVoteToggle(agent.slug, agent.name)}>
        <ChevronUp size={15}/>{b.votes} · {voteCounts[agent.slug] ?? agent.verifiedVotes ?? 0}
      </button>}/>
    <EmailOtpAuthModal open={authModalOpen} locale={locale} turnstileSiteKey={turnstileSiteKey}
      pendingAgentName={pendingVoteTarget?.name ?? null}
      onClose={() => { setAuthModalOpen(false); setPendingVoteTarget(null); }}
      onAuthenticated={user => {
        setAuthUser(user);
        const target = pendingVoteTarget;
        setPendingVoteTarget(null);
        if (target) void submitVoteToggle(target.slug, target.name, true);
      }}/>
  </>;
}
export default LeaderboardWorkbench;
