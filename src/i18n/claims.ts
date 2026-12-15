import type { LocaleCode } from "./locales";
import en from "./claims/en.json";
import de from "./claims/de.json";
import fr from "./claims/fr.json";
import ja from "./claims/ja.json";
import ko from "./claims/ko.json";
import zh from "./claims/zh.json";
import pt from "./claims/pt.json";
import ar from "./claims/ar.json";

type ClaimMessages = typeof en;
export const claimMessages: Record<LocaleCode, ClaimMessages> = { en, de, fr, ja, ko, zh, pt, ar };

export function claimError(copy: ClaimMessages, code?: string, organization = false) {
  switch (code) {
    case "email_domain_mismatch": return copy.emailMatchNeed;
    case "paas_requires_file_proof": return copy.paasEmailNote;
    case "verification_not_found": return copy.errMissing;
    case "claim_required": return copy.orgLockedNote;
    case "invalid_entity_name":
    case "invalid_jurisdiction": return copy.errEntity;
    case "invalid_website":
    case "invalid_legal_url": return copy.errUrl;
    case "rate_limited": return organization ? copy.errDaily : copy.errLimit;
    default: return copy.errGeneric;
  }
}
