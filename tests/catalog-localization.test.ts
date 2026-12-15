import { expect, it } from "vitest";
import servers from "../data/mcp-servers.seed.json";
import { LOCALES } from "../src/i18n/locales";
import { mcpPurposes } from "../src/i18n/mcpPurposes";

it("describes every seeded MCP service in each supported language", () => {
  const locales = LOCALES.map(({ code }) => code).sort();
  expect(Object.keys(mcpPurposes).sort()).toEqual(servers.map(({ slug }) => slug).sort());
  for (const { slug } of servers) {
    const labels = mcpPurposes[slug];
    expect(Object.keys(labels).sort(), slug).toEqual(locales);
    expect(new Set(Object.values(labels)).size, slug).toBe(locales.length);
    for (const text of Object.values(labels)) {
      expect(text, slug).toBe(text.trim());
      expect(text.length, slug).toBeGreaterThan(0);
      expect(text.length, slug).toBeLessThan(110);
    }
    expect(labels.zh, slug).toMatch(/\p{Script=Han}/u);
    expect(labels.ja, slug).toMatch(/[\p{Script=Hiragana}\p{Script=Katakana}]/u);
    expect(labels.ar, slug).toMatch(/\p{Script=Arabic}/u);
    expect(labels.ko, slug).toMatch(/\p{Script=Hangul}/u);
  }
});
