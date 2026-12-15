import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import ClaimVerifyModal from "../src/components/ClaimVerifyModal";
import { LOCALE_CODES } from "../src/i18n/locales";
import { claimError, claimMessages } from "../src/i18n/claims";

describe("Ownership dialog localization", () => {
  it.each(LOCALE_CODES)("renders %s form labels and request errors", (locale) => {
    const copy = claimMessages[locale];
    expect(Object.keys(copy).sort()).toEqual(Object.keys(claimMessages.en).sort());
    expect(Object.values(copy).every((value) => value.trim().length > 0)).toBe(true);
    const html = renderToStaticMarkup(createElement(ClaimVerifyModal, {
      open: true, locale, agentSlug: "example", agentName: "Example",
      agentCardUrl: "https://example.org/.well-known/agent-card.json",
      authUser: { id: "u", emailMasked: "u***@example.org", emailDomain: "example.org", trustLevel: "verified" },
      onClose() {}, onRequireAuth() {}, onOwnershipUpdated() {},
    }));
    expect(html).toContain(copy.title);
    expect(html).toContain(copy.methodCard);
    expect(html).toContain(`aria-label="${copy.close}"`);
    expect(claimError(copy, "rate_limited")).toBe(copy.errLimit);
    expect(claimError(copy, "rate_limited", true)).toBe(copy.errDaily);
    expect(claimError(copy, "invalid_website")).toBe(copy.errUrl);
    expect(claimError(copy, "unknown")).toBe(copy.errGeneric);
  });
});
