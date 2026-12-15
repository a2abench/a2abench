# Review-backed products

The [supplemental directory](../data/catalog-additions.json) records a curated selection of products with documented A2A or MCP support. The December 15, 2026 selection includes 11 A2A platforms and 18 MCP integrations. It is a sample of products with public reviews, not a market ranking. Newer products and products outside G2 can be underrepresented.

## Inclusion and sourcing

1. Check the vendor's published documentation for a specific protocol integration. Save the page in `sourceUrl` and describe the documented capability in all eight site languages. An A2A client can call another agent even if the platform does not host a public agent.
2. Match the product to a G2 Vendor Directory product page. Save the exact name under `reviewedProduct`, the link under `reviewUrl`, and the displayed star rating and review total on the same page. This selection uses at least 4 out of 5 stars from at least 50 reviews. These thresholds apply to this directory only. GitHub stars, downloads and sponsored placements do not qualify as reviews.
3. Set `reviewedOn` to the date the source was consulted. This is a snapshot of published data and may differ from the latest values. If the source abbreviates a count, record its rounded value with `reviewCountApproximate: true`. For example, 13.7K displays as approximately 13,700.
4. Use the vendor's documented default public HTTPS service address where one exists. Use null for deployment-specific cards, tenant URLs, private credentials or client-only support. No template or invented address is eligible for weekly checks.
5. Before merging, run `pnpm exec vitest run tests/catalog-additions.test.ts`. If an existing product is later added to a measured seed, reconcile its slug and address and preserve the review citation without duplicating the listing.

## What the evidence means

The [Glean A2A documentation](https://docs.glean.com/administration/platform/a2a-server) describes tenant-specific access. The [G2 reviews of Glean](https://vendor.g2.com/vendors/glean-technologies/glean-technologies-glean) concern the whole product. Similarly, the [Asana MCP documentation](https://developers.asana.com/docs/integrating-with-asanas-mcp-server) identifies a public service URL, while the [G2 Asana rating](https://vendor.g2.com/vendors/asana/asana) covers Asana in general.

G2 feedback is independent of the technical benchmark score. A public MCP address can require sign-in. Neither an address nor a product review proves protocol availability, task completion, latency or uptime. Only recorded measurements can support those claims. A missing address carries no score penalty. The directory snapshot is maintained separately from generated benchmark seeds and weekly checks.
