import entries from "../../../data/catalog-additions.json";
import type { AgentCategory, LocaleCode } from "./types.ts";
import type { McpCategory } from "./mcp-index.ts";

/** Directory entries have no synthetic benchmark results. Ratings describe the product only. */
export interface CatalogAddition {
  protocol: "a2a" | "mcp";
  slug: string;
  name: string;
  provider: string;
  category: AgentCategory | McpCategory;
  transport: "stdio" | "http" | "sse" | "other";
  sourceUrl: string;
  reviewUrl: string;
  reviewSource: string;
  reviewedProduct: string;
  rating: number;
  ratingScale: 5;
  reviewCount: number;
  reviewCountApproximate?: boolean;
  reviewedOn: string;
  endpointUrl: string | null;
  cardUrl: string | null;
  description: Record<LocaleCode, string>;
}

export const catalogAdditions = entries as CatalogAddition[];
