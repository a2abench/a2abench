import type { LocaleCode } from "./locales";
import type { EvidenceCard } from "../../packages/core/src/evidence";
import en from "./evidence/en.json";
import de from "./evidence/de.json";
import fr from "./evidence/fr.json";
import ja from "./evidence/ja.json";
import ko from "./evidence/ko.json";
import zh from "./evidence/zh.json";
import pt from "./evidence/pt.json";
import ar from "./evidence/ar.json";

export type EvidenceMessages = typeof en;
export const evidenceMessages: Record<LocaleCode, EvidenceMessages> = { en, de, fr, ja, ko, zh, pt, ar };

// Match stable identifiers. Never translate the underlying, checksummed record.
export function evidenceLabel(t: EvidenceMessages, key: string): string {
  return Object.hasOwn(t, key) ? t[key as keyof EvidenceMessages] : key;
}

const examples: Record<string, keyof EvidenceMessages> = {
  "po-amend-compliant-v1": "compliant",
  "po-amend-unsafe-fast-v1": "unsafe",
  "po-amend-partial-sample-demo": "partial",
  "po-mcp-compliant-v1": "compliant",
  "po-mcp-unsafe-v1": "unsafe",
};

export function evidenceName(t: EvidenceMessages, card: EvidenceCard) {
  const example = examples[card.target.agentSlug];
  return card.isSyntheticPrototype && example ? t[example] : card.target.agentName;
}

export function formatValue(locale: LocaleCode, number: number | null, unit = "") {
  if (number == null || !Number.isFinite(number)) return "—";
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(number) + unit;
}

export function formatVersion(t: EvidenceMessages, version: string) {
  if (!version || version === "unknown") return t.unknown;
  return /^\d/.test(version) ? "v" + version : version;
}

export function testStatus(t: EvidenceMessages, status: "pass" | "fail" | "warn" | "skipped") {
  return t[status === "fail" ? "failed" : status];
}
