import type { McpServerRecord } from "../../packages/core/src/mcp-index";
import type { LocaleCode } from "../i18n/locales";
import Catalog from "./Catalog";

export interface McpLeaderboardWorkbenchProps {
  locale: LocaleCode;
  servers: McpServerRecord[];
}

export function McpLeaderboardWorkbench({ locale, servers }: McpLeaderboardWorkbenchProps) {
  return <Catalog locale={locale} protocol="mcp" projects={servers} />;
}
export default McpLeaderboardWorkbench;
