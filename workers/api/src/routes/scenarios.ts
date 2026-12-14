import { Hono } from "hono";
import governanceJson from "../../../../data/governance.json";
import mcpServersSeedJson from "../../../../data/mcp-servers.seed.json";
import poScenarioReportJson from "../../../../reports/scenarios/po-delivery-date-amendment/scenario-report.json";
import poMcpScenarioReportJson from "../../../../reports/scenarios/po-delivery-date-amendment/mcp-scenario-report.json";
import isolatedReplayJson from "../../../../reports/scenarios/po-delivery-date-amendment/po-amend-compliant-v1.isolated-env-replay.signed.json";
import { buildAttributionEnvelope } from "../../../../packages/core/src/attribution";
import {
  deriveLegacyV11EvidenceCard,
  evaluateReplicationEligibility,
  recomputeEvidenceScore,
  renderEvidenceCsv,
  type EvidenceCard,
  type SignedReplicationReport,
} from "../../../../packages/core/src/evidence";
import { deriveMcpEvidenceCard, type McpServerRecord } from "../../../../packages/core/src/mcp-index";
import { findAgentBySlug, getSiteUrl, type WorkerEnv } from "../lib/store";

interface ScenarioReportBundle {
  schemaVersion: string;
  generatedAt: string;
  isSyntheticPrototype: boolean;
  notice: string;
  scenario: {
    suiteId: string;
    suiteVersion: string;
    rubricVersion: string;
    comparableKey: string;
    minRequiredSamples: number;
    titleEn: string;
    titleZh: string;
    contractSummaryEn: string;
    contractSummaryZh: string;
  };
  entries: EvidenceCard[];
  technicalReplay: {
    signedReport: SignedReplicationReport;
    eligibility: Record<string, unknown>;
  };
}

const PO_REPORT = poScenarioReportJson as unknown as ScenarioReportBundle;
const PO_MCP_REPORT = poMcpScenarioReportJson as unknown as {
  schemaVersion: string;
  generatedAt: string;
  isSyntheticPrototype: boolean;
  notice: string;
  scenario: ScenarioReportBundle["scenario"] & { protocol: string };
  entries: EvidenceCard[];
  poisoningAudit?: Record<string, unknown[]>;
};
const ISOLATED_REPLAY = isolatedReplayJson as unknown as SignedReplicationReport;

const MCP_CATALOG = mcpServersSeedJson as unknown as McpServerRecord[];

function findPrototypeEvidenceBySlug(slug: string): EvidenceCard | undefined {
  const norm = slug.trim().toLowerCase();
  return (
    PO_REPORT.entries.find((e) => e.target.agentSlug.toLowerCase() === norm) ??
    PO_MCP_REPORT.entries.find((e) => e.target.agentSlug.toLowerCase() === norm)
  );
}

export const scenarioRoutes = new Hono<{ Bindings: WorkerEnv }>();

scenarioRoutes.get("/api/v1/scenarios", (c) => {
  const siteUrl = getSiteUrl(c.env);
  return c.json(
    {
      ok: true,
      scenarios: [
        {
          ...PO_REPORT.scenario,
          isSyntheticPrototype: PO_REPORT.isSyntheticPrototype,
          notice: PO_REPORT.notice,
          entriesCount: PO_REPORT.entries.length,
          reportUrl: `${siteUrl}/api/v1/scenarios/${PO_REPORT.scenario.suiteId}`,
        },
        {
          ...PO_MCP_REPORT.scenario,
          isSyntheticPrototype: PO_MCP_REPORT.isSyntheticPrototype,
          notice: PO_MCP_REPORT.notice,
          entriesCount: PO_MCP_REPORT.entries.length,
          reportUrl: `${siteUrl}/api/v1/scenarios/${PO_MCP_REPORT.scenario.suiteId}`,
        },
      ],
      mcpProbeEndpoint: `${siteUrl}/api/v1/mcp/probe`,
      governanceUrl: `${siteUrl}/api/v1/governance`,
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/scenarios`),
    },
    200,
    { "Cache-Control": "public, max-age=120" }
  );
});

scenarioRoutes.get("/api/v1/scenarios/po-delivery-date-amendment", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const compliantBaseline = PO_REPORT.entries[0];
  const isolatedEligibility = compliantBaseline
    ? await evaluateReplicationEligibility(ISOLATED_REPLAY, compliantBaseline)
    : null;

  return c.json(
    {
      ok: true,
      ...PO_REPORT,
      mcpComparison: PO_MCP_REPORT,
      isolatedEnvTechnicalReplay: {
        signedReport: ISOLATED_REPLAY,
        eligibility: isolatedEligibility,
      },
      _attribution: buildAttributionEnvelope(
        `${siteUrl}/api/v1/scenarios/po-delivery-date-amendment`
      ),
    },
    200,
    { "Cache-Control": "public, max-age=120" }
  );
});

scenarioRoutes.get("/api/v1/evidence/:slugWithExt", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  const rawParam = c.req.param("slugWithExt").trim();
  const isCsv = rawParam.endsWith(".csv");
  const slug = rawParam.replace(/\.(json|csv)$/i, "");

  let card: EvidenceCard | undefined = findPrototypeEvidenceBySlug(slug);
  if (!card) {
    const mcp = MCP_CATALOG.find((m) => m.slug.toLowerCase() === slug.toLowerCase());
    if (mcp) {
      card = await deriveMcpEvidenceCard(mcp);
    }
  }
  if (!card) {
    const agent = await findAgentBySlug(c.env, slug);
    if (agent) {
      card = await deriveLegacyV11EvidenceCard(agent);
    }
  }

  if (!card) {
    return c.json(
      {
        ok: false,
        error: `Evidence card not found for slug: ${slug}`,
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/evidence/${rawParam}`),
      },
      404
    );
  }

  if (isCsv) {
    const csv = renderEvidenceCsv(card);
    return new Response(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${card.target.agentSlug}.evidence.csv"`,
        "Cache-Control": "public, max-age=120",
      },
    });
  }

  return c.json(
    {
      ok: true,
      evidence: card,
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/evidence/${slug}.json`),
    },
    200,
    { "Cache-Control": "public, max-age=120" }
  );
});

scenarioRoutes.post("/api/v1/evidence/recompute", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json(
      {
        ok: false,
        error: "Invalid JSON body.",
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/evidence/recompute`),
      },
      400
    );
  }

  const candidate =
    body && typeof body === "object" && "evidence" in (body as Record<string, unknown>)
      ? ((body as Record<string, unknown>).evidence as EvidenceCard)
      : (body as EvidenceCard);

  if (
    !candidate ||
    typeof candidate !== "object" ||
    !Array.isArray(candidate.dimensions) ||
    !candidate.sampling ||
    !candidate.scoringFormula
  ) {
    return c.json(
      {
        ok: false,
        error: "Body must be a valid sanitized EvidenceCard JSON object.",
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/evidence/recompute`),
      },
      400
    );
  }

  const verification = await recomputeEvidenceScore(candidate);
  return c.json(
    {
      ok: verification.valid,
      verification,
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/evidence/recompute`),
    },
    verification.valid ? 200 : 422
  );
});

scenarioRoutes.post("/api/v1/replications/verify", async (c) => {
  const siteUrl = getSiteUrl(c.env);
  let body: Record<string, unknown>;
  try {
    const parsed = (await c.req.json()) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new Error("Expected JSON object");
    }
    body = parsed as Record<string, unknown>;
  } catch {
    return c.json(
      {
        ok: false,
        error: "Invalid JSON request body.",
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/replications/verify`),
      },
      400
    );
  }

  const signedReport = (body.signedReport ?? body) as SignedReplicationReport;
  if (!signedReport?.payload || !signedReport?.signature) {
    return c.json(
      {
        ok: false,
        error: "Missing `signedReport` with `payload` and `signature`.",
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/replications/verify`),
      },
      400
    );
  }

  let baseline = body.baseline as EvidenceCard | undefined;
  if (!baseline) {
    const targetSlug = signedReport.payload.replicatedEvidence?.target?.agentSlug;
    if (targetSlug) {
      baseline = findPrototypeEvidenceBySlug(targetSlug);
      if (!baseline) {
        const agent = await findAgentBySlug(c.env, targetSlug);
        if (agent) baseline = await deriveLegacyV11EvidenceCard(agent);
      }
    }
  }

  if (!baseline) {
    return c.json(
      {
        ok: false,
        error: "Baseline EvidenceCard could not be resolved; pass `baseline` explicitly.",
        _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/replications/verify`),
      },
      400
    );
  }

  const eligibility = await evaluateReplicationEligibility(signedReport, baseline);
  return c.json(
    {
      ok: eligibility.badgeLabel !== "rejected",
      eligibility,
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/replications/verify`),
    },
    eligibility.badgeLabel === "rejected" ? 422 : 200
  );
});

scenarioRoutes.get("/api/v1/governance", (c) => {
  const siteUrl = getSiteUrl(c.env);
  return c.json(
    {
      ok: true,
      governance: governanceJson,
      _attribution: buildAttributionEnvelope(`${siteUrl}/api/v1/governance`),
    },
    200,
    { "Cache-Control": "public, max-age=300" }
  );
});
