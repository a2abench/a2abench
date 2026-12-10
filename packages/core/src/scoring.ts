import type { A2AAgentRecord, Grade, RubricScores } from "./types.ts";

export const RUBRIC_VERSION = "1.1";

export const RUBRIC_WEIGHTS: Record<keyof RubricScores, number> = {
  protocol: 0.2,
  utility: 0.2,
  latency: 0.15,
  reliability: 0.15,
  security: 0.15,
  payment: 0.15,
};

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value * 10) / 10));
}

export function computeCompositeScore(scores: RubricScores): number {
  const weighted =
    clampScore(scores.protocol) * RUBRIC_WEIGHTS.protocol +
    clampScore(scores.utility) * RUBRIC_WEIGHTS.utility +
    clampScore(scores.latency) * RUBRIC_WEIGHTS.latency +
    clampScore(scores.reliability) * RUBRIC_WEIGHTS.reliability +
    clampScore(scores.security) * RUBRIC_WEIGHTS.security +
    clampScore(scores.payment) * RUBRIC_WEIGHTS.payment;
  return Math.round(weighted * 10) / 10;
}

const GRADE_ORDER: readonly Grade[] = ["A+", "A", "B+", "B", "C", "D", "F"] as const;

function capGrade(grade: Grade, maxAllowed: Grade): Grade {
  const curIdx = GRADE_ORDER.indexOf(grade);
  const maxIdx = GRADE_ORDER.indexOf(maxAllowed);
  if (curIdx === -1 || maxIdx === -1) return grade;
  return curIdx < maxIdx ? maxAllowed : grade;
}

export function isSelfHostedAgent(
  agent: Pick<A2AAgentRecord, "slug" | "cardUrl" | "selfHosted">
): boolean {
  if (agent.selfHosted === true) return true;
  if (agent.slug === "a2abench-live-evaluator") return true;
  const lowerUrl = (agent.cardUrl || "").toLowerCase();
  return lowerUrl.startsWith("https://a2abench.com/") || lowerUrl.startsWith("https://www.a2abench.com/");
}

export function scoreToGrade(
  score: number,
  constraints?: { p95Ms?: number; uptime30d?: number }
): Grade {
  const s = clampScore(score);
  let grade: Grade;
  if (s >= 94) grade = "A+";
  else if (s >= 89) grade = "A";
  else if (s >= 84) grade = "B+";
  else if (s >= 77) grade = "B";
  else if (s >= 68) grade = "C";
  else if (s >= 55) grade = "D";
  else grade = "F";

  if (constraints) {
    if (typeof constraints.p95Ms === "number" && Number.isFinite(constraints.p95Ms)) {
      if (constraints.p95Ms > 1500) {
        grade = capGrade(grade, "B+");
      } else if (constraints.p95Ms > 1000) {
        grade = capGrade(grade, "A");
      }
    }
    if (typeof constraints.uptime30d === "number" && Number.isFinite(constraints.uptime30d)) {
      if (constraints.uptime30d < 85) {
        grade = capGrade(grade, "C");
      } else if (constraints.uptime30d < 95) {
        grade = capGrade(grade, "B+");
      }
    }
  }

  return grade;
}

export function latencyToScore(p95Ms: number): number {
  if (!Number.isFinite(p95Ms) || p95Ms <= 0) return 0;
  if (p95Ms <= 200) return 99;
  if (p95Ms <= 350) return 93;
  if (p95Ms <= 550) return 85;
  if (p95Ms <= 800) return 76;
  if (p95Ms <= 1100) return 64;
  if (p95Ms <= 1500) return 50;
  if (p95Ms <= 2200) return 36;
  return 22;
}

export function sortAgents(
  agents: A2AAgentRecord[],
  sortBy: "score" | "latency" | "uptime" | "payment" | "protocol" | "security" = "score",
  direction: "asc" | "desc" = "desc"
): A2AAgentRecord[] {
  const factor = direction === "asc" ? 1 : -1;
  return [...agents].sort((a, b) => {
    let diff = 0;
    switch (sortBy) {
      case "latency":
        diff = a.p95Ms - b.p95Ms;
        break;
      case "uptime":
        diff = a.uptime30d - b.uptime30d;
        break;
      case "payment":
        diff = a.scores.payment - b.scores.payment;
        break;
      case "protocol":
        diff = a.scores.protocol - b.scores.protocol;
        break;
      case "security":
        diff = a.scores.security - b.scores.security;
        break;
      case "score":
      default:
        diff = a.compositeScore - b.compositeScore;
        break;
    }
    if (diff === 0) {
      return a.slug.localeCompare(b.slug);
    }
    return diff * factor;
  });
}

export function recommendAgents(
  agents: A2AAgentRecord[],
  criteria: {
    category?: string;
    region?: string;
    language?: string;
    skill?: string;
    minScore?: number;
    maxP95Ms?: number;
    requireX402?: boolean;
    requireAP2?: boolean;
    requireStreaming?: boolean;
    includeSelfHosted?: boolean;
    limit?: number;
  }
): Array<{ agent: A2AAgentRecord; matchScore: number; reasons: string[] }> {
  const limit = Math.max(1, Math.min(20, criteria.limit ?? 5));
  const skillQuery = criteria.skill?.trim().toLowerCase();
  const categoryQuery = criteria.category?.trim().toLowerCase();
  const regionQuery = criteria.region?.trim().toLowerCase();
  const languageQuery = criteria.language?.trim().toLowerCase();

  const scored = agents
    .filter((agent) => {
      if (!criteria.includeSelfHosted && isSelfHostedAgent(agent)) {
        return false;
      }
      if (categoryQuery && categoryQuery !== "all" && agent.category !== categoryQuery) {
        return false;
      }
      if (regionQuery && regionQuery !== "all") {
        const agentRegion = (agent.region ?? "global").toLowerCase();
        if (agentRegion !== regionQuery && agentRegion !== "global") {
          return false;
        }
      }
      if (languageQuery && languageQuery !== "all") {
        const langs = (agent.languages && agent.languages.length > 0 ? agent.languages : ["en"]).map(
          (l) => l.toLowerCase()
        );
        if (!langs.includes(languageQuery)) {
          return false;
        }
      }
      if (typeof criteria.minScore === "number" && agent.compositeScore < criteria.minScore) {
        return false;
      }
      if (typeof criteria.maxP95Ms === "number" && agent.p95Ms > criteria.maxP95Ms) {
        return false;
      }
      if (criteria.requireX402 && !agent.payment.supportsX402) {
        return false;
      }
      if (criteria.requireAP2 && !agent.payment.supportsAP2) {
        return false;
      }
      if (criteria.requireStreaming && !agent.supportsStreaming) {
        return false;
      }
      return true;
    })
    .map((agent) => {
      let bonus = 0;
      const reasons: string[] = [];

      if (agent.verificationTier === "L2") {
        bonus += 4;
        reasons.push("L2 benchmark verified");
      } else if (agent.verificationTier === "L1") {
        bonus += 2;
        reasons.push("L1 live spec checked");
      }

      if (skillQuery) {
        const matchedSkill = agent.skills.find(
          (s) =>
            s.id.toLowerCase().includes(skillQuery) ||
            s.name.toLowerCase().includes(skillQuery) ||
            s.description.toLowerCase().includes(skillQuery)
        );
        const matchedTag = agent.tags.some((t) => t.toLowerCase().includes(skillQuery));
        const matchedSummary = agent.summary.toLowerCase().includes(skillQuery);
        if (matchedSkill) {
          bonus += 15;
          reasons.push(`Matches skill: ${matchedSkill.id}`);
        } else if (matchedTag || matchedSummary) {
          bonus += 7;
          reasons.push(`Domain match for "${skillQuery}"`);
        }
      }

      if (agent.payment.supportsX402 && agent.payment.supportsAP2) {
        bonus += 3;
        reasons.push("Full x402 + AP2 autonomous payment support");
      } else if (agent.payment.supportsX402) {
        bonus += 1.5;
        reasons.push("Supports HTTP 402 (x402) settlement");
      }

      if (agent.p95Ms <= 350) {
        reasons.push(`Low latency (P95 ${agent.p95Ms} ms)`);
      }

      if (regionQuery && regionQuery !== "all" && (agent.region ?? "global") === regionQuery) {
        bonus += 6;
        reasons.push(`Native ${regionQuery.toUpperCase()} service region`);
      }

      if (languageQuery && languageQuery !== "all") {
        reasons.push(`Supports language: ${languageQuery}`);
      }

      return {
        agent,
        matchScore: Math.round((agent.compositeScore + bonus) * 10) / 10,
        reasons,
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, limit);

  return scored;
}
