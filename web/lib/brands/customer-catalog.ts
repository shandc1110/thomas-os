import { brandSlugFromProductBrand } from "./match";
import { BRAND_REGISTRY } from "./registry";

/**
 * Customer-facing shop allowlist.
 * Purchasing contract_status, assortment, and historical orders are unchanged.
 * Admin screens keep reading the full brand and product tables.
 */
export const CUSTOMER_STOREFRONT_BRAND_SLUG = "mideer" as const;

export function isCustomerStorefrontBrandSlug(slug: string | null | undefined): boolean {
  return (slug ?? "").trim().toLowerCase() === CUSTOMER_STOREFRONT_BRAND_SLUG;
}

/** True when a product.brand string resolves to the customer allowlist. */
export function isCustomerStorefrontProductBrand(
  productBrand: string | null | undefined,
): boolean {
  return isCustomerStorefrontBrandSlug(brandSlugFromProductBrand(productBrand));
}

/**
 * PostgREST `or` clause for the customer brand's registry match names.
 * Callers still apply isCustomerStorefrontProductBrand after the query.
 */
export function customerCatalogBrandOrFilter(): string {
  const brand = BRAND_REGISTRY.find((entry) => entry.slug === CUSTOMER_STOREFRONT_BRAND_SLUG);
  const names = brand?.matchNames?.length ? brand.matchNames : [CUSTOMER_STOREFRONT_BRAND_SLUG];
  return names
    .map((name) => name.trim())
    .filter(Boolean)
    .map((name) => `brand.ilike.%${name}%`)
    .join(",");
}
