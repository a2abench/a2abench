import { Hono } from "hono";
import { findAgentBySlug, type WorkerEnv } from "../lib/store";

export const badgeRoutes = new Hono<{ Bindings: WorkerEnv }>();

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function estimateTextWidth(text: string): number {
  return Math.max(44, Math.round(text.length * 7.2 + 16));
}

function buildFlatBadgeSvg(params: {
  leftLabel: string;
  rightLabel: string;
  rightBg: string;
  rightFg: string;
  title: string;
}): string {
  const leftText = escapeXml(params.leftLabel);
  const rightText = escapeXml(params.rightLabel);
  const titleText = escapeXml(params.title);

  const leftWidth = estimateTextWidth(params.leftLabel);
  const rightWidth = estimateTextWidth(params.rightLabel);
  const totalWidth = leftWidth + rightWidth;
  const height = 22;
  const leftCenterX = Math.round(leftWidth / 2);
  const rightCenterX = Math.round(leftWidth + rightWidth / 2);

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${totalWidth}" height="${height}" viewBox="0 0 ${totalWidth} ${height}" role="img" aria-label="${titleText}">`,
    `  <title>${titleText}</title>`,
    `  <clipPath id="a2ab-pill"><rect width="${totalWidth}" height="${height}" rx="4" fill="#ffffff"/></clipPath>`,
    `  <g clip-path="url(#a2ab-pill)">`,
    `    <rect width="${leftWidth}" height="${height}" fill="#111111"/>`,
    `    <rect x="${leftWidth}" width="${rightWidth}" height="${height}" fill="${params.rightBg}"/>`,
    `  </g>`,
    `  <rect x="0.5" y="0.5" width="${totalWidth - 1}" height="${height - 1}" rx="3.5" fill="none" stroke="#111111" stroke-opacity="0.18"/>`,
    `  <g text-anchor="middle" font-family="Verdana,Inter,-apple-system,BlinkMacSystemFont,sans-serif" font-size="11" font-weight="700">`,
    `    <text x="${leftCenterX}" y="15" fill="#FFD100">${leftText}</text>`,
    `    <text x="${rightCenterX}" y="15" fill="${params.rightFg}">${rightText}</text>`,
    `  </g>`,
    `</svg>`,
  ].join("\n");
}

function scoreColors(score: number): { bg: string; fg: string } {
  if (score >= 89) {
    // Iconic Meituan Yellow + Ink Black for A+ / A top-tier agents
    return { bg: "#FFD100", fg: "#111111" };
  }
  if (score >= 77) {
    // Emerald semantic tint for B+ / B
    return { bg: "#059669", fg: "#FFFFFF" };
  }
  // Orange semantic tint for C / D / F
  return { bg: "#EA580C", fg: "#FFFFFF" };
}

badgeRoutes.get("/badge/:slug", async (c) => {
  const rawParam = c.req.param("slug");
  const slug = rawParam.endsWith(".svg") ? rawParam.slice(0, -4) : rawParam;
  const agent = await findAgentBySlug(c.env, slug);

  if (!agent) {
    const svg = buildFlatBadgeSvg({
      leftLabel: "A2ABench",
      rightLabel: "unlisted",
      rightBg: "#374151",
      rightFg: "#F9FAFB",
      title: `A2ABench: ${slug} (unlisted)`,
    });
    return new Response(svg, {
      status: 404,
      headers: {
        "Content-Type": "image/svg+xml; charset=utf-8",
        "Cache-Control": "public, max-age=300",
      },
    });
  }

  const colors = scoreColors(agent.compositeScore);
  const scoreText = `${agent.grade} ${agent.compositeScore.toFixed(1)}`;
  const svg = buildFlatBadgeSvg({
    leftLabel: "A2ABench",
    rightLabel: scoreText,
    rightBg: colors.bg,
    rightFg: colors.fg,
    title: `A2ABench ${agent.name}: ${scoreText} (${agent.verificationTier})`,
  });

  return new Response(svg, {
    status: 200,
    headers: {
      "Content-Type": "image/svg+xml; charset=utf-8",
      "Cache-Control": "public, max-age=300",
    },
  });
});
