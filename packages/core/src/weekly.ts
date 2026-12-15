/** Discovery measurements are independent of product reviews, votes and index scores. */
export const WEEKLY_RUBRIC = {
  version: "weekly-discovery-v1",
  rounds: 3,
  timeoutMs: 5000,
  fullSpeedMs: 500,
  successPoints: 80,
  speedPoints: 20,
} as const;

export type WeeklyProtocol = "a2a" | "mcp";
export type SampleStatus = "ok" | "auth_required" | "payment_required" | "rate_limited"
  | "unavailable" | "invalid" | "timeout";
export type WeeklyStatus = SampleStatus | "partial" | "no_endpoint" | "incomplete";

export interface WeeklySample {
  round: number;
  checkedAt: string;
  status: SampleStatus;
  httpStatus: number | null;
  elapsedMs: number;
  sha256: string | null;
}

export interface WeeklyTarget {
  protocol: WeeklyProtocol;
  slug: string;
  target: string | null;
}

export interface WeeklyResult extends WeeklyTarget {
  weekLabel: string;
  rubricVersion: string;
  checkedAt: string;
  status: WeeklyStatus;
  score: number | null;
  passed: number;
  attempts: number;
  medianMs: number | null;
  samples: WeeklySample[];
}

export interface WeeklySummary {
  auditId: string;
  weekLabel: string;
  expected: number;
  recorded: number;
  scored: number;
  complete: boolean;
  startedAt: string;
  completedAt: string | null;
}

export interface WeeklyReport extends WeeklySummary {
  items: WeeklyResult[];
}

/** A missing round is not a failed measurement. Never score a partial observation window. */
export function summarizeWeekly(
  entry: WeeklyTarget,
  weekLabel: string,
  startedAt: string,
  samples: WeeklySample[],
): WeeklyResult {
  const { rounds, timeoutMs, fullSpeedMs, successPoints, speedPoints, version } = WEEKLY_RUBRIC;
  const attempts = samples.length;
  const times = samples.filter(s => s.status === "ok").map(s => s.elapsedMs).sort((a, b) => a - b);
  const passed = times.length;
  const medianMs = passed
    ? (times[Math.floor((passed - 1) / 2)] + times[Math.floor(passed / 2)]) / 2
    : null;
  const restricted = samples.find(s =>
    s.status === "auth_required" || s.status === "payment_required" || s.status === "rate_limited"
  );
  let status: WeeklyStatus;
  let score: number | null = null;
  if (!entry.target) status = "no_endpoint";
  else if (restricted) status = restricted.status;
  else if (attempts !== rounds || ![1, 2, 3].every(r => samples.some(s => s.round === r))) {
    status = "incomplete";
  } else if (medianMs === null) {
    status = samples[attempts - 1].status;
  } else {
    status = passed === attempts ? "ok" : "partial";
    const speed = Math.max(0, Math.min(1, (timeoutMs - medianMs) / (timeoutMs - fullSpeedMs)));
    score = Math.round((successPoints * passed / attempts + speedPoints * speed) * 10) / 10;
  }
  return {
    protocol: entry.protocol, slug: entry.slug, target: entry.target,
    weekLabel, rubricVersion: version, checkedAt: samples.at(-1)?.checkedAt ?? startedAt,
    status, score, passed, attempts, medianMs, samples,
  };
}
