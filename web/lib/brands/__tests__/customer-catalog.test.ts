import { describe, expect, it } from "vitest";
import { BRAND_REGISTRY } from "@/lib/brands/registry";
import {
  CUSTOMER_STOREFRONT_BRAND_SLUG,
  customerCatalogBrandOrFilter,
  isCustomerStorefrontBrandSlug,
  isCustomerStorefrontProductBrand,
} from "@/lib/brands/customer-catalog";

describe("customer storefront brand allowlist", () => {
  it("keeps only Mideer on the customer catalog", () => {
    expect(CUSTOMER_STOREFRONT_BRAND_SLUG).toBe("mideer");
    expect(isCustomerStorefrontBrandSlug("mideer")).toBe(true);
    expect(isCustomerStorefrontBrandSlug(" Mideer ")).toBe(true);

    const hidden = BRAND_REGISTRY.filter(
      (brand) => !isCustomerStorefrontBrandSlug(brand.slug),
    ).map((brand) => brand.name);

    expect(hidden).toEqual([
      "Tonies",
      "Micro Scooters",
      "Grass & Air",
      "Connetix",
      "Le Toy Van",
      "Kidywolf",
    ]);
  });

  it("matches Mideer product brand labels and rejects every other brand", () => {
    expect(isCustomerStorefrontProductBrand("Mideer")).toBe(true);
    expect(isCustomerStorefrontProductBrand("mi deer")).toBe(true);

    for (const brand of [
      "Tonies",
      "Tonie",
      "Micro Scooters",
      "Micro Scooter",
      "Grass & Air",
      "Grass and Air",
      "Connetix",
      "Le Toy Van",
      "Kidywolf",
      "Kidy Wolf",
      "Unknown",
      "",
      null,
    ]) {
      expect(isCustomerStorefrontProductBrand(brand)).toBe(false);
    }
  });

  it("builds a product query filter for Mideer match names only", () => {
    const filter = customerCatalogBrandOrFilter();
    expect(filter).toContain("brand.ilike.%mideer%");
    expect(filter).toContain("brand.ilike.%mi deer%");
    expect(filter.toLowerCase()).not.toContain("tonie");
    expect(filter.toLowerCase()).not.toContain("micro");
  });
});
