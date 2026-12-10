import { clampScore, scoreToGrade } from "./scoring.ts";
import type { A2ACardInspectionResult, AgentSkillSummary, InspectionCheck } from "./types.ts";

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function asString(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

export function inspectAgentCardObject(params: {
  inputUrl: string;
  resolvedCardUrl: string;
  card: unknown;
  fetchedLive: boolean;
  httpStatus: number;
  ttfbMs: number;
  tlsValid: boolean;
}): A2ACardInspectionResult {
  const checks: InspectionCheck[] = [];
  const probedAt = new Date().toISOString();

  if (!isRecord(params.card)) {
    return {
      inputUrl: params.inputUrl,
      resolvedCardUrl: params.resolvedCardUrl,
      fetchedLive: params.fetchedLive,
      httpStatus: params.httpStatus,
      ttfbMs: params.ttfbMs,
      tlsValid: params.tlsValid,
      protocolScore: 0,
      securityScore: 0,
      paymentScore: 0,
      overallScore: 0,
      grade: "F",
      recommendedTier: "L0",
      checks: [
        {
          id: "valid-json-object",
          group: "protocol",
          label: "Valid A2A Agent Card JSON object",
          status: "fail",
          detail: "Payload is not a valid JSON object.",
          weight: 25,
        },
      ],
      extracted: {
        name: "",
        provider: "",
        providerUrl: "",
        endpointUrl: "",
        version: "",
        description: "",
        skillsCount: 0,
        skills: [],
        authSchemes: [],
        supportsStreaming: false,
        supportsPush: false,
        supportsExtendedCard: false,
        supportsX402: false,
        supportsAP2: false,
      },
      rawCard: null,
      probedAt,
    };
  }

  const card = params.card;
  const name = asString(card.name);
  const description = asString(card.description);
  const version = asString(card.version);
  const providerObj = isRecord(card.provider) ? card.provider : {};
  const providerOrg = asString(providerObj.organization) || asString(card.provider);
  const providerUrl = asString(providerObj.url);

  const endpointsObj = isRecord(card.endpoints) ? card.endpoints : {};
  const supportedInterfaces = Array.isArray(card.supportedInterfaces)
    ? card.supportedInterfaces.filter((item): item is Record<string, unknown> => isRecord(item))
    : [];
  const v1Interface =
    supportedInterfaces.find(
      (iface) => asString(iface.protocolBinding).toUpperCase() === "JSONRPC" && asString(iface.url)
    ) ?? supportedInterfaces.find((iface) => Boolean(asString(iface.url)));
  const primaryUrl =
    asString(card.url) ||
    asString(endpointsObj.jsonrpc) ||
    (v1Interface ? asString(v1Interface.url) : "");
  const hasHttpsEndpoint = primaryUrl.startsWith("https://");

  // 1. Core Identity
  const identityOk = Boolean(name && description && version);
  checks.push({
    id: "core-identity",
    group: "protocol",
    label: "Core Agent identity (name, description, version)",
    status: identityOk ? "pass" : name ? "warn" : "fail",
    detail: identityOk
      ? `${name} v${version}`
      : "Missing one or more required identity fields (name, description, version).",
    weight: 18,
  });

  // 2. Service Endpoint
  checks.push({
    id: "https-endpoint",
    group: "protocol",
    label: "HTTPS A2A service endpoint declared",
    status: hasHttpsEndpoint ? "pass" : primaryUrl ? "warn" : "fail",
    detail: hasHttpsEndpoint
      ? primaryUrl
      : primaryUrl
        ? `Endpoint is non-HTTPS (${primaryUrl}).`
        : "Missing `url` or `endpoints.jsonrpc`.",
    weight: 18,
  });

  // 3. Provider verification metadata
  checks.push({
    id: "provider-metadata",
    group: "protocol",
    label: "Provider organization & URL metadata",
    status: providerOrg && providerUrl.startsWith("https://") ? "pass" : providerOrg ? "warn" : "fail",
    detail: providerOrg
      ? `${providerOrg}${providerUrl ? ` (${providerUrl})` : ""}`
      : "Provider metadata missing — lowers enterprise trust.",
    weight: 10,
  });

  // 4. Skills catalog
  const rawSkills = Array.isArray(card.skills) ? card.skills : [];
  const skills: AgentSkillSummary[] = rawSkills
    .filter((item): item is Record<string, unknown> => isRecord(item))
    .map((s, idx) => ({
      id: asString(s.id) || `skill-${idx + 1}`,
      name: asString(s.name) || asString(s.id) || `Skill ${idx + 1}`,
      description: asString(s.description),
      tags: Array.isArray(s.tags)
        ? s.tags.filter((t): t is string => typeof t === "string")
        : undefined,
    }));

  const skillsComplete = skills.length > 0 && skills.every((s) => Boolean(s.id && s.name && s.description));
  checks.push({
    id: "skills-catalog",
    group: "protocol",
    label: "Structured A2A skills catalog",
    status: skillsComplete ? "pass" : skills.length > 0 ? "warn" : "fail",
    detail:
      skills.length > 0
        ? `${skills.length} skill(s) declared (${skills.slice(0, 3).map((s) => s.id).join(", ")})`
        : "No skills declared in Agent Card.",
    weight: 22,
  });

  // 5. Well-known path & schema hygiene
  const wellKnownOk =
    params.resolvedCardUrl.includes("/.well-known/agent-card.json") ||
    Boolean(asString(card.$schema) || asString(card.protocolVersion));
  checks.push({
    id: "well-known-schema",
    group: "protocol",
    label: "Canonical /.well-known/agent-card.json & schema metadata",
    status: wellKnownOk ? "pass" : "warn",
    detail: params.resolvedCardUrl.includes("/.well-known/agent-card.json")
      ? "Served at canonical /.well-known/agent-card.json path."
      : "Consider publishing at /.well-known/agent-card.json with $schema/protocolVersion.",
    weight: 12,
  });

  // 6. Capabilities & Streaming transport
  const capabilities = isRecord(card.capabilities) ? card.capabilities : {};
  const supportsStreaming = Boolean(capabilities.streaming || asString(endpointsObj.streaming));
  const supportsPush = Boolean(capabilities.pushNotifications);
  const supportsExtendedCard = Boolean(
    card.supportsAuthenticatedExtendedCard || capabilities.extendedAgentCard
  );
  checks.push({
    id: "capabilities-streaming",
    group: "transport",
    label: "Capabilities declaration (SSE streaming / push notifications)",
    status: supportsStreaming ? "pass" : Object.keys(capabilities).length > 0 ? "warn" : "warn",
    detail: `streaming=${supportsStreaming}, pushNotifications=${supportsPush}`,
    weight: 10,
  });

  // 7. TLS & HTTPS transport
  checks.push({
    id: "tls-transport",
    group: "security",
    label: "HTTPS / TLS transport hygiene",
    status: params.tlsValid ? "pass" : "fail",
    detail: params.tlsValid
      ? "Served strictly over HTTPS/TLS."
      : "TLS verification failed or non-HTTPS transport.",
    weight: 15,
  });

  // 8. Authentication & Security Schemes
  const authSchemes: string[] = [];
  if (isRecord(card.securitySchemes)) {
    for (const [key, val] of Object.entries(card.securitySchemes)) {
      if (isRecord(val) && asString(val.type)) {
        authSchemes.push(asString(val.type));
      } else {
        authSchemes.push(key);
      }
    }
  }
  if (isRecord(card.authentication) && Array.isArray(card.authentication.schemes)) {
    for (const s of card.authentication.schemes) {
      if (typeof s === "string" && s.trim()) authSchemes.push(s.trim());
    }
  }
  const uniqueAuthSchemes = [...new Set(authSchemes)];
  checks.push({
    id: "security-schemes",
    group: "security",
    label: "Explicit authentication schemes (OAuth2 / OIDC / mTLS / API Key)",
    status: uniqueAuthSchemes.length > 0 ? "pass" : "warn",
    detail:
      uniqueAuthSchemes.length > 0
        ? `Declared: ${uniqueAuthSchemes.join(", ")}`
        : "No securitySchemes declared (public unauthenticated endpoint or undocumented auth).",
    weight: 20,
  });

  // 9. Extended card isolation
  checks.push({
    id: "extended-card-isolation",
    group: "security",
    label: "Authenticated Extended Card isolation",
    status: supportsExtendedCard ? "pass" : "warn",
    detail: supportsExtendedCard
      ? "supportsAuthenticatedExtendedCard enabled for sensitive skill gating."
      : "Recommended for enterprise agents exposing privileged internal skills.",
    weight: 10,
  });

  // 10. A2A Payment Readiness — x402 & AP2 extensions
  const serializedCard = JSON.stringify(card).toLowerCase();
  const extensions = Array.isArray(capabilities.extensions)
    ? capabilities.extensions
    : isRecord(card.extensions)
      ? Object.keys(card.extensions)
      : [];
  const supportsX402 =
    serializedCard.includes("x402") ||
    serializedCard.includes("http-402") ||
    serializedCard.includes("402-payment") ||
    Boolean(capabilities.x402Payments);
  const supportsAP2 =
    serializedCard.includes("ap2") ||
    serializedCard.includes("agent-payments-protocol") ||
    serializedCard.includes("mandate");

  checks.push({
    id: "payment-x402",
    group: "payment",
    label: "x402 (HTTP 402 Payment Required) autonomous settlement support",
    status: supportsX402 ? "pass" : "warn",
    detail: supportsX402
      ? "Detected x402 payment extension / capability in Agent Card."
      : "No x402 autonomous settlement extension detected.",
    weight: 15,
  });

  checks.push({
    id: "payment-ap2",
    group: "payment",
    label: "AP2 (Agent Payments Protocol) spend-mandate support",
    status: supportsAP2 ? "pass" : "warn",
    detail: supportsAP2
      ? "Detected AP2 mandate / spend-cap authorization metadata."
      : "No AP2 cryptographic spend mandate declared.",
    weight: 10,
  });

  const hasPricingMeta =
    serializedCard.includes("pricing") ||
    serializedCard.includes("price") ||
    extensions.length > 0;
  checks.push({
    id: "payment-pricing-transparency",
    group: "payment",
    label: "Transparent pricing or extension metadata",
    status: hasPricingMeta ? "pass" : "warn",
    detail: hasPricingMeta
      ? "Pricing or protocol extension descriptors present."
      : "Consider publishing unit task pricing or extension URIs for autonomous routing.",
    weight: 8,
  });

  // Compute pillar scores cleanly
  const scoreGroup = (groups: InspectionCheck["group"][], baseFloor: number): number => {
    const matching = checks.filter((c) => groups.includes(c.group));
    const totalWeight = matching.reduce((acc, c) => acc + c.weight, 0);
    if (totalWeight === 0) return baseFloor;
    const earned = matching.reduce((acc, c) => {
      if (c.status === "pass") return acc + c.weight;
      if (c.status === "warn") return acc + c.weight * 0.58;
      return acc;
    }, 0);
    return clampScore((earned / totalWeight) * 100);
  };

  const protocolScore = scoreGroup(["protocol", "transport"], 50);
  const securityScore = scoreGroup(["security"], 50);
  const paymentScore = scoreGroup(["payment"], 55);
  const overallScore = clampScore(protocolScore * 0.5 + securityScore * 0.3 + paymentScore * 0.2);

  return {
    inputUrl: params.inputUrl,
    resolvedCardUrl: params.resolvedCardUrl,
    fetchedLive: params.fetchedLive,
    httpStatus: params.httpStatus,
    ttfbMs: params.ttfbMs,
    tlsValid: params.tlsValid,
    protocolScore,
    securityScore,
    paymentScore,
    overallScore,
    grade: scoreToGrade(overallScore),
    recommendedTier: params.fetchedLive && protocolScore >= 75 ? "L1" : "L0",
    checks,
    extracted: {
      name,
      provider: providerOrg,
      providerUrl,
      endpointUrl: primaryUrl,
      version,
      description,
      skillsCount: skills.length,
      skills,
      authSchemes: uniqueAuthSchemes,
      supportsStreaming,
      supportsPush,
      supportsExtendedCard,
      supportsX402,
      supportsAP2,
    },
    rawCard: card,
    probedAt,
  };
}
