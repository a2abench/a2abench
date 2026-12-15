import { describe, expect, it } from "vitest";
import agents from "../data/agents.seed.json";
import mcpServers from "../data/mcp-servers.seed.json";
import { catalogAdditions } from "../packages/core/src/catalog-additions";

const locales = ["ar", "de", "en", "fr", "ja", "ko", "pt", "zh"];

describe("Review-backed directory", () => {
  it("keeps product reviews and benchmark evidence separate", () => {
    for (const product of catalogAdditions) {
      expect(product.sourceUrl).toMatch(/^https:\/\//);
      expect(product.reviewSource).toBe("G2");
      expect(new URL(product.reviewUrl).hostname).toBe("vendor.g2.com");
      expect(product.reviewedProduct.trim().length).toBeGreaterThan(0);
      expect(product.ratingScale).toBe(5);
      expect(product.rating).toBeGreaterThanOrEqual(4);
      expect(product.rating).toBeLessThanOrEqual(product.ratingScale);
      expect(Number.isInteger(product.reviewCount)).toBe(true);
      expect(product.reviewCount).toBeGreaterThanOrEqual(50);
      expect(new Date(product.reviewedOn).toISOString().slice(0, 10)).toBe(product.reviewedOn);
      for (const field of ["scores", "compositeScore", "grade", "liveProbe", "lastProbedAt", "uptime30d", "p95Ms"]) {
        expect(product).not.toHaveProperty(field);
      }
    }
  });

  it("includes both protocols and provides native-language summaries", () => {
    expect(new Set(catalogAdditions.map((entry) => entry.protocol))).toEqual(new Set(["a2a", "mcp"]));
    for (const product of catalogAdditions) {
      expect(Object.keys(product.description).sort()).toEqual(locales);
      const descriptions = Object.values(product.description).map((text) => text.trim());
      expect(descriptions.every(Boolean)).toBe(true);
      expect(new Set(descriptions).size).toBe(locales.length);
      expect(product.description.zh).toMatch(/\p{Script=Han}/u);
      expect(product.description.ja).toMatch(/\p{Script=Hiragana}/u);
      expect(product.description.ar).toMatch(/\p{Script=Arabic}/u);
      expect(product.description.ko).toMatch(/\p{Script=Hangul}/u);
    }
  });

  it("has no duplicate products or placeholder deployment URLs", () => {
    const slugs = new Set([...agents, ...mcpServers].map((entry) => entry.slug));
    const targets = new Set([
      ...agents.map((entry) => entry.cardUrl),
      ...mcpServers.map((entry) => entry.endpointUrl),
    ].flatMap((url) => url ? [new URL(url).href] : []));
    const reviews = new Set<string>();
    for (const product of catalogAdditions) {
      expect(product.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(slugs.has(product.slug)).toBe(false);
      slugs.add(product.slug);
      expect(reviews.has(product.reviewUrl)).toBe(false);
      reviews.add(product.reviewUrl);
      const target = product.protocol === "a2a" ? product.cardUrl : product.endpointUrl;
      if (!target) continue;
      const url = new URL(target);
      expect(url.protocol).toBe("https:");
      expect(url.username + url.password + url.search + url.hash).toBe("");
      expect(target).not.toMatch(/[{}<>]|example\.(com|org|net)/i);
      expect(targets.has(url.href)).toBe(false);
      targets.add(url.href);
    }
  });
});
