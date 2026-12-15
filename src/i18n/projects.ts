import type { A2AAgentRecord } from "../../packages/core/src/types";
import type { McpServerRecord } from "../../packages/core/src/mcp-index";
import { getMessages, type LocaleCode } from "./locales";
import { agentPurposes } from "./agentPurposes";
import { mcpPurposes } from "./mcpPurposes";

export function projectSummary(p: A2AAgentRecord | McpServerRecord, locale: LocaleCode) {
  if ("skills" in p) return agentPurposes[p.slug]?.[locale] ?? getMessages(locale).categories[p.category];
  return mcpPurposes[p.slug]?.[locale] ?? getMessages(locale).bench.listed;
}
